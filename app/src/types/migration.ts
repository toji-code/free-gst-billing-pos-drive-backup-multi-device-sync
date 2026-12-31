// Phase 7: Data Portability, Migration & Backup Type Definitions

export interface VypPreviewSummary {
  fileName: string;
  fileSizeBytes: number;
  companyName: string;
  gstin: string;
  state: string;
  phone: string;
  address: string;
  financialYear: string;
  totalParties: number;
  totalCustomers: number;
  totalSuppliers: number;
  totalItems: number;
  totalTransactions: number;
  totalInvoices: number;
  totalBankAccounts: number;
  totalLoanAccounts?: number;
  totalCheques?: number;
  totalWarehouses?: number;
  totalCategories?: number;
  netReceivableBalance?: number;
  netPayableBalance?: number;
  totalStockQuantity?: number;
  totalStockValue?: number;
  totalSettings: number;
  isValidVyp: boolean;
  error?: string;
}

export type VypConflictMode = 'clean_company' | 'skip' | 'update';
export type VypHistoricalMode = 'carry_forward' | 'full_history';

export interface VypMigrationSelections {
  companyProfile: boolean;
  parties: boolean;
  items: boolean;
  accounts: boolean;
  historicalTransactions: boolean;
}

export interface VypImportOptions {
  vypFilePath: string;
  targetCompanyName: string;
  setAsActive?: boolean;
  conflictMode?: VypConflictMode;
  historicalMode?: VypHistoricalMode;
  selections?: VypMigrationSelections;
}

export interface VypReconciliationAuditItem {
  name: string;
  passed: boolean;
  sourceValue: number | string;
  targetValue: number | string;
  difference?: number;
  message?: string;
}

export interface VypReconciliationReport {
  overallPassed: boolean;
  audits: {
    partyBalance: VypReconciliationAuditItem;
    stockQuantity: VypReconciliationAuditItem;
    stockValuation: VypReconciliationAuditItem;
    transactionTurnover: VypReconciliationAuditItem;
    sequenceContinuity: VypReconciliationAuditItem;
  };
}

export interface VypImportResult {
  success: boolean;
  companyId: string;
  companyUuid?: string;
  companyName: string;
  importedStats: {
    parties: number;
    items: number;
    units: number;
    transactions: number;
    lineitems: number;
    payments: number;
    bankAccounts: number;
    settings: number;
    loans?: number;
    cheques?: number;
    categories?: number;
    warehouses?: number;
    skippedCount?: number;
    updatedCount?: number;
  };
  reconciliation: VypReconciliationReport;
  error?: string;
}

export interface TallyExportOptions {
  exportMasters: boolean;
  exportVouchers: boolean;
  fromDate?: string;
  toDate?: string;
  includeSales?: boolean;
  includePurchases?: boolean;
  includeReceiptsPayments?: boolean;
  includeExpenses?: boolean;
  includeOpeningBalances?: boolean;
  activePeriodMastersOnly?: boolean;
}

export interface TallyImportResult {
  success: boolean;
  importedLedgers: number;
  importedItems: number;
  errors: string[];
}

export interface ExcelRowValidation {
  rowNumber: number;
  isValid: boolean;
  errors: string[];
  data: Record<string, any>;
}

export interface ExcelPreviewResult {
  entityType: 'items' | 'parties';
  totalRows: number;
  validRows: number;
  invalidRows: number;
  rows: ExcelRowValidation[];
}

export interface ExcelImportResult {
  success: boolean;
  committedCount: number;
  error?: string;
}

export interface BackupVersionMeta {
  id: string;
  version: number;
  companyId: string;
  companyUuid?: string;
  companyName: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  checksumSha256: string;
  encrypted: boolean;
  createdAt: string;
  notes?: string;
}

export interface BackupManifest {
  lastBackupAt: string;
  totalVersions: number;
  versions: BackupVersionMeta[];
}

export interface CreateBackupOptions {
  passphrase: string;
  notes?: string;
  customDestDir?: string;
}

export interface RestoreBackupOptions {
  backupId?: string;
  backupFilePath?: string;
  passphrase: string;
  targetCompanyName?: string;
  skipSafetySnapshot?: boolean;
  fromCloud?: boolean;
}

export interface RestoreBackupResult {
  success: boolean;
  companyId: string;
  companyUuid?: string;
  companyName: string;
  checksumSha256: string;
  restoredAt: string;
  error?: string;
}
