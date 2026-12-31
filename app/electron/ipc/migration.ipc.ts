import { ipcMain, dialog, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { CompanyManager } from '../main/company-manager';
import { VypReader } from '../db/migration-vyp/vyp-reader';
import { VypImporter } from '../db/migration-vyp/vyp-importer';
import { withMaintenanceLock } from '../services/maintenance-lock';
import { TallyXmlService } from '../services/tally-xml.service';
import { ExcelImportService } from '../services/excel-import.service';
import { BackupVaultService } from '../services/backup-vault.service';
import {
  VypImportOptions,
  TallyExportOptions,
  CreateBackupOptions,
  RestoreBackupOptions,
  ExcelRowValidation,
} from '../../src/types/migration';

export function registerMigrationIPC(companyManager: CompanyManager): void {
  // 1. File Dialog Handlers
  ipcMain.handle('migration:openFileDialog', async (_, filterType: 'vyp' | 'xml' | 'xlsx' | 'bgs' | 'bgsbak' | 'backup_any') => {
    let filters: { name: string; extensions: string[] }[] = [];
    if (filterType === 'vyp') {
      filters = [{ name: 'Vyapar Backup (.vyb / .vyp / .zip)', extensions: ['vyb', 'vyp', 'zip', 'sqlite', 'db'] }];
    } else if (filterType === 'xml') {
      filters = [{ name: 'Tally XML File', extensions: ['xml'] }];
    } else if (filterType === 'xlsx') {
      filters = [{ name: 'Excel Workbook', extensions: ['xlsx', 'xls'] }];
    } else if (filterType === 'bgs' || filterType === 'bgsbak') {
      filters = [{ name: 'Encrypted Backup Package (.bgs / .bgsbak)', extensions: ['bgs', 'bgsbak'] }];
    } else if (filterType === 'backup_any') {
      filters = [{ name: 'Backup / Vyapar / SQLite Files', extensions: ['bgs', 'bgsbak', 'vyb', 'vyp', 'zip', 'sqlite', 'db'] }];
    }

    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters,
    });
    return result;
  });

  ipcMain.handle('migration:openDirDialog', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    return result;
  });

  ipcMain.handle('migration:saveFileDialog', async (_, defaultName: string, ext: string) => {
    const result = await dialog.showSaveDialog({
      defaultPath: defaultName,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    return result;
  });

  // 2. Vyapar .vyb / .vyp / .zip Handlers
  ipcMain.handle('migration:inspectVyp', async (event, filePath: string) => {
    return await VypReader.inspect(filePath, (stage, percent, detail) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('migration:progress', { stage, percent, detail });
      }
    });
  });

  ipcMain.handle('migration:importVyp', async (event, options: VypImportOptions) => {
    return await withMaintenanceLock('Vyapar Import', () =>
      VypImporter.importVyp(options, companyManager, (stage, percent, detail) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('migration:progress', { stage, percent, detail });
        }
      })
    );
  });

  // 3. Tally XML Handlers
  ipcMain.handle('migration:exportTallyXml', async (_, options: TallyExportOptions) => {
    try {
      const xml = TallyXmlService.exportTallyXml(options);
      return { success: true, xml };
    } catch (err: any) {
      return { success: false, xml: '', error: err.message };
    }
  });

  ipcMain.handle(
    'migration:exportTallySplitFiles',
    async (_, options: TallyExportOptions & { outputDir?: string }) => {
      try {
        let outputDir = String(options?.outputDir || '').trim();
        if (!outputDir) {
          const dlg = await dialog.showOpenDialog({
            title: 'Select Folder for TallyPrime master.xml & voucher.xml',
            properties: ['openDirectory', 'createDirectory'],
          });
          if (dlg.canceled || !dlg.filePaths?.[0]) {
            return { success: false, canceled: true };
          }
          outputDir = dlg.filePaths[0];
        }
        return TallyXmlService.exportTallySplitFilesToFolder(outputDir, options);
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle('migration:importTallyXml', async (_, xmlContent: string) => {
    return await withMaintenanceLock('Tally Import', async () =>
      TallyXmlService.importTallyXml(xmlContent)
    );
  });

  ipcMain.handle('migration:importTallyXmlFile', async (_, filePath: string) => {
    try {
      return await withMaintenanceLock('Tally Import', async () =>
        TallyXmlService.importTallyXmlFromFile(filePath)
      );
    } catch (err: any) {
      return { success: false, importedLedgers: 0, importedItems: 0, importedVouchers: 0, importedBankAccounts: 0, errors: [err.message] };
    }
  });

  ipcMain.handle('migration:saveTallyExportToFile', async (_, filePath: string, xmlContent: string) => {
    try {
      fs.writeFileSync(filePath, xmlContent, 'utf-8');
      return { success: true, filePath };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('migration:exportTallyMastersXmlFile', async (_, outputPath: string) => {
    try {
      const res = await TallyXmlService.exportMastersXmlToFile(outputPath);
      return { success: true, ...res };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'migration:exportTallyVouchersXmlFile',
    async (_, outputPath: string, options?: { fromDate?: string; toDate?: string; txnTypes?: number[] }) => {
      try {
        const res = await TallyXmlService.exportVouchersXmlToFile(outputPath, options);
        return { success: true, ...res };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // 4. Excel Import & Template Handlers
  ipcMain.handle('migration:downloadExcelTemplate', async (_, entityType: 'items' | 'parties', savePath: string) => {
    try {
      const buffer =
        entityType === 'items'
          ? ExcelImportService.generateItemTemplate()
          : ExcelImportService.generatePartyTemplate();
      fs.writeFileSync(savePath, buffer);
      return { success: true, filePath: savePath };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('migration:previewExcel', async (_, filePath: string, entityType: 'items' | 'parties') => {
    try {
      const preview = ExcelImportService.validateAndPreview(filePath, entityType);
      return { success: true, preview };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'migration:commitExcel',
    async (_, validRows: ExcelRowValidation[], entityType: 'items' | 'parties') => {
      return ExcelImportService.commitImport(validRows, entityType);
    }
  );

  // 5. Encrypted Backup Vault Handlers
  ipcMain.handle('migration:createBackup', async (_, options: CreateBackupOptions & { format?: 'bgs' | 'bgsbak' | 'sqlite' }) => {
    try {
      const backup = await BackupVaultService.createEncryptedBackup(options, companyManager);
      return { success: true, backup };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('migration:restoreBackup', async (_, options: RestoreBackupOptions) => {
    const filePath = (options.backupFilePath || '').toLowerCase();
    if (filePath.endsWith('.vyb') || filePath.endsWith('.vyp') || filePath.endsWith('.zip')) {
      const baseName = path.basename(options.backupFilePath || 'Vyapar').replace(/\.(vyb|vyp|zip)$/i, '');
      const targetName = options.targetCompanyName || `Imported_${baseName}`;
      const vypRes = await VypImporter.importVyp(
        { vypFilePath: options.backupFilePath!, targetCompanyName: targetName, setAsActive: true },
        companyManager
      );
      return {
        success: vypRes.success,
        companyId: vypRes.companyId,
        companyName: vypRes.companyName,
        checksumSha256: 'vyp-imported',
        restoredAt: new Date().toISOString(),
        error: vypRes.error,
      };
    }
    if (filePath.endsWith('.sqlite') || filePath.endsWith('.db')) {
      return await BackupVaultService.restoreSqliteSnapshot(options.backupFilePath!, companyManager);
    }
    let res = await BackupVaultService.restoreEncryptedBackup(options, companyManager);
    if (!res.success && res.error?.includes('passphrase') && options.passphrase !== 'bgs-cloud-vault') {
      res = await BackupVaultService.restoreEncryptedBackup(
        { ...options, passphrase: 'bgs-cloud-vault' },
        companyManager
      );
    }
    if (!res.success && res.error?.includes('passphrase') && options.passphrase !== 'bgs-auto-local-vault') {
      res = await BackupVaultService.restoreEncryptedBackup(
        { ...options, passphrase: 'bgs-auto-local-vault' },
        companyManager
      );
    }
    return res;
  });

  ipcMain.handle('migration:listBackups', async (_, companyId?: string) => {
    try {
      const backups = BackupVaultService.listBackupVersions(companyManager, companyId);
      return { success: true, backups, backupsDir: companyManager.getBackupsDir() };
    } catch (err: any) {
      return { success: false, backups: [], backupsDir: companyManager.getBackupsDir(), error: err.message };
    }
  });

  ipcMain.handle('migration:verifyBackup', async (_, backupIdOrPath: string, passphrase?: string) => {
    try {
      return BackupVaultService.verifyBackupIntegrity(backupIdOrPath, companyManager, passphrase);
    } catch (err: any) {
      return {
        valid: false,
        checksumSha256: '',
        encrypted: false,
        fileName: 'Unknown',
        sizeBytes: 0,
        error: err.message,
      };
    }
  });

  ipcMain.handle('migration:openBackupFolder', async (_, filePath?: string) => {
    try {
      if (filePath && fs.existsSync(filePath)) {
        shell.showItemInFolder(filePath);
        return { success: true };
      }
      const dir = companyManager.getBackupsDir();
      await shell.openPath(dir);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('migration:exportBackup', async (_, backupId: string, destPath: string) => {
    try {
      const exportedPath = BackupVaultService.exportBackupPackage(backupId, destPath, companyManager);
      return { success: true, destPath: exportedPath };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
