import { ipcMain } from 'electron';
import { CompanyManager } from '../main/company-manager';
import { CloseFiscalYearInput, CompanyProfile } from '../../src/types/company';
import { CompanyRepository } from '../db/repositories/company.repo';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { syncEventBus } from '../services/sync-engine.service';
import { DriveDeltaSyncService, emitCloudProgress } from '../services/drive-delta-sync.service';
import { readWorkerClient } from '../db/read-worker-client';
import { canRoleManageCompanies } from '../../src/utils/role-permissions';

export function registerCompanyIPC(companyManager: CompanyManager): void {
  ipcMain.handle('company:list', async () => {
    return companyManager.listCompanies();
  });

  ipcMain.handle('company:getActive', async () => {
    return companyManager.getActiveCompany();
  });

  ipcMain.handle('company:getProfile', async () => {
    try {
      const repo = new CompanyRepository();
      const profile = repo.getProfile();
      if (profile?.extended?.logo_data_url !== undefined) {
        companyManager.syncActiveCompanyLogo(profile.extended.logo_data_url, { onlyIfUnset: true });
      }
      return { success: true, profile };
    } catch (err: any) {
      console.error('[IPC] company:getProfile error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:updateProfile', async (_, profile: CompanyProfile) => {
    try {
      const prevActive = companyManager.getActiveCompany();
      const prevName = prevActive?.name;
      companyManager.validateAndSyncProfileRename(profile);
      const repo = new CompanyRepository();
      const saved = repo.saveProfile(profile as any);
      if ((profile as any)?.extended?.logo_data_url !== undefined) {
        companyManager.syncActiveCompanyLogo((profile as any).extended.logo_data_url);
      } else if (saved?.extended?.logo_data_url !== undefined) {
        companyManager.syncActiveCompanyLogo(saved.extended.logo_data_url);
      }
      if (prevActive?.companyUuid) {
        void DriveDeltaSyncService.syncRenamedCompanyMetadata({
          companyUuid: prevActive.companyUuid,
          oldName: prevName,
          companyName: saved.firm_name,
          gstin: saved.firm_gstin_number || '',
          state: saved.firm_state || '',
          phone: saved.firm_phone || '',
        });
      }
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'My Company',
        description: `Updated company profile "${saved.firm_name}" (GSTIN: ${saved.firm_gstin_number || 'None'})`,
        entityType: 'company',
        entityId: saved.firm_id ?? 1,
      });
      return { success: true, profile: saved };
    } catch (err: any) {
      console.error('[IPC] company:updateProfile error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:create', async (_, profile: CompanyProfile) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can create a new company.' };
      }
      const company = await companyManager.createCompany(profile);
      ActivityLoggerService.log({
        actionType: 'CREATE',
        moduleName: 'Settings',
        description: `Created new company "${company.name}"`,
        entityType: 'company',
        entityId: company.id,
      });
      return { success: true, company };
    } catch (err: any) {
      console.error('[IPC] company:create error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:pickStartupCompany', async (_, companyId: string) => {
    try {
      emitCloudProgress('LAUNCH', 15, 'Connecting to company workspace...');
      emitCloudProgress('LAUNCH', 40, 'Opening local SQLite snapshot...');
      const company = await companyManager.switchCompany(companyId);
      emitCloudProgress('LAUNCH', 70, 'Validating ledger tables & foreign keys...');
      let dashboardSnapshot: { metrics: any; salesGraphData: any } | undefined;
      if (company?.dbPath && readWorkerClient.isAvailable(company.dbPath)) {
        try {
          const warmed = await readWorkerClient.warmForCompany(company.dbPath);
          dashboardSnapshot = {
            metrics: warmed.dashboardMetrics,
            salesGraphData: warmed.salesGraphData,
          };
        } catch (warmErr) {
          console.warn('[IPC] company:pickStartupCompany warm-up skipped:', warmErr);
        }
      }
      const { applySyncRuntimeFromConfig } = require('./sync.ipc');
      emitCloudProgress('LAUNCH', 90, 'Mounting workspace & loading dashboard...');
      await applySyncRuntimeFromConfig().catch(() => undefined);
      syncEventBus.emit('status-changed');
      emitCloudProgress('LAUNCH', 100, 'Ready');
      return { success: true, company, dashboardSnapshot };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:switch', async (_, companyId: string) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can switch active companies.' };
      }
      const company = await companyManager.switchCompany(companyId);
      let dashboardSnapshot: { metrics: any; salesGraphData: any } | undefined;
      if (company?.dbPath && readWorkerClient.isAvailable(company.dbPath)) {
        try {
          const warmed = await readWorkerClient.warmForCompany(company.dbPath);
          dashboardSnapshot = {
            metrics: warmed.dashboardMetrics,
            salesGraphData: warmed.salesGraphData,
          };
        } catch (warmErr) {
          console.warn('[IPC] company:switch warm-up skipped:', warmErr);
        }
      }
      const { applySyncRuntimeFromConfig } = require('./sync.ipc');
      await applySyncRuntimeFromConfig().catch(() => undefined);
      syncEventBus.emit('status-changed');
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Settings',
        description: `Switched active company to "${company.name}"`,
        entityType: 'company',
        entityId: company.id,
      });
      return { success: true, company, dashboardSnapshot };
    } catch (err: any) {
      console.error('[IPC] company:switch error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:backup', async () => {
    try {
      const backupPath = await companyManager.backupActiveCompany();
      return { success: true, backupPath };
    } catch (err: any) {
      console.error('[IPC] company:backup error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:closeFiscalYear', async (_, input: CloseFiscalYearInput) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can close or roll over a fiscal year.' };
      }
      const res = await companyManager.closeFiscalYearAndRollover(input);
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Utilities',
        description: `Closed Fiscal Year & rolled over balances (${input.closingDate})`,
        entityType: 'fiscal_year',
      });
      return res;
    } catch (err: any) {
      console.error('[IPC] company:closeFiscalYear error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:renameFiscalYear', async (_, companyId: string, newLabel: string) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can manage fiscal years.' };
      }
      const company = companyManager.renameFiscalYear(companyId, newLabel);
      return { success: true, company };
    } catch (err: any) {
      console.error('[IPC] company:renameFiscalYear error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:setFiscalYearArchived', async (_, companyId: string, archived: boolean) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can manage fiscal years.' };
      }
      const company = companyManager.setFiscalYearArchived(companyId, archived);
      return { success: true, company };
    } catch (err: any) {
      console.error('[IPC] company:setFiscalYearArchived error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:deleteFiscalYear', async (_, companyId: string) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can delete fiscal year archives.' };
      }
      const res = await companyManager.deleteFiscalYear(companyId);
      return { success: true, ...res };
    } catch (err: any) {
      console.error('[IPC] company:deleteFiscalYear error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:getDeletionStats', async () => {
    try {
      const stats = await companyManager.getCompaniesDeletionStats();
      return { success: true, stats };
    } catch (err: any) {
      console.error('[IPC] company:getDeletionStats error:', err);
      return { success: false, stats: {}, error: err.message || String(err) };
    }
  });

  ipcMain.handle('company:deleteEmptyCompany', async (_, companyId: string) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleManageCompanies(actor.userRole)) {
        return { success: false, error: 'Only the Master Owner can delete a company.' };
      }
      const res = await companyManager.deleteEmptyCompany(companyId);
      syncEventBus.emit('status-changed');
      return { success: true, ...res };
    } catch (err: any) {
      console.error('[IPC] company:deleteEmptyCompany error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle(
    'company:deleteSafely',
    async (
      _,
      input: {
        companyId: string;
        typedConfirm: string;
        consentAccepted: boolean;
        ownerPin?: string;
        deleteCloudData?: boolean;
      }
    ) => {
      try {
        const actor = ActivityLoggerService.getCurrentActor();
        if (!canRoleManageCompanies(actor.userRole)) {
          return { success: false, error: 'Only the Master Owner can delete a company.' };
        }
        const res = await companyManager.deleteCompanySafely(input);
        const { applySyncRuntimeFromConfig } = require('./sync.ipc');
        await applySyncRuntimeFromConfig().catch(() => undefined);
        syncEventBus.emit('status-changed');
        return { success: true, ...res };
      } catch (err: any) {
        console.error('[IPC] company:deleteSafely error:', err);
        return { success: false, error: err.message || String(err) };
      }
    }
  );
}
