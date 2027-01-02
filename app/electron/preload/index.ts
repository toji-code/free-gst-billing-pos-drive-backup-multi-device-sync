import { contextBridge, ipcRenderer } from 'electron';
import { CloseFiscalYearInput, CompanyProfile } from '../../src/types/company';
import { PartyFilter, PartyInput } from '../../src/types/party';
import { ItemFilter, ItemInput, StockAdjustmentInput } from '../../src/types/item';

contextBridge.exposeInMainWorld('api', {
  // Company APIs
  listCompanies: () => ipcRenderer.invoke('company:list'),
  getActiveCompany: () => ipcRenderer.invoke('company:getActive'),
  getCompanyProfile: () => ipcRenderer.invoke('company:getProfile'),
  updateCompanyProfile: (profile: CompanyProfile) => ipcRenderer.invoke('company:updateProfile', profile),
  createCompany: (profile: CompanyProfile) => ipcRenderer.invoke('company:create', profile),
  pickStartupCompany: (companyId: string) => ipcRenderer.invoke('company:pickStartupCompany', companyId),
  switchCompany: (companyId: string) => ipcRenderer.invoke('company:switch', companyId),
  backupCompany: (companyId?: string) => ipcRenderer.invoke('company:backup', companyId),
  closeFiscalYearAndRollover: (input: CloseFiscalYearInput) => ipcRenderer.invoke('company:closeFiscalYear', input),
  renameFiscalYear: (companyId: string, newLabel: string) =>
    ipcRenderer.invoke('company:renameFiscalYear', companyId, newLabel),
  setFiscalYearArchived: (companyId: string, archived: boolean) =>
    ipcRenderer.invoke('company:setFiscalYearArchived', companyId, archived),
  deleteFiscalYear: (companyId: string) => ipcRenderer.invoke('company:deleteFiscalYear', companyId),
  getCompanyDeletionStats: () => ipcRenderer.invoke('company:getDeletionStats'),
  deleteEmptyCompany: (companyId: string) => ipcRenderer.invoke('company:deleteEmptyCompany', companyId),
  deleteCompanySafely: (input: {
    companyId: string;
    typedConfirm: string;
    consentAccepted: boolean;
    ownerPin?: string;
    deleteCloudData?: boolean;
  }) => ipcRenderer.invoke('company:deleteSafely', input),

  // Settings APIs
  getSettings: () => ipcRenderer.invoke('settings:getAll'),
  getPeriodLock: () => ipcRenderer.invoke('settings:getPeriodLock'),
  setPeriodLock: (lockDate: string) => ipcRenderer.invoke('settings:setPeriodLock', lockDate),
  listRecentVoucherAudits: (options?: { limit?: number; entityType?: string; entityId?: number }) =>
    ipcRenderer.invoke('audit:listRecent', options),
  getAllSettings: () => ipcRenderer.invoke('settings:getAll'),
  getSetting: (key: string, defaultValue?: string) => ipcRenderer.invoke('settings:get', key, defaultValue),
  setSetting: (key: string, value: string) => ipcRenderer.invoke('settings:set', key, value),
  setManySettings: (entries: Record<string, string>) => ipcRenderer.invoke('settings:setMany', entries),
  listDocumentPrefixes: () => ipcRenderer.invoke('settings:listPrefixes'),
  updateDocumentPrefix: (voucherType: number, prefixVal: string, sequenceNum?: number) =>
    ipcRenderer.invoke('settings:updatePrefix', voucherType, prefixVal, sequenceNum),

  // Database APIs
  getDbHealth: () => ipcRenderer.invoke('db:getHealth'),

  // Party APIs
  listParties: (filter?: PartyFilter) => ipcRenderer.invoke('party:list', filter),
  getParty: (id: number) => ipcRenderer.invoke('party:get', id),
  createParty: (data: PartyInput) => ipcRenderer.invoke('party:create', data),
  updateParty: (id: number, data: PartyInput) => ipcRenderer.invoke('party:update', id, data),
  archiveParty: (id: number) => ipcRenderer.invoke('party:archive', id),
  getPartyStats: () => ipcRenderer.invoke('party:stats'),
  listPartyGroups: () => ipcRenderer.invoke('party:listGroups'),
  createPartyGroup: (name: string, description?: string) => ipcRenderer.invoke('party:createGroup', name, description),

  // Item APIs
  listItems: (filter?: ItemFilter) => ipcRenderer.invoke('item:list', filter),
  getItem: (id: number) => ipcRenderer.invoke('item:get', id),
  createItem: (data: ItemInput) => ipcRenderer.invoke('item:create', data),
  updateItem: (id: number, data: ItemInput) => ipcRenderer.invoke('item:update', id, data),
  archiveItem: (id: number) => ipcRenderer.invoke('item:archive', id),
  adjustStock: (data: StockAdjustmentInput) => ipcRenderer.invoke('item:adjustStock', data),
  listUnits: () => ipcRenderer.invoke('item:listUnits'),
  createUnit: (data: { name: string; short_name: string }) => ipcRenderer.invoke('item:createUnit', data),
  listUnitConversions: (itemId?: number) => ipcRenderer.invoke('item:listConversions', itemId),
  listCategories: () => ipcRenderer.invoke('item:listCategories'),
  createCategory: (name: string, description?: string) => ipcRenderer.invoke('item:createCategory', name, description),
  getItemStats: () => ipcRenderer.invoke('item:stats'),
  getItemHistory: (itemId: number, itemName?: string) => ipcRenderer.invoke('item:getHistory', itemId, itemName),

  // Party-wise Item Rates & Bulk Updates
  getPartyRate: (partyId: number, itemId: number) => ipcRenderer.invoke('item:getPartyRate', partyId, itemId),
  setPartyRate: (partyId: number, itemId: number, customRate: number) => ipcRenderer.invoke('item:setPartyRate', partyId, itemId, customRate),
  listPartyRates: (partyId: number) => ipcRenderer.invoke('item:listPartyRates', partyId),
  deletePartyRate: (partyId: number, itemId: number) => ipcRenderer.invoke('item:deletePartyRate', partyId, itemId),
  bulkUpdateItems: (payload: any) => ipcRenderer.invoke('item:bulkUpdate', payload),

  // Tax APIs
  listTaxCodes: () => ipcRenderer.invoke('tax:listCodes'),
  listTaxMappings: () => ipcRenderer.invoke('tax:listMappings'),
  getTaxBreakdown: (taxId: number, isInterState = false) => ipcRenderer.invoke('tax:getBreakdown', taxId, isInterState),
  createTaxCode: (payload: { name: string; rate: number; isCess?: boolean }) =>
    ipcRenderer.invoke('tax:createCode', payload),
  toggleTaxCode: (taxCodeId: number, isActive: boolean) =>
    ipcRenderer.invoke('tax:toggleCode', taxCodeId, isActive),

  // Sales APIs
  createSalesTransaction: (data: any) => ipcRenderer.invoke('sales:create', data),
  updateSalesTransaction: (txnId: number, data: any) => ipcRenderer.invoke('sales:update', txnId, data),
  listSalesTransactions: (filter?: any) => ipcRenderer.invoke('sales:list', filter),
  getSalesTransaction: (id: number) => ipcRenderer.invoke('sales:get', id),
  convertSalesTransaction: (sourceId: number, targetType: number) => ipcRenderer.invoke('sales:convert', sourceId, targetType),
  cancelSalesTransaction: (id: number) => ipcRenderer.invoke('sales:cancel', id),
  getSalesStats: (filter?: any) => ipcRenderer.invoke('sales:stats', filter),
  listPaymentTypes: () => ipcRenderer.invoke('sales:paymentTypes'),
  getNextVoucherNumber: (txnType: number) => ipcRenderer.invoke('sales:nextNumber', txnType),
  checkDuplicateSalesInvoiceNumber: (refNumber: string, txnType?: number, excludeTxnId?: number) =>
    ipcRenderer.invoke('sales:checkDuplicateInvoiceNumber', refNumber, txnType, excludeTxnId),
  updateEWayBillDetails: (txnId: number, payload: any) => ipcRenderer.invoke('sales:updateEWayBillDetails', txnId, payload),
  validateEWayBill: (txnId: number) => ipcRenderer.invoke('sales:validateEWayBill', txnId),
  exportEWayBillJson: (txnId: number) => ipcRenderer.invoke('sales:exportEWayBillJson', txnId),
  openEWayBillPortal: () => ipcRenderer.invoke('sales:openEWayBillPortal'),
  exportBulkEWayBillJson: (txnIds: number[]) => ipcRenderer.invoke('sales:exportBulkEWayBillJson', txnIds),

  // Purchase APIs
  createPurchaseTransaction: (data: any) => ipcRenderer.invoke('purchase:create', data),
  updatePurchaseTransaction: (txnId: number, data: any) => ipcRenderer.invoke('purchase:update', txnId, data),
  listPurchaseTransactions: (filter?: any) => ipcRenderer.invoke('purchase:list', filter),
  getPurchaseTransaction: (id: number) => ipcRenderer.invoke('purchase:get', id),
  convertPurchaseOrder: (poTxnId: number) => ipcRenderer.invoke('purchase:convert', poTxnId),
  cancelPurchaseTransaction: (id: number) => ipcRenderer.invoke('purchase:cancel', id),
  getPurchaseStats: (filter?: any) => ipcRenderer.invoke('purchase:stats', filter),
  getNextPurchaseNumber: (txnType: number) => ipcRenderer.invoke('purchase:nextNumber', txnType),
  checkDuplicatePurchaseBillNumber: (supplierId: number, billNumber: string) =>
    ipcRenderer.invoke('purchase:checkDuplicateBillNumber', supplierId, billNumber),

  // Inventory & Warehouse APIs
  listStores: () => ipcRenderer.invoke('inventory:listStores'),
  createStore: (data: any) => ipcRenderer.invoke('inventory:createStore', data),
  updateStore: (id: number, data: any) => ipcRenderer.invoke('inventory:updateStore', id, data),
  getStoreStockSummary: (storeId?: number) => ipcRenderer.invoke('inventory:storeStockSummary', storeId),
  transferStock: (data: any) => ipcRenderer.invoke('inventory:transferStock', data),
  listStoreTransfers: () => ipcRenderer.invoke('inventory:listTransfers'),
  getStoreTransferById: (id: number) => ipcRenderer.invoke('inventory:getTransferById', id),
  getWarehouseInventory: (storeId?: number) => ipcRenderer.invoke('inventory:getWarehouseInventory', storeId),
  updateStoreRackBin: (storeId: number, itemId: number, rackBinLocation: string, minStockLevel?: number) =>
    ipcRenderer.invoke('inventory:updateStoreRackBin', storeId, itemId, rackBinLocation, minStockLevel),
  listStockMovements: (filter?: any) => ipcRenderer.invoke('inventory:listStockMovements', filter),
  reconcileWarehouseStock: () => ipcRenderer.invoke('inventory:reconcileStock'),
  listBatches: (filter?: any) => ipcRenderer.invoke('inventory:listBatches', filter),
  upsertBatch: (data: any) => ipcRenderer.invoke('inventory:upsertBatch', data),
  deleteBatch: (batchId: number) => ipcRenderer.invoke('inventory:deleteBatch', batchId),
  listSerials: (filter?: any) => ipcRenderer.invoke('inventory:listSerials', filter),
  lookupSerial: (serialNumber: string) => ipcRenderer.invoke('inventory:lookupSerial', serialNumber),

  // Manufacturing & BOM APIs
  listBOMs: () => ipcRenderer.invoke('manufacturing:listBOMs'),
  getBOM: (id: number) => ipcRenderer.invoke('manufacturing:getBOM', id),
  createBOM: (data: any) => ipcRenderer.invoke('manufacturing:createBOM', data),
  updateBOM: (id: number, data: any) => ipcRenderer.invoke('manufacturing:updateBOM', id, data),
  deleteBOM: (id: number) => ipcRenderer.invoke('manufacturing:deleteBOM', id),
  executeProduction: (data: any) => ipcRenderer.invoke('manufacturing:executeProduction', data),
  listManufacturingOrders: () => ipcRenderer.invoke('manufacturing:listOrders'),

  // Banking & Cash APIs
  listBankAccounts: () => ipcRenderer.invoke('banking:list-accounts'),
  createBankAccount: (data: any) => ipcRenderer.invoke('banking:create-account', data),
  updateBankAccount: (id: number, data: any) => ipcRenderer.invoke('banking:update-account', id, data),
  deleteBankAccount: (accountId: number, reassignBankId?: number | null) =>
    ipcRenderer.invoke('banking:delete-account', accountId, reassignBankId),
  listBusinessUpiIds: () => ipcRenderer.invoke('banking:list-upi-ids'),
  createBusinessUpiId: (data: any) => ipcRenderer.invoke('banking:create-upi-id', data),
  updateBusinessUpiId: (id: number, data: any) => ipcRenderer.invoke('banking:update-upi-id', id, data),
  setPrimaryBusinessUpiId: (id: number) => ipcRenderer.invoke('banking:set-primary-upi-id', id),
  deleteBusinessUpiId: (id: number) => ipcRenderer.invoke('banking:delete-upi-id', id),
  getCashRegisterSummary: (filter?: { startDate?: string; endDate?: string }) =>
    ipcRenderer.invoke('banking:get-cash-summary', filter),
  adjustCash: (data: any) => ipcRenderer.invoke('banking:adjust-cash', data),
  updateCashAdjustment: (adjId: number, data: any) =>
    ipcRenderer.invoke('banking:update-cash-adjustment', adjId, data),
  deleteCashAdjustment: (adjId: number) =>
    ipcRenderer.invoke('banking:delete-cash-adjustment', adjId),
  adjustBankBalance: (data: any) => ipcRenderer.invoke('banking:adjust-bank-balance', data),
  toggleBankEntryReconciled: (txnId: number) =>
    ipcRenderer.invoke('banking:toggle-bank-reconciled', txnId),
  deleteBankTransactionEntry: (txnId: number) =>
    ipcRenderer.invoke('banking:delete-bank-entry', txnId),
  transferBankToBank: (data: any) => ipcRenderer.invoke('banking:transfer', data),
  getAccountStatement: (
    accountId: number,
    filter?: { startDate?: string; endDate?: string; search?: string; limit?: number; offset?: number }
  ) => ipcRenderer.invoke('banking:get-account-statement', accountId, filter),
  listCheques: (filter?: any) => ipcRenderer.invoke('banking:list-cheques', filter),
  createCheque: (data: any) => ipcRenderer.invoke('banking:create-cheque', data),
  updateChequeEntry: (chequeId: number, data: any) =>
    ipcRenderer.invoke('banking:update-cheque', chequeId, data),
  deleteChequeEntry: (chequeId: number) =>
    ipcRenderer.invoke('banking:delete-cheque', chequeId),
  updateChequeStatus: (data: any) => ipcRenderer.invoke('banking:update-cheque-status', data),

  // Loan Accounts & Fixed Assets APIs
  listLoans: () => ipcRenderer.invoke('banking:list-loans'),
  getLoan: (loanId: number) => ipcRenderer.invoke('banking:get-loan', loanId),
  createLoan: (data: any) => ipcRenderer.invoke('banking:create-loan', data),
  updateLoan: (loanId: number, data: any) => ipcRenderer.invoke('banking:update-loan', loanId, data),
  topUpLoan: (data: any) => ipcRenderer.invoke('banking:topup-loan', data),
  recordLoanPayment: (data: any) => ipcRenderer.invoke('banking:record-loan-payment', data),
  deleteLoan: (loanId: number) => ipcRenderer.invoke('banking:delete-loan', loanId),
  deleteLoanTransaction: (txnId: number) =>
    ipcRenderer.invoke('banking:delete-loan-transaction', txnId),
  listFixedAssets: () => ipcRenderer.invoke('banking:list-fixed-assets'),
  createFixedAsset: (data: any) => ipcRenderer.invoke('banking:create-fixed-asset', data),
  updateFixedAsset: (assetId: number, data: any) => ipcRenderer.invoke('banking:update-fixed-asset', assetId, data),
  recordAssetDepreciation: (data: any) => ipcRenderer.invoke('banking:record-asset-depreciation', data),
  runAnnualDepreciation: (depDate?: string) => ipcRenderer.invoke('banking:run-annual-depreciation', depDate),
  disposeFixedAsset: (data: any) => ipcRenderer.invoke('banking:dispose-fixed-asset', data),
  deleteFixedAsset: (assetId: number) => ipcRenderer.invoke('banking:delete-fixed-asset', assetId),

  // Payment & Settlement APIs
  getUnpaidInvoicesForParty: (partyId: number, direction: 'SALE' | 'PURCHASE' | 'ALL') =>
    ipcRenderer.invoke('payment:get-unpaid-invoices', partyId, direction),
  linkPaymentToBills: (
    paymentTxnId: number,
    allocations: Array<{ invoice_txn_id: number; allocated_amount: number }>
  ) => ipcRenderer.invoke('payment:link-to-bills', paymentTxnId, allocations),
  recordPayment: (data: any) => ipcRenderer.invoke('payment:record', data),
  updatePayment: (txnId: number, data: any) => ipcRenderer.invoke('payment:update', txnId, data),
  deletePayment: (txnId: number) => ipcRenderer.invoke('payment:delete', txnId),
  listPayments: (filter?: any) => ipcRenderer.invoke('payment:list', filter),
  getPaymentSummaryStats: (txnType: 3 | 4 | 7, filter?: any) =>
    ipcRenderer.invoke('payment:getSummaryStats', txnType, filter),
  recordExpense: (data: any) => ipcRenderer.invoke('payment:record-expense', data),
  updateExpense: (txnId: number, data: any) => ipcRenderer.invoke('payment:update-expense', txnId, data),
  listExpenses: (filter?: any) => ipcRenderer.invoke('payment:list-expenses', filter),
  listExpenseCategories: () => ipcRenderer.invoke('payment:list-expense-categories'),
  createExpenseCategory: (name: string, description?: string) =>
    ipcRenderer.invoke('payment:create-expense-category', name, description),

  // Ledger & Accounting APIs
  listChartOfAccounts: () => ipcRenderer.invoke('ledger:list-accounts'),
  createAccount: (data: any) => ipcRenderer.invoke('ledger:create-account', data),
  updateAccount: (id: number, updates: any) => ipcRenderer.invoke('ledger:update-account', id, updates),
  createManualJournalEntry: (data: any) => ipcRenderer.invoke('ledger:create-journal', data),
  getJournalEntry: (entryId: number) => ipcRenderer.invoke('ledger:get-journal', entryId),
  updateJournalEntry: (entryId: number, data: any) => ipcRenderer.invoke('ledger:update-journal', entryId, data),
  deleteJournalEntry: (entryId: number) => ipcRenderer.invoke('ledger:delete-journal', entryId),
  getTrialBalance: (asOfDate?: string, startDate?: string) =>
    ipcRenderer.invoke('ledger:get-trial-balance', asOfDate, startDate),
  getDayBook: (dateRange?: any) => ipcRenderer.invoke('ledger:get-day-book', dateRange),
  getAccountLedger: (accountId: number, dateRange?: any) =>
    ipcRenderer.invoke('ledger:get-account-ledger', accountId, dateRange),
  getFinancialStatements: (startDate?: string, endDate?: string) =>
    ipcRenderer.invoke('ledger:get-financial-statements', startDate, endDate),
  getBankReconciliation: (accountId: number, asOfDate?: string) =>
    ipcRenderer.invoke('ledger:get-bank-reconciliation', accountId, asOfDate),
  reconcileBankLines: (updates: any[]) => ipcRenderer.invoke('ledger:reconcile-bank-lines', updates),
  listAccountingAuditLogs: (filter?: any) => ipcRenderer.invoke('ledger:list-audit-logs', filter),

  // Reports & Analytics APIs
  runReport: (reportId: string, params?: any) => ipcRenderer.invoke('reports:runReport', { reportId, params }),
  getProfitAndLoss: (filter?: any) => ipcRenderer.invoke('reports:getProfitAndLoss', filter),
  getBalanceSheet: (asOfDate?: string) => ipcRenderer.invoke('reports:getBalanceSheet', asOfDate),
  getCashFlowStatement: (filter?: any) => ipcRenderer.invoke('reports:getCashFlowStatement', filter),
  getBillWiseProfit: (filter?: any) => ipcRenderer.invoke('reports:getBillWiseProfit', filter),
  getStockSummaryReport: (filter?: any) => ipcRenderer.invoke('reports:getStockSummary', filter),
  getItemStockDetailLedger: (payload: any) => ipcRenderer.invoke('reports:getItemStockDetailLedger', payload),
  getPartyStatement: (payload: any) => ipcRenderer.invoke('reports:getPartyStatement', payload),
  getPartyAgingReport: (payload: any) => ipcRenderer.invoke('reports:getPartyAging', payload),
  getDashboardMetrics: () => ipcRenderer.invoke('reports:getDashboardMetrics'),
  getNegativeStockAnomalies: () => ipcRenderer.invoke('anomalies:getNegativeStock'),
  getNegativePartyBalanceAnomalies: () => ipcRenderer.invoke('anomalies:getNegativePartyBalances'),
  resolveNegativeStockAnomaly: (payload: { txnId: number; lineItemId: number; trimQty: number; allowGstin?: boolean }) =>
    ipcRenderer.invoke('anomalies:resolveNegativeStock', payload),
  resolveAllNegativeStockAnomalies: (payload: { skipGstin: boolean }) =>
    ipcRenderer.invoke('anomalies:resolveAllNegativeStock', payload),
  getSalesGraphData: (period?: any) => ipcRenderer.invoke('reports:getSalesGraphData', { period }),
  getDeepBusinessAnalytics: (filter?: any) => ipcRenderer.invoke('reports:getDeepBusinessAnalytics', filter),
  getAnalyticsDrilldown: (req: any) => ipcRenderer.invoke('reports:getAnalyticsDrilldown', req),
  getContextAnalytics: (input: { module: string; dateFrom?: string; dateTo?: string; statusFilter?: string }) =>
    ipcRenderer.invoke('reports:getContextAnalytics', input),

  // Statutory GST Compliance APIs
  getGSTR1Report: (filter?: any) => ipcRenderer.invoke('gst:getGSTR1', filter),
  getGSTR2Report: (filter?: any) => ipcRenderer.invoke('gst:getGSTR2', filter),
  getGSTR3BSummary: (filter?: any) => ipcRenderer.invoke('gst:getGSTR3B', filter),
  getGSTR4Summary: (filter?: any) => ipcRenderer.invoke('gst:getGSTR4', filter),
  generateEWayBillJson: (txnId: number) => ipcRenderer.invoke('gst:generateEWayBillJson', txnId),
  generateEInvoicePayload: (txnId: number) => ipcRenderer.invoke('gst:generateEInvoicePayload', txnId),
  updateEWayBill: (payload: any) => ipcRenderer.invoke('gst:updateEWayBill', payload),
  updateEInvoice: (payload: any) => ipcRenderer.invoke('gst:updateEInvoice', payload),

  // Data Portability, Migration & Backup APIs
  openFileDialog: (filterType: 'vyp' | 'xml' | 'xlsx' | 'bgs' | 'bgsbak' | 'backup_any') =>
    ipcRenderer.invoke('migration:openFileDialog', filterType),
  openDirDialog: () => ipcRenderer.invoke('migration:openDirDialog'),
  saveFileDialog: (defaultName: string, ext: string) =>
    ipcRenderer.invoke('migration:saveFileDialog', defaultName, ext),
  inspectVyp: (filePath: string) => ipcRenderer.invoke('migration:inspectVyp', filePath),
  importVyp: (options: any) => ipcRenderer.invoke('migration:importVyp', options),
  onMigrationProgress: (cb: (payload: { stage: string; percent: number; detail: string }) => void) => {
    const handler = (_event: any, payload: { stage: string; percent: number; detail: string }) => cb(payload);
    ipcRenderer.on('migration:progress', handler);
    return () => ipcRenderer.removeListener('migration:progress', handler);
  },
  exportTallyXml: (options: any) => ipcRenderer.invoke('migration:exportTallyXml', options),
  exportTallySplitFiles: (options: any) => ipcRenderer.invoke('migration:exportTallySplitFiles', options),
  exportTallyMastersXmlFile: (outputPath: string) =>
    ipcRenderer.invoke('migration:exportTallyMastersXmlFile', outputPath),
  importTallyXml: (xmlContent: string) => ipcRenderer.invoke('migration:importTallyXml', xmlContent),
  importTallyXmlFile: (filePath: string) => ipcRenderer.invoke('migration:importTallyXmlFile', filePath),
  saveTallyExportToFile: (filePath: string, xmlContent: string) =>
    ipcRenderer.invoke('migration:saveTallyExportToFile', filePath, xmlContent),
  downloadExcelTemplate: (entityType: 'items' | 'parties', savePath: string) =>
    ipcRenderer.invoke('migration:downloadExcelTemplate', entityType, savePath),
  previewExcel: (filePath: string, entityType: 'items' | 'parties') =>
    ipcRenderer.invoke('migration:previewExcel', filePath, entityType),
  commitExcel: (validRows: any[], entityType: 'items' | 'parties') =>
    ipcRenderer.invoke('migration:commitExcel', validRows, entityType),
  createEncryptedBackup: (options: any) =>
    ipcRenderer.invoke('migration:createBackup', options),
  restoreEncryptedBackup: (options: any) =>
    ipcRenderer.invoke('migration:restoreBackup', options),
  listBackupVersions: (companyId?: string) =>
    ipcRenderer.invoke('migration:listBackups', companyId),
  exportBackupPackage: (backupId: string, destPath: string) =>
    ipcRenderer.invoke('migration:exportBackup', backupId, destPath),
  verifyBackupIntegrity: (backupIdOrPath: string, passphrase?: string) =>
    ipcRenderer.invoke('migration:verifyBackup', backupIdOrPath, passphrase),
  openBackupFolder: (filePath?: string) =>
    ipcRenderer.invoke('migration:openBackupFolder', filePath),
  getBackupDirectory: () => ipcRenderer.invoke('backup:getDirectory'),
  chooseBackupDirectory: () => ipcRenderer.invoke('backup:chooseDirectory'),
  resetBackupDirectory: () => ipcRenderer.invoke('backup:resetDirectory'),
  saveBackupAsDialog: (format?: 'sqlite' | 'bgs') => ipcRenderer.invoke('backup:saveAsDialog', format),

  // Utilities, Diagnostics & Year-End APIs
  getRecycleBin: () => ipcRenderer.invoke('utilities:getRecycleBin'),
  restoreFromRecycleBin: (entityType: 'transaction' | 'item' | 'party', id: number) =>
    ipcRenderer.invoke('utilities:restore', entityType, id),
  purgeFromRecycleBin: (entityType: 'transaction' | 'item' | 'party', id: number) =>
    ipcRenderer.invoke('utilities:purge', entityType, id),
  verifyData: () => ipcRenderer.invoke('utilities:verifyData'),
  autoFixDataIssues: () => ipcRenderer.invoke('utilities:autoFix'),
  closeFinancialYear: (
    closingDate: string,
    options?: { resetVoucherSequences?: boolean; lockClosedBooks?: boolean; nextFyLabel?: string }
  ) => ipcRenderer.invoke('utilities:closeYear', closingDate, options),
  getYearEndPreview: (closingDate: string) =>
    ipcRenderer.invoke('utilities:getYearEndPreview', closingDate),
  importItemsBatch: (rows: any[], duplicateMode?: 'skip' | 'update' | 'create') =>
    ipcRenderer.invoke('utilities:importItemsBatch', rows, duplicateMode),
  importPartiesBatch: (rows: any[], duplicateMode?: 'skip' | 'update' | 'create') =>
    ipcRenderer.invoke('utilities:importPartiesBatch', rows, duplicateMode),
  previewVypItems: (vypFilePath: string) =>
    ipcRenderer.invoke('utilities:previewVypItems', vypFilePath),
  saveBulkItemSpreadsheet: (updates: any[]) =>
    ipcRenderer.invoke('utilities:saveBulkSpreadsheet', updates),
  listSalesmen: () => ipcRenderer.invoke('utilities:listSalesmen'),
  upsertSalesman: (input: any) => ipcRenderer.invoke('utilities:upsertSalesman', input),
  deleteSalesman: (salesmanId: number) => ipcRenderer.invoke('utilities:deleteSalesman', salesmanId),
  getSalesmanPerformance: (filter?: { startDate?: string; endDate?: string }) =>
    ipcRenderer.invoke('utilities:getSalesmanPerformance', filter),
  getBusinessSetupStatus: () => ipcRenderer.invoke('utilities:getBusinessSetupStatus'),
  exportFullBusinessJson: () => ipcRenderer.invoke('utilities:exportFullJson'),
  generateCaAuditPackage: (filter?: { startDate?: string; endDate?: string }) =>
    ipcRenderer.invoke('utilities:generateCaAuditPackage', filter),
  sendCaAuditPackageEmail: (input: {
    toEmail: string;
    caName?: string;
    packageDir: string;
    filesCreated?: string[];
    periodLabel?: string;
  }) => ipcRenderer.invoke('utilities:sendCaAuditPackageEmail', input),

  // User & RBAC APIs
  listUsers: (includeInactive?: boolean) => ipcRenderer.invoke('user:list', includeInactive),
  verifyUserPin: (userId: number, pin: string) => ipcRenderer.invoke('user:verifyPin', userId, pin),
  setUserPin: (userId: number, pin: string | null, ownerPassword?: string) =>
    ipcRenderer.invoke('user:setPin', userId, pin, ownerPassword),
  verifyOwnerPassword: (ownerPassword: string) =>
    ipcRenderer.invoke('user:verifyOwnerPassword', ownerPassword),
  createUser: (input: any) => ipcRenderer.invoke('user:create', input),
  updateUser: (userId: number, input: any) => ipcRenderer.invoke('user:update', userId, input),
  deleteUser: (userId: number) => ipcRenderer.invoke('user:delete', userId),
  purgeAllStaff: (ownerPasswordOrPin?: string) => ipcRenderer.invoke('user:purgeAllStaff', ownerPasswordOrPin),
  getUserEditableCredential: (userId: number) =>
    ipcRenderer.invoke('user:getEditableCredential', userId),

  // Live App Auth, Onboarding, Security Lock & 4-Layer Recovery APIs
  getAuthStatus: () => ipcRenderer.invoke('auth:getStatus'),
  onboardingCreateCompany: (profile: CompanyProfile) => ipcRenderer.invoke('auth:onboardingCreateCompany', profile),
  onboardingSkip: () => ipcRenderer.invoke('auth:onboardingSkip'),
  onboardingGoogle: (options?: { forceReauth?: boolean }) =>
    ipcRenderer.invoke('auth:onboardingGoogle', options),
  getGoogleAuthStatus: async () => {
    const status = await ipcRenderer.invoke('google:getStatus');
    return {
      isAuthenticated: Boolean(status?.isConnected),
      user: status?.user || null,
      email: status?.user?.email || null,
      hasOAuthClient: Boolean(status?.hasOAuthClient),
    };
  },
  getSecurityStatus: () => ipcRenderer.invoke('security:getStatus'),
  beginTotpSetup: (accountLabel?: string) => ipcRenderer.invoke('security:beginTotpSetup', accountLabel),
  verifyTotpCode: (payload: { secret: string; code: string }) => ipcRenderer.invoke('security:verifyTotpCode', payload),
  saveRecoveryKeyFile: (payload: { mode: 'APP_LOCK' | 'MULTI_USER_STAFF'; totpSecret: string }) =>
    ipcRenderer.invoke('security:saveRecoveryKeyFile', payload),
  activateSecurityMode: (input: any) => ipcRenderer.invoke('security:activateMode', input),
  getOsAdminInfo: () => ipcRenderer.invoke('security:getOsAdminInfo'),
  disableAllLocks: (currentPin?: string) => ipcRenderer.invoke('security:disableAllLocks', currentPin),
  verifyDevicePin: (pin: string) => ipcRenderer.invoke('security:verifyDevicePin', pin),
  setGlobalFreeze: (enabled: boolean, ownerPin?: string) =>
    ipcRenderer.invoke('security:setGlobalFreeze', enabled, ownerPin),
  lockWorkspace: (propagateAcrossSync = false) =>
    ipcRenderer.invoke('security:lockWorkspace', propagateAcrossSync),
  unlockTerminal: (input: { userId?: number; asOwner?: boolean; pin?: string }) =>
    ipcRenderer.invoke('security:unlockTerminal', input),
  verifyRecoveryAndResetPin: (input: any) => ipcRenderer.invoke('security:verifyRecoveryAndResetPin', input),
  completeOnboarding: (input: any) => ipcRenderer.invoke('auth:completeOnboarding', input),
  loginWithPassword: (input: any) => ipcRenderer.invoke('auth:loginWithPassword', input),
  loginWithQuickUser: (input: { userId: number; passwordOrPin?: string; rememberDevice?: boolean }) =>
    ipcRenderer.invoke('auth:loginQuickUser', input),
  switchActiveUser: (input: { userId: number; secretOrPin?: string }) =>
    ipcRenderer.invoke('auth:switchUser', input),
  loginWithGoogle: (rememberDevice?: boolean) => ipcRenderer.invoke('auth:loginWithGoogle', rememberDevice),
  verify2FALogin: (input: { challengeToken: string; code: string }) => ipcRenderer.invoke('auth:verify2FA', input),
  resend2FAEmailOtp: (challengeToken: string) => ipcRenderer.invoke('auth:resend2FAEmailOtp', challengeToken),
  sendPasswordResetOtp: (email: string) => ipcRenderer.invoke('auth:sendPasswordResetOtp', email),
  resetPasswordWithOtp: (input: { email: string; otp: string; newPassword: string; credentialType?: string }) =>
    ipcRenderer.invoke('auth:resetPasswordWithOtp', input),
  logoutSession: () => ipcRenderer.invoke('auth:logout'),
  startTotpSetup: (userId: number) => ipcRenderer.invoke('twoFactor:startTotpSetup', userId),
  verifyAndEnableTotp: (userId: number, code: string) =>
    ipcRenderer.invoke('twoFactor:verifyEnableTotp', userId, code),
  sendEmailVerifyOtp: (userId: number, email: string) =>
    ipcRenderer.invoke('twoFactor:sendEmailVerifyOtp', userId, email),
  confirmEmailVerifyOtp: (userId: number, email: string, otp: string, enableAs2FA?: boolean) =>
    ipcRenderer.invoke('twoFactor:confirmEmailVerifyOtp', userId, email, otp, enableAs2FA),
  disableTwoFactor: (userId: number, passwordOrCode: string, channel?: 'ALL' | 'TOTP' | 'EMAIL') =>
    ipcRenderer.invoke('twoFactor:disable', userId, passwordOrCode, channel),
  getCentralSecuritySummary: (userId?: number) => ipcRenderer.invoke('security:getCentralSummary', userId),
  saveGoogleServiceToggles: (input: {
    googleGmailEnabled?: boolean;
    googleDriveEnabled?: boolean;
    googleOtpEnabled?: boolean;
  }) => ipcRenderer.invoke('security:saveGoogleToggles', input),
  saveSecurityRecoveryEmail: (email: string) => ipcRenderer.invoke('security:saveRecoveryEmail', email),
  generateMasterRecoveryKey: () => ipcRenderer.invoke('security:generateMasterRecoveryKey'),

  // Native Print Bridge APIs (print:getPrinters is canonical; listPrinters aliases it for compat)
  listPrinters: () => ipcRenderer.invoke('print:getPrinters'),
  getPrinters: () => ipcRenderer.invoke('print:getPrinters'),

  // Fast SQLite FTS5 Search Engine APIs
  searchItems: (params: { query: string; limit?: number; inStockOnly?: boolean }) =>
    ipcRenderer.invoke('search:items', params),
  searchParties: (params: { query: string; limit?: number; type?: number }) =>
    ipcRenderer.invoke('search:parties', params),
  searchTransactions: (params: { query: string; limit?: number; txnType?: number }) =>
    ipcRenderer.invoke('search:transactions', params),
  searchGlobal: (params: { query: string; limitPerGroup?: number }) =>
    ipcRenderer.invoke('search:global', params),
  searchItemsPaged: (params: { query?: string; offset?: number; limit?: number; inStockOnly?: boolean; categoryId?: number }) =>
    ipcRenderer.invoke('search:itemsPaged', params),
  searchPartiesPaged: (params: { query?: string; offset?: number; limit?: number }) =>
    ipcRenderer.invoke('search:partiesPaged', params),
  searchTransactionsPaged: (params: { query?: string; txnTypes?: number[]; offset?: number; limit?: number }) =>
    ipcRenderer.invoke('search:transactionsPaged', params),
  printDirectHtml: (params: {
    html: string;
    mode: 'thermal' | 'normal';
    deviceName?: string;
    paperSize?: 'A4' | 'A5' | '58mm' | '80mm' | '2inch' | '3inch' | '4inch';
    copies?: number;
    autoCut?: boolean;
    darkness?: 'normal' | 'dark' | 'extra-dark';
  }) => ipcRenderer.invoke('print:directHtml', params),
  printEscPos: (doc: any, options?: any) => ipcRenderer.invoke('print:escpos', doc, options),
  printHtml: (htmlContent: string, options?: any) => ipcRenderer.invoke('print:html', htmlContent, options),
  exportPdf: (htmlContent: string, options?: any) => ipcRenderer.invoke('print:exportPdf', htmlContent, options),

  // Live Google OAuth 2.0 & Drive Backup APIs
  getGoogleCloudStatus: () => ipcRenderer.invoke('google:getStatus'),
  setGoogleOAuthConfig: (config: { clientId: string; clientSecret?: string } | null) =>
    ipcRenderer.invoke('google:setOAuthConfig', config),
  getGoogleOAuthConfig: () => ipcRenderer.invoke('google:getOAuthConfig'),
  setSmtpConfig: (config: any) => ipcRenderer.invoke('google:setSmtpConfig', config),
  getSmtpConfig: () => ipcRenderer.invoke('google:getSmtpConfig'),
  connectGoogleOAuth: () => ipcRenderer.invoke('google:connectOAuth'),
  getGoogleDriveQuota: () => ipcRenderer.invoke('google:getQuota'),
  updateGoogleBackupSettings: (partial: any) => ipcRenderer.invoke('google:updateBackupSettings', partial),
  logoutGoogle: () => ipcRenderer.invoke('google:logout'),
  createGoogleCloudBackup: (passphrase?: string) => ipcRenderer.invoke('google:createBackup', passphrase),
  listGoogleCloudBackups: () => ipcRenderer.invoke('google:listBackups'),
  restoreGoogleCloudBackup: (fileIdOrName: string, passphrase?: string) =>
    ipcRenderer.invoke('google:restoreBackup', fileIdOrName, passphrase),
  deleteGoogleCloudBackup: (fileId: string) => ipcRenderer.invoke('google:deleteBackup', fileId),

  // Unified Direct Email Dispatch (Gmail OAuth Auto-Refresh + SMTP Fallback)
  sendEmail: (input: {
    to: string;
    subject: string;
    text: string;
    html?: string;
    attachments?: Array<{ filename: string; contentBase64?: string; path?: string; contentType?: string }>;
    fromName?: string;
  }) => ipcRenderer.invoke('email:send', input),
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
  }) => ipcRenderer.invoke('email:sendInvoicePdf', input),

  // Phase 24: Forensic Activity Audit Logs APIs
  recordActivityLog: (input: {
    actionType: string;
    moduleName: string;
    description: string;
    entityType?: string | null;
    entityId?: string | number | null;
    metadata?: Record<string, any> | null;
  }) => ipcRenderer.invoke('logs:record', input),
  listActivityLogs: (filter?: any) => ipcRenderer.invoke('logs:list', filter),

  // Phase 22 + 33 + 38: WhatsApp Multi-Device & Multi-Account Failover APIs
  initWhatsAppSession: (accountId?: string) => ipcRenderer.invoke('whatsapp:init-session', accountId),
  getWhatsAppStatus: () => ipcRenderer.invoke('whatsapp:get-status'),
  listWhatsAppAccounts: () => ipcRenderer.invoke('whatsapp:list-accounts'),
  addWhatsAppAccount: (label: string) => ipcRenderer.invoke('whatsapp:add-account', label),
  setPrimaryWhatsAppAccount: (accountId: string) =>
    ipcRenderer.invoke('whatsapp:set-primary-account', accountId),
  removeWhatsAppAccount: (accountId: string) =>
    ipcRenderer.invoke('whatsapp:remove-account', accountId),
  logoutWhatsApp: (accountId?: string) => ipcRenderer.invoke('whatsapp:logout', accountId),
  resetWhatsAppSession: (accountId?: string) => ipcRenderer.invoke('whatsapp:reset-session', accountId),
  sendWhatsAppSelfTest: () => ipcRenderer.invoke('whatsapp:send-self-test'),
  getWhatsAppAutomationSettings: () => ipcRenderer.invoke('whatsapp:get-automation-settings'),
  saveWhatsAppAutomationSettings: (partial: any) =>
    ipcRenderer.invoke('whatsapp:save-automation-settings', partial),
  listWhatsAppSessionLogs: (filter?: any) => ipcRenderer.invoke('whatsapp:list-session-logs', filter),
  sendWhatsAppMessage: (payload: any) => ipcRenderer.invoke('whatsapp:send-message', payload),
  sendWhatsAppInvoicePdf: (payload: any) => ipcRenderer.invoke('whatsapp:send-invoice-pdf', payload),
  renderWhatsAppPdfBase64: (payload: any) => ipcRenderer.invoke('whatsapp:render-html-pdf-base64', payload),
  sendWhatsAppBulk: (payload: any) => ipcRenderer.invoke('whatsapp:send-bulk', payload),
  pauseWhatsAppBulk: () => ipcRenderer.invoke('whatsapp:bulk-pause'),
  resumeWhatsAppBulk: () => ipcRenderer.invoke('whatsapp:bulk-resume'),
  cancelWhatsAppBulk: () => ipcRenderer.invoke('whatsapp:bulk-cancel'),
  openWhatsAppFallback: (payload: any) => ipcRenderer.invoke('whatsapp:open-fallback', payload),
  onWhatsAppStatusChanged: (callback: (state: any) => void) => {
    const handler = (_: any, state: any) => callback(state);
    ipcRenderer.on('whatsapp:status-changed', handler);
    return () => ipcRenderer.removeListener('whatsapp:status-changed', handler);
  },
  onWhatsAppBulkProgress: (callback: (progress: any) => void) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('whatsapp:bulk-progress', handler);
    return () => ipcRenderer.removeListener('whatsapp:bulk-progress', handler);
  },
  onWhatsAppStoreOrderReceived: (callback: (order: any) => void) => {
    const handler = (_: any, order: any) => callback(order);
    ipcRenderer.on('whatsapp:store-order-received', handler);
    return () => ipcRenderer.removeListener('whatsapp:store-order-received', handler);
  },
  listMarketingCampaigns: (limit?: number) => ipcRenderer.invoke('marketing:listCampaigns', limit),
  listMarketingLogs: (filter?: any) => ipcRenderer.invoke('marketing:listLogs', filter),
  listMarketingSavedDesigns: () => ipcRenderer.invoke('marketing:listSavedDesigns'),
  saveMarketingDesign: (payload: any) => ipcRenderer.invoke('marketing:saveDesign', payload),
  deleteMarketingSavedDesign: (designId: number) => ipcRenderer.invoke('marketing:deleteSavedDesign', designId),
  listMarketingDispatchInvoices: (filter?: any) => ipcRenderer.invoke('marketing:listInvoices', filter),
  listMarketingDispatchPayments: (filter?: any) => ipcRenderer.invoke('marketing:listPayments', filter),
  recordMarketingPosterExport: (payload: any) => ipcRenderer.invoke('marketing:recordPosterExport', payload),

  // Phase 33: 1-Click Online Store & Auto-Order Receiver APIs
  getOnlineStoreConfig: () => ipcRenderer.invoke('onlineStore:getConfig'),
  saveOnlineStoreConfig: (partial: any) => ipcRenderer.invoke('onlineStore:saveConfig', partial),
  listOnlineStoreItems: (filter?: any) => ipcRenderer.invoke('onlineStore:listItems', filter),
  updateOnlineStoreItemConfig: (input: any) => ipcRenderer.invoke('onlineStore:updateItemConfig', input),
  bulkOnlineStoreVisibility: (payload: { itemIds: number[]; isVisible: boolean }) =>
    ipcRenderer.invoke('onlineStore:bulkVisibility', payload),
  bulkUpdateOnlineStoreItems: (payload: {
    itemIds: number[];
    isVisible?: boolean;
    isFeatured?: boolean;
    discountPct?: number;
    clearPriceOverride?: boolean;
  }) => ipcRenderer.invoke('onlineStore:bulkUpdateItems', payload),
  publishOnlineStoreToDrive: () => ipcRenderer.invoke('onlineStore:publishToDrive'),
  getOnlineStoreShareUrls: () => ipcRenderer.invoke('onlineStore:getShareUrls'),
  openOnlineStorePreview: () => ipcRenderer.invoke('onlineStore:openPreviewBrowser'),
  openPublicOnlineStore: () => ipcRenderer.invoke('onlineStore:openPublicBrowser'),
  listOnlineStoreOrders: (filter?: any) => ipcRenderer.invoke('onlineStore:listOrders', filter),
  importOnlineStoreOrderText: (payload: {
    rawMessage: string;
    fallbackPhone?: string;
    fallbackName?: string;
  }) => ipcRenderer.invoke('onlineStore:importOrderText', payload),
  createManualOnlineStoreOrder: (payload: any) => ipcRenderer.invoke('onlineStore:createManualOrder', payload),
  updateOnlineStoreOrderStatus: (payload: {
    orderId: number;
    status: string;
    paymentReceived?: boolean;
    gstBillSent?: boolean;
  }) => ipcRenderer.invoke('onlineStore:updateOrderStatus', payload),
  getOnlineStorePendingCount: () => ipcRenderer.invoke('onlineStore:getPendingCount'),
  onStoreOrdersUpdated: (callback: (payload: { pendingCount: number }) => void) => {
    const handler = (_: any, payload: any) => callback(payload);
    ipcRenderer.on('store:orders-updated', handler);
    return () => ipcRenderer.removeListener('store:orders-updated', handler);
  },
  convertOnlineStoreOrderToInvoice: (payload: {
    orderId: number;
    markPaid?: boolean;
    paymentTypeId?: number;
    invoiceDate?: string;
  }) => ipcRenderer.invoke('onlineStore:convertToInvoice', payload),
  listOnlineStoreSyncLogs: (limit?: number) => ipcRenderer.invoke('onlineStore:listSyncLogs', limit),
  syncOnlineStoreOrdersNow: () => ipcRenderer.invoke('onlineStore:syncOrdersNow'),
  onStoreNewOrders: (callback: (payload: { importedCount: number; orders: any[] }) => void) => {
    const handler = (_: any, payload: any) => callback(payload);
    ipcRenderer.on('store:new-orders', handler);
    return () => ipcRenderer.removeListener('store:new-orders', handler);
  },
  onOpenOnlineOrders: (callback: (payload: { orderNumber?: string }) => void) => {
    const handler = (_: any, payload: any) => callback(payload || {});
    ipcRenderer.on('store:open-online-orders', handler);
    return () => ipcRenderer.removeListener('store:open-online-orders', handler);
  },

  // Phase 25: Multi-PC Live Sync APIs
  getSyncStatus: () => ipcRenderer.invoke('sync:getStatus'),
  discoverLanHosts: () => ipcRenderer.invoke('sync:discoverLanHosts'),
  testLanConnection: (input?: { hostIp?: string; hostPort?: number }) =>
    ipcRenderer.invoke('sync:testLanConnection', input),
  allowWindowsFirewall: () => ipcRenderer.invoke('sync:allowWindowsFirewall'),
  reconnectLan: () => ipcRenderer.invoke('sync:reconnectLan'),
  updateSyncConfig: (partial: any) => ipcRenderer.invoke('sync:updateConfig', partial),
  regenerateLanPairingPin: () => ipcRenderer.invoke('sync:regeneratePin'),
  pairLanHost: (input: { hostIp: string; hostPort: number; pairingPin: string; bootstrap?: boolean }) =>
    ipcRenderer.invoke('sync:pairLanHost', input),
  getPreSwapSyncSummary: () => ipcRenderer.invoke('sync:getPreSwapSummary'),
  pullLanBootstrap: (mode?: 'import_new' | 'replace_current') =>
    ipcRenderer.invoke('sync:pullBootstrap', mode),
  syncNow: () => ipcRenderer.invoke('sync:syncNow'),
  revokePeerAccess: (deviceId: string, ownerPin?: string) =>
    ipcRenderer.invoke('sync:revokePeerAccess', deviceId, ownerPin),
  discoverCloudCompanies: () => ipcRenderer.invoke('sync:discoverCloudCompanies'),
  joinCloudCompany: (payload: { company: any; mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST' }) =>
    ipcRenderer.invoke('sync:joinCloudCompany', payload),
  onSyncStatusChanged: (callback: (status: any) => void) => {
    const handler = (_: any, status: any) => callback(status);
    ipcRenderer.on('sync:status-changed', handler);
    return () => ipcRenderer.removeListener('sync:status-changed', handler);
  },
  onSyncRemoteApplied: (callback: (detail: any) => void) => {
    const handler = (_: any, detail: any) => callback(detail);
    ipcRenderer.on('sync:remote-applied', handler);
    return () => ipcRenderer.removeListener('sync:remote-applied', handler);
  },
  onSyncTransferProgress: (callback: (progress: any) => void) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('sync:transfer-progress', handler);
    return () => ipcRenderer.removeListener('sync:transfer-progress', handler);
  },
  onFullCompanySyncProgress: (callback: (progress: any) => void) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('sync:fullCompanyProgress', handler);
    return () => ipcRenderer.removeListener('sync:fullCompanyProgress', handler);
  },
  onCloudProgress: (
    callback: (progress: { phase: 'DISCOVERY' | 'LAUNCH'; percent: number; message: string }) => void
  ) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('auth:cloud-progress', handler);
    return () => ipcRenderer.removeListener('auth:cloud-progress', handler);
  },
  onSyncPeerActivity: (callback: (activity: any) => void) => {
    const handler = (_: any, activity: any) => callback(activity);
    ipcRenderer.on('sync:peer-activity', handler);
    return () => ipcRenderer.removeListener('sync:peer-activity', handler);
  },
  onSecurityPolicyChanged: (callback: (status: any) => void) => {
    const handler = (_: any, status: any) => callback(status);
    ipcRenderer.on('sync:security-policy-changed', handler);
    return () => ipcRenderer.removeListener('sync:security-policy-changed', handler);
  },
  onUsersSynced: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('sync:users-synced', handler);
    return () => ipcRenderer.removeListener('sync:users-synced', handler);
  },
  onRevokedWiped: (callback: (detail: { companyUuid?: string; source?: string; zeroCompanies?: boolean }) => void) => {
    const handler = (_: any, detail: any) => callback(detail);
    ipcRenderer.on('sync:revoked-wiped', handler);
    return () => ipcRenderer.removeListener('sync:revoked-wiped', handler);
  },

  // Collective Storage Hive (Multi-Gmail Backup Pool)
  hiveGetStatus: () => ipcRenderer.invoke('hive:getStatus'),
  hiveLinkAccount: () => ipcRenderer.invoke('hive:linkAccount'),
  hiveUnlinkAccount: (accountId: string) => ipcRenderer.invoke('hive:unlinkAccount', accountId),
  hiveRefreshAll: () => ipcRenderer.invoke('hive:refreshAll'),
  hiveSetPrimaryWithHandover: (accountId: string) =>
    ipcRenderer.invoke('hive:setPrimaryWithHandover', accountId),
  hiveToggleAutoRollover: (enabled: boolean) => ipcRenderer.invoke('hive:toggleAutoRollover', enabled),
  hiveBackupNow: () => ipcRenderer.invoke('hive:backupNow'),
  hivePruneOldSnapshots: (accountId?: string) => ipcRenderer.invoke('hive:pruneOldSnapshots', accountId),
  hiveCheckHealth: () => ipcRenderer.invoke('hive:checkHealth'),
  onHiveStatusChanged: (callback: (status: any) => void) => {
    const handler = (_: any, status: any) => callback(status);
    ipcRenderer.on('hive:status-changed', handler);
    return () => ipcRenderer.removeListener('hive:status-changed', handler);
  },

  // Phase 30 / 39 / 40: Company Hub Analytics, Drilldowns & Social Connections
  getCompanyHubAnalytics: (period?: string, customStart?: string, customEnd?: string) =>
    ipcRenderer.invoke('companyHub:getAnalytics', period, customStart, customEnd),
  getCompanyHubDrilldown: (
    metricKey: string,
    period?: string,
    customStart?: string,
    customEnd?: string,
    filterParam?: string
  ) => ipcRenderer.invoke('companyHub:getDrilldown', metricKey, period, customStart, customEnd, filterParam),
  listSocialChannels: () => ipcRenderer.invoke('companyHub:listSocialChannels'),
  saveSocialChannel: (input: any) => ipcRenderer.invoke('companyHub:saveSocialChannel', input),
  openSocialAuthWindow: (platform: string) => ipcRenderer.invoke('companyHub:openSocialAuthWindow', platform),
  listSocialPosts: (limit?: number) => ipcRenderer.invoke('companyHub:listSocialPosts', limit),
  publishSocialPost: (input: any) => ipcRenderer.invoke('companyHub:publishSocialPost', input),
  onCompanySocialUpdated: (callback: (platform: string) => void) => {
    const handler = (_: any, platform: string) => callback(platform);
    ipcRenderer.on('company:social-updated', handler);
    return () => ipcRenderer.removeListener('company:social-updated', handler);
  },

  // Window Controls & Built-in Auto-Updater
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  windowIsFullScreen: () => ipcRenderer.invoke('window:isFullScreen'),
  windowRevealTaskbar: () => ipcRenderer.invoke('window:revealTaskbar'),
  windowEnterFullScreen: () => ipcRenderer.invoke('window:enterFullScreen'),
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    isFullScreen: () => ipcRenderer.invoke('window:isFullScreen'),
    revealTaskbar: () => ipcRenderer.invoke('window:revealTaskbar'),
    enterFullScreen: () => ipcRenderer.invoke('window:enterFullScreen'),
  },
  onWindowStateChanged: (callback: (state: { isMaximized: boolean; isFullScreen: boolean }) => void) => {
    const handler = (_: any, state: { isMaximized: boolean; isFullScreen: boolean }) => callback(state);
    ipcRenderer.on('window:state-changed', handler);
    return () => ipcRenderer.removeListener('window:state-changed', handler);
  },
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  factoryResetLocalData: () => ipcRenderer.invoke('app:factoryResetLocalData'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  installUpdate: (payload?: { downloadUrl?: string; releaseUrl?: string; assetName?: string }) =>
    ipcRenderer.invoke('app:installUpdate', payload),
  onUpdateProgress: (
    callback: (progress: {
      status: 'downloading' | 'launching' | 'fallback' | 'error';
      percent: number;
      receivedBytes: number;
      totalBytes: number;
      message?: string;
    }) => void
  ) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('app:updateProgress', handler);
    return () => ipcRenderer.removeListener('app:updateProgress', handler);
  },
  onWhatsAppSendProgress: (
    callback: (evt: { percent: number; stage: string; status: 'sending' | 'sent' | 'error'; error?: string }) => void
  ) => {
    const handler = (_: any, evt: any) => callback(evt);
    ipcRenderer.on('whatsapp:send-progress', handler);
    return () => ipcRenderer.removeListener('whatsapp:send-progress', handler);
  },
  onNavGestureBegin: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('nav:gesture-begin', handler);
    return () => ipcRenderer.removeListener('nav:gesture-begin', handler);
  },
  onNavGestureEnd: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('nav:gesture-end', handler);
    return () => ipcRenderer.removeListener('nav:gesture-end', handler);
  },
  onNavSwipe: (callback: (direction: 'left' | 'right') => void) => {
    const handler = (_: any, direction: 'left' | 'right') => callback(direction);
    ipcRenderer.on('nav:swipe', handler);
    return () => ipcRenderer.removeListener('nav:swipe', handler);
  },

  // BYOK API Settings (Direct E-Way Bill GSP API & MCP AI Chatbot)
  getApiSettingsConfig: () => ipcRenderer.invoke('apiSettings:getConfig'),
  saveEWayBillApiConfig: (input: any) => ipcRenderer.invoke('apiSettings:saveEWayBillConfig', input),
  clearEWayBillApiSecrets: () => ipcRenderer.invoke('apiSettings:clearEWayBillSecrets'),
  testEWayBillApiConnection: () => ipcRenderer.invoke('apiSettings:testEWayBillConnection'),
  saveChatbotApiConfig: (input: any) => ipcRenderer.invoke('apiSettings:saveChatbotConfig', input),
  clearChatbotApiSecrets: () => ipcRenderer.invoke('apiSettings:clearChatbotSecrets'),
  testChatbotApiConnection: () => ipcRenderer.invoke('apiSettings:testChatbotConnection'),
  generateLiveEWayBill: (txnId: number) => ipcRenderer.invoke('ewayBillApi:generateLive', txnId),
  cancelLiveEWayBill: (txnId: number, payload: { cancelRsnCode: 1 | 2 | 3 | 4; cancelRmrk: string }) =>
    ipcRenderer.invoke('ewayBillApi:cancelLive', txnId, payload),
  sendChatbotMessage: (messages: Array<{ role: 'user' | 'assistant'; content: string }>, requestId?: string) =>
    ipcRenderer.invoke('chatbot:sendMessage', messages, requestId),
  abortChatbotMessage: (requestId: string) => ipcRenderer.invoke('chatbot:abort', requestId),
  listChatbotTools: () => ipcRenderer.invoke('chatbot:listTools'),
});

contextBridge.exposeInMainWorld('electronAPI', {
  onOpenOnlineOrders: (callback: (payload: { orderNumber?: string }) => void) => {
    const handler = (_: any, payload: any) => callback(payload || {});
    ipcRenderer.on('store:open-online-orders', handler);
    return () => ipcRenderer.removeListener('store:open-online-orders', handler);
  },
});
