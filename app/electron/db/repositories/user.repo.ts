import crypto from 'crypto';
import { getDatabaseConnection, SQLiteConnection } from '../connection';
import {
  CentralSecuritySummary,
  CreateUserInput,
  CredentialType,
  CustomUserPermissions,
  TwoFactorMethod,
  User,
  UserRole,
} from '../../../src/types/user';
import { SecureVaultService } from '../../services/secure-vault.service';
import { SecurityService } from '../../services/security.service';
import { TwoFactorService } from '../../services/two-factor.service';
import { GoogleOAuthService } from '../../services/google-oauth.service';
import { GoogleCloudService } from '../../services/google-cloud.service';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { SyncEngineService, syncEventBus } from '../../services/sync-engine.service';
import {
  canRoleEditUser,
  evaluateUserSwitchPermission,
  normalizeRole,
} from '../../../src/utils/role-permissions';

interface PendingChallenge {
  userId: number;
  method: TwoFactorMethod;
  rememberDevice: boolean;
  expiresAt: number;
}

function hashLegacyPinSha256(pin: string): string {
  return crypto.createHash('sha256').update(pin).digest('hex');
}

function maskEmail(email?: string | null): string {
  if (!email || !email.includes('@')) return '';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}@${domain}`;
}

export class UserRepository {
  private db?: SQLiteConnection;
  private static pendingTotpSecrets: Map<number, { secret: string; expiresAt: number }> = new Map();
  private static pending2FAChallenges: Map<string, PendingChallenge> = new Map();

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private ensureCredentialColumns(conn: SQLiteConnection): void {
    try {
      const cols = conn.prepare('PRAGMA table_info(urp_users)').all() as Array<{ name: string }>;
      const names = new Set(cols.map((c) => c.name));
      if (!names.has('credential_type')) {
        conn.exec("ALTER TABLE urp_users ADD COLUMN credential_type TEXT NOT NULL DEFAULT 'PASSWORD';");
      }
      if (!names.has('credential_plain_enc')) {
        conn.exec('ALTER TABLE urp_users ADD COLUMN credential_plain_enc TEXT;');
      }
      if (!names.has('custom_permissions_json')) {
        conn.exec('ALTER TABLE urp_users ADD COLUMN custom_permissions_json TEXT;');
      }
      if (!names.has('require_auth_on_switch')) {
        conn.exec('ALTER TABLE urp_users ADD COLUMN require_auth_on_switch INTEGER NOT NULL DEFAULT 1;');
      }
    } catch {
      // ignore if table does not exist yet
    }
  }

  private parseCustomPermissions(raw?: string | null): CustomUserPermissions {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private validateAndPrepareCredential(
    role: string,
    credType: CredentialType,
    rawSecret: string,
    isUpdateWithExistingHash = false
  ): {
    effectiveType: CredentialType;
    plainEnc: string | null;
    passwordHash: string | null;
    passwordSalt: string | null;
    pinHash: string | null;
    pinSalt: string | null;
    requirePassword: boolean;
    preserveExistingHashes: boolean;
  } {
    if (credType === 'NONE') {
      if (role !== 'COUNTER_BILLER') {
        throw new Error(`${role} accounts require a PIN or Custom Password.`);
      }
      return {
        effectiveType: 'NONE',
        plainEnc: null,
        passwordHash: null,
        passwordSalt: null,
        pinHash: null,
        pinSalt: null,
        requirePassword: false,
        preserveExistingHashes: false,
      };
    }

    if (!rawSecret && isUpdateWithExistingHash) {
      return {
        effectiveType: credType,
        plainEnc: null,
        passwordHash: null,
        passwordSalt: null,
        pinHash: null,
        pinSalt: null,
        requirePassword: true,
        preserveExistingHashes: true,
      };
    }

    if (credType === 'PIN_4') {
      if (!/^\d{4}$/.test(rawSecret)) {
        throw new Error('4-Digit PIN must consist of exactly 4 numeric digits (0-9).');
      }
      const hashed = SecureVaultService.hashSecret(rawSecret);
      return {
        effectiveType: 'PIN_4',
        plainEnc: SecureVaultService.encryptSecret(rawSecret),
        passwordHash: hashed.hash,
        passwordSalt: hashed.salt,
        pinHash: `scrypt:${hashed.salt}:${hashed.hash}`,
        pinSalt: hashed.salt,
        requirePassword: true,
        preserveExistingHashes: false,
      };
    }

    if (credType === 'PIN_6') {
      if (!/^\d{6}$/.test(rawSecret)) {
        throw new Error('6-Digit PIN must consist of exactly 6 numeric digits (0-9).');
      }
      const hashed = SecureVaultService.hashSecret(rawSecret);
      return {
        effectiveType: 'PIN_6',
        plainEnc: SecureVaultService.encryptSecret(rawSecret),
        passwordHash: hashed.hash,
        passwordSalt: hashed.salt,
        pinHash: `scrypt:${hashed.salt}:${hashed.hash}`,
        pinSalt: hashed.salt,
        requirePassword: true,
        preserveExistingHashes: false,
      };
    }

    // Custom Password: any characters (letters, numbers, special symbols, spaces), minimum 4 chars
    if (!rawSecret || rawSecret.trim().length === 0 || rawSecret.length < 4) {
      throw new Error('Custom Password must be at least 4 characters long (supports letters, numbers, symbols, and spaces).');
    }
    const hashed = SecureVaultService.hashSecret(rawSecret);
    return {
      effectiveType: 'PASSWORD',
      plainEnc: SecureVaultService.encryptSecret(rawSecret),
      passwordHash: hashed.hash,
      passwordSalt: hashed.salt,
      pinHash: null,
      pinSalt: null,
      requirePassword: true,
      preserveExistingHashes: false,
    };
  }

  private getSetting(conn: SQLiteConnection, key: string, defaultValue = ''): string {
    try {
      const row = conn
        .prepare('SELECT setting_value FROM kb_settings WHERE setting_key = ?')
        .get(key) as { setting_value?: string } | undefined;
      return row?.setting_value ?? defaultValue;
    } catch {
      return defaultValue;
    }
  }

  private setSetting(conn: SQLiteConnection, key: string, value: string): void {
    conn
      .prepare(
        `INSERT INTO kb_settings (setting_key, setting_value)
         VALUES (?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
      )
      .run(key, value);
  }

  private isGoogleOtpAllowed(conn: SQLiteConnection): boolean {
    const otpEnabled = this.getSetting(conn, 'google_otp_enabled', '1');
    const gmailEnabled = this.getSetting(conn, 'google_gmail_enabled', '1');
    const otpActive = otpEnabled !== '0' && otpEnabled.toLowerCase() !== 'false';
    const gmailActive = gmailEnabled !== '0' && gmailEnabled.toLowerCase() !== 'false';
    if (otpActive || gmailActive) {
      return true;
    }
    // If both toggles were switched off manually, still allow connected Google OAuth when no SMTP fallback exists
    const tokens = SecureVaultService.getGoogleTokens();
    const smtp = SecureVaultService.getSmtpConfig();
    return Boolean(tokens && (tokens.access_token || tokens.refresh_token) && !smtp);
  }

  private mapUserRow(r: any): User {
    const role = normalizeRole(r.role || 'OWNER');
    const hasPassword = Boolean(r.password_hash && String(r.password_hash).length > 0);
    const hasPin = Boolean(r.pin_hash && String(r.pin_hash).length > 0);
    const rawRequirePwd =
      r.require_password === undefined || r.require_password === null
        ? role === 'COUNTER_BILLER'
          ? hasPassword || hasPin
          : true
        : Boolean(r.require_password);

    const rawCredType = String(r.credential_type || '').toUpperCase();
    const credential_type: CredentialType =
      rawCredType === 'PIN_4' || rawCredType === 'PIN_6' || rawCredType === 'PASSWORD' || rawCredType === 'NONE'
        ? (rawCredType as CredentialType)
        : !rawRequirePwd && role === 'COUNTER_BILLER'
          ? 'NONE'
          : 'PASSWORD';

    const rawMethod = String(r.two_factor_method || 'TOTP').toUpperCase();
    const twoFactorMethod: TwoFactorMethod =
      rawMethod === 'BOTH' ? 'BOTH' : rawMethod === 'EMAIL' ? 'EMAIL' : 'TOTP';
    const twoFactorEnabled = Boolean(r.two_factor_enabled);
    const totpEnabled =
      twoFactorEnabled &&
      Boolean(r.totp_secret_enc) &&
      (twoFactorMethod === 'TOTP' || twoFactorMethod === 'BOTH');
    const email2faEnabled =
      twoFactorEnabled &&
      Boolean(r.email_verified) &&
      (twoFactorMethod === 'EMAIL' || twoFactorMethod === 'BOTH');

    return {
      user_id: r.user_id,
      username: r.username,
      email: r.email || undefined,
      role,
      require_password: role === 'COUNTER_BILLER' ? rawRequirePwd : true,
      has_pin: hasPin,
      has_password: hasPassword,
      credential_type,
      custom_permissions: this.parseCustomPermissions(r.custom_permissions_json),
      require_auth_on_switch:
        r.require_auth_on_switch === undefined || r.require_auth_on_switch === null
          ? true
          : Boolean(r.require_auth_on_switch),
      has_saved_credential: Boolean(r.credential_plain_enc || hasPassword || hasPin),
      counter_terminal_name: r.counter_terminal_name || '',
      created_by_user_id: r.created_by_user_id ?? null,
      two_factor_enabled: twoFactorEnabled,
      two_factor_method: twoFactorMethod,
      totp_enabled: totpEnabled,
      email_2fa_enabled: email2faEnabled,
      email_verified: Boolean(r.email_verified),
      last_login_at: r.last_login_at || undefined,
      is_active: r.is_active ?? 1,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  }

  public getEditableCredential(userId: number): {
    credential_type: CredentialType;
    credential_value: string;
    custom_permissions: CustomUserPermissions;
    require_auth_on_switch: boolean;
    has_legacy_hash_only: boolean;
  } {
    const conn = this.getConn();
    this.ensureCredentialColumns(conn);
    const r = conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(userId) as any;
    if (!r) {
      throw new Error('User account not found.');
    }
    const mapped = this.mapUserRow(r);
    let decrypted = '';
    if (r.credential_plain_enc) {
      try {
        decrypted = SecureVaultService.decryptSecret(String(r.credential_plain_enc));
      } catch {
        decrypted = '';
      }
    }
    return {
      credential_type: mapped.credential_type || 'PASSWORD',
      credential_value: decrypted,
      custom_permissions: mapped.custom_permissions || {},
      require_auth_on_switch: mapped.require_auth_on_switch ?? true,
      has_legacy_hash_only: !decrypted && Boolean(r.password_hash || r.pin_hash),
    };
  }

  public ensureSingleMasterOwner(connOverride?: SQLiteConnection): any {
    return this.consolidateSingleMasterOwner(connOverride);
  }

  public consolidateSingleMasterOwner(connOverride?: SQLiteConnection): any {
    const conn = connOverride || this.getConn();
    this.ensureCredentialColumns(conn);

    const owners = conn
      .prepare(
        `SELECT *
         FROM urp_users
         WHERE UPPER(role) IN ('OWNER', 'ADMIN')
            OR LOWER(TRIM(COALESCE(username, ''))) = 'administrator'
         ORDER BY
           CASE WHEN LOWER(TRIM(COALESCE(username, ''))) NOT IN ('', 'owner', 'admin', 'administrator') THEN 0 ELSE 1 END,
           CASE WHEN COALESCE(email, '') <> '' THEN 0 ELSE 1 END,
           CASE WHEN COALESCE(credential_plain_enc, password_hash, pin_hash, '') <> '' THEN 0 ELSE 1 END,
           CASE WHEN is_active = 1 THEN 0 ELSE 1 END,
           user_id ASC`
      )
      .all() as any[];

    if (owners.length === 0) {
      const ins = conn
        .prepare(
          `INSERT INTO urp_users (username, email, role, credential_type, require_password, is_active, last_login_at)
           VALUES ('Owner', NULL, 'OWNER', 'NONE', 0, 1, CURRENT_TIMESTAMP)`
        )
        .run();
      return conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(ins.lastInsertRowid);
    }

    const primary = owners[0];
    const genericNames = new Set(['', 'owner', 'admin', 'administrator']);
    const rawPrimaryName = String(primary.username || '').trim();

    if (
      owners.length > 1 ||
      String(primary.role || '').toUpperCase() !== 'OWNER' ||
      Number(primary.is_active) !== 1 ||
      rawPrimaryName.toLowerCase() === 'administrator' ||
      rawPrimaryName.length === 0
    ) {
      let mergedUsername = genericNames.has(rawPrimaryName.toLowerCase()) ? 'Owner' : rawPrimaryName;
      let mergedEmail = primary.email || null;
      let mergedCredType = primary.credential_type || 'NONE';
      let mergedCredPlain = primary.credential_plain_enc || null;
      let mergedPwdHash = primary.password_hash || null;
      let mergedPwdSalt = primary.password_salt || null;
      let mergedPinHash = primary.pin_hash || null;
      let mergedPinSalt = primary.pin_salt || null;
      let mergedRequirePwd = Number(primary.require_password || 0);
      let mergedTotpEnc = primary.totp_secret_enc || null;
      let merged2faEnabled = Number(primary.two_factor_enabled || 0);
      let merged2faMethod = primary.two_factor_method || null;
      let mergedEmailVerified = Number(primary.email_verified || 0);

      conn.transaction(() => {
        for (const dup of owners.slice(1)) {
          const dupName = String(dup.username || '').trim();
          if (dupName && genericNames.has(mergedUsername.toLowerCase()) && !genericNames.has(dupName.toLowerCase())) {
            mergedUsername = dupName;
          }
          if (!mergedEmail && dup.email) mergedEmail = dup.email;
          if (!mergedPwdHash && dup.password_hash) {
            mergedPwdHash = dup.password_hash;
            mergedPwdSalt = dup.password_salt || mergedPwdSalt;
          }
          if (!mergedPinHash && dup.pin_hash) {
            mergedPinHash = dup.pin_hash;
            mergedPinSalt = dup.pin_salt || mergedPinSalt;
          }
          if ((!mergedCredType || mergedCredType === 'NONE') && dup.credential_type && dup.credential_type !== 'NONE') {
            mergedCredType = dup.credential_type;
          }
          if (!mergedCredPlain && dup.credential_plain_enc) mergedCredPlain = dup.credential_plain_enc;
          if (!mergedRequirePwd && dup.require_password) mergedRequirePwd = 1;
          if (!mergedTotpEnc && dup.totp_secret_enc) {
            mergedTotpEnc = dup.totp_secret_enc;
            merged2faEnabled = Number(dup.two_factor_enabled || merged2faEnabled);
            merged2faMethod = dup.two_factor_method || merged2faMethod;
          }
          if (!mergedEmailVerified && dup.email_verified) mergedEmailVerified = 1;

          try {
            conn.prepare('UPDATE urp_users SET created_by_user_id = ? WHERE created_by_user_id = ?').run(
              primary.user_id,
              dup.user_id
            );
          } catch {
            // ignore
          }
          try {
            conn.prepare('UPDATE kb_activity_logs SET user_id = ? WHERE user_id = ?').run(
              primary.user_id,
              dup.user_id
            );
          } catch {
            // ignore
          }
          if (dup.sync_uuid) {
            try {
              SyncEngineService.recordSyncMutation(
                { tableName: 'urp_users', recordUuid: dup.sync_uuid, operation: 'DELETE' },
                conn
              );
            } catch {
              // ignore
            }
          }
          conn.prepare('DELETE FROM urp_users WHERE user_id = ?').run(dup.user_id);
        }

        conn
          .prepare(
            `UPDATE urp_users
             SET username = ?, email = ?, role = 'OWNER', is_active = 1,
                 credential_type = ?, credential_plain_enc = ?,
                 password_hash = ?, password_salt = ?,
                 pin_hash = ?, pin_salt = ?,
                 require_password = ?, two_factor_enabled = ?, two_factor_method = ?,
                 totp_secret_enc = ?, email_verified = ?,
                 updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?`
          )
          .run(
            mergedUsername || 'Owner',
            mergedEmail,
            mergedCredType,
            mergedCredPlain,
            mergedPwdHash,
            mergedPwdSalt,
            mergedPinHash,
            mergedPinSalt,
            mergedRequirePwd,
            merged2faEnabled,
            merged2faMethod,
            mergedTotpEnc,
            mergedEmailVerified,
            primary.user_id
          );
      });
    }

    return conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(primary.user_id);
  }

  public listUsers(includeInactive = false): User[] {
    const conn = this.getConn();
    this.ensureSingleMasterOwner(conn);
    const secSnap = SecurityService.getActiveSecurityStatus(conn);
    const whereClause = includeInactive
      ? ''
      : secSnap.multiUserStaffEnabled
        ? 'WHERE is_active = 1'
        : "WHERE is_active = 1 AND UPPER(role) IN ('OWNER', 'ADMIN')";
    const rows = conn
      .prepare(
        `SELECT *
         FROM urp_users
         ${whereClause}
         ORDER BY
           CASE UPPER(role)
             WHEN 'OWNER' THEN 1
             WHEN 'ADMIN' THEN 1
             WHEN 'MANAGER' THEN 2
             WHEN 'ACCOUNTANT' THEN 3
             ELSE 4
           END,
           user_id ASC`
      )
      .all() as any[];

    return rows.map((r) => this.mapUserRow(r));
  }

  public getUser(userId: number): User | null {
    const conn = this.getConn();
    const r = conn.prepare(`SELECT * FROM urp_users WHERE user_id = ?`).get(userId) as any;

    if (!r) return null;
    return this.mapUserRow(r);
  }

  public verifyPin(userId: number, pin: string): boolean {
    const conn = this.getConn();
    const r = conn.prepare('SELECT pin_hash FROM urp_users WHERE user_id = ?').get(userId) as any;
    if (!r) return false;
    if (!r.pin_hash) return true; // No PIN configured

    const stored = String(r.pin_hash);
    if (stored.startsWith('scrypt:')) {
      const parts = stored.split(':');
      if (parts.length !== 3) return false;
      return SecureVaultService.verifySecret(pin, parts[2], parts[1]);
    }

    // Legacy SHA-256 fallback (auto-upgrade to scrypt upon verification)
    const legacyMatch = stored === hashLegacyPinSha256(pin);
    if (legacyMatch) {
      this.applyPinUpdate(conn, userId, pin);
    }
    return legacyMatch;
  }

  private readSetting(conn: SQLiteConnection, key: string, fallback: string): string {
    try {
      const row = conn
        .prepare('SELECT setting_value FROM kb_settings WHERE setting_key = ? LIMIT 1')
        .get(key) as { setting_value?: string } | undefined;
      return row?.setting_value !== undefined && row?.setting_value !== null
        ? String(row.setting_value)
        : fallback;
    } catch {
      return fallback;
    }
  }

  public verifyOwnerSecret(ownerSecret?: string): {
    valid: boolean;
    ownerUserId?: number;
    ownerName?: string;
    error?: string;
  } {
    const conn = this.getConn();
    const ownerRow = conn
      .prepare(
        `SELECT * FROM urp_users
         WHERE is_active = 1 AND UPPER(role) IN ('OWNER', 'ADMIN')
         ORDER BY user_id ASC
         LIMIT 1`
      )
      .get() as any;

    if (!ownerRow) {
      return { valid: false, error: 'Master Owner account not found.' };
    }

    const hasOwnerSecret = Boolean(ownerRow.password_hash || ownerRow.pin_hash);
    if (!hasOwnerSecret) {
      return { valid: true, ownerUserId: ownerRow.user_id, ownerName: ownerRow.username };
    }

    const secret = String(ownerSecret || '').trim();
    if (!secret) {
      return {
        valid: false,
        ownerUserId: ownerRow.user_id,
        ownerName: ownerRow.username,
        error: 'Master Owner Password / PIN is required first before modifying credentials.',
      };
    }

    const pwdMatch =
      Boolean(ownerRow.password_hash && ownerRow.password_salt) &&
      SecureVaultService.verifySecret(secret, ownerRow.password_hash, ownerRow.password_salt);
    const pinMatch = Boolean(ownerRow.pin_hash) && this.verifyPin(ownerRow.user_id, secret);

    if (!pwdMatch && !pinMatch) {
      return {
        valid: false,
        ownerUserId: ownerRow.user_id,
        ownerName: ownerRow.username,
        error: 'Incorrect Master Owner Password or PIN.',
      };
    }

    return { valid: true, ownerUserId: ownerRow.user_id, ownerName: ownerRow.username };
  }

  private applyPinUpdate(conn: SQLiteConnection, userId: number, pin: string | null): boolean {
    let storedHash: string | null = null;
    let storedSalt: string | null = null;
    if (pin && pin.trim().length > 0) {
      const { hash, salt } = SecureVaultService.hashSecret(pin.trim());
      storedHash = `scrypt:${salt}:${hash}`;
      storedSalt = salt;
    }
    try {
      const res = conn
        .prepare('UPDATE urp_users SET pin_hash = ?, pin_salt = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(storedHash, storedSalt, userId);
      SyncEngineService.recordSyncMutation({ tableName: 'urp_users', pkValue: userId, operation: 'UPSERT' }, conn);
      syncEventBus.emit('outbox-queued', { tableName: 'urp_users', userId });
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Sync & Accounts',
          description: storedHash
            ? `Updated Quick PIN for user #${userId}`
            : `Removed Quick PIN for user #${userId}`,
          entityType: 'user',
          entityId: userId,
        },
        conn
      );
      return res.changes > 0;
    } catch {
      const res = conn
        .prepare('UPDATE urp_users SET pin_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(storedHash, userId);
      SyncEngineService.recordSyncMutation({ tableName: 'urp_users', pkValue: userId, operation: 'UPSERT' }, conn);
      syncEventBus.emit('outbox-queued', { tableName: 'urp_users', userId });
      return res.changes > 0;
    }
  }

  public setPin(userId: number, pin: string | null, ownerPassword?: string): boolean {
    const conn = this.getConn();
    const ownerCheck = this.verifyOwnerSecret(ownerPassword);
    if (!ownerCheck.valid) {
      throw new Error(
        ownerCheck.error || 'Owner Password / PIN verification is required before changing or resetting any user PIN.'
      );
    }
    return this.applyPinUpdate(conn, userId, pin);
  }

  public createUser(input: CreateUserInput): User {
    const conn = this.getConn();
    this.ensureCredentialColumns(conn);
    const role = normalizeRole(input.role);
    let username = (input.username || '').trim();
    if (username.length < 2) {
      throw new Error('Staff name / username must be at least 2 characters.');
    }

    // Singleton OWNER invariant: update existing single Master Owner in place instead of creating a second row
    if (role === 'OWNER') {
      if (username.toLowerCase() === 'administrator') {
        username = 'Owner';
      }
      const existingOwner = this.consolidateSingleMasterOwner(conn);
      if (existingOwner) {
        return this.updateUser(Number(existingOwner.user_id), { ...input, username, role: 'OWNER' }, 'OWNER');
      }
    } else if (username.toLowerCase() === 'administrator') {
      throw new Error('The legacy username "Administrator" is reserved and cannot be used.');
    }

    const explicitMode = input.credential_type;
    const rawSecret =
      input.credential_value !== undefined
        ? input.credential_value
        : input.password !== undefined
          ? input.password
          : input.pin !== undefined
            ? input.pin.trim()
            : '';

    const resolvedMode: CredentialType =
      explicitMode ||
      (role === 'COUNTER_BILLER' && input.require_password === false && !rawSecret ? 'NONE' : 'PASSWORD');

    const cred = this.validateAndPrepareCredential(role, resolvedMode, rawSecret, false);

    // Optional separate legacy PIN support when PASSWORD mode also passes pin
    let pinHash = cred.pinHash;
    let pinSalt = cred.pinSalt;
    if (!pinHash && input.pin && input.pin.trim().length > 0) {
      const { hash, salt } = SecureVaultService.hashSecret(input.pin.trim());
      pinHash = `scrypt:${salt}:${hash}`;
      pinSalt = salt;
    }

    const cleanEmail = input.email?.trim() ? input.email.trim().toLowerCase() : null;
    const counterName = (input.counter_terminal_name || '').trim();
    const isActive = input.is_active === 0 ? 0 : 1;
    const createdBy = input.created_by_user_id ?? ActivityLoggerService.getCurrentActor(conn).userId ?? null;
    const customPermsJson = input.custom_permissions ? JSON.stringify(input.custom_permissions) : null;
    const reqAuthOnSwitch = input.require_auth_on_switch === false ? 0 : 1;

    const res = conn
      .prepare(
        `INSERT INTO urp_users
         (username, email, role, require_password, pin_hash, pin_salt, password_hash, password_salt,
          credential_type, credential_plain_enc, custom_permissions_json, require_auth_on_switch,
          counter_terminal_name, created_by_user_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        username,
        cleanEmail,
        role,
        cred.requirePassword ? 1 : 0,
        pinHash,
        pinSalt,
        cred.passwordHash,
        cred.passwordSalt,
        cred.effectiveType,
        cred.plainEnc,
        customPermsJson,
        reqAuthOnSwitch,
        counterName,
        createdBy,
        isActive
      );

    const newUserId = Number(res.lastInsertRowid);
    SyncEngineService.recordSyncMutation({ tableName: 'urp_users', pkValue: newUserId, operation: 'UPSERT' }, conn);
    syncEventBus.emit('outbox-queued', { tableName: 'urp_users', userId: newUserId });
    const created = this.getUser(newUserId)!;
    ActivityLoggerService.log(
      {
        actionType: 'CREATE',
        moduleName: 'Sync & Accounts',
        description: `Created ${role} user "${created.username}" (${cred.effectiveType})`,
        entityType: 'user',
        entityId: created.user_id,
      },
      conn
    );
    return created;
  }

  public updateUser(userId: number, input: Partial<CreateUserInput>, actorRole?: UserRole): User {
    const conn = this.getConn();
    this.ensureCredentialColumns(conn);
    const existingRow = conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(userId) as any;
    if (!existingRow) {
      throw new Error('User account not found.');
    }

    const existingRole = normalizeRole(existingRow.role);
    if (actorRole && !canRoleEditUser(actorRole, existingRole)) {
      throw new Error(`Permission denied: ${normalizeRole(actorRole)} cannot modify ${existingRole} accounts.`);
    }

    const nextRole = input.role ? normalizeRole(input.role) : existingRole;

    // Protect singleton OWNER invariant
    if (existingRole === 'OWNER' && nextRole !== 'OWNER') {
      throw new Error('The Master Owner account cannot be reassigned to a lower role.');
    }
    if (existingRole !== 'OWNER' && nextRole === 'OWNER') {
      throw new Error('Only one Master Owner account is allowed per company.');
    }
    if (existingRole === 'OWNER' && input.is_active === 0) {
      throw new Error('The Master Owner account cannot be suspended or deactivated.');
    }

    if (input.username && input.username.trim().length >= 2) {
      const cleaned =
        input.username.trim().toLowerCase() === 'administrator'
          ? existingRole === 'OWNER'
            ? 'Owner'
            : (() => {
                throw new Error('The legacy username "Administrator" is reserved and cannot be used.');
              })()
          : input.username.trim();
      conn
        .prepare('UPDATE urp_users SET username = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(cleaned, userId);
    }
    if (input.email !== undefined) {
      const cleanEmail = input.email?.trim() ? input.email.trim().toLowerCase() : null;
      conn
        .prepare('UPDATE urp_users SET email = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(cleanEmail, userId);
    }
    if (input.counter_terminal_name !== undefined) {
      conn
        .prepare('UPDATE urp_users SET counter_terminal_name = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(input.counter_terminal_name.trim(), userId);
    }
    if (input.role && existingRole !== 'OWNER') {
      conn
        .prepare('UPDATE urp_users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(nextRole, userId);
    }

    const existingType = (String(existingRow.credential_type || '').toUpperCase() || 'PASSWORD') as CredentialType;
    const rawSecret =
      input.credential_value !== undefined
        ? input.credential_value
        : input.password !== undefined
          ? input.password
          : '';
    const hasCredentialPayload =
      input.credential_type !== undefined ||
      input.credential_value !== undefined ||
      input.password !== undefined ||
      input.require_password !== undefined;

    const existingPlainSecret = existingRow.credential_plain_enc
      ? SecureVaultService.safeDecryptSecret(existingRow.credential_plain_enc) || ''
      : '';
    const targetModeResolved: CredentialType =
      input.credential_type ||
      (input.require_password === false && nextRole === 'COUNTER_BILLER' && !rawSecret
        ? 'NONE'
        : input.credential_type === undefined && rawSecret
          ? 'PASSWORD'
          : existingType);
    const isCredentialModeChanging = targetModeResolved !== existingType;
    const isRequirePwdChanging =
      input.require_password !== undefined &&
      Boolean(input.require_password) !== Boolean(existingRow.require_password);
    const hasExistingCredHash = Boolean(existingRow.password_hash || existingRow.pin_hash);
    const isSecretChanging =
      (input.credential_value !== undefined || input.password !== undefined) &&
      rawSecret !== existingPlainSecret &&
      !(rawSecret === '' && hasExistingCredHash && !isCredentialModeChanging);
    const isPinChanging = input.pin !== undefined && input.credential_type === undefined;

    if (isCredentialModeChanging || isRequirePwdChanging || isSecretChanging || isPinChanging) {
      const ownerAuth = this.verifyOwnerSecret(input.owner_auth_password);
      if (!ownerAuth.valid) {
        throw new Error(
          ownerAuth.error ||
            'Master Owner Password / PIN must be entered first before editing or resetting any role password or PIN.'
        );
      }
    }

    if (hasCredentialPayload && (isCredentialModeChanging || isRequirePwdChanging || isSecretChanging || !hasExistingCredHash)) {
      let targetMode: CredentialType = input.credential_type || existingType;
      if (input.credential_type === undefined && input.require_password === false && nextRole === 'COUNTER_BILLER' && !rawSecret) {
        targetMode = 'NONE';
      } else if (input.credential_type === undefined && rawSecret) {
        targetMode = 'PASSWORD';
      }

      const canPreserve = targetMode === existingType && hasExistingCredHash;
      const cred = this.validateAndPrepareCredential(nextRole, targetMode, rawSecret, canPreserve);

      if (cred.preserveExistingHashes) {
        conn
          .prepare('UPDATE urp_users SET credential_type = ?, require_password = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
          .run(cred.effectiveType, cred.requirePassword ? 1 : 0, userId);
      } else if (cred.effectiveType === 'NONE') {
        conn
          .prepare(
            `UPDATE urp_users SET credential_type = 'NONE', require_password = 0, credential_plain_enc = NULL,
             password_hash = NULL, password_salt = NULL, pin_hash = NULL, pin_salt = NULL, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`
          )
          .run(userId);
      } else {
        conn
          .prepare(
            `UPDATE urp_users SET credential_type = ?, require_password = 1, credential_plain_enc = ?,
             password_hash = ?, password_salt = ?, pin_hash = ?, pin_salt = ?, failed_attempts = 0, locked_until = NULL,
             updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`
          )
          .run(cred.effectiveType, cred.plainEnc, cred.passwordHash, cred.passwordSalt, cred.pinHash, cred.pinSalt, userId);
      }
    }

    if (input.custom_permissions !== undefined) {
      conn
        .prepare('UPDATE urp_users SET custom_permissions_json = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(JSON.stringify(input.custom_permissions || {}), userId);
    }

    if (input.require_auth_on_switch !== undefined) {
      conn
        .prepare('UPDATE urp_users SET require_auth_on_switch = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(input.require_auth_on_switch ? 1 : 0, userId);
    }

    if (input.is_active !== undefined && existingRole !== 'OWNER') {
      conn
        .prepare('UPDATE urp_users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(input.is_active ? 1 : 0, userId);
    }

    if (isPinChanging && input.pin !== undefined) {
      this.applyPinUpdate(conn, userId, input.pin);
    }

    SyncEngineService.recordSyncMutation({ tableName: 'urp_users', pkValue: userId, operation: 'UPSERT' }, conn);
    syncEventBus.emit('outbox-queued', { tableName: 'urp_users', userId });
    const updated = this.getUser(userId)!;
    ActivityLoggerService.log(
      {
        actionType: 'UPDATE',
        moduleName: 'Sync & Accounts',
        description: `Updated staff account "${updated.username}" [${updated.role}]`,
        entityType: 'user',
        entityId: updated.user_id,
      },
      conn
    );
    return updated;
  }

  public deleteUser(userId: number, actorRole?: UserRole): boolean {
    const conn = this.getConn();
    const row = conn.prepare('SELECT user_id, username, role, sync_uuid FROM urp_users WHERE user_id = ?').get(userId) as any;
    if (!row) {
      throw new Error('User account not found.');
    }
    const targetRole = normalizeRole(row.role);
    if (targetRole === 'OWNER') {
      throw new Error('The Master Owner account cannot be deleted.');
    }
    if (actorRole && !canRoleEditUser(actorRole, targetRole)) {
      throw new Error(`Permission denied: ${normalizeRole(actorRole)} cannot delete ${targetRole} accounts.`);
    }

    const res = conn.prepare('DELETE FROM urp_users WHERE user_id = ?').run(userId);
    if (res.changes > 0) {
      if (row.sync_uuid) {
        SyncEngineService.recordSyncMutation(
          { tableName: 'urp_users', recordUuid: row.sync_uuid, operation: 'DELETE' },
          conn
        );
      }
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: 'Sync & Accounts',
          description: `Deleted ${targetRole} user "${row.username}" (ID #${userId})`,
          entityType: 'user',
          entityId: userId,
        },
        conn
      );
    }
    return res.changes > 0;
  }

  public purgeAllStaffProfiles(ownerSecret?: string): { purgedCount: number; owner: User } {
    const conn = this.getConn();
    const primaryOwner = this.ensureSingleMasterOwner(conn);
    const secSnap = SecurityService.getActiveSecurityStatus(conn);
    const cleanSecret = String(ownerSecret || '').trim();

    if (secSnap.activeMode === 'APP_LOCK') {
      if (!cleanSecret || (!SecureVaultService.verifyDeviceLockPin(cleanSecret) && !this.verifyOwnerSecret(cleanSecret).valid)) {
        throw new Error('Incorrect App Lock / Master Owner PIN.');
      }
    } else {
      const check = this.verifyOwnerSecret(cleanSecret);
      if (!check.valid) {
        throw new Error(check.error || 'Incorrect Master Owner Password or PIN.');
      }
    }

    const staffRows = conn
      .prepare(`SELECT user_id, username, role, sync_uuid FROM urp_users WHERE UPPER(role) NOT IN ('OWNER', 'ADMIN')`)
      .all() as any[];

    let purgedCount = 0;
    conn.transaction(() => {
      for (const s of staffRows) {
        if (s.sync_uuid) {
          try {
            SyncEngineService.recordSyncMutation(
              { tableName: 'urp_users', recordUuid: s.sync_uuid, operation: 'DELETE' },
              conn
            );
          } catch {
            // ignore
          }
        }
      }
      const res = conn
        .prepare(`DELETE FROM urp_users WHERE UPPER(role) NOT IN ('OWNER', 'ADMIN')`)
        .run();
      purgedCount = res.changes || 0;
    });

    ActivityLoggerService.setCurrentActor({
      userId: primaryOwner.user_id,
      userName: primaryOwner.username,
      userRole: 'OWNER',
    });

    if (purgedCount > 0) {
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: 'Sync & Accounts',
          description: `Purged ${purgedCount} non-owner staff profile(s) from database`,
          entityType: 'user',
          entityId: primaryOwner.user_id,
        },
        conn
      );
    }

    return {
      purgedCount,
      owner: this.getUser(primaryOwner.user_id)!,
    };
  }

  // =========================================================================
  // Live Authentication, Onboarding, Lockout & 2FA Flows
  // =========================================================================

  public getAuthBootstrapStatus(): {
    needsOnboarding: boolean;
    hasRememberedSession: boolean;
    rememberedUser: User | null;
    startupSuggestedUser: User | null;
    hasGoogleOAuthConfigured: boolean;
    smtpConfigured: boolean;
    lockMode: 'OFF' | 'APP_LOCK' | 'MULTI_USER_STAFF';
  } {
    const conn = this.getConn();
    this.ensureCredentialColumns(conn);

    // Ensure strictly ONE active Master OWNER row exists in this company database
    const ownerRow = this.ensureSingleMasterOwner(conn);

    const secSnap = SecurityService.getActiveSecurityStatus(conn);
    const lockMode = secSnap.activeMode;

    // Auto-login directly into Dashboard whenever BOTH App Lock and Multi-User Staff PIN are OFF
    if (lockMode === 'OFF') {
      const ownerUser = this.getUser(ownerRow.user_id)!;
      ActivityLoggerService.setCurrentActor({
        userId: ownerUser.user_id,
        userName: ownerUser.username,
        userRole: ownerUser.role,
      });
      return {
        needsOnboarding: false,
        hasRememberedSession: true,
        rememberedUser: ownerUser,
        startupSuggestedUser: ownerUser,
        hasGoogleOAuthConfigured: Boolean(SecureVaultService.getGoogleOAuthClient()?.clientId),
        smtpConfigured: Boolean(SecureVaultService.getSmtpConfig()),
        lockMode: 'OFF',
      };
    }

    const ownerUser = this.getUser(ownerRow.user_id);
    const startupDefaultId = this.readSetting(conn, 'startup_default_user_id', 'last');
    let startupSuggestedUser: User | null = ownerUser;
    if (lockMode === 'MULTI_USER_STAFF') {
      if (/^\d+$/.test(startupDefaultId)) {
        const candidate = this.getUser(Number(startupDefaultId));
        if (candidate && candidate.is_active === 1) {
          startupSuggestedUser = candidate;
        }
      } else {
        const sess = SecureVaultService.getValidRememberedSession();
        const sessUser = sess?.userId ? this.getUser(sess.userId) : null;
        if (sessUser && sessUser.is_active === 1) {
          startupSuggestedUser = sessUser;
        }
      }
    }

    return {
      needsOnboarding: false,
      hasRememberedSession: false,
      rememberedUser: ownerUser,
      startupSuggestedUser,
      hasGoogleOAuthConfigured: Boolean(SecureVaultService.getGoogleOAuthClient()?.clientId),
      smtpConfigured: Boolean(SecureVaultService.getSmtpConfig()),
      lockMode,
    };
  }

  public completeOnboarding(input: {
    username: string;
    email: string;
    password: string;
    rememberDevice?: boolean;
  }): { user: User } {
    const conn = this.getConn();
    const cleanName = input.username.trim();
    const cleanEmail = input.email.trim().toLowerCase();

    if (cleanName.length < 2) {
      throw new Error('Full Name / Admin Username must be at least 2 characters.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid Admin Email address.');
    }
    if (!input.password || input.password.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }

    const { hash, salt } = SecureVaultService.hashSecret(input.password);
    const encPlain = SecureVaultService.encryptSecret(input.password);
    const primaryOwner = this.ensureSingleMasterOwner(conn);
    const adminId = primaryOwner.user_id;

    conn
      .prepare(
        `UPDATE urp_users
         SET username = ?, email = ?, role = 'OWNER', is_active = 1,
             password_hash = ?, password_salt = ?,
             credential_type = 'PASSWORD', credential_plain_enc = ?,
             failed_attempts = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`
      )
      .run(cleanName, cleanEmail, hash, salt, encPlain, adminId);

    const user = this.getUser(adminId)!;
    if (input.rememberDevice !== false) {
      SecureVaultService.createRememberedSession(user);
    }
    ActivityLoggerService.setCurrentActor({
      userId: user.user_id,
      userName: user.username,
      userRole: user.role,
    });
    ActivityLoggerService.log(
      {
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: `Completed Owner onboarding for "${user.username}"`,
        entityType: 'user',
        entityId: user.user_id,
      },
      conn
    );
    return { user };
  }

  public async loginWithQuickUser(input: {
    userId: number;
    passwordOrPin?: string;
    rememberDevice?: boolean;
  }): Promise<{
    success: boolean;
    requires2FA?: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }> {
    const conn = this.getConn();
    const row = conn
      .prepare('SELECT * FROM urp_users WHERE user_id = ? AND is_active = 1 LIMIT 1')
      .get(input.userId) as any;

    if (!row) {
      return { success: false, error: 'Selected user account is inactive or no longer exists.' };
    }

    const mapped = this.mapUserRow(row);
    const rememberDevice = input.rememberDevice !== false;

    // Counter Biller with require_password = false signs in immediately with 1 click
    if (mapped.role === 'COUNTER_BILLER' && !mapped.require_password) {
      conn
        .prepare('UPDATE urp_users SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(row.user_id);
      const user = this.getUser(row.user_id)!;
      if (rememberDevice) {
        SecureVaultService.createRememberedSession(user);
      } else {
        SecureVaultService.clearRememberedSession();
      }
      ActivityLoggerService.setCurrentActor({
        userId: user.user_id,
        userName: user.username,
        userRole: user.role,
      });
      ActivityLoggerService.log(
        {
          actionType: 'AUTH',
          moduleName: 'Sync & Accounts',
          description: `1-Click passwordless login as ${user.username} [COUNTER_BILLER]`,
          entityType: 'user',
          entityId: user.user_id,
        },
        conn
      );
      return { success: true, requires2FA: false, user };
    }

    const secret = (input.passwordOrPin || '').trim();
    if (!secret) {
      return {
        success: false,
        error:
          mapped.role === 'OWNER'
            ? 'Enter Master Password or Owner PIN to sign in.'
            : `Password is required for ${mapped.username} (${mapped.role}).`,
      };
    }

    if (row.locked_until) {
      const lockExpiry = new Date(row.locked_until).getTime();
      if (!Number.isNaN(lockExpiry) && lockExpiry > Date.now()) {
        const minsLeft = Math.ceil((lockExpiry - Date.now()) / 60000);
        return {
          success: false,
          error: `Account temporarily locked. Try again in ${minsLeft} minute(s).`,
        };
      }
    }

    const policy = SecurityService.getCompanySecurityPolicy(conn);
    if (policy.lockMode === 'GLOBAL_FREEZE' && mapped.role !== 'OWNER') {
      return {
        success: false,
        error: 'Global Company Lockdown is active. Only the Master Owner PIN can unlock.',
      };
    }

    const pwdValid =
      Boolean(row.password_hash && row.password_salt) &&
      SecureVaultService.verifySecret(secret, row.password_hash, row.password_salt);
    const userPinValid =
      Boolean(row.pin_hash) && this.verifyPin(row.user_id, secret);
    const policyPinValid =
      mapped.role === 'OWNER' &&
      Boolean(policy.pinHash && policy.pinSalt) &&
      SecureVaultService.verifySecret(secret, policy.pinHash, policy.pinSalt);

    if (!pwdValid && !userPinValid && !policyPinValid) {
      const nextAttempts = Number(row.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= 5;
      const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      conn
        .prepare('UPDATE urp_users SET failed_attempts = ?, locked_until = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(nextAttempts, lockedUntil, row.user_id);
      return {
        success: false,
        error: shouldLock
          ? '5 failed login attempts. Account locked for 15 minutes.'
          : `Incorrect credentials (${5 - nextAttempts} attempt${5 - nextAttempts === 1 ? '' : 's'} remaining).`,
      };
    }

    conn
      .prepare('UPDATE urp_users SET failed_attempts = 0, locked_until = NULL WHERE user_id = ?')
      .run(row.user_id);

    // Routine PIN / Quick-User unlock never prompts for 2FA
    return this.finalizePrimaryLogin(row, rememberDevice, true);
  }

  public switchActiveUser(
    userId: number,
    secretOrPin?: string,
    actorRoleOverride?: UserRole
  ): { success: boolean; user?: User; error?: string } {
    const conn = this.getConn();
    if (!SecurityService.getActiveSecurityStatus(conn).multiUserStaffEnabled) {
      return { success: false, error: 'Multi-User Staff PIN is disabled' };
    }
    const row = conn
      .prepare('SELECT * FROM urp_users WHERE user_id = ? AND is_active = 1 LIMIT 1')
      .get(userId) as any;
    if (!row) {
      return { success: false, error: 'Target user not found or suspended.' };
    }
    const target = this.mapUserRow(row);
    const actor = ActivityLoggerService.getCurrentActor(conn);
    const actorRole = normalizeRole(actorRoleOverride || actor.userRole);
    const targetHasSecret = Boolean(target.require_password || target.has_pin || row.password_hash || row.pin_hash);
    const switchPerm = evaluateUserSwitchPermission(actorRole, target.role, targetHasSecret);

    if (!switchPerm.allowed) {
      return {
        success: false,
        error: switchPerm.reason || `Role "${actorRole}" is not allowed to switch to "${target.role}".`,
      };
    }

    const secret = (secretOrPin || '').trim();

    if (!switchPerm.needsTargetSecret) {
      // Direct handover permitted (OWNER -> anyone, MANAGER -> COUNTER_BILLER, 1-click COUNTER_BILLER -> 1-click COUNTER_BILLER)
    } else if (target.role === 'OWNER' && target.has_pin && secret && this.verifyPin(target.user_id, secret)) {
      // Valid Owner PIN switch
    } else if (
      row.password_hash &&
      row.password_salt &&
      secret &&
      SecureVaultService.verifySecret(secret, row.password_hash, row.password_salt)
    ) {
      // Valid Password switch
    } else if (target.has_pin && secret && this.verifyPin(target.user_id, secret)) {
      // Valid User PIN switch
    } else {
      return {
        success: false,
        error: `Enter valid ${target.role === 'OWNER' ? 'Owner Password or PIN' : 'Password or PIN'} to switch to ${target.username}.`,
      };
    }

    conn
      .prepare('UPDATE urp_users SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
      .run(row.user_id);

    const switchedUser = this.getUser(row.user_id)!;
    if (SecureVaultService.getValidRememberedSession()) {
      SecureVaultService.createRememberedSession(switchedUser);
    }
    ActivityLoggerService.setCurrentActor({
      userId: switchedUser.user_id,
      userName: switchedUser.username,
      userRole: switchedUser.role,
    });
    ActivityLoggerService.log(
      {
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: `Switched active user session to "${switchedUser.username}" [${switchedUser.role}]`,
        entityType: 'user',
        entityId: switchedUser.user_id,
      },
      conn
    );
    return { success: true, user: switchedUser };
  }

  public async loginWithPassword(input: {
    identifier: string;
    password: string;
    rememberDevice?: boolean;
  }): Promise<{
    success: boolean;
    requires2FA?: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }> {
    const conn = this.getConn();
    const ident = input.identifier.trim().toLowerCase();
    if (!ident) {
      return { success: false, error: 'Username or Email is required.' };
    }

    const row = conn
      .prepare(
        `SELECT * FROM urp_users
         WHERE is_active = 1 AND (LOWER(email) = ? OR LOWER(username) = ?)
         LIMIT 1`
      )
      .get(ident, ident) as any;

    if (!row) {
      return { success: false, error: 'Invalid credentials. Check your email/username and password.' };
    }

    const mapped = this.mapUserRow(row);
    // Allow passwordless Counter Biller login even via standard login form
    if (mapped.role === 'COUNTER_BILLER' && !mapped.require_password && !input.password) {
      return this.loginWithQuickUser({ userId: row.user_id, rememberDevice: input.rememberDevice });
    }

    if (!input.password) {
      return { success: false, error: 'Password is required.' };
    }

    // Check rate-limit lockout
    if (row.locked_until) {
      const lockExpiry = new Date(row.locked_until).getTime();
      if (!Number.isNaN(lockExpiry) && lockExpiry > Date.now()) {
        const minsLeft = Math.ceil((lockExpiry - Date.now()) / 60000);
        return {
          success: false,
          error: `Account temporarily locked due to too many failed attempts. Try again in ${minsLeft} minute(s).`,
        };
      }
    }

    const policy = SecurityService.getCompanySecurityPolicy(conn);
    const validPwd =
      Boolean(row.password_hash && row.password_salt) &&
      SecureVaultService.verifySecret(input.password, row.password_hash, row.password_salt);
    const validOwnerPin =
      mapped.role === 'OWNER' &&
      ((Boolean(row.pin_hash) && this.verifyPin(row.user_id, input.password)) ||
        (Boolean(policy.pinHash && policy.pinSalt) &&
          SecureVaultService.verifySecret(input.password, policy.pinHash, policy.pinSalt)));

    if (!validPwd && !validOwnerPin) {
      const nextAttempts = Number(row.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= 5;
      const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      conn
        .prepare('UPDATE urp_users SET failed_attempts = ?, locked_until = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
        .run(nextAttempts, lockedUntil, row.user_id);

      if (shouldLock) {
        return {
          success: false,
          error: '5 failed login attempts detected. Account locked for 15 minutes (use Email OTP reset to unlock).',
        };
      }
      return {
        success: false,
        error: `Invalid password (${5 - nextAttempts} attempt${5 - nextAttempts === 1 ? '' : 's'} remaining before lockout).`,
      };
    }

    // Reset failure counter
    conn
      .prepare('UPDATE urp_users SET failed_attempts = 0, locked_until = NULL WHERE user_id = ?')
      .run(row.user_id);

    return this.finalizePrimaryLogin(row, Boolean(input.rememberDevice));
  }

  private async finalizePrimaryLogin(row: any, rememberDevice: boolean, skip2FA = false): Promise<{
    success: boolean;
    requires2FA: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }> {
    const conn = this.getConn();
    const policy = SecurityService.getCompanySecurityPolicy(conn);
    const decryptedLocalTotp = row.totp_secret_enc
      ? SecureVaultService.safeDecryptSecret(String(row.totp_secret_enc))
      : null;

    // Only challenge 2FA on explicit non-PIN login when a local readable 2FA factor exists
    if (!skip2FA && policy.lockMode === 'NONE' && row.two_factor_enabled) {
      const rawMethod = String(row.two_factor_method || 'TOTP').toUpperCase();
      const hasTotp = Boolean(decryptedLocalTotp);
      const hasVerifiedEmail = Boolean(row.email && row.email_verified);
      let method: TwoFactorMethod | null =
        rawMethod === 'BOTH' && hasTotp && hasVerifiedEmail
          ? 'BOTH'
          : rawMethod === 'EMAIL' && hasVerifiedEmail
            ? 'EMAIL'
            : hasTotp
              ? 'TOTP'
              : hasVerifiedEmail
                ? 'EMAIL'
                : null;
      if (method) {
        const challengeToken = crypto.randomBytes(24).toString('hex');
        UserRepository.pending2FAChallenges.set(challengeToken, {
          userId: row.user_id,
          method,
          rememberDevice,
          expiresAt: Date.now() + 10 * 60 * 1000,
        });

        if (method === 'EMAIL' || method === 'BOTH') {
          if (!row.email) {
            if (method === 'EMAIL') {
              return {
                success: false,
                requires2FA: true,
                error: 'Email 2FA is enabled, but no email address is linked to this account.',
              };
            }
            method = 'TOTP';
          } else {
            try {
              await TwoFactorService.sendLiveEmailOtp('LOGIN_2FA', row.email, row.username, {
                allowGmailApi: this.isGoogleOtpAllowed(conn),
              });
            } catch (mailErr: any) {
              if (method === 'EMAIL') {
                throw mailErr;
              }
              method = 'TOTP';
            }
          }
        }
        return {
          success: true,
          requires2FA: true,
          twoFactorMethod: method,
          challengeToken,
          maskedEmail: row.email ? maskEmail(row.email) : undefined,
        };
      }
    }

    conn
      .prepare('UPDATE urp_users SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
      .run(row.user_id);

    const user = this.getUser(row.user_id)!;
    if (rememberDevice) {
      SecureVaultService.createRememberedSession(user);
    } else {
      SecureVaultService.clearRememberedSession();
    }
    ActivityLoggerService.setCurrentActor({
      userId: user.user_id,
      userName: user.username,
      userRole: user.role,
    });
    ActivityLoggerService.log(
      {
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: `Signed in as "${user.username}" [${user.role}]`,
        entityType: 'user',
        entityId: user.user_id,
      },
      conn
    );
    return { success: true, requires2FA: false, user };
  }

  public async verify2FALogin(input: { challengeToken: string; code: string }): Promise<{
    success: boolean;
    user?: User;
    error?: string;
  }> {
    const conn = this.getConn();
    const challenge = UserRepository.pending2FAChallenges.get(input.challengeToken);
    if (!challenge || Date.now() > challenge.expiresAt) {
      UserRepository.pending2FAChallenges.delete(input.challengeToken);
      return { success: false, error: '2FA challenge expired. Please sign in again.' };
    }

    const row = conn.prepare('SELECT * FROM urp_users WHERE user_id = ? AND is_active = 1').get(challenge.userId) as any;
    if (!row) {
      return { success: false, error: 'User account not found.' };
    }

    if (challenge.method === 'BOTH') {
      let verified = false;
      if (row.totp_secret_enc) {
        const secret = SecureVaultService.safeDecryptSecret(row.totp_secret_enc);
        if (secret) {
          verified = TwoFactorService.verifyTotp(secret, input.code);
        }
      }
      if (!verified && row.email) {
        const emailCheck = TwoFactorService.verifyLiveEmailOtp('LOGIN_2FA', row.email, input.code);
        verified = emailCheck.valid;
      }
      if (!verified) {
        return {
          success: false,
          error: 'Invalid 6-digit code. Enter either your Authenticator TOTP code or the Email OTP sent to your inbox.',
        };
      }
    } else if (challenge.method === 'TOTP') {
      if (!row.totp_secret_enc) {
        return { success: false, error: 'TOTP secret missing on user account.' };
      }
      const secret = SecureVaultService.safeDecryptSecret(row.totp_secret_enc);
      if (!secret) {
        return {
          success: false,
          error: 'Authenticator key could not be decrypted on this PC. Use Forgot PIN / 4-Layer Recovery to sign in.',
        };
      }
      const ok = TwoFactorService.verifyTotp(secret, input.code);
      if (!ok) {
        return { success: false, error: 'Invalid 6-digit Authenticator code. Please check device clock & try again.' };
      }
    } else {
      const emailCheck = TwoFactorService.verifyLiveEmailOtp('LOGIN_2FA', row.email || '', input.code);
      if (!emailCheck.valid) {
        return { success: false, error: emailCheck.error || 'Invalid Email OTP code.' };
      }
    }

    UserRepository.pending2FAChallenges.delete(input.challengeToken);
    conn
      .prepare('UPDATE urp_users SET last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
      .run(row.user_id);

    const user = this.getUser(row.user_id)!;
    if (challenge.rememberDevice) {
      SecureVaultService.createRememberedSession(user);
    } else {
      SecureVaultService.clearRememberedSession();
    }
    ActivityLoggerService.setCurrentActor({
      userId: user.user_id,
      userName: user.username,
      userRole: user.role,
    });
    ActivityLoggerService.log(
      {
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: `Completed 2FA (${challenge.method}) sign-in for "${user.username}" [${user.role}]`,
        entityType: 'user',
        entityId: user.user_id,
      },
      conn
    );
    return { success: true, user };
  }

  public async resend2FAEmailOtp(challengeToken: string): Promise<{ success: boolean; error?: string }> {
    const conn = this.getConn();
    const challenge = UserRepository.pending2FAChallenges.get(challengeToken);
    if (!challenge || Date.now() > challenge.expiresAt) {
      return { success: false, error: '2FA session expired. Please sign in again.' };
    }
    if (challenge.method !== 'EMAIL' && challenge.method !== 'BOTH') {
      return { success: false, error: 'Resend is only supported when Email 2FA is active.' };
    }
    const row = conn.prepare('SELECT email, username FROM urp_users WHERE user_id = ?').get(challenge.userId) as any;
    if (!row?.email) {
      return { success: false, error: 'No verified email found for user.' };
    }
    await TwoFactorService.sendLiveEmailOtp('LOGIN_2FA', row.email, row.username, {
      allowGmailApi: this.isGoogleOtpAllowed(conn),
    });
    return { success: true };
  }

  public async loginWithGoogle(rememberDevice = true): Promise<{
    success: boolean;
    requires2FA?: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }> {
    const conn = this.getConn();
    const bundle = await GoogleOAuthService.startGoogleOAuthFlow();
    const googleEmail = bundle.email.trim().toLowerCase();

    let row = conn
      .prepare('SELECT * FROM urp_users WHERE is_active = 1 AND LOWER(email) = ? LIMIT 1')
      .get(googleEmail) as any;

    if (!row) {
      const bootstrap = this.getAuthBootstrapStatus();
      if (bootstrap.needsOnboarding) {
        // First-run owner provisioning via verified Google account (update existing primary OWNER in place)
        const primaryOwner = this.ensureSingleMasterOwner(conn);
        const randomPwd = crypto.randomBytes(24).toString('hex');
        const { hash, salt } = SecureVaultService.hashSecret(randomPwd);
        conn
          .prepare(
            `UPDATE urp_users
             SET username = ?, email = ?, role = 'OWNER', is_active = 1, password_hash = ?, password_salt = ?, email_verified = 1,
                 failed_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?`
          )
          .run(bundle.name || 'Owner', googleEmail, hash, salt, primaryOwner.user_id);
        row = conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(primaryOwner.user_id) as any;
      } else {
        return {
          success: false,
          error: `Google account "${googleEmail}" does not match any authorized user in this company. Add this email in Privacy & RBAC first.`,
        };
      }
    } else if (!row.email_verified) {
      conn.prepare('UPDATE urp_users SET email_verified = 1 WHERE user_id = ?').run(row.user_id);
      row.email_verified = 1;
    }

    return this.finalizePrimaryLogin(row, rememberDevice);
  }

  public async sendPasswordResetOtp(
    emailOrIdentifier: string
  ): Promise<{ success: boolean; provider?: 'gmail' | 'smtp'; maskedEmail?: string; expiresAt?: number; error?: string }> {
    const conn = this.getConn();
    const cleanInput = String(emailOrIdentifier || '').trim().toLowerCase();
    if (!cleanInput) {
      return { success: false, error: 'Enter your registered email, recovery email, or username.' };
    }

    let targetEmail = cleanInput;
    let row = conn
      .prepare('SELECT user_id, username, email FROM urp_users WHERE is_active = 1 AND LOWER(email) = ? LIMIT 1')
      .get(cleanInput) as any;

    if (!row) {
      const recoveryEmail = this.getSetting(conn, 'security_recovery_email').trim().toLowerCase();
      if (recoveryEmail && recoveryEmail === cleanInput) {
        row = conn
          .prepare(
            `SELECT user_id, username, email FROM urp_users
             WHERE is_active = 1 AND role IN ('OWNER', 'ADMIN')
             ORDER BY user_id ASC LIMIT 1`
          )
          .get() as any;
      }
    }

    // Also allow looking up connected Google Account email or exact username for primary Owner recovery
    if (!row) {
      const connectedGoogleEmail = (SecureVaultService.getGoogleTokens()?.email || this.getSetting(conn, 'google_account_email')).trim().toLowerCase();
      if (connectedGoogleEmail && connectedGoogleEmail === cleanInput) {
        row = conn
          .prepare(
            `SELECT user_id, username, email FROM urp_users
             WHERE is_active = 1 AND role IN ('OWNER', 'ADMIN')
             ORDER BY user_id ASC LIMIT 1`
          )
          .get() as any;
      }
    }

    if (!row) {
      row = conn
        .prepare('SELECT user_id, username, email FROM urp_users WHERE is_active = 1 AND LOWER(username) = ? LIMIT 1')
        .get(cleanInput) as any;
      if (row) {
        targetEmail =
          (row.email || this.getSetting(conn, 'security_recovery_email') || SecureVaultService.getGoogleTokens()?.email || '')
            .trim()
            .toLowerCase();
      }
    }

    if (!row) {
      return {
        success: false,
        error: `No active user or configured Recovery Email matches "${cleanInput}".`,
      };
    }

    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return {
        success: false,
        error: 'No valid email address is linked to that account yet. Configure a Recovery Email or use your Master Recovery Key.',
      };
    }

    const sendRes = await TwoFactorService.sendLiveEmailOtp('PASSWORD_RESET', targetEmail, row.username, {
      allowGmailApi: this.isGoogleOtpAllowed(conn),
    });
    return {
      success: true,
      provider: sendRes.provider,
      maskedEmail: maskEmail(targetEmail),
      expiresAt: sendRes.expiresAt,
    };
  }

  public resetPasswordWithOtp(input: {
    email: string;
    otp: string;
    newPassword: string;
    credentialType?: CredentialType;
  }): {
    success: boolean;
    error?: string;
  } {
    const conn = this.getConn();
    this.ensureCredentialColumns(conn);
    const cleanInput = (input.email || '').trim().toLowerCase();

    let verifyEmailKey = cleanInput;
    let row = cleanInput
      ? (conn
          .prepare('SELECT * FROM urp_users WHERE is_active = 1 AND LOWER(email) = ? LIMIT 1')
          .get(cleanInput) as any)
      : null;

    if (!row && cleanInput) {
      const recoveryEmail = this.getSetting(conn, 'security_recovery_email').trim().toLowerCase();
      const connectedGoogleEmail = (SecureVaultService.getGoogleTokens()?.email || this.getSetting(conn, 'google_account_email')).trim().toLowerCase();
      if ((recoveryEmail && recoveryEmail === cleanInput) || (connectedGoogleEmail && connectedGoogleEmail === cleanInput)) {
        row = conn
          .prepare(
            `SELECT * FROM urp_users
             WHERE is_active = 1 AND role IN ('OWNER', 'ADMIN')
             ORDER BY user_id ASC LIMIT 1`
          )
          .get() as any;
      }
    }

    if (!row && cleanInput) {
      row = conn
        .prepare('SELECT * FROM urp_users WHERE is_active = 1 AND LOWER(username) = ? LIMIT 1')
        .get(cleanInput) as any;
      if (row) {
        verifyEmailKey =
          (row.email || this.getSetting(conn, 'security_recovery_email') || SecureVaultService.getGoogleTokens()?.email || '')
            .trim()
            .toLowerCase();
      }
    }

    // Allow offline Master Recovery Key reset for primary Owner even without email input
    const trimmedToken = (input.otp || '').trim();
    const keyHash = this.getSetting(conn, 'master_recovery_key_hash');
    const keySalt = this.getSetting(conn, 'master_recovery_key_salt');
    const isRecoveryKeyMatch =
      Boolean(keyHash && keySalt) &&
      SecureVaultService.verifySecret(trimmedToken.toUpperCase(), keyHash, keySalt);

    if (!row && isRecoveryKeyMatch) {
      row = conn
        .prepare(
          `SELECT * FROM urp_users
           WHERE is_active = 1 AND role IN ('OWNER', 'ADMIN')
           ORDER BY user_id ASC LIMIT 1`
        )
        .get() as any;
    }

    if (!row) {
      return { success: false, error: 'Account not found for that Email / Recovery Email.' };
    }

    if (!isRecoveryKeyMatch) {
      if (!verifyEmailKey) {
        return { success: false, error: 'Enter your Registered Email, Recovery Email, or Master Recovery Key.' };
      }
      const otpRes = TwoFactorService.verifyLiveEmailOtp('PASSWORD_RESET', verifyEmailKey, trimmedToken);
      if (!otpRes.valid) {
        return { success: false, error: otpRes.error || 'Invalid or expired OTP / Master Recovery Key.' };
      }
    }

    const requestedType: CredentialType =
      input.credentialType === 'PIN_4' || input.credentialType === 'PIN_6'
        ? input.credentialType
        : 'PASSWORD';

    let payload;
    try {
      payload = this.validateAndPrepareCredential(
        normalizeRole(row.role || 'OWNER'),
        requestedType,
        input.newPassword,
        false
      );
    } catch (err: any) {
      return { success: false, error: err.message };
    }

    conn
      .prepare(
        `UPDATE urp_users
         SET password_hash = ?, password_salt = ?, pin_hash = ?, pin_salt = ?,
             credential_type = ?, credential_plain_enc = ?, require_password = 1,
             email_verified = 1, failed_attempts = 0, locked_until = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`
      )
      .run(
        payload.passwordHash,
        payload.passwordSalt,
        payload.pinHash,
        payload.pinSalt,
        payload.effectiveType,
        payload.plainEnc,
        row.user_id
      );

    ActivityLoggerService.log(
      {
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: `Reset login ${payload.effectiveType} for "${row.username}" via ${isRecoveryKeyMatch ? 'Master Recovery Key' : 'Email OTP'}`,
        entityType: 'user',
        entityId: row.user_id,
      },
      conn
    );

    return { success: true };
  }

  // =========================================================================
  // 2FA Configuration Management (Non-Colliding TOTP & Email OTP)
  // =========================================================================

  public async startTotpSetup(userId: number): Promise<{
    qrDataUrl: string;
    manualSecret: string;
    otpAuthUri: string;
  }> {
    const user = this.getUser(userId);
    if (!user) throw new Error('User not found.');
    const label = user.email || user.username;
    const { secret, otpAuthUri, qrDataUrl } = await TwoFactorService.createTotpEnrollment(label);
    UserRepository.pendingTotpSecrets.set(userId, {
      secret,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return { qrDataUrl, manualSecret: secret, otpAuthUri };
  }

  public verifyAndEnableTotp(userId: number, code: string): { success: boolean; user?: User; error?: string } {
    const conn = this.getConn();
    const pending = UserRepository.pendingTotpSecrets.get(userId);
    if (!pending || Date.now() > pending.expiresAt) {
      UserRepository.pendingTotpSecrets.delete(userId);
      return { success: false, error: 'TOTP setup expired. Generate a new QR code and try again.' };
    }

    const valid = TwoFactorService.verifyTotp(pending.secret, code);
    if (!valid) {
      return { success: false, error: 'Invalid 6-digit verification code from your authenticator app.' };
    }

    const row = conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(userId) as any;
    const emailWasActive =
      Boolean(row?.two_factor_enabled) &&
      Boolean(row?.email_verified) &&
      (row?.two_factor_method === 'EMAIL' || row?.two_factor_method === 'BOTH');
    const nextMethod: TwoFactorMethod = emailWasActive ? 'BOTH' : 'TOTP';

    const encryptedSecret = SecureVaultService.encryptSecret(pending.secret);
    conn
      .prepare(
        `UPDATE urp_users
         SET totp_secret_enc = ?, two_factor_enabled = 1, two_factor_method = ?, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`
      )
      .run(encryptedSecret, nextMethod, userId);

    this.setSetting(conn, 'totp_2fa_enabled', '1');
    UserRepository.pendingTotpSecrets.delete(userId);
    return { success: true, user: this.getUser(userId)! };
  }

  public async sendEmailVerificationOtp(userId: number, email: string): Promise<{ success: boolean; error?: string }> {
    const conn = this.getConn();
    const user = this.getUser(userId);
    if (!user) return { success: false, error: 'User not found.' };
    await TwoFactorService.sendLiveEmailOtp('VERIFY_EMAIL', email.trim().toLowerCase(), user.username, {
      allowGmailApi: this.isGoogleOtpAllowed(conn),
    });
    return { success: true };
  }

  public confirmEmailAndEnable2FA(userId: number, email: string, otp: string, enableAs2FA = true): {
    success: boolean;
    user?: User;
    error?: string;
  } {
    const conn = this.getConn();
    const cleanEmail = email.trim().toLowerCase();
    const check = TwoFactorService.verifyLiveEmailOtp('VERIFY_EMAIL', cleanEmail, otp);
    if (!check.valid) {
      return { success: false, error: check.error || 'Invalid OTP code.' };
    }

    if (enableAs2FA) {
      const row = conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(userId) as any;
      const totpWasActive =
        Boolean(row?.two_factor_enabled) &&
        Boolean(row?.totp_secret_enc) &&
        (row?.two_factor_method === 'TOTP' || row?.two_factor_method === 'BOTH');
      const nextMethod: TwoFactorMethod = totpWasActive ? 'BOTH' : 'EMAIL';

      conn
        .prepare(
          `UPDATE urp_users
           SET email = ?, email_verified = 1, two_factor_enabled = 1, two_factor_method = ?, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .run(cleanEmail, nextMethod, userId);
      this.setSetting(conn, 'email_2fa_enabled', '1');
    } else {
      conn
        .prepare(
          `UPDATE urp_users SET email = ?, email_verified = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`
        )
        .run(cleanEmail, userId);
    }

    return { success: true, user: this.getUser(userId)! };
  }

  public disableTwoFactor(
    userId: number,
    passwordOrCode: string,
    channel: 'ALL' | 'TOTP' | 'EMAIL' = 'ALL'
  ): { success: boolean; user?: User; error?: string } {
    const conn = this.getConn();
    const row = conn.prepare('SELECT * FROM urp_users WHERE user_id = ?').get(userId) as any;
    if (!row) return { success: false, error: 'User not found.' };

    let authorized = false;
    if (row.password_hash && row.password_salt) {
      authorized = SecureVaultService.verifySecret(passwordOrCode, row.password_hash, row.password_salt);
    }
    if (!authorized && row.totp_secret_enc) {
      const secret = SecureVaultService.safeDecryptSecret(row.totp_secret_enc);
      if (secret) {
        authorized = TwoFactorService.verifyTotp(secret, passwordOrCode);
      }
    }

    if (!authorized) {
      return { success: false, error: 'Enter your current account Password/PIN (or 6-digit TOTP code) to disable 2FA.' };
    }

    const currentMethod = String(row.two_factor_method || 'TOTP').toUpperCase();
    if (channel === 'TOTP') {
      const keepEmail = currentMethod === 'BOTH' && Boolean(row.email_verified);
      conn
        .prepare(
          `UPDATE urp_users
           SET two_factor_enabled = ?, two_factor_method = ?, totp_secret_enc = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .run(keepEmail ? 1 : 0, keepEmail ? 'EMAIL' : 'TOTP', userId);
      this.setSetting(conn, 'totp_2fa_enabled', '0');
    } else if (channel === 'EMAIL') {
      const keepTotp = currentMethod === 'BOTH' && Boolean(row.totp_secret_enc);
      conn
        .prepare(
          `UPDATE urp_users
           SET two_factor_enabled = ?, two_factor_method = ?, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .run(keepTotp ? 1 : 0, keepTotp ? 'TOTP' : 'EMAIL', userId);
      this.setSetting(conn, 'email_2fa_enabled', '0');
    } else {
      conn
        .prepare(
          `UPDATE urp_users
           SET two_factor_enabled = 0, totp_secret_enc = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .run(userId);
      this.setSetting(conn, 'totp_2fa_enabled', '0');
      this.setSetting(conn, 'email_2fa_enabled', '0');
    }

    return { success: true, user: this.getUser(userId)! };
  }

  public getCentralSecuritySummary(userId?: number): CentralSecuritySummary {
    const conn = this.getConn();
    const gStatus = GoogleCloudService.getUserStatus();
    const smtp = SecureVaultService.getSmtpConfig();

    const owner = userId
      ? this.getUser(userId)
      : (() => {
          const r = conn
            .prepare("SELECT * FROM urp_users WHERE is_active = 1 AND role IN ('OWNER', 'ADMIN') ORDER BY user_id ASC LIMIT 1")
            .get();
          return r ? this.mapUserRow(r) : null;
        })();

    const recoveryEmail = this.getSetting(conn, 'security_recovery_email') || owner?.email || '';
    const googleGmailEnabled = this.getSetting(conn, 'google_gmail_enabled', '1') !== '0';
    const googleDriveEnabled = this.getSetting(conn, 'google_drive_enabled', '1') !== '0';
    const googleOtpEnabled = this.getSetting(conn, 'google_otp_enabled', '1') !== '0';
    const hasMasterRecoveryKey = Boolean(this.getSetting(conn, 'master_recovery_key_hash'));
    const lastRecoveryKeyCreatedAt = this.getSetting(conn, 'master_recovery_key_created_at') || null;

    return {
      recoveryEmail,
      googleOAuthConnected: Boolean(gStatus.isConnected),
      googleEmail: gStatus.user?.email || null,
      googleName: gStatus.user?.name || null,
      googleGmailEnabled,
      googleDriveEnabled,
      googleOtpEnabled,
      smtpConfigured: Boolean(smtp?.host && smtp?.user),
      smtpUser: smtp?.user || null,
      totpEnabled: Boolean(owner?.totp_enabled),
      email2faEnabled: Boolean(owner?.email_2fa_enabled),
      hasMasterRecoveryKey,
      lastRecoveryKeyCreatedAt,
    };
  }

  public saveGoogleServiceToggles(input: {
    googleGmailEnabled?: boolean;
    googleDriveEnabled?: boolean;
    googleOtpEnabled?: boolean;
  }): CentralSecuritySummary {
    const conn = this.getConn();
    if (typeof input.googleGmailEnabled === 'boolean') {
      this.setSetting(conn, 'google_gmail_enabled', input.googleGmailEnabled ? '1' : '0');
    }
    if (typeof input.googleDriveEnabled === 'boolean') {
      this.setSetting(conn, 'google_drive_enabled', input.googleDriveEnabled ? '1' : '0');
    }
    if (typeof input.googleOtpEnabled === 'boolean') {
      this.setSetting(conn, 'google_otp_enabled', input.googleOtpEnabled ? '1' : '0');
    }
    return this.getCentralSecuritySummary();
  }

  public saveRecoveryEmail(email: string): CentralSecuritySummary {
    const conn = this.getConn();
    const clean = email.trim().toLowerCase();
    if (clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      throw new Error('Please enter a valid Recovery Email address.');
    }
    this.setSetting(conn, 'security_recovery_email', clean);
    return this.getCentralSecuritySummary();
  }

  public generateMasterRecoveryKey(): { recoveryKey: string; createdAt: string } {
    const conn = this.getConn();
    const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
    const recoveryKey = `BGS-${seg()}-${seg()}-${seg()}`;
    const { hash, salt } = SecureVaultService.hashSecret(recoveryKey);
    const createdAt = new Date().toISOString();
    this.setSetting(conn, 'master_recovery_key_hash', hash);
    this.setSetting(conn, 'master_recovery_key_salt', salt);
    this.setSetting(conn, 'master_recovery_key_created_at', createdAt);
    ActivityLoggerService.log(
      {
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: 'Generated new Master Offline Recovery Key (hashed with scrypt)',
        entityType: 'security',
      },
      conn
    );
    return { recoveryKey, createdAt };
  }

  public logoutSession(): void {
    const actor = ActivityLoggerService.getCurrentActor();
    ActivityLoggerService.log({
      actionType: 'AUTH',
      moduleName: 'Sync & Accounts',
      description: `Signed out "${actor.userName}" [${actor.userRole}]`,
      entityType: 'user',
      entityId: actor.userId,
    });
    SecureVaultService.clearRememberedSession();
    ActivityLoggerService.setCurrentActor(null);
  }
}
