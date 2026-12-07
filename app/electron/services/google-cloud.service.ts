import { CompanyManager } from '../main/company-manager';
import {
  DriveBackupFrequency,
  DriveBackupSettings,
  SecureVaultService,
} from './secure-vault.service';
import { GoogleOAuthService } from './google-oauth.service';
import { ActivityLoggerService } from './activity-logger.service';
import { SettingsRepository } from '../db/repositories/settings.repo';
import {
  CompanyDriveMatchInput,
  GoogleDriveBackupService,
  DriveBackupItem,
  DriveAccountQuota,
  DRIVE_BACKUP_FOLDER_NAME,
} from './google-drive-backup.service';

export interface GoogleCloudUser {
  email: string;
  name: string;
  picture?: string;
  connectedAt: string;
  autoBackupEnabled: boolean;
  backupOnClose: boolean;
  backupFrequency: DriveBackupFrequency;
  retentionLimit?: number;
  lastSyncedAt?: string;
  driveFolderId?: string;
  scheduleTime?: string;
  scheduleDayOfWeek?: number;
  scheduleDayOfMonth?: number;
  localAutoBackupEnabled?: boolean;
  localBackupDir?: string;
  lastLocalBackupAt?: string;
  nextBackupAt?: string | null;
}

function parseScheduleTime(hhmm?: string): { hour: number; minute: number } {
  const m = String(hhmm || '21:00').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { hour: 21, minute: 0 };
  return {
    hour: Math.max(0, Math.min(23, Number(m[1]))),
    minute: Math.max(0, Math.min(59, Number(m[2]))),
  };
}

/**
 * Pure helper computing the next scheduled backup timestamp from settings & reference date.
 */
export function computeNextBackupRun(
  settings: Partial<DriveBackupSettings>,
  fromDate: Date = new Date()
): Date {
  const freq = settings.backupFrequency || 'DAILY';
  const { hour, minute } = parseScheduleTime(settings.scheduleTime);
  const now = new Date(fromDate.getTime());

  if (freq === 'HOURLY') {
    const next = new Date(now.getTime());
    next.setMinutes(0, 0, 0);
    next.setHours(next.getHours() + 1);
    return next;
  }

  if (freq === 'EVERY_6_HOURS') {
    const next = new Date(now.getTime());
    const nextBlock = Math.floor(now.getHours() / 6) * 6 + 6;
    next.setHours(nextBlock, 0, 0, 0);
    return next;
  }

  if (freq === 'DAILY' || freq === 'ON_SAVE') {
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    if (candidate.getTime() <= now.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate;
  }

  if (freq === 'WEEKLY') {
    const targetDow = Math.max(0, Math.min(6, Number(settings.scheduleDayOfWeek ?? 0)));
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    let diff = (targetDow - candidate.getDay() + 7) % 7;
    if (diff === 0 && candidate.getTime() <= now.getTime()) {
      diff = 7;
    }
    candidate.setDate(candidate.getDate() + diff);
    return candidate;
  }

  // MONTHLY (day 1..31 clamped to month length; e.g. 31 means "Last Day")
  const desiredDay = Math.max(1, Math.min(31, Number(settings.scheduleDayOfMonth ?? 1)));
  const buildMonthDate = (year: number, monthIdx: number): Date => {
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    return new Date(year, monthIdx, Math.min(desiredDay, lastDay), hour, minute, 0, 0);
  };
  let candidate = buildMonthDate(now.getFullYear(), now.getMonth());
  if (candidate.getTime() <= now.getTime()) {
    candidate = buildMonthDate(now.getFullYear(), now.getMonth() + 1);
  }
  return candidate;
}

/**
 * Pure predicate returning true when a scheduled backup (Drive or Local) is due as of `now`.
 */
export function shouldRunScheduledBackup(
  settings: DriveBackupSettings,
  now: Date = new Date(),
  channel: 'drive' | 'local' = 'drive'
): boolean {
  const lastIso = channel === 'drive' ? settings.lastSyncedAt : settings.lastLocalBackupAt;
  const lastMs = lastIso ? new Date(lastIso).getTime() : 0;
  const nowMs = now.getTime();
  const freq = settings.backupFrequency || 'DAILY';

  if (freq === 'HOURLY') {
    return !lastMs || nowMs - lastMs >= 3600_000;
  }
  if (freq === 'EVERY_6_HOURS') {
    return !lastMs || nowMs - lastMs >= 6 * 3600_000;
  }

  const { hour, minute } = parseScheduleTime(settings.scheduleTime);

  if (freq === 'DAILY' || freq === 'ON_SAVE') {
    const todaySlot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    return nowMs >= todaySlot.getTime() && lastMs < todaySlot.getTime();
  }

  if (freq === 'WEEKLY') {
    const targetDow = Math.max(0, Math.min(6, Number(settings.scheduleDayOfWeek ?? 0)));
    const diffBack = (now.getDay() - targetDow + 7) % 7;
    const latestSlot = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - diffBack,
      hour,
      minute,
      0,
      0
    );
    if (latestSlot.getTime() > nowMs) {
      latestSlot.setDate(latestSlot.getDate() - 7);
    }
    return nowMs >= latestSlot.getTime() && lastMs < latestSlot.getTime();
  }

  // MONTHLY
  const desiredDay = Math.max(1, Math.min(31, Number(settings.scheduleDayOfMonth ?? 1)));
  const buildMonthSlot = (year: number, monthIdx: number): Date => {
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    return new Date(year, monthIdx, Math.min(desiredDay, lastDay), hour, minute, 0, 0);
  };
  let latestSlot = buildMonthSlot(now.getFullYear(), now.getMonth());
  if (latestSlot.getTime() > nowMs) {
    latestSlot = buildMonthSlot(now.getFullYear(), now.getMonth() - 1);
  }
  return nowMs >= latestSlot.getTime() && lastMs < latestSlot.getTime();
}

export type GoogleDriveBackupFile = DriveBackupItem;

export class GoogleCloudService {
  public static getUserStatus(): {
    isConnected: boolean;
    hasOAuthClient: boolean;
    oauthClientId?: string;
    smtpConfigured: boolean;
    user?: GoogleCloudUser;
  } {
    const client = SecureVaultService.getGoogleOAuthClient();
    const tokens = SecureVaultService.getGoogleTokens();
    const settings = SecureVaultService.getDriveBackupSettings();
    const smtp = SecureVaultService.getSmtpConfig();

    if (!tokens || !tokens.email) {
      return {
        isConnected: false,
        hasOAuthClient: Boolean(client?.clientId),
        oauthClientId: client?.clientId,
        smtpConfigured: Boolean(smtp),
      };
    }

    let fallbackPicture = tokens.picture || '';
    if (!fallbackPicture) {
      try {
        fallbackPicture = new SettingsRepository().get('google_account_avatar', '') || '';
      } catch {
        // DB may not be open yet
      }
    }

    return {
      isConnected: true,
      hasOAuthClient: Boolean(client?.clientId),
      oauthClientId: client?.clientId,
      smtpConfigured: Boolean(smtp),
      user: {
        email: tokens.email,
        name: tokens.name,
        picture: fallbackPicture || undefined,
        connectedAt: tokens.connectedAt,
        autoBackupEnabled: settings.autoBackupEnabled,
        backupOnClose: settings.backupOnClose,
        backupFrequency: settings.backupFrequency,
        retentionLimit: settings.retentionLimit ?? 10,
        lastSyncedAt: settings.lastSyncedAt,
        driveFolderId: settings.driveFolderId || DRIVE_BACKUP_FOLDER_NAME,
        scheduleTime: settings.scheduleTime || '21:00',
        scheduleDayOfWeek: settings.scheduleDayOfWeek ?? 0,
        scheduleDayOfMonth: settings.scheduleDayOfMonth ?? 1,
        localAutoBackupEnabled: settings.localAutoBackupEnabled ?? false,
        localBackupDir: settings.localBackupDir || '',
        lastLocalBackupAt: settings.lastLocalBackupAt,
        nextBackupAt: computeNextBackupRun(settings).toISOString(),
      },
    };
  }

  public static async connectWithOAuth(): Promise<{ success: boolean; user?: GoogleCloudUser; error?: string }> {
    const bundle = await GoogleOAuthService.startGoogleOAuthFlow();
    await GoogleDriveBackupService.ensureBackupFolder(bundle.access_token).catch(() => undefined);
    try {
      new SettingsRepository().setMany({
        google_account_avatar: bundle.picture || '',
        google_account_email: bundle.email || '',
        google_account_name: bundle.name || '',
      });
    } catch {
      // Ignore if DB not initialized yet
    }
    const status = this.getUserStatus();
    ActivityLoggerService.log({
      actionType: 'AUTH',
      moduleName: 'Sync & Accounts',
      description: `Connected Google Account (${bundle.email}) for Google Drive Sync`,
      entityType: 'google_account',
      entityId: bundle.email,
    });
    return { success: true, user: status.user };
  }

  public static logout(): { success: boolean } {
    const tokens = SecureVaultService.getGoogleTokens();
    GoogleOAuthService.logoutGoogle();
    try {
      new SettingsRepository().setMany({
        google_account_avatar: '',
        google_account_email: '',
        google_account_name: '',
      });
    } catch {
      // Ignore if DB not initialized yet
    }
    ActivityLoggerService.log({
      actionType: 'AUTH',
      moduleName: 'Sync & Accounts',
      description: `Disconnected Google Account (${tokens?.email || 'Unknown'})`,
      entityType: 'google_account',
      entityId: tokens?.email || '',
    });
    return { success: true };
  }

  public static async deleteCloudBackup(fileId: string): Promise<{ success: boolean }> {
    return GoogleDriveBackupService.deleteDriveBackup(fileId);
  }

  public static async getQuota(): Promise<DriveAccountQuota | null> {
    return GoogleDriveBackupService.getDriveQuota();
  }

  public static async createCloudBackup(
    companyManager: CompanyManager,
    passphrase = 'bgs-cloud-vault'
  ): Promise<GoogleDriveBackupFile> {
    return GoogleDriveBackupService.uploadBackupToDrive(companyManager, passphrase);
  }

  public static async listCloudBackups(
    filterCompany?: CompanyDriveMatchInput | null
  ): Promise<GoogleDriveBackupFile[]> {
    return GoogleDriveBackupService.listDriveBackups(filterCompany);
  }

  public static async restoreCloudBackup(
    fileIdOrName: string,
    companyManager: CompanyManager,
    passphrase = 'bgs-cloud-vault'
  ): Promise<{ success: boolean; message: string }> {
    return GoogleDriveBackupService.restoreFromDriveBackup(fileIdOrName, companyManager, passphrase);
  }
}
