import { create } from 'zustand';
import {
  VypPreviewSummary,
  VypImportResult,
  TallyExportOptions,
  TallyImportResult,
  ExcelPreviewResult,
  ExcelImportResult,
  BackupVersionMeta,
  RestoreBackupResult,
} from '../types/migration';

export type MigrationTab = 'vyp-migration' | 'excel-tally' | 'encrypted-backups';

interface MigrationState {
  activeTab: MigrationTab;
  setActiveTab: (tab: MigrationTab) => void;

  // Vyapar .vyp State
  selectedVypPath: string | null;
  vypPreview: VypPreviewSummary | null;
  targetCompanyName: string;
  isInspecting: boolean;
  isImporting: boolean;
  importResult: VypImportResult | null;
  inspectError: string | null;

  selectVypFile: () => Promise<void>;
  inspectVyp: (filePath: string) => Promise<void>;
  setTargetCompanyName: (name: string) => void;
  runVypImport: () => Promise<void>;
  resetVypState: () => void;

  // Excel State
  activeExcelEntity: 'items' | 'parties';
  selectedExcelPath: string | null;
  excelPreview: ExcelPreviewResult | null;
  isValidatingExcel: boolean;
  isCommittingExcel: boolean;
  excelCommitResult: ExcelImportResult | null;

  setActiveExcelEntity: (entity: 'items' | 'parties') => void;
  downloadTemplate: (entityType: 'items' | 'parties') => Promise<void>;
  selectAndPreviewExcel: () => Promise<void>;
  commitExcelImport: () => Promise<void>;
  resetExcelState: () => void;

  // Tally XML State
  tallyExportOptions: TallyExportOptions;
  setTallyExportOptions: (opts: Partial<TallyExportOptions>) => void;
  isExportingTally: boolean;
  exportedTallyXml: string | null;
  isImportingTally: boolean;
  tallyImportResult: TallyImportResult | null;

  exportTallyXml: () => Promise<void>;
  saveTallyXmlToFile: () => Promise<void>;
  selectAndImportTallyXml: () => Promise<void>;

  // Encrypted Backup Vault State
  backups: BackupVersionMeta[];
  isLoadingBackups: boolean;
  backupPassphrase: string;
  backupDescription: string;
  isCreatingBackup: boolean;
  lastCreatedBackup: BackupVersionMeta | null;
  isRestoring: boolean;
  restoreResult: RestoreBackupResult | null;

  setBackupPassphrase: (pass: string) => void;
  setBackupDescription: (desc: string) => void;
  loadBackups: () => Promise<void>;
  createBackup: () => Promise<void>;
  restoreBackupFromFile: (filePath?: string, pass?: string) => Promise<void>;
  exportBackupToFile: (backupId: string) => Promise<void>;
}

export const useMigrationStore = create<MigrationState>((set, get) => ({
  activeTab: 'vyp-migration',
  setActiveTab: (tab) => set({ activeTab: tab }),

  // Vyapar .vyp
  selectedVypPath: null,
  vypPreview: null,
  targetCompanyName: '',
  isInspecting: false,
  isImporting: false,
  importResult: null,
  inspectError: null,

  selectVypFile: async () => {
    try {
      const res = await window.api.openFileDialog('vyp');
      if (!res.canceled && res.filePaths.length > 0) {
        const filePath = res.filePaths[0];
        set({ selectedVypPath: filePath, importResult: null, inspectError: null });
        await get().inspectVyp(filePath);
      }
    } catch (err: any) {
      set({ inspectError: err.message });
    }
  },

  inspectVyp: async (filePath: string) => {
    set({ isInspecting: true, inspectError: null });
    try {
      const summary = await window.api.inspectVyp(filePath);
      if (summary.isValidVyp) {
        set({
          vypPreview: summary,
          targetCompanyName: summary.companyName ? `${summary.companyName} (Migrated)` : 'Migrated Business',
          isInspecting: false,
        });
      } else {
        set({
          vypPreview: null,
          inspectError: summary.error || 'The selected file is not a valid Vyapar database.',
          isInspecting: false,
        });
      }
    } catch (err: any) {
      set({ vypPreview: null, inspectError: err.message, isInspecting: false });
    }
  },

  setTargetCompanyName: (name) => set({ targetCompanyName: name }),

  runVypImport: async () => {
    const { selectedVypPath, targetCompanyName } = get();
    if (!selectedVypPath) return;

    set({ isImporting: true });
    try {
      const result = await window.api.importVyp({
        vypFilePath: selectedVypPath,
        targetCompanyName: targetCompanyName.trim(),
        setAsActive: true,
      });
      set({ importResult: result, isImporting: false });
      if (result.success && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      }
    } catch (err: any) {
      set({
        importResult: {
          success: false,
          companyId: '',
          companyName: '',
          importedStats: { parties: 0, items: 0, units: 0, transactions: 0, lineitems: 0, payments: 0, bankAccounts: 0, settings: 0 },
          reconciliation: {
            overallPassed: false,
            audits: {
              partyBalance: { name: 'Party Balance', passed: false, sourceValue: 0, targetValue: 0, message: err.message },
              stockQuantity: { name: 'Stock Qty', passed: false, sourceValue: 0, targetValue: 0, message: err.message },
              stockValuation: { name: 'Stock Valuation', passed: false, sourceValue: 0, targetValue: 0, message: err.message },
              transactionTurnover: { name: 'Turnover', passed: false, sourceValue: 0, targetValue: 0, message: err.message },
              sequenceContinuity: { name: 'Sequence', passed: false, sourceValue: 0, targetValue: 0, message: err.message },
            },
          },
          error: err.message,
        },
        isImporting: false,
      });
    }
  },

  resetVypState: () =>
    set({
      selectedVypPath: null,
      vypPreview: null,
      targetCompanyName: '',
      importResult: null,
      inspectError: null,
    }),

  // Excel State
  activeExcelEntity: 'items',
  selectedExcelPath: null,
  excelPreview: null,
  isValidatingExcel: false,
  isCommittingExcel: false,
  excelCommitResult: null,

  setActiveExcelEntity: (entity) => set({ activeExcelEntity: entity, excelPreview: null, excelCommitResult: null }),

  downloadTemplate: async (entityType) => {
    const defaultName = entityType === 'items' ? 'Items_Import_Template.xlsx' : 'Parties_Import_Template.xlsx';
    const saveRes = await window.api.saveFileDialog(defaultName, 'xlsx');
    if (!saveRes.canceled && saveRes.filePath) {
      await window.api.downloadExcelTemplate(entityType, saveRes.filePath);
    }
  },

  selectAndPreviewExcel: async () => {
    const { activeExcelEntity } = get();
    const openRes = await window.api.openFileDialog('xlsx');
    if (!openRes.canceled && openRes.filePaths.length > 0) {
      const filePath = openRes.filePaths[0];
      set({ selectedExcelPath: filePath, isValidatingExcel: true, excelCommitResult: null });
      try {
        const previewRes = await window.api.previewExcel(filePath, activeExcelEntity);
        if (previewRes.success && previewRes.preview) {
          set({ excelPreview: previewRes.preview, isValidatingExcel: false });
        } else {
          set({ isValidatingExcel: false });
        }
      } catch {
        set({ isValidatingExcel: false });
      }
    }
  },

  commitExcelImport: async () => {
    const { excelPreview, activeExcelEntity } = get();
    if (!excelPreview) return;
    const validRows = excelPreview.rows.filter((r) => r.isValid);
    if (validRows.length === 0) return;

    set({ isCommittingExcel: true });
    try {
      const commitRes = await window.api.commitExcel(validRows, activeExcelEntity);
      set({ excelCommitResult: commitRes, isCommittingExcel: false });
    } catch (err: any) {
      set({
        excelCommitResult: { success: false, committedCount: 0, error: err.message },
        isCommittingExcel: false,
      });
    }
  },

  resetExcelState: () =>
    set({
      selectedExcelPath: null,
      excelPreview: null,
      excelCommitResult: null,
    }),

  // Tally State
  tallyExportOptions: { exportMasters: true, exportVouchers: true },
  setTallyExportOptions: (opts) =>
    set((s) => ({ tallyExportOptions: { ...s.tallyExportOptions, ...opts } })),
  isExportingTally: false,
  exportedTallyXml: null,
  isImportingTally: false,
  tallyImportResult: null,

  exportTallyXml: async () => {
    const { tallyExportOptions } = get();
    set({ isExportingTally: true, exportedTallyXml: null });
    try {
      const res = await window.api.exportTallyXml(tallyExportOptions);
      if (res.success) {
        set({ exportedTallyXml: res.xml, isExportingTally: false });
      } else {
        set({ isExportingTally: false });
      }
    } catch {
      set({ isExportingTally: false });
    }
  },

  saveTallyXmlToFile: async () => {
    const { exportedTallyXml } = get();
    if (!exportedTallyXml) return;
    const saveRes = await window.api.saveFileDialog('TallyPrime_Export.xml', 'xml');
    if (!saveRes.canceled && saveRes.filePath) {
      await window.api.saveTallyExportToFile(saveRes.filePath, exportedTallyXml);
    }
  },

  selectAndImportTallyXml: async () => {
    const openRes = await window.api.openFileDialog('xml');
    if (!openRes.canceled && openRes.filePaths.length > 0) {
      const filePath = openRes.filePaths[0];
      set({ isImportingTally: true, tallyImportResult: null });
      try {
        const res = await window.api.importTallyXmlFile(filePath);
        set({ tallyImportResult: res, isImportingTally: false });
      } catch (err: any) {
        set({
          tallyImportResult: { success: false, importedLedgers: 0, importedItems: 0, errors: [err.message] },
          isImportingTally: false,
        });
      }
    }
  },

  // Encrypted Backup Vault
  backups: [],
  isLoadingBackups: false,
  backupPassphrase: '',
  backupDescription: '',
  isCreatingBackup: false,
  lastCreatedBackup: null,
  isRestoring: false,
  restoreResult: null,

  setBackupPassphrase: (pass) => set({ backupPassphrase: pass }),
  setBackupDescription: (desc) => set({ backupDescription: desc }),

  loadBackups: async () => {
    set({ isLoadingBackups: true });
    try {
      const res = await window.api.listBackupVersions();
      if (res.success) {
        set({ backups: res.backups, isLoadingBackups: false });
      } else {
        set({ isLoadingBackups: false });
      }
    } catch {
      set({ isLoadingBackups: false });
    }
  },

  createBackup: async () => {
    const { backupPassphrase, backupDescription } = get();
    if (!backupPassphrase || backupPassphrase.length < 4) return;

    set({ isCreatingBackup: true });
    try {
      const res = await window.api.createEncryptedBackup({
        passphrase: backupPassphrase,
        notes: backupDescription || undefined,
      });
      if (res.success && res.backup) {
        set({
          lastCreatedBackup: res.backup,
          isCreatingBackup: false,
          backupPassphrase: '',
          backupDescription: '',
        });
        await get().loadBackups();
      } else {
        set({ isCreatingBackup: false });
      }
    } catch {
      set({ isCreatingBackup: false });
    }
  },

  restoreBackupFromFile: async (filePath?: string, pass?: string) => {
    let targetPath = filePath;
    if (!targetPath) {
      const openRes = await window.api.openFileDialog('bgs');
      if (openRes.canceled || openRes.filePaths.length === 0) return;
      targetPath = openRes.filePaths[0];
    }

    if (!pass) return;

    set({ isRestoring: true, restoreResult: null });
    try {
      const result = await window.api.restoreEncryptedBackup({
        backupFilePath: targetPath,
        passphrase: pass,
      });
      set({ restoreResult: result, isRestoring: false });
      if (result.success) {
        await get().loadBackups();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
      }
    } catch (err: any) {
      set({
        restoreResult: {
          success: false,
          companyId: '',
          companyName: '',
          checksumSha256: '',
          restoredAt: new Date().toISOString(),
          error: err.message,
        },
        isRestoring: false,
      });
    }
  },

  exportBackupToFile: async (backupId: string) => {
    const backup = get().backups.find((b) => b.id === backupId);
    if (!backup) return;

    const saveRes = await window.api.saveFileDialog(backup.fileName, 'bgs');
    if (!saveRes.canceled && saveRes.filePath) {
      await window.api.exportBackupPackage(backupId, saveRes.filePath);
    }
  },
}));
