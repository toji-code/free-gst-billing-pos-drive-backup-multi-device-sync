import { z } from 'zod';

export interface DateRangeFilter {
  startDate?: string;
  endDate?: string;
}

// -------------------------------------------------------------
// PHASE 21: UNIFIED 9-CATEGORY REPORT TAXONOMY & QUERY ENGINE
// -------------------------------------------------------------

export type ReportCategory =
  | 'TRANSACTION'
  | 'PARTY'
  | 'GST'
  | 'INVENTORY'
  | 'BUSINESS_STATUS'
  | 'TAX_DEDUCTION'
  | 'EXPENSE'
  | 'ORDER_CHALLAN'
  | 'LOAN_ASSET_AUDIT';

export type ReportType =
  // 1. Transaction Reports
  | 'sale_register'
  | 'purchase_register'
  | 'day_book'
  | 'all_transactions'
  | 'pnl'
  | 'bill_wise_profit'
  | 'receivables_aging'
  | 'payables_aging'
  | 'cash_flow'
  | 'trial_balance'
  | 'balance_sheet'
  // 2. Party Reports
  | 'party_statement'
  | 'party_wise_pnl'
  | 'all_parties_ledger'
  | 'party_report_by_item'
  | 'sale_purchase_by_party'
  | 'sale_purchase_by_party_group'
  // 3. GST & Statutory Reports
  | 'gstr1'
  | 'gstr2'
  | 'gstr3b'
  | 'gstr9'
  | 'hsn_summary'
  | 'sac_report'
  | 'eway_bill'
  // 4. Item & Multi-Warehouse Stock Reports
  | 'stock_summary'
  | 'warehouse_stock'
  | 'item_report_by_party'
  | 'item_wise_pnl'
  | 'item_category_pnl'
  | 'low_stock'
  | 'stock_detail_movement'
  | 'stock_ledger'
  | 'sale_purchase_by_category'
  | 'stock_summary_by_category'
  | 'item_discount_report'
  | 'batch_expiry_report'
  // 5. Business Status & Banking
  | 'bank_statement'
  | 'cash_in_hand_statement'
  | 'discount_report'
  | 'cheques_pdc_register'
  // 6. Taxes (GST, TDS & TCS)
  | 'gst_tax_summary'
  | 'gst_rate_report'
  | 'tds_payable'
  | 'tds_receivable'
  | 'tcs_form_27eq'
  // 7. Expense Reports
  | 'expense_register'
  | 'expense_category'
  | 'expense_item_report'
  // 8. Order & Challan Reports
  | 'sale_orders_summary'
  | 'sale_order_items'
  | 'purchase_orders_summary'
  | 'delivery_challans_summary'
  // 9. Loan, Asset & Audit Reports
  | 'loan_accounts'
  | 'fixed_assets'
  | 'recycle_bin'
  | 'audit_log';

export interface ReportFilterParams {
  startDate?: string;
  endDate?: string;
  isAllTime?: boolean;
  partyId?: number;
  itemId?: number;
  bankAccountId?: number;
  categoryId?: number;
  storeId?: number;
  txnId?: number;
  voucherType?: string;
  paymentMode?: string;
  status?: string;
}

export interface ReportKpiItem {
  label: string;
  value: string;
  tone?: 'neutral' | 'emerald' | 'rose' | 'blue' | 'amber';
}

export interface ReportColumnDef {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  format?: 'currency' | 'number' | 'percent' | 'date' | 'badge' | 'text';
  sortable?: boolean;
  sumInTotal?: boolean;
}

export interface ReportQueryResult {
  reportId: ReportType;
  title: string;
  subtitle: string;
  dateRange: { startDate: string; endDate: string; isAllTime?: boolean };
  kpis: ReportKpiItem[];
  columns: ReportColumnDef[];
  rows: Record<string, any>[];
  totalsRow?: Record<string, any>;
  meta?: Record<string, any>;
}

export interface ReportCatalogItem {
  id: ReportType;
  label: string;
  category: ReportCategory;
  keywords?: string;
  needsPartySelector?: boolean;
  needsItemSelector?: boolean;
  needsBankSelector?: boolean;
  needsVoucherFilter?: boolean;
  needsStatusFilter?: boolean;
  needsStoreSelector?: boolean;
  customView?: 'pnl' | 'balance_sheet' | 'cash_flow' | 'gstr1' | 'gstr2' | 'gstr3b' | 'eway_bill';
}

export interface ReportCatalogGroup {
  category: ReportCategory;
  title: string;
  items: ReportCatalogItem[];
}

export const REPORT_CATALOG: ReportCatalogGroup[] = [
  {
    category: 'TRANSACTION',
    title: '1. Transaction Reports',
    items: [
      { id: 'sale_register', label: 'Sale Register', category: 'TRANSACTION', keywords: 'sales invoices pos billing', needsStatusFilter: true },
      { id: 'purchase_register', label: 'Purchase Register', category: 'TRANSACTION', keywords: 'purchases bills vendor itc', needsStatusFilter: true },
      { id: 'day_book', label: 'Day Book', category: 'TRANSACTION', keywords: 'daily book vouchers ledger', needsVoucherFilter: true },
      { id: 'all_transactions', label: 'All Transactions', category: 'TRANSACTION', keywords: 'master register filter overdue', needsVoucherFilter: true, needsStatusFilter: true },
      { id: 'pnl', label: 'Profit & Loss Statement', category: 'TRANSACTION', keywords: 'p&l trading gross net profit cogs', customView: 'pnl' },
      { id: 'bill_wise_profit', label: 'Bill-Wise Profit', category: 'TRANSACTION', keywords: 'invoice margin profitability cogs' },
      { id: 'receivables_aging', label: 'Sale Aging (Receivables)', category: 'TRANSACTION', keywords: 'debtors overdue buckets' },
      { id: 'payables_aging', label: 'Purchase Aging (Payables)', category: 'TRANSACTION', keywords: 'creditors suppliers due buckets' },
      { id: 'cash_flow', label: 'Cash Flow Statement', category: 'TRANSACTION', keywords: 'operating investing financing cash inflow outflow', customView: 'cash_flow' },
      { id: 'trial_balance', label: 'Trial Balance', category: 'TRANSACTION', keywords: 'general ledger equilibrium debit credit' },
      { id: 'balance_sheet', label: 'Balance Sheet', category: 'TRANSACTION', keywords: 'assets liabilities equity capital', customView: 'balance_sheet' },
    ],
  },
  {
    category: 'PARTY',
    title: '2. Party Reports',
    items: [
      { id: 'party_statement', label: 'Party Statement (Ledger)', category: 'PARTY', keywords: 'customer supplier ledger running balance', needsPartySelector: true },
      { id: 'party_wise_pnl', label: 'Party-Wise Profit & Loss', category: 'PARTY', keywords: 'customer profit margin' },
      { id: 'all_parties_ledger', label: 'All Parties Summary', category: 'PARTY', keywords: 'customers suppliers receivable payable' },
      { id: 'party_report_by_item', label: 'Party Report by Item', category: 'PARTY', keywords: 'matrix party item qty rate' },
      { id: 'sale_purchase_by_party', label: 'Sale / Purchase by Party', category: 'PARTY', keywords: 'party turnover net flow' },
      { id: 'sale_purchase_by_party_group', label: 'Sale / Purchase by Party Group', category: 'PARTY', keywords: 'retail wholesale vip group' },
    ],
  },
  {
    category: 'GST',
    title: '3. GST & Statutory Reports',
    items: [
      { id: 'gstr1', label: 'GSTR-1 (Outward Supplies)', category: 'GST', keywords: 'b2b b2cl b2cs cdnr json', customView: 'gstr1' },
      { id: 'gstr2', label: 'GSTR-2 (Inward Supplies & ITC)', category: 'GST', keywords: 'inward purchase itc input credit', customView: 'gstr2' },
      { id: 'gstr3b', label: 'GSTR-3B (Monthly Summary)', category: 'GST', keywords: 'monthly return table 3.1 4 6.1', customView: 'gstr3b' },
      { id: 'gstr9', label: 'GSTR-9 (Annual GST Return)', category: 'GST', keywords: 'annual gst consolidated return' },
      { id: 'hsn_summary', label: 'Sale Summary by HSN', category: 'GST', keywords: 'hsn uqc taxable cgst sgst igst' },
      { id: 'sac_report', label: 'SAC Report (Services)', category: 'GST', keywords: 'services sac 99' },
      { id: 'eway_bill', label: 'E-Way Bill & E-Invoice Register', category: 'GST', keywords: 'irn eway nic json transport', customView: 'eway_bill' },
    ],
  },
  {
    category: 'INVENTORY',
    title: '4. Item & Multi-Warehouse Stock',
    items: [
      { id: 'stock_summary', label: 'Stock Summary', category: 'INVENTORY', keywords: 'opening inward outward closing valuation' },
      { id: 'warehouse_stock', label: 'Godown / Warehouse-Wise Stock', category: 'INVENTORY', keywords: 'stores godown rack bin location', needsStoreSelector: true },
      { id: 'item_report_by_party', label: 'Item Report by Party', category: 'INVENTORY', keywords: 'item customer supplier sales purchase' },
      { id: 'item_wise_pnl', label: 'Item-Wise Profit & Loss', category: 'INVENTORY', keywords: 'item margin profitability' },
      { id: 'item_category_pnl', label: 'Item Category-Wise Profit & Loss', category: 'INVENTORY', keywords: 'category profit margin' },
      { id: 'low_stock', label: 'Low Stock Summary', category: 'INVENTORY', keywords: 'reorder minimum threshold alert' },
      { id: 'stock_detail_movement', label: 'Stock Detail (Movement Summary)', category: 'INVENTORY', keywords: 'movement adjustment transfer manufacturing' },
      { id: 'stock_ledger', label: 'Item Detail (Stock Card Ledger)', category: 'INVENTORY', keywords: 'item stock card movement history', needsItemSelector: true },
      { id: 'sale_purchase_by_category', label: 'Sale / Purchase by Item Category', category: 'INVENTORY', keywords: 'category turnover' },
      { id: 'stock_summary_by_category', label: 'Stock Summary by Item Category', category: 'INVENTORY', keywords: 'category closing stock valuation' },
      { id: 'item_discount_report', label: 'Item-Wise Discount Report', category: 'INVENTORY', keywords: 'discount percent amount per item' },
      { id: 'batch_expiry_report', label: 'Batch & Expiry Report', category: 'INVENTORY', keywords: 'batch expiry mfg shelf life' },
    ],
  },
  {
    category: 'BUSINESS_STATUS',
    title: '5. Business Status & Banking',
    items: [
      { id: 'bank_statement', label: 'Bank Statement', category: 'BUSINESS_STATUS', keywords: 'bank account deposits withdrawals', needsBankSelector: true },
      { id: 'cash_in_hand_statement', label: 'Cash-in-Hand Statement', category: 'BUSINESS_STATUS', keywords: 'cash drawer inflows outflows' },
      { id: 'discount_report', label: 'Discount Report', category: 'BUSINESS_STATUS', keywords: 'bill item discount granted' },
      { id: 'cheques_pdc_register', label: 'Cheques & PDC Register', category: 'BUSINESS_STATUS', keywords: 'cheque inward outward cleared bounced' },
    ],
  },
  {
    category: 'TAX_DEDUCTION',
    title: '6. Taxes (GST, TDS & TCS)',
    items: [
      { id: 'gst_tax_summary', label: 'GST Tax Summary', category: 'TAX_DEDUCTION', keywords: 'output input itc net payable' },
      { id: 'gst_rate_report', label: 'GST Rate Report', category: 'TAX_DEDUCTION', keywords: '0% 5% 12% 18% 28% slab' },
      { id: 'tds_payable', label: 'TDS Payable', category: 'TAX_DEDUCTION', keywords: 'tds deducted payable 2040' },
      { id: 'tds_receivable', label: 'TDS Receivable', category: 'TAX_DEDUCTION', keywords: 'tds receivable 1080' },
      { id: 'tcs_form_27eq', label: 'TCS Receivable & Form 27EQ', category: 'TAX_DEDUCTION', keywords: 'tcs 27eq quarterly collection' },
    ],
  },
  {
    category: 'EXPENSE',
    title: '7. Expense Reports',
    items: [
      { id: 'expense_register', label: 'Expense Register', category: 'EXPENSE', keywords: 'expenses vendor gst voucher' },
      { id: 'expense_category', label: 'Expense Category Summary', category: 'EXPENSE', keywords: 'rent salary electricity category share' },
      { id: 'expense_item_report', label: 'Expense Item Report', category: 'EXPENSE', keywords: 'expense line item breakdown' },
    ],
  },
  {
    category: 'ORDER_CHALLAN',
    title: '8. Order & Challan Reports',
    items: [
      { id: 'sale_orders_summary', label: 'Sale Orders Summary', category: 'ORDER_CHALLAN', keywords: 'sale order pending converted', needsStatusFilter: true },
      { id: 'sale_order_items', label: 'Sale Order Items', category: 'ORDER_CHALLAN', keywords: 'ordered delivered pending items' },
      { id: 'purchase_orders_summary', label: 'Purchase Orders Summary', category: 'ORDER_CHALLAN', keywords: 'po supplier pending', needsStatusFilter: true },
      { id: 'delivery_challans_summary', label: 'Delivery Challans Summary', category: 'ORDER_CHALLAN', keywords: 'dc dispatch challan invoiced', needsStatusFilter: true },
    ],
  },
  {
    category: 'LOAN_ASSET_AUDIT',
    title: '9. Loan, Asset & Audit Reports',
    items: [
      { id: 'loan_accounts', label: 'Loan Accounts Summary', category: 'LOAN_ASSET_AUDIT', keywords: 'term loan emi principal interest' },
      { id: 'fixed_assets', label: 'Fixed Assets & Depreciation', category: 'LOAN_ASSET_AUDIT', keywords: 'asset depreciation book value slm wdv' },
      { id: 'recycle_bin', label: 'Recycle Bin (Cancelled Vouchers)', category: 'LOAN_ASSET_AUDIT', keywords: 'cancelled deleted invoices vouchers' },
      { id: 'audit_log', label: 'CA Audit Trail / Activity Log', category: 'LOAN_ASSET_AUDIT', keywords: 'audit log trail edit delete mca' },
    ],
  },
];

// -------------------------------------------------------------
// 1. FINANCIAL STATEMENTS
// -------------------------------------------------------------

export interface ProfitAndLossReport {
  startDate: string;
  endDate: string;
  tradingAccount: {
    grossSales: number;
    saleReturns: number;
    salesRevenue: number;
    directIncomes: number;
    openingStockValue: number;
    grossPurchases: number;
    purchaseReturns: number;
    purchasesCost: number;
    directExpenses: number;
    closingStockValue: number;
    costOfGoodsSold: number;
    grossProfit: number;
    grossProfitMargin: number;
  };
  pnlAccount: {
    indirectExpenses: {
      category_id: number;
      category_name: string;
      amount: number;
    }[];
    totalIndirectExpenses: number;
    otherIncomes: number;
    netProfit: number;
    netProfitMargin: number;
  };
}

export interface BalanceSheetReport {
  asOfDate: string;
  assets: {
    fixedAssets: number;
    currentAssets: {
      closingStockValue: number;
      sundryDebtors: number;
      cashInHand: number;
      bankBalances: number;
      itcReceivable: number;
      otherCurrentAssets: number;
      totalCurrentAssets: number;
    };
    totalAssets: number;
  };
  liabilitiesAndEquity: {
    currentLiabilities: {
      sundryCreditors: number;
      outputGstPayable: number;
      loansAndBorrowings: number;
      otherCurrentLiabilities: number;
      totalCurrentLiabilities: number;
    };
    equity: {
      ownersCapital: number;
      retainedEarnings: number;
      totalEquity: number;
    };
    totalLiabilitiesAndEquity: number;
  };
  difference: number;
  isBalanced: boolean;
}

export interface CashFlowStatement {
  startDate: string;
  endDate: string;
  openingCashAndBank: number;
  operatingActivities: {
    receiptsFromCustomers: number;
    paymentsToSuppliers: number;
    operatingExpensesPaid: number;
    netOperatingCashFlow: number;
  };
  investingActivities: {
    fixedAssetPurchases: number;
    netInvestingCashFlow: number;
  };
  financingActivities: {
    capitalIntroduced: number;
    drawingsOrDividends: number;
    netFinancingCashFlow: number;
  };
  netCashFlow: number;
  closingCashAndBank: number;
}

export interface BillWiseProfitItem {
  txn_id: number;
  invoice_number: string;
  invoice_date: string;
  customer_name: string;
  revenueExclTax: number;
  cogs: number;
  grossProfit: number;
  profitMarginPercent: number;
}

// -------------------------------------------------------------
// 2. STATUTORY GST REPORTS
// -------------------------------------------------------------

export interface Gstr1B2bItem {
  txnId?: number;
  txnType?: number;
  gstin: string;
  partyName: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  placeOfSupply: string;
  reverseCharge: boolean;
  taxRate: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr1B2clItem {
  txnId?: number;
  txnType?: number;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  placeOfSupply: string;
  taxRate: number;
  taxableValue: number;
  igst: number;
  cess: number;
}

export interface Gstr1B2csItem {
  placeOfSupply: string;
  taxRate: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr1CdnrItem {
  gstin: string;
  partyName: string;
  noteType: 'C' | 'D';
  noteNumber: string;
  noteDate: string;
  origInvoiceNumber: string;
  origInvoiceDate: string;
  noteValue: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr1HsnItem {
  hsnCode: string;
  description: string;
  uqc: string;
  rate?: number;
  totalQty: number;
  totalValue: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr1InvoiceItem {
  txnId: number;
  txnType: number;
  invoiceNumber: string;
  invoiceDate: string;
  partyName: string;
  gstin: string;
  placeOfSupply: string;
  category: 'B2B' | 'B2CL' | 'B2CS';
  taxRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  invoiceValue: number;
}

export interface Gstr1ExempItem {
  description: string;
  nilRated: number;
  exempted: number;
  nonGst: number;
}

export interface Gstr1DocIssuedItem {
  natureOfDocument: string;
  srNoFrom: string;
  srNoTo: string;
  totalNumber: number;
  cancelled: number;
  netIssued: number;
}

export interface Gstr1ValidationWarning {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  reference?: string;
}

export interface GSTR1Report {
  startDate: string;
  endDate: string;
  sellerGstin?: string;
  sellerLegalName?: string;
  summary: {
    totalInvoices: number;
    totalTaxableValue: number;
    totalIgst: number;
    totalCgst: number;
    totalSgst: number;
    totalCess: number;
    totalTax: number;
    totalInvoiceValue: number;
  };
  invoices?: Gstr1InvoiceItem[];
  b2b: Gstr1B2bItem[];
  b2cl: Gstr1B2clItem[];
  b2cs: Gstr1B2csItem[];
  cdnr: Gstr1CdnrItem[];
  cdnur?: Gstr1CdnrItem[];
  exemp?: Gstr1ExempItem[];
  hsnB2b?: Gstr1HsnItem[];
  hsnB2c?: Gstr1HsnItem[];
  hsnSummary: Gstr1HsnItem[];
  itemSummary?: Gstr1HsnItem[];
  docs?: Gstr1DocIssuedItem[];
  validationWarnings?: Gstr1ValidationWarning[];
}

export interface Gstr2B2bItem {
  txnId?: number;
  txnType?: number;
  supplierGstin: string;
  supplierName: string;
  billNumber: string;
  billDate: string;
  billValue: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  itcEligibility: 'ELIGIBLE' | 'INELIGIBLE';
}

export interface GSTR2Report {
  startDate: string;
  endDate: string;
  summary: {
    totalBills: number;
    totalTaxableValue: number;
    totalIgst: number;
    totalCgst: number;
    totalSgst: number;
    totalCess: number;
    totalTax: number;
    totalBillValue: number;
    totalEligibleItc: number;
    totalIneligibleItc: number;
  };
  b2bPurchases: Gstr2B2bItem[];
}

export interface GSTR3BSummary {
  startDate: string;
  endDate: string;
  table31_outwardSupplies: {
    taxableOutward: { taxableValue: number; igst: number; cgst: number; sgst: number; cess: number };
    zeroRated: { taxableValue: number; igst: number; cess: number };
    nilRatedExempt: { taxableValue: number };
    inwardRcm: { taxableValue: number; igst: number; cgst: number; sgst: number; cess: number };
  };
  table4_eligibleItc: {
    itcAvailable: {
      allOtherItc: { igst: number; cgst: number; sgst: number; cess: number };
      inwardRcmItc: { igst: number; cgst: number; sgst: number; cess: number };
    };
    itcReversedOrBlocked: { igst: number; cgst: number; sgst: number; cess: number };
    netItcAvailable: { igst: number; cgst: number; sgst: number; cess: number };
  };
  table61_paymentOfTax: {
    totalTaxPayable: { igst: number; cgst: number; sgst: number; cess: number };
    paidThroughItc: { igst: number; cgst: number; sgst: number; cess: number };
    taxPayableInCash: { igst: number; cgst: number; sgst: number; cess: number };
  };
}

export interface GSTR4Summary {
  startDate: string;
  endDate: string;
  outwardTurnover: number;
  exemptTurnover: number;
  taxableTurnover: number;
  compositionTaxRate: number;
  compositionTaxPayable: {
    cgst: number;
    sgst: number;
    total: number;
  };
  inwardRcm: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
  };
  totalCashPayable: {
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    total: number;
  };
  inwardB2bPurchases: GSTR2Report;
}

export interface EWayBillPayload {
  supplyType: string;
  subSupplyType: string;
  docType: string;
  docNo: string;
  docDate: string;
  fromGstin: string;
  fromTrdName: string;
  fromAddr1: string;
  fromPlace: string;
  fromPincode: number;
  fromStateCode: number;
  toGstin: string;
  toTrdName: string;
  toAddr1: string;
  toPlace: string;
  toPincode: number;
  toStateCode: number;
  totalValue: number;
  cgstValue: number;
  sgstValue: number;
  igstValue: number;
  cessValue: number;
  totInvValue: number;
  transporterId?: string;
  transporterName?: string;
  transDocNo?: string;
  transMode?: string;
  distance: number;
  transDocDate?: string;
  vehicleNo?: string;
  itemList: {
    itemNo: number;
    productName: string;
    productDesc: string;
    hsnCode: number;
    quantity: number;
    qtyUnit: string;
    taxableAmount: number;
    cgstRate: number;
    sgstRate: number;
    igstRate: number;
    cessRate: number;
  }[];
}

export interface EInvoicePayload {
  Version: string;
  TranDtls: {
    TaxSch: string;
    SupTyp: string;
    RegRev?: string;
    EcmGstin?: string | null;
    IgstOnIntra?: string;
  };
  DocDtls: {
    Typ: string;
    No: string;
    Dt: string;
  };
  SellerDtls: {
    Gstin: string;
    LglNm: string;
    TrdNm: string;
    Addr1: string;
    Loc: string;
    Pin: number;
    Stcd: string;
  };
  BuyerDtls: {
    Gstin: string;
    LglNm: string;
    TrdNm: string;
    Pos: string;
    Addr1: string;
    Loc: string;
    Pin: number;
    Stcd: string;
  };
  ValDtls: {
    AssVal: number;
    CgstVal: number;
    SgstVal: number;
    IgstVal: number;
    CesVal: number;
    RndOffAmt: number;
    TotInvVal: number;
  };
  ItemList: {
    SlNo: string;
    PrdDesc: string;
    IsServc: string;
    HsnCd: string;
    Qty: number;
    Unit: string;
    UnitPrice: number;
    TotAmt: number;
    Discount: number;
    AssAmt: number;
    GstRt: number;
    IgstAmt: number;
    CgstAmt: number;
    SgstAmt: number;
    CesAmt: number;
    TotItemVal: number;
  }[];
}

// -------------------------------------------------------------
// 3. INVENTORY & PARTY REPORTS
// -------------------------------------------------------------

export interface StockSummaryItem {
  item_id: number;
  item_name: string;
  item_hsn: string;
  category_id?: number;
  category_name?: string;
  unit_name: string;
  opening_qty: number;
  inward_qty: number;
  outward_qty: number;
  closing_qty: number;
  purchase_price: number;
  stock_value: number;
  is_low_stock: boolean;
  min_stock_alert: number;
}

export interface ItemStockMovement {
  date: string;
  voucher_type: string;
  voucher_number: string;
  party_name: string;
  in_qty: number;
  out_qty: number;
  running_qty: number;
}

export interface ItemStockDetailLedger {
  item_id: number;
  item_name: string;
  openingStock: number;
  closingStock: number;
  movements: ItemStockMovement[];
}

export interface PartyStatementItem {
  txn_id?: number;
  txn_type?: number;
  date: string;
  voucher_type: string;
  voucher_number: string;
  description: string;
  debit: number;
  credit: number;
  running_balance: number;
}

export interface PartyStatement {
  party_id: number;
  party_name: string;
  party_gstin: string;
  party_phone: string;
  opening_balance: number;
  closing_balance: number;
  transactions: PartyStatementItem[];
}

export interface AgingPartyItem {
  party_id: number;
  party_name: string;
  phone: string;
  current: number;
  bucket_1_30: number;
  bucket_31_60: number;
  bucket_61_90: number;
  bucket_90_plus: number;
  total_due: number;
}

export interface PartyAgingReport {
  type: 'RECEIVABLE' | 'PAYABLE';
  asOfDate: string;
  summary: {
    current: number;
    bucket_1_30: number;
    bucket_31_60: number;
    bucket_61_90: number;
    bucket_90_plus: number;
    total: number;
  };
  parties: AgingPartyItem[];
}

// -------------------------------------------------------------
// 4. EXECUTIVE DASHBOARD METRICS & SALES GRAPH
// -------------------------------------------------------------

export type SalesGraphPeriod =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'half_year'
  | 'this_year'
  | 'this_fiscal_year';

export type AnalyticsDrilldownView =
  | 'item-performance'
  | 'top-performing'
  | 'most-profitable'
  | 'slow-moving'
  | 'top-customers'
  | 'inactive-customers'
  | 'receivables-ledger'
  | 'purchased-items'
  | 'top-purchased'
  | 'highest-spend'
  | 'low-stock-alert'
  | 'top-suppliers'
  | 'inactive-suppliers'
  | 'payables-ledger';

export interface AnalyticsDrilldownRequest {
  view: AnalyticsDrilldownView;
  mode: 'sales' | 'purchase';
  startDate: string;
  endDate: string;
  search?: string;
  category?: string;
  minMargin?: number;
  maxQty?: number;
  inactiveDays?: string; // 'all' | '30' | '60' | '90' | 'never'
  agingBucket?: string; // 'all' | '0-30' | '31-60' | '61-90' | '90+'
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface AnalyticsDrilldownResult {
  view: AnalyticsDrilldownView;
  mode: 'sales' | 'purchase';
  rows: Record<string, any>[];
  totalCount: number;
  categories: string[];
  kpis: {
    label: string;
    value: string | number;
    subtext?: string;
    tone?: 'blue' | 'emerald' | 'amber' | 'rose' | 'purple' | 'slate';
  }[];
}

export interface SalesGraphBucket {
  key: string;       // ISO date '2026-11-28' or month '2026-11'
  label: string;     // Display tick e.g. '28 Nov' or 'Nov'
  revenue: number;   // Exact sum from kb_transactions
  invoiceCount: number;
}

export interface SalesGraphResponse {
  period: SalesGraphPeriod;
  periodLabel: string;
  totalRevenue: number;
  previousPeriodRevenue: number;
  growthPercent: number; // e.g. +3694 or -66
  comparisonText: string; // e.g. '3694% more than last month'
  buckets: SalesGraphBucket[];
  breakdownByParty: { name: string; value: number }[];
  breakdownByPayment: { name: string; value: number }[];
}

export interface DashboardMetrics {
  totalSales: number;
  salesInvoicesCount?: number;
  totalPurchases: number;
  purchaseBillsCount?: number;
  totalExpenses?: number;
  expensesCount?: number;
  totalSaleReturns?: number;
  totalPurchaseReturns?: number;
  receivables: number;
  payables: number;
  partyCountReceivable?: number;
  partyCountPayable?: number;
  cashInHand: number;
  bankBalances: number;
  stockValue?: number;
  openSaleOrdersCount?: number;
  openSaleOrdersValue?: number;
  openChallansCount?: number;
  openChallansValue?: number;
  openEstimatesCount?: number;
  openEstimatesValue?: number;
  openPurchaseOrdersCount?: number;
  openPurchaseOrdersValue?: number;
  outputGstTotal?: number;
  inputGstTotal?: number;
  netGstPayable?: number;
  totalPaymentIn?: number;
  totalPaymentOut?: number;
  netCashFlow?: number;
  estimatedNetProfit?: number;
  estimatedMarginPercent?: number;
  todaySales?: number;
  todayInvoicesCount?: number;
  pendingChequesCount?: number;
  pendingChequesValue?: number;
  activeCustomersCount?: number;
  activeSuppliersCount?: number;
  onlineOrdersCount?: number;
  onlineOrdersRevenue?: number;
  onlineOrdersPendingCount?: number;
  onlineOrdersCompletedCount?: number;
  negativeStockCount?: number;
  negativePartyBalanceCount?: number;
  salesGrowthPercentage?: number;
  bankAccountsList?: {
    account_id: number;
    account_display_name: string;
    current_balance: number;
    bank_name?: string;
  }[];
  monthlyTrend: {
    month: string;
    sales: number;
    purchases: number;
  }[];
  lowStockItems: {
    item_id: number;
    item_name: string;
    stock: number;
    min_stock_alert: number;
    unit_name: string;
  }[];
  recentTransactions: {
    txn_id: number;
    txn_date: string;
    txn_type: number;
    voucher_name: string;
    ref_number: string;
    party_name: string;
    amount: number;
    status: number;
  }[];
}

// -------------------------------------------------------------
// 5. DEEP BUSINESS ANALYTICS & EXECUTIVE INTELLIGENCE
// -------------------------------------------------------------

export interface DeepBusinessAnalytics {
  mode?: 'sales' | 'purchase';
  startDate: string;
  endDate: string;
  annualKPIs: {
    salesThisYear: number;
    costThisYear: number;
    profitsThisYear: number;
    marginPercentThisYear: number;
    averageOrderValue: number;
    totalInvoices: number;
  };
  periodKPIs: {
    sales: number;
    cost: number;
    profits: number;
    marginPercent: number;
    invoiceCount: number;
    averageOrderValue: number;
    growthPercent: number;
    comparisonText: string;
  };
  trendBuckets: {
    key: string;
    label: string;
    sales: number;
    cost: number;
    profit: number;
    invoiceCount: number;
  }[];
  salesByProduct: {
    name: string;
    category: string;
    value: number;
    percentage: number;
  }[];
  topPerformingItems: {
    itemId: number;
    itemName: string;
    categoryName: string;
    qtySold: number;
    revenue: number;
    profit: number;
  }[];
  mostProfitableItems: {
    itemId: number;
    itemName: string;
    revenue: number;
    cost: number;
    profit: number;
    marginPercent: number;
  }[];
  slowMovingItems: {
    itemId: number;
    itemName: string;
    categoryName: string;
    currentStock: number;
    stockValue: number;
    qtySoldInPeriod: number;
  }[];
  topCustomers: {
    partyId: number;
    partyName: string;
    phone: string;
    totalSales: number;
    invoiceCount: number;
    receivableBalance: number;
  }[];
  inactiveCustomers: {
    partyId: number;
    partyName: string;
    phone: string;
    lastTxnDate: string;
    receivableBalance: number;
  }[];
  receivablesByCustomer: {
    partyId: number;
    partyName: string;
    phone: string;
    receivableBalance: number;
    pendingInvoicesCount: number;
  }[];
}

// -------------------------------------------------------------
// 6. CONTEXT-AWARE PAGE ANALYTICS ENGINE
// -------------------------------------------------------------

export type AnalyticsModuleId =
  | 'REVENUE_ANALYSIS'
  | 'COGS_ANALYSIS'
  | 'GROSS_PROFIT_ANALYSIS'
  | 'INVOICES_AOV_ANALYSIS'
  | 'SALE_INVOICES'
  | 'POS_BILLS'
  | 'ESTIMATES'
  | 'PROFORMA'
  | 'SALE_ORDERS'
  | 'DELIVERY_CHALLANS'
  | 'CREDIT_NOTES'
  | 'PURCHASES'
  | 'PURCHASE_ORDERS'
  | 'DEBIT_NOTES'
  | 'PAYMENT_IN'
  | 'PAYMENT_OUT'
  | 'EXPENSES'
  | 'ONLINE_ORDERS'
  | 'ONLINE_CATALOG'
  | 'PARTIES'
  | 'RECEIVABLES'
  | 'PAYABLES'
  | 'ITEMS'
  | 'LOW_STOCK'
  | 'WAREHOUSES'
  | 'BATCH_SERIAL'
  | 'MANUFACTURING'
  | 'BANKING'
  | 'CASH_IN_HAND'
  | 'CHEQUES'
  | 'LOANS'
  | 'FIXED_ASSETS'
  | 'ACCOUNTING'
  | 'BROADCASTING'
  | 'COMPANY_REVENUE'
  | 'COMPANY_PROFIT'
  | 'COMPANY_AR_AP'
  | 'COMPANY_LIQUIDITY'
  | 'COMPANY_GST'
  | 'COMPANY_PAYMENT_MIX'
  | 'COMPANY_TOP_CUSTOMERS'
  | 'COMPANY_TOP_PRODUCTS'
  | 'COMPANY_SALES_DYNAMICS'
  | 'COMPANY_DEAD_STOCK'
  | 'COMPANY_CUSTOMER_RFM'
  | 'COMPANY_AGEING'
  | 'COMPANY_CASHFLOW';

export interface ContextAnalyticsKpi {
  label: string;
  value: string;
  subLabel: string;
  growthPercent?: number;
  tone?: 'primary' | 'emerald' | 'rose' | 'amber' | 'violet' | 'slate';
}

export interface ContextAnalyticsResult {
  module: AnalyticsModuleId;
  title: string;
  subtitle: string;
  startDate: string;
  endDate: string;
  kpis: [ContextAnalyticsKpi, ContextAnalyticsKpi, ContextAnalyticsKpi, ContextAnalyticsKpi];
  trendTitle: string;
  trendSeries: Array<{
    key: string;
    label: string;
    value: number;
    secondaryValue?: number;
    count?: number;
  }>;
  distributionTitle: string;
  distribution: Array<{
    name: string;
    subLabel?: string;
    value: number;
    percentage?: number;
  }>;
  tableTitle: string;
  columns: Array<{
    key: string;
    label: string;
    align?: 'left' | 'right';
    isCurrency?: boolean;
    isMono?: boolean;
  }>;
  rows: Array<Record<string, any>>;
}
