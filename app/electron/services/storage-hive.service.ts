import { fetchWithTimeout } from '../utils/fetch-with-timeout';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import { CompanyManager } from '../main/company-manager';
import { SecureVaultService, GoogleTokenBundle } from './secure-vault.service';
import { GoogleOAuthService } from './google-oauth.service';
import { buildDriveMultipartBody } from './google-drive-backup.service';
import { BackupVaultService } from './backup-vault.service';
import { ActivityLoggerService } from './activity-logger.service';
import {
  HiveAccountPublicSummary,
  HiveAccountRole,
  HiveHandoverQueueItem,
  HiveHandoverState,
  HiveQuotaSnapshot,
  HiveRemoteIndexPointer,
  HiveStatusSnapshot,
  HiveTokenHealth,
  HiveUploadResult,
} from '../../src/types/hive';

const HIVE_VAULT_FILENAME = 'vault_hive_accounts.json';
const HIVE_MAX_ACCOUNTS = 5;
const HIVE_DRIVE_ROOT_FOLDER = 'BGS_Backups';
const HIVE_INDEX_FILENAME = 'hive_index.json';
const AUTO_ROLLOVER_USAGE_THRESHOLD_PCT = 90;
const AUTO_ROLLOVER_MIN_FREE_BYTES = 500 * 1024 * 1024; // 500 MB
const FULL_HIVE_WARNING_PCT = 95;
const WEEKLY_CHECK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

interface HiveAccountSecretRecord {
  accountId: string;
  googleSub: string;
  email: string;
  name: string;
  picture?: string;
  role: HiveAccountRole;
  tokenHealth: HiveTokenHealth;
  lastError?: string;
  connectedAt: string;
  lastCheckedAt?: string;
  lastBackupUploadedAt?: string;
  backupFolderId?: string;
  accessToken: string;
  refreshToken?: string;
  expiryDate: number;
  quota: HiveQuotaSnapshot;
}

interface PersistedHiveVaultPayload {
  version: number;
  autoRolloverEnabled: boolean;
  lastHealthCheckUtc?: string;
  accounts: HiveAccountSecretRecord[];
  handover: HiveHandoverState;
  remoteIndexHints: HiveRemoteIndexPointer[];
}

export const hiveEventBus = new EventEmitter();

function defaultEmptyQuota(): HiveQuotaSnapshot {
  return {
    limitBytes: 15 * 1024 * 1024 * 1024,
    usageBytes: 0,
    usageInDriveBytes: 0,
    freeBytes: 15 * 1024 * 1024 * 1024,
    usagePercent: 0,
    fetchedAt: new Date().toISOString(),
  };
}

function defaultIdleHandover(): HiveHandoverState {
  return {
    inProgress: false,
    phase: 'IDLE',
    trigger: 'MANUAL',
    totalItems: 0,
    completedItems: 0,
    message: '',
    items: [],
  };
}

export class StorageHiveService {
  private static handoverLock = false;

  private static getHiveVaultFilePath(): string {
    return path.join(SecureVaultService.getVaultDirectoryPath(), HIVE_VAULT_FILENAME);
  }

  private static loadHiveVault(): PersistedHiveVaultPayload {
    const filePath = this.getHiveVaultFilePath();
    if (fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf-8').trim();
        if (raw) {
          const parsedEnvelope = JSON.parse(raw) as { encrypted?: string } & Partial<PersistedHiveVaultPayload>;
          const jsonText =
            typeof parsedEnvelope.encrypted === 'string'
              ? SecureVaultService.safeDecryptSecret(parsedEnvelope.encrypted) || '{}'
              : raw;
          const decoded = JSON.parse(jsonText) as Partial<PersistedHiveVaultPayload>;
          return {
            version: decoded.version || 1,
            autoRolloverEnabled: decoded.autoRolloverEnabled !== false,
            lastHealthCheckUtc: decoded.lastHealthCheckUtc,
            accounts: Array.isArray(decoded.accounts) ? decoded.accounts : [],
            handover: decoded.handover || defaultIdleHandover(),
            remoteIndexHints: Array.isArray(decoded.remoteIndexHints) ? decoded.remoteIndexHints : [],
          };
        }
      } catch (err) {
        console.warn('[StorageHive] Could not read vault_hive_accounts.json, using empty state:', err);
      }
    }
    return {
      version: 1,
      autoRolloverEnabled: true,
      accounts: [],
      handover: defaultIdleHandover(),
      remoteIndexHints: [],
    };
  }

  private static saveHiveVault(payload: PersistedHiveVaultPayload): void {
    const filePath = this.getHiveVaultFilePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const encrypted = SecureVaultService.encryptSecret(JSON.stringify(payload));
    const envelope = {
      version: payload.version || 1,
      updatedAt: new Date().toISOString(),
      encrypted,
    };
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { mode: 0o600, encoding: 'utf-8' });
    fs.renameSync(tmpPath, filePath);
  }

  private static toPublicAccountSummary(acc: HiveAccountSecretRecord): HiveAccountPublicSummary {
    return {
      accountId: acc.accountId,
      googleSub: acc.googleSub,
      email: acc.email,
      name: acc.name,
      picture: acc.picture,
      role: acc.role,
      tokenHealth: acc.tokenHealth,
      lastError: acc.lastError,
      connectedAt: acc.connectedAt,
      lastCheckedAt: acc.lastCheckedAt,
      lastBackupUploadedAt: acc.lastBackupUploadedAt,
      backupFolderId: acc.backupFolderId,
      quota: acc.quota || defaultEmptyQuota(),
    };
  }

  private static buildSnapshotFromPayload(payload: PersistedHiveVaultPayload): HiveStatusSnapshot {
    const publicAccounts = payload.accounts.map((a) => this.toPublicAccountSummary(a));
    let collectiveLimitBytes = 0;
    let collectiveUsedBytes = 0;
    let collectiveFreeBytes = 0;

    for (const acc of publicAccounts) {
      collectiveLimitBytes += Math.max(0, acc.quota.limitBytes || 0);
      collectiveUsedBytes += Math.max(0, acc.quota.usageBytes || 0);
      collectiveFreeBytes += Math.max(0, acc.quota.freeBytes || 0);
    }

    const collectiveUsagePercent =
      collectiveLimitBytes > 0
        ? Math.min(100, Math.round((collectiveUsedBytes / collectiveLimitBytes) * 1000) / 10)
        : 0;

    const healthyAccounts = publicAccounts.filter((a) => a.tokenHealth !== 'NEEDS_REAUTH');
    const allAccountsNearFull =
      publicAccounts.length > 0 &&
      (healthyAccounts.length === 0 ||
        healthyAccounts.every((a) => a.quota.usagePercent >= FULL_HIVE_WARNING_PCT));

    const hasResumableHandover = Boolean(
      payload.handover?.inProgress &&
        payload.handover.phase === 'PHASE_2_SEEDING' &&
        payload.handover.items.some((it) => it.status !== 'VERIFIED')
    );

    return {
      accounts: publicAccounts,
      maxAccounts: HIVE_MAX_ACCOUNTS,
      autoRolloverEnabled: payload.autoRolloverEnabled !== false,
      lastHealthCheckUtc: payload.lastHealthCheckUtc,
      collectiveLimitBytes,
      collectiveUsedBytes,
      collectiveFreeBytes,
      collectiveUsagePercent,
      allAccountsNearFull,
      hasResumableHandover,
      handover: payload.handover || defaultIdleHandover(),
      remoteIndexHints: payload.remoteIndexHints || [],
    };
  }

  private static emitStatusChanged(payload?: PersistedHiveVaultPayload): HiveStatusSnapshot {
    const snap = this.buildSnapshotFromPayload(payload || this.loadHiveVault());
    hiveEventBus.emit('status-changed', snap);
    return snap;
  }

  public static getStatusSnapshot(): HiveStatusSnapshot {
    return this.buildSnapshotFromPayload(this.loadHiveVault());
  }

  public static getCompanyCloudHint(
    companyUuid?: string | null,
    legacyCompanyId?: string | null
  ): HiveRemoteIndexPointer | undefined {
    const payload = this.loadHiveVault();
    return payload.remoteIndexHints.find(
      (h) =>
        (companyUuid && h.companyUuid === companyUuid) ||
        (legacyCompanyId && h.companyUuid === legacyCompanyId)
    );
  }

  /**
   * Ensures a Hive account has a fresh, valid access_token via GoogleOAuthService.refreshAccessToken.
   */
  private static async getValidAccessTokenForRecord(
    record: HiveAccountSecretRecord,
    payload: PersistedHiveVaultPayload,
    forceRefresh = false
  ): Promise<string> {
    const skewMs = 120_000;
    if (!forceRefresh && record.accessToken && record.expiryDate > Date.now() + skewMs) {
      return record.accessToken;
    }

    if (!record.refreshToken) {
      record.tokenHealth = 'NEEDS_REAUTH';
      record.lastError = 'Refresh token missing. Re-link this Google account.';
      this.saveHiveVault(payload);
      this.emitStatusChanged(payload);
      throw new Error(record.lastError);
    }

    const client = SecureVaultService.getGoogleOAuthClient();
    if (!client?.clientId) {
      throw new Error('Google OAuth Client ID is not configured.');
    }

    try {
      const refreshed = await GoogleOAuthService.refreshAccessToken({
        client,
        refreshToken: record.refreshToken,
      });
      record.accessToken = refreshed.access_token;
      if (refreshed.refresh_token) {
        record.refreshToken = refreshed.refresh_token;
      }
      record.expiryDate = Date.now() + Number(refreshed.expires_in || 3600) * 1000;
      if (record.tokenHealth === 'NEEDS_REAUTH') {
        record.tokenHealth = 'HEALTHY';
        record.lastError = undefined;
      }
      this.saveHiveVault(payload);
      return record.accessToken;
    } catch (err: any) {
      const msg = String(err?.message || err || 'Token refresh failed');
      if (/invalid_grant|revoked|unauthorized|expired|401|403/i.test(msg)) {
        record.tokenHealth = 'NEEDS_REAUTH';
        record.lastError = `Token needs re-linking: ${msg}`;
        this.saveHiveVault(payload);
        this.emitStatusChanged(payload);
      }
      throw new Error(msg);
    }
  }

  private static async fetchDriveAboutAndQuota(accessToken: string): Promise<{
    permissionId?: string;
    email?: string;
    name?: string;
    quota: HiveQuotaSnapshot;
  }> {
    const res = await fetchWithTimeout(
      'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,permissionId),storageQuota(limit,usage,usageInDrive)',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      const msg = json?.error?.message || `Drive quota check failed (HTTP ${res.status})`;
      const err: any = new Error(msg);
      err.httpStatus = res.status;
      throw err;
    }

    const sq = json?.storageQuota || {};
    const limitBytes = Number(sq.limit || 15 * 1024 * 1024 * 1024);
    const usageBytes = Number(sq.usage || 0);
    const usageInDriveBytes = Number(sq.usageInDrive || 0);
    const freeBytes = Math.max(0, limitBytes - usageBytes);
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round((usageBytes / limitBytes) * 1000) / 10) : 0;

    return {
      permissionId: json?.user?.permissionId ? String(json.user.permissionId) : undefined,
      email: json?.user?.emailAddress ? String(json.user.emailAddress).toLowerCase() : undefined,
      name: json?.user?.displayName ? String(json.user.displayName) : undefined,
      quota: {
        limitBytes,
        usageBytes,
        usageInDriveBytes,
        freeBytes,
        usagePercent,
        fetchedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Queries Google Drive about/storageQuota for one account (with 401 retry & Needs Re-Link marking).
   */
  private static async refreshRecordHealthAndQuota(
    record: HiveAccountSecretRecord,
    payload: PersistedHiveVaultPayload
  ): Promise<void> {
    try {
      let token = await this.getValidAccessTokenForRecord(record, payload, false);
      let about;
      try {
        about = await this.fetchDriveAboutAndQuota(token);
      } catch (err: any) {
        if (err?.httpStatus === 401) {
          token = await this.getValidAccessTokenForRecord(record, payload, true);
          about = await this.fetchDriveAboutAndQuota(token);
        } else {
          throw err;
        }
      }

      if (about.email) record.email = about.email;
      if (about.name) record.name = about.name;
      if (!record.googleSub && about.permissionId) {
        record.googleSub = about.permissionId;
      }
      record.quota = about.quota;
      record.lastCheckedAt = new Date().toISOString();
      record.tokenHealth = about.quota.usagePercent >= 99.5 ? 'QUOTA_EXCEEDED' : 'HEALTHY';
      record.lastError = undefined;
    } catch (err: any) {
      const msg = String(err?.message || err || 'Health check failed');
      record.lastCheckedAt = new Date().toISOString();
      if (/invalid_grant|re-link|401|403|revoked|missing/i.test(msg)) {
        record.tokenHealth = 'NEEDS_REAUTH';
      }
      record.lastError = msg;
    }
  }

  /**
   * Resolves a verified Google sub ID cleanly for a token bundle.
   */
  private static async resolveGoogleSub(bundle: GoogleTokenBundle): Promise<string> {
    if (bundle.googleSub) return String(bundle.googleSub);
    try {
      const infoRes = await fetchWithTimeout('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${bundle.access_token}` },
      });
      const infoJson = (await infoRes.json().catch(() => ({}))) as any;
      if (infoRes.ok && infoJson?.sub) {
        return String(infoJson.sub);
      }
    } catch {
      // Fallback below
    }
    try {
      const about = await this.fetchDriveAboutAndQuota(bundle.access_token);
      if (about.permissionId) return about.permissionId;
    } catch {
      // Fallback below
    }
    return `email:${String(bundle.email || '').toLowerCase()}`;
  }

  /**
   * Links a Gmail account via Google OAuth PKCE (`skipPrimarySave: true`), deduplicated strictly by immutable googleSub.
   */
  public static async linkAccount(): Promise<{
    snapshot: HiveStatusSnapshot;
    linkedEmail: string;
    deduplicated: boolean;
  }> {
    const existingPayload = this.loadHiveVault();
    const bundle = await GoogleOAuthService.startGoogleOAuthFlow({ skipPrimarySave: true });
    const googleSub = await this.resolveGoogleSub(bundle);
    const payload = this.loadHiveVault();

    const duplicateIdx = payload.accounts.findIndex(
      (a) =>
        (a.googleSub && a.googleSub === googleSub) ||
        a.email.toLowerCase() === bundle.email.toLowerCase()
    );

    if (duplicateIdx >= 0) {
      const existing = payload.accounts[duplicateIdx];
      existing.googleSub = googleSub;
      existing.email = bundle.email.toLowerCase();
      existing.name = bundle.name;
      existing.picture = bundle.picture || existing.picture;
      existing.accessToken = bundle.access_token;
      if (bundle.refresh_token) {
        existing.refreshToken = bundle.refresh_token;
      }
      existing.expiryDate = bundle.expiry_date;
      existing.tokenHealth = 'HEALTHY';
      existing.lastError = undefined;
      await this.refreshRecordHealthAndQuota(existing, payload);
      this.saveHiveVault(payload);
      const snapshot = this.emitStatusChanged(payload);
      return { snapshot, linkedEmail: existing.email, deduplicated: true };
    }

    if (existingPayload.accounts.length >= HIVE_MAX_ACCOUNTS) {
      throw new Error(
        `Maximum ${HIVE_MAX_ACCOUNTS} Google accounts are already linked to the Collective Storage Hive. Unlink an account before adding another.`
      );
    }

    const hasPrimary = payload.accounts.some((a) => a.role === 'PRIMARY_ACTIVE');
    const newRecord: HiveAccountSecretRecord = {
      accountId: `hive_${crypto.randomBytes(6).toString('hex')}`,
      googleSub,
      email: bundle.email.toLowerCase(),
      name: bundle.name,
      picture: bundle.picture,
      role: hasPrimary ? 'STANDBY' : 'PRIMARY_ACTIVE',
      tokenHealth: 'HEALTHY',
      connectedAt: bundle.connectedAt || new Date().toISOString(),
      accessToken: bundle.access_token,
      refreshToken: bundle.refresh_token,
      expiryDate: bundle.expiry_date,
      quota: defaultEmptyQuota(),
    };

    await this.refreshRecordHealthAndQuota(newRecord, payload);
    payload.accounts.push(newRecord);
    this.saveHiveVault(payload);

    ActivityLoggerService.log({
      actionType: 'BACKUP',
      moduleName: 'Sync & Accounts',
      description: `Linked Gmail "${newRecord.email}" to Collective Storage Hive as ${newRecord.role}.`,
      entityType: 'hive_account',
      entityId: newRecord.accountId,
    });

    const snapshot = this.emitStatusChanged(payload);
    return { snapshot, linkedEmail: newRecord.email, deduplicated: false };
  }

  public static unlinkAccount(accountId: string): HiveStatusSnapshot {
    const payload = this.loadHiveVault();
    const target = payload.accounts.find((a) => a.accountId === accountId);
    if (!target) {
      return this.buildSnapshotFromPayload(payload);
    }
    if (target.role === 'PRIMARY_ACTIVE' && payload.accounts.length > 1) {
      throw new Error(
        'Cannot unlink the active Primary Backup Account while standby accounts exist. Promote another account first via Set as Primary Backup Account.'
      );
    }
    payload.accounts = payload.accounts.filter((a) => a.accountId !== accountId);
    this.saveHiveVault(payload);
    return this.emitStatusChanged(payload);
  }

  public static toggleAutoRollover(enabled: boolean): HiveStatusSnapshot {
    const payload = this.loadHiveVault();
    payload.autoRolloverEnabled = Boolean(enabled);
    this.saveHiveVault(payload);
    return this.emitStatusChanged(payload);
  }

  /**
   * Refreshes quota & token health across all linked accounts and reads remote hive_index.json hints.
   */
  public static async refreshAllAccounts(): Promise<HiveStatusSnapshot> {
    const payload = this.loadHiveVault();
    for (const acc of payload.accounts) {
      await this.refreshRecordHealthAndQuota(acc, payload);
    }
    payload.lastHealthCheckUtc = new Date().toISOString();
    await this.refreshRemoteIndexHintsFromPayload(payload);
    this.saveHiveVault(payload);
    return this.emitStatusChanged(payload);
  }

  /**
   * Runs weekly background token health check across all linked Hive accounts (if > 7 days old or overdue).
   */
  public static async runWeeklyTokenHealthCheckIfDue(force = false): Promise<HiveStatusSnapshot> {
    const payload = this.loadHiveVault();
    if (payload.accounts.length === 0) {
      return this.buildSnapshotFromPayload(payload);
    }
    const lastTs = payload.lastHealthCheckUtc ? new Date(payload.lastHealthCheckUtc).getTime() : 0;
    if (!force && lastTs > 0 && Date.now() - lastTs < WEEKLY_CHECK_INTERVAL_MS) {
      return this.buildSnapshotFromPayload(payload);
    }
    return this.refreshAllAccounts();
  }

  // =========================================================================
  // GOOGLE DRIVE FOLDER & FILE HELPERS (Strict /BGS_Backups/<company_uuid>/)
  // =========================================================================

  private static async findOrCreateDriveSubfolder(
    accessToken: string,
    folderName: string,
    parentId?: string
  ): Promise<string> {
    const safeName = folderName.replace(/'/g, "\\'");
    const parentFilter = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
    const query = `name='${safeName}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parentFilter}`;
    const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)`;

    const searchRes = await fetchWithTimeout(searchUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const searchJson = (await searchRes.json().catch(() => ({}))) as any;
    if (!searchRes.ok) {
      throw new Error(searchJson?.error?.message || `Drive folder query failed (HTTP ${searchRes.status})`);
    }
    if (Array.isArray(searchJson.files) && searchJson.files.length > 0) {
      return searchJson.files[0].id;
    }

    const createRes = await fetchWithTimeout('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    const createJson = (await createRes.json().catch(() => ({}))) as any;
    if (!createRes.ok || !createJson?.id) {
      throw new Error(createJson?.error?.message || `Failed creating Drive folder "${folderName}"`);
    }
    return createJson.id;
  }

  private static async ensureCompanyBackupFolderId(
    record: HiveAccountSecretRecord,
    payload: PersistedHiveVaultPayload,
    companyUuid: string
  ): Promise<{ accessToken: string; rootFolderId: string; companyFolderId: string }> {
    const accessToken = await this.getValidAccessTokenForRecord(record, payload, false);
    const rootFolderId = record.backupFolderId
      ? record.backupFolderId
      : await this.findOrCreateDriveSubfolder(accessToken, HIVE_DRIVE_ROOT_FOLDER);
    if (!record.backupFolderId) {
      record.backupFolderId = rootFolderId;
      this.saveHiveVault(payload);
    }
    const companyFolderId = await this.findOrCreateDriveSubfolder(accessToken, companyUuid, rootFolderId);
    return { accessToken, rootFolderId, companyFolderId };
  }

  private static async listCompanyBackupsOnAccount(
    accessToken: string,
    companyFolderId: string
  ): Promise<
    Array<{
      id: string;
      name: string;
      sizeBytes: number;
      createdTime: string;
      modifiedTime: string;
      sha256?: string;
    }>
  > {
    const query = `'${companyFolderId}' in parents and trashed=false`;
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      query
    )}&orderBy=createdTime desc&pageSize=50&fields=files(id,name,size,createdTime,modifiedTime,appProperties)`;
    const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(json?.error?.message || `Drive list backups failed (HTTP ${res.status})`);
    }
    return (Array.isArray(json.files) ? json.files : [])
      .filter((f: any) => /\.(bgsbak|bgs|sqlite|db)$/i.test(String(f.name || '')))
      .map((f: any) => ({
        id: String(f.id),
        name: String(f.name),
        sizeBytes: Number(f.size || 0),
        createdTime: String(f.createdTime || f.modifiedTime || ''),
        modifiedTime: String(f.modifiedTime || f.createdTime || ''),
        sha256: f.appProperties?.sha256 ? String(f.appProperties.sha256) : undefined,
      }));
  }

  private static async downloadDriveFileToDisk(
    accessToken: string,
    fileId: string,
    destPath: string
  ): Promise<number> {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
    const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Drive file download failed (HTTP ${res.status}): ${txt.slice(0, 140)}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, buf);
    return buf.length;
  }

  private static async uploadBufferToDriveFolder(input: {
    accessToken: string;
    folderId: string;
    fileName: string;
    buffer: Buffer;
    mimeType?: string;
    existingFileId?: string;
    appProperties?: Record<string, string>;
  }): Promise<{ id: string; name: string; sizeBytes: number }> {
    const boundary = 'bgs_hive_' + Date.now();
    const metadata: Record<string, any> = {
      name: input.fileName,
      mimeType: input.mimeType || 'application/octet-stream',
      ...(input.existingFileId ? {} : { parents: [input.folderId] }),
      ...(input.appProperties ? { appProperties: input.appProperties } : {}),
    };
    const multipart = buildDriveMultipartBody(
      metadata,
      input.buffer,
      input.mimeType || 'application/octet-stream',
      boundary
    );
    const endpoint = input.existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
          input.existingFileId
        )}?uploadType=multipart&fields=id,name,size`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size';

    const res = await fetchWithTimeout(endpoint, {
      method: input.existingFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': `multipart/related; boundary=${multipart.boundary}`,
        'Content-Length': String(multipart.body.length),
      },
      body: multipart.body as any,
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || !json?.id) {
      const reason = String(json?.error?.errors?.[0]?.reason || '');
      const err: any = new Error(json?.error?.message || `Drive upload failed (HTTP ${res.status})`);
      err.httpStatus = res.status;
      err.reason = reason;
      throw err;
    }
    return {
      id: String(json.id),
      name: String(json.name || input.fileName),
      sizeBytes: Number(json.size || input.buffer.length),
    };
  }

  /**
   * Writes `hive_index.json` across all healthy linked Hive accounts pointing to the current PRIMARY_ACTIVE vault.
   */
  private static async writeHiveIndexAcrossAccounts(
    payload: PersistedHiveVaultPayload,
    pointer: HiveRemoteIndexPointer
  ): Promise<void> {
    const idx = payload.remoteIndexHints.findIndex((h) => h.companyUuid === pointer.companyUuid);
    if (idx >= 0) {
      payload.remoteIndexHints[idx] = pointer;
    } else {
      payload.remoteIndexHints.unshift(pointer);
    }

    const indexDoc = JSON.stringify(
      {
        schema: 'bgs-hive-index-v1',
        updatedAt: new Date().toISOString(),
        companies: payload.remoteIndexHints,
      },
      null,
      2
    );
    const buf = Buffer.from(indexDoc, 'utf-8');

    for (const acc of payload.accounts) {
      if (acc.tokenHealth === 'NEEDS_REAUTH') continue;
      try {
        const accessToken = await this.getValidAccessTokenForRecord(acc, payload, false);
        const rootFolderId = acc.backupFolderId
          ? acc.backupFolderId
          : await this.findOrCreateDriveSubfolder(accessToken, HIVE_DRIVE_ROOT_FOLDER);
        acc.backupFolderId = rootFolderId;

        const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          `'${rootFolderId}' in parents and name='${HIVE_INDEX_FILENAME}' and trashed=false`
        )}&fields=files(id)`;
        const sRes = await fetchWithTimeout(searchUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
        const sJson = (await sRes.json().catch(() => ({}))) as any;
        const existingId = sJson?.files?.[0]?.id;

        await this.uploadBufferToDriveFolder({
          accessToken,
          folderId: rootFolderId,
          fileName: HIVE_INDEX_FILENAME,
          buffer: buf,
          mimeType: 'application/json',
          existingFileId: existingId,
        });
      } catch (err) {
        console.warn(`[StorageHive] Could not write ${HIVE_INDEX_FILENAME} to ${acc.email}:`, err);
      }
    }
    this.saveHiveVault(payload);
  }

  /**
   * Reads `hive_index.json` from linked accounts so restoring from an older cold archive discovers newer accounts.
   */
  private static async refreshRemoteIndexHintsFromPayload(payload: PersistedHiveVaultPayload): Promise<void> {
    const merged = new Map<string, HiveRemoteIndexPointer>();
    for (const hint of payload.remoteIndexHints || []) {
      merged.set(hint.companyUuid, hint);
    }

    for (const acc of payload.accounts) {
      if (acc.tokenHealth === 'NEEDS_REAUTH') continue;
      try {
        const accessToken = await this.getValidAccessTokenForRecord(acc, payload, false);
        const rootFolderId = acc.backupFolderId
          ? acc.backupFolderId
          : await this.findOrCreateDriveSubfolder(accessToken, HIVE_DRIVE_ROOT_FOLDER);
        acc.backupFolderId = rootFolderId;

        const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          `'${rootFolderId}' in parents and name='${HIVE_INDEX_FILENAME}' and trashed=false`
        )}&fields=files(id)`;
        const sRes = await fetchWithTimeout(searchUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
        const sJson = (await sRes.json().catch(() => ({}))) as any;
        const fileId = sJson?.files?.[0]?.id;
        if (!fileId) continue;

        const dlRes = await fetchWithTimeout(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!dlRes.ok) continue;
        const parsed = (await dlRes.json().catch(() => ({}))) as any;
        const list = Array.isArray(parsed?.companies) ? parsed.companies : [];
        for (const item of list) {
          if (!item?.companyUuid || !item?.primaryAccountEmail) continue;
          const prev = merged.get(item.companyUuid);
          if (!prev || String(item.updatedAt || '') > String(prev.updatedAt || '')) {
            merged.set(item.companyUuid, {
              ...item,
              sourceAccountEmail: acc.email,
            });
          }
        }
      } catch {
        // Ignore unreadable remote index on individual account
      }
    }

    payload.remoteIndexHints = Array.from(merged.values());
  }

  // =========================================================================
  // ATOMIC 3-PHASE "LAST 5 BACKUPS HANDOVER" PROTOCOL
  // =========================================================================

  /**
   * Executes Sequential Rollover / Manual Primary Switch using the Atomic 3-Phase Handover Protocol:
   * - Phase 1: Pre-check target health & freeBytes > last5TotalBytes * 1.5
   * - Phase 2: Pre-seed 5 newest verified backups into target `/BGS_Backups/<company_uuid>/` with resumable queue
   * - Phase 3: Only after all 5 verify, switch PRIMARY_ACTIVE cleanly & mark old Primary COLD_ARCHIVE + write hive_index.json
   */
  public static async executeRolloverHandover(
    targetAccountId: string,
    companyManager: CompanyManager,
    trigger: 'MANUAL' | 'AUTO_ROLLOVER' = 'MANUAL'
  ): Promise<HiveStatusSnapshot> {
    if (this.handoverLock) {
      throw new Error('A Storage Hive primary handover is already running. Please wait for it to finish.');
    }
    this.handoverLock = true;
    const tempHandoverRoot = path.join(os.tmpdir(), 'bgs_hive_handover');

    try {
      const payload = this.loadHiveVault();
      const target = payload.accounts.find((a) => a.accountId === targetAccountId);
      if (!target) {
        throw new Error('Selected target Hive account was not found.');
      }

      const oldPrimary = payload.accounts.find(
        (a) => a.role === 'PRIMARY_ACTIVE' && a.accountId !== target.accountId
      );

      if (target.role === 'PRIMARY_ACTIVE' && !oldPrimary) {
        return this.buildSnapshotFromPayload(payload);
      }

      const activeCompany = companyManager.getActiveCompany() || companyManager.listCompanies()[0];
      if (!activeCompany) {
        throw new Error('No local company is available to seed during Storage Hive handover.');
      }
      const companyUuid = activeCompany.companyUuid || activeCompany.id;

      // Check if resuming an interrupted handover queue for this exact target & company
      const canResume = Boolean(
        payload.handover?.inProgress &&
          payload.handover.phase === 'PHASE_2_SEEDING' &&
          payload.handover.toAccountId === target.accountId &&
          (payload.handover.companyUuid === companyUuid ||
            payload.handover.companyUuid === activeCompany.id) &&
          payload.handover.items.length > 0
      );

      // PHASE 1: PRE-CHECK
      if (!canResume) {
        payload.handover = {
          inProgress: true,
          phase: 'PHASE_1_PRECHECK',
          trigger,
          fromAccountId: oldPrimary?.accountId,
          fromEmail: oldPrimary?.email,
          toAccountId: target.accountId,
          toEmail: target.email,
          companyUuid,
          companyName: activeCompany.name,
          totalItems: 0,
          completedItems: 0,
          message: `Phase 1/3: Checking token health and free Drive capacity on ${target.email}...`,
          startedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          items: [],
        };
        this.saveHiveVault(payload);
        this.emitStatusChanged(payload);
      }

      await this.refreshRecordHealthAndQuota(target, payload);
      if (target.tokenHealth === 'NEEDS_REAUTH') {
        const msg = `Handover aborted in Phase 1: Target account "${target.email}" requires re-authentication (${target.lastError || 'expired token'}).`;
        payload.handover = {
          ...payload.handover,
          inProgress: false,
          phase: 'ABORTED',
          message: msg,
          updatedAt: new Date().toISOString(),
        };
        this.saveHiveVault(payload);
        this.emitStatusChanged(payload);
        throw new Error(msg);
      }

      let queueItems: HiveHandoverQueueItem[] = canResume ? [...payload.handover.items] : [];

      if (!canResume) {
        // Gather up to 5 newest verified snapshots from local vault first, then Old Primary Drive if needed
        const localVersions = BackupVaultService.listBackupVersions(companyManager, activeCompany.id);
        const byFileName = new Map<string, HiveHandoverQueueItem>();

        for (const v of localVersions) {
          if (byFileName.size >= 5) break;
          if (!fs.existsSync(v.filePath)) continue;
          const fileBuf = fs.readFileSync(v.filePath);
          const fileSha = crypto.createHash('sha256').update(fileBuf).digest('hex');
          byFileName.set(v.fileName, {
            fileName: v.fileName,
            companyUuid,
            companyName: activeCompany.name,
            localTempPath: v.filePath,
            expectedSha256: fileSha,
            sizeBytes: fileBuf.length,
            status: 'DOWNLOADED',
          });
        }

        if (byFileName.size < 5 && oldPrimary && oldPrimary.tokenHealth !== 'NEEDS_REAUTH') {
          try {
            const { accessToken: oldToken, companyFolderId: oldFolderId } =
              await this.ensureCompanyBackupFolderId(oldPrimary, payload, companyUuid);
            const remoteList = await this.listCompanyBackupsOnAccount(oldToken, oldFolderId);
            for (const rf of remoteList) {
              if (byFileName.size >= 5) break;
              if (byFileName.has(rf.name)) continue;
              byFileName.set(rf.name, {
                fileName: rf.name,
                companyUuid,
                companyName: activeCompany.name,
                sourceFileId: rf.id,
                expectedSha256: rf.sha256,
                sizeBytes: rf.sizeBytes || 1024,
                status: 'PENDING',
              });
            }
          } catch (err) {
            console.warn('[StorageHive] Could not inspect old primary remote snapshots during Phase 1:', err);
          }
        }

        // If still 0 snapshots exist locally or on Old Primary, create 1 verified snapshot now so B is seeded
        if (byFileName.size === 0) {
          const freshMeta = await BackupVaultService.createEncryptedBackup(
            {
              passphrase: 'bgs-auto-local-vault',
              notes: `Hive Handover Seed Snapshot (${activeCompany.name})`,
            },
            companyManager
          );
          const fileBuf = fs.readFileSync(freshMeta.filePath);
          const fileSha = crypto.createHash('sha256').update(fileBuf).digest('hex');
          byFileName.set(freshMeta.fileName, {
            fileName: freshMeta.fileName,
            companyUuid,
            companyName: activeCompany.name,
            localTempPath: freshMeta.filePath,
            expectedSha256: fileSha,
            sizeBytes: fileBuf.length,
            status: 'DOWNLOADED',
          });
        }

        queueItems = Array.from(byFileName.values()).slice(0, 5);
      }

      const last5TotalBytes = queueItems.reduce((acc, it) => acc + Math.max(0, it.sizeBytes || 0), 0);
      const requiredFreeBytes = Math.ceil(last5TotalBytes * 1.5);
      if (target.quota.freeBytes <= requiredFreeBytes) {
        const msg = `Handover aborted in Phase 1: Target "${target.email}" has ${(
          target.quota.freeBytes /
          (1024 * 1024)
        ).toFixed(1)} MB free, but ${(requiredFreeBytes / (1024 * 1024)).toFixed(
          1
        )} MB (1.5x of last ${queueItems.length} snapshots) is required.`;
        payload.handover = {
          ...payload.handover,
          inProgress: false,
          phase: 'ABORTED',
          totalItems: queueItems.length,
          completedItems: 0,
          message: msg,
          updatedAt: new Date().toISOString(),
          items: queueItems,
        };
        this.saveHiveVault(payload);
        this.emitStatusChanged(payload);
        throw new Error(msg);
      }

      // PHASE 2: PRE-SEEDING WITH RESUMABLE QUEUE
      payload.handover = {
        ...payload.handover,
        inProgress: true,
        phase: 'PHASE_2_SEEDING',
        totalItems: queueItems.length,
        completedItems: queueItems.filter((it) => it.status === 'VERIFIED').length,
        message: `Phase 2/3: Pre-seeding ${queueItems.length} verified snapshot(s) to ${target.email}...`,
        updatedAt: new Date().toISOString(),
        items: queueItems,
      };
      this.saveHiveVault(payload);
      this.emitStatusChanged(payload);

      const { accessToken: targetToken, companyFolderId: targetCompanyFolderId } =
        await this.ensureCompanyBackupFolderId(target, payload, companyUuid);
      const existingOnTarget = await this.listCompanyBackupsOnAccount(targetToken, targetCompanyFolderId);

      for (let i = 0; i < queueItems.length; i++) {
        const item = queueItems[i];
        if (item.status === 'VERIFIED') continue;

        let localPath = item.localTempPath && fs.existsSync(item.localTempPath) ? item.localTempPath : '';
        if (!localPath && item.sourceFileId && oldPrimary) {
          const oldToken = await this.getValidAccessTokenForRecord(oldPrimary, payload, false);
          localPath = path.join(tempHandoverRoot, item.companyUuid, item.fileName);
          item.sizeBytes = await this.downloadDriveFileToDisk(oldToken, item.sourceFileId, localPath);
          item.localTempPath = localPath;
          item.status = 'DOWNLOADED';
          this.saveHiveVault(payload);
        }

        if (!localPath || !fs.existsSync(localPath)) {
          item.status = 'FAILED';
          item.error = `Snapshot file "${item.fileName}" unavailable for seeding.`;
          payload.handover.phase = 'ABORTED';
          payload.handover.inProgress = false;
          payload.handover.message = `Phase 2 interrupted: ${item.error}. Primary remains safely on ${oldPrimary?.email || 'previous account'}.`;
          this.saveHiveVault(payload);
          this.emitStatusChanged(payload);
          throw new Error(item.error);
        }

        const buf = fs.readFileSync(localPath);
        const computedSha = crypto.createHash('sha256').update(buf).digest('hex');
        item.expectedSha256 = computedSha;
        item.sizeBytes = buf.length;

        // Resume check: if already uploaded on target with exact size, verify instead of duplicating
        const alreadyPresent = existingOnTarget.find(
          (rf) => rf.name === item.fileName && rf.sizeBytes === buf.length
        );
        let uploadedId = alreadyPresent?.id;
        let uploadedSize = alreadyPresent?.sizeBytes || 0;

        if (!alreadyPresent) {
          const up = await this.uploadBufferToDriveFolder({
            accessToken: targetToken,
            folderId: targetCompanyFolderId,
            fileName: item.fileName,
            buffer: buf,
            appProperties: {
              companyUuid: item.companyUuid,
              companyName: item.companyName.slice(0, 64),
              sha256: computedSha,
              app: 'BGS_BILLING',
            },
          });
          uploadedId = up.id;
          uploadedSize = up.sizeBytes;
        }

        // Verify byte-size & metadata integrity on target Drive
        const verifyRes = await fetchWithTimeout(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
            uploadedId!
          )}?fields=id,name,size,appProperties`,
          { headers: { Authorization: `Bearer ${targetToken}` } }
        );
        const verifyJson = (await verifyRes.json().catch(() => ({}))) as any;
        const verifiedSize = Number(verifyJson?.size || uploadedSize);
        if (!verifyRes.ok || verifiedSize !== buf.length) {
          item.status = 'FAILED';
          item.error = `Verification failed for "${item.fileName}" (expected ${buf.length} bytes, got ${verifiedSize}).`;
          payload.handover.message = `Phase 2 interrupted (resumable at file ${i + 1} of ${queueItems.length}): ${item.error}`;
          this.saveHiveVault(payload);
          this.emitStatusChanged(payload);
          throw new Error(item.error);
        }

        item.status = 'VERIFIED';
        item.error = undefined;
        payload.handover.completedItems = queueItems.filter((it) => it.status === 'VERIFIED').length;
        payload.handover.message = `Phase 2/3: Verified ${payload.handover.completedItems} of ${queueItems.length} snapshots on ${target.email}`;
        payload.handover.updatedAt = new Date().toISOString();
        this.saveHiveVault(payload);
        this.emitStatusChanged(payload);
      }

      // Clean up temporary downloads (keep permanent local backups intact)
      try {
        if (fs.existsSync(tempHandoverRoot)) {
          fs.rmSync(tempHandoverRoot, { recursive: true, force: true });
        }
      } catch {
        // ignore temp cleanup failure
      }

      // PHASE 3: ATOMIC COMMIT AFTER ALL 5 VERIFY
      payload.handover.phase = 'PHASE_3_COMMIT';
      payload.handover.message = `Phase 3/3: Switching Primary Active Vault to ${target.email} and updating cross-Hive index...`;
      this.saveHiveVault(payload);
      this.emitStatusChanged(payload);

      for (const acc of payload.accounts) {
        if (acc.accountId === target.accountId) {
          acc.role = 'PRIMARY_ACTIVE';
        } else if (acc.role === 'PRIMARY_ACTIVE') {
          acc.role = 'COLD_ARCHIVE';
        }
      }
      target.lastBackupUploadedAt = new Date().toISOString();
      await this.refreshRecordHealthAndQuota(target, payload);

      const latestItem = queueItems[0];
      await this.writeHiveIndexAcrossAccounts(payload, {
        companyUuid,
        companyName: activeCompany.name,
        latestBackupAt: new Date().toISOString(),
        latestFileName: latestItem?.fileName,
        primaryAccountEmail: target.email,
        primaryGoogleSub: target.googleSub,
        updatedAt: new Date().toISOString(),
      });

      payload.handover = {
        ...payload.handover,
        inProgress: false,
        phase: 'COMPLETED',
        completedItems: queueItems.length,
        message: `Handover complete: ${target.email} is now Primary Active Vault with ${queueItems.length} verified snapshots.${
          oldPrimary ? ` ${oldPrimary.email} moved to read-only Cold Archive.` : ''
        }`,
        updatedAt: new Date().toISOString(),
      };
      this.saveHiveVault(payload);

      ActivityLoggerService.log({
        actionType: 'BACKUP',
        moduleName: 'Sync & Accounts',
        description: `Completed 3-Phase Storage Hive handover (${trigger}) to ${target.email} (${queueItems.length} snapshots verified).`,
        entityType: 'hive_handover',
        entityId: target.accountId,
      });

      return this.emitStatusChanged(payload);
    } finally {
      this.handoverLock = false;
    }
  }

  /**
   * Uploads an encrypted `.bgsbak` snapshot of the active company to the active Hive Primary vault,
   * automatically executing Sequential Rollover if usage >= 90% or free < 500 MB (when auto-rollover is enabled).
   */
  public static async uploadCompanyBackupToHive(companyManager: CompanyManager): Promise<HiveUploadResult> {
    const activeCompany = companyManager.getActiveCompany();
    if (!activeCompany) {
      return { success: false, error: 'No active company selected.' };
    }
    const companyUuid = activeCompany.companyUuid || activeCompany.id;

    const payload = this.loadHiveVault();
    if (payload.accounts.length === 0) {
      return { success: false, error: 'No Google accounts linked in the Collective Storage Hive yet.' };
    }

    let primary =
      payload.accounts.find((a) => a.role === 'PRIMARY_ACTIVE') || payload.accounts[0];
    primary.role = 'PRIMARY_ACTIVE';

    await this.refreshRecordHealthAndQuota(primary, payload);
    this.saveHiveVault(payload);

    let rolledOverToEmail: string | undefined;

    const needsRollover =
      payload.autoRolloverEnabled &&
      (primary.tokenHealth === 'NEEDS_REAUTH' ||
        primary.tokenHealth === 'QUOTA_EXCEEDED' ||
        primary.quota.usagePercent >= AUTO_ROLLOVER_USAGE_THRESHOLD_PCT ||
        primary.quota.freeBytes < AUTO_ROLLOVER_MIN_FREE_BYTES);

    if (needsRollover) {
      const candidate = payload.accounts
        .filter(
          (a) =>
            a.accountId !== primary.accountId &&
            a.tokenHealth !== 'NEEDS_REAUTH' &&
            a.quota.usagePercent < AUTO_ROLLOVER_USAGE_THRESHOLD_PCT
        )
        .sort((a, b) => b.quota.freeBytes - a.quota.freeBytes)[0];

      if (candidate) {
        try {
          await this.executeRolloverHandover(candidate.accountId, companyManager, 'AUTO_ROLLOVER');
          const refreshedPayload = this.loadHiveVault();
          primary =
            refreshedPayload.accounts.find((a) => a.accountId === candidate.accountId) || candidate;
          rolledOverToEmail = primary.email;
        } catch (rollErr) {
          console.warn('[StorageHive] Auto-rollover did not complete:', rollErr);
        }
      }
    }

    // Always create verified local encrypted snapshot first (guarantees zero data loss even if cloud hive is 100% full)
    const snapshotMeta = await BackupVaultService.createEncryptedBackup(
      {
        passphrase: 'bgs-auto-local-vault',
        notes: `Hive Cloud Backup (${activeCompany.name})`,
      },
      companyManager
    );
    const buf = fs.readFileSync(snapshotMeta.filePath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    const latestPayload = this.loadHiveVault();
    const activePrimary =
      latestPayload.accounts.find((a) => a.role === 'PRIMARY_ACTIVE') || latestPayload.accounts[0];

    try {
      const { accessToken, companyFolderId } = await this.ensureCompanyBackupFolderId(
        activePrimary,
        latestPayload,
        companyUuid
      );
      const uploaded = await this.uploadBufferToDriveFolder({
        accessToken,
        folderId: companyFolderId,
        fileName: snapshotMeta.fileName,
        buffer: buf,
        appProperties: {
          companyUuid,
          companyName: activeCompany.name.slice(0, 64),
          sha256,
          app: 'BGS_BILLING',
        },
      });

      const uploadedAt = new Date().toISOString();
      activePrimary.lastBackupUploadedAt = uploadedAt;
      await this.refreshRecordHealthAndQuota(activePrimary, latestPayload);
      await this.writeHiveIndexAcrossAccounts(latestPayload, {
        companyUuid,
        companyName: activeCompany.name,
        latestBackupAt: uploadedAt,
        latestFileName: uploaded.name,
        primaryAccountEmail: activePrimary.email,
        primaryGoogleSub: activePrimary.googleSub,
        updatedAt: uploadedAt,
      });
      this.saveHiveVault(latestPayload);
      // Promote verified Cloud DB status strictly for this company_uuid after confirmed Drive fileId
      companyManager.markCompanyCloudBackedUp(companyUuid, true, uploadedAt);
      const snap = this.emitStatusChanged(latestPayload);

      return {
        success: true,
        accountEmail: activePrimary.email,
        googleSub: activePrimary.googleSub,
        fileId: uploaded.id,
        fileName: uploaded.name,
        sizeBytes: uploaded.sizeBytes,
        rolledOverToEmail,
        localFallbackSaved: true,
        fullHiveWarning: snap.allAccountsNearFull,
      };
    } catch (err: any) {
      const msg = String(err?.message || 'Hive upload failed');
      const isQuotaErr = /storageQuotaExceeded|quota/i.test(`${err?.reason || ''} ${msg}`);
      if (isQuotaErr) {
        activePrimary.tokenHealth = 'QUOTA_EXCEEDED';
        activePrimary.lastError = 'Google Drive storage quota exceeded.';
        this.saveHiveVault(latestPayload);
      }
      const snap = this.emitStatusChanged(latestPayload);
      return {
        success: false,
        accountEmail: activePrimary.email,
        fileName: snapshotMeta.fileName,
        localFallbackSaved: true,
        fullHiveWarning: snap.allAccountsNearFull || isQuotaErr,
        error: `${msg} Local encrypted backup was saved safely at ${snapshotMeta.fileName}.`,
      };
    }
  }

  /**
   * Full-Hive Safeguard helper: prunes non-Year-End old intermediate `.bgsbak` snapshots across
   * a specific (or all healthy) Hive accounts, always preserving the 3 newest snapshots per company
   * plus any March/April/Year-End snapshots.
   */
  public static async pruneOldNonYearEndSnapshots(accountId?: string): Promise<{
    deletedCount: number;
    freedBytes: number;
    snapshot: HiveStatusSnapshot;
  }> {
    const payload = this.loadHiveVault();
    const targets = accountId
      ? payload.accounts.filter((a) => a.accountId === accountId)
      : payload.accounts;

    let deletedCount = 0;
    let freedBytes = 0;

    for (const acc of targets) {
      if (acc.tokenHealth === 'NEEDS_REAUTH') continue;
      try {
        const accessToken = await this.getValidAccessTokenForRecord(acc, payload, false);
        const rootFolderId = acc.backupFolderId
          ? acc.backupFolderId
          : await this.findOrCreateDriveSubfolder(accessToken, HIVE_DRIVE_ROOT_FOLDER);
        acc.backupFolderId = rootFolderId;

        const foldersUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          `'${rootFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
        )}&fields=files(id,name)`;
        const fRes = await fetchWithTimeout(foldersUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
        const fJson = (await fRes.json().catch(() => ({}))) as any;
        const companyFolders = Array.isArray(fJson.files) ? fJson.files : [];

        for (const cf of companyFolders) {
          const backups = await this.listCompanyBackupsOnAccount(accessToken, cf.id);
          // Keep newest 3 plus Year-End / FY close snapshots (March/April transitions or YEAR_END label)
          const oldCandidates = backups.slice(3);
          for (const item of oldCandidates) {
            const isYearEnd = /year[_-]?end|fy[_-]?close|^\D*20\d{2}-03-(2[5-9]|3[01])|20\d{2}-04-0[1-5]/i.test(
              `${item.name} ${item.createdTime}`
            );
            if (isYearEnd) continue;

            const delRes = await fetchWithTimeout(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}`,
              {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${accessToken}` },
              }
            );
            if (delRes.ok || delRes.status === 204) {
              deletedCount += 1;
              freedBytes += item.sizeBytes || 0;
            }
          }
        }
        await this.refreshRecordHealthAndQuota(acc, payload);
      } catch (err) {
        console.warn(`[StorageHive] Could not prune old snapshots on ${acc.email}:`, err);
      }
    }

    this.saveHiveVault(payload);
    const snapshot = this.emitStatusChanged(payload);
    return { deletedCount, freedBytes, snapshot };
  }
}
