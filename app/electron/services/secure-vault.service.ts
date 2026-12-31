import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'os';
import { SecurityQuestionEntry } from '../../src/types/user';
import { LanRole, SyncDeviceConfig, SyncMode } from '../../src/types/sync';
import { DeviceIdentityService } from '../main/device-identity';

function tryLoadElectron(): typeof import('electron') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('electron');
    return mod && typeof mod === 'object' ? mod : null;
  } catch {
    return null;
  }
}

// Dynamically resolve Electron primitives so services also run in pure Node tests / workers
const electronMod = tryLoadElectron();
const electronApp: any = electronMod?.app || null;
const electronSafeStorage: any = electronMod?.safeStorage || null;

export const DEFAULT_GOOGLE_DESKTOP_CLIENT_ID =
  '655126991651-5ji978obov5ff9ds3qh3tcjiv4ldkc11.apps.googleusercontent.com';

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret?: string;
}

export interface GoogleTokenBundle {
  googleSub?: string;
  access_token: string;
  refresh_token?: string;
  expiry_date: number; // Unix epoch ms
  scope?: string;
  token_type?: string;
  email: string;
  name: string;
  picture?: string;
  connectedAt: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName?: string;
}

export type DriveBackupFrequency =
  | 'HOURLY'
  | 'EVERY_6_HOURS'
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'ON_SAVE';

export interface DriveBackupSettings {
  autoBackupEnabled: boolean;
  backupOnClose: boolean;
  backupFrequency: DriveBackupFrequency;
  retentionLimit?: number;
  driveFolderId?: string;
  lastSyncedAt?: string;
  scheduleTime?: string; // 'HH:MM' 24h local time (default '21:00')
  scheduleDayOfWeek?: number; // 0 (Sun) .. 6 (Sat)
  scheduleDayOfMonth?: number; // 1 .. 31 (31 clamped to last day of month)
  localAutoBackupEnabled?: boolean;
  localBackupDir?: string;
  lastLocalBackupAt?: string;
}

export interface RememberedSession {
  userId: number;
  username: string;
  role: string;
  email?: string;
  token: string;
  issuedAt: number;
  expiresAt: number;
}

export interface DeviceLockVaultConfig {
  enabled: boolean;
  pinHash?: string;
  pinSalt?: string;
  idleLockMins?: number;
  totpSecret?: string;
  securityQuestions?: SecurityQuestionEntry[];
  recoveryKeyHash?: string;
  consentAcceptedAt?: string;
}

export interface CompanySyncProfileEntry {
  syncMode: SyncMode;
  lanRole: LanRole;
  primaryHostDeviceId?: string;
  pairedCompanyUuid?: string;
  pairedHostIp?: string;
  pairedHostPort?: number;
  pairedHostDeviceId?: string;
  pairedHostName?: string;
  pairedHostToken?: string;
  lastDriveDeltaCursorUtc?: string;
  lastSyncedSeq?: number;
}

export interface OfflineLeaseEntry {
  deviceUuid: string;
  companyId: string;
  policyVersion: number;
  issuedAtUtc: number;
  expiresAtUtc: number;
  signature: string;
}

interface SecureVaultPayload {
  googleOAuthClient?: GoogleOAuthClientConfig;
  googleTokens?: GoogleTokenBundle;
  smtpConfig?: SmtpConfig;
  driveBackupSettings?: DriveBackupSettings;
  rememberedSession?: RememberedSession;
  syncDeviceConfig?: SyncDeviceConfig;
  companySyncProfiles?: Record<string, CompanySyncProfileEntry>;
  deviceLockConfig?: DeviceLockVaultConfig;
  socialTokens?: Record<string, string>;
  lastKnownUtc?: number;
  offlineLeases?: Record<string, OfflineLeaseEntry>;
  revokedCompanyIds?: string[];
  leaseSigningKeyHex?: string;
}

export class SecureVaultService {
  private static customVaultDir: string | null = null;
  private static readonly FALLBACK_KEY_FILE = 'vault.key';
  private static googleTokenRefreshPromise: Promise<string> | null = null;

  public static setVaultDirForTesting(dir: string | null): void {
    this.customVaultDir = dir;
  }

  private static getVaultDir(): string {
    if (this.customVaultDir) return this.customVaultDir;
    let userData: string;
    try {
      userData = electronApp?.getPath
        ? electronApp.getPath('userData')
        : path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'BGS-Billing');
    } catch {
      userData = path.join(os.homedir() || os.tmpdir(), '.bgs-billing');
    }
    const dir = path.join(userData, 'BillingApp');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  private static getVaultFilePath(): string {
    return path.join(this.getVaultDir(), 'secure_vault.dat');
  }

  public static getVaultDirectoryPath(): string {
    return this.getVaultDir();
  }

  private static getEnvFileValues(): Record<string, string> {
    const out: Record<string, string> = {};
    const candidates = [
      path.join(process.cwd(), '.env'),
      path.join(process.cwd(), 'app', '.env'),
    ];
    for (const p of candidates) {
      if (!fs.existsSync(p)) continue;
      try {
        const lines = fs.readFileSync(p, 'utf-8').split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const eq = trimmed.indexOf('=');
          if (eq <= 0) continue;
          const key = trimmed.slice(0, eq).trim();
          let val = trimmed.slice(eq + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!(key in out)) out[key] = val;
        }
      } catch {
        // Ignore unreadable .env
      }
    }
    return out;
  }

  private static getEnvVar(name: string): string | undefined {
    if (process.env[name]) return process.env[name];
    const envMap = this.getEnvFileValues();
    return envMap[name];
  }

  public static getEnvVarValue(name: string): string | undefined {
    return this.getEnvVar(name);
  }

  private static isDpapiAvailable(): boolean {
    try {
      return Boolean(electronSafeStorage && electronSafeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  private static getFallbackKey(): Buffer {
    const keyPath = path.join(this.getVaultDir(), this.FALLBACK_KEY_FILE);
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf-8').trim();
      if (hex.length === 64) {
        return Buffer.from(hex, 'hex');
      }
    }
    const key = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, key.toString('hex'), { mode: 0o600 });
    return key;
  }

  /**
   * Encrypts sensitive text using Windows DPAPI via electron.safeStorage when available,
   * falling back to local AES-256-GCM only in headless CLI contexts without Electron UI.
   */
  public static encryptSecret(plaintext: string): string {
    if (this.isDpapiAvailable()) {
      const encryptedBuf: Buffer = electronSafeStorage.encryptString(plaintext);
      return `DPAPI:${encryptedBuf.toString('base64')}`;
    }
    const key = this.getFallbackKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `AESGCM:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  /**
   * Decrypts a DPAPI/AESGCM blob safely without ever throwing on corrupt, empty,
   * or foreign-machine DPAPI ciphertext. Returns null if decryption cannot complete.
   */
  public static safeDecryptSecret(encoded?: string | null): string | null {
    const clean = String(encoded || '').trim();
    if (!clean) return null;
    try {
      if (clean.startsWith('DPAPI:')) {
        if (!this.isDpapiAvailable()) {
          return null;
        }
        const b64 = clean.slice(6).trim();
        if (!b64) return null;
        const raw = Buffer.from(b64, 'base64');
        if (!raw || raw.length === 0) return null;
        return electronSafeStorage.decryptString(raw);
      }
      if (clean.startsWith('AESGCM:')) {
        const parts = clean.split(':');
        if (parts.length !== 4) return null;
        const key = this.getFallbackKey();
        const iv = Buffer.from(parts[1], 'base64');
        const tag = Buffer.from(parts[2], 'base64');
        const ct = Buffer.from(parts[3], 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf-8');
      }
      return null;
    } catch (err: any) {
      console.warn('[SecureVaultService] safeDecryptSecret skipped foreign/corrupt blob:', err?.message || err);
      return null;
    }
  }

  public static decryptSecret(encoded: string): string {
    if (!encoded) return '';
    const res = this.safeDecryptSecret(encoded);
    if (res === null) {
      throw new Error('Could not decrypt stored secret.');
    }
    return res;
  }

  private static loadVault(): SecureVaultPayload {
    const file = this.getVaultFilePath();
    if (!fs.existsSync(file)) return {};
    try {
      const raw = fs.readFileSync(file, 'utf-8').trim();
      if (!raw) return {};
      const jsonStr = this.safeDecryptSecret(raw);
      if (!jsonStr) return {};
      return JSON.parse(jsonStr) as SecureVaultPayload;
    } catch (err) {
      console.error('[SecureVaultService] Failed to read encrypted vault:', err);
      return {};
    }
  }

  private static saveVault(payload: SecureVaultPayload): void {
    const file = this.getVaultFilePath();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const encrypted = this.encryptSecret(JSON.stringify(payload));
    fs.writeFileSync(file, encrypted, 'utf-8');
  }

  // =========================================================================
  // Password & PIN Cryptography (crypto.scryptSync with random 16-byte salt)
  // =========================================================================

  public static hashSecret(secret: string): { hash: string; salt: string } {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
    return { hash: derived, salt };
  }

  public static verifySecret(secret: string, storedHash: string, storedSalt: string): boolean {
    if (!storedHash || !storedSalt) return false;
    try {
      const derived = crypto.scryptSync(secret, storedSalt, 64);
      const expected = Buffer.from(storedHash, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }

  // =========================================================================
  // Google OAuth Client Credentials
  // =========================================================================

  public static isUsingBuiltInGoogleOAuthClient(): boolean {
    const vault = this.loadVault();
    if (vault.googleOAuthClient?.clientId) return false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SettingsRepository } = require('../db/repositories/settings.repo');
      const customSettingId = new SettingsRepository().get('google_oauth_client_id', '').trim();
      if (customSettingId) return false;
    } catch {
      // DB not initialized yet
    }
    const envClientId = this.getEnvVar('GOOGLE_CLIENT_ID') || this.getEnvVar('GOOGLE_OAUTH_CLIENT_ID');
    return !envClientId?.trim();
  }

  public static getGoogleOAuthClient(): GoogleOAuthClientConfig {
    const vault = this.loadVault();
    if (vault.googleOAuthClient?.clientId) {
      return vault.googleOAuthClient;
    }
    try {
      // Optional kb_settings override
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SettingsRepository } = require('../db/repositories/settings.repo');
      const repo = new SettingsRepository();
      const dbClientId = repo.get('google_oauth_client_id', '').trim();
      if (dbClientId) {
        const dbSecret = repo.get('google_oauth_client_secret', '').trim();
        return {
          clientId: dbClientId,
          clientSecret: dbSecret || undefined,
        };
      }
    } catch {
      // DB may not be open yet during early bootstrap checks
    }
    const envClientId = this.getEnvVar('GOOGLE_CLIENT_ID') || this.getEnvVar('GOOGLE_OAUTH_CLIENT_ID');
    const envClientSecret =
      this.getEnvVar('GOOGLE_CLIENT_SECRET') || this.getEnvVar('GOOGLE_OAUTH_CLIENT_SECRET');
    if (envClientId && envClientId.trim()) {
      return {
        clientId: envClientId.trim(),
        clientSecret: envClientSecret?.trim() || undefined,
      };
    }
    return {
      clientId: DEFAULT_GOOGLE_DESKTOP_CLIENT_ID,
    };
  }

  public static setGoogleOAuthClient(config: GoogleOAuthClientConfig | null): void {
    const vault = this.loadVault();
    if (!config || !config.clientId.trim()) {
      delete vault.googleOAuthClient;
    } else {
      vault.googleOAuthClient = {
        clientId: config.clientId.trim(),
        clientSecret: config.clientSecret?.trim() || undefined,
      };
    }
    this.saveVault(vault);
  }

  // =========================================================================
  // Google OAuth Token Bundle + Silent Refresh
  // =========================================================================

  public static getGoogleTokens(): GoogleTokenBundle | null {
    const vault = this.loadVault();
    return vault.googleTokens || null;
  }

  public static setGoogleTokens(tokens: GoogleTokenBundle | null): void {
    const vault = this.loadVault();
    if (!tokens) {
      delete vault.googleTokens;
    } else {
      vault.googleTokens = tokens;
    }
    this.saveVault(vault);
  }

  /**
   * Returns a valid non-expired Google OAuth access_token, refreshing silently via
   * https://oauth2.googleapis.com/token when within 60 seconds of expiry or when forceRefresh is true.
   */
  public static async getValidGoogleAccessToken(forceRefresh = false): Promise<string> {
    const tokens = this.getGoogleTokens();
    if (!tokens || (!tokens.access_token && !tokens.refresh_token)) {
      throw new Error('Google Account is not connected. Please sign in with Google first.');
    }

    const expiryMs = Number(tokens.expiry_date || 0);
    const nowWithBuffer = Date.now() + 60_000;
    if (!forceRefresh && tokens.access_token && Number.isFinite(expiryMs) && expiryMs > nowWithBuffer) {
      return tokens.access_token;
    }

    if (!tokens.refresh_token) {
      throw new Error('Google access token expired and no refresh token is stored. Please sign in with Google again.');
    }

    if (this.googleTokenRefreshPromise) {
      return this.googleTokenRefreshPromise;
    }

    this.googleTokenRefreshPromise = (async () => {
      try {
        const latestTokens = this.getGoogleTokens();
        const latestRefresh = latestTokens?.refresh_token || tokens.refresh_token;
        if (!latestRefresh) {
          throw new Error('Google refresh token is missing. Please sign in with Google again.');
        }

        const client = this.getGoogleOAuthClient();
        if (!client?.clientId) {
          throw new Error('Google OAuth Client ID is not configured.');
        }

        // Delegate to GoogleOAuthService.refreshAccessToken so built-in Desktop builds route through /oauth/token
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { GoogleOAuthService } = require('./google-oauth.service');
        const data = await GoogleOAuthService.refreshAccessToken({
          client,
          refreshToken: latestRefresh,
        });

        const updated: GoogleTokenBundle = {
          ...(latestTokens || tokens),
          access_token: data.access_token,
          refresh_token: data.refresh_token || latestRefresh,
          expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000,
          scope: data.scope || latestTokens?.scope || tokens.scope,
          token_type: data.token_type || latestTokens?.token_type || tokens.token_type,
        };
        this.setGoogleTokens(updated);
        return updated.access_token;
      } finally {
        this.googleTokenRefreshPromise = null;
      }
    })();

    return this.googleTokenRefreshPromise;
  }

  // =========================================================================
  // SMTP Config (Optional Live Email OTP fallback)
  // =========================================================================

  public static getSmtpConfig(): SmtpConfig | null {
    const vault = this.loadVault();
    if (vault.smtpConfig?.host && vault.smtpConfig?.user && vault.smtpConfig?.pass) {
      return vault.smtpConfig;
    }
    const host = this.getEnvVar('SMTP_HOST');
    const user = this.getEnvVar('SMTP_USER');
    const pass = this.getEnvVar('SMTP_PASS');
    if (host && user && pass) {
      return {
        host: host.trim(),
        port: Number(this.getEnvVar('SMTP_PORT') || 465),
        secure: (this.getEnvVar('SMTP_SECURE') ?? 'true') !== 'false',
        user: user.trim(),
        pass,
        fromName: this.getEnvVar('SMTP_FROM_NAME') || 'BGS Billing Security',
      };
    }
    return null;
  }

  public static setSmtpConfig(config: SmtpConfig | null): void {
    const vault = this.loadVault();
    if (!config || !config.host.trim() || !config.user.trim()) {
      delete vault.smtpConfig;
    } else {
      vault.smtpConfig = {
        ...config,
        host: config.host.trim(),
        user: config.user.trim(),
      };
    }
    this.saveVault(vault);
  }

  // =========================================================================
  // Drive Backup Settings
  // =========================================================================

  public static getDriveBackupSettings(): DriveBackupSettings {
    const vault = this.loadVault();
    return {
      autoBackupEnabled: vault.driveBackupSettings?.autoBackupEnabled ?? true,
      backupOnClose: vault.driveBackupSettings?.backupOnClose ?? false,
      backupFrequency: vault.driveBackupSettings?.backupFrequency ?? 'DAILY',
      retentionLimit: vault.driveBackupSettings?.retentionLimit ?? 10,
      driveFolderId: vault.driveBackupSettings?.driveFolderId,
      lastSyncedAt: vault.driveBackupSettings?.lastSyncedAt,
      scheduleTime: vault.driveBackupSettings?.scheduleTime || '21:00',
      scheduleDayOfWeek: vault.driveBackupSettings?.scheduleDayOfWeek ?? 0,
      scheduleDayOfMonth: vault.driveBackupSettings?.scheduleDayOfMonth ?? 1,
      localAutoBackupEnabled: vault.driveBackupSettings?.localAutoBackupEnabled ?? false,
      localBackupDir: vault.driveBackupSettings?.localBackupDir || '',
      lastLocalBackupAt: vault.driveBackupSettings?.lastLocalBackupAt,
    };
  }

  public static updateDriveBackupSettings(partial: Partial<DriveBackupSettings>): DriveBackupSettings {
    const vault = this.loadVault();
    const merged: DriveBackupSettings = {
      ...this.getDriveBackupSettings(),
      ...partial,
    };
    vault.driveBackupSettings = merged;
    this.saveVault(vault);
    return merged;
  }

  // =========================================================================
  // Device Session Token ("Remember this device for 7 days")
  // =========================================================================

  public static createRememberedSession(user: { user_id: number; username: string; role: string; email?: string }, ttlDays = 7): RememberedSession {
    const now = Date.now();
    const session: RememberedSession = {
      userId: user.user_id,
      username: user.username,
      role: user.role,
      email: user.email,
      token: crypto.randomBytes(32).toString('hex'),
      issuedAt: now,
      expiresAt: now + ttlDays * 24 * 60 * 60 * 1000,
    };
    const vault = this.loadVault();
    vault.rememberedSession = session;
    this.saveVault(vault);
    return session;
  }

  public static getValidRememberedSession(): RememberedSession | null {
    const vault = this.loadVault();
    const sess = vault.rememberedSession;
    if (!sess) return null;
    if (Date.now() > sess.expiresAt) {
      delete vault.rememberedSession;
      this.saveVault(vault);
      return null;
    }
    return sess;
  }

  public static clearRememberedSession(): void {
    const vault = this.loadVault();
    if (vault.rememberedSession) {
      delete vault.rememberedSession;
      this.saveVault(vault);
    }
  }

  // =========================================================================
  // Phase 25: Multi-PC Sync Device Identity & Settings
  // =========================================================================

  private static generateRandomPin6(): string {
    return String(crypto.randomInt(100000, 999999));
  }

  public static getSyncConfig(): SyncDeviceConfig {
    const vault = this.loadVault();
    const persistentId = DeviceIdentityService.getOrCreateIdentity();
    if (vault.syncDeviceConfig && vault.syncDeviceConfig.deviceId) {
      if (vault.syncDeviceConfig.deviceId !== persistentId.deviceUuid) {
        vault.syncDeviceConfig.deviceId = persistentId.deviceUuid;
        if (!vault.syncDeviceConfig.deviceName) {
          vault.syncDeviceConfig.deviceName = persistentId.deviceName;
        }
        this.saveVault(vault);
      }
      return {
        ...vault.syncDeviceConfig,
        deviceId: persistentId.deviceUuid,
        autoSyncOnStartup: vault.syncDeviceConfig.autoSyncOnStartup ?? true,
        revokedDeviceIds: Array.isArray(vault.syncDeviceConfig.revokedDeviceIds)
          ? vault.syncDeviceConfig.revokedDeviceIds
          : [],
        lastSyncedSeq: Number(vault.syncDeviceConfig.lastSyncedSeq || 0),
      };
    }

    const fresh: SyncDeviceConfig = {
      deviceId: persistentId.deviceUuid,
      deviceName: persistentId.deviceName || os.hostname() || 'Billing-PC',
      terminalPrefix: '',
      syncMode: 'OFFLINE',
      lanRole: 'HOST',
      lanPort: 47820,
      lanPairingPin: this.generateRandomPin6(),
      lanAuthToken: crypto.randomBytes(24).toString('hex'),
      pairedHostIp: '',
      pairedHostPort: 47820,
      pairedCompanyUuid: '',
      lastSyncedSeq: 0,
      autoSyncOnStartup: true,
      revokedDeviceIds: [],
      drivePollIntervalSec: 10,
    };
    vault.syncDeviceConfig = fresh;
    this.saveVault(vault);
    return fresh;
  }

  public static updateSyncConfig(partial: Partial<SyncDeviceConfig>): SyncDeviceConfig {
    const current = this.getSyncConfig();
    const merged: SyncDeviceConfig = {
      ...current,
      ...partial,
      deviceId: current.deviceId || partial.deviceId || DeviceIdentityService.getOrCreateIdentity().deviceUuid,
    };
    const vault = this.loadVault();
    vault.syncDeviceConfig = merged;
    const scopedUuid = String(partial.pairedCompanyUuid || merged.pairedCompanyUuid || '').trim();
    if (scopedUuid) {
      vault.companySyncProfiles = {
        ...(vault.companySyncProfiles || {}),
        [scopedUuid]: {
          syncMode: merged.syncMode,
          lanRole: merged.lanRole,
          pairedCompanyUuid: scopedUuid,
          pairedHostIp: merged.pairedHostIp,
          pairedHostPort: merged.pairedHostPort,
          pairedHostDeviceId: merged.pairedHostDeviceId,
          pairedHostName: merged.pairedHostName,
          pairedHostToken: merged.pairedHostToken,
          lastDriveDeltaCursorUtc: merged.lastDriveDeltaCursorUtc,
          lastSyncedSeq: merged.lastSyncedSeq,
        },
      };
    }
    this.saveVault(vault);
    return merged;
  }

  public static syncRuntimeToCompany(
    companyUuid: string,
    fallback?: { syncKind?: string; deviceRole?: string; primaryHostDeviceId?: string }
  ): SyncDeviceConfig {
    const current = this.getSyncConfig();
    const vault = this.loadVault();
    const savedProfile = vault.companySyncProfiles?.[companyUuid];

    let targetMode: SyncMode = 'OFFLINE';
    let targetRole: LanRole = 'HOST';

    if (savedProfile) {
      targetMode = savedProfile.syncMode;
      targetRole = savedProfile.lanRole;
    } else if (fallback?.syncKind === 'CLOUD_SYNCED' || fallback?.syncKind === 'CLOUD') {
      targetMode = 'DRIVE_DELTA';
      targetRole = fallback.deviceRole === 'CLIENT' ? 'CLIENT' : 'HOST';
    } else if (fallback?.syncKind === 'LAN_SYNCED' || fallback?.syncKind === 'LAN') {
      targetMode = 'LAN_ONLY';
      targetRole = fallback.deviceRole === 'CLIENT' ? 'CLIENT' : 'HOST';
    } else {
      targetMode = 'OFFLINE';
      targetRole = 'HOST';
    }

    const merged: SyncDeviceConfig = {
      ...current,
      syncMode: targetMode,
      lanRole: targetRole,
      pairedCompanyUuid: companyUuid,
      pairedHostIp: savedProfile?.pairedHostIp || '',
      pairedHostPort: savedProfile?.pairedHostPort || 47820,
      pairedHostDeviceId: savedProfile?.pairedHostDeviceId,
      pairedHostName: savedProfile?.pairedHostName,
      pairedHostToken: savedProfile?.pairedHostToken,
      lastDriveDeltaCursorUtc: savedProfile?.lastDriveDeltaCursorUtc,
      lastSyncedSeq: Number(savedProfile?.lastSyncedSeq || 0),
    };
    vault.syncDeviceConfig = merged;
    this.saveVault(vault);
    return merged;
  }

  public static getCompanySyncProfile(companyUuid: string): CompanySyncProfileEntry | null {
    const vault = this.loadVault();
    return vault.companySyncProfiles?.[companyUuid] || null;
  }

  public static regenerateLanPairingPin(): SyncDeviceConfig {
    return this.updateSyncConfig({
      lanPairingPin: this.generateRandomPin6(),
      lanAuthToken: crypto.randomBytes(24).toString('hex'),
    });
  }

  // =========================================================================
  // Local Device-Only Security Lock (Mode A — Never Synced Across Devices)
  // =========================================================================

  public static getDeviceLockConfig(): DeviceLockVaultConfig {
    const vault = this.loadVault();
    return {
      enabled: Boolean(vault.deviceLockConfig?.enabled),
      pinHash: vault.deviceLockConfig?.pinHash,
      pinSalt: vault.deviceLockConfig?.pinSalt,
      idleLockMins: Number(vault.deviceLockConfig?.idleLockMins || 0),
      totpSecret: vault.deviceLockConfig?.totpSecret,
      securityQuestions: Array.isArray(vault.deviceLockConfig?.securityQuestions)
        ? vault.deviceLockConfig!.securityQuestions
        : [],
      recoveryKeyHash: vault.deviceLockConfig?.recoveryKeyHash,
      consentAcceptedAt: vault.deviceLockConfig?.consentAcceptedAt,
    };
  }

  public static setDeviceLockConfig(cfg: DeviceLockVaultConfig | null): DeviceLockVaultConfig {
    const vault = this.loadVault();
    if (!cfg) {
      delete vault.deviceLockConfig;
    } else {
      vault.deviceLockConfig = cfg;
    }
    this.saveVault(vault);
    return this.getDeviceLockConfig();
  }

  public static verifyDeviceLockPin(pin: string): boolean {
    const cfg = this.getDeviceLockConfig();
    if (!cfg.enabled) return true;
    if (!cfg.pinHash || !cfg.pinSalt) return false;
    return this.verifySecret(String(pin || '').trim(), cfg.pinHash, cfg.pinSalt);
  }

  // =========================================================================
  // Phase 30: Encrypted Social Channel Tokens
  // =========================================================================

  public static setSocialToken(platform: string, token: string | null): string {
    const vault = this.loadVault();
    const map = { ...(vault.socialTokens || {}) };
    const normalized = String(platform || '').trim().toLowerCase();
    if (!normalized) return '';
    if (!token || !token.trim()) {
      delete map[normalized];
      vault.socialTokens = map;
      this.saveVault(vault);
      return '';
    }
    map[normalized] = token.trim();
    vault.socialTokens = map;
    this.saveVault(vault);
    return `vault:social:${normalized}`;
  }

  public static getSocialToken(platform: string): string {
    const vault = this.loadVault();
    const normalized = String(platform || '').trim().toLowerCase();
    return vault.socialTokens?.[normalized] || '';
  }

  // =========================================================================
  // Monotonic UTC Clock Guard, Signed Offline Leases & Remote Revocation Vault
  // =========================================================================

  private static getLeaseSigningKeyHex(vault: SecureVaultPayload): string {
    if (vault.leaseSigningKeyHex && /^[a-f0-9]{64}$/i.test(vault.leaseSigningKeyHex)) {
      return vault.leaseSigningKeyHex;
    }
    const keyHex = crypto.randomBytes(32).toString('hex');
    vault.leaseSigningKeyHex = keyHex;
    return keyHex;
  }

  private static signOfflineLeasePayload(
    signingKeyHex: string,
    payload: Omit<OfflineLeaseEntry, 'signature'>
  ): string {
    const msg = `${payload.deviceUuid}|${payload.companyId}|${payload.policyVersion}|${payload.issuedAtUtc}|${payload.expiresAtUtc}`;
    return crypto.createHmac('sha256', Buffer.from(signingKeyHex, 'hex')).update(msg).digest('hex');
  }

  /**
   * Records current wall-clock UTC time into vault only monotonically.
   * If local clock jumped backward > 120s below lastKnownUtc, flags tampering without rewinding.
   */
  public static recordMonotonicUtc(
    nowMs = Date.now(),
    persistThresholdMs = 30_000
  ): { clockTampered: boolean; lastKnownUtc: number } {
    const vault = this.loadVault();
    const lastKnown = Number(vault.lastKnownUtc || 0);
    if (lastKnown > 0 && nowMs + 120_000 < lastKnown) {
      return { clockTampered: true, lastKnownUtc: lastKnown };
    }
    const nextKnown = Math.max(lastKnown, nowMs);
    if (!lastKnown || nextKnown - lastKnown >= persistThresholdMs) {
      vault.lastKnownUtc = nextKnown;
      this.saveVault(vault);
    }
    return { clockTampered: false, lastKnownUtc: nextKnown };
  }

  public static checkClockTamper(nowMs = Date.now()): { clockTampered: boolean; lastKnownUtc: number } {
    const vault = this.loadVault();
    const lastKnown = Number(vault.lastKnownUtc || 0);
    if (lastKnown > 0 && nowMs + 120_000 < lastKnown) {
      return { clockTampered: true, lastKnownUtc: lastKnown };
    }
    return { clockTampered: false, lastKnownUtc: lastKnown };
  }

  public static issueOfflineLease(input: {
    companyId: string;
    policyVersion: number;
    leaseHours?: number;
  }): OfflineLeaseEntry {
    const cleanCompanyId = String(input.companyId || '').trim();
    const identity = DeviceIdentityService.getOrCreateIdentity();
    const hours = Math.max(1, Number(input.leaseHours || 72));
    const nowMs = Date.now();
    const vault = this.loadVault();
    const keyHex = this.getLeaseSigningKeyHex(vault);

    const unsigned: Omit<OfflineLeaseEntry, 'signature'> = {
      deviceUuid: identity.deviceUuid,
      companyId: cleanCompanyId,
      policyVersion: Math.max(1, Number(input.policyVersion || 1)),
      issuedAtUtc: nowMs,
      expiresAtUtc: nowMs + hours * 3600 * 1000,
    };
    const signed: OfflineLeaseEntry = {
      ...unsigned,
      signature: this.signOfflineLeasePayload(keyHex, unsigned),
    };

    vault.offlineLeases = {
      ...(vault.offlineLeases || {}),
      [cleanCompanyId]: signed,
    };
    if (!vault.lastKnownUtc || nowMs > vault.lastKnownUtc) {
      vault.lastKnownUtc = nowMs;
    }
    this.saveVault(vault);
    return signed;
  }

  public static verifyOfflineLease(
    companyId: string,
    minPolicyVersion = 1
  ): {
    valid: boolean;
    reason?: 'NO_LEASE' | 'CLOCK_TAMPERED' | 'EXPIRED' | 'BAD_SIGNATURE' | 'STALE_POLICY' | 'DEVICE_MISMATCH';
    lease?: OfflineLeaseEntry;
  } {
    const cleanCompanyId = String(companyId || '').trim();
    const nowMs = Date.now();
    const clock = this.checkClockTamper(nowMs);
    if (clock.clockTampered) {
      return { valid: false, reason: 'CLOCK_TAMPERED' };
    }

    const vault = this.loadVault();
    const lease = vault.offlineLeases?.[cleanCompanyId];
    if (!lease) {
      return { valid: false, reason: 'NO_LEASE' };
    }

    const identity = DeviceIdentityService.getOrCreateIdentity();
    if (lease.deviceUuid !== identity.deviceUuid || lease.companyId !== cleanCompanyId) {
      return { valid: false, reason: 'DEVICE_MISMATCH', lease };
    }

    if (!vault.leaseSigningKeyHex) {
      return { valid: false, reason: 'BAD_SIGNATURE', lease };
    }
    const expectedSig = this.signOfflineLeasePayload(vault.leaseSigningKeyHex, {
      deviceUuid: lease.deviceUuid,
      companyId: lease.companyId,
      policyVersion: lease.policyVersion,
      issuedAtUtc: lease.issuedAtUtc,
      expiresAtUtc: lease.expiresAtUtc,
    });
    if (lease.signature !== expectedSig) {
      return { valid: false, reason: 'BAD_SIGNATURE', lease };
    }

    if (nowMs > Number(lease.expiresAtUtc || 0)) {
      return { valid: false, reason: 'EXPIRED', lease };
    }

    if (Number(lease.policyVersion || 0) < minPolicyVersion) {
      return { valid: false, reason: 'STALE_POLICY', lease };
    }

    return { valid: true, lease };
  }

  public static clearOfflineLease(companyId: string): void {
    const cleanCompanyId = String(companyId || '').trim();
    if (!cleanCompanyId) return;
    const vault = this.loadVault();
    if (vault.offlineLeases && cleanCompanyId in vault.offlineLeases) {
      delete vault.offlineLeases[cleanCompanyId];
      this.saveVault(vault);
    }
  }

  public static clearCompanySyncProfile(companyUuid: string): void {
    const clean = String(companyUuid || '').trim();
    const vault = this.loadVault();
    if (clean && vault.companySyncProfiles?.[clean]) {
      delete vault.companySyncProfiles[clean];
    }
    if (vault.syncDeviceConfig && (!clean || vault.syncDeviceConfig.pairedCompanyUuid === clean)) {
      vault.syncDeviceConfig = {
        ...vault.syncDeviceConfig,
        syncMode: 'OFFLINE',
        lanRole: 'HOST',
        pairedHostIp: '',
        pairedHostDeviceId: undefined,
        pairedHostName: undefined,
        pairedHostToken: undefined,
        pairedCompanyUuid: undefined,
      };
    }
    this.saveVault(vault);
  }

  public static markCompanyRevoked(companyId: string): void {
    const clean = String(companyId || '').trim();
    if (!clean) return;
    const vault = this.loadVault();
    const set = new Set(vault.revokedCompanyIds || []);
    set.add(clean);
    vault.revokedCompanyIds = Array.from(set);
    this.saveVault(vault);
  }

  public static unmarkCompanyRevoked(companyId: string): void {
    const clean = String(companyId || '').trim();
    if (!clean) return;
    const vault = this.loadVault();
    if (!vault.revokedCompanyIds?.length) return;
    vault.revokedCompanyIds = vault.revokedCompanyIds.filter((id) => id !== clean);
    this.saveVault(vault);
  }

  public static getRevokedCompanyIds(): string[] {
    const vault = this.loadVault();
    return Array.isArray(vault.revokedCompanyIds) ? vault.revokedCompanyIds : [];
  }

  public static isCompanyRevoked(companyId: string): boolean {
    const clean = String(companyId || '').trim();
    if (!clean) return false;
    return this.getRevokedCompanyIds().includes(clean);
  }
}
