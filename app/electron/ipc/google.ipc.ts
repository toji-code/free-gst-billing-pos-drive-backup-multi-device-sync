import { ipcMain } from 'electron';
import { GoogleCloudService } from '../services/google-cloud.service';
import { DriveBackupSettings, SecureVaultService, SmtpConfig } from '../services/secure-vault.service';
import { EmailDispatchService, SendEmailInput, SendInvoiceEmailInput } from '../services/email-dispatch.service';
import { StorageHiveService } from '../services/storage-hive.service';
import { doesDriveBackupMatchCompany, DriveBackupItem } from '../services/google-drive-backup.service';
import { CompanyManager } from '../main/company-manager';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { canRoleManageOAuthKeys } from '../../src/utils/role-permissions';

export function registerGoogleIPC(companyManager: CompanyManager): void {
  ipcMain.handle('google:getStatus', async () => {
    try {
      return GoogleCloudService.getUserStatus();
    } catch (err: any) {
      console.error('[IPC] google:getStatus error:', err);
      return { isConnected: false, hasOAuthClient: false, smtpConfigured: false, error: err.message };
    }
  });

  ipcMain.handle('google:setOAuthConfig', async (_event, config: { clientId: string; clientSecret?: string } | null) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageOAuthKeys(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can modify Google OAuth API credentials.' };
      }
      SecureVaultService.setGoogleOAuthClient(config);
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Sync & Accounts',
        description: config ? 'Updated Google OAuth 2.0 Client credentials' : 'Cleared Google OAuth credentials',
        entityType: 'google_oauth',
      });
      return { success: true, status: GoogleCloudService.getUserStatus() };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('google:getOAuthConfig', async () => {
    try {
      const client = SecureVaultService.getGoogleOAuthClient();
      const isBuiltInDefault = SecureVaultService.isUsingBuiltInGoogleOAuthClient();
      return {
        success: true,
        clientId: client?.clientId || '',
        hasClientSecret: Boolean(client?.clientSecret),
        isBuiltInDefault,
      };
    } catch (err: any) {
      return { success: false, clientId: '', hasClientSecret: false, isBuiltInDefault: false, error: err.message };
    }
  });

  ipcMain.handle('google:setSmtpConfig', async (_event, config: SmtpConfig | null) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageOAuthKeys(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can modify SMTP mailer credentials.' };
      }
      SecureVaultService.setSmtpConfig(config);
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Sync & Accounts',
        description: config ? `Updated SMTP configuration (${config.host})` : 'Cleared SMTP configuration',
        entityType: 'smtp',
      });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('google:getSmtpConfig', async () => {
    try {
      const smtp = SecureVaultService.getSmtpConfig();
      if (!smtp) return { success: true, configured: false };
      return {
        success: true,
        configured: true,
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        user: smtp.user,
        fromName: smtp.fromName || 'BGS Billing Security',
      };
    } catch (err: any) {
      return { success: false, configured: false, error: err.message };
    }
  });

  ipcMain.handle('google:connectOAuth', async () => {
    try {
      return await GoogleCloudService.connectWithOAuth();
    } catch (err: any) {
      console.error('[IPC] google:connectOAuth error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('google:getQuota', async () => {
    try {
      const quota = await GoogleCloudService.getQuota();
      return { success: true, quota };
    } catch (err: any) {
      return { success: false, quota: null, error: err.message };
    }
  });

  ipcMain.handle(
    'google:updateBackupSettings',
    async (_event, partial: Partial<DriveBackupSettings>) => {
      try {
        const settings = SecureVaultService.updateDriveBackupSettings(partial);
        return {
          success: true,
          settings,
          nextBackupAt: GoogleCloudService.getUserStatus().user?.nextBackupAt || null,
        };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('google:logout', async () => {
    try {
      return GoogleCloudService.logout();
    } catch (err: any) {
      console.error('[IPC] google:logout error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('google:createBackup', async (_event, passphrase?: string) => {
    try {
      const backup = await GoogleCloudService.createCloudBackup(companyManager, passphrase);
      const active = companyManager.getActiveCompany();
      const activeUuid = active?.companyUuid || active?.id;
      if (backup?.id && activeUuid) {
        companyManager.markCompanyCloudBackedUp(
          activeUuid,
          true,
          backup.createdTime || new Date().toISOString()
        );
      }
      return { success: true, backup };
    } catch (err: any) {
      console.error('[IPC] google:createBackup error:', err);
      return { success: false, error: err.message };
    }
  });

  const reconcileActiveCompanyCloudState = (driveBackups?: DriveBackupItem[]) => {
    const active = companyManager.getActiveCompany();
    if (!active) return;
    const activeUuid = active.companyUuid || active.id;
    if (!activeUuid) return;

    const matchingDrive = Array.isArray(driveBackups)
      ? driveBackups.filter((b) => doesDriveBackupMatchCompany(b, active))
      : [];
    const hiveHint = StorageHiveService.getCompanyCloudHint(active.companyUuid, active.id);
    const hasCloud = matchingDrive.length > 0 || Boolean(hiveHint);
    const latestTs = matchingDrive[0]?.createdTime || hiveHint?.latestBackupAt;
    companyManager.markCompanyCloudBackedUp(activeUuid, hasCloud, latestTs);
  };

  ipcMain.handle('google:listBackups', async () => {
    try {
      const active = companyManager.getActiveCompany();
      const backups = await GoogleCloudService.listCloudBackups(active);
      reconcileActiveCompanyCloudState(backups);
      return { success: true, backups };
    } catch (err: any) {
      console.error('[IPC] google:listBackups error:', err);
      return { success: false, backups: [], error: err.message };
    }
  });

  ipcMain.handle('google:restoreBackup', async (_event, fileIdOrName: string, passphrase?: string) => {
    try {
      return await GoogleCloudService.restoreCloudBackup(fileIdOrName, companyManager, passphrase);
    } catch (err: any) {
      console.error('[IPC] google:restoreBackup error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('google:deleteBackup', async (_event, fileId: string) => {
    try {
      const delRes = await GoogleCloudService.deleteCloudBackup(fileId);
      if (delRes.success) {
        const active = companyManager.getActiveCompany();
        const remaining = await GoogleCloudService.listCloudBackups(active).catch(() => null);
        if (remaining !== null) {
          reconcileActiveCompanyCloudState(remaining);
        }
      }
      return delRes;
    } catch (err: any) {
      console.error('[IPC] google:deleteBackup error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('email:send', async (_event, input: SendEmailInput) => {
    try {
      return await EmailDispatchService.sendEmail(input);
    } catch (err: any) {
      console.error('[IPC] email:send error:', err);
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('email:sendInvoicePdf', async (_event, input: SendInvoiceEmailInput) => {
    try {
      return await EmailDispatchService.sendInvoiceEmail(input);
    } catch (err: any) {
      console.error('[IPC] email:sendInvoicePdf error:', err);
      return { success: false, error: err?.message || String(err) };
    }
  });

  // Collective Storage Hive (Multi-Gmail Backup Pool)
  ipcMain.handle('hive:getStatus', async () => {
    try {
      const status = StorageHiveService.getStatusSnapshot();
      const active = companyManager.getActiveCompany();
      const activeUuid = active?.companyUuid || active?.id;
      if (activeUuid) {
        const hint = StorageHiveService.getCompanyCloudHint(active?.companyUuid, active?.id);
        if (hint) {
          companyManager.markCompanyCloudBackedUp(activeUuid, true, hint.latestBackupAt);
        }
      }
      return { success: true, status };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('hive:linkAccount', async () => {
    try {
      const res = await StorageHiveService.linkAccount();
      return { success: true, ...res };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('hive:unlinkAccount', async (_event, accountId: string) => {
    try {
      const status = StorageHiveService.unlinkAccount(accountId);
      return { success: true, status };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('hive:refreshAll', async () => {
    try {
      const status = await StorageHiveService.refreshAllAccounts();
      const active = companyManager.getActiveCompany();
      const activeUuid = active?.companyUuid || active?.id;
      if (activeUuid) {
        const hint = StorageHiveService.getCompanyCloudHint(active?.companyUuid, active?.id);
        if (hint) {
          companyManager.markCompanyCloudBackedUp(activeUuid, true, hint.latestBackupAt);
        }
      }
      return { success: true, status };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('hive:setPrimaryWithHandover', async (_event, accountId: string) => {
    try {
      const status = await StorageHiveService.executeRolloverHandover(
        accountId,
        companyManager,
        'MANUAL'
      );
      return { success: true, status };
    } catch (err: any) {
      return {
        success: false,
        status: StorageHiveService.getStatusSnapshot(),
        error: err?.message || String(err),
      };
    }
  });

  ipcMain.handle('hive:toggleAutoRollover', async (_event, enabled: boolean) => {
    try {
      const status = StorageHiveService.toggleAutoRollover(enabled);
      return { success: true, status };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('hive:backupNow', async () => {
    try {
      const result = await StorageHiveService.uploadCompanyBackupToHive(companyManager);
      const active = companyManager.getActiveCompany();
      const activeUuid = active?.companyUuid || active?.id;
      if (result.success && result.fileId && activeUuid) {
        companyManager.markCompanyCloudBackedUp(activeUuid, true, new Date().toISOString());
      }
      return { ...result, status: StorageHiveService.getStatusSnapshot() };
    } catch (err: any) {
      return {
        success: false,
        status: StorageHiveService.getStatusSnapshot(),
        error: err?.message || String(err),
      };
    }
  });

  ipcMain.handle('hive:pruneOldSnapshots', async (_event, accountId?: string) => {
    try {
      const res = await StorageHiveService.pruneOldNonYearEndSnapshots(accountId);
      return { success: true, ...res };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('hive:checkHealth', async () => {
    try {
      const status = await StorageHiveService.runWeeklyTokenHealthCheckIfDue(true);
      return { success: true, status };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });
}
