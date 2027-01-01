import { SQLiteConnection } from '../connection';
import { resolveDisplayPaymentMode } from '../accounting-metrics';
import { LedgerRepository } from './ledger.repo';
import { BankingRepository } from './banking.repo';
import {
  REPORT_CATALOG,
  ReportColumnDef,
  ReportFilterParams,
  ReportKpiItem,
  ReportQueryResult,
  ReportType,
} from '../../../src/types/reports';
import {
  TXN_TYPE_BANK_TO_BANK,
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_EXPENSE,
  TXN_TYPE_PAYMENT_IN,
  TXN_TYPE_PAYMENT_OUT,
  TXN_TYPE_POS_SALE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../../src/types/transaction';

const round2 = (n: any): number => Math.round((Number(n) || 0) * 100) / 100;
const inr = (n: number): string =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function cleanYMD(val?: string): string | null {
  if (!val || typeof val !== 'string') return null;
  const m = val.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function todayLocalYMD(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeReportDates(params?: ReportFilterParams): {
  sDate: string;
  eDate: string;
  isAllTime: boolean;
} {
  if (params?.isAllTime) {
    return { sDate: '1970-01-01', eDate: '2099-12-31', isAllTime: true };
  }
  const s = cleanYMD(params?.startDate) || '1970-01-01';
  const e = cleanYMD(params?.endDate) || '2099-12-31';
  return { sDate: s, eDate: e, isAllTime: false };
}

const TXN_TYPE_NAMES: Record<number, string> = {
  [TXN_TYPE_SALE_INVOICE]: 'Sale Invoice',
  [TXN_TYPE_POS_SALE]: 'POS Sale',
  [TXN_TYPE_PURCHASE_BILL]: 'Purchase Bill',
  [TXN_TYPE_PAYMENT_IN]: 'Payment-In',
  [TXN_TYPE_PAYMENT_OUT]: 'Payment-Out',
  [TXN_TYPE_EXPENSE]: 'Expense',
  [TXN_TYPE_SALE_RETURN]: 'Credit Note (Sale Return)',
  [TXN_TYPE_PURCHASE_RETURN]: 'Debit Note (Pur. Return)',
  [TXN_TYPE_SALE_ORDER]: 'Sale Order',
  [TXN_TYPE_BANK_TO_BANK]: 'Contra Transfer',
  [TXN_TYPE_ESTIMATE]: 'Estimate / Quotation',
  [TXN_TYPE_PURCHASE_ORDER]: 'Purchase Order',
  [TXN_TYPE_DELIVERY_CHALLAN]: 'Delivery Challan',
  [TXN_TYPE_PROFORMA_INVOICE]: 'Proforma Invoice',
  19: 'Cash Add',
  20: 'Cash Reduce',
};

const VOUCHER_FILTER_MAP: Record<string, number[]> = {
  SALE: [TXN_TYPE_SALE_INVOICE, TXN_TYPE_POS_SALE],
  PURCHASE: [TXN_TYPE_PURCHASE_BILL],
  PAYMENT_IN: [TXN_TYPE_PAYMENT_IN],
  PAYMENT_OUT: [TXN_TYPE_PAYMENT_OUT],
  EXPENSE: [TXN_TYPE_EXPENSE],
  CREDIT_NOTE: [TXN_TYPE_SALE_RETURN],
  DEBIT_NOTE: [TXN_TYPE_PURCHASE_RETURN],
  SALE_ORDER: [TXN_TYPE_SALE_ORDER],
  PURCHASE_ORDER: [TXN_TYPE_PURCHASE_ORDER],
  ESTIMATE: [TXN_TYPE_ESTIMATE, TXN_TYPE_PROFORMA_INVOICE],
  DELIVERY_CHALLAN: [TXN_TYPE_DELIVERY_CHALLAN],
  CONTRA: [TXN_TYPE_BANK_TO_BANK],
  CASH_ADJ: [19, 20],
};

function computeTotals(columns: ReportColumnDef[], rows: Record<string, any>[], labelColKey?: string): Record<string, any> | undefined {
  if (rows.length === 0) return undefined;
  const totals: Record<string, any> = {};
  for (const col of columns) {
    if (col.sumInTotal) {
      totals[col.key] = round2(rows.reduce((sum, r) => sum + (Number(r[col.key]) || 0), 0));
    } else {
      totals[col.key] = '';
    }
  }
  const firstKey = labelColKey || columns[0]?.key;
  if (firstKey && !totals[firstKey]) {
    totals[firstKey] = `TOTAL (${rows.length})`;
  }
  return totals;
}

function getStatusLabel(status: number, balance: number, dueDate?: string, refDate?: string): string {
  if (status === 4) return 'Cancelled';
  if (balance <= 0.01 || status === 3) return 'Paid';
  if (dueDate && refDate && dueDate < refDate && balance > 0.01) {
    const d1 = new Date(refDate).getTime();
    const d2 = new Date(dueDate).getTime();
    const days = Math.max(1, Math.floor((d1 - d2) / 86400000));
    return `Overdue (${days}d)`;
  }
  if (status === 2) return 'Partial';
  return 'Unpaid';
}

function getCatalogMeta(reportId: ReportType) {
  for (const g of REPORT_CATALOG) {
    const found = g.items.find((i) => i.id === reportId);
    if (found) return found;
  }
  return undefined;
}

export class ReportsSuiteBuilder {
  constructor(private conn: SQLiteConnection) {}

  public run(reportId: ReportType, params: ReportFilterParams = {}): ReportQueryResult {
    const { sDate, eDate, isAllTime } = normalizeReportDates(params);
    const subtitleDate = isAllTime ? 'All Time' : `${sDate} to ${eDate}`;
    const refToday = todayLocalYMD();

    switch (reportId) {
      // ============================================================
      // 1. TRANSACTION REPORTS
      // ============================================================
      case 'sale_register':
        return this.queryTransactionRegister({
          reportId,
          title: 'Sale Register',
          subtitle: `Sale Invoices & POS Bills (${subtitleDate})`,
          sDate,
          eDate,
          isAllTime,
          refToday,
          txnTypes: [TXN_TYPE_SALE_INVOICE, TXN_TYPE_POS_SALE],
          params,
          partyLabel: 'Customer',
          amountPaidLabel: 'Received',
        });

      case 'purchase_register':
        return this.queryTransactionRegister({
          reportId,
          title: 'Purchase Register',
          subtitle: `Supplier Purchase Bills & ITC (${subtitleDate})`,
          sDate,
          eDate,
          isAllTime,
          refToday,
          txnTypes: [TXN_TYPE_PURCHASE_BILL],
          params,
          partyLabel: 'Supplier',
          amountPaidLabel: 'Paid',
          isPurchase: true,
        });

      case 'day_book':
        return this.queryDayBook(sDate, eDate, isAllTime, params);

      case 'all_transactions':
        return this.queryAllTransactions(sDate, eDate, isAllTime, refToday, params);

      case 'bill_wise_profit':
        return this.queryBillWiseProfit(sDate, eDate, isAllTime);

      case 'receivables_aging':
        return this.queryAging('RECEIVABLE', eDate, isAllTime);

      case 'payables_aging':
        return this.queryAging('PAYABLE', eDate, isAllTime);

      case 'trial_balance':
        return this.queryTrialBalance(sDate, eDate, isAllTime);

      // ============================================================
      // 2. PARTY REPORTS
      // ============================================================
      case 'party_statement':
        return this.queryPartyStatementReport(params.partyId, sDate, eDate, isAllTime);

      case 'party_wise_pnl':
        return this.queryPartyWisePnl(sDate, eDate, isAllTime);

      case 'all_parties_ledger':
        return this.queryAllPartiesSummary(sDate, eDate, isAllTime);

      case 'party_report_by_item':
        return this.queryPartyItemMatrix('PARTY_FIRST', sDate, eDate, isAllTime);

      case 'sale_purchase_by_party':
        return this.querySalePurchaseByParty(sDate, eDate, isAllTime);

      case 'sale_purchase_by_party_group':
        return this.querySalePurchaseByPartyGroup(sDate, eDate, isAllTime);

      // ============================================================
      // 3. GST & STATUTORY REPORTS
      // ============================================================
      case 'gstr9':
        return this.queryGstr9Annual(sDate, eDate, isAllTime);

      case 'hsn_summary':
        return this.queryHsnSacSummary(sDate, eDate, isAllTime, 'HSN');

      case 'sac_report':
        return this.queryHsnSacSummary(sDate, eDate, isAllTime, 'SAC');

      case 'eway_bill':
        return this.queryEWayAndEInvoiceRegister(sDate, eDate, isAllTime);

      // ============================================================
      // 4. ITEM & MULTI-WAREHOUSE STOCK REPORTS
      // ============================================================
      case 'stock_summary':
        return this.queryStockSummary(sDate, eDate, isAllTime, params.categoryId);

      case 'warehouse_stock':
        return this.queryWarehouseStock(sDate, eDate, isAllTime, params.storeId);

      case 'item_report_by_party':
        return this.queryPartyItemMatrix('ITEM_FIRST', sDate, eDate, isAllTime);

      case 'item_wise_pnl':
        return this.queryItemWisePnl(sDate, eDate, isAllTime);

      case 'item_category_pnl':
        return this.queryItemCategoryPnl(sDate, eDate, isAllTime);

      case 'low_stock':
        return this.queryLowStock(sDate, eDate, isAllTime);

      case 'stock_detail_movement':
        return this.queryStockDetailMovement(sDate, eDate, isAllTime);

      case 'stock_ledger':
        return this.queryItemStockCard(params.itemId, sDate, eDate, isAllTime);

      case 'sale_purchase_by_category':
        return this.querySalePurchaseByCategory(sDate, eDate, isAllTime);

      case 'stock_summary_by_category':
        return this.queryStockSummaryByCategory(sDate, eDate, isAllTime);

      case 'item_discount_report':
        return this.queryItemDiscountReport(sDate, eDate, isAllTime);

      case 'batch_expiry_report':
        return this.queryBatchExpiryReport(sDate, eDate, isAllTime);

      // ============================================================
      // 5. BUSINESS STATUS & BANKING
      // ============================================================
      case 'bank_statement':
        return this.queryAccountStatementReport(params.bankAccountId, sDate, eDate, isAllTime, false);

      case 'cash_in_hand_statement':
        return this.queryAccountStatementReport(1, sDate, eDate, isAllTime, true);

      case 'discount_report':
        return this.queryDiscountReport(sDate, eDate, isAllTime);

      case 'cheques_pdc_register':
        return this.queryChequesRegister(sDate, eDate, isAllTime);

      // ============================================================
      // 6. TAXES (GST, TDS & TCS)
      // ============================================================
      case 'gst_tax_summary':
        return this.queryGstTaxSummary(sDate, eDate, isAllTime);

      case 'gst_rate_report':
        return this.queryGstRateReport(sDate, eDate, isAllTime);

      case 'tds_payable':
        return this.queryTdsTcsReport('TDS_PAYABLE', sDate, eDate, isAllTime);

      case 'tds_receivable':
        return this.queryTdsTcsReport('TDS_RECEIVABLE', sDate, eDate, isAllTime);

      case 'tcs_form_27eq':
        return this.queryTdsTcsReport('TCS_27EQ', sDate, eDate, isAllTime);

      // ============================================================
      // 7. EXPENSE REPORTS
      // ============================================================
      case 'expense_register':
        return this.queryExpenseRegister(sDate, eDate, isAllTime);

      case 'expense_category':
        return this.queryExpenseCategorySummary(sDate, eDate, isAllTime);

      case 'expense_item_report':
        return this.queryExpenseItemReport(sDate, eDate, isAllTime);

      // ============================================================
      // 8. ORDER & CHALLAN REPORTS
      // ============================================================
      case 'sale_orders_summary':
        return this.queryOrderOrChallanSummary('SALE_ORDER', sDate, eDate, isAllTime, refToday, params);

      case 'sale_order_items':
        return this.querySaleOrderItems(sDate, eDate, isAllTime);

      case 'purchase_orders_summary':
        return this.queryOrderOrChallanSummary('PURCHASE_ORDER', sDate, eDate, isAllTime, refToday, params);

      case 'delivery_challans_summary':
        return this.queryOrderOrChallanSummary('CHALLAN', sDate, eDate, isAllTime, refToday, params);

      // ============================================================
      // 9. LOAN, ASSET & AUDIT REPORTS
      // ============================================================
      case 'loan_accounts':
        return this.queryLoanAccounts(sDate, eDate, isAllTime);

      case 'fixed_assets':
        return this.queryFixedAssets(sDate, eDate, isAllTime);

      case 'recycle_bin':
        return this.queryRecycleBin(sDate, eDate, isAllTime);

      case 'audit_log':
        return this.queryAuditLog(sDate, eDate, isAllTime);

      default: {
        const meta = getCatalogMeta(reportId);
        return {
          reportId,
          title: meta?.label || String(reportId),
          subtitle: subtitleDate,
          dateRange: { startDate: sDate, endDate: eDate, isAllTime },
          kpis: [],
          columns: [],
          rows: [],
        };
      }
    }
  }

  // ------------------------------------------------------------------
  // QUERIES: 1. TRANSACTION REPORTS
  // ------------------------------------------------------------------

  private queryTransactionRegister(opts: {
    reportId: ReportType;
    title: string;
    subtitle: string;
    sDate: string;
    eDate: string;
    isAllTime: boolean;
    refToday: string;
    txnTypes: number[];
    params: ReportFilterParams;
    partyLabel: string;
    amountPaidLabel: string;
    isPurchase?: boolean;
  }): ReportQueryResult {
    const placeholders = opts.txnTypes.map(() => '?').join(',');
    const where: string[] = [
      `t.txn_type IN (${placeholders})`,
      't.txn_status != 4',
      'COALESCE(t.is_deleted, 0) = 0',
      'DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)',
    ];
    const args: any[] = [...opts.txnTypes, opts.sDate, opts.eDate];

    if (opts.params.paymentMode && opts.params.paymentMode !== 'ALL') {
      where.push(`COALESCE(pt.payment_type_name, 'Cash') = ?`);
      args.push(opts.params.paymentMode);
    }

    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as txn_date,
          SUBSTR(COALESCE(t.txn_due_date, ''), 1, 10) as due_date,
          COALESCE(t.txn_ref_number_char, 'TXN-' || t.txn_id) as ref_no,
          COALESCE(t.supplier_invoice_number, '') as supplier_bill_no,
          COALESCE(n.full_name, '${opts.isPurchase ? 'Cash Supplier' : 'Cash Customer'}') as party_name,
          COALESCE(n.name_gstin_number, '') as party_gstin,
          COALESCE(pt.payment_type_name, 'Cash') as payment_mode,
          COALESCE(t.txn_itc_applicable, 1) as itc_eligible,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as total_amount,
          COALESCE(t.txn_tax_amount, 0.0) as tax_amount,
          COALESCE(t.txn_cgst_amount, 0.0) as cgst_amount,
          COALESCE(t.txn_sgst_amount, 0.0) as sgst_amount,
          COALESCE(t.txn_igst_amount, 0.0) as igst_amount,
          COALESCE(t.txn_cash_amount, 0.0) as cash_amount,
          COALESCE(t.txn_balance_amount, 0.0) as balance_amount,
          t.txn_status
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_paymentTypes pt ON t.txn_payment_type_id = pt.payment_type_id
        WHERE ${where.join(' AND ')}
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC
      `)
      .all(...args) as any[];

    let rows = raw.map((r) => {
      const total = round2(r.total_amount);
      const tax = round2(r.tax_amount);
      let cgst = round2(r.cgst_amount);
      let sgst = round2(r.sgst_amount);
      const igst = round2(r.igst_amount);
      if (tax > 0 && cgst === 0 && sgst === 0 && igst === 0) {
        cgst = round2(tax / 2);
        sgst = round2(tax - cgst);
      }
      const taxable = round2(total - tax);
      const statusText = getStatusLabel(r.txn_status, r.balance_amount, r.due_date, opts.refToday);

      return {
        txnId: r.txn_id,
        txnType: r.txn_type,
        date: r.txn_date,
        refNo: r.ref_no,
        voucherType: r.txn_type === TXN_TYPE_POS_SALE ? 'POS Bill' : TXN_TYPE_NAMES[r.txn_type] || 'Voucher',
        partyName: r.party_name,
        partyGstin: r.party_gstin || 'Unregistered',
        supplierBillNo: r.supplier_bill_no || '—',
        itcStatus: Number(r.itc_eligible) === 1 ? 'Eligible' : 'Ineligible',
        paymentMode: resolveDisplayPaymentMode(r.cash_amount, r.balance_amount, r.payment_mode),
        taxable,
        cgst,
        sgst,
        igst,
        tax,
        total,
        settled: Math.max(round2(r.cash_amount), Math.max(0, round2(total - Math.max(0, round2(r.balance_amount))))),
        balance: round2(r.balance_amount),
        status: statusText,
      };
    });

    if (opts.params.status && opts.params.status !== 'ALL') {
      const st = opts.params.status.toUpperCase();
      rows = rows.filter((r) => {
        const up = r.status.toUpperCase();
        if (st === 'OVERDUE') return up.startsWith('OVERDUE');
        return up === st;
      });
    }

    const totalTurnover = round2(rows.reduce((s, r) => s + r.total, 0));
    const totalTaxable = round2(rows.reduce((s, r) => s + r.taxable, 0));
    const totalTax = round2(rows.reduce((s, r) => s + r.tax, 0));
    const totalBalance = round2(rows.reduce((s, r) => s + r.balance, 0));

    const columns: ReportColumnDef[] = opts.isPurchase
      ? [
          { key: 'date', label: 'Date', format: 'date', sortable: true },
          { key: 'refNo', label: 'Bill / Inv #', sortable: true },
          { key: 'partyName', label: opts.partyLabel, sortable: true },
          { key: 'partyGstin', label: 'GSTIN', sortable: true },
          { key: 'paymentMode', label: 'Mode', sortable: true },
          { key: 'taxable', label: 'Taxable (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'cgst', label: 'CGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'sgst', label: 'SGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'igst', label: 'IGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'total', label: 'Total (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'settled', label: `${opts.amountPaidLabel} (₹)`, align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'balance', label: 'Balance (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
        ]
      : [
          { key: 'date', label: 'Date', format: 'date', sortable: true },
          { key: 'refNo', label: 'Invoice #', sortable: true },
          { key: 'voucherType', label: 'Type', format: 'badge', sortable: true },
          { key: 'partyName', label: opts.partyLabel, sortable: true },
          { key: 'paymentMode', label: 'Mode', sortable: true },
          { key: 'taxable', label: 'Taxable (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'cgst', label: 'CGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'sgst', label: 'SGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'igst', label: 'IGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'total', label: 'Total (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'settled', label: `${opts.amountPaidLabel} (₹)`, align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'balance', label: 'Balance (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
        ];

    return {
      reportId: opts.reportId,
      title: opts.title,
      subtitle: opts.subtitle,
      dateRange: { startDate: opts.sDate, endDate: opts.eDate, isAllTime: opts.isAllTime },
      kpis: [
        { label: 'Bills / Invoices', value: String(rows.length), tone: 'blue' },
        { label: 'Taxable Value', value: inr(totalTaxable), tone: 'neutral' },
        { label: opts.isPurchase ? 'Input GST (ITC)' : 'Output GST', value: inr(totalTax), tone: 'amber' },
        { label: opts.isPurchase ? 'Total Purchase / Due' : 'Total Turnover / Due', value: `${inr(totalTurnover)} (${inr(totalBalance)} due)`, tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryDayBook(
    sDate: string,
    eDate: string,
    isAllTime: boolean,
    params: ReportFilterParams
  ): ReportQueryResult {
    const isExplicitVoucherFilter = Boolean(params.voucherType && params.voucherType !== 'ALL');
    const isJvOnlyFilter = params.voucherType === 'JV';
    const typeFilterSql = isJvOnlyFilter
      ? 'AND 1 = 0'
      : isExplicitVoucherFilter && VOUCHER_FILTER_MAP[params.voucherType!]
        ? `AND t.txn_type IN (${VOUCHER_FILTER_MAP[params.voucherType!].join(',')})`
        : 'AND t.txn_type IN (1, 101, 2, 3, 4, 7, 19, 20, 21, 23, 25)';

    const txnRows = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as entry_date,
          COALESCE(t.txn_ref_number_char, 'TXN-' || t.txn_id) as voucher_number,
          CASE
            WHEN t.txn_type = 7 THEN COALESCE(ec.category_name, 'General Expense')
            ELSE COALESCE(n.full_name, 'Cash / Direct')
          END as party_name,
          COALESCE(b.account_name, b.account_display_name, 'Cash-in-Hand') as account_name,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as amount,
          COALESCE(t.txn_description, '') as notes
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_expense_categories ec ON t.expense_category_id = ec.category_id
        LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id
        WHERE t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ${typeFilterSql}
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows: Record<string, any>[] = txnRows.map((r) => {
      const tp = Number(r.txn_type);
      const amt = round2(r.amount);
      const isContra = tp === TXN_TYPE_BANK_TO_BANK;
      const isInflow =
        tp === TXN_TYPE_SALE_INVOICE ||
        tp === TXN_TYPE_POS_SALE ||
        tp === TXN_TYPE_PAYMENT_IN ||
        tp === TXN_TYPE_PURCHASE_RETURN ||
        tp === 19;
      return {
        txnId: r.txn_id,
        txnType: tp,
        date: r.entry_date,
        voucherNo: r.voucher_number,
        voucherType: TXN_TYPE_NAMES[tp] || 'Voucher',
        partyOrAccount: r.party_name,
        particulars: `${r.account_name}${r.notes ? ` • ${r.notes}` : ''}`,
        debitIn: isContra || isInflow ? amt : 0,
        creditOut: isContra || !isInflow ? amt : 0,
      };
    });

    // Include manual General Ledger Journal Entries (txn_id IS NULL, excluding system opening balance JVs)
    if (!params.voucherType || params.voucherType === 'ALL' || isJvOnlyFilter || params.voucherType === 'CONTRA') {
      const jvKindClause = params.voucherType === 'CONTRA' ? "AND e.voucher_type = 'CNTR'" : '';
      const jvRows = this.conn
        .prepare(`
          SELECT
            e.entry_id,
            SUBSTR(e.entry_date, 1, 10) as entry_date,
            e.entry_number,
            COALESCE(e.voucher_type, 'JV') as vkind,
            COALESCE(NULLIF(e.party_name, ''), 'General Ledger') as party_name,
            COALESCE(GROUP_CONCAT(DISTINCT a.account_name), 'Accounts') as particulars,
            COALESCE(SUM(l.debit_amount), 0.0) as d_amt,
            COALESCE(SUM(l.credit_amount), 0.0) as c_amt
          FROM journal_entries e
          LEFT JOIN journal_entry_lines l ON e.entry_id = l.entry_id AND COALESCE(l.is_deleted, 0) = 0
          LEFT JOIN chart_of_accounts a ON l.account_id = a.account_id AND COALESCE(a.is_deleted, 0) = 0
          WHERE e.txn_id IS NULL
            AND COALESCE(e.is_cancelled, 0) = 0
            AND COALESCE(e.is_deleted, 0) = 0
            AND COALESCE(e.entry_number, '') NOT LIKE 'OB-%'
            AND DATE(SUBSTR(e.entry_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
            ${jvKindClause}
          GROUP BY e.entry_id
          ORDER BY DATE(SUBSTR(e.entry_date, 1, 10)) DESC, e.entry_id DESC
        `)
        .all(sDate, eDate) as any[];

      for (const j of jvRows) {
        rows.push({
          entryId: j.entry_id,
          date: j.entry_date,
          voucherNo: j.entry_number,
          voucherType: `Accounting (${j.vkind})`,
          partyOrAccount: j.party_name,
          particulars: j.particulars,
          debitIn: round2(j.d_amt),
          creditOut: round2(j.c_amt),
        });
      }
    }

    rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const totalIn = round2(rows.reduce((s, r) => s + (r.debitIn || 0), 0));
    const totalOut = round2(rows.reduce((s, r) => s + (r.creditOut || 0), 0));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'voucherNo', label: 'Voucher #', sortable: true },
      { key: 'voucherType', label: 'Voucher Type', format: 'badge', sortable: true },
      { key: 'partyOrAccount', label: 'Party / Account', sortable: true },
      { key: 'particulars', label: 'Account & Narration', sortable: true },
      { key: 'debitIn', label: 'Debit / In (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'creditOut', label: 'Credit / Out (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'day_book',
      title: 'Day Book (Chronological Voucher Audit)',
      subtitle: `All Business & Journal Vouchers (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Total Vouchers', value: String(rows.length), tone: 'blue' },
        { label: 'Total Debit / Inflow', value: inr(totalIn), tone: 'emerald' },
        { label: 'Total Credit / Outflow', value: inr(totalOut), tone: 'rose' },
        { label: 'Net Day Movement', value: inr(round2(totalIn - totalOut)), tone: totalIn >= totalOut ? 'emerald' : 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryAllTransactions(
    sDate: string,
    eDate: string,
    isAllTime: boolean,
    refToday: string,
    params: ReportFilterParams
  ): ReportQueryResult {
    const where: string[] = [
      'COALESCE(t.is_deleted, 0) = 0',
      'DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)',
    ];
    const args: any[] = [sDate, eDate];

    if (params.status === 'CANCELLED') {
      where.push('t.txn_status = 4');
    } else {
      where.push('t.txn_status != 4');
    }

    if (params.voucherType && params.voucherType !== 'ALL' && VOUCHER_FILTER_MAP[params.voucherType]) {
      where.push(`t.txn_type IN (${VOUCHER_FILTER_MAP[params.voucherType].join(',')})`);
    }
    if (params.paymentMode && params.paymentMode !== 'ALL') {
      where.push(`COALESCE(pt.payment_type_name, 'Cash') = ?`);
      args.push(params.paymentMode);
    }

    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as txn_date,
          SUBSTR(COALESCE(t.txn_due_date, ''), 1, 10) as due_date,
          COALESCE(t.txn_ref_number_char, 'TXN-' || t.txn_id) as ref_no,
          CASE
            WHEN t.txn_type = 7 THEN COALESCE(ec.category_name, 'Expense')
            ELSE COALESCE(n.full_name, 'Walk-In / Cash')
          END as party_name,
          COALESCE(pt.payment_type_name, 'Cash') as payment_mode,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as total_amount,
          COALESCE(t.txn_tax_amount, 0.0) as tax_amount,
          COALESCE(t.txn_cash_amount, 0.0) as cash_amount,
          COALESCE(t.txn_balance_amount, 0.0) as balance_amount,
          t.txn_status
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_expense_categories ec ON t.expense_category_id = ec.category_id
        LEFT JOIN kb_paymentTypes pt ON t.txn_payment_type_id = pt.payment_type_id
        WHERE ${where.join(' AND ')}
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC
      `)
      .all(...args) as any[];

    let rows = raw.map((r) => {
      const total = round2(r.total_amount);
      const settled = round2(r.cash_amount);
      const balance = round2(r.balance_amount);
      const statusText = getStatusLabel(r.txn_status, balance, r.due_date, refToday);
      return {
        txnId: r.txn_id,
        txnType: r.txn_type,
        date: r.txn_date,
        refNo: r.ref_no,
        voucherType: TXN_TYPE_NAMES[r.txn_type] || 'Voucher',
        partyName: r.party_name,
        paymentMode: r.payment_mode,
        dueDate: r.due_date || '—',
        tax: round2(r.tax_amount),
        total,
        settled,
        balance,
        status: statusText,
      };
    });

    if (params.status && params.status !== 'ALL' && params.status !== 'CANCELLED') {
      const st = params.status.toUpperCase();
      rows = rows.filter((r) => {
        const up = r.status.toUpperCase();
        if (st === 'OVERDUE') return up.startsWith('OVERDUE');
        return up === st;
      });
    }

    const totalVolume = round2(rows.reduce((s, r) => s + r.total, 0));
    const totalSettled = round2(rows.reduce((s, r) => s + r.settled, 0));
    const totalBalance = round2(rows.reduce((s, r) => s + r.balance, 0));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'refNo', label: 'Ref #', sortable: true },
      { key: 'voucherType', label: 'Type', format: 'badge', sortable: true },
      { key: 'partyName', label: 'Party / Category', sortable: true },
      { key: 'paymentMode', label: 'Payment', sortable: true },
      { key: 'dueDate', label: 'Due Date', format: 'date', sortable: true },
      { key: 'total', label: 'Total (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'settled', label: 'Paid / Recd (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'balance', label: 'Balance (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'all_transactions',
      title: 'All Transactions Master Register',
      subtitle: `Filterable Register Across All Voucher Types (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Records Matched', value: String(rows.length), tone: 'blue' },
        { label: 'Gross Volume', value: inr(totalVolume), tone: 'neutral' },
        { label: 'Settled Amount', value: inr(totalSettled), tone: 'emerald' },
        { label: 'Open / Due Balance', value: inr(totalBalance), tone: totalBalance > 0 ? 'amber' : 'neutral' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryBillWiseProfit(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          COALESCE(t.txn_ref_number_char, 'INV-' || t.txn_id) as invoice_number,
          SUBSTR(t.txn_date, 1, 10) as invoice_date,
          COALESCE(n.full_name, 'Cash Customer') as customer_name,
          ((CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) - COALESCE(t.txn_tax_amount, 0)) as rev_ex_tax,
          COALESCE(SUM(l.quantity * COALESCE(i.item_purchase_unit_price, 0.0)), 0.0) as cogs
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_lineitems l ON l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY t.txn_id
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const rev = round2(r.rev_ex_tax);
      const cogs = round2(r.cogs);
      const profit = round2(rev - cogs);
      const margin = rev > 0 ? round2((profit / rev) * 100) : 0;
      return {
        txnId: r.txn_id,
        txnType: r.txn_type,
        date: r.invoice_date,
        invoiceNo: r.invoice_number,
        customerName: r.customer_name,
        revenue: rev,
        cogs,
        grossProfit: profit,
        marginPct: margin,
      };
    });

    const sumRev = round2(rows.reduce((s, r) => s + r.revenue, 0));
    const sumCogs = round2(rows.reduce((s, r) => s + r.cogs, 0));
    const sumProfit = round2(sumRev - sumCogs);
    const avgMargin = sumRev > 0 ? round2((sumProfit / sumRev) * 100) : 0;

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'invoiceNo', label: 'Invoice #', sortable: true },
      { key: 'customerName', label: 'Customer', sortable: true },
      { key: 'revenue', label: 'Revenue (Ex-Tax) (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'cogs', label: 'Item Cost / COGS (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'grossProfit', label: 'Gross Profit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'marginPct', label: 'Margin (%)', align: 'right', format: 'percent', sortable: true },
    ];

    return {
      reportId: 'bill_wise_profit',
      title: 'Bill-Wise Profit Analysis',
      subtitle: `Invoice Revenue vs Item Purchase Cost (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Invoices Analyzed', value: String(rows.length), tone: 'blue' },
        { label: 'Revenue (Ex-Tax)', value: inr(sumRev), tone: 'neutral' },
        { label: 'Total COGS', value: inr(sumCogs), tone: 'amber' },
        { label: 'Gross Profit / Margin', value: `${inr(sumProfit)} (${avgMargin}%)`, tone: sumProfit >= 0 ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryAging(direction: 'RECEIVABLE' | 'PAYABLE', eDate: string, isAllTime: boolean): ReportQueryResult {
    const asOf = isAllTime || eDate >= '2099-01-01' ? todayLocalYMD() : eDate;
    const txnTypeFilter = direction === 'RECEIVABLE' ? 't.txn_type IN (1, 101)' : 't.txn_type = 2';

    const unpaid = this.conn
      .prepare(`
        SELECT
          t.txn_name_id as party_id,
          COALESCE(n.full_name, 'Unknown Party') as party_name,
          COALESCE(n.phone_number, '') as phone,
          COALESCE(t.txn_balance_amount, 0.0) as balance_due,
          SUBSTR(COALESCE(NULLIF(t.txn_due_date, ''), t.txn_date), 1, 10) as due_date
        FROM kb_transactions t
        JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE ${txnTypeFilter} AND t.txn_status IN (1, 2) AND t.txn_balance_amount > 0.01
          AND COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(n.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) <= DATE(?)
        ORDER BY due_date ASC
      `)
      .all(asOf) as any[];

    const partyMap = new Map<number, any>();
    const asOfMs = new Date(asOf).getTime();

    for (const inv of unpaid) {
      const pid = Number(inv.party_id);
      if (!partyMap.has(pid)) {
        partyMap.set(pid, {
          partyName: inv.party_name,
          phone: inv.phone || '—',
          current: 0,
          b1_30: 0,
          b31_60: 0,
          b61_90: 0,
          b90Plus: 0,
          totalDue: 0,
        });
      }
      const p = partyMap.get(pid)!;
      const dueMs = new Date(inv.due_date).getTime();
      const diffDays = Math.floor((asOfMs - dueMs) / 86400000);
      const bal = Number(inv.balance_due || 0);
      p.totalDue += bal;
      if (diffDays <= 0) p.current += bal;
      else if (diffDays <= 30) p.b1_30 += bal;
      else if (diffDays <= 60) p.b31_60 += bal;
      else if (diffDays <= 90) p.b61_90 += bal;
      else p.b90Plus += bal;
    }

    const rows = Array.from(partyMap.values())
      .map((r) => ({
        partyName: r.partyName,
        phone: r.phone,
        current: round2(r.current),
        b1_30: round2(r.b1_30),
        b31_60: round2(r.b31_60),
        b61_90: round2(r.b61_90),
        b90Plus: round2(r.b90Plus),
        totalDue: round2(r.totalDue),
      }))
      .sort((a, b) => b.totalDue - a.totalDue);

    const totalDue = round2(rows.reduce((s, r) => s + r.totalDue, 0));
    const currentSum = round2(rows.reduce((s, r) => s + r.current, 0));
    const over30 = round2(rows.reduce((s, r) => s + r.b31_60 + r.b61_90 + r.b90Plus, 0));
    const over90 = round2(rows.reduce((s, r) => s + r.b90Plus, 0));

    const columns: ReportColumnDef[] = [
      { key: 'partyName', label: direction === 'RECEIVABLE' ? 'Customer' : 'Supplier', sortable: true },
      { key: 'phone', label: 'Phone', sortable: true },
      { key: 'current', label: 'Current (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'b1_30', label: '1–30 Days (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'b31_60', label: '31–60 Days (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'b61_90', label: '61–90 Days (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'b90Plus', label: '90+ Days (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'totalDue', label: direction === 'RECEIVABLE' ? 'Total Receivable (₹)' : 'Total Payable (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: direction === 'RECEIVABLE' ? 'receivables_aging' : 'payables_aging',
      title: direction === 'RECEIVABLE' ? 'Sale Aging (Receivables)' : 'Purchase Aging (Payables)',
      subtitle: `Overdue Aging Buckets As Of ${asOf}`,
      dateRange: { startDate: asOf, endDate: asOf, isAllTime },
      kpis: [
        { label: direction === 'RECEIVABLE' ? 'Total Receivable' : 'Total Payable', value: inr(totalDue), tone: direction === 'RECEIVABLE' ? 'emerald' : 'rose' },
        { label: 'Current (Not Due)', value: inr(currentSum), tone: 'blue' },
        { label: 'Overdue > 30 Days', value: inr(over30), tone: 'amber' },
        { label: 'Critical > 90 Days', value: inr(over90), tone: over90 > 0 ? 'rose' : 'neutral' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'partyName'),
    };
  }

  private queryTrialBalance(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const ledgerRepo = new LedgerRepository(this.conn);
    const asOf = isAllTime || eDate >= '2099-01-01' ? todayLocalYMD() : eDate;
    const tb = ledgerRepo.getTrialBalance(asOf, isAllTime ? undefined : sDate);

    const rows = tb.items
      .filter((it) => it.opening_debit > 0 || it.opening_credit > 0 || it.period_debit > 0 || it.period_credit > 0 || it.debit_balance > 0 || it.credit_balance > 0)
      .map((it) => ({
        code: it.account_code,
        accountName: it.account_name,
        accountGroup: it.account_group || it.account_type,
        openingDr: it.opening_debit,
        openingCr: it.opening_credit,
        periodDr: it.period_debit,
        periodCr: it.period_credit,
        closingDr: it.debit_balance,
        closingCr: it.credit_balance,
      }));

    const columns: ReportColumnDef[] = [
      { key: 'code', label: 'Code', sortable: true },
      { key: 'accountName', label: 'Account Head', sortable: true },
      { key: 'accountGroup', label: 'Schedule III Group', sortable: true },
      { key: 'openingDr', label: 'Opening Dr (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'openingCr', label: 'Opening Cr (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'periodDr', label: 'Period Debit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'periodCr', label: 'Period Credit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'closingDr', label: 'Closing Dr (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'closingCr', label: 'Closing Cr (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'trial_balance',
      title: 'Trial Balance (6-Column CA Format)',
      subtitle: `General Ledger Equilibrium (${isAllTime ? `As of ${asOf}` : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: asOf, isAllTime },
      kpis: [
        { label: 'Active Ledgers', value: String(rows.length), tone: 'blue' },
        { label: 'Total Closing Debit', value: inr(tb.total_debits), tone: 'emerald' },
        { label: 'Total Closing Credit', value: inr(tb.total_credits), tone: 'emerald' },
        { label: 'Equilibrium Status', value: tb.is_balanced ? 'Balanced (₹0.00 Diff)' : `Mismatch: ${inr(Math.abs(tb.total_debits - tb.total_credits))}`, tone: tb.is_balanced ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'accountName'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 2. PARTY REPORTS
  // ------------------------------------------------------------------

  private queryPartyStatementReport(
    partyId: number | undefined,
    sDate: string,
    eDate: string,
    isAllTime: boolean
  ): ReportQueryResult {
    let targetPartyId = partyId;
    if (!targetPartyId) {
      const first = this.conn
        .prepare('SELECT name_id FROM kb_names WHERE name_is_active = 1 ORDER BY ABS(amount) DESC, full_name ASC LIMIT 1')
        .get() as any;
      targetPartyId = first?.name_id;
    }

    if (!targetPartyId) {
      return {
        reportId: 'party_statement',
        title: 'Party Statement (Ledger)',
        subtitle: 'No active parties found',
        dateRange: { startDate: sDate, endDate: eDate, isAllTime },
        kpis: [],
        columns: [],
        rows: [],
      };
    }

    const stmt = computeExactPartyStatement(this.conn, targetPartyId, sDate, eDate);
    const totalDebit = round2(stmt.transactions.reduce((s, t) => s + t.debit, 0));
    const totalCredit = round2(stmt.transactions.reduce((s, t) => s + t.credit, 0));

    const rows = stmt.transactions.map((t) => ({
      txnId: t.txn_id,
      txnType: t.txn_type,
      date: t.date,
      voucherType: t.voucher_type,
      voucherNo: t.voucher_number,
      description: t.description || '—',
      debit: t.debit,
      credit: t.credit,
      runningBalance: `${inr(Math.abs(t.running_balance))} ${t.running_balance >= 0 ? 'Dr' : 'Cr'}`,
    }));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'voucherType', label: 'Voucher Type', format: 'badge', sortable: true },
      { key: 'voucherNo', label: 'Ref #', sortable: true },
      { key: 'description', label: 'Description', sortable: true },
      { key: 'debit', label: 'Debit (+) (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'credit', label: 'Credit (-) (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'runningBalance', label: 'Running Balance', align: 'right', sortable: false },
    ];

    return {
      reportId: 'party_statement',
      title: `Party Statement — ${stmt.party_name}`,
      subtitle: `${stmt.party_phone ? `Ph: ${stmt.party_phone} • ` : ''}${stmt.party_gstin ? `GSTIN: ${stmt.party_gstin} • ` : ''}${isAllTime ? 'All Time' : `${sDate} to ${eDate}`}`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Opening Balance', value: `${inr(Math.abs(stmt.opening_balance))} ${stmt.opening_balance >= 0 ? 'Dr' : 'Cr'}`, tone: 'blue' },
        { label: 'Total Debit (+)', value: inr(totalDebit), tone: 'neutral' },
        { label: 'Total Credit (-)', value: inr(totalCredit), tone: 'emerald' },
        { label: 'Closing Balance', value: `${inr(Math.abs(stmt.closing_balance))} ${stmt.closing_balance >= 0 ? 'Rec (Dr)' : 'Pay (Cr)'}`, tone: stmt.closing_balance >= 0 ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
      meta: { openingBalance: stmt.opening_balance, closingBalance: stmt.closing_balance, partyName: stmt.party_name },
    };
  }

  private queryPartyWisePnl(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          n.name_id,
          n.full_name as party_name,
          COALESCE(n.phone_number, '') as phone,
          COUNT(DISTINCT CASE WHEN t.txn_type IN (1, 101) THEN t.txn_id END) as invoice_count,
          COALESCE(SUM(CASE
            WHEN t.txn_type IN (1, 101) THEN COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit)
            WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit)
            ELSE 0
          END), 0.0) as net_sales,
          COALESCE(SUM(CASE
            WHEN t.txn_type IN (1, 101) THEN l.quantity * COALESCE(i.item_purchase_unit_price, 0.0)
            WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0.0))
            ELSE 0
          END), 0.0) as net_cogs
        FROM kb_transactions t
        JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_lineitems l ON l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(n.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY n.name_id
        ORDER BY net_sales DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const sales = round2(r.net_sales);
      const cogs = round2(Math.max(0, r.net_cogs));
      const profit = round2(sales - cogs);
      const margin = sales > 0 ? round2((profit / sales) * 100) : 0;
      return {
        partyName: r.party_name,
        phone: r.phone || '—',
        invoiceCount: Number(r.invoice_count || 0),
        totalSales: sales,
        cogs,
        grossProfit: profit,
        marginPct: margin,
      };
    });

    const sumSales = round2(rows.reduce((s, r) => s + r.totalSales, 0));
    const sumCogs = round2(rows.reduce((s, r) => s + r.cogs, 0));
    const sumProfit = round2(sumSales - sumCogs);

    const columns: ReportColumnDef[] = [
      { key: 'partyName', label: 'Customer Name', sortable: true },
      { key: 'phone', label: 'Phone', sortable: true },
      { key: 'invoiceCount', label: 'Invoices', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'totalSales', label: 'Net Sales (Ex-Tax) (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'cogs', label: 'COGS (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'grossProfit', label: 'Gross Profit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'marginPct', label: 'Margin (%)', align: 'right', format: 'percent', sortable: true },
    ];

    return {
      reportId: 'party_wise_pnl',
      title: 'Party-Wise Profit & Loss',
      subtitle: `Customer Profitability Breakdown (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Active Customers', value: String(rows.length), tone: 'blue' },
        { label: 'Net Sales Revenue', value: inr(sumSales), tone: 'neutral' },
        { label: 'Total COGS', value: inr(sumCogs), tone: 'amber' },
        { label: 'Total Gross Profit', value: inr(sumProfit), tone: sumProfit >= 0 ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'partyName'),
    };
  }

  private queryAllPartiesSummary(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          n.name_id,
          n.full_name,
          n.name_type,
          COALESCE(n.phone_number, '') as phone,
          COALESCE(n.name_gstin_number, '') as gstin,
          COALESCE(pg.group_name, 'General') as group_name,
          COALESCE(n.amount, 0.0) as current_amount,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
            THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0.0) as period_sales,
          COALESCE(SUM(CASE WHEN t.txn_type = 2 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
            THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0.0) as period_purchases
        FROM kb_names n
        LEFT JOIN kb_party_groups pg ON n.party_group_id = pg.group_id
        LEFT JOIN kb_transactions t ON n.name_id = t.txn_name_id
        WHERE n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0
        GROUP BY n.name_id
        ORDER BY ABS(n.amount) DESC, n.full_name ASC
      `)
      .all(sDate, eDate, sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const bal = round2(r.current_amount);
      return {
        partyName: r.full_name,
        partyType: r.name_type === 1 ? 'Customer' : r.name_type === 2 ? 'Supplier' : 'Both',
        groupName: r.group_name,
        phone: r.phone || '—',
        gstin: r.gstin || '—',
        periodSales: round2(r.period_sales),
        periodPurchases: round2(r.period_purchases),
        receivable: bal > 0 ? bal : 0,
        payable: bal < 0 ? round2(-bal) : 0,
        status: bal > 0.01 ? 'Receivable' : bal < -0.01 ? 'Payable' : 'Settled',
      };
    });

    const totRec = round2(rows.reduce((s, r) => s + r.receivable, 0));
    const totPay = round2(rows.reduce((s, r) => s + r.payable, 0));

    const columns: ReportColumnDef[] = [
      { key: 'partyName', label: 'Party Name', sortable: true },
      { key: 'partyType', label: 'Type', format: 'badge', sortable: true },
      { key: 'groupName', label: 'Group', sortable: true },
      { key: 'phone', label: 'Phone', sortable: true },
      { key: 'gstin', label: 'GSTIN', sortable: true },
      { key: 'periodSales', label: 'Period Sales (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'periodPurchases', label: 'Period Purchases (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'receivable', label: 'Receivable (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'payable', label: 'Payable (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'all_parties_ledger',
      title: 'All Parties Summary',
      subtitle: `Live Party Balances & Period Turnover (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Active Parties', value: String(rows.length), tone: 'blue' },
        { label: 'Total Receivable', value: inr(totRec), tone: 'emerald' },
        { label: 'Total Payable', value: inr(totPay), tone: 'rose' },
        { label: 'Net Position', value: inr(round2(totRec - totPay)), tone: totRec >= totPay ? 'emerald' : 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'partyName'),
    };
  }

  private queryPartyItemMatrix(
    mode: 'PARTY_FIRST' | 'ITEM_FIRST',
    sDate: string,
    eDate: string,
    isAllTime: boolean
  ): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(n.full_name, 'Walk-In / Cash') as party_name,
          COALESCE(i.item_name, l.item_name, 'Item') as item_name,
          SUM(CASE WHEN t.txn_type IN (1, 101) THEN l.quantity ELSE 0 END) as sale_qty,
          SUM(CASE WHEN t.txn_type IN (1, 101) THEN l.total_amount ELSE 0 END) as sale_val,
          SUM(CASE WHEN t.txn_type = 2 THEN l.quantity ELSE 0 END) as pur_qty,
          SUM(CASE WHEN t.txn_type = 2 THEN l.total_amount ELSE 0 END) as pur_val
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101, 2) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(n.full_name, 'Walk-In / Cash'), COALESCE(i.item_name, l.item_name, 'Item')
        ORDER BY ${mode === 'PARTY_FIRST' ? 'party_name ASC, sale_val DESC' : 'item_name ASC, sale_val DESC'}
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const sq = round2(r.sale_qty);
      const sv = round2(r.sale_val);
      const pq = round2(r.pur_qty);
      const pv = round2(r.pur_val);
      const avgSaleRate = sq > 0 ? round2(sv / sq) : 0;
      return {
        partyName: r.party_name,
        itemName: r.item_name,
        saleQty: sq,
        avgSaleRate,
        saleValue: sv,
        purQty: pq,
        purValue: pv,
      };
    });

    const columns: ReportColumnDef[] =
      mode === 'PARTY_FIRST'
        ? [
            { key: 'partyName', label: 'Party Name', sortable: true },
            { key: 'itemName', label: 'Item Name', sortable: true },
            { key: 'saleQty', label: 'Sale Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
            { key: 'avgSaleRate', label: 'Avg Sale Rate (₹)', align: 'right', format: 'currency', sortable: true },
            { key: 'saleValue', label: 'Sale Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
            { key: 'purQty', label: 'Pur Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
            { key: 'purValue', label: 'Pur Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          ]
        : [
            { key: 'itemName', label: 'Item Name', sortable: true },
            { key: 'partyName', label: 'Party Name', sortable: true },
            { key: 'saleQty', label: 'Sale Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
            { key: 'saleValue', label: 'Sale Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
            { key: 'purQty', label: 'Pur Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
            { key: 'purValue', label: 'Pur Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
          ];

    return {
      reportId: mode === 'PARTY_FIRST' ? 'party_report_by_item' : 'item_report_by_party',
      title: mode === 'PARTY_FIRST' ? 'Party Report by Item' : 'Item Report by Party',
      subtitle: `Party × Item Trade Breakdown (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Matched Pairs', value: String(rows.length), tone: 'blue' },
        { label: 'Total Sale Qty', value: String(round2(rows.reduce((s, r) => s + r.saleQty, 0))), tone: 'neutral' },
        { label: 'Total Sale Value', value: inr(rows.reduce((s, r) => s + r.saleValue, 0)), tone: 'emerald' },
        { label: 'Total Purchase Value', value: inr(rows.reduce((s, r) => s + r.purValue, 0)), tone: 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, mode === 'PARTY_FIRST' ? 'partyName' : 'itemName'),
    };
  }

  private querySalePurchaseByParty(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(n.full_name, 'Walk-In / Cash') as party_name,
          COUNT(CASE WHEN t.txn_type IN (1, 101) THEN 1 END) as sale_cnt,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0.0) as sale_amt,
          COUNT(CASE WHEN t.txn_type = 2 THEN 1 END) as pur_cnt,
          COALESCE(SUM(CASE WHEN t.txn_type = 2 THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0.0) as pur_amt,
          COALESCE(n.amount, 0.0) as cur_bal
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type IN (1, 101, 2) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(n.full_name, 'Walk-In / Cash'), COALESCE(n.amount, 0.0)
        ORDER BY (sale_amt + pur_amt) DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => ({
      partyName: r.party_name,
      saleCount: Number(r.sale_cnt || 0),
      saleAmount: round2(r.sale_amt),
      purCount: Number(r.pur_cnt || 0),
      purAmount: round2(r.pur_amt),
      netTurnover: round2(r.sale_amt - r.pur_amt),
      closingBal: round2(r.cur_bal),
    }));

    const columns: ReportColumnDef[] = [
      { key: 'partyName', label: 'Party Name', sortable: true },
      { key: 'saleCount', label: 'Sale Bills', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'saleAmount', label: 'Total Sales (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'purCount', label: 'Pur Bills', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'purAmount', label: 'Total Purchases (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'netTurnover', label: 'Net Trade (S - P) (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'closingBal', label: 'Net Balance (₹)', align: 'right', format: 'currency', sortable: true },
    ];

    const totSales = round2(rows.reduce((s, r) => s + r.saleAmount, 0));
    const totPur = round2(rows.reduce((s, r) => s + r.purAmount, 0));

    return {
      reportId: 'sale_purchase_by_party',
      title: 'Sale / Purchase by Party',
      subtitle: `Side-by-Side Party Sales vs Purchases (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Trading Parties', value: String(rows.length), tone: 'blue' },
        { label: 'Total Sales', value: inr(totSales), tone: 'emerald' },
        { label: 'Total Purchases', value: inr(totPur), tone: 'amber' },
        { label: 'Net Trade Spread', value: inr(round2(totSales - totPur)), tone: totSales >= totPur ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'partyName'),
    };
  }

  private querySalePurchaseByPartyGroup(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(pg.group_name, 'General') as group_name,
          COUNT(DISTINCT n.name_id) as party_count,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0.0) as sale_amt,
          COALESCE(SUM(CASE WHEN t.txn_type = 2 THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0.0) as pur_amt
        FROM kb_party_groups pg
        LEFT JOIN kb_names n ON n.party_group_id = pg.group_id AND n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0
        LEFT JOIN kb_transactions t ON t.txn_name_id = n.name_id AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY pg.group_id, pg.group_name
        ORDER BY sale_amt DESC
      `)
      .all(sDate, eDate) as any[];

    const balRows = this.conn
      .prepare(`
        SELECT COALESCE(pg.group_name, 'General') as group_name, COALESCE(SUM(n.amount), 0.0) as net_bal
        FROM kb_party_groups pg
        LEFT JOIN kb_names n ON n.party_group_id = pg.group_id AND n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0
        GROUP BY pg.group_id, pg.group_name
      `)
      .all() as any[];
    const balMap = new Map<string, number>(balRows.map((b) => [b.group_name, round2(b.net_bal)]));

    const rows = raw.map((r) => ({
      groupName: r.group_name,
      partyCount: Number(r.party_count || 0),
      saleAmount: round2(r.sale_amt),
      purAmount: round2(r.pur_amt),
      netBalance: balMap.get(r.group_name) ?? 0,
    }));

    const columns: ReportColumnDef[] = [
      { key: 'groupName', label: 'Party Group', sortable: true },
      { key: 'partyCount', label: 'Parties', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'saleAmount', label: 'Sales Turnover (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'purAmount', label: 'Purchase Volume (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'netBalance', label: 'Net Closing Balance (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'sale_purchase_by_party_group',
      title: 'Sale / Purchase by Party Group',
      subtitle: `Segment Turnover Across Party Groups (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Party Groups', value: String(rows.length), tone: 'blue' },
        { label: 'Total Group Sales', value: inr(rows.reduce((s, r) => s + r.saleAmount, 0)), tone: 'emerald' },
        { label: 'Total Group Purchases', value: inr(rows.reduce((s, r) => s + r.purAmount, 0)), tone: 'amber' },
        { label: 'Aggregate Group Balance', value: inr(rows.reduce((s, r) => s + r.netBalance, 0)), tone: 'neutral' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'groupName'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 3. GST & STATUTORY REPORTS (GSTR-9, HSN, SAC)
  // ------------------------------------------------------------------

  private queryGstr9Annual(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const out = this.conn
      .prepare(`
        SELECT
          COUNT(*) as cnt,
          COALESCE(SUM(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END), 0.0) as tot_val,
          COALESCE(SUM(COALESCE(txn_tax_amount, 0.0)), 0.0) as tax_val,
          COALESCE(SUM(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount/2.0, 2) ELSE COALESCE(txn_cgst_amount, 0.0) END), 0.0) as cgst,
          COALESCE(SUM(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount - ROUND(txn_tax_amount/2.0, 2), 2) ELSE COALESCE(txn_sgst_amount, 0.0) END), 0.0) as sgst,
          COALESCE(SUM(COALESCE(txn_igst_amount, 0.0)), 0.0) as igst,
          COALESCE(SUM(COALESCE(txn_cess_amount, 0.0)), 0.0) as cess
        FROM kb_transactions
        WHERE txn_type IN (1, 101) AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0 AND COALESCE(txn_reverse_charge, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;

    const cn = this.conn
      .prepare(`
        SELECT COUNT(*) as cnt,
          COALESCE(SUM(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END), 0.0) as tot_val,
          COALESCE(SUM(COALESCE(txn_tax_amount, 0.0)), 0.0) as tax_val,
          COALESCE(SUM(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount/2.0, 2) ELSE COALESCE(txn_cgst_amount, 0.0) END), 0.0) as cgst,
          COALESCE(SUM(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount - ROUND(txn_tax_amount/2.0, 2), 2) ELSE COALESCE(txn_sgst_amount, 0.0) END), 0.0) as sgst,
          COALESCE(SUM(COALESCE(txn_igst_amount, 0.0)), 0.0) as igst
        FROM kb_transactions
        WHERE txn_type = 21 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;

    const inw = this.conn
      .prepare(`
        SELECT
          COUNT(CASE WHEN txn_type IN (2, 7) THEN 1 END) as cnt,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN -(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END)
            ELSE (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) END), 0.0) as tot_val,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN -COALESCE(txn_tax_amount, 0.0) ELSE COALESCE(txn_tax_amount, 0.0) END), 0.0) as tax_val,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN -(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount/2.0, 2) ELSE COALESCE(txn_cgst_amount, 0.0) END)
            ELSE (CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount/2.0, 2) ELSE COALESCE(txn_cgst_amount, 0.0) END) END), 0.0) as cgst,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN -(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount - ROUND(txn_tax_amount/2.0, 2), 2) ELSE COALESCE(txn_sgst_amount, 0.0) END)
            ELSE (CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount - ROUND(txn_tax_amount/2.0, 2), 2) ELSE COALESCE(txn_sgst_amount, 0.0) END) END), 0.0) as sgst,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN -COALESCE(txn_igst_amount, 0.0) ELSE COALESCE(txn_igst_amount, 0.0) END), 0.0) as igst,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN -COALESCE(txn_cess_amount, 0.0) ELSE COALESCE(txn_cess_amount, 0.0) END), 0.0) as cess
        FROM kb_transactions
        WHERE (txn_type IN (2, 23) OR (txn_type = 7 AND COALESCE(txn_tax_amount, 0.0) > 0))
          AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0 AND COALESCE(txn_itc_applicable, 1) = 1
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;

    const outTaxable = round2((out?.tot_val || 0) - (out?.tax_val || 0));
    const cnTaxable = round2((cn?.tot_val || 0) - (cn?.tax_val || 0));
    const inTaxable = round2((inw?.tot_val || 0) - (inw?.tax_val || 0));
    const netOutTax = round2((out?.tax_val || 0) - (cn?.tax_val || 0));
    const netItc = round2(inw?.tax_val || 0);
    const netPayable = round2(netOutTax - netItc);

    const splitTax = (row: any) => {
      const tot = round2(row?.tax_val || 0);
      let c = round2(row?.cgst || 0);
      let s = round2(row?.sgst || 0);
      const ig = round2(row?.igst || 0);
      if (tot > 0 && c === 0 && s === 0 && ig === 0) {
        c = round2(tot / 2);
        s = round2(tot - c);
      }
      return { c, s, ig };
    };
    const oSplit = splitTax(out);
    const cnSplit = splitTax(cn);
    const iSplit = splitTax(inw);

    const rows = [
      {
        tableRef: 'Pt. II (Table 4)',
        section: 'Outward Taxable Supplies (Sales + POS)',
        docsCount: Number(out?.cnt || 0),
        taxableValue: outTaxable,
        cgst: oSplit.c,
        sgst: oSplit.s,
        igst: oSplit.ig,
        cess: round2(out?.cess || 0),
        totalTax: round2(out?.tax_val || 0),
      },
      {
        tableRef: 'Pt. II (Table 4I)',
        section: 'Less: Credit Notes Issued (Sale Returns)',
        docsCount: Number(cn?.cnt || 0),
        taxableValue: -cnTaxable,
        cgst: -cnSplit.c,
        sgst: -cnSplit.s,
        igst: -cnSplit.ig,
        cess: 0,
        totalTax: -round2(cn?.tax_val || 0),
      },
      {
        tableRef: 'Pt. III (Table 6)',
        section: 'Eligible ITC Availed on Inward Supplies',
        docsCount: Number(inw?.cnt || 0),
        taxableValue: inTaxable,
        cgst: iSplit.c,
        sgst: iSplit.s,
        igst: iSplit.ig,
        cess: round2(inw?.cess || 0),
        totalTax: netItc,
      },
      {
        tableRef: 'Pt. IV (Table 9)',
        section: 'Net Annual GST Payable (Output - ITC)',
        docsCount: Number(out?.cnt || 0) + Number(inw?.cnt || 0),
        taxableValue: round2(outTaxable - cnTaxable),
        cgst: round2(oSplit.c - cnSplit.c - iSplit.c),
        sgst: round2(oSplit.s - cnSplit.s - iSplit.s),
        igst: round2(oSplit.ig - cnSplit.ig - iSplit.ig),
        cess: round2((out?.cess || 0) - (inw?.cess || 0)),
        totalTax: netPayable,
      },
    ];

    const columns: ReportColumnDef[] = [
      { key: 'tableRef', label: 'GSTR-9 Table', sortable: false },
      { key: 'section', label: 'Annual Return Particulars', sortable: false },
      { key: 'docsCount', label: 'Docs', align: 'right', format: 'number', sortable: false },
      { key: 'taxableValue', label: 'Taxable Value (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'cgst', label: 'CGST (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'sgst', label: 'SGST (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'igst', label: 'IGST (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'cess', label: 'Cess (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'totalTax', label: 'Total Tax (₹)', align: 'right', format: 'currency', sortable: false },
    ];

    return {
      reportId: 'gstr9',
      title: 'GSTR-9 (Annual GST Consolidated Return)',
      subtitle: `Consolidated Outward, Credit Note & Input Tax Credit Schedule (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Net Outward Turnover', value: inr(round2(outTaxable - cnTaxable)), tone: 'blue' },
        { label: 'Net Output GST', value: inr(netOutTax), tone: 'amber' },
        { label: 'Eligible Input ITC', value: inr(netItc), tone: 'emerald' },
        { label: 'Net Annual GST Payable', value: inr(netPayable), tone: netPayable > 0 ? 'rose' : 'emerald' },
      ],
      columns,
      rows,
    };
  }

  private queryHsnSacSummary(sDate: string, eDate: string, isAllTime: boolean, mode: 'HSN' | 'SAC'): ReportQueryResult {
    const serviceCondition =
      mode === 'SAC'
        ? "AND (i.item_type = 2 OR COALESCE(NULLIF(l.lineitem_hsn_sac_code, ''), i.item_hsn_sac_code, '') LIKE '99%')"
        : '';

    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(NULLIF(l.lineitem_hsn_sac_code, ''), NULLIF(i.item_hsn_sac_code, ''), 'N/A') as code,
          GROUP_CONCAT(DISTINCT COALESCE(i.item_name, l.item_name)) as descriptions,
          COALESCE(u.unit_short_name, 'NOS') as uqc,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -l.quantity ELSE l.quantity END), 0.0) as qty,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -l.total_amount ELSE l.total_amount END), 0.0) as total_val,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_taxable_amount, l.total_amount - COALESCE(l.lineitem_tax_amount, 0)) ELSE COALESCE(l.lineitem_taxable_amount, l.total_amount - COALESCE(l.lineitem_tax_amount, 0)) END), 0.0) as taxable_val,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_tax_amount, 0.0) ELSE COALESCE(l.lineitem_tax_amount, 0.0) END), 0.0) as tax_val,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -(CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount/2.0, 2) ELSE COALESCE(l.lineitem_cgst_amount, 0.0) END)
            ELSE (CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount/2.0, 2) ELSE COALESCE(l.lineitem_cgst_amount, 0.0) END) END), 0.0) as cgst,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -(CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount - ROUND(l.lineitem_tax_amount/2.0, 2), 2) ELSE COALESCE(l.lineitem_sgst_amount, 0.0) END)
            ELSE (CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount - ROUND(l.lineitem_tax_amount/2.0, 2), 2) ELSE COALESCE(l.lineitem_sgst_amount, 0.0) END) END), 0.0) as sgst,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_igst_amount, 0.0) ELSE COALESCE(l.lineitem_igst_amount, 0.0) END), 0.0) as igst,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_cess_amount, 0.0) ELSE COALESCE(l.lineitem_cess_amount, 0.0) END), 0.0) as cess
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_units u ON COALESCE(l.lineitem_unit_id, i.base_unit_id) = u.unit_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ${serviceCondition}
        GROUP BY code, uqc
        ORDER BY total_val DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const tax = round2(r.tax_val);
      let cgst = round2(r.cgst);
      let sgst = round2(r.sgst);
      const igst = round2(r.igst);
      if (tax > 0 && cgst === 0 && sgst === 0 && igst === 0) {
        cgst = round2(tax / 2);
        sgst = round2(tax - cgst);
      }
      return {
        code: r.code,
        descriptions: r.descriptions || 'Item / Service',
        uqc: r.uqc,
        qty: round2(r.qty),
        taxableValue: round2(r.taxable_val),
        cgst,
        sgst,
        igst,
        cess: round2(r.cess),
        totalValue: round2(r.total_val),
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'code', label: mode === 'SAC' ? 'SAC Code' : 'HSN / SAC Code', sortable: true },
      { key: 'descriptions', label: 'Items / Services Covered', sortable: true },
      { key: 'uqc', label: 'UQC', sortable: true },
      { key: 'qty', label: 'Total Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'taxableValue', label: 'Taxable (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'cgst', label: 'CGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'sgst', label: 'SGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'igst', label: 'IGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'totalValue', label: 'Total Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    const totVal = round2(rows.reduce((s, r) => s + r.totalValue, 0));
    const totTax = round2(rows.reduce((s, r) => s + r.cgst + r.sgst + r.igst + r.cess, 0));

    return {
      reportId: mode === 'SAC' ? 'sac_report' : 'hsn_summary',
      title: mode === 'SAC' ? 'SAC Report (Services Tax Summary)' : 'Sale Summary by HSN / SAC',
      subtitle: `${mode === 'SAC' ? 'Service Accounting Code' : 'Harmonized System'} Outward Supply Summary (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: `Distinct ${mode} Codes`, value: String(rows.length), tone: 'blue' },
        { label: 'Total Taxable Value', value: inr(rows.reduce((s, r) => s + r.taxableValue, 0)), tone: 'neutral' },
        { label: 'Total GST Collected', value: inr(totTax), tone: 'amber' },
        { label: 'Gross Supply Value', value: inr(totVal), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'code'),
    };
  }

  private queryEWayAndEInvoiceRegister(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as idate,
          COALESCE(t.txn_ref_number_char, 'INV-' || t.txn_id) as ref_no,
          COALESCE(n.full_name, 'Cash Customer') as party_name,
          COALESCE(n.name_gstin_number, '') as party_gstin,
          COALESCE(t.txn_place_of_supply, '') as pos,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as total_val,
          COALESCE(t.txn_eway_bill_number, '') as eway_no,
          COALESCE(t.vehicle_number, '') as vehicle_no,
          COALESCE(t.transport_distance_km, 0.0) as distance_km,
          COALESCE(t.txn_irn_number, '') as irn_no,
          COALESCE(t.txn_ack_number, '') as ack_no
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type IN (1, 101) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY idate DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const val = round2(r.total_val);
      const hasEwb = Boolean(r.eway_no);
      const hasIrn = Boolean(r.irn_no);
      const status = hasEwb || hasIrn ? 'Generated' : val >= 50000 ? 'EWB Due (>=₹50k)' : 'Ready';
      return {
        txnId: r.txn_id,
        txnType: r.txn_type,
        date: r.idate,
        refNo: r.ref_no,
        partyName: r.party_name,
        gstin: r.party_gstin || 'URP',
        pos: r.pos || 'Local',
        totalValue: val,
        ewayNo: r.eway_no || '—',
        vehicleNo: r.vehicle_no || '—',
        irnNo: r.irn_no ? `${String(r.irn_no).slice(0, 14)}...` : '—',
        status,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'refNo', label: 'Invoice #', sortable: true },
      { key: 'partyName', label: 'Customer', sortable: true },
      { key: 'gstin', label: 'GSTIN', sortable: true },
      { key: 'pos', label: 'Place of Supply', sortable: true },
      { key: 'totalValue', label: 'Invoice Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'ewayNo', label: 'E-Way Bill #', sortable: true },
      { key: 'vehicleNo', label: 'Vehicle #', sortable: true },
      { key: 'irnNo', label: 'IRN Ref', sortable: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'eway_bill',
      title: 'E-Way Bill & E-Invoice Register',
      subtitle: `NIC Portal E-Way Bill & E-Invoice Dispatch Log (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Eligible Invoices', value: String(rows.length), tone: 'blue' },
        { label: 'High Value >= ₹50,000', value: String(rows.filter((r) => r.totalValue >= 50000).length), tone: 'amber' },
        { label: 'Generated EWB / IRN', value: String(rows.filter((r) => r.status === 'Generated').length), tone: 'emerald' },
        { label: 'Total Dispatch Value', value: inr(rows.reduce((s, r) => s + r.totalValue, 0)), tone: 'neutral' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 4. ITEM & MULTI-WAREHOUSE STOCK REPORTS
  // ------------------------------------------------------------------

  private queryStockSummary(sDate: string, eDate: string, isAllTime: boolean, categoryId?: number): ReportQueryResult {
    const where: string[] = ['i.item_is_active = 1', 'COALESCE(i.is_deleted, 0) = 0', 'i.item_type = 1'];
    const args: any[] = [sDate, eDate, sDate, eDate];
    if (categoryId) {
      where.push('i.category_id = ?');
      args.push(categoryId);
    }

    const raw = this.conn
      .prepare(`
        SELECT
          i.item_id,
          i.item_name,
          COALESCE(i.item_code, '') as item_code,
          COALESCE(i.item_hsn_sac_code, '') as hsn,
          COALESCE(c.category_name, 'General') as category_name,
          COALESCE(u.unit_short_name, 'PCS') as unit_name,
          COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) as closing_qty,
          COALESCE(i.item_purchase_unit_price, 0.0) as purchase_price,
          COALESCE(i.item_sale_unit_price, 0.0) as sale_price,
          COALESCE(i.item_min_stock_quantity, 0.0) as min_stock,
          COALESCE(SUM(CASE WHEN t.txn_type IN (2, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN l.quantity ELSE 0 END), 0.0) as inward_qty,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101, 23) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN l.quantity ELSE 0 END), 0.0) as outward_qty
        FROM kb_items i
        LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
        LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
        LEFT JOIN kb_lineitems l ON l.item_id = i.item_id
        LEFT JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        WHERE ${where.join(' AND ')}
        GROUP BY i.item_id
        ORDER BY i.item_name ASC
      `)
      .all(...args) as any[];

    const rows = raw.map((r) => {
      const closing = round2(r.closing_qty);
      const inward = round2(r.inward_qty);
      const outward = round2(r.outward_qty);
      const opening = round2(closing - inward + outward);
      const purPrice = round2(r.purchase_price);
      const val = round2(closing * purPrice);
      return {
        itemName: r.item_name,
        hsn: r.hsn || r.item_code || '—',
        category: r.category_name,
        unit: r.unit_name,
        openingQty: opening,
        inwardQty: inward,
        outwardQty: outward,
        closingQty: closing,
        purchasePrice: purPrice,
        salePrice: round2(r.sale_price),
        stockValue: val,
      };
    });

    const totVal = round2(rows.reduce((s, r) => s + r.stockValue, 0));
    const totQty = round2(rows.reduce((s, r) => s + r.closingQty, 0));
    const lowCount = raw.filter((r) => Number(r.min_stock || 0) > 0 && Number(r.closing_qty || 0) <= Number(r.min_stock || 0)).length;

    const columns: ReportColumnDef[] = [
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'hsn', label: 'SKU / HSN', sortable: true },
      { key: 'category', label: 'Category', sortable: true },
      { key: 'unit', label: 'Unit', sortable: true },
      { key: 'openingQty', label: 'Opening', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'inwardQty', label: 'Inward (+)', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'outwardQty', label: 'Outward (-)', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'closingQty', label: 'Closing Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'purchasePrice', label: 'Pur. Rate (₹)', align: 'right', format: 'currency', sortable: true },
      { key: 'salePrice', label: 'Sale Rate (₹)', align: 'right', format: 'currency', sortable: true },
      { key: 'stockValue', label: 'Stock Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'stock_summary',
      title: 'Stock Summary & Valuation',
      subtitle: `Live Warehouse-Synced Inventory Movements (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Active Products', value: String(rows.length), tone: 'blue' },
        { label: 'Total Closing Units', value: totQty.toLocaleString('en-IN'), tone: 'neutral' },
        { label: 'Low Stock Alerts', value: String(lowCount), tone: lowCount > 0 ? 'rose' : 'emerald' },
        { label: 'Total Stock Valuation', value: inr(totVal), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'itemName'),
    };
  }

  private queryWarehouseStock(sDate: string, eDate: string, isAllTime: boolean, storeId?: number): ReportQueryResult {
    const where: string[] = ['s.is_active = 1', 'COALESCE(s.is_deleted, 0) = 0', 'COALESCE(ss.is_deleted, 0) = 0', 'i.item_is_active = 1', 'COALESCE(i.is_deleted, 0) = 0', 'i.item_type = 1'];
    const args: any[] = [];
    if (storeId) {
      where.push('s.store_id = ?');
      args.push(storeId);
    }

    const raw = this.conn
      .prepare(`
        SELECT
          s.store_name,
          s.store_code,
          i.item_name,
          COALESCE(i.item_code, '') as item_code,
          COALESCE(i.item_hsn_sac_code, '') as hsn,
          COALESCE(ss.rack_bin_location, '') as rack_bin,
          COALESCE(u.unit_short_name, 'PCS') as unit_name,
          COALESCE(ss.quantity, 0.0) as qty,
          COALESCE(ss.min_stock_level, 0.0) as min_level,
          COALESCE(i.item_purchase_unit_price, 0.0) as purchase_price
        FROM store_stock ss
        JOIN stores s ON ss.store_id = s.store_id
        JOIN kb_items i ON ss.item_id = i.item_id
        LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
        WHERE ${where.join(' AND ')}
        ORDER BY s.store_name ASC, i.item_name ASC
      `)
      .all(...args) as any[];

    const rows = raw.map((r) => {
      const qty = round2(r.qty);
      const price = round2(r.purchase_price);
      return {
        godown: `${r.store_name} (${r.store_code})`,
        itemName: r.item_name,
        hsn: r.hsn || r.item_code || '—',
        rackBin: r.rack_bin || '—',
        unit: r.unit_name,
        qty,
        minLevel: round2(r.min_level),
        purchasePrice: price,
        valuation: round2(qty * price),
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'godown', label: 'Godown / Warehouse', sortable: true },
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'hsn', label: 'SKU / HSN', sortable: true },
      { key: 'rackBin', label: 'Rack / Bin', sortable: true },
      { key: 'unit', label: 'Unit', sortable: true },
      { key: 'qty', label: 'Available Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'minLevel', label: 'Min Level', align: 'right', format: 'number', sortable: true },
      { key: 'purchasePrice', label: 'Cost Rate (₹)', align: 'right', format: 'currency', sortable: true },
      { key: 'valuation', label: 'Stock Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'warehouse_stock',
      title: 'Godown / Warehouse-Wise Stock Report',
      subtitle: 'Single-Source-of-Truth Multi-Warehouse Inventory Matrix',
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Warehouse Allocations', value: String(rows.length), tone: 'blue' },
        { label: 'Total Physical Units', value: round2(rows.reduce((s, r) => s + r.qty, 0)).toLocaleString('en-IN'), tone: 'neutral' },
        { label: 'Total Stock Valuation', value: inr(rows.reduce((s, r) => s + r.valuation, 0)), tone: 'emerald' },
        { label: 'Stores Covered', value: String(new Set(rows.map((r) => r.godown)).size), tone: 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'godown'),
    };
  }

  private queryItemWisePnl(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(i.item_name, l.item_name, 'Item') as item_name,
          COALESCE(c.category_name, 'General') as category_name,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN l.quantity WHEN t.txn_type = 21 THEN -l.quantity ELSE 0 END), 0.0) as net_qty,
          COALESCE(SUM(CASE
            WHEN t.txn_type IN (1, 101) THEN COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit)
            WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit)
            ELSE 0
          END), 0.0) as revenue,
          COALESCE(SUM(CASE
            WHEN t.txn_type IN (1, 101) THEN l.quantity * COALESCE(i.item_purchase_unit_price, 0.0)
            WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0.0))
            ELSE 0
          END), 0.0) as cost
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(i.item_name, l.item_name, 'Item'), COALESCE(c.category_name, 'General')
        HAVING ABS(net_qty) > 0 OR ABS(revenue) > 0
        ORDER BY (revenue - cost) DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const rev = round2(r.revenue);
      const cost = round2(Math.max(0, r.cost));
      const profit = round2(rev - cost);
      const margin = rev > 0 ? round2((profit / rev) * 100) : 0;
      return {
        itemName: r.item_name,
        category: r.category_name,
        qtySold: round2(r.net_qty),
        revenue: rev,
        cogs: cost,
        netProfit: profit,
        marginPct: margin,
      };
    });

    const totRev = round2(rows.reduce((s, r) => s + r.revenue, 0));
    const totCost = round2(rows.reduce((s, r) => s + r.cogs, 0));
    const totProfit = round2(totRev - totCost);

    const columns: ReportColumnDef[] = [
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'category', label: 'Category', sortable: true },
      { key: 'qtySold', label: 'Net Units Sold', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'revenue', label: 'Sales Revenue (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'cogs', label: 'Purchase Cost (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'netProfit', label: 'Net Profit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'marginPct', label: 'Margin (%)', align: 'right', format: 'percent', sortable: true },
    ];

    return {
      reportId: 'item_wise_pnl',
      title: 'Item-Wise Profit & Loss',
      subtitle: `Product Margin & COGS Performance (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'SKUs Sold', value: String(rows.length), tone: 'blue' },
        { label: 'Sales Revenue (Ex-Tax)', value: inr(totRev), tone: 'neutral' },
        { label: 'Total Cost (COGS)', value: inr(totCost), tone: 'amber' },
        { label: 'Net Item Profit', value: inr(totProfit), tone: totProfit >= 0 ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'itemName'),
    };
  }

  private queryItemCategoryPnl(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(c.category_name, 'General') as category_name,
          COUNT(DISTINCT COALESCE(i.item_id, 0)) as sku_count,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN l.quantity WHEN t.txn_type = 21 THEN -l.quantity ELSE 0 END), 0.0) as qty_sold,
          COALESCE(SUM(CASE
            WHEN t.txn_type IN (1, 101) THEN COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit)
            WHEN t.txn_type = 21 THEN -COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit)
            ELSE 0
          END), 0.0) as revenue,
          COALESCE(SUM(CASE
            WHEN t.txn_type IN (1, 101) THEN l.quantity * COALESCE(i.item_purchase_unit_price, 0.0)
            WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0.0))
            ELSE 0
          END), 0.0) as cost
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(c.category_name, 'General')
        ORDER BY (revenue - cost) DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const rev = round2(r.revenue);
      const cost = round2(Math.max(0, r.cost));
      const profit = round2(rev - cost);
      return {
        category: r.category_name,
        skuCount: Number(r.sku_count || 0),
        qtySold: round2(r.qty_sold),
        revenue: rev,
        cogs: cost,
        grossProfit: profit,
        marginPct: rev > 0 ? round2((profit / rev) * 100) : 0,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'category', label: 'Item Category', sortable: true },
      { key: 'skuCount', label: 'Active SKUs', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'qtySold', label: 'Units Sold', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'revenue', label: 'Revenue (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'cogs', label: 'COGS (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'grossProfit', label: 'Gross Profit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'marginPct', label: 'Margin (%)', align: 'right', format: 'percent', sortable: true },
    ];

    const totProfit = round2(rows.reduce((s, r) => s + r.grossProfit, 0));
    return {
      reportId: 'item_category_pnl',
      title: 'Item Category-Wise Profit & Loss',
      subtitle: `Category Profitability Comparison (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Categories', value: String(rows.length), tone: 'blue' },
        { label: 'Total Revenue', value: inr(rows.reduce((s, r) => s + r.revenue, 0)), tone: 'neutral' },
        { label: 'Total COGS', value: inr(rows.reduce((s, r) => s + r.cogs, 0)), tone: 'amber' },
        { label: 'Category Profit', value: inr(totProfit), tone: totProfit >= 0 ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'category'),
    };
  }

  private queryLowStock(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          i.item_name,
          COALESCE(i.item_code, '') as item_code,
          COALESCE(i.item_hsn_sac_code, '') as hsn,
          COALESCE(c.category_name, 'General') as category_name,
          COALESCE(u.unit_short_name, 'PCS') as unit_name,
          COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) as current_qty,
          COALESCE(i.item_min_stock_quantity, 0.0) as min_qty,
          COALESCE(i.item_purchase_unit_price, 0.0) as purchase_price
        FROM kb_items i
        LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
        LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
        WHERE i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0 AND i.item_type = 1
          AND COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) <= COALESCE(i.item_min_stock_quantity, 0.0)
        ORDER BY current_qty ASC, i.item_name ASC
      `)
      .all() as any[];

    const rows = raw.map((r) => {
      const cur = round2(r.current_qty);
      const min = round2(r.min_qty);
      const deficit = round2(Math.max(0, min - cur));
      return {
        itemName: r.item_name,
        category: r.category_name,
        hsn: r.hsn || r.item_code || '—',
        unit: r.unit_name,
        currentQty: cur,
        minQty: min,
        deficit,
        reorderCost: round2(deficit * (r.purchase_price || 0)),
        status: cur <= 0 ? 'Out of Stock' : 'Low Stock',
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'category', label: 'Category', sortable: true },
      { key: 'hsn', label: 'SKU / HSN', sortable: true },
      { key: 'unit', label: 'Unit', sortable: true },
      { key: 'currentQty', label: 'Current Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'minQty', label: 'Min Level', align: 'right', format: 'number', sortable: true },
      { key: 'deficit', label: 'Reorder Deficit', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'reorderCost', label: 'Est. Reorder Cost (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Alert', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'low_stock',
      title: 'Low Stock & Reorder Summary',
      subtitle: 'Physical Products At or Below Minimum Stock Alert Level',
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Critical SKUs', value: String(rows.length), tone: rows.length > 0 ? 'rose' : 'emerald' },
        { label: 'Out of Stock (<= 0)', value: String(rows.filter((r) => r.currentQty <= 0).length), tone: 'rose' },
        { label: 'Total Units Deficit', value: round2(rows.reduce((s, r) => s + r.deficit, 0)).toLocaleString('en-IN'), tone: 'amber' },
        { label: 'Est. Reorder Budget', value: inr(rows.reduce((s, r) => s + r.reorderCost, 0)), tone: 'blue' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'itemName'),
    };
  }

  private queryStockDetailMovement(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          i.item_id,
          i.item_name,
          COALESCE(u.unit_short_name, 'PCS') as unit_name,
          COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) as current_stock,
          COALESCE(SUM(CASE WHEN COALESCE(m.is_deleted, 0) = 0 AND (t.txn_id IS NULL OR (t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0)) AND DATE(SUBSTR(COALESCE(t.txn_date, m.created_at), 1, 10)) BETWEEN DATE(?) AND DATE(?) AND m.quantity_delta > 0 THEN m.quantity_delta ELSE 0 END), 0.0) as in_qty,
          COALESCE(SUM(CASE WHEN COALESCE(m.is_deleted, 0) = 0 AND (t.txn_id IS NULL OR (t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0)) AND DATE(SUBSTR(COALESCE(t.txn_date, m.created_at), 1, 10)) BETWEEN DATE(?) AND DATE(?) AND m.quantity_delta < 0 THEN ABS(m.quantity_delta) ELSE 0 END), 0.0) as out_qty,
          COUNT(CASE WHEN COALESCE(m.is_deleted, 0) = 0 AND (t.txn_id IS NULL OR (t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0)) AND DATE(SUBSTR(COALESCE(t.txn_date, m.created_at), 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN 1 END) as mov_cnt
        FROM kb_items i
        LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
        LEFT JOIN kb_stock_movements m ON m.item_id = i.item_id
        LEFT JOIN kb_transactions t ON m.reference_txn_id = t.txn_id
        WHERE i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0 AND i.item_type = 1
        GROUP BY i.item_id
        ORDER BY mov_cnt DESC, i.item_name ASC
      `)
      .all(sDate, eDate, sDate, eDate, sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const closing = round2(r.current_stock);
      const inq = round2(r.in_qty);
      const outq = round2(r.out_qty);
      const net = round2(inq - outq);
      const opening = round2(closing - net);
      return {
        itemName: r.item_name,
        unit: r.unit_name,
        openingQty: opening,
        inwardQty: inq,
        outwardQty: outq,
        netChange: net,
        closingQty: closing,
        movementsCount: Number(r.mov_cnt || 0),
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'unit', label: 'Unit', sortable: true },
      { key: 'openingQty', label: 'Period Opening', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'inwardQty', label: 'Inward (+)', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'outwardQty', label: 'Outward (-)', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'netChange', label: 'Net Delta', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'closingQty', label: 'Closing Stock', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'movementsCount', label: 'Audit Entries', align: 'right', format: 'number', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'stock_detail_movement',
      title: 'Stock Detail (Period Movement Summary)',
      subtitle: `Item-Wise Stock Inward/Outward Ledger (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Tracked Items', value: String(rows.length), tone: 'blue' },
        { label: 'Total Inward Units', value: round2(rows.reduce((s, r) => s + r.inwardQty, 0)).toLocaleString('en-IN'), tone: 'emerald' },
        { label: 'Total Outward Units', value: round2(rows.reduce((s, r) => s + r.outwardQty, 0)).toLocaleString('en-IN'), tone: 'rose' },
        { label: 'Stock Movement Logs', value: String(rows.reduce((s, r) => s + r.movementsCount, 0)), tone: 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'itemName'),
    };
  }

  private queryItemStockCard(
    itemId: number | undefined,
    sDate: string,
    eDate: string,
    isAllTime: boolean
  ): ReportQueryResult {
    let targetId = itemId;
    if (!targetId) {
      const first = this.conn
        .prepare('SELECT item_id FROM kb_items WHERE item_is_active = 1 AND COALESCE(is_deleted, 0) = 0 AND item_type = 1 ORDER BY item_name ASC LIMIT 1')
        .get() as any;
      targetId = first?.item_id;
    }
    if (!targetId) {
      return {
        reportId: 'stock_ledger',
        title: 'Item Detail (Stock Card Ledger)',
        subtitle: 'No active inventory items found',
        dateRange: { startDate: sDate, endDate: eDate, isAllTime },
        kpis: [],
        columns: [],
        rows: [],
      };
    }

    const item = this.conn
      .prepare(`
        SELECT i.item_id, i.item_name,
          COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) as item_stock_quantity
        FROM kb_items i
        WHERE i.item_id = ? AND COALESCE(i.is_deleted, 0) = 0
      `)
      .get(targetId) as any;
    if (!item) {
      return {
        reportId: 'stock_ledger',
        title: 'Item Detail (Stock Card Ledger)',
        subtitle: `Item #${targetId} not found`,
        dateRange: { startDate: sDate, endDate: eDate, isAllTime },
        kpis: [],
        columns: [],
        rows: [],
      };
    }

    const movRows = this.conn
      .prepare(`
        SELECT
          m.movement_id,
          SUBSTR(COALESCE(t.txn_date, m.created_at), 1, 10) as mdate,
          m.movement_type,
          COALESCE(s.store_name, 'Main Warehouse') as store_name,
          COALESCE(NULLIF(m.reference_number, ''), t.txn_ref_number_char, 'LOG-' || m.movement_id) as ref_no,
          m.quantity_delta,
          m.balance_after,
          COALESCE(m.notes, '') as notes,
          m.reference_txn_id as txn_id,
          t.txn_type
        FROM kb_stock_movements m
        LEFT JOIN stores s ON m.store_id = s.store_id
        LEFT JOIN kb_transactions t ON m.reference_txn_id = t.txn_id
        WHERE m.item_id = ? AND COALESCE(m.is_deleted, 0) = 0
          AND (t.txn_id IS NULL OR (t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND t.txn_type NOT IN (24, 27, 28, 30, 83)))
          AND DATE(SUBSTR(COALESCE(t.txn_date, m.created_at), 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY mdate ASC, m.movement_id ASC
      `)
      .all(targetId, sDate, eDate) as any[];

    let rows: Record<string, any>[];
    if (movRows.length > 0) {
      rows = movRows.map((m) => ({
        txnId: m.txn_id || undefined,
        txnType: m.txn_type || undefined,
        date: m.mdate,
        movementType: m.movement_type,
        godown: m.store_name,
        refNo: m.ref_no,
        inQty: m.quantity_delta > 0 ? round2(m.quantity_delta) : 0,
        outQty: m.quantity_delta < 0 ? round2(-m.quantity_delta) : 0,
        balanceAfter: round2(m.balance_after),
        notes: m.notes || '—',
      }));
    } else {
      // Fallback to kb_lineitems strictly filtered by date
      const lineRows = this.conn
        .prepare(`
          SELECT
            t.txn_id, t.txn_type, SUBSTR(t.txn_date, 1, 10) as tdate,
            COALESCE(t.txn_ref_number_char, 'TXN-' || t.txn_id) as ref_no,
            COALESCE(s.store_name, 'Main Warehouse') as store_name,
            COALESCE(n.full_name, 'Party') as party_name,
            CASE WHEN t.txn_type IN (2, 21) THEN l.quantity ELSE 0 END as in_q,
            CASE WHEN t.txn_type IN (1, 101, 23) THEN l.quantity ELSE 0 END as out_q
          FROM kb_lineitems l
          JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
          LEFT JOIN stores s ON COALESCE(l.lineitem_store_id, t.store_id, 1) = s.store_id
          LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
          WHERE l.item_id = ? AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
            AND t.txn_type IN (1, 101, 2, 21, 23)
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ORDER BY tdate ASC, t.txn_id ASC
        `)
        .all(targetId, sDate, eDate) as any[];
      let run = 0;
      rows = lineRows.map((l) => {
        run = round2(run + (l.in_q || 0) - (l.out_q || 0));
        return {
          txnId: l.txn_id,
          txnType: l.txn_type,
          date: l.tdate,
          movementType: TXN_TYPE_NAMES[l.txn_type] || 'Transaction',
          godown: l.store_name,
          refNo: l.ref_no,
          inQty: round2(l.in_q),
          outQty: round2(l.out_q),
          balanceAfter: run,
          notes: l.party_name,
        };
      });
    }

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'movementType', label: 'Movement Type', format: 'badge', sortable: true },
      { key: 'godown', label: 'Warehouse', sortable: true },
      { key: 'refNo', label: 'Reference #', sortable: true },
      { key: 'inQty', label: 'In (+)', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'outQty', label: 'Out (-)', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'balanceAfter', label: 'Running Stock', align: 'right', format: 'number', sortable: true },
      { key: 'notes', label: 'Notes / Party', sortable: true },
    ];

    return {
      reportId: 'stock_ledger',
      title: `Item Stock Card — ${item.item_name}`,
      subtitle: `Warehouse Stock Audit Trail (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Audit Entries', value: String(rows.length), tone: 'blue' },
        { label: 'Period Inward (+)', value: round2(rows.reduce((s, r) => s + r.inQty, 0)).toLocaleString('en-IN'), tone: 'emerald' },
        { label: 'Period Outward (-)', value: round2(rows.reduce((s, r) => s + r.outQty, 0)).toLocaleString('en-IN'), tone: 'rose' },
        { label: 'Current Live Stock', value: round2(item.item_stock_quantity).toLocaleString('en-IN'), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private querySalePurchaseByCategory(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(c.category_name, 'General') as category_name,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN l.quantity ELSE 0 END), 0.0) as sale_qty,
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN l.total_amount ELSE 0 END), 0.0) as sale_val,
          COALESCE(SUM(CASE WHEN t.txn_type = 2 THEN l.quantity ELSE 0 END), 0.0) as pur_qty,
          COALESCE(SUM(CASE WHEN t.txn_type = 2 THEN l.total_amount ELSE 0 END), 0.0) as pur_val
        FROM kb_item_categories c
        LEFT JOIN kb_items i ON i.category_id = c.category_id AND i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0
        LEFT JOIN kb_lineitems l ON l.item_id = i.item_id AND COALESCE(l.is_deleted, 0) = 0
        LEFT JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY c.category_id, c.category_name
        ORDER BY sale_val DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => ({
      category: r.category_name,
      saleQty: round2(r.sale_qty),
      saleVal: round2(r.sale_val),
      purQty: round2(r.pur_qty),
      purVal: round2(r.pur_val),
    }));

    const columns: ReportColumnDef[] = [
      { key: 'category', label: 'Item Category', sortable: true },
      { key: 'saleQty', label: 'Sale Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'saleVal', label: 'Sale Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'purQty', label: 'Purchase Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'purVal', label: 'Purchase Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'sale_purchase_by_category',
      title: 'Sale / Purchase by Item Category',
      subtitle: `Category-Wise Sales & Purchase Volume (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Categories', value: String(rows.length), tone: 'blue' },
        { label: 'Total Sale Value', value: inr(rows.reduce((s, r) => s + r.saleVal, 0)), tone: 'emerald' },
        { label: 'Total Purchase Value', value: inr(rows.reduce((s, r) => s + r.purVal, 0)), tone: 'amber' },
        { label: 'Total Units Traded', value: round2(rows.reduce((s, r) => s + r.saleQty + r.purQty, 0)).toLocaleString('en-IN'), tone: 'neutral' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'category'),
    };
  }

  private queryStockSummaryByCategory(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(c.category_name, 'General') as category_name,
          COUNT(i.item_id) as sku_count,
          COALESCE(SUM(COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0)), 0.0) as closing_qty,
          COALESCE(SUM(COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) * COALESCE(i.item_purchase_unit_price, 0.0)), 0.0) as stock_val
        FROM kb_item_categories c
        LEFT JOIN kb_items i ON i.category_id = c.category_id AND i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0 AND i.item_type = 1
        GROUP BY c.category_id, c.category_name
        ORDER BY stock_val DESC
      `)
      .all() as any[];

    const grandVal = raw.reduce((s, r) => s + Number(r.stock_val || 0), 0);
    const rows = raw.map((r) => {
      const val = round2(r.stock_val);
      return {
        category: r.category_name,
        skuCount: Number(r.sku_count || 0),
        closingQty: round2(r.closing_qty),
        stockValue: val,
        sharePct: grandVal > 0 ? round2((val / grandVal) * 100) : 0,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'category', label: 'Item Category', sortable: true },
      { key: 'skuCount', label: 'Active SKUs', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'closingQty', label: 'Closing Stock Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'stockValue', label: 'Stock Valuation (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'sharePct', label: 'Value Share (%)', align: 'right', format: 'percent', sortable: true },
    ];

    return {
      reportId: 'stock_summary_by_category',
      title: 'Stock Summary by Item Category',
      subtitle: 'Category-Level Live Inventory Valuation',
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Categories', value: String(rows.length), tone: 'blue' },
        { label: 'Total Active SKUs', value: String(rows.reduce((s, r) => s + r.skuCount, 0)), tone: 'neutral' },
        { label: 'Total Units in Hand', value: round2(rows.reduce((s, r) => s + r.closingQty, 0)).toLocaleString('en-IN'), tone: 'amber' },
        { label: 'Total Stock Value', value: inr(grandVal), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'category'),
    };
  }

  private queryItemDiscountReport(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          COALESCE(i.item_name, l.item_name, 'Item') as item_name,
          COUNT(DISTINCT t.txn_id) as bill_count,
          COALESCE(SUM(l.quantity), 0.0) as qty,
          COALESCE(SUM(l.quantity * l.priceperunit), 0.0) as gross_val,
          COALESCE(SUM(COALESCE(l.lineitem_discount_amount, 0.0)), 0.0) as disc_amt
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(i.item_name, l.item_name, 'Item')
        HAVING disc_amt > 0 OR gross_val > 0
        ORDER BY disc_amt DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const gross = round2(r.gross_val);
      const disc = round2(r.disc_amt);
      return {
        itemName: r.item_name,
        billCount: Number(r.bill_count || 0),
        qty: round2(r.qty),
        grossValue: gross,
        discountAmt: disc,
        avgDiscPct: gross > 0 ? round2((disc / gross) * 100) : 0,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'billCount', label: 'Invoices', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'qty', label: 'Units Sold', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'grossValue', label: 'Gross Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'discountAmt', label: 'Discount Given (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'avgDiscPct', label: 'Avg Disc (%)', align: 'right', format: 'percent', sortable: true },
    ];

    return {
      reportId: 'item_discount_report',
      title: 'Item-Wise Discount Report',
      subtitle: `Line-Item Discount Analytics (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Discounted Items', value: String(rows.filter((r) => r.discountAmt > 0).length), tone: 'blue' },
        { label: 'Gross Item Sales', value: inr(rows.reduce((s, r) => s + r.grossValue, 0)), tone: 'neutral' },
        { label: 'Total Item Discounts', value: inr(rows.reduce((s, r) => s + r.discountAmt, 0)), tone: 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'itemName'),
    };
  }

  private queryBatchExpiryReport(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const today = todayLocalYMD();
    const todayMs = new Date(today).getTime();

    const raw = this.conn
      .prepare(`
        SELECT
          b.batch_number,
          COALESCE(i.item_name, 'Item #' || b.item_id) as item_name,
          COALESCE(s.store_name, 'Main Warehouse') as godown,
          COALESCE(b.mfg_date, '') as mfg_date,
          COALESCE(b.expiry_date, '') as expiry_date,
          COALESCE(b.available_qty, 0.0) as qty,
          COALESCE(b.mrp, 0.0) as mrp,
          COALESCE(b.purchase_price, i.item_purchase_unit_price, 0.0) as pur_price
        FROM kb_item_batches b
        LEFT JOIN kb_items i ON b.item_id = i.item_id
        LEFT JOIN stores s ON b.store_id = s.store_id
        WHERE COALESCE(b.is_active, 1) = 1 AND COALESCE(i.is_deleted, 0) = 0 AND COALESCE(s.is_deleted, 0) = 0
        ORDER BY CASE WHEN b.expiry_date IS NULL OR b.expiry_date = '' THEN 1 ELSE 0 END, b.expiry_date ASC
      `)
      .all() as any[];

    const rows = raw.map((r) => {
      let daysText = 'No Expiry';
      let status = 'Healthy';
      const expYmd = cleanYMD(r.expiry_date);
      if (expYmd) {
        const expMs = new Date(expYmd).getTime();
        const days = Math.floor((expMs - todayMs) / 86400000);
        if (days < 0) {
          daysText = `${days}d`;
          status = 'Expired';
        } else if (days <= 30) {
          daysText = `${days}d`;
          status = 'Expiring Soon';
        } else {
          daysText = `${days}d`;
          status = 'Healthy';
        }
      }
      const qty = round2(r.qty);
      return {
        batchNo: r.batch_number,
        itemName: r.item_name,
        godown: r.godown,
        mfgDate: r.mfg_date || '—',
        expiryDate: r.expiry_date || '—',
        daysToExpiry: daysText,
        qty,
        mrp: round2(r.mrp),
        batchValue: round2(qty * (r.pur_price || 0)),
        status,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'batchNo', label: 'Batch #', sortable: true },
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'godown', label: 'Godown', sortable: true },
      { key: 'mfgDate', label: 'MFG Date', format: 'date', sortable: true },
      { key: 'expiryDate', label: 'Expiry Date', format: 'date', sortable: true },
      { key: 'daysToExpiry', label: 'Shelf Life', align: 'center', sortable: true },
      { key: 'qty', label: 'Available Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'mrp', label: 'MRP (₹)', align: 'right', format: 'currency', sortable: true },
      { key: 'batchValue', label: 'Batch Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'batch_expiry_report',
      title: 'Batch & Expiry Lifecycle Report',
      subtitle: 'All Active Manufacturing Batches Across Warehouses',
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Active Batches', value: String(rows.length), tone: 'blue' },
        { label: 'Expired Batches', value: String(rows.filter((r) => r.status === 'Expired').length), tone: 'rose' },
        { label: 'Expiring <= 30 Days', value: String(rows.filter((r) => r.status === 'Expiring Soon').length), tone: 'amber' },
        { label: 'Batch Stock Value', value: inr(rows.reduce((s, r) => s + r.batchValue, 0)), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'batchNo'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 5. BUSINESS STATUS & BANKING
  // ------------------------------------------------------------------

  private queryAccountStatementReport(
    accountId: number | undefined,
    sDate: string,
    eDate: string,
    isAllTime: boolean,
    isCash: boolean
  ): ReportQueryResult {
    let targetId = isCash ? 1 : accountId;
    if (!targetId) {
      const firstBank = this.conn
        .prepare('SELECT account_id FROM kb_bank_accounts WHERE account_id > 1 AND is_active = 1 ORDER BY is_default DESC, account_id ASC LIMIT 1')
        .get() as any;
      targetId = firstBank?.account_id || 1;
    }

    const bankingRepo = new BankingRepository(this.conn);
    const stmt = bankingRepo.getAccountStatement(targetId!, isAllTime ? undefined : { startDate: sDate, endDate: eDate });

    const rows = stmt.entries.map((e) => ({
      txnId: e.txn_id || undefined,
      txnType: e.txn_type || undefined,
      date: e.entry_date,
      type: e.type_label,
      refNo: e.ref_number,
      partyOrDesc: e.party_or_desc,
      deposit: round2(e.deposit_amount),
      withdrawal: round2(e.withdrawal_amount),
      runningBalance: round2(e.running_balance),
    }));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'type', label: 'Voucher Type', format: 'badge', sortable: true },
      { key: 'refNo', label: 'Ref #', sortable: true },
      { key: 'partyOrDesc', label: 'Party / Description', sortable: true },
      { key: 'deposit', label: 'Deposit / In (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'withdrawal', label: 'Withdrawal / Out (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'runningBalance', label: 'Running Balance (₹)', align: 'right', format: 'currency', sortable: true },
    ];

    return {
      reportId: isCash ? 'cash_in_hand_statement' : 'bank_statement',
      title: isCash ? 'Cash-in-Hand Statement' : `Bank Statement — ${stmt.account.account_name}`,
      subtitle: `${stmt.account.bank_name ? `${stmt.account.bank_name} • ` : ''}${isAllTime ? 'All Time' : `${sDate} to ${eDate}`}`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Opening Balance', value: inr(stmt.openingBalance), tone: 'blue' },
        { label: 'Total Deposits (+)', value: inr(stmt.totalDeposits), tone: 'emerald' },
        { label: 'Total Withdrawals (-)', value: inr(stmt.totalWithdrawals), tone: 'rose' },
        { label: 'Current Live Balance', value: inr(stmt.closingBalance), tone: stmt.closingBalance >= 0 ? 'emerald' : 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryDiscountReport(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as tdate,
          COALESCE(t.txn_ref_number_char, 'INV-' || t.txn_id) as ref_no,
          COALESCE(n.full_name, 'Cash Customer') as party_name,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as total_amount,
          COALESCE(t.txn_discount_amount, 0.0) as bill_disc,
          COALESCE((SELECT SUM(COALESCE(l.lineitem_discount_amount, 0.0)) FROM kb_lineitems l WHERE l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0), 0.0) as item_disc
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type IN (1, 101, 2) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY tdate DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw
      .map((r) => {
        const billDisc = round2(r.bill_disc);
        const itemDisc = round2(r.item_disc);
        const totDisc = round2(billDisc + itemDisc);
        const netTotal = round2(r.total_amount);
        return {
          txnId: r.txn_id,
          txnType: r.txn_type,
          date: r.tdate,
          refNo: r.ref_no,
          voucherType: r.txn_type === 2 ? 'Purchase Discount' : 'Sale Discount',
          partyName: r.party_name,
          billDiscount: billDisc,
          itemDiscount: itemDisc,
          totalDiscount: totDisc,
          netBillTotal: netTotal,
        };
      })
      .filter((r) => r.totalDiscount > 0);

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'refNo', label: 'Bill #', sortable: true },
      { key: 'voucherType', label: 'Direction', format: 'badge', sortable: true },
      { key: 'partyName', label: 'Party Name', sortable: true },
      { key: 'itemDiscount', label: 'Line Discounts (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'billDiscount', label: 'Bill Discount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'totalDiscount', label: 'Total Discount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'netBillTotal', label: 'Net Bill Total (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    const totSalesDisc = round2(rows.filter((r) => r.voucherType === 'Sale Discount').reduce((s, r) => s + r.totalDiscount, 0));
    const totPurDisc = round2(rows.filter((r) => r.voucherType === 'Purchase Discount').reduce((s, r) => s + r.totalDiscount, 0));

    return {
      reportId: 'discount_report',
      title: 'Discount Report (Bill & Line-Item)',
      subtitle: `Discounts Granted & Received (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Bills with Discount', value: String(rows.length), tone: 'blue' },
        { label: 'Sale Discounts Allowed', value: inr(totSalesDisc), tone: 'rose' },
        { label: 'Purchase Discounts Recd', value: inr(totPurDisc), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryChequesRegister(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          c.cheque_id,
          c.cheque_number,
          SUBSTR(c.cheque_date, 1, 10) as cheque_date,
          SUBSTR(COALESCE(c.cleared_date, ''), 1, 10) as cleared_date,
          c.direction,
          c.bank_name,
          c.amount,
          c.status,
          COALESCE(n.full_name, 'Counter Party') as party_name,
          COALESCE(b.account_name, b.account_display_name, '—') as target_bank
        FROM kb_cheque_register c
        LEFT JOIN kb_names n ON c.party_id = n.name_id
        LEFT JOIN kb_bank_accounts b ON c.target_bank_id = b.account_id
        WHERE COALESCE(c.is_deleted, 0) = 0
          AND DATE(SUBSTR(c.cheque_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY c.cheque_date DESC, c.cheque_id DESC
      `)
      .all(sDate, eDate) as any[];

    const statusMap: Record<number, string> = {
      1: 'Pending Deposit',
      2: 'Deposited',
      3: 'Cleared',
      4: 'Bounced',
    };

    const rows = raw.map((r) => ({
      chequeDate: r.cheque_date,
      chequeNo: r.cheque_number,
      direction: r.direction === 'INWARD' ? 'Inward (Recd)' : 'Outward (Issued)',
      partyName: r.party_name,
      bankName: r.bank_name || '—',
      targetBank: r.target_bank,
      clearedDate: r.cleared_date || '—',
      amount: round2(r.amount),
      status: statusMap[r.status] || 'Pending',
    }));

    const columns: ReportColumnDef[] = [
      { key: 'chequeDate', label: 'Cheque Date', format: 'date', sortable: true },
      { key: 'chequeNo', label: 'Cheque #', sortable: true },
      { key: 'direction', label: 'Direction', format: 'badge', sortable: true },
      { key: 'partyName', label: 'Party', sortable: true },
      { key: 'bankName', label: 'Drawn On Bank', sortable: true },
      { key: 'targetBank', label: 'Account', sortable: true },
      { key: 'clearedDate', label: 'Cleared Date', format: 'date', sortable: true },
      { key: 'amount', label: 'Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    const pendingAmt = round2(rows.filter((r) => r.status === 'Pending Deposit' || r.status === 'Deposited').reduce((s, r) => s + r.amount, 0));
    const clearedAmt = round2(rows.filter((r) => r.status === 'Cleared').reduce((s, r) => s + r.amount, 0));

    return {
      reportId: 'cheques_pdc_register',
      title: 'Cheques & PDC Register',
      subtitle: `Inward & Outward Cheque Lifecycle (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Total Cheques', value: String(rows.length), tone: 'blue' },
        { label: 'Open / PDC Amount', value: inr(pendingAmt), tone: 'amber' },
        { label: 'Cleared Amount', value: inr(clearedAmt), tone: 'emerald' },
        { label: 'Bounced Count', value: String(rows.filter((r) => r.status === 'Bounced').length), tone: 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'chequeDate'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 6. TAXES (GST, TDS & TCS)
  // ------------------------------------------------------------------

  private queryGstTaxSummary(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const agg = this.conn
      .prepare(`
        SELECT
          txn_type,
          COUNT(*) as docs,
          COALESCE(SUM(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END), 0.0) as tot_val,
          COALESCE(SUM(COALESCE(txn_tax_amount, 0.0)), 0.0) as tax,
          COALESCE(SUM(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount/2.0, 2) ELSE COALESCE(txn_cgst_amount, 0.0) END), 0.0) as cgst,
          COALESCE(SUM(CASE WHEN COALESCE(txn_cgst_amount,0)=0 AND COALESCE(txn_sgst_amount,0)=0 AND COALESCE(txn_igst_amount,0)=0 AND COALESCE(txn_tax_amount,0)>0 THEN ROUND(txn_tax_amount - ROUND(txn_tax_amount/2.0, 2), 2) ELSE COALESCE(txn_sgst_amount, 0.0) END), 0.0) as sgst,
          COALESCE(SUM(COALESCE(txn_igst_amount, 0.0)), 0.0) as igst,
          COALESCE(SUM(COALESCE(txn_cess_amount, 0.0)), 0.0) as cess
        FROM kb_transactions
        WHERE (txn_type IN (1, 101, 21, 2, 23) OR (txn_type = 7 AND COALESCE(txn_tax_amount, 0.0) > 0 AND COALESCE(txn_itc_applicable, 1) = 1))
          AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY txn_type
      `)
      .all(sDate, eDate) as any[];

    const byType = new Map<number, any>(agg.map((a) => [a.txn_type, a]));
    const sumTypes = (types: number[]) => {
      let docs = 0, taxable = 0, cgst = 0, sgst = 0, igst = 0, cess = 0, tax = 0;
      for (const t of types) {
        const r = byType.get(t);
        if (!r) continue;
        docs += Number(r.docs || 0);
        taxable += (r.tot_val || 0) - (r.tax || 0);
        cgst += r.cgst || 0;
        sgst += r.sgst || 0;
        igst += r.igst || 0;
        cess += r.cess || 0;
        tax += r.tax || 0;
      }
      return { docs, taxable: round2(taxable), cgst: round2(cgst), sgst: round2(sgst), igst: round2(igst), cess: round2(cess), tax: round2(tax) };
    };

    const sales = sumTypes([1, 101]);
    const saleRet = sumTypes([21]);
    const pur = sumTypes([2, 7]);
    const purRet = sumTypes([23]);

    const netOutput = round2(sales.tax - saleRet.tax);
    const netInput = round2(pur.tax - purRet.tax);
    const netPayable = round2(netOutput - netInput);

    const rows = [
      { particular: 'Output Tax — Sales & POS', docs: sales.docs, taxable: sales.taxable, cgst: sales.cgst, sgst: sales.sgst, igst: sales.igst, cess: sales.cess, totalGst: sales.tax },
      { particular: 'Less: Sale Returns (Credit Notes)', docs: saleRet.docs, taxable: -saleRet.taxable, cgst: -saleRet.cgst, sgst: -saleRet.sgst, igst: -saleRet.igst, cess: -saleRet.cess, totalGst: -saleRet.tax },
      { particular: 'Input Tax Credit (Purchases)', docs: pur.docs, taxable: pur.taxable, cgst: pur.cgst, sgst: pur.sgst, igst: pur.igst, cess: pur.cess, totalGst: pur.tax },
      { particular: 'Less: Purchase Returns (Debit Notes)', docs: purRet.docs, taxable: -purRet.taxable, cgst: -purRet.cgst, sgst: -purRet.sgst, igst: -purRet.igst, cess: -purRet.cess, totalGst: -purRet.tax },
      {
        particular: 'NET GST PAYABLE / (ITC CARRY FORWARD)',
        docs: sales.docs + pur.docs,
        taxable: round2(sales.taxable - saleRet.taxable),
        cgst: round2((sales.cgst - saleRet.cgst) - (pur.cgst - purRet.cgst)),
        sgst: round2((sales.sgst - saleRet.sgst) - (pur.sgst - purRet.sgst)),
        igst: round2((sales.igst - saleRet.igst) - (pur.igst - purRet.igst)),
        cess: round2((sales.cess - saleRet.cess) - (pur.cess - purRet.cess)),
        totalGst: netPayable,
      },
    ];

    const columns: ReportColumnDef[] = [
      { key: 'particular', label: 'GST Component', sortable: false },
      { key: 'docs', label: 'Docs', align: 'right', format: 'number', sortable: false },
      { key: 'taxable', label: 'Taxable Turnover (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'cgst', label: 'CGST (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'sgst', label: 'SGST (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'igst', label: 'IGST (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'cess', label: 'Cess (₹)', align: 'right', format: 'currency', sortable: false },
      { key: 'totalGst', label: 'Total GST (₹)', align: 'right', format: 'currency', sortable: false },
    ];

    return {
      reportId: 'gst_tax_summary',
      title: 'GST Tax Summary (Output vs ITC)',
      subtitle: `Net Statutory Liability Overview (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Net Output GST', value: inr(netOutput), tone: 'amber' },
        { label: 'Net Input ITC', value: inr(netInput), tone: 'emerald' },
        { label: 'Net GST Payable', value: inr(netPayable), tone: netPayable > 0 ? 'rose' : 'emerald' },
      ],
      columns,
      rows,
    };
  }

  private queryGstRateReport(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          CASE WHEN t.txn_type IN (1, 101, 21) THEN 'Outward (Sales)' ELSE 'Inward (Purchases)' END as direction,
          COALESCE(tc.tax_rate, 0.0) as rate_pct,
          COUNT(DISTINCT t.txn_id) as doc_cnt,
          COALESCE(SUM(CASE WHEN t.txn_type IN (21, 23) THEN -COALESCE(l.lineitem_taxable_amount, l.total_amount - COALESCE(l.lineitem_tax_amount,0))
            ELSE COALESCE(l.lineitem_taxable_amount, l.total_amount - COALESCE(l.lineitem_tax_amount,0)) END), 0.0) as taxable,
          COALESCE(SUM(CASE WHEN t.txn_type IN (21, 23) THEN -COALESCE(l.lineitem_tax_amount,0) ELSE COALESCE(l.lineitem_tax_amount,0) END), 0.0) as tax_amt,
          COALESCE(SUM(CASE WHEN t.txn_type IN (21, 23) THEN -(CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount/2.0, 2) ELSE COALESCE(l.lineitem_cgst_amount,0) END)
            ELSE (CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount/2.0, 2) ELSE COALESCE(l.lineitem_cgst_amount,0) END) END), 0.0) as cgst,
          COALESCE(SUM(CASE WHEN t.txn_type IN (21, 23) THEN -(CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount - ROUND(l.lineitem_tax_amount/2.0, 2), 2) ELSE COALESCE(l.lineitem_sgst_amount,0) END)
            ELSE (CASE WHEN COALESCE(l.lineitem_cgst_amount,0)=0 AND COALESCE(l.lineitem_sgst_amount,0)=0 AND COALESCE(l.lineitem_igst_amount,0)=0 AND COALESCE(l.lineitem_tax_amount,0)>0 THEN ROUND(l.lineitem_tax_amount - ROUND(l.lineitem_tax_amount/2.0, 2), 2) ELSE COALESCE(l.lineitem_sgst_amount,0) END) END), 0.0) as sgst,
          COALESCE(SUM(CASE WHEN t.txn_type IN (21, 23) THEN -COALESCE(l.lineitem_igst_amount,0) ELSE COALESCE(l.lineitem_igst_amount,0) END), 0.0) as igst
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_tax_code tc ON l.lineitem_tax_id = tc.tax_code_id
        WHERE t.txn_type IN (1, 101, 21, 2, 23) AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY direction, rate_pct
        ORDER BY direction DESC, rate_pct ASC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const tax = round2(r.tax_amt);
      let c = round2(r.cgst);
      let s = round2(r.sgst);
      const ig = round2(r.igst);
      if (tax !== 0 && c === 0 && s === 0 && ig === 0) {
        c = round2(tax / 2);
        s = round2(tax - c);
      }
      return {
        direction: r.direction,
        slab: `${round2(r.rate_pct)}% GST`,
        docCount: Number(r.doc_cnt || 0),
        taxableValue: round2(r.taxable),
        cgst: c,
        sgst: s,
        igst: ig,
        totalTax: tax,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'direction', label: 'Supply Type', format: 'badge', sortable: true },
      { key: 'slab', label: 'Tax Slab', sortable: true },
      { key: 'docCount', label: 'Invoices', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'taxableValue', label: 'Taxable Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'cgst', label: 'CGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'sgst', label: 'SGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'igst', label: 'IGST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'totalTax', label: 'Total Tax (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    const outTax = round2(rows.filter((r) => r.direction.startsWith('Outward')).reduce((s, r) => s + r.totalTax, 0));
    const inTax = round2(rows.filter((r) => r.direction.startsWith('Inward')).reduce((s, r) => s + r.totalTax, 0));

    return {
      reportId: 'gst_rate_report',
      title: 'GST Rate / Tax Slab Report',
      subtitle: `Taxable Turnover & GST Grouped by Slab (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Active Tax Slabs', value: String(new Set(rows.map((r) => r.slab)).size), tone: 'blue' },
        { label: 'Outward Slab Tax', value: inr(outTax), tone: 'amber' },
        { label: 'Inward Slab ITC', value: inr(inTax), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'direction'),
    };
  }

  private queryTdsTcsReport(
    mode: 'TDS_PAYABLE' | 'TDS_RECEIVABLE' | 'TCS_27EQ',
    sDate: string,
    eDate: string,
    isAllTime: boolean
  ): ReportQueryResult {
    const accountCode = mode === 'TDS_PAYABLE' ? '2040' : '1080';
    const raw = this.conn
      .prepare(`
        SELECT
          SUBSTR(e.entry_date, 1, 10) as edate,
          e.entry_number,
          COALESCE(NULLIF(e.party_name, ''), a.account_name) as party_name,
          COALESCE(NULLIF(l.narration, ''), e.notes, a.account_name) as narration,
          COALESCE(l.debit_amount, 0.0) as debit,
          COALESCE(l.credit_amount, 0.0) as credit
        FROM journal_entry_lines l
        JOIN journal_entries e ON l.entry_id = e.entry_id
        JOIN chart_of_accounts a ON l.account_id = a.account_id
        WHERE COALESCE(e.is_cancelled, 0) = 0
          AND COALESCE(e.is_deleted, 0) = 0
          AND COALESCE(l.is_deleted, 0) = 0
          AND COALESCE(a.is_deleted, 0) = 0
          AND (a.account_code = ? OR LOWER(l.narration) LIKE ?)
          AND DATE(SUBSTR(e.entry_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY edate DESC, l.line_id DESC
      `)
      .all(accountCode, mode === 'TCS_27EQ' ? '%tcs%' : '%tds%', sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const dr = round2(r.debit);
      const cr = round2(r.credit);
      const net = mode === 'TDS_PAYABLE' ? round2(cr - dr) : round2(dr - cr);
      return {
        date: r.edate,
        voucherNo: r.entry_number,
        partyName: r.party_name,
        particulars: r.narration,
        debit: dr,
        credit: cr,
        netTax: net,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'voucherNo', label: 'Voucher #', sortable: true },
      { key: 'partyName', label: 'Deductee / Party', sortable: true },
      { key: 'particulars', label: 'Section / Particulars', sortable: true },
      { key: 'debit', label: 'Debit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'credit', label: 'Credit (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'netTax', label: 'Net Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    const reportId: ReportType =
      mode === 'TDS_PAYABLE' ? 'tds_payable' : mode === 'TDS_RECEIVABLE' ? 'tds_receivable' : 'tcs_form_27eq';

    return {
      reportId,
      title:
        mode === 'TDS_PAYABLE'
          ? 'TDS Payable Register'
          : mode === 'TDS_RECEIVABLE'
            ? 'TDS Receivable Register'
            : 'TCS Receivable & Form 27EQ Summary',
      subtitle: `Direct Tax Deductions & Collections Ledger (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Statutory Entries', value: String(rows.length), tone: 'blue' },
        { label: 'Total Debit', value: inr(rows.reduce((s, r) => s + r.debit, 0)), tone: 'neutral' },
        { label: 'Total Credit', value: inr(rows.reduce((s, r) => s + r.credit, 0)), tone: 'neutral' },
        { label: 'Net TDS / TCS Balance', value: inr(rows.reduce((s, r) => s + r.netTax, 0)), tone: 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 7. EXPENSE REPORTS
  // ------------------------------------------------------------------

  private queryExpenseRegister(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as edate,
          COALESCE(t.txn_ref_number_char, 'EXP-' || t.txn_id) as ref_no,
          COALESCE(ec.category_name, 'General Expense') as category_name,
          COALESCE(n.full_name, t.txn_description, 'Direct Paid') as vendor_or_note,
          COALESCE(pt.payment_type_name, 'Cash') as payment_mode,
          COALESCE(t.txn_tax_amount, 0.0) as tax_amt,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as total_amt,
          COALESCE(t.txn_description, '') as notes
        FROM kb_transactions t
        LEFT JOIN kb_expense_categories ec ON t.expense_category_id = ec.category_id
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_paymentTypes pt ON t.txn_payment_type_id = pt.payment_type_id
        WHERE t.txn_type = 7 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY edate DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => ({
      txnId: r.txn_id,
      txnType: r.txn_type,
      date: r.edate,
      refNo: r.ref_no,
      category: r.category_name,
      paidTo: r.vendor_or_note,
      paymentMode: r.payment_mode,
      tax: round2(r.tax_amt),
      amount: round2(r.total_amt),
      notes: r.notes || '—',
    }));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'refNo', label: 'Voucher #', sortable: true },
      { key: 'category', label: 'Category', format: 'badge', sortable: true },
      { key: 'paidTo', label: 'Vendor / Paid To', sortable: true },
      { key: 'paymentMode', label: 'Mode', sortable: true },
      { key: 'tax', label: 'GST (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'amount', label: 'Total Expense (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'notes', label: 'Notes', sortable: true },
    ];

    const totalExp = round2(rows.reduce((s, r) => s + r.amount, 0));
    const totalGst = round2(rows.reduce((s, r) => s + r.tax, 0));

    return {
      reportId: 'expense_register',
      title: 'Expense Register',
      subtitle: `All Operating Expenses (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Expense Vouchers', value: String(rows.length), tone: 'blue' },
        { label: 'GST Input on Expenses', value: inr(totalGst), tone: 'amber' },
        { label: 'Total Expenditure', value: inr(totalExp), tone: 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryExpenseCategorySummary(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          c.category_name,
          COUNT(t.txn_id) as voucher_cnt,
          COALESCE(SUM(CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END), 0.0) as amount
        FROM kb_expense_categories c
        LEFT JOIN kb_transactions t ON t.expense_category_id = c.category_id
          AND t.txn_type = 7 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY c.category_id, c.category_name
        HAVING amount > 0
        ORDER BY amount DESC
      `)
      .all(sDate, eDate) as any[];

    const grandTotal = raw.reduce((s, r) => s + Number(r.amount || 0), 0);
    const rows = raw.map((r) => {
      const amt = round2(r.amount);
      return {
        category: r.category_name,
        voucherCount: Number(r.voucher_cnt || 0),
        amount: amt,
        sharePct: grandTotal > 0 ? round2((amt / grandTotal) * 100) : 0,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'category', label: 'Expense Category', sortable: true },
      { key: 'voucherCount', label: 'Vouchers', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'amount', label: 'Total Spend (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'sharePct', label: '% Share of Expense', align: 'right', format: 'percent', sortable: true },
    ];

    return {
      reportId: 'expense_category',
      title: 'Expense Category Summary',
      subtitle: `Operating Cost Distribution by Category (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Active Categories', value: String(rows.length), tone: 'blue' },
        { label: 'Total Vouchers', value: String(rows.reduce((s, r) => s + r.voucherCount, 0)), tone: 'neutral' },
        { label: 'Total Expenses', value: inr(grandTotal), tone: 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'category'),
    };
  }

  private queryExpenseItemReport(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as edate,
          COALESCE(t.txn_ref_number_char, 'EXP-' || t.txn_id) as ref_no,
          COALESCE(ec.category_name, 'General Expense') as category_name,
          COALESCE(NULLIF(l.item_name, ''), NULLIF(t.txn_description, ''), ec.category_name, 'Expense Item') as item_label,
          COALESCE(l.quantity, 1.0) as qty,
          COALESCE(l.priceperunit, CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) as rate,
          COALESCE(l.lineitem_tax_amount, t.txn_tax_amount, 0.0) as tax,
          COALESCE(l.total_amount, CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) as total_amt
        FROM kb_transactions t
        LEFT JOIN kb_lineitems l ON l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0
        LEFT JOIN kb_expense_categories ec ON t.expense_category_id = ec.category_id
        WHERE t.txn_type = 7 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY edate DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => ({
      txnId: r.txn_id,
      txnType: r.txn_type,
      date: r.edate,
      refNo: r.ref_no,
      category: r.category_name,
      expenseItem: r.item_label,
      qty: round2(r.qty),
      rate: round2(r.rate),
      tax: round2(r.tax),
      amount: round2(r.total_amt),
    }));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'refNo', label: 'Voucher #', sortable: true },
      { key: 'category', label: 'Category', sortable: true },
      { key: 'expenseItem', label: 'Expense Line Item', sortable: true },
      { key: 'qty', label: 'Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'rate', label: 'Rate (₹)', align: 'right', format: 'currency', sortable: true },
      { key: 'tax', label: 'Tax (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'amount', label: 'Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'expense_item_report',
      title: 'Expense Item Breakdown Report',
      subtitle: `Line-Item Cost Ledger (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Expense Lines', value: String(rows.length), tone: 'blue' },
        { label: 'Tax Amount', value: inr(rows.reduce((s, r) => s + r.tax, 0)), tone: 'amber' },
        { label: 'Total Cost', value: inr(rows.reduce((s, r) => s + r.amount, 0)), tone: 'rose' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 8. ORDER & CHALLAN REPORTS
  // ------------------------------------------------------------------

  private queryOrderOrChallanSummary(
    kind: 'SALE_ORDER' | 'PURCHASE_ORDER' | 'CHALLAN',
    sDate: string,
    eDate: string,
    isAllTime: boolean,
    refToday: string,
    params: ReportFilterParams
  ): ReportQueryResult {
    const txnType =
      kind === 'SALE_ORDER'
        ? TXN_TYPE_SALE_ORDER
        : kind === 'PURCHASE_ORDER'
          ? TXN_TYPE_PURCHASE_ORDER
          : TXN_TYPE_DELIVERY_CHALLAN;

    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as tdate,
          SUBSTR(COALESCE(t.txn_due_date, ''), 1, 10) as due_date,
          COALESCE(t.txn_ref_number_char, 'DOC-' || t.txn_id) as ref_no,
          COALESCE(n.full_name, 'Walk-In Party') as party_name,
          COALESCE(s.store_name, 'Main Warehouse') as store_name,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as total_amt,
          t.txn_status,
          (SELECT COUNT(*) FROM kb_transactions c WHERE c.converted_from_txn_id = t.txn_id AND c.txn_status != 4 AND COALESCE(c.is_deleted, 0) = 0) as converted_count
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN stores s ON COALESCE(t.store_id, 1) = s.store_id
        WHERE t.txn_type = ? AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY tdate DESC, t.txn_id DESC
      `)
      .all(txnType, sDate, eDate) as any[];

    let rows = raw.map((r) => {
      let status = 'Open';
      if (r.txn_status === 4) status = 'Cancelled';
      else if (Number(r.converted_count || 0) > 0 || r.txn_status === 3) status = kind === 'CHALLAN' ? 'Invoiced' : 'Converted';
      else if (r.due_date && r.due_date < refToday) status = 'Overdue';

      return {
        txnId: r.txn_id,
        txnType: r.txn_type,
        date: r.tdate,
        refNo: r.ref_no,
        partyName: r.party_name,
        godown: r.store_name,
        dueDate: r.due_date || '—',
        total: round2(r.total_amt),
        status,
      };
    });

    if (params.status && params.status !== 'ALL') {
      const st = params.status.toUpperCase();
      rows = rows.filter((r) => r.status.toUpperCase().includes(st));
    }

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Date', format: 'date', sortable: true },
      { key: 'refNo', label: kind === 'CHALLAN' ? 'Challan #' : 'Order #', sortable: true },
      { key: 'partyName', label: kind === 'PURCHASE_ORDER' ? 'Supplier' : 'Customer', sortable: true },
      { key: 'godown', label: 'Warehouse', sortable: true },
      { key: 'dueDate', label: 'Due / Delivery Date', format: 'date', sortable: true },
      { key: 'total', label: 'Order Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    const openVal = round2(rows.filter((r) => r.status === 'Open' || r.status === 'Overdue').reduce((s, r) => s + r.total, 0));
    const reportId: ReportType =
      kind === 'SALE_ORDER'
        ? 'sale_orders_summary'
        : kind === 'PURCHASE_ORDER'
          ? 'purchase_orders_summary'
          : 'delivery_challans_summary';

    return {
      reportId,
      title:
        kind === 'SALE_ORDER'
          ? 'Sale Orders Summary'
          : kind === 'PURCHASE_ORDER'
            ? 'Purchase Orders Summary'
            : 'Delivery Challans Summary',
      subtitle: `Commercial Order & Dispatch Tracker (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Total Documents', value: String(rows.length), tone: 'blue' },
        { label: 'Open / Pending Count', value: String(rows.filter((r) => r.status === 'Open' || r.status === 'Overdue').length), tone: 'amber' },
        { label: 'Pending Value', value: inr(openVal), tone: 'amber' },
        { label: 'Converted / Invoiced', value: String(rows.filter((r) => r.status === 'Converted' || r.status === 'Invoiced').length), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private querySaleOrderItems(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as odate,
          COALESCE(t.txn_ref_number_char, 'SO-' || t.txn_id) as order_no,
          COALESCE(n.full_name, 'Customer') as customer_name,
          COALESCE(i.item_name, l.item_name, 'Item') as item_name,
          l.quantity as ordered_qty,
          l.priceperunit as rate,
          l.total_amount as line_val,
          (SELECT COUNT(*) FROM kb_transactions c WHERE c.converted_from_txn_id = t.txn_id AND c.txn_status != 4 AND COALESCE(c.is_deleted, 0) = 0) as converted_count
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type = ? AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY odate DESC, t.txn_id DESC
      `)
      .all(TXN_TYPE_SALE_ORDER, sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const ordQty = round2(r.ordered_qty);
      const isConverted = Number(r.converted_count || 0) > 0;
      const deliveredQty = isConverted ? ordQty : 0;
      const pendingQty = round2(Math.max(0, ordQty - deliveredQty));
      return {
        txnId: r.txn_id,
        txnType: r.txn_type,
        date: r.odate,
        orderNo: r.order_no,
        customerName: r.customer_name,
        itemName: r.item_name,
        orderedQty: ordQty,
        deliveredQty,
        pendingQty,
        rate: round2(r.rate),
        lineValue: round2(r.line_val),
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Order Date', format: 'date', sortable: true },
      { key: 'orderNo', label: 'Order #', sortable: true },
      { key: 'customerName', label: 'Customer', sortable: true },
      { key: 'itemName', label: 'Item Name', sortable: true },
      { key: 'orderedQty', label: 'Ordered Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'deliveredQty', label: 'Delivered Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'pendingQty', label: 'Pending Qty', align: 'right', format: 'number', sortable: true, sumInTotal: true },
      { key: 'rate', label: 'Rate (₹)', align: 'right', format: 'currency', sortable: true },
      { key: 'lineValue', label: 'Line Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
    ];

    return {
      reportId: 'sale_order_items',
      title: 'Sale Order Items Tracker',
      subtitle: `Ordered vs Delivered Item Quantities (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Order Line Items', value: String(rows.length), tone: 'blue' },
        { label: 'Total Ordered Qty', value: round2(rows.reduce((s, r) => s + r.orderedQty, 0)).toLocaleString('en-IN'), tone: 'neutral' },
        { label: 'Pending Fulfillment Qty', value: round2(rows.reduce((s, r) => s + r.pendingQty, 0)).toLocaleString('en-IN'), tone: 'amber' },
        { label: 'Total Line Value', value: inr(rows.reduce((s, r) => s + r.lineValue, 0)), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  // ------------------------------------------------------------------
  // QUERIES: 9. LOAN, ASSET & AUDIT REPORTS
  // ------------------------------------------------------------------

  private queryLoanAccounts(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          l.account_name,
          l.lender_borrower_name,
          l.loan_type,
          l.principal_amount,
          l.interest_rate,
          l.current_balance,
          l.is_closed,
          COALESCE(SUM(CASE WHEN COALESCE(lt.txn_kind, 'EMI') = 'EMI' THEN lt.principal_paid ELSE 0 END), 0.0) as principal_repaid,
          COALESCE(SUM(CASE WHEN COALESCE(lt.txn_kind, 'EMI') = 'EMI' THEN lt.interest_paid ELSE 0 END), 0.0) as interest_paid
        FROM kb_loans l
        LEFT JOIN kb_loan_transactions lt ON l.loan_id = lt.loan_id AND COALESCE(lt.is_deleted, 0) = 0
        WHERE COALESCE(l.is_deleted, 0) = 0
        GROUP BY l.loan_id
        ORDER BY l.is_closed ASC, l.current_balance DESC
      `)
      .all() as any[];

    const rows = raw.map((r) => ({
      accountName: r.account_name,
      party: r.lender_borrower_name,
      loanType: r.loan_type === 'LENT' ? 'Lent (Asset)' : 'Borrowed (Liability)',
      sanctioned: round2(r.principal_amount),
      interestRate: round2(r.interest_rate),
      principalRepaid: round2(r.principal_repaid),
      interestPaid: round2(r.interest_paid),
      remaining: round2(r.current_balance),
      status: Number(r.is_closed || 0) === 1 ? 'Closed' : 'Active',
    }));

    const columns: ReportColumnDef[] = [
      { key: 'accountName', label: 'Loan Account', sortable: true },
      { key: 'party', label: 'Bank / Lender / Borrower', sortable: true },
      { key: 'loanType', label: 'Type', format: 'badge', sortable: true },
      { key: 'sanctioned', label: 'Sanctioned (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'interestRate', label: 'Rate (%)', align: 'right', format: 'percent', sortable: true },
      { key: 'principalRepaid', label: 'Principal Paid (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'interestPaid', label: 'Interest Paid (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'remaining', label: 'Outstanding (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    const borrowedRem = round2(rows.filter((r) => r.loanType.startsWith('Borrowed')).reduce((s, r) => s + r.remaining, 0));

    return {
      reportId: 'loan_accounts',
      title: 'Loan Accounts Summary',
      subtitle: 'Term Loans, Interest Service & Principal Repayment Schedule',
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Loan Accounts', value: String(rows.length), tone: 'blue' },
        { label: 'Total Borrowed Outstanding', value: inr(borrowedRem), tone: 'rose' },
        { label: 'Principal Repaid', value: inr(rows.reduce((s, r) => s + r.principalRepaid, 0)), tone: 'emerald' },
        { label: 'Interest Serviced', value: inr(rows.reduce((s, r) => s + r.interestPaid, 0)), tone: 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'accountName'),
    };
  }

  private queryFixedAssets(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          asset_name,
          COALESCE(category, 'Machinery & Equipment') as category,
          SUBSTR(COALESCE(purchase_date, ''), 1, 10) as pdate,
          COALESCE(purchase_cost, 0.0) as purchase_cost,
          COALESCE(depreciation_rate, 0.0) as dep_rate,
          COALESCE(depreciation_method, 'SLM') as dep_method,
          COALESCE(accumulated_depreciation, 0.0) as accum_dep,
          COALESCE(current_value, purchase_cost) as book_val,
          COALESCE(status, 'ACTIVE') as status
        FROM kb_fixed_assets
        WHERE COALESCE(is_deleted, 0) = 0
        ORDER BY pdate DESC, asset_id DESC
      `)
      .all() as any[];

    const rows = raw.map((r) => ({
      assetName: r.asset_name,
      category: r.category,
      purchaseDate: r.pdate || '—',
      grossCost: round2(r.purchase_cost),
      depPolicy: `${round2(r.dep_rate)}% (${r.dep_method})`,
      accumDep: round2(r.accum_dep),
      netBookValue: round2(Math.max(0, r.book_val)),
      status: r.status === 'ACTIVE' ? 'Active' : r.status,
    }));

    const columns: ReportColumnDef[] = [
      { key: 'assetName', label: 'Asset Name', sortable: true },
      { key: 'category', label: 'Category', sortable: true },
      { key: 'purchaseDate', label: 'Purchase Date', format: 'date', sortable: true },
      { key: 'grossCost', label: 'Gross Cost (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'depPolicy', label: 'Depreciation Policy', sortable: true },
      { key: 'accumDep', label: 'Accum. Dep. (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'netBookValue', label: 'Net Book Value (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'fixed_assets',
      title: 'Fixed Assets & Depreciation Register',
      subtitle: 'Gross Block, Accumulated Depreciation & WDV/SLM Net Value',
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Registered Assets', value: String(rows.length), tone: 'blue' },
        { label: 'Gross Block Cost', value: inr(rows.reduce((s, r) => s + r.grossCost, 0)), tone: 'neutral' },
        { label: 'Accumulated Depreciation', value: inr(rows.reduce((s, r) => s + r.accumDep, 0)), tone: 'amber' },
        { label: 'Net Book Value', value: inr(rows.reduce((s, r) => s + r.netBookValue, 0)), tone: 'emerald' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'assetName'),
    };
  }

  private queryRecycleBin(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          t.txn_id,
          t.txn_type,
          SUBSTR(t.txn_date, 1, 10) as tdate,
          SUBSTR(COALESCE(t.txn_date_modified, t.txn_date), 1, 10) as mod_date,
          COALESCE(t.txn_ref_number_char, 'TXN-' || t.txn_id) as ref_no,
          COALESCE(n.full_name, 'Counter Party') as party_name,
          CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END as amount,
          COALESCE(t.txn_description, '') as notes
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_status = 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY tdate DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => ({
      txnId: r.txn_id,
      txnType: r.txn_type,
      date: r.tdate,
      cancelledOn: r.mod_date,
      refNo: r.ref_no,
      voucherType: TXN_TYPE_NAMES[r.txn_type] || 'Voucher',
      partyName: r.party_name,
      amount: round2(r.amount),
      notes: r.notes || '—',
      status: 'Cancelled',
    }));

    const columns: ReportColumnDef[] = [
      { key: 'date', label: 'Voucher Date', format: 'date', sortable: true },
      { key: 'refNo', label: 'Voucher #', sortable: true },
      { key: 'voucherType', label: 'Type', format: 'badge', sortable: true },
      { key: 'partyName', label: 'Party', sortable: true },
      { key: 'cancelledOn', label: 'Modified On', format: 'date', sortable: true },
      { key: 'amount', label: 'Amount (₹)', align: 'right', format: 'currency', sortable: true, sumInTotal: true },
      { key: 'notes', label: 'Reason / Notes', sortable: true },
      { key: 'status', label: 'Status', align: 'center', format: 'badge', sortable: true },
    ];

    return {
      reportId: 'recycle_bin',
      title: 'Recycle Bin (Cancelled & Voided Vouchers)',
      subtitle: `Cancelled Transactions Register (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Cancelled Vouchers', value: String(rows.length), tone: rows.length > 0 ? 'rose' : 'emerald' },
        { label: 'Cancelled Value', value: inr(rows.reduce((s, r) => s + r.amount, 0)), tone: 'amber' },
      ],
      columns,
      rows,
      totalsRow: computeTotals(columns, rows, 'date'),
    };
  }

  private queryAuditLog(sDate: string, eDate: string, isAllTime: boolean): ReportQueryResult {
    const raw = this.conn
      .prepare(`
        SELECT
          audit_id,
          created_at,
          entity_type,
          entity_id,
          voucher_number,
          action,
          user_name,
          before_state_json,
          after_state_json
        FROM accounting_audit_log
        WHERE DATE(SUBSTR(created_at, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY audit_id DESC
        LIMIT 500
      `)
      .all(sDate, eDate) as any[];

    const rows = raw.map((r) => {
      const hasBefore = Boolean(r.before_state_json && r.before_state_json.length > 2);
      const hasAfter = Boolean(r.after_state_json && r.after_state_json.length > 2);
      const summary =
        r.action === 'CREATED'
          ? 'New entry posted'
          : r.action === 'EDITED'
            ? hasBefore && hasAfter
              ? 'Snapshot diff captured (Before & After)'
              : 'Entry modified'
            : r.action === 'DELETED' || r.action === 'CANCELLED'
              ? 'Reversed / voided with before-state preserved'
              : 'Bank statement reconciled';
      return {
        timestamp: String(r.created_at || '').replace('T', ' ').slice(0, 19),
        entityType: r.entity_type,
        voucherNo: r.voucher_number || `#${r.entity_id}`,
        action: r.action,
        userName: r.user_name || 'Admin / Owner',
        summary,
      };
    });

    const columns: ReportColumnDef[] = [
      { key: 'timestamp', label: 'Timestamp', sortable: true },
      { key: 'entityType', label: 'Module', sortable: true },
      { key: 'voucherNo', label: 'Voucher / Code', sortable: true },
      { key: 'action', label: 'MCA Action', align: 'center', format: 'badge', sortable: true },
      { key: 'userName', label: 'User', sortable: true },
      { key: 'summary', label: 'Audit Snapshot Trail', sortable: true },
    ];

    return {
      reportId: 'audit_log',
      title: 'CA Audit Trail / MCA Activity Log',
      subtitle: `Immutable Voucher Edit & Creation Log (${isAllTime ? 'All Time' : `${sDate} to ${eDate}`})`,
      dateRange: { startDate: sDate, endDate: eDate, isAllTime },
      kpis: [
        { label: 'Audit Events', value: String(rows.length), tone: 'blue' },
        { label: 'Created', value: String(rows.filter((r) => r.action === 'CREATED').length), tone: 'emerald' },
        { label: 'Edited', value: String(rows.filter((r) => r.action === 'EDITED').length), tone: 'amber' },
        { label: 'Deleted / Cancelled', value: String(rows.filter((r) => r.action === 'DELETED' || r.action === 'CANCELLED').length), tone: 'rose' },
      ],
      columns,
      rows,
    };
  }
}

/**
 * Shared exact Party Statement calculation guaranteeing reconciliation with `kb_names.amount`.
 */
export function computeExactPartyStatement(
  conn: SQLiteConnection,
  partyId: number,
  startDate?: string,
  endDate?: string
) {
  const sDate = cleanYMD(startDate) || '1970-01-01';
  const eDate = cleanYMD(endDate) || '2099-12-31';

  const party = conn
    .prepare(`
      SELECT name_id, full_name, name_gstin_number, phone_number, amount, opening_balance, opening_balance_type
      FROM kb_names
      WHERE name_id = ?
    `)
    .get(partyId) as any;

  if (!party) {
    throw new Error(`Party ${partyId} not found.`);
  }

  const allTxns = conn
    .prepare(`
      SELECT
        txn_id,
        SUBSTR(txn_date, 1, 10) as date,
        txn_type,
        txn_ref_number_char as voucher_number,
        txn_description as description,
        CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END as total_amount,
        COALESCE(txn_cash_amount, 0.0) as cash_amount,
        COALESCE(txn_balance_amount, 0.0) as balance_amount
      FROM kb_transactions
      WHERE txn_name_id = ? AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      ORDER BY SUBSTR(txn_date, 1, 10) ASC, txn_id ASC
    `)
    .all(partyId) as any[];

  const mapEffects = (t: any) => {
    const total = Number(t.total_amount || 0);
    const cash = Number(t.cash_amount || 0);
    let debit = 0;
    let credit = 0;
    let voucher_type = TXN_TYPE_NAMES[t.txn_type] || 'Voucher';

    if (t.txn_type === 1 || t.txn_type === 101) {
      debit = total;
      credit = cash; // Paid at billing => net effect = +balance_amount
    } else if (t.txn_type === 2) {
      credit = total;
      debit = cash; // Paid at purchase => net effect = -balance_amount
    } else if (t.txn_type === 3) {
      voucher_type = 'Payment In';
      credit = total > 0 ? total : cash;
    } else if (t.txn_type === 4) {
      voucher_type = 'Payment Out';
      debit = total > 0 ? total : cash;
    } else if (t.txn_type === 21) {
      voucher_type = 'Credit Note (Return)';
      credit = total;
      debit = cash;
    } else if (t.txn_type === 23) {
      voucher_type = 'Debit Note (Return)';
      debit = total;
      credit = cash;
    }
    return {
      debit: round2(debit),
      credit: round2(credit),
      netDelta: round2(debit - credit),
      voucher_type,
    };
  };

  // Reconcile historical base against live kb_names.amount so closing ledger matches PartiesView to ₹0.01
  const totalCumulativeNet = allTxns.reduce((sum, t) => sum + mapEffects(t).netDelta, 0);
  const livePartyAmount = Number(party.amount || 0);
  const impliedBaseOpening = round2(livePartyAmount - totalCumulativeNet);

  let openingBeforeStart = impliedBaseOpening;
  const periodTxns: any[] = [];

  for (const t of allTxns) {
    const eff = mapEffects(t);
    if (t.date < sDate) {
      openingBeforeStart = round2(openingBeforeStart + eff.netDelta);
    } else if (t.date <= eDate) {
      periodTxns.push({ ...t, ...eff });
    }
  }

  let running = openingBeforeStart;
  const transactions = periodTxns.map((t) => {
    running = round2(running + t.netDelta);
    return {
      txn_id: t.txn_id,
      txn_type: t.txn_type,
      date: t.date,
      voucher_type: t.voucher_type,
      voucher_number: t.voucher_number || `TXN-${t.txn_id}`,
      description: t.description || '',
      debit: t.debit,
      credit: t.credit,
      running_balance: running,
    };
  });

  return {
    party_id: party.name_id,
    party_name: party.full_name,
    party_gstin: party.name_gstin_number || '',
    party_phone: party.phone_number || '',
    opening_balance: openingBeforeStart,
    closing_balance: running,
    transactions,
  };
}
