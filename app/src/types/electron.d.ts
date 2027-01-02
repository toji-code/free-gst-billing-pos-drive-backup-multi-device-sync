import { CloseFiscalYearInput, CloseFiscalYearResult, CompanyDeletionStats, CompanyMeta, CompanyProfile } from './company';
import { HiveStatusSnapshot, HiveUploadResult } from './hive';
import {
  OnlineStoreConfig,
  OnlineStoreItemRow,
  OnlineStoreOrder,
  OnlineStoreOrderItem,
  OnlineStoreOrderStatus,
  OnlineStoreSyncLog,
  WhatsAppAutomationSettings,
  WhatsAppSessionLogRecord,
} from './marketing';
import {
  CompanyAnalyticsDrilldownKey,
  CompanyAnalyticsDrilldownResult,
  CompanyHubAnalytics,
  CompanyHubAnalyticsPeriod,
  PublishSocialPostInput,
  SaveSocialChannelInput,
  SocialChannelRecord,
  SocialPlatformId,
  SocialPostDispatchResult,
  SocialPostRecord,
} from './company-hub';
import { DatabaseHealth } from './database';
import { SettingsMap, DocumentPrefixConfig } from './settings';
import { Party, PartyFilter, PartyGroup, PartyInput, PartySummaryStats } from './party';
import {
  InventorySummaryStats,
  Item,
  ItemCategory,
  ItemFilter,
  ItemInput,
  ItemUnit,
  StockAdjustment,
  StockAdjustmentInput,
  UnitConversion,
} from './item';
import { TaxBreakdown, TaxCode, TaxMapping } from './tax';
import {
  CreateSalesTransactionInput,
  SalesFilter,
  SalesSummaryStats,
  SalesTransaction,
} from './transaction';
import {
  CreatePurchaseTransactionInput,
  PurchaseFilter,
  PurchaseSummaryStats,
  PurchaseTransaction,
} from './purchase';
import {
  BatchFilter,
  ItemBatch,
  SerialDetail,
  SerialFilter,
  StockMovement,
  StockMovementFilter,
  Store,
  StoreInput,
  StoreStockSummary,
  StoreTransfer,
  StoreTransferInput,
  UpsertBatchInput,
  WarehouseInventoryRow,
} from './inventory';
import {
  BOMHeaderDetail,
  CreateBOMInput,
  ExecuteProductionInput,
  ManufacturingOrder,
} from './manufacturing';
import {
  AccountStatementResult,
  AdjustBankBalanceInput,
  BankAccount,
  CreateBankAccountInput,
  UpdateBankAccountInput,
  CashRegisterSummary,
  CashAdjustment,
  AdjustCashInput,
  BankTransferInput,
  ChequeRecord,
  CreateChequeInput,
  UpdateChequeStatusInput,
  LoanAccount,
  FixedAsset,
  BusinessUpiId,
  CreateBusinessUpiInput,
  UpdateBusinessUpiInput,
} from './banking';
import {
  UnpaidInvoice,
  CreatePaymentInput,
  PaymentTransaction,
  CreateExpenseInput,
  ExpenseTransaction,
  ExpenseCategory,
} from './payment';
import {
  AccountingAuditLogItem,
  AccountLedgerLine,
  BankReconciliationResult,
  ChartOfAccount,
  CreateAccountInput,
  CreateJournalEntryInput,
  FinancialStatementsResult,
  JournalEntry,
  TrialBalanceResult,
  DayBookItem,
} from './ledger';
import {
  ProfitAndLossReport,
  BalanceSheetReport,
  CashFlowStatement,
  BillWiseProfitItem,
  StockSummaryItem,
  ItemStockDetailLedger,
  PartyStatement,
  PartyAgingReport,
  DashboardMetrics,
  SalesGraphPeriod,
  SalesGraphResponse,
  DeepBusinessAnalytics,
  AnalyticsDrilldownRequest,
  AnalyticsDrilldownResult,
  GSTR1Report,
  GSTR2Report,
  GSTR3BSummary,
  EWayBillPayload,
  EInvoicePayload,
} from './reports';
import {
  VypPreviewSummary,
  VypImportOptions,
  VypImportResult,
  TallyExportOptions,
  TallyImportResult,
  ExcelPreviewResult,
  ExcelRowValidation,
  ExcelImportResult,
  BackupVersionMeta,
  CreateBackupOptions,
  RestoreBackupOptions,
  RestoreBackupResult,
} from './migration';
import {
  ActivityActionType,
  ActivityLogFilter,
  ActivityLogRecord,
  CentralSecuritySummary,
  CreateUserInput,
  CredentialType,
  CustomUserPermissions,
  SecurityLockMode,
  SecurityStatusSnapshot,
  TwoFactorMethod,
  User,
} from './user';
import {
  DiscoveredCloudCompany,
  DiscoveredLanHost,
  SyncDeviceConfig,
  SyncStatusSnapshot,
  SyncTransferProgressEvent,
} from './sync';
import { SearchResultItem } from './search';

export interface ElectronAPI {
  // Company IPC
  listCompanies: () => Promise<CompanyMeta[]>;
  getActiveCompany: () => Promise<CompanyMeta | null>;
  getCompanyProfile: () => Promise<{ success: boolean; profile?: CompanyProfile | null; error?: string }>;
  updateCompanyProfile: (profile: CompanyProfile) => Promise<{ success: boolean; profile?: CompanyProfile; error?: string }>;
  createCompany: (profile: CompanyProfile) => Promise<{ success: boolean; company: CompanyMeta; error?: string }>;
  pickStartupCompany: (companyId: string) => Promise<{ success: boolean; company?: CompanyMeta; error?: string }>;
  switchCompany: (companyId: string) => Promise<{
    success: boolean;
    company: CompanyMeta;
    dashboardSnapshot?: { metrics: any; salesGraphData: any };
    error?: string;
  }>;
  backupCompany: (companyId?: string) => Promise<{ success: boolean; backupPath: string; error?: string }>;
  closeFiscalYearAndRollover: (input: CloseFiscalYearInput) => Promise<CloseFiscalYearResult>;
  renameFiscalYear: (companyId: string, newLabel: string) => Promise<{ success: boolean; company?: CompanyMeta; error?: string }>;
  setFiscalYearArchived: (companyId: string, archived: boolean) => Promise<{ success: boolean; company?: CompanyMeta; error?: string }>;
  deleteFiscalYear: (companyId: string) => Promise<{ success: boolean; switchedToCompanyId?: string; error?: string }>;
  getCompanyDeletionStats: () => Promise<{
    success: boolean;
    stats: Record<string, CompanyDeletionStats>;
    error?: string;
  }>;
  deleteEmptyCompany: (companyId: string) => Promise<{
    success: boolean;
    switchedToCompanyId?: string;
    zeroCompanies?: boolean;
    error?: string;
  }>;
  deleteCompanySafely: (input: {
    companyId: string;
    typedConfirm: string;
    consentAccepted: boolean;
    ownerPin?: string;
    deleteCloudData?: boolean;
  }) => Promise<{
    success: boolean;
    switchedToCompanyId?: string;
    zeroCompanies?: boolean;
    error?: string;
  }>;

  // Settings IPC
  getSettings: () => Promise<SettingsMap>;
  getPeriodLock: () => Promise<{ success: boolean; lockDate: string; error?: string }>;
  setPeriodLock: (lockDate: string) => Promise<{ success: boolean; lockDate?: string; error?: string }>;
  listRecentVoucherAudits: (options?: { limit?: number; entityType?: string; entityId?: number }) => Promise<{
    success: boolean;
    rows: Array<{
      audit_id: number;
      entity_type: string;
      entity_id: number | null;
      ref_number: string | null;
      action: string;
      actor: string;
      before_json: string | null;
      after_json: string | null;
      created_at_utc: string;
    }>;
    error?: string;
  }>;
  getAllSettings: () => Promise<SettingsMap>;
  getSetting: (key: string, defaultValue?: string) => Promise<string>;
  setSetting: (key: string, value: string) => Promise<boolean>;
  setManySettings: (entries: Record<string, string>) => Promise<{ success: boolean; count: number; error?: string }>;
  listDocumentPrefixes: () => Promise<DocumentPrefixConfig[]>;
  updateDocumentPrefix: (
    voucherType: number,
    prefixVal: string,
    sequenceNum?: number
  ) => Promise<{ success: boolean; prefixes?: DocumentPrefixConfig[]; error?: string }>;

  // Database IPC
  getDbHealth: () => Promise<DatabaseHealth>;

  // Party IPC
  listParties: (filter?: PartyFilter) => Promise<Party[]>;
  getParty: (id: number) => Promise<Party | null>;
  createParty: (data: PartyInput) => Promise<{ success: boolean; party?: Party; error?: string }>;
  updateParty: (id: number, data: PartyInput) => Promise<{ success: boolean; party?: Party; error?: string }>;
  archiveParty: (id: number) => Promise<{ success: boolean; error?: string }>;
  getPartyStats: () => Promise<PartySummaryStats>;
  listPartyGroups: () => Promise<PartyGroup[]>;
  createPartyGroup: (name: string, description?: string) => Promise<{ success: boolean; group?: PartyGroup; error?: string }>;

  // Item IPC
  listItems: (filter?: ItemFilter) => Promise<Item[]>;
  getItem: (id: number) => Promise<Item | null>;
  createItem: (data: ItemInput) => Promise<{ success: boolean; item?: Item; error?: string }>;
  updateItem: (id: number, data: ItemInput) => Promise<{ success: boolean; item?: Item; error?: string }>;
  archiveItem: (id: number) => Promise<{ success: boolean; error?: string }>;
  adjustStock: (data: StockAdjustmentInput) => Promise<{ success: boolean; item?: Item; adjustment?: StockAdjustment; error?: string }>;
  listUnits: () => Promise<ItemUnit[]>;
  createUnit: (data: { name: string; short_name: string }) => Promise<{ success: boolean; unit?: ItemUnit; error?: string }>;
  listUnitConversions: (itemId?: number) => Promise<UnitConversion[]>;
  listCategories: () => Promise<ItemCategory[]>;
  createCategory: (name: string, description?: string) => Promise<{ success: boolean; category?: ItemCategory; error?: string }>;
  getItemStats: () => Promise<InventorySummaryStats>;
  getItemHistory: (itemId: number, itemName?: string) => Promise<any[]>;
  getPartyRate: (partyId: number, itemId: number) => Promise<{ success: boolean; customRate?: number | null; error?: string }>;
  setPartyRate: (partyId: number, itemId: number, customRate: number) => Promise<{ success: boolean; error?: string }>;
  listPartyRates: (partyId: number) => Promise<{ success: boolean; rates?: any[]; error?: string }>;
  deletePartyRate: (partyId: number, itemId: number) => Promise<{ success: boolean; error?: string }>;
  bulkUpdateItems: (payload: any) => Promise<{ success: boolean; updated_count?: number; error?: string }>;

  // Tax IPC
  listTaxCodes: () => Promise<TaxCode[]>;
  listTaxMappings: () => Promise<TaxMapping[]>;
  getTaxBreakdown: (taxId: number, isInterState?: boolean) => Promise<TaxBreakdown | null>;
  createTaxCode: (payload: { name: string; rate: number; isCess?: boolean }) => Promise<{
    success: boolean;
    taxCode?: TaxCode;
    error?: string;
  }>;
  toggleTaxCode: (taxCodeId: number, isActive: boolean) => Promise<{ success: boolean; error?: string }>;

  // Sales IPC
  createSalesTransaction: (data: CreateSalesTransactionInput) => Promise<{ success: boolean; transaction?: SalesTransaction; error?: string }>;
  updateSalesTransaction: (txnId: number, data: CreateSalesTransactionInput) => Promise<{ success: boolean; transaction?: SalesTransaction; error?: string }>;
  listSalesTransactions: (filter?: SalesFilter) => Promise<SalesTransaction[]>;
  getSalesTransaction: (id: number) => Promise<SalesTransaction | null>;
  convertSalesTransaction: (sourceId: number, targetType: number) => Promise<{ success: boolean; transaction?: SalesTransaction; error?: string }>;
  cancelSalesTransaction: (id: number) => Promise<{ success: boolean; error?: string }>;
  getSalesStats: (filter?: SalesFilter) => Promise<SalesSummaryStats>;
  listPaymentTypes: () => Promise<{ payment_type_id: number; payment_type_name: string }[]>;
  getNextVoucherNumber: (txnType: number) => Promise<{ refNumber: string; prefixVal: string }>;
  updateEWayBillDetails: (
    txnId: number,
    payload: {
      txn_eway_bill_number?: string;
      txn_eway_bill_date?: string;
      transporter_name?: string;
      transporter_id?: string;
      vehicle_number?: string;
      transport_distance_km?: number;
      transport_mode?: string;
    }
  ) => Promise<{ success: boolean; transaction?: SalesTransaction | null; error?: string }>;
  validateEWayBill: (txnId: number) => Promise<{
    valid: boolean;
    errors: string[];
    warnings: string[];
    preview?: {
      docNo: string;
      docDate: string;
      fromGstin: string;
      fromPincode: number | null;
      toGstin: string;
      toPincode: number | null;
      totInvValue: number;
      itemCount: number;
      requiresEwb: boolean;
    };
  }>;
  exportEWayBillJson: (txnId: number) => Promise<{
    success: boolean;
    canceled?: boolean;
    filePath?: string;
    errors: string[];
    warnings: string[];
  }>;
  openEWayBillPortal: () => Promise<{ success: boolean; error?: string }>;
  exportBulkEWayBillJson: (txnIds: number[]) => Promise<{
    success: boolean;
    canceled?: boolean;
    filePath?: string;
    exportedCount: number;
    skipped: Array<{ txnId: number; refNo: string; errors: string[] }>;
    error?: string;
  }>;

  // Sales APIs (extended)
  checkDuplicateSalesInvoiceNumber: (
    refNumber: string,
    txnType?: number,
    excludeTxnId?: number
  ) => Promise<{ isDuplicate: boolean; existingTxnId?: number }>;

  // Purchase APIs
  createPurchaseTransaction: (data: CreatePurchaseTransactionInput) => Promise<{ success: boolean; transaction?: PurchaseTransaction; error?: string }>;
  updatePurchaseTransaction: (txnId: number, data: CreatePurchaseTransactionInput) => Promise<{ success: boolean; transaction?: PurchaseTransaction; error?: string }>;
  listPurchaseTransactions: (filter?: PurchaseFilter) => Promise<PurchaseTransaction[]>;
  getPurchaseTransaction: (id: number) => Promise<PurchaseTransaction | null>;
  convertPurchaseOrder: (poTxnId: number) => Promise<{ success: boolean; transaction?: PurchaseTransaction; error?: string }>;
  cancelPurchaseTransaction: (id: number) => Promise<{ success: boolean; error?: string }>;
  getPurchaseStats: (filter?: PurchaseFilter) => Promise<PurchaseSummaryStats>;
  getNextPurchaseNumber: (txnType: number) => Promise<{ refNumber: string; prefixVal: string }>;
  checkDuplicatePurchaseBillNumber: (supplierId: number, billNumber: string) => Promise<{ isDuplicate: boolean; existingTxnId?: number }>;

  // Inventory & Warehouse APIs
  listStores: () => Promise<Store[]>;
  createStore: (data: StoreInput) => Promise<{ success: boolean; store?: Store; error?: string }>;
  updateStore: (id: number, data: Partial<StoreInput>) => Promise<{ success: boolean; store?: Store; error?: string }>;
  getStoreStockSummary: (storeId?: number) => Promise<StoreStockSummary[]>;
  transferStock: (data: StoreTransferInput) => Promise<{ success: boolean; transfer?: StoreTransfer; error?: string }>;
  listStoreTransfers: () => Promise<StoreTransfer[]>;
  getStoreTransferById: (id: number) => Promise<StoreTransfer | null>;
  getWarehouseInventory: (storeId?: number) => Promise<WarehouseInventoryRow[]>;
  updateStoreRackBin: (
    storeId: number,
    itemId: number,
    rackBinLocation: string,
    minStockLevel?: number
  ) => Promise<{ success: boolean; error?: string }>;
  listStockMovements: (filter?: StockMovementFilter) => Promise<StockMovement[]>;
  reconcileWarehouseStock: () => Promise<{ success: boolean; reconciledItems?: number; totalDeltaAllocated?: number; error?: string }>;
  listBatches: (filter?: BatchFilter) => Promise<ItemBatch[]>;
  upsertBatch: (data: UpsertBatchInput) => Promise<{ success: boolean; batch?: ItemBatch; error?: string }>;
  deleteBatch: (batchId: number) => Promise<{ success: boolean; error?: string }>;
  listSerials: (filter?: SerialFilter) => Promise<SerialDetail[]>;
  lookupSerial: (serialNumber: string) => Promise<SerialDetail | null>;

  // Manufacturing & BOM APIs
  listBOMs: () => Promise<BOMHeaderDetail[]>;
  getBOM: (id: number) => Promise<BOMHeaderDetail | null>;
  createBOM: (data: CreateBOMInput) => Promise<{ success: boolean; bom?: BOMHeaderDetail; error?: string }>;
  updateBOM: (id: number, data: Partial<CreateBOMInput>) => Promise<{ success: boolean; bom?: BOMHeaderDetail; error?: string }>;
  deleteBOM: (id: number) => Promise<{ success: boolean; error?: string }>;
  executeProduction: (data: ExecuteProductionInput) => Promise<{ success: boolean; order?: ManufacturingOrder; error?: string }>;
  listManufacturingOrders: () => Promise<ManufacturingOrder[]>;

  // Banking & Cash APIs
  listBankAccounts: () => Promise<{ success: boolean; accounts?: BankAccount[]; error?: string }>;
  createBankAccount: (data: CreateBankAccountInput) => Promise<{ success: boolean; account?: BankAccount; error?: string }>;
  updateBankAccount: (id: number, data: UpdateBankAccountInput) => Promise<{ success: boolean; account?: BankAccount; error?: string }>;
  deleteBankAccount: (accountId: number, reassignBankId?: number | null) => Promise<{ success: boolean; affectedUpiCount?: number; error?: string }>;
  listBusinessUpiIds: () => Promise<{ success: boolean; upiIds?: BusinessUpiId[]; error?: string }>;
  createBusinessUpiId: (data: CreateBusinessUpiInput) => Promise<{ success: boolean; upi?: BusinessUpiId; error?: string }>;
  updateBusinessUpiId: (id: number, data: UpdateBusinessUpiInput) => Promise<{ success: boolean; upi?: BusinessUpiId; error?: string }>;
  setPrimaryBusinessUpiId: (id: number) => Promise<{ success: boolean; upi?: BusinessUpiId; error?: string }>;
  deleteBusinessUpiId: (id: number) => Promise<{ success: boolean; error?: string }>;
  getCashRegisterSummary: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; summary?: CashRegisterSummary; error?: string }>;
  adjustCash: (data: AdjustCashInput) => Promise<{ success: boolean; adjustment?: CashAdjustment; error?: string }>;
  updateCashAdjustment: (adjId: number, data: AdjustCashInput) => Promise<{ success: boolean; adjustment?: CashAdjustment; error?: string }>;
  deleteCashAdjustment: (adjId: number) => Promise<{ success: boolean; error?: string }>;
  adjustBankBalance: (data: AdjustBankBalanceInput) => Promise<{ success: boolean; result?: any; error?: string }>;
  toggleBankEntryReconciled: (txnId: number) => Promise<{ success: boolean; reconciled?: boolean; error?: string }>;
  deleteBankTransactionEntry: (txnId: number) => Promise<{ success: boolean; error?: string }>;
  transferBankToBank: (data: BankTransferInput) => Promise<{ success: boolean; txn_id?: number; ref_number?: string; result?: any; error?: string }>;
  getAccountStatement: (accountId: number, filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; statement?: AccountStatementResult; error?: string }>;
  listCheques: (filter?: any) => Promise<{ success: boolean; cheques?: ChequeRecord[]; error?: string }>;
  createCheque: (data: CreateChequeInput) => Promise<{ success: boolean; cheque?: ChequeRecord; error?: string }>;
  updateChequeEntry: (chequeId: number, data: Partial<CreateChequeInput>) => Promise<{ success: boolean; cheque?: ChequeRecord; error?: string }>;
  deleteChequeEntry: (chequeId: number) => Promise<{ success: boolean; error?: string }>;
  updateChequeStatus: (data: UpdateChequeStatusInput) => Promise<{ success: boolean; error?: string }>;
  listLoans: () => Promise<{ success: boolean; loans?: LoanAccount[]; error?: string }>;
  getLoan: (loanId: number) => Promise<{ success: boolean; loan?: LoanAccount; error?: string }>;
  createLoan: (data: any) => Promise<{ success: boolean; loan?: LoanAccount; error?: string }>;
  updateLoan: (loanId: number, data: any) => Promise<{ success: boolean; loan?: LoanAccount; error?: string }>;
  topUpLoan: (data: any) => Promise<{ success: boolean; loan?: LoanAccount; error?: string }>;
  recordLoanPayment: (data: any) => Promise<{ success: boolean; loan?: LoanAccount; error?: string }>;
  deleteLoan: (loanId: number) => Promise<{ success: boolean; error?: string }>;
  deleteLoanTransaction: (txnId: number) => Promise<{ success: boolean; loan?: LoanAccount; error?: string }>;
  listFixedAssets: () => Promise<{ success: boolean; assets?: FixedAsset[]; error?: string }>;
  createFixedAsset: (data: any) => Promise<{ success: boolean; asset?: FixedAsset; error?: string }>;
  updateFixedAsset: (assetId: number, data: any) => Promise<{ success: boolean; asset?: FixedAsset; error?: string }>;
  recordAssetDepreciation: (data: any) => Promise<{ success: boolean; asset?: FixedAsset; error?: string }>;
  runAnnualDepreciation: (depDate?: string) => Promise<{ success: boolean; summary?: { updatedCount: number; totalDepreciation: number }; error?: string }>;
  disposeFixedAsset: (data: any) => Promise<{ success: boolean; asset?: FixedAsset; error?: string }>;
  deleteFixedAsset: (assetId: number) => Promise<{ success: boolean; error?: string }>;

  // Payment & Settlement APIs
  getUnpaidInvoicesForParty: (partyId: number, direction: 'SALE' | 'PURCHASE' | 'ALL') => Promise<{ success: boolean; invoices?: UnpaidInvoice[]; error?: string }>;
  linkPaymentToBills: (
    paymentTxnId: number,
    allocations: Array<{ invoice_txn_id: number; allocated_amount: number }>
  ) => Promise<{ success: boolean; transaction?: PaymentTransaction; error?: string }>;
  recordPayment: (data: CreatePaymentInput) => Promise<{ success: boolean; transaction?: PaymentTransaction; error?: string }>;
  updatePayment: (txnId: number, data: CreatePaymentInput) => Promise<{ success: boolean; transaction?: PaymentTransaction; error?: string }>;
  deletePayment: (txnId: number) => Promise<{ success: boolean; error?: string }>;
  listPayments: (filter?: any) => Promise<{ success: boolean; payments?: PaymentTransaction[]; error?: string }>;
  getPaymentSummaryStats: (
    txnType: 3 | 4 | 7,
    filter?: {
      start_date?: string;
      end_date?: string;
      party_id?: number;
      search?: string;
      category_name?: string;
    }
  ) => Promise<{
    success: boolean;
    superseded?: boolean;
    stats?: {
      totalCount: number;
      totalAmount: number;
      todayAmount: number;
      linkedToBillsAmount: number;
      unlinkedAmount: number;
      directAmount?: number;
      indirectAmount?: number;
    };
    error?: string;
  }>;
  recordExpense: (data: CreateExpenseInput) => Promise<{ success: boolean; expense?: ExpenseTransaction; error?: string }>;
  updateExpense: (txnId: number, data: CreateExpenseInput) => Promise<{ success: boolean; expense?: ExpenseTransaction; error?: string }>;
  listExpenses: (filter?: any) => Promise<{ success: boolean; expenses?: ExpenseTransaction[]; error?: string }>;
  listExpenseCategories: () => Promise<{ success: boolean; categories?: ExpenseCategory[]; error?: string }>;
  createExpenseCategory: (name: string, description?: string) => Promise<{ success: boolean; category?: ExpenseCategory; error?: string }>;

  // Ledger & Accounting APIs
  listChartOfAccounts: () => Promise<{ success: boolean; accounts?: ChartOfAccount[]; error?: string }>;
  createAccount: (data: CreateAccountInput) => Promise<{ success: boolean; account?: ChartOfAccount; error?: string }>;
  updateAccount: (id: number, updates: Partial<CreateAccountInput>) => Promise<{ success: boolean; account?: ChartOfAccount; error?: string }>;
  createManualJournalEntry: (data: CreateJournalEntryInput) => Promise<{ success: boolean; entry?: JournalEntry; error?: string }>;
  getJournalEntry: (entryId: number) => Promise<{ success: boolean; entry?: JournalEntry | null; error?: string }>;
  updateJournalEntry: (entryId: number, data: CreateJournalEntryInput) => Promise<{ success: boolean; entry?: JournalEntry; error?: string }>;
  deleteJournalEntry: (entryId: number) => Promise<{ success: boolean; error?: string }>;
  getTrialBalance: (asOfDate?: string, startDate?: string) => Promise<{ success: boolean; trialBalance?: TrialBalanceResult; error?: string }>;
  getDayBook: (dateRange?: any) => Promise<{ success: boolean; items?: DayBookItem[]; error?: string }>;
  getAccountLedger: (accountId: number, dateRange?: any) => Promise<{ success: boolean; ledger?: { account: ChartOfAccount; openingBalance: number; lines: AccountLedgerLine[]; closingBalance: number }; error?: string }>;
  getFinancialStatements: (startDate?: string, endDate?: string) => Promise<{ success: boolean; statements?: FinancialStatementsResult; error?: string }>;
  getBankReconciliation: (accountId: number, asOfDate?: string) => Promise<{ success: boolean; reconciliation?: BankReconciliationResult; error?: string }>;
  reconcileBankLines: (updates: Array<{ line_id: number; reconciled_date: string | null; bank_ref_no?: string }>) => Promise<{ success: boolean; count?: number; error?: string }>;
  listAccountingAuditLogs: (filter?: { search?: string; action?: string; startDate?: string; endDate?: string }) => Promise<{ success: boolean; logs?: AccountingAuditLogItem[]; error?: string }>;

  // Reports & Analytics APIs
  runReport: (reportId: string, params?: any) => Promise<{ success: boolean; data?: any; error?: string }>;
  getProfitAndLoss: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: ProfitAndLossReport; error?: string }>;
  getBalanceSheet: (asOfDate?: string) => Promise<{ success: boolean; data?: BalanceSheetReport; error?: string }>;
  getCashFlowStatement: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: CashFlowStatement; error?: string }>;
  getBillWiseProfit: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: BillWiseProfitItem[]; error?: string }>;
  getStockSummaryReport: (filter?: { startDate?: string; endDate?: string; categoryId?: number }) => Promise<{ success: boolean; data?: StockSummaryItem[]; error?: string }>;
  getItemStockDetailLedger: (payload: { itemId: number; startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: ItemStockDetailLedger; error?: string }>;
  getPartyStatement: (payload: { partyId: number; startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: PartyStatement; error?: string }>;
  getPartyAgingReport: (payload: { type: 'RECEIVABLE' | 'PAYABLE'; asOfDate?: string }) => Promise<{ success: boolean; data?: PartyAgingReport; error?: string }>;
  getDashboardMetrics: () => Promise<{ success: boolean; data?: DashboardMetrics; error?: string }>;
  getNegativeStockAnomalies: () => Promise<{ success: boolean; data?: any[]; error?: string }>;
  getNegativePartyBalanceAnomalies: () => Promise<{ success: boolean; data?: any[]; error?: string }>;
  resolveNegativeStockAnomaly: (payload: { txnId: number; lineItemId: number; trimQty: number; allowGstin?: boolean }) => Promise<{
    success: boolean;
    requiresGstinConfirmation?: boolean;
    partyName?: string;
    gstin?: string | null;
    error?: string;
    newLineQty?: number;
    newItemStock?: number;
    newInvoiceTotal?: number;
    lineDeleted?: boolean;
  }>;
  resolveAllNegativeStockAnomalies: (payload: { skipGstin: boolean }) => Promise<{
    success: boolean;
    resolvedCount: number;
    skippedGstinCount: number;
    totalQtyTrimmed: number;
    error?: string;
  }>;
  getSalesGraphData: (period?: SalesGraphPeriod) => Promise<{ success: boolean; data?: SalesGraphResponse; error?: string }>;
  getDeepBusinessAnalytics: (filter?: { startDate?: string; endDate?: string; mode?: 'sales' | 'purchase' }) => Promise<{ success: boolean; data?: DeepBusinessAnalytics; error?: string }>;
  getAnalyticsDrilldown: (req: AnalyticsDrilldownRequest) => Promise<{ success: boolean; data?: AnalyticsDrilldownResult; error?: string }>;
  getContextAnalytics: (input: { module: AnalyticsModuleId; dateFrom?: string; dateTo?: string; statusFilter?: string }) => Promise<{ success: boolean; data?: ContextAnalyticsResult; error?: string }>;

  // Statutory GST Compliance APIs
  getGSTR1Report: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: GSTR1Report; error?: string }>;
  getGSTR2Report: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: GSTR2Report; error?: string }>;
  getGSTR3BSummary: (filter?: { startDate?: string; endDate?: string }) => Promise<{ success: boolean; data?: GSTR3BSummary; error?: string }>;
  generateEWayBillJson: (txnId: number) => Promise<{ success: boolean; data?: EWayBillPayload; error?: string }>;
  generateEInvoicePayload: (txnId: number) => Promise<{ success: boolean; data?: EInvoicePayload; error?: string }>;
  updateEWayBill: (payload: { txnId: number; details: any }) => Promise<{ success: boolean; error?: string }>;
  updateEInvoice: (payload: { txnId: number; details: any }) => Promise<{ success: boolean; error?: string }>;

  // Data Portability, Migration & Backup APIs
  openFileDialog: (filterType: 'vyp' | 'xml' | 'xlsx' | 'bgs' | 'bgsbak' | 'backup_any') => Promise<{ canceled: boolean; filePaths: string[] }>;
  openDirDialog: () => Promise<{ canceled: boolean; filePaths: string[] }>;
  saveFileDialog: (defaultName: string, ext: string) => Promise<{ canceled: boolean; filePath?: string }>;
  inspectVyp: (filePath: string) => Promise<VypPreviewSummary>;
  importVyp: (options: VypImportOptions) => Promise<VypImportResult>;
  onMigrationProgress: (
    cb: (payload: { stage: string; percent: number; detail: string }) => void
  ) => () => void;
  exportTallyXml: (options: TallyExportOptions) => Promise<{ success: boolean; xml: string; error?: string }>;
  exportTallySplitFiles: (options: TallyExportOptions & { outputDir?: string }) => Promise<{
    success: boolean;
    canceled?: boolean;
    outputDir?: string;
    masterPath?: string;
    voucherPath?: string;
    errorLogPath?: string;
    stats?: {
      units: number;
      ledgers: number;
      stockItems: number;
      vouchers: number;
      vouchersByType: Record<string, number>;
      skippedCount: number;
    };
    error?: string;
  }>;
  exportTallyMastersXmlFile: (outputPath: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
  importTallyXml: (xmlContent: string) => Promise<TallyImportResult>;
  importTallyXmlFile: (filePath: string) => Promise<TallyImportResult>;
  saveTallyExportToFile: (filePath: string, xmlContent: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
  downloadExcelTemplate: (entityType: 'items' | 'parties', savePath: string) => Promise<{ success: boolean; filePath?: string; error?: string }>;
  previewExcel: (filePath: string, entityType: 'items' | 'parties') => Promise<{ success: boolean; preview?: ExcelPreviewResult; error?: string }>;
  commitExcel: (validRows: ExcelRowValidation[], entityType: 'items' | 'parties') => Promise<ExcelImportResult>;
  createEncryptedBackup: (options: CreateBackupOptions & { format?: 'bgs' | 'bgsbak' | 'sqlite' }) => Promise<{ success: boolean; backup?: BackupVersionMeta; error?: string }>;
  restoreEncryptedBackup: (options: RestoreBackupOptions) => Promise<RestoreBackupResult>;
  listBackupVersions: (companyId?: string) => Promise<{ success: boolean; backups: BackupVersionMeta[]; backupsDir?: string; error?: string }>;
  exportBackupPackage: (backupId: string, destPath: string) => Promise<{ success: boolean; destPath?: string; error?: string }>;
  verifyBackupIntegrity: (backupIdOrPath: string, passphrase?: string) => Promise<{
    valid: boolean;
    checksumSha256: string;
    expectedSha256?: string;
    encrypted: boolean;
    fileName: string;
    sizeBytes: number;
    error?: string;
  }>;
  openBackupFolder: (filePath?: string) => Promise<{ success: boolean; error?: string }>;
  getBackupDirectory: () => Promise<{
    success: boolean;
    directory: string;
    defaultDirectory: string;
    isCustom: boolean;
    writable: boolean;
    exists: boolean;
    warning?: string;
    error?: string;
  }>;
  chooseBackupDirectory: () => Promise<{
    success: boolean;
    canceled?: boolean;
    directory?: string;
    defaultDirectory?: string;
    isCustom?: boolean;
    writable?: boolean;
    exists?: boolean;
    error?: string;
  }>;
  resetBackupDirectory: () => Promise<{
    success: boolean;
    directory?: string;
    defaultDirectory?: string;
    isCustom?: boolean;
    error?: string;
  }>;
  saveBackupAsDialog: (format?: 'sqlite' | 'bgs') => Promise<{
    success: boolean;
    canceled?: boolean;
    filePath?: string;
    sizeBytes?: number;
    checksumSha256?: string;
    error?: string;
  }>;

  // Utilities, Diagnostics & Year-End APIs
  getRecycleBin: () => Promise<{ success: boolean; data?: { transactions: any[]; items: any[]; parties: any[] }; error?: string }>;
  restoreFromRecycleBin: (entityType: 'transaction' | 'item' | 'party', id: number) => Promise<{ success: boolean; error?: string }>;
  purgeFromRecycleBin: (entityType: 'transaction' | 'item' | 'party', id: number) => Promise<{ success: boolean; error?: string }>;
  verifyData: () => Promise<{ success: boolean; report?: any; error?: string }>;
  autoFixDataIssues: () => Promise<{ success: boolean; fixed_negative_stock?: number; reconciled_warehouse_items?: number; removed_orphan_lines?: number; reconciled_party_balances?: number; fixed_hsn?: number; synced_batches?: number; cleaned_cheque_stubs?: number; normalized_links?: number; cleaned_expense_heads?: number; error?: string }>;
  closeFinancialYear: (
    closingDate: string,
    options?: { resetVoucherSequences?: boolean; lockClosedBooks?: boolean; nextFyLabel?: string }
  ) => Promise<{
    success: boolean;
    status?: string;
    net_profit?: number;
    closing_entry_id?: number;
    closing_date?: string;
    reset_sequences?: boolean;
    locked_before_date?: string;
    next_fy_label?: string;
    error?: string;
  }>;
  getYearEndPreview: (closingDate: string) => Promise<{ success: boolean; preview?: any; error?: string }>;
  importItemsBatch: (rows: any[], duplicateMode?: 'skip' | 'update' | 'create') => Promise<{ success: boolean; insertedCount: number; updatedCount: number; skippedCount: number; errors: string[] }>;
  importPartiesBatch: (rows: any[], duplicateMode?: 'skip' | 'update' | 'create') => Promise<{ success: boolean; insertedCount: number; updatedCount: number; skippedCount: number; errors: string[] }>;
  previewVypItems: (vypFilePath: string) => Promise<{ success: boolean; companyName: string; items: any[]; error?: string }>;
  saveBulkItemSpreadsheet: (updates: any[]) => Promise<{ success: boolean; updatedCount: number; error?: string }>;
  listSalesmen: () => Promise<any[]>;
  upsertSalesman: (input: any) => Promise<{ success: boolean; salesman?: any; error?: string }>;
  deleteSalesman: (salesmanId: number) => Promise<{ success: boolean; error?: string }>;
  getSalesmanPerformance: (filter?: { startDate?: string; endDate?: string }) => Promise<any[]>;
  getBusinessSetupStatus: () => Promise<{ success: boolean; checklist?: any; error?: string }>;
  exportFullBusinessJson: () => Promise<{ success: boolean; data?: any; error?: string }>;
  generateCaAuditPackage: (filter?: { startDate?: string; endDate?: string }) => Promise<{
    success: boolean;
    packageDir?: string;
    filesCreated?: string[];
    canceled?: boolean;
    error?: string;
  }>;
  sendCaAuditPackageEmail: (input: {
    toEmail: string;
    caName?: string;
    packageDir: string;
    filesCreated?: string[];
    periodLabel?: string;
  }) => Promise<{ success: boolean; attachedCount?: number; needsConfig?: boolean; error?: string }>;

  // User & RBAC APIs
  listUsers: (includeInactive?: boolean) => Promise<{ success: boolean; users?: User[]; error?: string }>;
  verifyUserPin: (userId: number, pin: string) => Promise<{ success: boolean; isValid: boolean; error?: string }>;
  setUserPin: (userId: number, pin: string | null, ownerPassword?: string) => Promise<{ success: boolean; error?: string }>;
  verifyOwnerPassword: (ownerPassword: string) => Promise<{ success: boolean; valid: boolean; ownerName?: string; error?: string }>;
  createUser: (input: CreateUserInput) => Promise<{ success: boolean; user?: User; error?: string }>;
  updateUser: (userId: number, input: Partial<CreateUserInput>) => Promise<{ success: boolean; user?: User; error?: string }>;
  deleteUser: (userId: number) => Promise<{ success: boolean; error?: string }>;
  purgeAllStaff: (ownerPasswordOrPin?: string) => Promise<{ success: boolean; purgedCount?: number; owner?: User; error?: string }>;
  getUserEditableCredential: (userId: number) => Promise<{
    success: boolean;
    credential_type?: CredentialType;
    credential_value?: string;
    custom_permissions?: CustomUserPermissions;
    require_auth_on_switch?: boolean;
    has_legacy_hash_only?: boolean;
    error?: string;
  }>;

  // Live App Auth, Onboarding, Security Lock & 4-Layer Recovery APIs
  getAuthStatus: () => Promise<{
    success: boolean;
    zeroCompanies?: boolean;
    needsCompanyPicker?: boolean;
    needsOnboarding: boolean;
    hasRememberedSession: boolean;
    rememberedUser: User | null;
    startupSuggestedUser?: User | null;
    companies?: CompanyMeta[];
    activeCompany?: CompanyMeta | null;
    lockMode?: SecurityLockMode;
    securityStatus?: SecurityStatusSnapshot;
    hasGoogleOAuthConfigured: boolean;
    smtpConfigured: boolean;
    error?: string;
  }>;
  onboardingCreateCompany: (profile: CompanyProfile) => Promise<{
    success: boolean;
    company?: CompanyMeta;
    needsOnboarding?: boolean;
    hasRememberedSession?: boolean;
    rememberedUser?: User | null;
    lockMode?: SecurityLockMode;
    error?: string;
  }>;
  onboardingSkip: () => Promise<{
    success: boolean;
    company?: CompanyMeta;
    needsOnboarding?: boolean;
    hasRememberedSession?: boolean;
    rememberedUser?: User | null;
    lockMode?: SecurityLockMode;
    error?: string;
  }>;
  onboardingGoogle: (options?: { forceReauth?: boolean }) => Promise<{
    success: boolean;
    googleUser?: any;
    cloudCompanies?: DiscoveredCloudCompany[];
    reusedSession?: boolean;
    error?: string;
  }>;
  getGoogleAuthStatus: () => Promise<{
    isAuthenticated: boolean;
    user?: any;
    email?: string | null;
    hasOAuthClient?: boolean;
  }>;
  getSecurityStatus: () => Promise<{ success: boolean; status?: SecurityStatusSnapshot; error?: string }>;
  beginTotpSetup: (accountLabel?: string) => Promise<{
    success: boolean;
    secret?: string;
    otpAuthUri?: string;
    qrDataUrl?: string;
    error?: string;
  }>;
  verifyTotpCode: (payload: { secret: string; code: string }) => Promise<{
    success: boolean;
    valid: boolean;
    error?: string;
  }>;
  saveRecoveryKeyFile: (payload: { mode: 'APP_LOCK' | 'MULTI_USER_STAFF'; totpSecret: string }) => Promise<{
    success: boolean;
    canceled?: boolean;
    filePath?: string;
    recoveryKeyHash?: string;
    error?: string;
  }>;
  activateSecurityMode: (input: {
    mode: 'APP_LOCK' | 'MULTI_USER_STAFF';
    pin: string;
    idleLockMins?: number;
    totpSecret: string;
    totpCode: string;
    questions: Array<{ question: string; answer: string }>;
    recoveryKeyHash: string;
    consentAccepted: boolean;
  }) => Promise<{ success: boolean; status?: SecurityStatusSnapshot; error?: string }>;
  getOsAdminInfo: () => Promise<{
    success: boolean;
    platform: string;
    hostname: string;
    username: string;
    qualifiedUsername: string;
  }>;
  disableAllLocks: (currentPin?: string) => Promise<{ success: boolean; status?: SecurityStatusSnapshot; error?: string }>;
  verifyDevicePin: (pin: string) => Promise<{
    success: boolean;
    valid: boolean;
    status?: SecurityStatusSnapshot;
    error?: string;
  }>;
  setGlobalFreeze: (enabled: boolean, ownerPin?: string) => Promise<{
    success: boolean;
    status?: SecurityStatusSnapshot;
    error?: string;
  }>;
  lockWorkspace: (propagateAcrossSync?: boolean) => Promise<{
    success: boolean;
    status?: SecurityStatusSnapshot;
    error?: string;
  }>;
  unlockTerminal: (input: { userId?: number; asOwner?: boolean; pin?: string }) => Promise<{
    success: boolean;
    user?: User;
    status?: SecurityStatusSnapshot;
    error?: string;
  }>;
  verifyRecoveryAndResetPin: (input: {
    method: 'TOTP' | 'GOOGLE' | 'QUESTIONS' | 'BGSKEY' | 'OS_ADMIN';
    code?: string;
    answers?: string[];
    newPin?: string;
    disableLockAfterVerify?: boolean;
  }) => Promise<{ success: boolean; status?: SecurityStatusSnapshot; error?: string }>;
  completeOnboarding: (input: {
    username: string;
    email: string;
    password: string;
    rememberDevice?: boolean;
  }) => Promise<{ success: boolean; user?: User; error?: string }>;
  loginWithPassword: (input: {
    identifier: string;
    password: string;
    rememberDevice?: boolean;
  }) => Promise<{
    success: boolean;
    requires2FA?: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }>;
  loginWithQuickUser: (input: {
    userId: number;
    passwordOrPin?: string;
    rememberDevice?: boolean;
  }) => Promise<{
    success: boolean;
    requires2FA?: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }>;
  switchActiveUser: (input: { userId: number; secretOrPin?: string }) => Promise<{
    success: boolean;
    user?: User;
    error?: string;
  }>;
  loginWithGoogle: (rememberDevice?: boolean) => Promise<{
    success: boolean;
    requires2FA?: boolean;
    twoFactorMethod?: TwoFactorMethod;
    challengeToken?: string;
    maskedEmail?: string;
    user?: User;
    error?: string;
  }>;
  verify2FALogin: (input: { challengeToken: string; code: string }) => Promise<{
    success: boolean;
    user?: User;
    error?: string;
  }>;
  resend2FAEmailOtp: (challengeToken: string) => Promise<{ success: boolean; error?: string }>;
  sendPasswordResetOtp: (email: string) => Promise<{
    success: boolean;
    provider?: 'gmail' | 'smtp';
    maskedEmail?: string;
    expiresAt?: number;
    error?: string;
  }>;
  resetPasswordWithOtp: (input: {
    email: string;
    otp: string;
    newPassword: string;
    credentialType?: CredentialType;
  }) => Promise<{ success: boolean; error?: string }>;
  logoutSession: () => Promise<{ success: boolean; error?: string }>;
  startTotpSetup: (userId: number) => Promise<{
    success: boolean;
    qrDataUrl?: string;
    manualSecret?: string;
    otpAuthUri?: string;
    error?: string;
  }>;
  verifyAndEnableTotp: (userId: number, code: string) => Promise<{ success: boolean; user?: User; error?: string }>;
  sendEmailVerifyOtp: (userId: number, email: string) => Promise<{ success: boolean; error?: string }>;
  confirmEmailVerifyOtp: (
    userId: number,
    email: string,
    otp: string,
    enableAs2FA?: boolean
  ) => Promise<{ success: boolean; user?: User; error?: string }>;
  disableTwoFactor: (
    userId: number,
    passwordOrCode: string,
    channel?: 'ALL' | 'TOTP' | 'EMAIL'
  ) => Promise<{ success: boolean; user?: User; error?: string }>;
  getCentralSecuritySummary: (
    userId?: number
  ) => Promise<{ success: boolean; summary?: CentralSecuritySummary; error?: string }>;
  saveGoogleServiceToggles: (input: {
    googleGmailEnabled?: boolean;
    googleDriveEnabled?: boolean;
    googleOtpEnabled?: boolean;
  }) => Promise<{ success: boolean; summary?: CentralSecuritySummary; error?: string }>;
  saveSecurityRecoveryEmail: (
    email: string
  ) => Promise<{ success: boolean; summary?: CentralSecuritySummary; error?: string }>;
  generateMasterRecoveryKey: () => Promise<{
    success: boolean;
    recoveryKey?: string;
    createdAt?: string;
    error?: string;
  }>;

  // Universal Global Search APIs
  searchItems: (params: { query: string; limit?: number; inStockOnly?: boolean }) => Promise<{
    success: boolean;
    results: Array<{
      id: number;
      name: string;
      code: string;
      hsn: string;
      mrp: number;
      salePrice: number;
      purchasePrice: number;
      stockQty: number;
      unit: string;
      taxRate: number;
      categoryName?: string;
      matchRank: number;
    }>;
    error?: string;
  }>;
  searchParties: (params: { query: string; limit?: number; type?: number }) => Promise<{
    success: boolean;
    results: Array<{
      id: number;
      name: string;
      phone: string;
      email: string;
      gstin: string;
      address?: string;
      balance: number;
      type: number;
      matchRank: number;
    }>;
    error?: string;
  }>;
  searchTransactions: (params: { query: string; limit?: number; txnType?: number }) => Promise<{
    success: boolean;
    results: Array<{
      id: number;
      refNumber: string;
      date: string;
      txnType: number;
      totalAmount: number;
      partyName: string;
      description: string;
      matchRank: number;
    }>;
    error?: string;
  }>;
  searchGlobal: (params: { query: string; limitPerGroup?: number }) => Promise<{
    success: boolean;
    items: Array<{
      id: number;
      name: string;
      code: string;
      hsn: string;
      mrp: number;
      salePrice: number;
      purchasePrice: number;
      stockQty: number;
      unit: string;
      taxRate: number;
      categoryName?: string;
      matchRank: number;
    }>;
    parties: Array<{
      id: number;
      name: string;
      phone: string;
      email: string;
      gstin: string;
      address?: string;
      balance: number;
      type: number;
      matchRank: number;
    }>;
    transactions: Array<{
      id: number;
      refNumber: string;
      date: string;
      txnType: number;
      totalAmount: number;
      partyName: string;
      description: string;
      matchRank: number;
    }>;
    error?: string;
  }>;

  searchItemsPaged: (params: {
    query?: string;
    offset?: number;
    limit?: number;
    inStockOnly?: boolean;
    categoryId?: number;
    callerId?: string;
  }) => Promise<{
    success: boolean;
    items: Array<{
      id: number;
      name: string;
      code: string;
      hsn: string;
      mrp: number;
      salePrice: number;
      purchasePrice: number;
      stockQty: number;
      unit: string;
      taxRate: number;
      matchRank: number;
    }>;
    totalCount: number;
    hasMore: boolean;
    nextOffset: number;
    superseded?: boolean;
    error?: string;
  }>;

  searchPartiesPaged: (params: {
    query?: string;
    offset?: number;
    limit?: number;
    callerId?: string;
  }) => Promise<{
    success: boolean;
    items: Array<{
      id: number;
      name: string;
      phone: string;
      email: string;
      gstin: string;
      balance: number;
      type: number;
      matchRank: number;
    }>;
    totalCount: number;
    hasMore: boolean;
    nextOffset: number;
    superseded?: boolean;
    error?: string;
  }>;

  searchTransactionsPaged: (params: {
    query?: string;
    txnTypes?: number[];
    offset?: number;
    limit?: number;
    callerId?: string;
  }) => Promise<{
    success: boolean;
    items: Array<{
      id: number;
      refNumber: string;
      date: string;
      txnType: number;
      totalAmount: number;
      partyName: string;
      description: string;
      matchRank: number;
    }>;
    totalCount: number;
    hasMore: boolean;
    nextOffset: number;
    superseded?: boolean;
    error?: string;
  }>;

  // Native Print Bridge APIs
  listPrinters: () => Promise<{ success: boolean; printers: any[]; error?: string }>;
  printHtml: (
    htmlContent: string,
    options?: {
      silent?: boolean;
      deviceName?: string;
      isThermal?: boolean;
      paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch' | 'custom';
      orientation?: 'portrait' | 'landscape';
      copies?: number;
      marginTopMm?: number;
      marginBottomMm?: number;
      marginLeftMm?: number;
      marginRightMm?: number;
      thermalHeightMm?: number;
    }
  ) => Promise<{ success: boolean; error?: string }>;
  exportPdf: (
    htmlContent: string,
    options?: {
      defaultFileName?: string;
      outputPath?: string;
      isThermal?: boolean;
      paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch' | 'custom';
      orientation?: 'portrait' | 'landscape';
      marginTopMm?: number;
      marginBottomMm?: number;
      marginLeftMm?: number;
      marginRightMm?: number;
    }
  ) => Promise<{ success: boolean; filePath?: string; byteLength?: number; canceled?: boolean; error?: string }>;

  // Live Google OAuth 2.0 & Drive Backup APIs
  getGoogleCloudStatus: () => Promise<{
    isConnected: boolean;
    hasOAuthClient?: boolean;
    oauthClientId?: string;
    smtpConfigured?: boolean;
    user?: any;
    error?: string;
  }>;
  setGoogleOAuthConfig: (config: { clientId: string; clientSecret?: string } | null) => Promise<{
    success: boolean;
    status?: any;
    error?: string;
  }>;
  getGoogleOAuthConfig: () => Promise<{
    success: boolean;
    clientId: string;
    hasClientSecret: boolean;
    error?: string;
  }>;
  setSmtpConfig: (config: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    fromName?: string;
  } | null) => Promise<{ success: boolean; error?: string }>;
  getSmtpConfig: () => Promise<{
    success: boolean;
    configured: boolean;
    host?: string;
    port?: number;
    secure?: boolean;
    user?: string;
    fromName?: string;
    error?: string;
  }>;
  connectGoogleOAuth: () => Promise<{ success: boolean; user?: any; error?: string }>;
  getGoogleDriveQuota: () => Promise<{ success: boolean; quota?: any; error?: string }>;
  updateGoogleBackupSettings: (partial: {
    autoBackupEnabled?: boolean;
    backupOnClose?: boolean;
    backupFrequency?: 'HOURLY' | 'EVERY_6_HOURS' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ON_SAVE';
    retentionLimit?: number;
    scheduleTime?: string;
    scheduleDayOfWeek?: number;
    scheduleDayOfMonth?: number;
    localAutoBackupEnabled?: boolean;
    localBackupDir?: string;
  }) => Promise<{ success: boolean; settings?: any; nextBackupAt?: string | null; error?: string }>;
  logoutGoogle: () => Promise<{ success: boolean; error?: string }>;
  createGoogleCloudBackup: (passphrase?: string) => Promise<{ success: boolean; backup?: any; error?: string }>;
  listGoogleCloudBackups: () => Promise<{ success: boolean; backups: any[]; error?: string }>;
  restoreGoogleCloudBackup: (fileIdOrName: string, passphrase?: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  deleteGoogleCloudBackup: (fileId: string) => Promise<{ success: boolean; error?: string }>;
  sendEmail: (input: {
    to: string;
    subject: string;
    text: string;
    html?: string;
    attachments?: Array<{ filename: string; contentBase64?: string; path?: string; contentType?: string }>;
    fromName?: string;
  }) => Promise<{ success: boolean; provider?: 'gmail' | 'smtp'; messageId?: string; error?: string }>;
  sendInvoiceEmail: (input: {
    toEmail: string;
    customerName?: string;
    partyId?: number | null;
    saveEmailToParty?: boolean;
    invoiceNumber: string;
    docLabel?: string;
    companyName?: string;
    invoiceDate?: string;
    totalAmount?: number;
    balanceDue?: number;
    htmlContent: string;
    pdfFileName?: string;
    paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch';
    isThermal?: boolean;
    customSubject?: string;
    customMessage?: string;
  }) => Promise<{
    success: boolean;
    provider?: 'gmail' | 'smtp';
    messageId?: string;
    toEmail?: string;
    partyUpdated?: boolean;
    error?: string;
  }>;

  // Phase 24: Forensic Activity Audit Logs APIs
  recordActivityLog: (input: {
    actionType: ActivityActionType;
    moduleName: string;
    description: string;
    entityType?: string | null;
    entityId?: string | number | null;
    metadata?: Record<string, any> | null;
  }) => Promise<{ success: boolean; logId?: number | null; error?: string }>;
  listActivityLogs: (filter?: ActivityLogFilter) => Promise<{
    success: boolean;
    logs: ActivityLogRecord[];
    total: number;
    summary: {
      totalToday: number;
      createdOrUpdated: number;
      deletionsAndCancellations: number;
      activeUsersCount: number;
      uniqueUsers: Array<{ user_id: number | null; user_name: string; user_role: string }>;
    };
    error?: string;
  }>;

  // Phase 22 + 33 + 38: WhatsApp Multi-Device & Failover APIs
  initWhatsAppSession: (accountId?: string) => Promise<{ success: boolean; state?: any; error?: string }>;
  getWhatsAppStatus: () => Promise<any>;
  listWhatsAppAccounts: () => Promise<any[]>;
  addWhatsAppAccount: (label: string) => Promise<{ success: boolean; account?: any; error?: string }>;
  setPrimaryWhatsAppAccount: (accountId: string) => Promise<{ success: boolean; state?: any; error?: string }>;
  removeWhatsAppAccount: (accountId: string) => Promise<{ success: boolean; state?: any; error?: string }>;
  logoutWhatsApp: (accountId?: string) => Promise<{ success: boolean; state?: any; error?: string }>;
  resetWhatsAppSession: (accountId?: string) => Promise<{ success: boolean; state?: any; error?: string }>;
  sendWhatsAppSelfTest: () => Promise<{ success: boolean; error?: string }>;
  getWhatsAppAutomationSettings: () => Promise<WhatsAppAutomationSettings>;
  saveWhatsAppAutomationSettings: (
    partial: Partial<WhatsAppAutomationSettings>
  ) => Promise<{ success: boolean; settings?: WhatsAppAutomationSettings; error?: string }>;
  listWhatsAppSessionLogs: (filter?: {
    status?: string;
    search?: string;
    limit?: number;
  }) => Promise<WhatsAppSessionLogRecord[]>;
  sendWhatsAppMessage: (payload: any) => Promise<{ success: boolean; logId?: number; sanitizedPhone?: string; error?: string }>;
  sendWhatsAppInvoicePdf: (payload: any) => Promise<{ success: boolean; error?: string; pdfPath?: string }>;
  renderWhatsAppPdfBase64: (payload: {
    htmlContent: string;
    fileName: string;
    paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch';
    isThermal?: boolean;
  }) => Promise<{
    success: boolean;
    base64Data?: string;
    mimeType: 'application/pdf';
    filename: string;
    sizeBytes?: number;
    error?: string;
  }>;
  sendWhatsAppBulk: (payload: any) => Promise<{ success: boolean; jobId?: string; campaignId?: number; error?: string }>;
  pauseWhatsAppBulk: () => Promise<{ success: boolean }>;
  resumeWhatsAppBulk: () => Promise<{ success: boolean }>;
  cancelWhatsAppBulk: () => Promise<{ success: boolean }>;
  openWhatsAppFallback: (payload: any) => Promise<{ success: boolean; url?: string; sanitizedPhone?: string; error?: string }>;
  onWhatsAppStatusChanged: (callback: (state: any) => void) => () => void;
  onWhatsAppBulkProgress: (callback: (progress: any) => void) => () => void;
  onWhatsAppStoreOrderReceived: (callback: (order: OnlineStoreOrder) => void) => () => void;
  listMarketingCampaigns: (limit?: number) => Promise<any[]>;
  listMarketingLogs: (filter?: any) => Promise<any[]>;
  listMarketingSavedDesigns: () => Promise<any[]>;
  saveMarketingDesign: (payload: any) => Promise<{ success: boolean; design?: any; error?: string }>;
  deleteMarketingSavedDesign: (designId: number) => Promise<{ success: boolean; error?: string }>;
  listMarketingDispatchInvoices: (filter?: any) => Promise<any[]>;
  listMarketingDispatchPayments: (filter?: any) => Promise<any[]>;
  recordMarketingPosterExport: (payload: {
    action: string;
    attachmentName: string;
    headline?: string;
  }) => Promise<{ success: boolean; logId?: number; error?: string }>;

  // Phase 33: 1-Click Online Store & Auto-Order Receiver APIs
  getOnlineStoreConfig: () => Promise<{ success: boolean; config?: OnlineStoreConfig; error?: string }>;
  saveOnlineStoreConfig: (
    partial: Partial<OnlineStoreConfig>
  ) => Promise<{ success: boolean; config?: OnlineStoreConfig; error?: string }>;
  listOnlineStoreItems: (filter?: {
    search?: string;
    onlyVisible?: boolean;
    category?: string;
  }) => Promise<OnlineStoreItemRow[]>;
  updateOnlineStoreItemConfig: (input: {
    itemId: number;
    isVisible?: boolean;
    isFeatured?: boolean;
    storePriceOverride?: number | null;
    storeDescription?: string;
    badgeText?: string;
    tileColor?: string;
    sortOrder?: number;
  }) => Promise<{ success: boolean; item?: OnlineStoreItemRow | null; error?: string }>;
  bulkOnlineStoreVisibility: (payload: {
    itemIds: number[];
    isVisible: boolean;
  }) => Promise<{ success: boolean; updated?: number; error?: string }>;
  bulkUpdateOnlineStoreItems: (payload: {
    itemIds: number[];
    isVisible?: boolean;
    isFeatured?: boolean;
    discountPct?: number;
    clearPriceOverride?: boolean;
  }) => Promise<{ success: boolean; updated?: number; error?: string }>;
  publishOnlineStoreToDrive: () => Promise<{
    success: boolean;
    fileId?: string;
    publicUrl?: string;
    hostedUrl?: string;
    compactLinkUrl?: string;
    qrDataUrl?: string;
    itemsCount?: number;
    cloudSynced?: boolean;
    cloudError?: string;
    driveSynced?: boolean;
    error?: string;
  }>;
  getOnlineStoreShareUrls: () => Promise<{
    success: boolean;
    previewUrl?: string;
    hostedUrl?: string;
    compactLinkUrl?: string;
    driveDirectUrl?: string;
    defaultPagesBaseUrl?: string;
    qrDataUrl?: string;
    error?: string;
  }>;
  openOnlineStorePreview: () => Promise<{ success: boolean; url?: string; error?: string }>;
  openPublicOnlineStore: () => Promise<{ success: boolean; url?: string; error?: string }>;
  listOnlineStoreOrders: (filter?: {
    status?: string;
    search?: string;
    limit?: number;
  }) => Promise<OnlineStoreOrder[]>;
  importOnlineStoreOrderText: (payload: {
    rawMessage: string;
    fallbackPhone?: string;
    fallbackName?: string;
  }) => Promise<{ success: boolean; order?: OnlineStoreOrder; error?: string }>;
  createManualOnlineStoreOrder: (payload: {
    customerName: string;
    customerPhone: string;
    customerAddress?: string;
    customerNotes?: string;
    paymentMode?: 'COD' | 'UPI' | 'PAY_LATER';
    deliveryCharge?: number;
    items: OnlineStoreOrderItem[];
  }) => Promise<{ success: boolean; order?: OnlineStoreOrder; error?: string }>;
  updateOnlineStoreOrderStatus: (payload: {
    orderId: number;
    status: OnlineStoreOrderStatus;
    paymentReceived?: boolean;
    gstBillSent?: boolean;
  }) => Promise<{ success: boolean; order?: OnlineStoreOrder | null; syncedToCustomer?: boolean; error?: string }>;
  getOnlineStorePendingCount: () => Promise<{ success: boolean; count: number }>;
  onStoreOrdersUpdated: (
    callback: (payload: { pendingCount: number }) => void
  ) => () => void;
  convertOnlineStoreOrderToInvoice: (payload: {
    orderId: number;
    markPaid?: boolean;
    paymentTypeId?: number;
    invoiceDate?: string;
  }) => Promise<{
    success: boolean;
    order?: OnlineStoreOrder;
    txnId?: number;
    refNumber?: string;
    syncedToCustomer?: boolean;
    error?: string;
  }>;
  listOnlineStoreSyncLogs: (limit?: number) => Promise<OnlineStoreSyncLog[]>;
  syncOnlineStoreOrdersNow: () => Promise<{
    success: boolean;
    importedCount: number;
    importedOrders: OnlineStoreOrder[];
    lastCheckedAt: string;
    relayStatus: 'ACTIVE' | 'OFFLINE' | 'DISABLED' | 'UNCONFIGURED';
    error?: string;
  }>;
  onStoreNewOrders: (
    callback: (payload: { importedCount: number; orders: OnlineStoreOrder[] }) => void
  ) => () => void;
  onOpenOnlineOrders: (callback: (payload: { orderNumber?: string }) => void) => () => void;

  // Phase 25: Multi-PC Live Sync APIs
  getSyncStatus: () => Promise<{ success: boolean; status?: SyncStatusSnapshot; error?: string }>;
  discoverLanHosts: () => Promise<{ success: boolean; hosts: DiscoveredLanHost[]; error?: string }>;
  testLanConnection: (input?: { hostIp?: string; hostPort?: number }) => Promise<{
    success: boolean;
    hostIp: string;
    hostPort: number;
    latencyMs?: number;
    hostDeviceName?: string;
    hostDeviceId?: string;
    connectedClientsCount?: number;
    error?: string;
    diagnostic?: string;
    status?: SyncStatusSnapshot;
  }>;
  allowWindowsFirewall: () => Promise<{ success: boolean; message: string }>;
  reconnectLan: () => Promise<{ success: boolean; status?: SyncStatusSnapshot; error?: string }>;
  updateSyncConfig: (partial: Partial<SyncDeviceConfig>) => Promise<{ success: boolean; status?: SyncStatusSnapshot; error?: string }>;
  regenerateLanPairingPin: () => Promise<{ success: boolean; status?: SyncStatusSnapshot; error?: string }>;
  pairLanHost: (input: {
    hostIp: string;
    hostPort: number;
    pairingPin: string;
    bootstrap?: boolean;
  }) => Promise<{ success: boolean; hostDeviceName?: string; companyUuid?: string; upsertedRows?: number; status?: SyncStatusSnapshot; error?: string }>;
  getPreSwapSyncSummary: () => Promise<{
    success: boolean;
    summary?: {
      pendingOutboxCount: number;
      latestLocalTxnRef: string | null;
      latestLocalTxnDate: string | null;
      companyDbSizeBytes: number;
    };
    error?: string;
  }>;
  pullLanBootstrap: (mode?: 'import_new' | 'replace_current') => Promise<{
    success: boolean;
    upsertedRows?: number;
    mode?: 'import_new' | 'replace_current';
    newCompanyId?: string;
    newCompanyName?: string;
    status?: SyncStatusSnapshot;
    error?: string;
  }>;
  syncNow: () => Promise<{
    success: boolean;
    lanPushed?: number;
    lanPulled?: number;
    drivePushed?: number;
    drivePulled?: number;
    status?: SyncStatusSnapshot;
    error?: string;
  }>;
  revokePeerAccess: (deviceId: string, ownerPin?: string) => Promise<{ success: boolean; status?: SyncStatusSnapshot; error?: string }>;
  discoverCloudCompanies: () => Promise<{ success: boolean; companies: DiscoveredCloudCompany[]; error?: string }>;
  joinCloudCompany: (payload: {
    company: DiscoveredCloudCompany;
    mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST';
  }) => Promise<{ success: boolean; upsertedRows?: number; status?: SyncStatusSnapshot; error?: string }>;
  onSyncStatusChanged: (callback: (status: SyncStatusSnapshot) => void) => () => void;
  onSyncRemoteApplied: (callback: (detail: any) => void) => () => void;
  onSyncTransferProgress: (callback: (progress: SyncTransferProgressEvent) => void) => () => void;
  onFullCompanySyncProgress: (callback: (payload: { stage?: string; label?: string; percent?: number; detail?: string }) => void) => () => void;
  onCloudProgress: (
    callback: (progress: { phase: 'DISCOVERY' | 'LAUNCH'; percent: number; message: string }) => void
  ) => () => void;
  onSyncPeerActivity: (
    callback: (activity: { type: string; deviceId?: string; deviceName?: string; ip?: string; message?: string }) => void
  ) => () => void;
  onSecurityPolicyChanged: (callback: (status: SecurityStatusSnapshot) => void) => () => void;
  onUsersSynced: (callback: () => void) => () => void;
  onRevokedWiped: (
    callback: (detail: { companyUuid?: string; source?: string; zeroCompanies?: boolean }) => void
  ) => () => void;

  // Collective Storage Hive (Multi-Gmail Backup Pool)
  hiveGetStatus: () => Promise<{ success: boolean; status?: HiveStatusSnapshot; error?: string }>;
  hiveLinkAccount: () => Promise<{
    success: boolean;
    snapshot?: HiveStatusSnapshot;
    linkedEmail?: string;
    deduplicated?: boolean;
    error?: string;
  }>;
  hiveUnlinkAccount: (accountId: string) => Promise<{ success: boolean; status?: HiveStatusSnapshot; error?: string }>;
  hiveRefreshAll: () => Promise<{ success: boolean; status?: HiveStatusSnapshot; error?: string }>;
  hiveSetPrimaryWithHandover: (accountId: string) => Promise<{
    success: boolean;
    status?: HiveStatusSnapshot;
    error?: string;
  }>;
  hiveToggleAutoRollover: (enabled: boolean) => Promise<{
    success: boolean;
    status?: HiveStatusSnapshot;
    error?: string;
  }>;
  hiveBackupNow: () => Promise<HiveUploadResult & { status?: HiveStatusSnapshot }>;
  hivePruneOldSnapshots: (accountId?: string) => Promise<{
    success: boolean;
    deletedCount?: number;
    freedBytes?: number;
    snapshot?: HiveStatusSnapshot;
    error?: string;
  }>;
  hiveCheckHealth: () => Promise<{ success: boolean; status?: HiveStatusSnapshot; error?: string }>;
  onHiveStatusChanged: (callback: (status: HiveStatusSnapshot) => void) => () => void;

  // Phase 30 / 39 / 40: Company Hub Analytics, Drilldowns & Social Connections
  getCompanyHubAnalytics: (
    period?: CompanyHubAnalyticsPeriod,
    customStart?: string,
    customEnd?: string
  ) => Promise<{ success: boolean; analytics?: CompanyHubAnalytics; error?: string }>;
  getCompanyHubDrilldown: (
    metricKey: CompanyAnalyticsDrilldownKey,
    period?: CompanyHubAnalyticsPeriod,
    customStart?: string,
    customEnd?: string,
    filterParam?: string
  ) => Promise<{ success: boolean; drilldown?: CompanyAnalyticsDrilldownResult; error?: string }>;
  listSocialChannels: () => Promise<{
    success: boolean;
    channels: SocialChannelRecord[];
    error?: string;
  }>;
  saveSocialChannel: (input: SaveSocialChannelInput) => Promise<{
    success: boolean;
    channel?: SocialChannelRecord;
    error?: string;
  }>;
  openSocialAuthWindow: (
    platform: Exclude<SocialPlatformId, 'whatsapp'>
  ) => Promise<{
    success: boolean;
    url: string;
    channel?: SocialChannelRecord;
    error?: string;
  }>;
  listSocialPosts: (limit?: number) => Promise<{
    success: boolean;
    posts: SocialPostRecord[];
    error?: string;
  }>;
  publishSocialPost: (input: PublishSocialPostInput) => Promise<{
    success: boolean;
    post?: SocialPostRecord;
    results: Record<string, SocialPostDispatchResult>;
    error?: string;
  }>;
  onCompanySocialUpdated: (callback: (platform: string) => void) => () => void;

  // Window Controls & Built-in Auto-Updater
  windowMinimize: () => Promise<void>;
  windowToggleMaximize: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  windowIsFullScreen: () => Promise<boolean>;
  windowRevealTaskbar: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
  windowEnterFullScreen: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    isFullScreen: () => Promise<boolean>;
    revealTaskbar: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
    enterFullScreen: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
  };
  onWindowStateChanged: (callback: (state: { isMaximized: boolean; isFullScreen: boolean }) => void) => () => void;
  getAppVersion: () => Promise<string>;
  checkForUpdates: () => Promise<{
    success: boolean;
    currentVersion: string;
    latestVersion: string;
    hasUpdate: boolean;
    releaseUrl: string;
    downloadUrl: string;
    assetName?: string;
    assetSize?: number;
    releaseNotes: string;
    error?: string;
  }>;
  installUpdate: (payload?: { downloadUrl?: string; releaseUrl?: string; assetName?: string }) => Promise<{
    success: boolean;
    filePath?: string;
    launched?: boolean;
    openedExternal?: boolean;
    fallbackOpened?: boolean;
    error?: string;
  }>;
  onUpdateProgress: (
    callback: (progress: {
      status: 'downloading' | 'launching' | 'fallback' | 'error';
      percent: number;
      receivedBytes: number;
      totalBytes: number;
      message?: string;
    }) => void
  ) => () => void;
  onWhatsAppSendProgress?: (
    callback: (evt: { percent: number; stage: string; status: 'sending' | 'sent' | 'error'; error?: string }) => void
  ) => () => void;
  onNavGestureBegin?: (callback: () => void) => () => void;
  onNavGestureEnd?: (callback: () => void) => () => void;
  onNavSwipe?: (callback: (direction: 'left' | 'right') => void) => () => void;

  // BYOK API Settings (Direct E-Way Bill GSP API & MCP AI Chatbot)
  getApiSettingsConfig?: () => Promise<{ success: boolean; config?: any; error?: string }>;
  saveEWayBillApiConfig?: (input: any) => Promise<{ success: boolean; config?: any; error?: string }>;
  clearEWayBillApiSecrets?: () => Promise<{ success: boolean; config?: any; error?: string }>;
  testEWayBillApiConnection?: () => Promise<{
    success: boolean;
    code?: string;
    environment?: 'sandbox' | 'production';
    provider?: string;
    latencyMs?: number;
    message?: string;
    error?: string;
  }>;
  saveChatbotApiConfig?: (input: any) => Promise<{ success: boolean; config?: any; error?: string }>;
  clearChatbotApiSecrets?: () => Promise<{ success: boolean; config?: any; error?: string }>;
  testChatbotApiConnection?: () => Promise<{
    success: boolean;
    code?: string;
    provider?: string;
    model?: string;
    latencyMs?: number;
    message?: string;
    error?: string;
  }>;
  generateLiveEWayBill?: (txnId: number) => Promise<{
    success: boolean;
    code?: string;
    ewayBillNo?: string;
    ewayBillDate?: string;
    validUpto?: string;
    environment?: 'sandbox' | 'production';
    errors?: string[];
    error?: string;
    transaction?: any;
  }>;
  cancelLiveEWayBill?: (
    txnId: number,
    payload: { cancelRsnCode: 1 | 2 | 3 | 4; cancelRmrk: string }
  ) => Promise<{ success: boolean; code?: string; message?: string; error?: string; transaction?: any }>;
  sendChatbotMessage?: (
    messages: Array<{ role: 'user' | 'assistant'; content: string }>,
    requestId?: string
  ) => Promise<{
    success: boolean;
    code?: string;
    reply?: string;
    toolsUsed?: Array<{ name: string; summary: string; isError?: boolean }>;
    provider?: string;
    model?: string;
    error?: string;
  }>;
  abortChatbotMessage?: (requestId: string) => Promise<{ success: boolean; aborted: boolean }>;
  listChatbotTools?: () => Promise<{
    success: boolean;
    tools: Array<{ name: string; title: string; description: string }>;
    error?: string;
  }>;
}

declare global {
  interface Window {
    api: ElectronAPI;
    electronAPI?: {
      onOpenOnlineOrders: (callback: (payload: { orderNumber?: string }) => void) => () => void;
    };
  }
}
