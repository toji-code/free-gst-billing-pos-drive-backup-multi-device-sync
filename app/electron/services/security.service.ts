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
import {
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

    // Mutually exclusive: App Lock (local device) vs Multi-User Staff PIN (company-wide)
    const activeMode: SecurityLockMode = multiUserEnabled
      ? 'MULTI_USER_STAFF'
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
             two_factor_enabled = 1,
             two_factor_method = 'TOTP',
             totp_secret_enc = ?,
             updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        ).run(plainEnc, pinHash, pinSalt, pinScrypt, pinSalt, encTotp, ownerRow.user_id);
      }

      this.syncMultiUserStaffState(db, true);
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
    } catch {
      // Ignore if urp_users is unavailable
    }
  }

  public static disableAllLocks(conn?: SQLiteConnection): SecurityStatusSnapshot {
    SecureVaultService.setDeviceLockConfig({ enabled: false });
    const db = conn || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
    if (db) {
      db.transaction(() => {
        this.setDbSetting(db, 'security_mode', 'NONE');
        this.setDbSetting(db, 'multi_user_pin_enabled', '0');
        this.setDbSetting(db, 'app_passcode_enabled', '0');
        this.setDbSetting(db, 'owner_require_password_on_startup', '0');
        this.setDbSetting(db, 'require_owner_pin', '0');
        this.setDbSetting(db, 'require_user_pin', '0');
        this.syncMultiUserStaffState(db, false);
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
        ? secretEnc
          ? SecureVaultService.decryptSecret(secretEnc)
          : ''
        : deviceLock.totpSecret || '';
      if (!secret) {
        return { success: false, error: 'Mobile Authenticator is not paired for this lock.' };
      }
      verified = verifyTotpCode(secret, String(input.code || ''), 2);
      if (!verified) {
        return { success: false, error: 'Invalid 6-digit Authenticator code.' };
      }
    } else if (input.method === 'GOOGLE') {
      try {
        const bundle = await GoogleOAuthService.startGoogleOAuthFlow();
        verified = Boolean(bundle?.email);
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

    if (input.disableLockAfterVerify) {
      return { success: true, status: this.disableAllLocks(db || undefined) };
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
      }
    }

    return { success: true, status: this.getActiveSecurityStatus(db || undefined) };
  }
}
