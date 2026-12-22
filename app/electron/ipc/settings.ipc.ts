import { ipcMain } from 'electron';
import { getDatabaseConnection } from '../db/connection';
import { listRecentVoucherAudits } from '../db/audit-log';
import { getPeriodLockDate, setPeriodLockDate } from '../db/period-lock';
import { SettingsRepository } from '../db/repositories/settings.repo';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { SecurityService } from '../services/security.service';

const OWNER_RESTRICTED_MULTIUSER_KEYS = new Set<string>([
  'company_signature_data_url',
  'multi_user_pin_enabled',
]);

export function registerSettingsIPC(): void {
  const repo = new SettingsRepository();

  ipcMain.handle('settings:getAll', async () => {
    try {
      return repo.getAll();
    } catch (err: any) {
      console.error('[IPC] settings:getAll error:', err);
      return {};
    }
  });

  ipcMain.handle('settings:getPeriodLock', async () => {
    try {
      const lockDate = getPeriodLockDate(getDatabaseConnection());
      return { success: true, lockDate };
    } catch (err: any) {
      return { success: false, lockDate: '', error: err?.message || 'Failed to read period lock' };
    }
  });

  ipcMain.handle('settings:setPeriodLock', async (_, lockDate: string) => {
    try {
      const saved = setPeriodLockDate(getDatabaseConnection(), lockDate);
      return { success: true, lockDate: saved };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save period lock' };
    }
  });

  ipcMain.handle('audit:listRecent', async (_, options?: { limit?: number; entityType?: any; entityId?: number }) => {
    try {
      const rows = listRecentVoucherAudits(getDatabaseConnection(), options);
      return { success: true, rows };
    } catch (err: any) {
      return { success: false, rows: [], error: err?.message || 'Failed to load audit trail' };
    }
  });

  ipcMain.handle('settings:get', async (_, key: string, defaultValue?: string) => {
    try {
      return repo.get(key, defaultValue);
    } catch (err: any) {
      console.error(`[IPC] settings:get(${key}) error:`, err);
      return defaultValue || '';
    }
  });

  ipcMain.handle('settings:set', async (_, key: string, value: string) => {
    try {
      if (key === 'acc_lock_before_date') {
        const actor = ActivityLoggerService.getCurrentActor();
        if (actor.userRole !== 'OWNER') {
          throw new Error('Access denied: Only OWNER can change accounting period lock dates.');
        }
      }
      if (OWNER_RESTRICTED_MULTIUSER_KEYS.has(key) && SecurityService.getActiveSecurityStatus().multiUserStaffEnabled) {
        const actor = ActivityLoggerService.getCurrentActor();
        if (actor.userRole !== 'OWNER') {
          throw new Error(`Access denied: Only OWNER can modify "${key}" while Multi-User mode is active.`);
        }
      }
      repo.set(key, value);
      return true;
    } catch (err: any) {
      console.error(`[IPC] settings:set(${key}) error:`, err);
      return false;
    }
  });

  ipcMain.handle('settings:setMany', async (_, entries: Record<string, string>) => {
    try {
      if (entries && Object.prototype.hasOwnProperty.call(entries, 'acc_lock_before_date')) {
        const actor = ActivityLoggerService.getCurrentActor();
        if (actor.userRole !== 'OWNER') {
          return { success: false, count: 0, error: 'Access denied: Only OWNER can change accounting period lock dates.' };
        }
      }
      if (
        entries &&
        Object.keys(entries).some((k) => OWNER_RESTRICTED_MULTIUSER_KEYS.has(k)) &&
        SecurityService.getActiveSecurityStatus().multiUserStaffEnabled
      ) {
        const actor = ActivityLoggerService.getCurrentActor();
        if (actor.userRole !== 'OWNER') {
          return {
            success: false,
            count: 0,
            error: 'Access denied: Only OWNER can modify signature or multi-user lock settings.',
          };
        }
      }
      const updated = repo.setMany(entries || {});
      try {
        ActivityLoggerService.log({
          actionType: 'UPDATE',
          moduleName: 'Settings',
          description: `Saved ${updated} configuration setting(s)`,
          entityType: 'settings',
        });
      } catch {
        // Ignore if logger unavailable
      }
      return { success: true, count: updated };
    } catch (err: any) {
      console.error('[IPC] settings:setMany error:', err);
      return { success: false, count: 0, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('settings:listPrefixes', async () => {
    try {
      return repo.listPrefixes();
    } catch (err: any) {
      console.error('[IPC] settings:listPrefixes error:', err);
      return [];
    }
  });

  ipcMain.handle(
    'settings:updatePrefix',
    async (_, voucherType: number, prefixVal: string, sequenceNum?: number) => {
      try {
        const prefixes = repo.updatePrefix(voucherType, prefixVal, sequenceNum);
        return { success: true, prefixes };
      } catch (err: any) {
        console.error('[IPC] settings:updatePrefix error:', err);
        return { success: false, error: err?.message || String(err) };
      }
    }
  );
}
