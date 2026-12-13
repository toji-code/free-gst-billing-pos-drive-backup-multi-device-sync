import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { app, BrowserWindow, dialog } from 'electron';
import { getDatabaseConnection, hasActiveDatabaseConnection, SQLiteConnection } from '../db/connection';
import { SecureVaultService } from './secure-vault.service';
import { TwoFactorService, verifyTotpCode } from './two-factor.service';
import { GoogleOAuthService } from './google-oauth.service';
import { ActivityLoggerService } from './activity-logger.service';
import { SyncEngineService, syncEventBus } from './sync-engine.service';
import { DeviceIdentityService } from '../main/device-identity';
import {
  CompanyPolicyLockMode,
  SecurityLockMode,
  SecurityQuestionEntry,
  SecurityStatusSnapshot,
} from '../../src/types/user';

export const SECURITY_CONSENT_WARNING =
  'BGS Billing & GST Software uses local, zero-knowledge encryption for App Lock and Multi-User PINs. We do not store your PINs, Authenticator secrets, or recovery keys on any server and cannot reset them for you. If you lose access to your Mobile Authenticator app, forget your PIN, lose your .bgskey recovery file, and cannot answer your 3 security questions (or verify local OS Administrator credentials), your local company database may become permanently inaccessible.';

function hashQuestionAnswer(answer: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const norm = String(answer || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const hash = crypto.createHash('sha256').update(`${salt}:${norm}`).digest('hex');
  return { hash, salt };
}

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

export class SecurityService {
  // Tracks the latest unlocked policy_version per company UUID (or '__default__') in main-process memory.
  // Bumping policy_version locally or via remote sync immediately invalidates prior unlocks.
  private static unlockedPolicyVersionByCompany = new Map<string, number>();
  private static activeTerminalUserSession = new Map<string, { userId: number; pinHash: string }>();

  public static setActiveTerminalSessionUser(
    user: { userId: number; pinHash?: string },
    conn?: SQLiteConnection
  ): void {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    const companyKey = this.resolveCompanyKey(db || undefined);
    let pinHash = String(user.pinHash || '');
    if (!pinHash && db && db.isOpen()) {
      try {
        const row = db
          .prepare('SELECT pin_hash FROM urp_users WHERE user_id = ? LIMIT 1')
          .get(user.userId) as { pin_hash?: string } | undefined;
        pinHash = String(row?.pin_hash || '');
      } catch {
        // ignore
      }
    }
    this.activeTerminalUserSession.set(companyKey, { userId: user.userId, pinHash });
  }

  public static validateActiveTerminalSessionUser(conn?: SQLiteConnection): {
    invalidated: boolean;
    reason?: string;
  } {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (!db || !db.isOpen()) return { invalidated: false };
    const companyKey = this.resolveCompanyKey(db);
    const session = this.activeTerminalUserSession.get(companyKey);
    if (!session) return { invalidated: false };

    const policy = this.getCompanySecurityPolicy(db);
    if (policy.lockMode !== 'MULTI_USER_PIN' && policy.lockMode !== 'GLOBAL_FREEZE') {
      return { invalidated: false };
    }

    try {
      const row = db
        .prepare('SELECT user_id, is_active, pin_hash FROM urp_users WHERE user_id = ? LIMIT 1')
        .get(session.userId) as { user_id?: number; is_active?: number; pin_hash?: string } | undefined;
      if (!row || Number(row.is_active) !== 1) {
        this.lockSession(db, false);
        syncEventBus.emit('security-policy-changed', this.getActiveSecurityStatus(db));
        return { invalidated: true, reason: 'USER_DEACTIVATED' };
      }
      if (session.pinHash !== String(row.pin_hash || '')) {
        this.lockSession(db, false);
        syncEventBus.emit('security-policy-changed', this.getActiveSecurityStatus(db));
        return { invalidated: true, reason: 'USER_PIN_CHANGED' };
      }
    } catch {
      // ignore read failure
    }
    return { invalidated: false };
  }

  public static computeOwnerPolicySig(
    pinHash: string,
    firmId: number,
    lockMode: string,
    policyVersion: number,
    lockedByDeviceId: string
  ): string {
    if (!pinHash) return '';
    return sha256Hex(`${pinHash}:${firmId}:${lockMode}:${policyVersion}:${lockedByDeviceId}`);
  }

  public static verifyOwnerPolicySig(
    incomingRow: Record<string, any>,
    localPinHash: string
  ): boolean {
    const sig = String(incomingRow.owner_auth_sig || '').trim();
    if (!sig || !localPinHash) return false;
    const expected = this.computeOwnerPolicySig(
      localPinHash,
      Number(incomingRow.firm_id || 1),
      String(incomingRow.lock_mode || 'NONE').toUpperCase(),
      Number(incomingRow.policy_version || 1),
      String(incomingRow.locked_by_device_id || '')
    );
    return sig === expected;
  }

  private static verifyOwnerPinAgainstDbOrPolicy(db: SQLiteConnection, pin: string): boolean {
    const clean = String(pin || '').trim();
    if (!clean) return false;
    const policy = this.getCompanySecurityPolicy(db);
    if (policy.pinHash && policy.pinSalt && SecureVaultService.verifySecret(clean, policy.pinHash, policy.pinSalt)) {
      return true;
    }
    const devLock = SecureVaultService.getDeviceLockConfig();
    if (devLock.enabled && SecureVaultService.verifyDeviceLockPin(clean)) {
      return true;
    }
    try {
      const ownerRow = db
        .prepare(
          `SELECT password_hash, password_salt, pin_hash
           FROM urp_users WHERE UPPER(COALESCE(role,'')) IN ('OWNER','ADMIN') ORDER BY user_id ASC LIMIT 1`
        )
        .get() as any;
      if (!ownerRow) return false;
      if (ownerRow.password_hash && ownerRow.password_salt && SecureVaultService.verifySecret(clean, ownerRow.password_hash, ownerRow.password_salt)) {
        return true;
      }
      if (ownerRow.pin_hash && String(ownerRow.pin_hash).startsWith('scrypt:')) {
        const parts = String(ownerRow.pin_hash).split(':');
        if (parts.length === 3 && SecureVaultService.verifySecret(clean, parts[2], parts[1])) {
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  }

  public static assertHostOrOwnerAuthority(
    db: SQLiteConnection,
    ownerPin?: string
  ): { isPrimaryHost: boolean; verifiedByOwnerPin: boolean } {
    const cfg = SecureVaultService.getSyncConfig();
    const identity = DeviceIdentityService.getOrCreateIdentity();
    const policy = this.getCompanySecurityPolicy(db);

    const effectiveHostId =
      policy.primaryHostDeviceId ||
      this.getDbSetting(db, 'primary_host_device_id', '').trim();
    const isPrimaryHost =
      cfg.lanRole === 'HOST' ||
      (Boolean(effectiveHostId) && effectiveHostId === identity.deviceUuid) ||
      (!effectiveHostId && cfg.syncMode === 'OFFLINE');

    if (isPrimaryHost) {
      return { isPrimaryHost: true, verifiedByOwnerPin: false };
    }

    if (ownerPin && this.verifyOwnerPinAgainstDbOrPolicy(db, ownerPin)) {
      return { isPrimaryHost: false, verifiedByOwnerPin: true };
    }

    throw new Error(
      'Only the Primary Host PC (or verified Owner PIN) can change company lock settings or trigger Global Lockdown.'
    );
  }

  private static resolveCompanyKey(conn?: SQLiteConnection): string {
    try {
      const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
      if (db && db.isOpen()) {
        const row = db
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
          .get() as { setting_value?: string } | undefined;
        if (row?.setting_value) return String(row.setting_value).trim();
      }
    } catch {
      // ignore
    }
    const cfg = SecureVaultService.getSyncConfig();
    return String(cfg.pairedCompanyUuid || '').trim() || '__default__';
  }

  public static getCompanySecurityPolicy(conn?: SQLiteConnection): {
    firmId: number;
    lockMode: CompanyPolicyLockMode;
    pinHash: string;
    pinSalt: string;
    policyVersion: number;
    lockedByDeviceId: string;
    primaryHostDeviceId: string;
    ownerAuthSig: string;
    ownerGoogleEmail: string;
    offlineLeaseHours: number;
    revokedDeviceIds: string[];
    updatedAtUtc: string;
  } {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (!db || !db.isOpen()) {
      return {
        firmId: 1,
        lockMode: 'NONE',
        pinHash: '',
        pinSalt: '',
        policyVersion: 1,
        lockedByDeviceId: '',
        primaryHostDeviceId: '',
        ownerAuthSig: '',
        ownerGoogleEmail: '',
        offlineLeaseHours: 72,
        revokedDeviceIds: [],
        updatedAtUtc: '',
      };
    }

    const fallbackHostId = this.getDbSetting(db, 'primary_host_device_id', '').trim();

    try {
      const hasTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'company_security_policy'")
        .get() as { name?: string } | undefined;
      if (hasTable?.name) {
        const row = db
          .prepare('SELECT * FROM company_security_policy WHERE is_deleted = 0 ORDER BY firm_id ASC LIMIT 1')
          .get() as Record<string, any> | undefined;
        if (row) {
          let revoked: string[] = [];
          try {
            const parsed = JSON.parse(String(row.revoked_device_ids_json || '[]'));
            if (Array.isArray(parsed)) {
              revoked = parsed.map((id) => String(id || '').trim()).filter(Boolean);
            }
          } catch {
            revoked = [];
          }
          const rawMode = String(row.lock_mode || 'NONE').toUpperCase();
          const lockMode: CompanyPolicyLockMode =
            rawMode === 'OWNER_PIN' || rawMode === 'MULTI_USER_PIN' || rawMode === 'GLOBAL_FREEZE'
              ? (rawMode as CompanyPolicyLockMode)
              : 'NONE';
          return {
            firmId: Number(row.firm_id || 1),
            lockMode,
            pinHash: String(row.pin_hash || ''),
            pinSalt: String(row.pin_salt || ''),
            policyVersion: Math.max(1, Number(row.policy_version || 1)),
            lockedByDeviceId: String(row.locked_by_device_id || ''),
            primaryHostDeviceId: String(row.primary_host_device_id || fallbackHostId || ''),
            ownerAuthSig: String(row.owner_auth_sig || ''),
            ownerGoogleEmail: String(row.owner_google_email || '').trim().toLowerCase(),
            offlineLeaseHours: Math.max(1, Number(row.offline_lease_hours || 72)),
            revokedDeviceIds: revoked,
            updatedAtUtc: String(row.updated_at_utc || ''),
          };
        }
      }
    } catch {
      // Fallback below
    }

    const multiUser = this.getDbSetting(db, 'multi_user_pin_enabled', '0') === '1';
    return {
      firmId: 1,
      lockMode: multiUser ? 'MULTI_USER_PIN' : 'NONE',
      pinHash: '',
      pinSalt: '',
      policyVersion: 1,
      lockedByDeviceId: '',
      primaryHostDeviceId: fallbackHostId,
      ownerAuthSig: '',
      ownerGoogleEmail: this.getDbSetting(db, 'security_recovery_email', '').trim().toLowerCase(),
      offlineLeaseHours: 72,
      revokedDeviceIds: [],
      updatedAtUtc: '',
    };
  }

  public static upsertCompanySecurityPolicy(
    updates: Partial<{
      lockMode: CompanyPolicyLockMode;
      pinHash: string;
      pinSalt: string;
      ownerGoogleEmail: string;
      offlineLeaseHours: number;
      revokedDeviceIds: string[];
      keepLocalUnlocked: boolean;
      ownerPin: string;
      bypassAuthorityCheck: boolean;
    }>,
    conn?: SQLiteConnection
  ) {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (!db || !db.isOpen()) {
      throw new Error('Active company database is required to update security policy.');
    }

    let authCheck = { isPrimaryHost: true, verifiedByOwnerPin: false };
    if (!updates.bypassAuthorityCheck) {
      authCheck = this.assertHostOrOwnerAuthority(db, updates.ownerPin);
    }

    const cfg = SecureVaultService.getSyncConfig();
    const current = this.getCompanySecurityPolicy(db);
    const identity = DeviceIdentityService.getOrCreateIdentity();
    const nextVersion = current.policyVersion + 1;
    const nextMode = updates.lockMode ?? current.lockMode;
    const nextPinHash = updates.pinHash !== undefined ? updates.pinHash : current.pinHash;
    const nextPinSalt = updates.pinSalt !== undefined ? updates.pinSalt : current.pinSalt;
    const nextOwnerEmail = (
      updates.ownerGoogleEmail !== undefined ? updates.ownerGoogleEmail : current.ownerGoogleEmail
    )
      .trim()
      .toLowerCase();
    const nextLeaseHours = Math.max(1, Number(updates.offlineLeaseHours ?? current.offlineLeaseHours));
    const nextRevoked = Array.from(
      new Set((updates.revokedDeviceIds ?? current.revokedDeviceIds).map((v) => String(v || '').trim()).filter(Boolean))
    );
    const nextPrimaryHostId =
      current.primaryHostDeviceId ||
      (cfg.lanRole === 'HOST' ? identity.deviceUuid : '');
    const sigBaseHash = current.pinHash || nextPinHash;
    const ownerAuthSig =
      authCheck.verifiedByOwnerPin || sigBaseHash
        ? this.computeOwnerPolicySig(sigBaseHash, current.firmId, nextMode, nextVersion, identity.deviceUuid)
        : '';
    const nowUtc = new Date().toISOString();
    const syncUuid = `policy-firm-${current.firmId}`;

    db.prepare(
      `INSERT INTO company_security_policy (
         firm_id, lock_mode, pin_hash, pin_salt, policy_version,
         locked_by_device_id, primary_host_device_id, owner_auth_sig, owner_google_email, offline_lease_hours,
         revoked_device_ids_json, updated_at_utc, sync_uuid, is_deleted
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(firm_id) DO UPDATE SET
         lock_mode = excluded.lock_mode,
         pin_hash = excluded.pin_hash,
         pin_salt = excluded.pin_salt,
         policy_version = excluded.policy_version,
         locked_by_device_id = excluded.locked_by_device_id,
         primary_host_device_id = COALESCE(NULLIF(company_security_policy.primary_host_device_id, ''), excluded.primary_host_device_id),
         owner_auth_sig = excluded.owner_auth_sig,
         owner_google_email = excluded.owner_google_email,
         offline_lease_hours = excluded.offline_lease_hours,
         revoked_device_ids_json = excluded.revoked_device_ids_json,
         updated_at_utc = excluded.updated_at_utc,
         sync_uuid = excluded.sync_uuid,
         is_deleted = 0`
    ).run(
      current.firmId,
      nextMode,
      nextPinHash,
      nextPinSalt,
      nextVersion,
      identity.deviceUuid,
      nextPrimaryHostId,
      ownerAuthSig,
      nextOwnerEmail,
      nextLeaseHours,
      JSON.stringify(nextRevoked),
      nowUtc,
      syncUuid
    );

    const companyKey = this.resolveCompanyKey(db);
    if (nextMode === 'NONE') {
      this.unlockedPolicyVersionByCompany.set(companyKey, nextVersion);
    } else if (updates.lockMode === 'GLOBAL_FREEZE' || updates.keepLocalUnlocked === false) {
      // Triggering Global Freeze or explicit remote Lock Screen locks current + peer terminals
      this.unlockedPolicyVersionByCompany.delete(companyKey);
    } else {
      // Configuration setup/PIN change keeps Host session unlocked while advancing policy_version for peers
      this.unlockedPolicyVersionByCompany.set(companyKey, nextVersion);
    }

    if (companyKey && companyKey !== '__default__') {
      SecureVaultService.issueOfflineLease({
        companyId: companyKey,
        policyVersion: nextVersion,
        leaseHours: nextLeaseHours,
      });
    }

    SyncEngineService.recordSyncMutation(
      { tableName: 'company_security_policy', pkValue: current.firmId, operation: 'UPSERT' },
      db
    );
    syncEventBus.emit('outbox-queued', { tableName: 'company_security_policy', firmId: current.firmId });
    const fullRow = db
      .prepare('SELECT * FROM company_security_policy WHERE firm_id = ? LIMIT 1')
      .get(current.firmId) as Record<string, any> | undefined;
    syncEventBus.emit('security-policy-changed', fullRow || {
      firm_id: current.firmId,
      lock_mode: nextMode,
      pin_hash: nextPinHash,
      pin_salt: nextPinSalt,
      policy_version: nextVersion,
      locked_by_device_id: identity.deviceUuid,
      owner_google_email: nextOwnerEmail,
      offline_lease_hours: nextLeaseHours,
      revoked_device_ids_json: JSON.stringify(nextRevoked),
      updated_at_utc: nowUtc,
      sync_uuid: syncUuid,
    });

    return this.getCompanySecurityPolicy(db);
  }

  public static appendRevokedDeviceToPolicy(
    deviceId: string,
    conn?: SQLiteConnection,
    ownerPin?: string
  ): void {
    const cleanId = String(deviceId || '').trim();
    if (!cleanId) return;
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (!db || !db.isOpen()) return;
    const current = this.getCompanySecurityPolicy(db);
    if (current.revokedDeviceIds.includes(cleanId)) {
      this.upsertCompanySecurityPolicy({ revokedDeviceIds: current.revokedDeviceIds, ownerPin }, db);
      return;
    }
    this.upsertCompanySecurityPolicy(
      { revokedDeviceIds: [...current.revokedDeviceIds, cleanId], ownerPin },
      db
    );
  }

  public static setGlobalFreeze(
    enabled: boolean,
    conn?: SQLiteConnection,
    ownerPin?: string
  ): { success: boolean; status: SecurityStatusSnapshot; error?: string } {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (!db || !db.isOpen()) {
      return {
        success: false,
        status: this.getActiveSecurityStatus(),
        error: 'Open a company workspace before activating Global Lockdown.',
      };
    }

    const actor = ActivityLoggerService.getCurrentActor();
    const role = String(actor.userRole || '').toUpperCase();
    if (role !== 'OWNER' && role !== 'ADMIN' && !ownerPin) {
      return {
        success: false,
        status: this.getActiveSecurityStatus(db),
        error: 'Only the Master Owner (or verified Owner PIN) can trigger or clear Global Company Lockdown.',
      };
    }

    try {
      this.assertHostOrOwnerAuthority(db, ownerPin);
    } catch (authErr: any) {
      return {
        success: false,
        status: this.getActiveSecurityStatus(db),
        error: authErr?.message || 'Only the Primary Host PC (or verified Owner PIN) can trigger Global Lockdown.',
      };
    }

    const current = this.getCompanySecurityPolicy(db);
    let nextMode: CompanyPolicyLockMode = 'NONE';
    let pinHash = current.pinHash;
    let pinSalt = current.pinSalt;

    if (enabled) {
      this.setDbSetting(db, 'pre_freeze_lock_mode', current.lockMode === 'GLOBAL_FREEZE' ? 'NONE' : current.lockMode);
      nextMode = 'GLOBAL_FREEZE';
      if (!pinHash || !pinSalt) {
        const ownerRow = db
          .prepare(
            `SELECT password_hash, password_salt, pin_hash, pin_salt, email
             FROM urp_users
             WHERE UPPER(COALESCE(role, '')) IN ('OWNER', 'ADMIN')
             ORDER BY user_id ASC LIMIT 1`
          )
          .get() as any;
        if (ownerRow) {
          pinHash = String(ownerRow.password_hash || ownerRow.pin_hash || '');
          pinSalt = String(ownerRow.password_salt || ownerRow.pin_salt || '');
        }
      }
    } else {
      const prior = this.getDbSetting(db, 'pre_freeze_lock_mode', 'NONE').toUpperCase();
      nextMode =
        prior === 'MULTI_USER_PIN' || prior === 'OWNER_PIN'
          ? (prior as CompanyPolicyLockMode)
          : this.getDbSetting(db, 'multi_user_pin_enabled', '0') === '1'
            ? 'MULTI_USER_PIN'
            : 'NONE';
    }

    this.upsertCompanySecurityPolicy(
      {
        lockMode: nextMode,
        pinHash,
        pinSalt,
        ownerPin,
      },
      db
    );

    try {
      ActivityLoggerService.log(
        {
          actionType: 'AUTH',
          moduleName: 'Security & Access',
          description: enabled
            ? 'Triggered GLOBAL FREEZE lockdown across all synced PCs'
            : `Released GLOBAL FREEZE lockdown (restored mode: ${nextMode})`,
          entityType: 'security',
        },
        db
      );
    } catch {
      // ignore audit failure
    }

    return { success: true, status: this.getActiveSecurityStatus(db) };
  }

  public static markSessionUnlocked(conn?: SQLiteConnection, policyVersion?: number): void {
    const companyKey = this.resolveCompanyKey(conn);
    const ver = policyVersion ?? this.getCompanySecurityPolicy(conn).policyVersion;
    this.unlockedPolicyVersionByCompany.set(companyKey, ver);
  }

  public static lockSession(conn?: SQLiteConnection, propagateIfHost = false): void {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    const companyKey = this.resolveCompanyKey(db || undefined);
    this.unlockedPolicyVersionByCompany.delete(companyKey);

    if (propagateIfHost && db && db.isOpen()) {
      const cfg = SecureVaultService.getSyncConfig();
      const deviceLock = SecureVaultService.getDeviceLockConfig();
      const policy = this.getCompanySecurityPolicy(db);
      if (cfg.lanRole === 'HOST' && cfg.syncMode !== 'OFFLINE') {
        if (policy.lockMode !== 'NONE') {
          this.upsertCompanySecurityPolicy(
            { lockMode: policy.lockMode, keepLocalUnlocked: false },
            db
          );
          return;
        }
        if (deviceLock.enabled && deviceLock.pinHash && deviceLock.pinSalt) {
          this.upsertCompanySecurityPolicy(
            {
              lockMode: 'OWNER_PIN',
              pinHash: deviceLock.pinHash,
              pinSalt: deviceLock.pinSalt,
              keepLocalUnlocked: false,
            },
            db
          );
        }
      }
    }
  }

  public static getWorkspaceLockEvaluation(conn?: SQLiteConnection): {
    workspaceLocked: boolean;
    clockTampered: boolean;
    offlineLeaseInvalid: boolean;
    offlineLeaseReason?: string;
    policyVersion: number;
    policyLockMode: CompanyPolicyLockMode;
  } {
    const clock = SecureVaultService.recordMonotonicUtc();
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    const deviceLock = SecureVaultService.getDeviceLockConfig();
    const policy = this.getCompanySecurityPolicy(db || undefined);
    const cfg = SecureVaultService.getSyncConfig();
    const companyKey = this.resolveCompanyKey(db || undefined);

    let offlineLeaseInvalid = false;
    let offlineLeaseReason: string | undefined;
    const isSecondaryClient =
      cfg.syncMode !== 'OFFLINE' &&
      cfg.lanRole === 'CLIENT' &&
      companyKey !== '__default__' &&
      Boolean(cfg.pairedHostDeviceId || cfg.pairedHostIp || cfg.pairedCompanyUuid);

    if (isSecondaryClient) {
      const leaseCheck = SecureVaultService.verifyOfflineLease(companyKey, policy.policyVersion);
      if (!leaseCheck.valid) {
        if (leaseCheck.reason === 'EXPIRED' || leaseCheck.reason === 'CLOCK_TAMPERED' || leaseCheck.reason === 'BAD_SIGNATURE') {
          offlineLeaseInvalid = true;
          offlineLeaseReason = leaseCheck.reason;
        }
      }
    }

    if (policy.lockMode !== 'NONE') {
      const unlockedVer = this.unlockedPolicyVersionByCompany.get(companyKey);
      const lockedByPolicy = unlockedVer !== policy.policyVersion;
      return {
        workspaceLocked: lockedByPolicy || clock.clockTampered || offlineLeaseInvalid,
        clockTampered: clock.clockTampered,
        offlineLeaseInvalid,
        offlineLeaseReason,
        policyVersion: policy.policyVersion,
        policyLockMode: policy.lockMode,
      };
    }

    if (deviceLock.enabled) {
      const unlockedVer = this.unlockedPolicyVersionByCompany.get(companyKey);
      const lockedByDevice = unlockedVer === undefined;
      return {
        workspaceLocked: lockedByDevice || clock.clockTampered || offlineLeaseInvalid,
        clockTampered: clock.clockTampered,
        offlineLeaseInvalid,
        offlineLeaseReason,
        policyVersion: policy.policyVersion,
        policyLockMode: policy.lockMode,
      };
    }

    return {
      workspaceLocked: Boolean((isSecondaryClient && clock.clockTampered) || offlineLeaseInvalid),
      clockTampered: clock.clockTampered,
      offlineLeaseInvalid,
      offlineLeaseReason,
      policyVersion: policy.policyVersion,
      policyLockMode: policy.lockMode,
    };
  }

  public static requireUnlockedWorkspace(actionLabel = 'this operation'): void {
    if (!hasActiveDatabaseConnection()) return;
    const db = getDatabaseConnection();
    const evalRes = this.getWorkspaceLockEvaluation(db);
    if (!evalRes.workspaceLocked) return;

    if (evalRes.clockTampered) {
      throw new Error(
        `WORKSPACE_LOCKED: System clock rollback detected while verifying security lease. Restore accurate date/time or reconnect to Host PC to run ${actionLabel}.`
      );
    }
    if (evalRes.offlineLeaseInvalid) {
      throw new Error(
        `WORKSPACE_LOCKED: Offline sync lease (${evalRes.offlineLeaseReason || 'EXPIRED'}). Reconnect to Host PC or Google Drive Sync before running ${actionLabel}.`
      );
    }
    throw new Error(`WORKSPACE_LOCKED: Company workspace is locked (${evalRes.policyLockMode}). Unlock with PIN before running ${actionLabel}.`);
  }

  private static getDbSetting(conn: SQLiteConnection, key: string, fallback = ''): string {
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

  private static setDbSetting(conn: SQLiteConnection, key: string, value: string): void {
    conn
      .prepare(
        `INSERT INTO kb_settings (setting_key, setting_value)
         VALUES (?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
      )
      .run(key, value);
  }

  /**
   * One-time idempotent migration for legacy SQLite security flags (`require_owner_pin`, `require_user_pin`).
   * Maps legacy values into unified `security_mode` ('NONE' | 'APP_LOCK' | 'MULTI_USER') and clears stale invisible locks.
   */
  public static migrateLegacySecurityFlags(conn?: SQLiteConnection): void {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (!db) return;
    try {
      if (this.getDbSetting(db, 'security_flags_migrated_v2', '0') === '1') {
        return;
      }
      const deviceLock = SecureVaultService.getDeviceLockConfig();
      const multiUserEnabled = this.getDbSetting(db, 'multi_user_pin_enabled', '0') === '1';
      const existingMode = this.getDbSetting(db, 'security_mode', '');
      const resolvedMode =
        multiUserEnabled
          ? 'MULTI_USER'
          : deviceLock.enabled
            ? 'APP_LOCK'
            : existingMode === 'MULTI_USER' || existingMode === 'APP_LOCK'
              ? 'NONE'
              : 'NONE';

      db.transaction(() => {
        this.setDbSetting(db, 'security_mode', resolvedMode);
        if (!multiUserEnabled) {
          this.setDbSetting(db, 'require_owner_pin', '0');
          this.setDbSetting(db, 'require_user_pin', '0');
          this.setDbSetting(db, 'app_passcode_enabled', '0');
        }
        this.setDbSetting(db, 'security_flags_migrated_v2', '1');
      });
    } catch (err) {
      console.warn('[SecurityService] Legacy security flag migration skipped:', err);
    }
  }

  public static getActiveSecurityStatus(conn?: SQLiteConnection): SecurityStatusSnapshot {
    const deviceLock = SecureVaultService.getDeviceLockConfig();
    const googleTokens = SecureVaultService.getGoogleTokens();
    let multiUserEnabled = false;
    let companyTotpEnc = '';
    let companyQuestionsRaw = '';
    let companyRecoveryHash = '';
    let companyConsentAt = '';

    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (db) {
      this.migrateLegacySecurityFlags(db);
      multiUserEnabled = this.getDbSetting(db, 'multi_user_pin_enabled', '0') === '1';
      companyTotpEnc = this.getDbSetting(db, 'owner_totp_secret_enc', '');
      companyQuestionsRaw = this.getDbSetting(db, 'security_questions_json', '');
      companyRecoveryHash = this.getDbSetting(db, 'security_recovery_key_hash', '');
      companyConsentAt = this.getDbSetting(db, 'security_consent_accepted_at', '');
    }

    const policy = this.getCompanySecurityPolicy(db || undefined);
    const lockEval = this.getWorkspaceLockEvaluation(db || undefined);
    const syncCfg = SecureVaultService.getSyncConfig();
    const identity = DeviceIdentityService.getOrCreateIdentity();
    const resolvedPrimaryHostId =
      policy.primaryHostDeviceId ||
      (syncCfg.lanRole === 'HOST' ? identity.deviceUuid : '');
    const isPrimaryHost =
      syncCfg.lanRole === 'HOST' ||
      (Boolean(resolvedPrimaryHostId) && resolvedPrimaryHostId === identity.deviceUuid) ||
      (!resolvedPrimaryHostId && syncCfg.syncMode === 'OFFLINE');
    const effectiveMultiUser =
      multiUserEnabled ||
      policy.lockMode === 'MULTI_USER_PIN' ||
      policy.lockMode === 'GLOBAL_FREEZE';

    // Mutually exclusive: App Lock (local device) vs Multi-User Staff PIN / Company Policy
    const activeMode: SecurityLockMode = effectiveMultiUser
      ? 'MULTI_USER_STAFF'
      : policy.lockMode === 'OWNER_PIN'
        ? 'APP_LOCK'
        : deviceLock.enabled
          ? 'APP_LOCK'
          : 'OFF';

    let parsedQuestions: SecurityQuestionEntry[] = [];
    if (activeMode === 'MULTI_USER_STAFF' && companyQuestionsRaw) {
      try {
        parsedQuestions = JSON.parse(companyQuestionsRaw) || [];
      } catch {
        parsedQuestions = [];
      }
    } else if (deviceLock.securityQuestions && deviceLock.securityQuestions.length > 0) {
      parsedQuestions = deviceLock.securityQuestions;
    }

    return {
      activeMode,
      appLockEnabled: activeMode === 'APP_LOCK',
      appLockIdleMins: Number(deviceLock.idleLockMins || 0),
      multiUserStaffEnabled: activeMode === 'MULTI_USER_STAFF',
      hasTotpConfigured:
        activeMode === 'MULTI_USER_STAFF'
          ? Boolean(companyTotpEnc)
          : Boolean(deviceLock.totpSecret),
      hasSecurityQuestions: parsedQuestions.length >= 3,
      hasRecoveryKeyFile:
        activeMode === 'MULTI_USER_STAFF'
          ? Boolean(companyRecoveryHash)
          : Boolean(deviceLock.recoveryKeyHash),
      consentAcceptedAt:
        activeMode === 'MULTI_USER_STAFF'
          ? companyConsentAt || undefined
          : deviceLock.consentAcceptedAt,
      googleConnected: Boolean(googleTokens?.access_token || googleTokens?.refresh_token),
      googleEmail: googleTokens?.email,
      questionsList: parsedQuestions.map((q) => q.question),
      policyLockMode: policy.lockMode,
      policyVersion: policy.policyVersion,
      lockedByDeviceId: policy.lockedByDeviceId,
      primaryHostDeviceId: resolvedPrimaryHostId,
      isPrimaryHost,
      ownerGoogleEmail: policy.ownerGoogleEmail,
      offlineLeaseHours: policy.offlineLeaseHours,
      revokedDeviceIds: policy.revokedDeviceIds,
      workspaceLocked: lockEval.workspaceLocked,
      clockTampered: lockEval.clockTampered,
      offlineLeaseInvalid: lockEval.offlineLeaseInvalid,
      offlineLeaseReason: lockEval.offlineLeaseReason,
    };
  }

  public static async beginTotpSetup(accountLabel: string): Promise<{
    secret: string;
    otpAuthUri: string;
    qrDataUrl: string;
  }> {
    return TwoFactorService.createTotpEnrollment(accountLabel || 'Owner');
  }

  public static verifyTotpToken(secret: string, code: string): boolean {
    return verifyTotpCode(secret, code, 2);
  }

  public static async saveRecoveryKeyFile(params: {
    companyUuid?: string;
    companyName?: string;
    mode: 'APP_LOCK' | 'MULTI_USER_STAFF';
    totpSecret: string;
  }): Promise<{ success: boolean; canceled?: boolean; filePath?: string; recoveryKeyHash?: string; error?: string }> {
    let defaultDir = process.cwd();
    try {
      defaultDir = app.getPath('documents');
    } catch {
      defaultDir = process.cwd();
    }
    const safeSlug = String(params.companyName || 'BGS-Business')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'BGS-Business';
    const defaultPath = path.join(defaultDir, `BGS-Recovery-${safeSlug}.bgskey`);

    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const saveRes = win
      ? await dialog.showSaveDialog(win, {
          title: 'Save Mandatory .bgskey Recovery File',
          defaultPath,
          filters: [{ name: 'BGS Recovery Key', extensions: ['bgskey'] }],
        })
      : await dialog.showSaveDialog({
          title: 'Save Mandatory .bgskey Recovery File',
          defaultPath,
          filters: [{ name: 'BGS Recovery Key', extensions: ['bgskey'] }],
        });

    if (saveRes.canceled || !saveRes.filePath) {
      return { success: false, canceled: true, error: 'You must save the .bgskey recovery file before continuing.' };
    }

    const recoveryToken = crypto.randomBytes(32).toString('hex');
    const recoveryKeyHash = sha256Hex(recoveryToken);
    const createdAt = new Date().toISOString();
    const payloadObj = {
      format: 'BGSKEY_V1',
      companyUuid: params.companyUuid || '',
      companyName: params.companyName || 'BGS Business',
      mode: params.mode,
      createdAt,
      recoveryToken,
      totpBackupUri: `otpauth://totp/BGS%20Billing:${encodeURIComponent(params.companyName || 'Owner')}?secret=${params.totpSecret}&issuer=BGS%20Billing`,
    };
    const checksumSha256 = sha256Hex(
      `${payloadObj.format}:${payloadObj.companyUuid}:${payloadObj.recoveryToken}:${payloadObj.createdAt}`
    );

    fs.writeFileSync(
      saveRes.filePath,
      JSON.stringify({ ...payloadObj, checksumSha256 }, null, 2),
      'utf-8'
    );

    return {
      success: true,
      filePath: saveRes.filePath,
      recoveryKeyHash,
    };
  }

  public static activateSecurityMode(input: {
    mode: 'APP_LOCK' | 'MULTI_USER_STAFF';
    pin: string;
    idleLockMins?: number;
    totpSecret: string;
    totpCode: string;
    questions: Array<{ question: string; answer: string }>;
    recoveryKeyHash: string;
    consentAccepted: boolean;
  }): { success: boolean; status?: SecurityStatusSnapshot; error?: string } {
    const cleanPin = String(input.pin || '').trim();
    if (input.mode === 'MULTI_USER_STAFF') {
      if (!/^\d{4}$/.test(cleanPin)) {
        return { success: false, error: 'Multi-User Owner Master PIN must be exactly 4 digits (0-9).' };
      }
    } else if (!/^\d{4,6}$/.test(cleanPin)) {
      return { success: false, error: 'Device App Lock PIN must be 4 to 6 numeric digits.' };
    }

    if (!input.totpSecret || !verifyTotpCode(input.totpSecret, input.totpCode, 2)) {
      return {
        success: false,
        error: 'Step 1 Incomplete: Enter a valid live 6-digit code from your Mobile Authenticator app.',
      };
    }

    const cleanQs = (input.questions || [])
      .map((q) => ({
        question: String(q.question || '').trim(),
        answer: String(q.answer || '').trim(),
      }))
      .filter((q) => q.question.length >= 4 && q.answer.length >= 2);
    if (cleanQs.length < 3 || new Set(cleanQs.map((q) => q.question.toLowerCase())).size < 3) {
      return {
        success: false,
        error: 'Step 2 Incomplete: Please choose and answer 3 distinct Security Questions.',
      };
    }

    if (!input.recoveryKeyHash) {
      return {
        success: false,
        error: 'Step 2 Incomplete: Please download and save your .bgskey Recovery File first.',
      };
    }

    if (!input.consentAccepted) {
      return {
        success: false,
        error: 'Step 3 Incomplete: You must acknowledge the zero-knowledge recovery responsibility checkbox.',
      };
    }

    const hashedQuestions: SecurityQuestionEntry[] = cleanQs.slice(0, 3).map((q) => {
      const { hash, salt } = hashQuestionAnswer(q.answer);
      return {
        question: q.question,
        answerHash: hash,
        answerSalt: salt,
      };
    });
    const consentAcceptedAt = new Date().toISOString();
    const db = hasActiveDatabaseConnection() ? getDatabaseConnection() : null;

    if (input.mode === 'APP_LOCK') {
      const { hash, salt } = SecureVaultService.hashSecret(cleanPin);
      SecureVaultService.setDeviceLockConfig({
        enabled: true,
        pinHash: hash,
        pinSalt: salt,
        idleLockMins: Math.max(0, Number(input.idleLockMins || 0)),
        totpSecret: input.totpSecret,
        securityQuestions: hashedQuestions,
        recoveryKeyHash: input.recoveryKeyHash,
        consentAcceptedAt,
      });

      // Enforce mutual exclusivity: turn off company-wide Multi-User Staff PIN
      if (db) {
        this.setDbSetting(db, 'security_mode', 'APP_LOCK');
        this.setDbSetting(db, 'multi_user_pin_enabled', '0');
        this.setDbSetting(db, 'app_passcode_enabled', '0');
        this.setDbSetting(db, 'owner_require_password_on_startup', '0');
        this.syncMultiUserStaffState(db, false);
        const ownerGoogle = String(
          SecureVaultService.getGoogleTokens()?.email ||
            this.getDbSetting(db, 'security_recovery_email', '')
        )
          .trim()
          .toLowerCase();
        this.upsertCompanySecurityPolicy(
          {
            lockMode: 'OWNER_PIN',
            pinHash: hash,
            pinSalt: salt,
            ...(ownerGoogle ? { ownerGoogleEmail: ownerGoogle } : {}),
            keepLocalUnlocked: true,
          },
          db
        );
      } else {
        this.markSessionUnlocked(undefined);
      }

      return { success: true, status: this.getActiveSecurityStatus(db || undefined) };
    }

    // Mode B: Multi-User Staff PIN (Company-wide in SQLite, synced to LAN & Drive terminals)
    if (!db) {
      return { success: false, error: 'Open a company workspace before enabling Multi-User Staff PIN.' };
    }

    // Enforce mutual exclusivity: disable Device-Local App Lock
    SecureVaultService.setDeviceLockConfig({ enabled: false });

    const encTotp = SecureVaultService.encryptSecret(input.totpSecret);
    const { hash: pinHash, salt: pinSalt } = SecureVaultService.hashSecret(cleanPin);
    const pinScrypt = `scrypt:${pinSalt}:${pinHash}`;
    const plainEnc = SecureVaultService.encryptSecret(cleanPin);

    db.transaction(() => {
      this.setDbSetting(db, 'security_mode', 'MULTI_USER');
      this.setDbSetting(db, 'multi_user_pin_enabled', '1');
      this.setDbSetting(db, 'app_passcode_enabled', '1');
      this.setDbSetting(db, 'owner_totp_secret_enc', encTotp);
      this.setDbSetting(db, 'security_questions_json', JSON.stringify(hashedQuestions));
      this.setDbSetting(db, 'security_recovery_key_hash', input.recoveryKeyHash);
      this.setDbSetting(db, 'security_consent_accepted_at', consentAcceptedAt);

      const ownerRow = db
        .prepare("SELECT user_id FROM urp_users WHERE UPPER(role) IN ('OWNER','ADMIN') ORDER BY user_id ASC LIMIT 1")
        .get() as { user_id: number } | undefined;

      if (ownerRow) {
        db.prepare(
          `UPDATE urp_users SET
             credential_type = 'PIN_4',
             credential_plain_enc = ?,
             password_hash = ?,
             password_salt = ?,
             pin_hash = ?,
             pin_salt = ?,
             require_password = 1,
             updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        ).run(plainEnc, pinHash, pinSalt, pinScrypt, pinSalt, ownerRow.user_id);
        SyncEngineService.recordSyncMutation(
          { tableName: 'urp_users', pkValue: ownerRow.user_id, operation: 'UPSERT' },
          db
        );
      }

      this.syncMultiUserStaffState(db, true);

      const ownerGoogle = String(
        SecureVaultService.getGoogleTokens()?.email ||
          this.getDbSetting(db, 'security_recovery_email', '')
      )
        .trim()
        .toLowerCase();
      this.upsertCompanySecurityPolicy(
        {
          lockMode: 'MULTI_USER_PIN',
          pinHash,
          pinSalt,
          ...(ownerGoogle ? { ownerGoogleEmail: ownerGoogle } : {}),
        },
        db
      );
      syncEventBus.emit('outbox-queued', { tableName: 'urp_users' });
    });

    try {
      ActivityLoggerService.log(
        {
          actionType: 'AUTH',
          moduleName: 'Security & Access',
          description: 'Enabled Multi-User Staff PIN with mandatory TOTP & .bgskey recovery',
          entityType: 'security',
        },
        db
      );
    } catch {
      // ignore audit failure
    }

    return { success: true, status: this.getActiveSecurityStatus(db) };
  }

  private static syncMultiUserStaffState(db: SQLiteConnection, multiUserEnabled: boolean): void {
    try {
      db.prepare(
        `UPDATE urp_users
         SET is_active = ?, updated_at = CURRENT_TIMESTAMP
         WHERE UPPER(role) NOT IN ('OWNER', 'ADMIN')`
      ).run(multiUserEnabled ? 1 : 0);

      const primaryOwner = db
        .prepare(
          `SELECT user_id, username
           FROM urp_users
           WHERE UPPER(role) IN ('OWNER', 'ADMIN')
           ORDER BY CASE WHEN is_active = 1 THEN 0 ELSE 1 END, user_id ASC
           LIMIT 1`
        )
        .get() as { user_id: number; username: string } | undefined;

      if (primaryOwner) {
        db.prepare(
          `UPDATE urp_users SET role = 'OWNER', is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`
        ).run(primaryOwner.user_id);

        if (!multiUserEnabled) {
          ActivityLoggerService.setCurrentActor({
            userId: primaryOwner.user_id,
            userName: primaryOwner.username,
            userRole: 'OWNER',
          });
        }
      }

      const allUserRows = db.prepare('SELECT user_id FROM urp_users').all() as Array<{ user_id: number }>;
      for (const u of allUserRows) {
        SyncEngineService.recordSyncMutation(
          { tableName: 'urp_users', pkValue: u.user_id, operation: 'UPSERT' },
          db
        );
      }
      if (allUserRows.length > 0) {
        syncEventBus.emit('outbox-queued', { tableName: 'urp_users' });
      }
    } catch {
      // Ignore if urp_users is unavailable
    }
  }

  public static disableAllLocks(
    conn?: SQLiteConnection,
    options?: { ownerPin?: string; bypassAuthorityCheck?: boolean }
  ): SecurityStatusSnapshot {
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (db && !options?.bypassAuthorityCheck) {
      this.assertHostOrOwnerAuthority(db, options?.ownerPin);
    }
    SecureVaultService.setDeviceLockConfig({ enabled: false });
    if (db) {
      db.transaction(() => {
        this.setDbSetting(db, 'security_mode', 'NONE');
        this.setDbSetting(db, 'multi_user_pin_enabled', '0');
        this.setDbSetting(db, 'app_passcode_enabled', '0');
        this.setDbSetting(db, 'owner_require_password_on_startup', '0');
        this.setDbSetting(db, 'require_owner_pin', '0');
        this.setDbSetting(db, 'require_user_pin', '0');
        this.syncMultiUserStaffState(db, false);
        this.upsertCompanySecurityPolicy(
          { lockMode: 'NONE', ownerPin: options?.ownerPin, bypassAuthorityCheck: options?.bypassAuthorityCheck },
          db
        );
      });
    }
    return this.getActiveSecurityStatus(db || undefined);
  }

  public static async pickAndVerifyBgsKeyFile(expectedHash: string): Promise<{ valid: boolean; error?: string }> {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Select .bgskey Recovery File',
          properties: ['openFile'],
          filters: [{ name: 'BGS Recovery Key', extensions: ['bgskey', 'json'] }],
        })
      : await dialog.showOpenDialog({
          title: 'Select .bgskey Recovery File',
          properties: ['openFile'],
          filters: [{ name: 'BGS Recovery Key', extensions: ['bgskey', 'json'] }],
        });

    if (res.canceled || res.filePaths.length === 0) {
      return { valid: false, error: 'No recovery key file selected.' };
    }

    try {
      const raw = fs.readFileSync(res.filePaths[0], 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed?.format !== 'BGSKEY_V1' || !parsed?.recoveryToken) {
        return { valid: false, error: 'Invalid .bgskey file format.' };
      }
      const expectedChecksum = sha256Hex(
        `${parsed.format}:${parsed.companyUuid || ''}:${parsed.recoveryToken}:${parsed.createdAt || ''}`
      );
      if (parsed.checksumSha256 !== expectedChecksum) {
        return { valid: false, error: 'Recovery key file integrity checksum failed.' };
      }
      const computedHash = sha256Hex(String(parsed.recoveryToken));
      if (computedHash !== expectedHash) {
        return { valid: false, error: 'This .bgskey file belongs to a different installation or lock setup.' };
      }
      return { valid: true };
    } catch (err: any) {
      return { valid: false, error: err?.message || 'Could not read .bgskey file.' };
    }
  }

  public static getOsAdminInfo(): {
    platform: string;
    hostname: string;
    username: string;
    qualifiedUsername: string;
  } {
    const hostname = os.hostname();
    const username = os.userInfo().username;
    return {
      platform: process.platform,
      hostname,
      username,
      qualifiedUsername: process.platform === 'win32' ? `${hostname}\\${username}` : username,
    };
  }

  public static async verifyOsAdminCredentials(): Promise<{ valid: boolean; error?: string }> {
    const osInfo = this.getOsAdminInfo();
    if (process.platform === 'win32') {
      const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class BgsOsCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDUI_INFO {
    public int cbSize;
    public IntPtr hwndParent;
    public string pszMessageText;
    public string pszCaptionText;
    public IntPtr hbmBanner;
  }

  [DllImport("credui.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredPackAuthenticationBuffer(
    int dwFlags, string pszUserName, string pszPassword,
    IntPtr pPackedCredentials, ref uint pcbPackedCredentials);

  [DllImport("credui.dll", CharSet = CharSet.Unicode)]
  public static extern int CredUIPromptForWindowsCredentials(
    ref CREDUI_INFO pUiInfo, int dwAuthError, ref uint pulAuthPackage,
    IntPtr pvInAuthBuffer, uint ulInAuthBufferSize,
    out IntPtr ppvOutAuthBuffer, out uint pulOutAuthBufferSize,
    ref bool pfSave, int dwFlags);

  [DllImport("credui.dll", CharSet = CharSet.Unicode)]
  public static extern bool CredUnPackAuthenticationBuffer(
    int dwFlags, IntPtr pAuthBuffer, uint cbAuthBuffer,
    StringBuilder pszUserName, ref int pcchMaxUserName,
    StringBuilder pszDomainName, ref int pcchMaxDomainName,
    StringBuilder pszPassword, ref int pcchMaxPassword);

  [DllImport("ole32.dll")]
  public static extern void CoTaskMemFree(IntPtr pv);

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool LogonUser(string lpszUsername, string lpszDomain, string lpszPassword, int dwLogonType, int dwLogonProvider, out IntPtr phToken);

  [DllImport("kernel32.dll")]
  public static extern bool CloseHandle(IntPtr hObject);
}
"@
$info = New-Object BgsOsCred+CREDUI_INFO
$info.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf($info)
$info.pszCaptionText = "BGS Billing Emergency Owner Rescue"
$info.pszMessageText = "Authenticate as Windows Administrator ($($env:BGS_OS_QUALIFIED_USER)) to recover or disable your lock PIN."
$preUser = $env:BGS_OS_QUALIFIED_USER
[IntPtr]$inBuf = [IntPtr]::Zero
[uint32]$inSize = 0
if (-not [string]::IsNullOrEmpty($preUser)) {
  [void][BgsOsCred]::CredPackAuthenticationBuffer(0, $preUser, "", [IntPtr]::Zero, [ref]$inSize)
  if ($inSize -gt 0) {
    $inBuf = [System.Runtime.InteropServices.Marshal]::AllocHGlobal([int]$inSize)
    if (-not [BgsOsCred]::CredPackAuthenticationBuffer(0, $preUser, "", $inBuf, [ref]$inSize)) {
      [System.Runtime.InteropServices.Marshal]::FreeHGlobal($inBuf)
      $inBuf = [IntPtr]::Zero
      $inSize = 0
    }
  }
}
[uint32]$pkg = 0
[IntPtr]$outBuf = [IntPtr]::Zero
[uint32]$outSize = 0
$save = $false
try {
  $rc = [BgsOsCred]::CredUIPromptForWindowsCredentials([ref]$info, 0, [ref]$pkg, $inBuf, $inSize, [ref]$outBuf, [ref]$outSize, [ref]$save, 1)
} finally {
  if ($inBuf -ne [IntPtr]::Zero) { [System.Runtime.InteropServices.Marshal]::FreeHGlobal($inBuf) }
}
if ($rc -ne 0) { Write-Output "CANCELLED"; exit 2 }
$u = New-Object System.Text.StringBuilder 256
$d = New-Object System.Text.StringBuilder 256
$p = New-Object System.Text.StringBuilder 256
$ul = 256; $dl = 256; $pl = 256
$unpacked = [BgsOsCred]::CredUnPackAuthenticationBuffer(0, $outBuf, $outSize, $u, [ref]$ul, $d, [ref]$dl, $p, [ref]$pl)
if ($outBuf -ne [IntPtr]::Zero) { [BgsOsCred]::CoTaskMemFree($outBuf) }
if (-not $unpacked) { Write-Output "UNPACK_FAILED"; exit 3 }
$tok = [IntPtr]::Zero
$dom = if ($d.Length -gt 0) { $d.ToString() } else { "." }
$ok = [BgsOsCred]::LogonUser($u.ToString(), $dom, $p.ToString(), 2, 0, [ref]$tok)
if (-not $ok) {
  $ok = [BgsOsCred]::LogonUser($u.ToString(), $dom, $p.ToString(), 8, 0, [ref]$tok)
}
if ($ok -and $tok -ne [IntPtr]::Zero) {
  $id = New-Object System.Security.Principal.WindowsIdentity($tok)
  $pr = New-Object System.Security.Principal.WindowsPrincipal($id)
  $isAdm = $pr.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
  [BgsOsCred]::CloseHandle($tok) | Out-Null
  if ($isAdm) { Write-Output "VERIFIED_ADMIN"; exit 0 }
  Write-Output "NOT_ADMIN"; exit 4
}
Write-Output "INVALID_CRED"; exit 5
`;
      return new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', psScript],
          {
            timeout: 120_000,
            env: { ...process.env, BGS_OS_QUALIFIED_USER: osInfo.qualifiedUsername },
          },
          (err, stdout) => {
            const out = String(stdout || '').trim();
            if (!err && out.includes('VERIFIED_ADMIN')) {
              resolve({ valid: true });
            } else if (out.includes('NOT_ADMIN')) {
              resolve({ valid: false, error: 'Account entered is not a local Windows Administrator.' });
            } else if (out.includes('CANCELLED')) {
              resolve({ valid: false, error: 'Windows credential prompt was cancelled.' });
            } else {
              resolve({ valid: false, error: 'Windows Administrator authentication failed.' });
            }
          }
        );
      });
    }

    if (process.platform === 'darwin') {
      return new Promise((resolve) => {
        execFile(
          'osascript',
          ['-e', 'do shell script "id -u" with administrator privileges'],
          { timeout: 120_000 },
          (err) => {
            if (!err) resolve({ valid: true });
            else resolve({ valid: false, error: 'macOS Administrator authentication failed or was cancelled.' });
          }
        );
      });
    }

    return new Promise((resolve) => {
      execFile('pkexec', ['id', '-u'], { timeout: 120_000 }, (err) => {
        if (!err) resolve({ valid: true });
        else resolve({ valid: false, error: 'Linux Administrator (pkexec) authentication failed.' });
      });
    });
  }

  public static async verifyRecoveryAndResetPin(input: {
    method: 'TOTP' | 'GOOGLE' | 'QUESTIONS' | 'BGSKEY' | 'OS_ADMIN';
    code?: string;
    answers?: string[];
    newPin?: string;
    disableLockAfterVerify?: boolean;
  }): Promise<{ success: boolean; error?: string; status?: SecurityStatusSnapshot }> {
    const db = hasActiveDatabaseConnection() ? getDatabaseConnection() : null;
    const snap = this.getActiveSecurityStatus(db || undefined);
    const deviceLock = SecureVaultService.getDeviceLockConfig();

    const isCompanyMode = snap.activeMode === 'MULTI_USER_STAFF';
    let verified = false;

    if (input.method === 'TOTP') {
      const secretEnc = isCompanyMode && db ? this.getDbSetting(db, 'owner_totp_secret_enc', '') : '';
      const secret = isCompanyMode
        ? (SecureVaultService.safeDecryptSecret(secretEnc) ?? '')
        : deviceLock.totpSecret || '';
      if (!secret) {
        return {
          success: false,
          error: isCompanyMode && secretEnc
            ? 'Authenticator key was enrolled on the primary PC. Use Google Sign-In, Security Questions, or your .bgskey file to recover on this terminal.'
            : 'Mobile Authenticator is not paired for this lock.',
        };
      }
      verified = verifyTotpCode(secret, String(input.code || ''), 2);
      if (!verified) {
        return { success: false, error: 'Invalid 6-digit Authenticator code.' };
      }
    } else if (input.method === 'GOOGLE') {
      try {
        const bundle = await GoogleOAuthService.startGoogleOAuthFlow();
        const signedInEmail = String(bundle?.email || '').trim().toLowerCase();
        if (!signedInEmail) {
          return { success: false, error: 'Google account verification did not return a verified email.' };
        }
        const policy = this.getCompanySecurityPolicy(db || undefined);
        let expectedOwnerEmail = policy.ownerGoogleEmail;
        if (!expectedOwnerEmail && db) {
          try {
            const ownerRow = db
              .prepare(
                `SELECT email FROM urp_users WHERE UPPER(COALESCE(role,'')) IN ('OWNER','ADMIN') ORDER BY user_id ASC LIMIT 1`
              )
              .get() as { email?: string } | undefined;
            expectedOwnerEmail = String(
              ownerRow?.email || this.getDbSetting(db, 'security_recovery_email', '')
            )
              .trim()
              .toLowerCase();
          } catch {
            expectedOwnerEmail = '';
          }
        }
        if (expectedOwnerEmail && signedInEmail !== expectedOwnerEmail) {
          return {
            success: false,
            error: `Signed-in Google account (${signedInEmail}) does not match the company Owner Google email (${expectedOwnerEmail}).`,
          };
        }
        verified = true;
      } catch (err: any) {
        return { success: false, error: err?.message || 'Google re-verification failed.' };
      }
    } else if (input.method === 'QUESTIONS') {
      let storedQs: SecurityQuestionEntry[] = [];
      if (isCompanyMode && db) {
        try {
          storedQs = JSON.parse(this.getDbSetting(db, 'security_questions_json', '[]')) || [];
        } catch {
          storedQs = [];
        }
      } else {
        storedQs = deviceLock.securityQuestions || [];
      }
      if (storedQs.length < 3) {
        return { success: false, error: 'Security questions are not configured.' };
      }
      const answers = input.answers || [];
      if (answers.length < 3) {
        return { success: false, error: 'Answer all 3 security questions.' };
      }
      verified = storedQs.every((q, idx) => {
        const candidate = hashQuestionAnswer(answers[idx] || '', q.answerSalt);
        return candidate.hash === q.answerHash;
      });
      if (!verified) {
        return { success: false, error: 'One or more security question answers did not match.' };
      }
    } else if (input.method === 'BGSKEY') {
      const expectedHash =
        isCompanyMode && db
          ? this.getDbSetting(db, 'security_recovery_key_hash', '')
          : deviceLock.recoveryKeyHash || '';
      if (!expectedHash) {
        return { success: false, error: 'No .bgskey recovery hash is registered for this lock.' };
      }
      const fileRes = await this.pickAndVerifyBgsKeyFile(expectedHash);
      if (!fileRes.valid) {
        return { success: false, error: fileRes.error || 'Recovery key verification failed.' };
      }
      verified = true;
    } else if (input.method === 'OS_ADMIN') {
      const osRes = await this.verifyOsAdminCredentials();
      if (!osRes.valid) {
        return { success: false, error: osRes.error || 'OS Administrator check failed.' };
      }
      verified = true;
    }

    if (!verified) {
      return { success: false, error: 'Verification failed.' };
    }

    try {
      if (db) {
        ActivityLoggerService.log(
          {
            actionType: 'AUTH',
            moduleName: 'Security & Access',
            description: `Recovered Owner PIN / lock access via ${input.method}${input.disableLockAfterVerify ? ' (disabled locks)' : ''}`,
            entityType: 'security',
          },
          db
        );
      }
    } catch {
      // ignore audit failure
    }

    if (input.disableLockAfterVerify) {
      return { success: true, status: this.disableAllLocks(db || undefined, { bypassAuthorityCheck: true }) };
    }

    const cleanNewPin = String(input.newPin || '').trim();
    if (cleanNewPin) {
      if (isCompanyMode && db) {
        if (!/^\d{4}$/.test(cleanNewPin)) {
          return { success: false, error: 'New Owner Master PIN must be 4 digits.' };
        }
        const { hash, salt } = SecureVaultService.hashSecret(cleanNewPin);
        const pinScrypt = `scrypt:${salt}:${hash}`;
        const plainEnc = SecureVaultService.encryptSecret(cleanNewPin);
        db.prepare(
          `UPDATE urp_users SET
             credential_type = 'PIN_4', credential_plain_enc = ?,
             password_hash = ?, password_salt = ?, pin_hash = ?, pin_salt = ?,
             failed_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP
           WHERE UPPER(role) IN ('OWNER','ADMIN')`
        ).run(plainEnc, hash, salt, pinScrypt, salt);

        const policy = this.getCompanySecurityPolicy(db);
        const nextMode: CompanyPolicyLockMode =
          policy.lockMode === 'GLOBAL_FREEZE'
            ? 'MULTI_USER_PIN'
            : policy.lockMode === 'NONE'
              ? 'MULTI_USER_PIN'
              : policy.lockMode;
        this.upsertCompanySecurityPolicy(
          {
            lockMode: nextMode,
            pinHash: hash,
            pinSalt: salt,
            bypassAuthorityCheck: true,
          },
          db
        );
      } else {
        if (!/^\d{4,6}$/.test(cleanNewPin)) {
          return { success: false, error: 'New Device PIN must be 4 to 6 digits.' };
        }
        const { hash, salt } = SecureVaultService.hashSecret(cleanNewPin);
        SecureVaultService.setDeviceLockConfig({
          ...deviceLock,
          enabled: true,
          pinHash: hash,
          pinSalt: salt,
        });
        this.markSessionUnlocked(db || undefined);
      }
    } else if (db) {
      const policy = this.getCompanySecurityPolicy(db);
      if (policy.lockMode === 'GLOBAL_FREEZE') {
        this.upsertCompanySecurityPolicy({ lockMode: 'MULTI_USER_PIN', bypassAuthorityCheck: true }, db);
      }
      this.markSessionUnlocked(db);
    }

    return { success: true, status: this.getActiveSecurityStatus(db || undefined) };
  }
}
