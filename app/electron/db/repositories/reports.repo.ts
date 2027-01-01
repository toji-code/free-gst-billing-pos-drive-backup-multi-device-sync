import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { roundMoney } from '../../../src/utils/money';
import { BankingRepository } from './banking.repo';
import { PARTY_BALANCE_EPSILON, SQL_BILL_SETTLED_AMOUNT, SQL_TXN_TOTAL } from '../accounting-metrics';
import { LedgerRepository } from './ledger.repo';
import {
  cleanYMD,
  computeExactPartyStatement,
  ReportsSuiteBuilder,
  todayLocalYMD,
} from './reports-suite.repo';
import { buildContextAnalytics } from './context-analytics.repo';
import {
  AnalyticsModuleId,
  ContextAnalyticsResult,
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
  ReportFilterParams,
  ReportQueryResult,
  ReportType,
} from '../../../src/types/reports';

export class ReportsRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  public runReport(reportId: ReportType, params?: ReportFilterParams): ReportQueryResult {
    return new ReportsSuiteBuilder(this.getConn()).run(reportId, params);
  }

  // -------------------------------------------------------------
  // 1. FINANCIAL STATEMENTS
  // -------------------------------------------------------------

  public getProfitAndLoss(startDate?: string, endDate?: string): ProfitAndLossReport {
    const conn = this.getConn();
    const sDate = cleanYMD(startDate) || '1970-01-01';
    const eDate = cleanYMD(endDate) || '2099-12-31';

    // Pull exact Trading & P&L figures from Accounting Engine for 100% consistency
    const ledgerFs = new LedgerRepository(conn).getFinancialStatements(sDate, eDate);

    // 1. Sales Revenue (Gross Sales txn_type IN (1, 101), Sale Returns txn_type=21)
    const salesRow = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN ((CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) - COALESCE(t.txn_tax_amount, 0)) ELSE 0 END), 0.0) as gross_sales,
          COALESCE(SUM(CASE WHEN t.txn_type = 21 THEN ((CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) - COALESCE(t.txn_tax_amount, 0)) ELSE 0 END), 0.0) as sale_returns
        FROM kb_transactions t
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;

    const grossSales = roundMoney((salesRow?.gross_sales || 0));
    const saleReturns = roundMoney((salesRow?.sale_returns || 0));
    const salesRevenue = ledgerFs.tradingAccount.salesNet;

    // 2. Purchases Cost (Gross Purchases txn_type=2, Purchase Returns txn_type=23)
    const purchaseRow = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(CASE WHEN t.txn_type = 2 THEN ((CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) - COALESCE(t.txn_tax_amount, 0)) ELSE 0 END), 0.0) as gross_purchases,
          COALESCE(SUM(CASE WHEN t.txn_type = 23 THEN ((CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) - COALESCE(t.txn_tax_amount, 0)) ELSE 0 END), 0.0) as purchase_returns
        FROM kb_transactions t
        WHERE t.txn_type IN (2, 23) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;

    const grossPurchases = roundMoney((purchaseRow?.gross_purchases || 0));
    const purchaseReturns = roundMoney((purchaseRow?.purchase_returns || 0));

    // Merge Indirect Expenses breakdown cleanly matching Accounting P&L total
    const indirectExpenses = ledgerFs.profitAndLoss.indirectExpenses.map((e, idx) => ({
      category_id: e.account_id || idx + 1,
      category_name: e.label,
      amount: e.amount,
    }));

    return {
      startDate: sDate,
      endDate: eDate,
      tradingAccount: {
        grossSales,
        saleReturns,
        salesRevenue,
        directIncomes: ledgerFs.tradingAccount.directIncomes,
        openingStockValue: ledgerFs.tradingAccount.openingStock,
        grossPurchases,
        purchaseReturns,
        purchasesCost: ledgerFs.tradingAccount.purchasesNet,
        directExpenses: ledgerFs.tradingAccount.directExpenses,
        closingStockValue: ledgerFs.tradingAccount.closingStock,
        costOfGoodsSold: ledgerFs.tradingAccount.cogs,
        grossProfit: ledgerFs.tradingAccount.grossProfit,
        grossProfitMargin: ledgerFs.tradingAccount.grossMarginPercent,
      },
      pnlAccount: {
        indirectExpenses,
        totalIndirectExpenses: ledgerFs.profitAndLoss.totalIndirectExpense,
        otherIncomes: ledgerFs.profitAndLoss.totalIndirectIncome,
        netProfit: ledgerFs.profitAndLoss.netProfit,
        netProfitMargin: ledgerFs.profitAndLoss.netMarginPercent,
      },
    };
  }

  public getBalanceSheet(asOfDate?: string): BalanceSheetReport {
    const conn = this.getConn();
    const aDate = cleanYMD(asOfDate) || todayLocalYMD();
    const ledgerFs = new LedgerRepository(conn).getFinancialStatements('1970-01-01', aDate);
    const bs = ledgerFs.balanceSheet;

    const findAmt = (list: { label: string; group?: string; amount: number }[], needle: string) =>
      Math.round(
        list
          .filter((x) => (x.group || x.label).toLowerCase().includes(needle.toLowerCase()))
          .reduce((s, x) => s + x.amount, 0) * 100
      ) / 100;

    const fixedAssets = roundMoney(bs.assets.fixedAssets.reduce((s, x) => s + x.amount, 0));
    const closingStockValue = findAmt(bs.assets.currentAssets, 'stock');
    const sundryDebtors = findAmt(bs.assets.currentAssets, 'debtor');
    const cashInHand = findAmt(bs.assets.currentAssets, 'cash-in-hand');
    const bankBalances = findAmt(bs.assets.currentAssets, 'bank');
    const itcReceivable = findAmt(bs.assets.currentAssets, 'input tax credit');
    const otherCurrentAssets = findAmt(bs.assets.currentAssets, 'tds');
    const totalCurrentAssets = Math.round(
      bs.assets.currentAssets.reduce((s, x) => s + x.amount, 0) * 100
    ) / 100;

    const sundryCreditors = findAmt(bs.liabilitiesAndEquity.currentLiabilities, 'creditor');
    const outputGstPayable = findAmt(bs.liabilitiesAndEquity.currentLiabilities, 'duties & taxes');
    const otherCurrentLiabilities = findAmt(bs.liabilitiesAndEquity.currentLiabilities, 'tds');
    const loansAndBorrowings = Math.round(
      bs.liabilitiesAndEquity.nonCurrentLiabilities.reduce((s, x) => s + x.amount, 0) * 100
    ) / 100;
    const totalCurrentLiabilities = Math.round(
      (sundryCreditors + outputGstPayable + loansAndBorrowings + otherCurrentLiabilities) * 100
    ) / 100;

    const ownersCapital = findAmt(bs.liabilitiesAndEquity.capitalAndReserves, 'capital account');
    const retainedEarnings = Math.round(
      (bs.liabilitiesAndEquity.capitalAndReserves.reduce((s, x) => s + x.amount, 0) - ownersCapital) * 100
    ) / 100;
    const totalEquity = roundMoney((ownersCapital + retainedEarnings));

    return {
      asOfDate: aDate,
      assets: {
        fixedAssets,
        currentAssets: {
          closingStockValue,
          sundryDebtors,
          cashInHand,
          bankBalances,
          itcReceivable,
          otherCurrentAssets,
          totalCurrentAssets,
        },
        totalAssets: bs.assets.totalAssets,
      },
      liabilitiesAndEquity: {
        currentLiabilities: {
          sundryCreditors,
          outputGstPayable,
          loansAndBorrowings,
          otherCurrentLiabilities,
          totalCurrentLiabilities,
        },
        equity: {
          ownersCapital,
          retainedEarnings,
          totalEquity,
        },
        totalLiabilitiesAndEquity: bs.liabilitiesAndEquity.totalLiabilitiesAndEquity,
      },
      difference: bs.difference,
      isBalanced: bs.isBalanced,
    };
  }

  public getCashFlowStatement(startDate?: string, endDate?: string): CashFlowStatement {
    const conn = this.getConn();
    const sDate = cleanYMD(startDate) || '1970-01-01';
    const eDate = cleanYMD(endDate) || '2099-12-31';

    // Sync Cash & Bank accounts before reading closing cash+bank
    const bankingRepo = new BankingRepository(conn);
    const activeAccounts = conn
      .prepare('SELECT account_id FROM kb_bank_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0')
      .all() as Array<{ account_id: number }>;
    for (const acc of activeAccounts) {
      bankingRepo.syncAccountBalanceFromLedger(Number(acc.account_id));
    }

    const currentCashBankRow = conn
      .prepare('SELECT COALESCE(SUM(current_balance), 0.0) as total FROM kb_bank_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0')
      .get() as any;
    const closingCashAndBank = roundMoney((currentCashBankRow?.total || 0));

    // Deduplicate bill-time cash vs linked Payment-In / Payment-Out allocations & exclude pending/bounced cheques
    const txRows = conn
      .prepare(`
        SELECT t.txn_id, t.txn_type, t.txn_status, t.txn_cash_amount, t.txn_total_amount,
               t.txn_balance_amount, t.txn_payment_type_id,
               COALESCE(lsum.linked_settled, 0.0) as linked_settled
        FROM kb_transactions t
        LEFT JOIN (
          SELECT COALESCE(lt.invoice_txn_id, lt.target_txn_id) AS invoice_txn_id,
                 COALESCE(SUM(COALESCE(NULLIF(lt.allocated_amount, 0), lt.linked_amount, 0)), 0.0) AS linked_settled
          FROM kb_linked_transactions lt
          JOIN kb_transactions pt ON pt.txn_id = COALESCE(lt.payment_txn_id, lt.source_txn_id)
          WHERE pt.txn_status != 4 AND COALESCE(pt.is_deleted, 0) = 0
          GROUP BY COALESCE(lt.invoice_txn_id, lt.target_txn_id)
        ) lsum ON lsum.invoice_txn_id = t.txn_id
        WHERE t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(t.cheque_number, '') = ''
          AND t.txn_type IN (1, 101, 2, 3, 4, 7, 21, 23)
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .all(sDate, eDate) as any[];

    let receiptsFromCustomers = 0;
    let paymentsToSuppliers = 0;
    let operatingExpensesPaid = 0;

    for (const r of txRows) {
      const cash = Number(r.txn_cash_amount || 0);
      const total = Number(r.txn_total_amount || 0);
      const bal = Number(r.txn_balance_amount || 0);
      const linked = Math.max(0, Number(r.linked_settled || 0));

      let flowAmt = cash;
      if (r.txn_type === 1 || r.txn_type === 101 || r.txn_type === 2 || r.txn_type === 21 || r.txn_type === 23) {
        const basePaid =
          cash > 0
            ? cash
            : Number(r.txn_status) === 3 && bal <= 0.01 && total > 0
              ? total
              : 0;
        flowAmt = Math.max(0, roundMoney((basePaid - linked)));
      } else if (cash <= 0 && Number(r.txn_status) !== 1 && total > 0) {
        flowAmt = total;
      }

      if (flowAmt <= 0) continue;
      if (r.txn_type === 1 || r.txn_type === 101 || r.txn_type === 3 || r.txn_type === 23) {
        receiptsFromCustomers += flowAmt;
      } else if (r.txn_type === 2 || r.txn_type === 4 || r.txn_type === 21) {
        paymentsToSuppliers += flowAmt;
      } else if (r.txn_type === 7) {
        operatingExpensesPaid += flowAmt;
      }
    }

    // Add cleared cheques settled via bank in period
    const clearedChqRow = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN direction = 'INWARD' THEN amount ELSE 0 END), 0.0) as chq_in,
          COALESCE(SUM(CASE WHEN direction = 'OUTWARD' THEN amount ELSE 0 END), 0.0) as chq_out
        FROM kb_cheque_register
        WHERE status = 3
          AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(COALESCE(cleared_date, cheque_date), 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;

    receiptsFromCustomers = roundMoney((receiptsFromCustomers + Number(clearedChqRow?.chq_in || 0)));
    paymentsToSuppliers = roundMoney((paymentsToSuppliers + Number(clearedChqRow?.chq_out || 0)));
    operatingExpensesPaid = roundMoney(operatingExpensesPaid);

    const netOperatingCashFlow = Math.round(
      (receiptsFromCustomers - paymentsToSuppliers - operatingExpensesPaid) * 100
    ) / 100;

    // Fixed assets purchased in period
    const faRow = conn
      .prepare(`
        SELECT COALESCE(SUM(purchase_cost), 0.0) as fa_buy
        FROM kb_fixed_assets
        WHERE COALESCE(status, 'ACTIVE') != 'CANCELLED'
          AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(purchase_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;
    const fixedAssetPurchases = roundMoney((faRow?.fa_buy || 0));
    const netInvestingCashFlow = roundMoney(-fixedAssetPurchases);

    // Cash additions / reductions + Loan cash flows
    const capRow = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN adj_type = 19 THEN amount ELSE 0 END), 0.0) as cash_in,
          COALESCE(SUM(CASE WHEN adj_type = 20 THEN amount ELSE 0 END), 0.0) as cash_out
        FROM kb_cash_adjustments
        WHERE DATE(SUBSTR(adj_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;
    const bankAdjRow = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN txn_type = 19 THEN txn_total_amount ELSE 0 END), 0.0) as badj_in,
          COALESCE(SUM(CASE WHEN txn_type = 20 THEN txn_total_amount ELSE 0 END), 0.0) as badj_out
        FROM kb_transactions
        WHERE txn_type IN (19, 20)
          AND txn_status != 4
          AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(sDate, eDate) as any;
    const capitalIntroduced = roundMoney((Number(capRow?.cash_in || 0) + Number(bankAdjRow?.badj_in || 0)));
    const drawingsOrDividends = roundMoney((Number(capRow?.cash_out || 0) + Number(bankAdjRow?.badj_out || 0)));
    const netFinancingCashFlow = roundMoney((capitalIntroduced - drawingsOrDividends));

    const netCashFlow = Math.round(
      (netOperatingCashFlow + netInvestingCashFlow + netFinancingCashFlow) * 100
    ) / 100;

    const openingCashAndBank = roundMoney((closingCashAndBank - netCashFlow));

    return {
      startDate: sDate,
      endDate: eDate,
      openingCashAndBank,
      operatingActivities: {
        receiptsFromCustomers,
        paymentsToSuppliers,
        operatingExpensesPaid,
        netOperatingCashFlow,
      },
      investingActivities: {
        fixedAssetPurchases,
        netInvestingCashFlow,
      },
      financingActivities: {
        capitalIntroduced,
        drawingsOrDividends,
        netFinancingCashFlow,
      },
      netCashFlow,
      closingCashAndBank,
    };
  }

  public getBillWiseProfit(startDate?: string, endDate?: string): BillWiseProfitItem[] {
    const sDate = cleanYMD(startDate) || '1970-01-01';
    const eDate = cleanYMD(endDate) || '2099-12-31';

    const invoices = this.getConn()
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_ref_number_char as invoice_number,
          SUBSTR(t.txn_date, 1, 10) as invoice_date,
          COALESCE(n.full_name, 'Cash Customer') as customer_name,
          ((CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) - COALESCE(t.txn_tax_amount, 0)) as revenueExclTax,
          COALESCE(SUM(l.quantity * COALESCE(i.item_purchase_unit_price, 0.0)), 0.0) as cogs
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_lineitems l ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY t.txn_id
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC
      `)
      .all(sDate, eDate) as any[];

    return invoices.map((inv) => {
      const rev = roundMoney(inv.revenueExclTax);
      const cogs = roundMoney(inv.cogs);
      const grossProfit = roundMoney((rev - cogs));
      const profitMarginPercent = rev > 0 ? Math.round((grossProfit / rev) * 10000) / 100 : 0.0;

      return {
        txn_id: inv.txn_id,
        invoice_number: inv.invoice_number || `INV-${inv.txn_id}`,
        invoice_date: inv.invoice_date,
        customer_name: inv.customer_name,
        revenueExclTax: rev,
        cogs,
        grossProfit,
        profitMarginPercent,
      };
    });
  }

  // -------------------------------------------------------------
  // 2. INVENTORY & PARTY REPORTS
  // -------------------------------------------------------------

  public getStockSummaryReport(startDate?: string, endDate?: string, categoryId?: number): StockSummaryItem[] {
    const sDate = cleanYMD(startDate) || '1970-01-01';
    const eDate = cleanYMD(endDate) || '2099-12-31';

    let sql = `
      SELECT 
        i.item_id,
        i.item_name,
        COALESCE(i.item_hsn_sac_code, '') as item_hsn,
        i.category_id,
        COALESCE(c.category_name, 'Uncategorized') as category_name,
        COALESCE(u.unit_short_name, 'PCS') as unit_name,
        COALESCE((
          SELECT SUM(ss.quantity) FROM store_stock ss
          JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
          WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
        ), i.item_stock_quantity, 0.0) as closing_qty,
        COALESCE(i.item_purchase_unit_price, 0.0) as purchase_price,
        COALESCE(i.item_min_stock_quantity, 0.0) as min_stock_alert,
        COALESCE(SUM(CASE WHEN t.txn_type IN (2, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN l.quantity ELSE 0 END), 0.0) as inward_qty,
        COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101, 23) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN l.quantity ELSE 0 END), 0.0) as outward_qty
      FROM kb_items i
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
      LEFT JOIN kb_lineitems l ON l.item_id = i.item_id AND COALESCE(l.is_deleted, 0) = 0
      LEFT JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
      WHERE i.item_is_active = 1 AND i.item_type = 1 AND COALESCE(i.is_deleted, 0) = 0
    `;

    const params: any[] = [sDate, eDate, sDate, eDate];

    if (categoryId) {
      sql += ` AND i.category_id = ?`;
      params.push(categoryId);
    }

    sql += ` GROUP BY i.item_id ORDER BY i.item_name ASC`;

    const rows = this.getConn().prepare(sql).all(...params) as any[];

    return rows.map((r) => {
      const closing = roundMoney(r.closing_qty);
      const inward = roundMoney(r.inward_qty);
      const outward = roundMoney(r.outward_qty);
      const opening = roundMoney((closing - inward + outward));
      const price = roundMoney(r.purchase_price);
      const stock_value = roundMoney(closing * price);

      return {
        item_id: r.item_id,
        item_name: r.item_name,
        item_hsn: r.item_hsn,
        category_id: r.category_id,
        category_name: r.category_name,
        unit_name: r.unit_name,
        opening_qty: opening,
        inward_qty: inward,
        outward_qty: outward,
        closing_qty: closing,
        purchase_price: price,
        stock_value,
        is_low_stock: closing <= r.min_stock_alert,
        min_stock_alert: r.min_stock_alert,
      };
    });
  }

  public getItemStockDetailLedger(itemId: number, startDate?: string, endDate?: string): ItemStockDetailLedger {
    const sDate = cleanYMD(startDate) || '1970-01-01';
    const eDate = cleanYMD(endDate) || '2099-12-31';

    const item = this.getConn()
      .prepare(`
        SELECT i.item_id, i.item_name,
               COALESCE((
                 SELECT SUM(ss.quantity) FROM store_stock ss
                 JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
                 WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
               ), i.item_stock_quantity, 0.0) as current_stock
        FROM kb_items i
        WHERE i.item_id = ? AND COALESCE(i.is_deleted, 0) = 0
      `)
      .get(itemId) as any;

    if (!item) {
      throw new Error(`Item ${itemId} not found.`);
    }

    const rows = this.getConn()
      .prepare(`
        SELECT 
          SUBSTR(t.txn_date, 1, 10) as date,
          t.txn_type,
          t.txn_ref_number_char as voucher_number,
          COALESCE(n.full_name, 'Direct') as party_name,
          CASE WHEN t.txn_type IN (2, 21) THEN l.quantity ELSE 0 END as in_qty,
          CASE WHEN t.txn_type IN (1, 101, 23) THEN l.quantity ELSE 0 END as out_qty
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE l.item_id = ?
          AND t.txn_type IN (1, 101, 2, 21, 23)
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) ASC, t.txn_id ASC
      `)
      .all(itemId, sDate, eDate) as any[];

    let running = 0.0;
    const movements = rows.map((r) => {
      const in_qty = roundMoney(r.in_qty);
      const out_qty = roundMoney(r.out_qty);
      running = roundMoney((running + in_qty - out_qty));

      let voucher_type = 'Transaction';
      if (r.txn_type === 1) voucher_type = 'Sale Invoice';
      else if (r.txn_type === 101) voucher_type = 'POS Sale';
      else if (r.txn_type === 2) voucher_type = 'Purchase Bill';
      else if (r.txn_type === 21) voucher_type = 'Sale Return';
      else if (r.txn_type === 23) voucher_type = 'Purchase Return';

      return {
        date: r.date,
        voucher_type,
        voucher_number: r.voucher_number || '-',
        party_name: r.party_name,
        in_qty,
        out_qty,
        running_qty: running,
      };
    });

    return {
      item_id: item.item_id,
      item_name: item.item_name,
      openingStock: movements.length > 0 ? movements[0].running_qty - movements[0].in_qty + movements[0].out_qty : item.current_stock,
      closingStock: item.current_stock,
      movements,
    };
  }

  public getPartyStatement(partyId: number, startDate?: string, endDate?: string): PartyStatement {
    return computeExactPartyStatement(this.getConn(), partyId, startDate, endDate);
  }

  public getPartyAgingReport(type: 'RECEIVABLE' | 'PAYABLE', asOfDate?: string): PartyAgingReport {
    const aDate = cleanYMD(asOfDate) || todayLocalYMD();
    const targetTypeSql = type === 'RECEIVABLE' ? 't.txn_type IN (1, 101)' : 't.txn_type = 2';

    const unpaidInvoices = this.getConn()
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_name_id,
          COALESCE(n.full_name, 'Unknown') as party_name,
          COALESCE(n.phone_number, '') as phone,
          t.txn_balance_amount as balance_due,
          SUBSTR(COALESCE(NULLIF(TRIM(t.txn_due_date), ''), t.txn_date), 1, 10) as due_date
        FROM kb_transactions t
        JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE ${targetTypeSql}
          AND t.txn_status IN (1, 2)
          AND t.txn_balance_amount > 0
          AND COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(n.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) <= DATE(?)
        ORDER BY due_date ASC
      `)
      .all(aDate) as any[];

    const partyMap = new Map<number, any>();
    const aDateTime = new Date(aDate).getTime();

    for (const inv of unpaidInvoices) {
      const pId = inv.txn_name_id;
      if (!partyMap.has(pId)) {
        partyMap.set(pId, {
          party_id: pId,
          party_name: inv.party_name,
          phone: inv.phone,
          current: 0.0,
          bucket_1_30: 0.0,
          bucket_31_60: 0.0,
          bucket_61_90: 0.0,
          bucket_90_plus: 0.0,
          total_due: 0.0,
        });
      }

      const pObj = partyMap.get(pId)!;
      const dueDateTime = new Date(inv.due_date).getTime();
      const diffDays = Math.floor((aDateTime - dueDateTime) / (1000 * 60 * 60 * 24));
      const bal = inv.balance_due;

      pObj.total_due += bal;

      if (diffDays <= 0) {
        pObj.current += bal;
      } else if (diffDays <= 30) {
        pObj.bucket_1_30 += bal;
      } else if (diffDays <= 60) {
        pObj.bucket_31_60 += bal;
      } else if (diffDays <= 90) {
        pObj.bucket_61_90 += bal;
      } else {
        pObj.bucket_90_plus += bal;
      }
    }

    const parties = Array.from(partyMap.values()).map((p) => ({
      ...p,
      current: roundMoney(p.current),
      bucket_1_30: roundMoney(p.bucket_1_30),
      bucket_31_60: roundMoney(p.bucket_31_60),
      bucket_61_90: roundMoney(p.bucket_61_90),
      bucket_90_plus: roundMoney(p.bucket_90_plus),
      total_due: roundMoney(p.total_due),
    }));

    const summary = parties.reduce(
      (acc, p) => {
        acc.current += p.current;
        acc.bucket_1_30 += p.bucket_1_30;
        acc.bucket_31_60 += p.bucket_31_60;
        acc.bucket_61_90 += p.bucket_61_90;
        acc.bucket_90_plus += p.bucket_90_plus;
        acc.total += p.total_due;
        return acc;
      },
      { current: 0, bucket_1_30: 0, bucket_31_60: 0, bucket_61_90: 0, bucket_90_plus: 0, total: 0 }
    );

    return {
      type,
      asOfDate: aDate,
      summary: {
        current: roundMoney(summary.current),
        bucket_1_30: roundMoney(summary.bucket_1_30),
        bucket_31_60: roundMoney(summary.bucket_31_60),
        bucket_61_90: roundMoney(summary.bucket_61_90),
        bucket_90_plus: roundMoney(summary.bucket_90_plus),
        total: roundMoney(summary.total),
      },
      parties,
    };
  }

  // -------------------------------------------------------------
  // 3. EXECUTIVE DASHBOARD METRICS
  // -------------------------------------------------------------

  public getDashboardMetrics(): DashboardMetrics {
    const conn = this.getConn();
    const pad = (n: number) => String(n).padStart(2, '0');
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    // 1. Total Sales (As of Now / Active FY)
    const salesRow = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0))), 0.0) as total_sales,
          COUNT(*) as sales_cnt,
          COALESCE(SUM(txn_tax_amount), 0.0) as sales_tax,
          COALESCE(SUM(CASE WHEN SUBSTR(txn_date, 1, 10) = ? THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as today_sales,
          COUNT(CASE WHEN SUBSTR(txn_date, 1, 10) = ? THEN 1 END) as today_cnt
        FROM kb_transactions
        WHERE txn_type IN (1, 101) AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get(todayStr, todayStr) as any;
    const totalSales = roundMoney((salesRow?.total_sales || 0));
    const salesInvoicesCount = Number(salesRow?.sales_cnt || 0);
    const todaySales = roundMoney((salesRow?.today_sales || 0));
    const todayInvoicesCount = Number(salesRow?.today_cnt || 0);

    // 2. Total Purchases (As of Now / Active FY)
    const purchaseRow = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0))), 0.0) as total_purchases,
          COUNT(*) as purch_cnt,
          COALESCE(SUM(txn_tax_amount), 0.0) as purch_tax
        FROM kb_transactions
        WHERE txn_type = 2 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const totalPurchases = roundMoney((purchaseRow?.total_purchases || 0));
    const purchaseBillsCount = Number(purchaseRow?.purch_cnt || 0);

    // 2b. Total Expenses (As of Now / Active FY)
    const expenseRow = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END), 0.0) as total_expenses,
          COUNT(*) as exp_cnt
        FROM kb_transactions
        WHERE txn_type = 7 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const totalExpenses = roundMoney((expenseRow?.total_expenses || 0));
    const expensesCount = Number(expenseRow?.exp_cnt || 0);

    // 2c. Returns, GST, Cashflow, Profit & Parties (As of Now / Active FY)
    const returnsRow = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN txn_type = 21 THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as sale_returns,
          COALESCE(SUM(CASE WHEN txn_type = 21 THEN txn_tax_amount ELSE 0 END), 0.0) as sale_returns_tax,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as purchase_returns,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN txn_tax_amount ELSE 0 END), 0.0) as purchase_returns_tax,
          COALESCE(SUM(CASE WHEN txn_type = 3 THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as payment_in,
          COALESCE(SUM(CASE WHEN txn_type = 4 THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as payment_out
        FROM kb_transactions
        WHERE txn_type IN (21, 23, 3, 4) AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const totalSaleReturns = roundMoney((returnsRow?.sale_returns || 0));
    const totalPurchaseReturns = roundMoney((returnsRow?.purchase_returns || 0));
    const totalPaymentIn = roundMoney((returnsRow?.payment_in || 0));
    const totalPaymentOut = roundMoney((returnsRow?.payment_out || 0));
    const netCashFlow = roundMoney((totalPaymentIn - totalPaymentOut));

    const outputGstTotal = Math.max(0, roundMoney(((salesRow?.sales_tax || 0) - (returnsRow?.sale_returns_tax || 0))));
    const inputGstTotal = Math.max(0, roundMoney(((purchaseRow?.purch_tax || 0) - (returnsRow?.purchase_returns_tax || 0))));
    const netGstPayable = roundMoney((outputGstTotal - inputGstTotal));

    const cogsRow = conn
      .prepare(`
        SELECT COALESCE(SUM(
          CASE WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0))
               ELSE (l.quantity * COALESCE(i.item_purchase_unit_price, 0)) END
        ), 0.0) as cogs
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
      `)
      .get() as any;
    const netRevenue = Math.max(0, totalSales - totalSaleReturns);
    const estimatedNetProfit = roundMoney((netRevenue - Number(cogsRow?.cogs || 0) - totalExpenses));
    const estimatedMarginPercent = netRevenue > 0 ? Math.round((estimatedNetProfit / netRevenue) * 1000) / 10 : 0;

    // 3. Receivables & Payables + Counts
    const partyBalances = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(CASE WHEN amount > ${PARTY_BALANCE_EPSILON} THEN amount ELSE 0 END), 0.0) as receivables,
          COALESCE(SUM(CASE WHEN amount < -${PARTY_BALANCE_EPSILON} THEN ABS(amount) ELSE 0 END), 0.0) as payables,
          COUNT(CASE WHEN amount > ${PARTY_BALANCE_EPSILON} THEN 1 END) as party_count_rec,
          COUNT(CASE WHEN amount < -${PARTY_BALANCE_EPSILON} THEN 1 END) as party_count_pay,
          COUNT(CASE WHEN name_type IN (1, 3) THEN 1 END) as cust_cnt,
          COUNT(CASE WHEN name_type IN (2, 3) THEN 1 END) as supp_cnt
        FROM kb_names
        WHERE name_is_active = 1 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const receivables = roundMoney((partyBalances?.receivables || 0));
    const payables = roundMoney((partyBalances?.payables || 0));
    const partyCountReceivable = Number(partyBalances?.party_count_rec || 0);
    const partyCountPayable = Number(partyBalances?.party_count_pay || 0);
    const activeCustomersCount = Number(partyBalances?.cust_cnt || 0);
    const activeSuppliersCount = Number(partyBalances?.supp_cnt || 0);

    // 4. Cash & Bank (synced via BankingRepository single source of truth)
    const bankingRepo = new BankingRepository(this.getConn());
    const cashInHand = roundMoney(bankingRepo.getCashInHandSummary().cashInHandBalance);
    const bankRows = this.getConn()
      .prepare(`SELECT account_id, account_display_name, current_balance, bank_name FROM kb_bank_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0`)
      .all() as any[];
    let bankBalances = 0.0;
    const bankAccountsList: any[] = [];
    for (const b of bankRows) {
      if (b.account_id > 1) {
        const synced = bankingRepo.syncAccountBalanceFromLedger(Number(b.account_id));
        bankBalances += synced;
        bankAccountsList.push({
          account_id: b.account_id,
          account_display_name: b.account_display_name,
          current_balance: synced,
          bank_name: b.bank_name,
        });
      }
    }
    bankBalances = roundMoney(bankBalances);

    // Stock Valuation (Single Source of Truth: store_stock across active warehouses, item_type = 1)
    const stockRow = this.getConn()
      .prepare(`
        SELECT COALESCE(SUM(ss.quantity * i.item_purchase_unit_price), 0.0) as stock_val
        FROM store_stock ss
        JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
        JOIN kb_items i ON ss.item_id = i.item_id AND i.item_is_active = 1 AND i.item_type = 1 AND COALESCE(i.is_deleted, 0) = 0
        WHERE COALESCE(ss.is_deleted, 0) = 0
      `)
      .get() as any;
    const stockValue = roundMoney((stockRow?.stock_val || 0));

    // Open Orders, Estimates, POs, Challans & Pending Cheques
    const openOrdersRow = conn
      .prepare(`
        SELECT COUNT(*) as cnt, COALESCE(SUM(COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0))), 0.0) as val
        FROM kb_transactions
        WHERE txn_type = 24 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const openSaleOrdersCount = Number(openOrdersRow?.cnt || 0);
    const openSaleOrdersValue = roundMoney((openOrdersRow?.val || 0));

    const openChallansRow = conn
      .prepare(`
        SELECT COUNT(*) as cnt, COALESCE(SUM(COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0))), 0.0) as val
        FROM kb_transactions
        WHERE txn_type = 30 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const openChallansCount = Number(openChallansRow?.cnt || 0);
    const openChallansValue = roundMoney((openChallansRow?.val || 0));

    const openEstimatesRow = conn
      .prepare(`
        SELECT COUNT(*) as cnt, COALESCE(SUM(COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0))), 0.0) as val
        FROM kb_transactions
        WHERE txn_type IN (27, 83) AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const openEstimatesCount = Number(openEstimatesRow?.cnt || 0);
    const openEstimatesValue = roundMoney((openEstimatesRow?.val || 0));

    const openPORow = conn
      .prepare(`
        SELECT COUNT(*) as cnt, COALESCE(SUM(COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0))), 0.0) as val
        FROM kb_transactions
        WHERE txn_type = 28 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const openPurchaseOrdersCount = Number(openPORow?.cnt || 0);
    const openPurchaseOrdersValue = roundMoney((openPORow?.val || 0));

    const chequesRow = conn
      .prepare(`
        SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0.0) as val
        FROM kb_cheque_register
        WHERE status IN (1, 2) AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const pendingChequesCount = Number(chequesRow?.cnt || 0);
    const pendingChequesValue = roundMoney((chequesRow?.val || 0));

    // 5. Monthly Trend (last 6 months)
    const trendRows = this.getConn()
      .prepare(`
        SELECT 
          SUBSTR(txn_date, 1, 7) as month,
          COALESCE(SUM(CASE WHEN txn_type IN (1, 101) THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as sales,
          COALESCE(SUM(CASE WHEN txn_type = 2 THEN COALESCE(NULLIF(txn_total_amount, 0), COALESCE(txn_cash_amount, 0) + COALESCE(txn_balance_amount, 0)) ELSE 0 END), 0.0) as purchases
        FROM kb_transactions
        WHERE txn_type IN (1, 101, 2) AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
        GROUP BY SUBSTR(txn_date, 1, 7)
        ORDER BY month DESC
        LIMIT 6
      `)
      .all() as any[];
    const monthlyTrend = trendRows.reverse().map((r) => ({
      month: r.month,
      sales: roundMoney(r.sales),
      purchases: roundMoney(r.purchases),
    }));

    let salesGrowthPercentage = 0;
    if (monthlyTrend.length >= 2) {
      const currentMonthSales = monthlyTrend[monthlyTrend.length - 1].sales;
      const prevMonthSales = monthlyTrend[monthlyTrend.length - 2].sales;
      if (prevMonthSales > 0) {
        salesGrowthPercentage = Math.round(((currentMonthSales - prevMonthSales) / prevMonthSales) * 100);
      } else if (currentMonthSales > 0) {
        salesGrowthPercentage = 100;
      }
    }

    // 6. Low stock items (from store_stock across active warehouses, physical items only)
    const lowStockRows = this.getConn()
      .prepare(`
        SELECT 
          i.item_id,
          i.item_name,
          COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) as stock,
          i.item_min_stock_quantity as min_stock_alert,
          COALESCE(u.unit_short_name, 'PCS') as unit_name
        FROM kb_items i
        LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
        WHERE i.item_is_active = 1
          AND i.item_type = 1
          AND COALESCE(i.is_deleted, 0) = 0
          AND COALESCE((
            SELECT SUM(ss.quantity) FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
            WHERE ss.item_id = i.item_id AND COALESCE(ss.is_deleted, 0) = 0
          ), i.item_stock_quantity, 0.0) <= COALESCE(i.item_min_stock_quantity, 0.0)
        ORDER BY stock ASC
        LIMIT 5
      `)
      .all() as any[];
    const lowStockItems = lowStockRows.map((r) => ({
      item_id: r.item_id,
      item_name: r.item_name,
      stock: r.stock,
      min_stock_alert: r.min_stock_alert,
      unit_name: r.unit_name,
    }));

    // 7. Recent Transactions (overall top 40 + recent expenses so Expenses category never starves)
    const generalRecentTxns = conn
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_date,
          t.txn_type,
          t.txn_ref_number_char as ref_number,
          CASE
            WHEN t.txn_type = 7 THEN COALESCE(ec.category_name, 'General Expense')
            ELSE COALESCE(n.full_name, 'Cash / Direct')
          END as party_name,
          CASE
            WHEN t.txn_type = 7 AND t.txn_total_amount > 0 THEN t.txn_total_amount
            ELSE (t.txn_cash_amount + t.txn_balance_amount)
          END as amount,
          t.txn_status as status
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_expense_categories ec ON t.expense_category_id = ec.category_id
        WHERE t.txn_status != 4
        ORDER BY t.txn_date DESC, t.txn_id DESC
        LIMIT 40
      `)
      .all() as any[];

    const recentExpenseTxns = conn
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_date,
          t.txn_type,
          t.txn_ref_number_char as ref_number,
          COALESCE(ec.category_name, 'General Expense') as party_name,
          CASE
            WHEN t.txn_total_amount > 0 THEN t.txn_total_amount
            ELSE (t.txn_cash_amount + t.txn_balance_amount)
          END as amount,
          t.txn_status as status
        FROM kb_transactions t
        LEFT JOIN kb_expense_categories ec ON t.expense_category_id = ec.category_id
        WHERE t.txn_type = 7 AND t.txn_status != 4
        ORDER BY t.txn_date DESC, t.txn_id DESC
        LIMIT 15
      `)
      .all() as any[];

    const seenTxnIds = new Set<number>();
    const recentTxns: any[] = [];
    for (const row of [...generalRecentTxns, ...recentExpenseTxns]) {
      if (!seenTxnIds.has(row.txn_id)) {
        seenTxnIds.add(row.txn_id);
        recentTxns.push(row);
      }
    }
    recentTxns.sort((a, b) => {
      const dateCmp = String(b.txn_date || '').localeCompare(String(a.txn_date || ''));
      if (dateCmp !== 0) return dateCmp;
      return Number(b.txn_id || 0) - Number(a.txn_id || 0);
    });

    const recentTransactions = recentTxns.map((t) => {
      let voucher_name = 'Voucher';
      if (t.txn_type === 1) voucher_name = 'Sale Invoice';
      else if (t.txn_type === 101) voucher_name = 'POS Sale';
      else if (t.txn_type === 2) voucher_name = 'Purchase Bill';
      else if (t.txn_type === 3) voucher_name = 'Payment In';
      else if (t.txn_type === 4) voucher_name = 'Payment Out';
      else if (t.txn_type === 7) voucher_name = 'Expense';
      else if (t.txn_type === 21) voucher_name = 'Credit Note';
      else if (t.txn_type === 23) voucher_name = 'Debit Note';
      else if (t.txn_type === 24) voucher_name = 'Sale Order';
      else if (t.txn_type === 25) voucher_name = 'Contra Transfer';
      else if (t.txn_type === 27) voucher_name = 'Estimate';
      else if (t.txn_type === 28) voucher_name = 'Purchase Order';
      else if (t.txn_type === 30) voucher_name = 'Delivery Challan';
      else if (t.txn_type === 83) voucher_name = 'Proforma Invoice';

      return {
        txn_id: t.txn_id,
        txn_date: t.txn_date,
        txn_type: t.txn_type,
        voucher_name,
        ref_number: t.ref_number || `TXN-${t.txn_id}`,
        party_name: t.party_name,
        amount: roundMoney(t.amount),
        status: t.status,
      };
    });

    let onlineOrdersCount = 0;
    let onlineOrdersRevenue = 0;
    let onlineOrdersPendingCount = 0;
    let onlineOrdersCompletedCount = 0;
    try {
      const onlineRow = conn
        .prepare(
          `SELECT
             COUNT(CASE WHEN UPPER(status) != 'CANCELLED' THEN 1 END) as ord_cnt,
             COALESCE(SUM(CASE WHEN UPPER(status) != 'CANCELLED' THEN total_amount ELSE 0 END), 0.0) as ord_rev,
             COUNT(CASE WHEN UPPER(status) IN ('PLACED','NEW','ACCEPTED','CONFIRMED','PACKED_DISPATCHED','DISPATCHED') THEN 1 END) as ord_pending,
             COUNT(CASE WHEN UPPER(status) IN ('DELIVERED','COMPLETED','CLOSED','FULFILLED') THEN 1 END) as ord_completed
           FROM online_store_orders`
        )
        .get() as any;
      onlineOrdersCount = Number(onlineRow?.ord_cnt || 0);
      onlineOrdersRevenue = roundMoney((onlineRow?.ord_rev || 0));
      onlineOrdersPendingCount = Number(onlineRow?.ord_pending || 0);
      onlineOrdersCompletedCount = Number(onlineRow?.ord_completed || 0);
    } catch {
      // ignore if online_store_orders not created yet
    }

    let negativeStockCount = 0;
    try {
      const negItemRow = conn
        .prepare(
          `SELECT COUNT(*) as cnt FROM kb_items
           WHERE COALESCE(item_type, 1) = 1
             AND COALESCE(item_stock_quantity, 0) < 0
             AND COALESCE(item_is_active, 1) = 1`
        )
        .get() as { cnt?: number } | undefined;
      negativeStockCount = Number(negItemRow?.cnt || 0);
    } catch {
      // ignore
    }

    let negativePartyBalanceCount = 0;
    try {
      const negPartyRow = conn
        .prepare(
          `SELECT COUNT(*) as cnt FROM kb_names
           WHERE COALESCE(name_type, 1) = 1
             AND COALESCE(amount, 0) < 0`
        )
        .get() as { cnt?: number } | undefined;
      negativePartyBalanceCount = Number(negPartyRow?.cnt || 0);
    } catch {
      // ignore
    }

    return {
      totalSales,
      salesInvoicesCount,
      totalPurchases,
      purchaseBillsCount,
      totalExpenses,
      expensesCount,
      totalSaleReturns,
      totalPurchaseReturns,
      receivables,
      payables,
      partyCountReceivable,
      partyCountPayable,
      cashInHand,
      bankBalances,
      stockValue,
      openSaleOrdersCount,
      openSaleOrdersValue,
      openChallansCount,
      openChallansValue,
      openEstimatesCount,
      openEstimatesValue,
      openPurchaseOrdersCount,
      openPurchaseOrdersValue,
      outputGstTotal,
      inputGstTotal,
      netGstPayable,
      totalPaymentIn,
      totalPaymentOut,
      netCashFlow,
      estimatedNetProfit,
      estimatedMarginPercent,
      todaySales,
      todayInvoicesCount,
      pendingChequesCount,
      pendingChequesValue,
      activeCustomersCount,
      activeSuppliersCount,
      onlineOrdersCount,
      onlineOrdersRevenue,
      onlineOrdersPendingCount,
      onlineOrdersCompletedCount,
      negativeStockCount,
      negativePartyBalanceCount,
      salesGrowthPercentage,
      bankAccountsList,
      monthlyTrend,
      lowStockItems,
      recentTransactions,
    };
  }

  // -------------------------------------------------------------
  // 5. REAL-TIME SQLITE SALES GRAPH AGGREGATOR ENGINE
  // -------------------------------------------------------------

  public getSalesGraphData(period: SalesGraphPeriod = 'this_month'): SalesGraphResponse {
    const conn = this.getConn();
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth(); // 0-indexed: 0=Jan, 10=Nov, 11=Dec
    const currentDate = now.getDate();

    let startDate = '';
    let endDate = '';
    let prevStartDate = '';
    let prevEndDate = '';
    let comparisonBase = '';
    let periodLabel = '';
    let isDaily = false;
    const buckets: { key: string; label: string; revenue: number; invoiceCount: number }[] = [];

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const formatISODate = (d: Date): string => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    switch (period) {
      case 'today': {
        periodLabel = 'Today';
        comparisonBase = 'than yesterday';
        isDaily = true;
        startDate = formatISODate(now);
        endDate = startDate;
        const yesterday = new Date(currentYear, currentMonth, currentDate - 1);
        prevStartDate = formatISODate(yesterday);
        prevEndDate = prevStartDate;
        buckets.push({
          key: startDate,
          label: `${currentDate} ${monthNames[currentMonth]}`,
          revenue: 0,
          invoiceCount: 0,
        });
        break;
      }

      case 'this_week': {
        periodLabel = 'This Week';
        comparisonBase = 'than last week';
        isDaily = true;
        // Monday to Sunday of current week
        const dayOfWeek = now.getDay();
        const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const monday = new Date(currentYear, currentMonth, currentDate + diffToMon);
        const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

        startDate = formatISODate(monday);
        const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
        endDate = formatISODate(sunday);

        const prevMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
        const prevSunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 1);
        prevStartDate = formatISODate(prevMonday);
        prevEndDate = formatISODate(prevSunday);

        for (let i = 0; i < 7; i++) {
          const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
          const key = formatISODate(d);
          buckets.push({ key, label: dayNames[i], revenue: 0, invoiceCount: 0 });
        }
        break;
      }

      case 'this_month': {
        periodLabel = 'This Month';
        comparisonBase = 'than last month';
        isDaily = true;
        const firstDay = new Date(currentYear, currentMonth, 1);
        const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
        const lastDay = new Date(currentYear, currentMonth, daysInMonth);

        startDate = formatISODate(firstDay);
        endDate = formatISODate(lastDay);

        const prevFirstDay = new Date(currentYear, currentMonth - 1, 1);
        const prevDaysInMonth = new Date(currentYear, currentMonth, 0).getDate();
        const prevLastDay = new Date(currentYear, currentMonth - 1, prevDaysInMonth);
        prevStartDate = formatISODate(prevFirstDay);
        prevEndDate = formatISODate(prevLastDay);

        const shortMonth = monthNames[currentMonth];
        for (let day = 1; day <= daysInMonth; day++) {
          const d = new Date(currentYear, currentMonth, day);
          const key = formatISODate(d);
          buckets.push({ key, label: `${day} ${shortMonth}`, revenue: 0, invoiceCount: 0 });
        }
        break;
      }

      case 'last_month': {
        periodLabel = 'Last Month';
        comparisonBase = 'than last month';
        isDaily = true;
        const firstDay = new Date(currentYear, currentMonth - 1, 1);
        const daysInPrevMonth = new Date(currentYear, currentMonth, 0).getDate();
        const lastDay = new Date(currentYear, currentMonth - 1, daysInPrevMonth);

        startDate = formatISODate(firstDay);
        endDate = formatISODate(lastDay);

        const twoMonthsAgoFirstDay = new Date(currentYear, currentMonth - 2, 1);
        const twoMonthsAgoDays = new Date(currentYear, currentMonth - 1, 0).getDate();
        const twoMonthsAgoLastDay = new Date(currentYear, currentMonth - 2, twoMonthsAgoDays);
        prevStartDate = formatISODate(twoMonthsAgoFirstDay);
        prevEndDate = formatISODate(twoMonthsAgoLastDay);

        const prevMonthIdx = firstDay.getMonth();
        const shortMonth = monthNames[prevMonthIdx];
        for (let day = 1; day <= daysInPrevMonth; day++) {
          const d = new Date(firstDay.getFullYear(), prevMonthIdx, day);
          const key = formatISODate(d);
          buckets.push({ key, label: `${day} ${shortMonth}`, revenue: 0, invoiceCount: 0 });
        }
        break;
      }

      case 'this_quarter': {
        periodLabel = 'This Quarter';
        comparisonBase = 'than last quarter';
        isDaily = false;
        const qIndex = Math.floor(currentMonth / 3); // 0=Q1, 1=Q2, 2=Q3, 3=Q4
        const qStartMonth = qIndex * 3;
        const qEndMonth = qStartMonth + 2;

        const firstDay = new Date(currentYear, qStartMonth, 1);
        const lastDay = new Date(currentYear, qEndMonth + 1, 0);
        startDate = formatISODate(firstDay);
        endDate = formatISODate(lastDay);

        const prevQFirstDay = new Date(currentYear, qStartMonth - 3, 1);
        const prevQLastDay = new Date(currentYear, qStartMonth, 0);
        prevStartDate = formatISODate(prevQFirstDay);
        prevEndDate = formatISODate(prevQLastDay);

        for (let m = qStartMonth; m <= qEndMonth; m++) {
          const d = new Date(currentYear, m, 1);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          buckets.push({ key, label: monthNames[d.getMonth()], revenue: 0, invoiceCount: 0 });
        }
        break;
      }

      case 'half_year': {
        periodLabel = 'Half Year';
        comparisonBase = 'than last half year';
        isDaily = false;
        // Last 6 months up to current month (e.g. Jun, Jul, Aug, Sep, Oct, Nov)
        const firstDay = new Date(currentYear, currentMonth - 5, 1);
        const lastDay = new Date(currentYear, currentMonth + 1, 0);
        startDate = formatISODate(firstDay);
        endDate = formatISODate(lastDay);

        const prevFirstDay = new Date(currentYear, currentMonth - 11, 1);
        const prevLastDay = new Date(currentYear, currentMonth - 5, 0);
        prevStartDate = formatISODate(prevFirstDay);
        prevEndDate = formatISODate(prevLastDay);

        for (let offset = -5; offset <= 0; offset++) {
          const d = new Date(currentYear, currentMonth + offset, 1);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          buckets.push({ key, label: monthNames[d.getMonth()], revenue: 0, invoiceCount: 0 });
        }
        break;
      }

      case 'this_fiscal_year': {
        const fyStartYear = currentMonth >= 3 ? currentYear : currentYear - 1;
        const fyEndYear = fyStartYear + 1;
        periodLabel = `This Fiscal Year (FY ${fyStartYear}-${String(fyEndYear).slice(2)})`;
        comparisonBase = `than FY ${fyStartYear - 1}-${String(fyStartYear).slice(2)}`;
        isDaily = false;
        startDate = `${fyStartYear}-04-01`;
        endDate = `${fyEndYear}-03-31`;

        prevStartDate = `${fyStartYear - 1}-04-01`;
        prevEndDate = `${fyStartYear}-03-31`;

        for (let i = 0; i < 12; i++) {
          const mIdx = (3 + i) % 12; // Apr (3) .. Mar (2)
          const yr = i < 9 ? fyStartYear : fyEndYear;
          const key = `${yr}-${String(mIdx + 1).padStart(2, '0')}`;
          buckets.push({ key, label: monthNames[mIdx], revenue: 0, invoiceCount: 0 });
        }
        break;
      }

      case 'this_year':
      default: {
        periodLabel = 'This Year';
        comparisonBase = 'than last year';
        isDaily = false;
        startDate = `${currentYear}-01-01`;
        endDate = `${currentYear}-12-31`;

        prevStartDate = `${currentYear - 1}-01-01`;
        prevEndDate = `${currentYear - 1}-12-31`;

        for (let m = 0; m < 12; m++) {
          const key = `${currentYear}-${String(m + 1).padStart(2, '0')}`;
          buckets.push({ key, label: monthNames[m], revenue: 0, invoiceCount: 0 });
        }
        break;
      }
    }

    // Query current period transactions (excluding cancelled txn_status = 4)
    const rows = conn.prepare(`
      SELECT 
        SUBSTR(t.txn_date, 1, 10) as date_key,
        SUBSTR(t.txn_date, 1, 7) as month_key,
        t.txn_type,
        COALESCE(NULLIF(t.txn_total_amount, 0), COALESCE(t.txn_cash_amount, 0) + COALESCE(t.txn_balance_amount, 0)) as amount,
        COALESCE(n.full_name, 'Cash Customer') as customer_name,
        t.txn_payment_type_id,
        COALESCE(p.payment_type_name, CASE 
          WHEN t.txn_payment_type_id = 1 THEN 'Cash'
          WHEN t.txn_payment_type_id = 2 THEN 'Bank Account'
          WHEN t.txn_payment_type_id = 3 THEN 'Cheque'
          WHEN t.txn_payment_type_id = 4 THEN 'UPI'
          ELSE 'Credit / Other'
        END) as payment_name
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN kb_paymentTypes p ON t.txn_payment_type_id = p.payment_type_id
      WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      ORDER BY t.txn_date ASC
    `).all(startDate, endDate) as any[];

    // Index buckets for instant lookup
    const bucketMap = new Map<string, { key: string; label: string; revenue: number; invoiceCount: number }>();
    buckets.forEach((b) => bucketMap.set(b.key, b));

    const partyMap = new Map<string, number>();
    const paymentMap = new Map<string, number>();

    for (const r of rows) {
      const key = isDaily ? r.date_key : r.month_key;
      const bucket = bucketMap.get(key);
      const isSale = r.txn_type === 1 || r.txn_type === 101;
      const netAmount = isSale ? r.amount : -r.amount;

      if (bucket) {
        bucket.revenue = Math.max(0, roundMoney((bucket.revenue + netAmount)));
        if (isSale) {
          bucket.invoiceCount += 1;
        }
      }

      if (isSale && r.amount > 0) {
        // Party breakdown
        const party = r.customer_name || 'Cash Customer';
        partyMap.set(party, (partyMap.get(party) || 0) + r.amount);

        // Payment breakdown
        const payment = r.payment_name || 'Cash';
        paymentMap.set(payment, (paymentMap.get(payment) || 0) + r.amount);
      }
    }

    const totalRevenue = Math.max(0, roundMoney(buckets.reduce((acc, b) => acc + b.revenue, 0)));

    // Query previous period total revenue
    const prevRow = conn.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) THEN COALESCE(NULLIF(t.txn_total_amount, 0), COALESCE(t.txn_cash_amount, 0) + COALESCE(t.txn_balance_amount, 0)) WHEN t.txn_type = 21 THEN -COALESCE(NULLIF(t.txn_total_amount, 0), COALESCE(t.txn_cash_amount, 0) + COALESCE(t.txn_balance_amount, 0)) ELSE 0 END), 0.0) as prev_revenue
      FROM kb_transactions t
      WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
    `).get(prevStartDate, prevEndDate) as any;

    const previousPeriodRevenue = Math.max(0, roundMoney((prevRow?.prev_revenue || 0)));

    let growthPercent = 0;
    if (previousPeriodRevenue > 0) {
      growthPercent = Math.round(((totalRevenue - previousPeriodRevenue) / previousPeriodRevenue) * 100);
    } else if (totalRevenue > 0) {
      growthPercent = 100;
    }

    const absGrowth = Math.abs(growthPercent);
    const comparisonText =
      growthPercent >= 0
        ? `${absGrowth}% more ${comparisonBase}`
        : `${absGrowth}% less ${comparisonBase}`;

    // Format breakdownByParty (Top 5 + Others)
    const sortedParties = Array.from(partyMap.entries())
      .map(([name, value]) => ({ name, value: roundMoney(value) }))
      .sort((a, b) => b.value - a.value);

    let breakdownByParty: { name: string; value: number }[] = [];
    if (sortedParties.length <= 5) {
      breakdownByParty = sortedParties;
    } else {
      const top4 = sortedParties.slice(0, 4);
      const othersVal = sortedParties.slice(4).reduce((sum, p) => sum + p.value, 0);
      breakdownByParty = [...top4, { name: 'Others', value: roundMoney(othersVal) }];
    }

    // Format breakdownByPayment
    const breakdownByPayment = Array.from(paymentMap.entries())
      .map(([name, value]) => ({ name, value: roundMoney(value) }))
      .sort((a, b) => b.value - a.value);

    return {
      period,
      periodLabel,
      totalRevenue,
      previousPeriodRevenue,
      growthPercent,
      comparisonText,
      buckets,
      breakdownByParty,
      breakdownByPayment,
    };
  }

  // -------------------------------------------------------------
  // 5. DEEP BUSINESS ANALYTICS & EXECUTIVE INTELLIGENCE
  // -------------------------------------------------------------

  public getDeepBusinessAnalytics(startDate?: string, endDate?: string, mode: 'sales' | 'purchase' = 'sales'): DeepBusinessAnalytics {
    const conn = this.getConn();
    const isPurchase = mode === 'purchase';
    const primaryTypesSql = isPurchase ? '2' : '1, 101';
    const returnType = isPurchase ? 23 : 21;

    const pad = (n: number) => String(n).padStart(2, '0');
    const formatLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const parseYMDParts = (ymd: string) => {
      const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!m) return { y: new Date().getFullYear(), m: new Date().getMonth(), d: new Date().getDate() };
      return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
    };

    const now = new Date();
    const today = formatLocal(now);
    const sDate = cleanYMD(startDate) || formatLocal(new Date(now.getFullYear(), now.getMonth(), 1));
    const eDate = cleanYMD(endDate) || today;

    // Current Year boundaries (Calendar Year / FY)
    const currentYear = now.getFullYear();
    const yearStart = `${currentYear}-01-01`;
    const yearEnd = `${currentYear}-12-31`;

    // 1. Annual KPIs
    const annualRow = conn.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN ${SQL_TXN_TOTAL('t')} WHEN t.txn_type = ? THEN -${SQL_TXN_TOTAL('t')} ELSE 0 END), 0.0) as primary_this_year,
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN t.txn_tax_amount ELSE 0 END), 0.0) as tax_this_year,
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN ${SQL_BILL_SETTLED_AMOUNT('t')} ELSE 0 END), 0.0) as cash_this_year,
        COUNT(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN 1 END) as total_invoices
      FROM kb_transactions t
      WHERE t.txn_type IN (${primaryTypesSql}, ?) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
    `).get(returnType, returnType, yearStart, yearEnd) as any;

    const salesThisYear = Math.max(0, roundMoney((annualRow?.primary_this_year || 0)));
    const totalInvoices = annualRow?.total_invoices || 0;
    const averageOrderValueAnnual = totalInvoices > 0 ? Math.round(salesThisYear / totalInvoices) : 0;

    let costThisYear = 0;
    let profitsThisYear = 0;
    let marginPercentThisYear = 0;

    if (isPurchase) {
      costThisYear = Math.max(0, roundMoney((annualRow?.tax_this_year || 0)));
      profitsThisYear = Math.max(0, roundMoney((annualRow?.cash_this_year || 0)));
      marginPercentThisYear = salesThisYear > 0 ? Math.round((profitsThisYear / salesThisYear) * 10000) / 100 : 0;
    } else {
      const annualCostRow = conn.prepare(`
        SELECT 
          COALESCE(SUM(
            CASE WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0))
                 ELSE (l.quantity * COALESCE(i.item_purchase_unit_price, 0)) END
          ), 0.0) as cost_this_year
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `).get(yearStart, yearEnd) as any;

      costThisYear = Math.max(0, roundMoney((annualCostRow?.cost_this_year || 0)));
      profitsThisYear = roundMoney((salesThisYear - costThisYear));
      marginPercentThisYear = salesThisYear > 0 ? Math.round((profitsThisYear / salesThisYear) * 10000) / 100 : 0;
    }

    // 2. Selected Period KPIs
    const periodRow = conn.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN ${SQL_TXN_TOTAL('t')} WHEN t.txn_type = ? THEN -${SQL_TXN_TOTAL('t')} ELSE 0 END), 0.0) as period_primary,
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN t.txn_tax_amount ELSE 0 END), 0.0) as period_tax,
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN ${SQL_BILL_SETTLED_AMOUNT('t')} ELSE 0 END), 0.0) as period_cash,
        COUNT(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN 1 END) as period_invoices
      FROM kb_transactions t
      WHERE t.txn_type IN (${primaryTypesSql}, ?) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
    `).get(returnType, returnType, sDate, eDate) as any;

    const periodSales = Math.max(0, roundMoney((periodRow?.period_primary || 0)));
    const periodInvoiceCount = periodRow?.period_invoices || 0;
    const periodAOV = periodInvoiceCount > 0 ? Math.round(periodSales / periodInvoiceCount) : 0;

    let periodCost = 0;
    let periodProfits = 0;
    let periodMargin = 0;

    if (isPurchase) {
      periodCost = Math.max(0, roundMoney((periodRow?.period_tax || 0)));
      periodProfits = Math.max(0, roundMoney((periodRow?.period_cash || 0)));
      periodMargin = periodSales > 0 ? Math.round((periodProfits / periodSales) * 10000) / 100 : 0;
    } else {
      const periodCostRow = conn.prepare(`
        SELECT 
          COALESCE(SUM(
            CASE WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0))
                 ELSE (l.quantity * COALESCE(i.item_purchase_unit_price, 0)) END
          ), 0.0) as period_cost
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `).get(sDate, eDate) as any;

      periodCost = Math.max(0, roundMoney((periodCostRow?.period_cost || 0)));
      periodProfits = roundMoney((periodSales - periodCost));
      periodMargin = periodSales > 0 ? Math.round((periodProfits / periodSales) * 10000) / 100 : 0;
    }

    // Previous period for comparison (local dates, no UTC shift)
    const sParts = parseYMDParts(sDate);
    const eParts = parseYMDParts(eDate);
    const sUtcMs = Date.UTC(sParts.y, sParts.m, sParts.d);
    const eUtcMs = Date.UTC(eParts.y, eParts.m, eParts.d);
    const diffDays = Math.max(1, Math.round((eUtcMs - sUtcMs) / (1000 * 60 * 60 * 24)) + 1);
    const prevStartDate = new Date(sUtcMs - diffDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const prevEndDate = new Date(sUtcMs - 1 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const prevRow = conn.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN t.txn_type IN (${primaryTypesSql}) THEN ${SQL_TXN_TOTAL('t')} WHEN t.txn_type = ? THEN -${SQL_TXN_TOTAL('t')} ELSE 0 END), 0.0) as prev_val
      FROM kb_transactions t
      WHERE t.txn_type IN (${primaryTypesSql}, ?) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
    `).get(returnType, returnType, prevStartDate, prevEndDate) as any;

    const prevSales = Math.max(0, roundMoney((prevRow?.prev_val || 0)));
    let growthPercent = 0;
    if (prevSales > 0) {
      growthPercent = Math.round(((periodSales - prevSales) / prevSales) * 100);
    } else if (periodSales > 0) {
      growthPercent = 100;
    }
    const comparisonText = `${Math.abs(growthPercent)}% ${growthPercent >= 0 ? 'more' : 'less'} than previous period`;

    // 3. Trend Buckets
    const isDaily = diffDays <= 45;
    const trendBuckets: { key: string; label: string; sales: number; cost: number; profit: number; invoiceCount: number }[] = [];
    const trendMap = new Map<string, { key: string; label: string; sales: number; cost: number; profit: number; invoiceCount: number }>();

    if (isDaily) {
      let curMs = sUtcMs;
      while (curMs <= eUtcMs) {
        const d = new Date(curMs);
        const k = d.toISOString().slice(0, 10);
        const dayNum = d.getUTCDate();
        const monthShort = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
        const entry = { key: k, label: `${dayNum} ${monthShort}`, sales: 0, cost: 0, profit: 0, invoiceCount: 0 };
        trendBuckets.push(entry);
        trendMap.set(k, entry);
        curMs += 24 * 60 * 60 * 1000;
      }
    } else {
      let curY = sParts.y;
      let curM = sParts.m;
      const endYM = eParts.y * 12 + eParts.m;
      while (curY * 12 + curM <= endYM) {
        const mStr = String(curM + 1).padStart(2, '0');
        const k = `${curY}-${mStr}`;
        const label = new Date(Date.UTC(curY, curM, 1)).toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
        const entry = { key: k, label, sales: 0, cost: 0, profit: 0, invoiceCount: 0 };
        trendBuckets.push(entry);
        trendMap.set(k, entry);
        curM += 1;
        if (curM > 11) {
          curM = 0;
          curY += 1;
        }
      }
    }

    // Populate trend buckets from transactions
    const txnRows = conn.prepare(`
      SELECT 
        SUBSTR(t.txn_date, 1, 10) as date_key,
        SUBSTR(t.txn_date, 1, 7) as month_key,
        t.txn_type,
        COALESCE(NULLIF(t.txn_total_amount, 0), COALESCE(t.txn_cash_amount, 0) + COALESCE(t.txn_balance_amount, 0)) as amount,
        t.txn_tax_amount as tax_amt,
        t.txn_cash_amount as cash_amt
      FROM kb_transactions t
      WHERE t.txn_type IN (${primaryTypesSql}, ?) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
    `).all(returnType, sDate, eDate) as any[];

    for (const r of txnRows) {
      const k = isDaily ? r.date_key : r.month_key;
      const b = trendMap.get(k);
      if (b) {
        const isPrimary = isPurchase ? r.txn_type === 2 : (r.txn_type === 1 || r.txn_type === 101);
        const netAmt = isPrimary ? r.amount : -r.amount;
        b.sales = Math.max(0, roundMoney((b.sales + netAmt)));
        if (isPrimary) {
          b.invoiceCount += 1;
          if (isPurchase) {
            b.cost = roundMoney((b.cost + (r.tax_amt || 0)));
            b.profit = roundMoney((b.profit + (r.cash_amt || 0)));
          }
        }
      }
    }

    if (!isPurchase) {
      const costLineRows = conn.prepare(`
        SELECT 
          SUBSTR(t.txn_date, 1, 10) as date_key,
          SUBSTR(t.txn_date, 1, 7) as month_key,
          COALESCE(SUM(
            CASE WHEN t.txn_type = 21 THEN -(l.quantity * COALESCE(i.item_purchase_unit_price, 0))
                 ELSE (l.quantity * COALESCE(i.item_purchase_unit_price, 0)) END
          ), 0.0) as cost_amt
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY ${isDaily ? "SUBSTR(t.txn_date, 1, 10)" : "SUBSTR(t.txn_date, 1, 7)"}
      `).all(sDate, eDate) as any[];

      for (const r of costLineRows) {
        const k = isDaily ? r.date_key : r.month_key;
        const b = trendMap.get(k);
        if (b) {
          b.cost = roundMoney(r.cost_amt);
          b.profit = roundMoney((b.sales - b.cost));
        }
      }
    }

    // 4. Breakdown by Product (Donut/Pie)
    const productRows = conn.prepare(`
      SELECT 
        COALESCE(i.item_name, l.item_name, 'Unknown') as item_name,
        COALESCE(c.category_name, 'General') as category_name,
        COALESCE(SUM(l.total_amount), 0.0) as revenue
      FROM kb_lineitems l
      JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
      LEFT JOIN kb_items i ON l.item_id = i.item_id
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      WHERE t.txn_type IN (${primaryTypesSql}) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      GROUP BY 1, 2
      ORDER BY revenue DESC
    `).all(sDate, eDate) as any[];

    const totalProductRev = productRows.reduce((sum, p) => sum + (p.revenue || 0), 0);
    let salesByProduct: { name: string; category: string; value: number; percentage: number }[] = [];
    if (productRows.length <= 5) {
      salesByProduct = productRows.map(p => ({
        name: p.item_name,
        category: p.category_name,
        value: roundMoney(p.revenue),
        percentage: totalProductRev > 0 ? Math.round((p.revenue / totalProductRev) * 1000) / 10 : 0
      }));
    } else {
      const top4 = productRows.slice(0, 4).map(p => ({
        name: p.item_name,
        category: p.category_name,
        value: roundMoney(p.revenue),
        percentage: totalProductRev > 0 ? Math.round((p.revenue / totalProductRev) * 1000) / 10 : 0
      }));
      const othersVal = productRows.slice(4).reduce((sum, p) => sum + p.revenue, 0);
      salesByProduct = [
        ...top4,
        {
          name: 'Others',
          category: 'Various',
          value: roundMoney(othersVal),
          percentage: totalProductRev > 0 ? Math.round((othersVal / totalProductRev) * 1000) / 10 : 0
        }
      ];
    }

    // 5. Top Performing / Top Purchased Items
    const topItemRows = conn.prepare(`
      SELECT 
        l.item_id as itemId,
        COALESCE(i.item_name, l.item_name, 'Item') as itemName,
        COALESCE(c.category_name, 'General') as categoryName,
        COALESCE(SUM(l.quantity), 0) as qtySold,
        COALESCE(SUM(l.total_amount), 0.0) as revenue,
        ${isPurchase
          ? 'COALESCE(SUM(l.lineitem_tax_amount), 0.0) as profit'
          : 'COALESCE(SUM(l.total_amount - (l.quantity * COALESCE(i.item_purchase_unit_price, 0))), 0.0) as profit'
        }
      FROM kb_lineitems l
      JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
      LEFT JOIN kb_items i ON l.item_id = i.item_id
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      WHERE t.txn_type IN (${primaryTypesSql}) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      GROUP BY 1, 2, 3
      ORDER BY revenue DESC
      LIMIT 10
    `).all(sDate, eDate) as any[];

    const topPerformingItems = topItemRows.map(r => ({
      itemId: r.itemId || 0,
      itemName: r.itemName,
      categoryName: r.categoryName,
      qtySold: r.qtySold,
      revenue: roundMoney(r.revenue),
      profit: roundMoney(r.profit)
    }));

    // 6. Most Profitable Items (Sales) / Highest Spend & Tax Items (Purchase)
    const profitItemRows = conn.prepare(`
      SELECT 
        l.item_id as itemId,
        COALESCE(i.item_name, l.item_name, 'Item') as itemName,
        COALESCE(SUM(l.total_amount), 0.0) as revenue,
        ${isPurchase
          ? 'COALESCE(SUM(l.total_amount - COALESCE(l.lineitem_tax_amount, 0)), 0.0) as cost, COALESCE(SUM(l.lineitem_tax_amount), 0.0) as profit'
          : 'COALESCE(SUM(l.quantity * COALESCE(i.item_purchase_unit_price, 0)), 0.0) as cost, COALESCE(SUM(l.total_amount - (l.quantity * COALESCE(i.item_purchase_unit_price, 0))), 0.0) as profit'
        }
      FROM kb_lineitems l
      JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
      LEFT JOIN kb_items i ON l.item_id = i.item_id
      WHERE t.txn_type IN (${primaryTypesSql}) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      GROUP BY 1, 2
      HAVING revenue > 0
      ORDER BY ${isPurchase ? 'revenue DESC' : 'profit DESC'}
      LIMIT 10
    `).all(sDate, eDate) as any[];

    const mostProfitableItems = profitItemRows.map(r => ({
      itemId: r.itemId || 0,
      itemName: r.itemName,
      revenue: roundMoney(r.revenue),
      cost: roundMoney(r.cost),
      profit: roundMoney(r.profit),
      marginPercent: r.revenue > 0 ? Math.round((r.profit / r.revenue) * 10000) / 100 : 0
    }));

    // 7. Slow-Moving Items (Sales) / Low Stock Reorder Candidates (Purchase) — uses store_stock
    const slowRows = conn.prepare(`
      SELECT 
        i.item_id as itemId,
        i.item_name as itemName,
        COALESCE(c.category_name, 'General') as categoryName,
        COALESCE(st.live_qty, 0.0) as currentStock,
        (COALESCE(st.live_qty, 0.0) * COALESCE(i.item_purchase_unit_price, 0)) as stockValue,
        COALESCE(s.moved_qty, 0) as qtySoldInPeriod
      FROM kb_items i
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      LEFT JOIN (
        SELECT ss.item_id, COALESCE(SUM(ss.quantity), 0.0) as live_qty
        FROM store_stock ss
        JOIN stores st2 ON ss.store_id = st2.store_id AND st2.is_active = 1 AND COALESCE(st2.is_deleted, 0) = 0
        WHERE COALESCE(ss.is_deleted, 0) = 0
        GROUP BY ss.item_id
      ) st ON i.item_id = st.item_id
      LEFT JOIN (
        SELECT l.item_id, SUM(l.quantity) as moved_qty
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        WHERE t.txn_type IN (${primaryTypesSql}) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY l.item_id
      ) s ON i.item_id = s.item_id
      WHERE i.item_is_active = 1 AND i.item_type = 1 AND COALESCE(i.is_deleted, 0) = 0
        ${isPurchase ? '' : 'AND COALESCE(st.live_qty, 0.0) > 0'}
      ORDER BY ${isPurchase ? 'currentStock ASC, qtySoldInPeriod DESC' : 'qtySoldInPeriod ASC, stockValue DESC'}
      LIMIT 10
    `).all(sDate, eDate) as any[];

    const slowMovingItems = slowRows.map(r => ({
      itemId: r.itemId,
      itemName: r.itemName,
      categoryName: r.categoryName,
      currentStock: r.currentStock,
      stockValue: roundMoney((r.stockValue || 0)),
      qtySoldInPeriod: r.qtySoldInPeriod
    }));

    // 8. Top 10 Customers / Suppliers
    const topCustomerRows = conn.prepare(`
      SELECT 
        n.name_id as partyId,
        n.full_name as partyName,
        COALESCE(n.phone_number, '') as phone,
        COALESCE(SUM(t.txn_cash_amount + t.txn_balance_amount), 0.0) as totalSales,
        COUNT(t.txn_id) as invoiceCount,
        ${isPurchase ? 'ABS(MIN(0, COALESCE(n.amount, 0.0)))' : 'MAX(0, COALESCE(n.amount, 0.0))'} as receivableBalance
      FROM kb_names n
      JOIN kb_transactions t ON n.name_id = t.txn_name_id
      WHERE t.txn_type IN (${primaryTypesSql}) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
        AND COALESCE(n.is_deleted, 0) = 0
        AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      GROUP BY n.name_id
      ORDER BY totalSales DESC
      LIMIT 10
    `).all(sDate, eDate) as any[];

    const topCustomers = topCustomerRows.map(r => ({
      partyId: r.partyId,
      partyName: r.partyName,
      phone: r.phone,
      totalSales: roundMoney(r.totalSales),
      invoiceCount: r.invoiceCount,
      receivableBalance: roundMoney((r.receivableBalance || 0))
    }));

    // 9. Inactive Customers / Suppliers (Zero transactions in period)
    // For Purchase mode: strictly include only actual suppliers (name_type = 2) or dual parties (name_type = 3)
    // who have prior purchase history, so customer-only parties never appear in Inactive Suppliers.
    const inactivePartyFilter = isPurchase
      ? `AND (n.name_type = 2 OR (n.name_type = 3 AND EXISTS (
            SELECT 1 FROM kb_transactions tp
            WHERE tp.txn_name_id = n.name_id
              AND tp.txn_type IN (${primaryTypesSql})
              AND tp.txn_status != 4
              AND COALESCE(tp.is_deleted, 0) = 0
         )))`
      : `AND (n.name_type = 1 OR (n.name_type = 3 AND EXISTS (
            SELECT 1 FROM kb_transactions ts
            WHERE ts.txn_name_id = n.name_id
              AND ts.txn_type IN (${primaryTypesSql})
              AND ts.txn_status != 4
              AND COALESCE(ts.is_deleted, 0) = 0
         )))`;
    const inactiveRows = conn.prepare(`
      SELECT 
        n.name_id as partyId,
        n.full_name as partyName,
        COALESCE(n.phone_number, '') as phone,
        COALESCE(MAX(t.txn_date), '${isPurchase ? 'No Purchases' : 'No Sales'}') as lastTxnDate,
        ${isPurchase ? 'ABS(MIN(0, COALESCE(n.amount, 0.0)))' : 'MAX(0, COALESCE(n.amount, 0.0))'} as receivableBalance
      FROM kb_names n
      LEFT JOIN kb_transactions t ON n.name_id = t.txn_name_id AND t.txn_type IN (${primaryTypesSql}) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
      WHERE n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0
        ${inactivePartyFilter}
        AND n.name_id NOT IN (
          SELECT DISTINCT t2.txn_name_id 
          FROM kb_transactions t2 
          WHERE t2.txn_type IN (${primaryTypesSql}) AND t2.txn_status != 4 AND COALESCE(t2.is_deleted, 0) = 0
            AND DATE(SUBSTR(t2.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
            AND t2.txn_name_id IS NOT NULL
        )
      GROUP BY n.name_id
      ORDER BY receivableBalance DESC, n.full_name ASC
      LIMIT 10
    `).all(sDate, eDate) as any[];

    const inactiveCustomers = inactiveRows.map(r => ({
      partyId: r.partyId,
      partyName: r.partyName,
      phone: r.phone,
      lastTxnDate: r.lastTxnDate,
      receivableBalance: roundMoney((r.receivableBalance || 0))
    }));

    // 10. Receivables (Sales) or Payables (Purchase) by Party
    const recRows = conn.prepare(`
      SELECT 
        n.name_id as partyId,
        n.full_name as partyName,
        COALESCE(n.phone_number, '') as phone,
        ABS(COALESCE(n.amount, 0.0)) as receivableBalance,
        COUNT(CASE WHEN t.txn_type IN (${primaryTypesSql}) AND t.txn_status IN (1, 2) AND COALESCE(t.is_deleted, 0) = 0 THEN 1 END) as pendingInvoicesCount
      FROM kb_names n
      LEFT JOIN kb_transactions t ON n.name_id = t.txn_name_id
      WHERE n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0 AND ${isPurchase ? 'n.amount < 0' : 'n.amount > 0'}
      GROUP BY n.name_id
      ORDER BY receivableBalance DESC
      LIMIT 10
    `).all() as any[];

    const receivablesByCustomer = recRows.map(r => ({
      partyId: r.partyId,
      partyName: r.partyName,
      phone: r.phone,
      receivableBalance: roundMoney(r.receivableBalance),
      pendingInvoicesCount: r.pendingInvoicesCount || 0
    }));

    return {
      mode,
      startDate: sDate,
      endDate: eDate,
      annualKPIs: {
        salesThisYear,
        costThisYear,
        profitsThisYear,
        marginPercentThisYear,
        averageOrderValue: averageOrderValueAnnual,
        totalInvoices,
      },
      periodKPIs: {
        sales: periodSales,
        cost: periodCost,
        profits: periodProfits,
        marginPercent: periodMargin,
        invoiceCount: periodInvoiceCount,
        averageOrderValue: periodAOV,
        growthPercent,
        comparisonText,
      },
      trendBuckets,
      salesByProduct,
      topPerformingItems,
      mostProfitableItems,
      slowMovingItems,
      topCustomers,
      inactiveCustomers,
      receivablesByCustomer,
    };
  }

  public getContextAnalytics(input: {
    module: AnalyticsModuleId;
    dateFrom?: string;
    dateTo?: string;
    statusFilter?: string;
  }): ContextAnalyticsResult {
    return buildContextAnalytics(this.getConn(), input);
  }

  /**
   * Fast SQLite-backed drill-down analytics powering all 14 dedicated Sales & Purchase analytics sub-pages.
   * Uses indexed SQL aggregations + strict LIMIT/OFFSET pagination (never loads full tables into renderer).
   */
  public getAnalyticsDrilldown(req: AnalyticsDrilldownRequest): AnalyticsDrilldownResult {
    const conn = this.getConn();
    const isPurchase = req.mode === 'purchase';
    const primaryTypesSql = isPurchase ? '2' : '1, 10';
    const sDate = cleanYMD(req.startDate) || todayLocalYMD();
    const eDate = cleanYMD(req.endDate) || todayLocalYMD();
    const search = String(req.search || '').trim();
    const searchLike = `%${search}%`;
    const categoryFilter = String(req.category || '').trim();
    const limit = Math.max(10, Math.min(200, Number(req.limit) || 50));
    const offset = Math.max(0, Number(req.offset) || 0);
    const sortDir = req.sortDir === 'asc' ? 'ASC' : 'DESC';

    const r2 = (n: number) => roundMoney((Number(n) || 0));

    // Fetch distinct categories once for item-based drill-downs
    const categories = (
      conn
        .prepare('SELECT category_name FROM kb_item_categories WHERE TRIM(COALESCE(category_name, \'\')) != \'\' ORDER BY category_name ASC')
        .all() as Array<{ category_name: string }>
    ).map((c) => c.category_name);

    const view = req.view;

    // =========================================================================
    // A. ITEM-BASED DRILL-DOWNS (Sales & Purchase)
    // =========================================================================
    if (
      view === 'item-performance' ||
      view === 'top-performing' ||
      view === 'most-profitable' ||
      view === 'slow-moving' ||
      view === 'purchased-items' ||
      view === 'top-purchased' ||
      view === 'highest-spend'
    ) {
      const catClause = categoryFilter && categoryFilter !== 'all' ? 'AND COALESCE(c.category_name, \'General\') = ?' : '';
      const searchClause = search ? 'AND (i.item_name LIKE ? OR COALESCE(i.item_code, \'\') LIKE ? OR COALESCE(c.category_name, \'\') LIKE ?)' : '';
      const baseParams: any[] = [sDate, eDate];
      if (categoryFilter && categoryFilter !== 'all') baseParams.push(categoryFilter);
      if (search) baseParams.push(searchLike, searchLike, searchLike);

      const maxQtyThresh = req.maxQty !== undefined && Number.isFinite(Number(req.maxQty)) ? Number(req.maxQty) : 5;
      const minMarginVal = req.minMargin !== undefined && Number.isFinite(Number(req.minMargin)) ? Number(req.minMargin) : 0;

      let havingClause = '';
      if (view === 'slow-moving') {
        havingClause = `HAVING qty_moved <= ${Math.max(0, maxQtyThresh)}`;
      } else if (view === 'top-performing' || view === 'top-purchased' || view === 'highest-spend') {
        havingClause = 'HAVING qty_moved > 0 OR amount_total > 0';
      } else if (view === 'most-profitable') {
        havingClause = `HAVING amount_total > 0 AND (CASE WHEN amount_total > 0 THEN ((amount_total - cost_total) / amount_total) * 100 ELSE 0 END) >= ${minMarginVal}`;
      }

      const sortMap: Record<string, string> = {
        name: 'item_name',
        category: 'category_name',
        qty: 'qty_moved',
        revenue: 'amount_total',
        spend: 'amount_total',
        cost: 'cost_total',
        tax: 'tax_total',
        profit: 'profit_total',
        margin: 'margin_pct',
        stock: 'current_stock',
        stockValue: 'stock_value',
        lastDate: 'last_txn_date',
      };
      const defaultSort =
        view === 'top-purchased'
          ? 'qty_moved'
          : view === 'most-profitable'
            ? 'profit_total'
            : view === 'slow-moving'
              ? 'stock_value'
              : view === 'highest-spend'
                ? 'amount_total'
                : 'amount_total';
      const orderCol = sortMap[req.sortBy || ''] || defaultSort;

      const cteSql = `
        WITH item_agg AS (
          SELECT
            i.item_id,
            i.item_name,
            COALESCE(i.item_code, '') AS item_code,
            COALESCE(c.category_name, 'General') AS category_name,
            COALESCE(i.item_stock_quantity, 0) AS current_stock,
            COALESCE(i.item_stock_value, 0) AS stock_value,
            COALESCE(i.item_purchase_unit_price, 0) AS purchase_price,
            COALESCE(i.item_sale_unit_price, 0) AS sale_price,
            COALESCE(SUM(li.quantity), 0) AS qty_moved,
            COALESCE(SUM(li.total_amount), 0) AS amount_total,
            COALESCE(SUM(li.lineitem_tax_amount), 0) AS tax_total,
            COALESCE(SUM(li.quantity * COALESCE(i.item_purchase_unit_price, 0)), 0) AS cost_total,
            MAX(SUBSTR(t.txn_date, 1, 10)) AS last_txn_date
          FROM kb_items i
          LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
          LEFT JOIN kb_lineitems li ON li.item_id = i.item_id
          LEFT JOIN kb_transactions t ON t.txn_id = li.lineitem_txn_id
            AND t.txn_type IN (${primaryTypesSql})
            AND t.txn_status != 4
            AND COALESCE(t.is_deleted, 0) = 0
            AND SUBSTR(t.txn_date, 1, 10) >= ?
            AND SUBSTR(t.txn_date, 1, 10) <= ?
          WHERE i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0
            ${catClause}
            ${searchClause}
          GROUP BY i.item_id
          ${havingClause}
        )
        SELECT
          *,
          (amount_total - tax_total) AS taxable_total,
          (amount_total - cost_total) AS profit_total,
          CASE WHEN amount_total > 0 THEN ((amount_total - cost_total) / amount_total) * 100 ELSE 0 END AS margin_pct,
          CASE WHEN amount_total > 0 THEN (tax_total / amount_total) * 100 ELSE 0 END AS tax_pct
        FROM item_agg
      `;

      const countRow = conn.prepare(`SELECT COUNT(*) AS cnt FROM (${cteSql})`).get(...baseParams) as any;
      const kpiRow = conn
        .prepare(
          `SELECT COALESCE(SUM(qty_moved), 0) AS total_qty,
                  COALESCE(SUM(amount_total), 0) AS total_amt,
                  COALESCE(SUM(tax_total), 0) AS total_tax,
                  COALESCE(SUM(profit_total), 0) AS total_profit,
                  COALESCE(SUM(stock_value), 0) AS total_stock_val
           FROM (${cteSql})`
        )
        .get(...baseParams) as any;

      const rawRows = conn
        .prepare(`${cteSql} ORDER BY ${orderCol} ${sortDir}, item_name ASC LIMIT ? OFFSET ?`)
        .all(...baseParams, limit, offset) as any[];

      const rows = rawRows.map((r) => ({
        itemId: r.item_id,
        itemName: r.item_name,
        itemCode: r.item_code,
        categoryName: r.category_name,
        qty: r2(r.qty_moved),
        revenue: r2(r.amount_total),
        taxable: r2(r.taxable_total),
        cost: r2(r.cost_total),
        tax: r2(r.tax_total),
        taxPercent: r2(r.tax_pct),
        profit: r2(r.profit_total),
        marginPercent: r2(r.margin_pct),
        currentStock: r2(r.current_stock),
        stockValue: r2(r.stock_value),
        lastTxnDate: r.last_txn_date || 'Never',
      }));

      return {
        view,
        mode: req.mode,
        rows,
        totalCount: Number(countRow?.cnt || 0),
        categories,
        kpis: isPurchase
          ? [
              { label: 'Matching Items', value: Number(countRow?.cnt || 0), tone: 'blue' },
              { label: 'Total Qty Purchased', value: r2(kpiRow?.total_qty || 0), tone: 'slate' },
              { label: 'Total Spend', value: r2(kpiRow?.total_amt || 0), subtext: 'currency', tone: 'purple' },
              { label: 'Input GST / Tax', value: r2(kpiRow?.total_tax || 0), subtext: 'currency', tone: 'emerald' },
            ]
          : [
              { label: 'Matching Items', value: Number(countRow?.cnt || 0), tone: 'blue' },
              { label: view === 'slow-moving' ? 'Stock Value Tied Up' : 'Total Qty Sold', value: view === 'slow-moving' ? r2(kpiRow?.total_stock_val || 0) : r2(kpiRow?.total_qty || 0), subtext: view === 'slow-moving' ? 'currency' : undefined, tone: view === 'slow-moving' ? 'amber' : 'slate' },
              { label: 'Total Revenue', value: r2(kpiRow?.total_amt || 0), subtext: 'currency', tone: 'blue' },
              { label: 'Gross Profit', value: r2(kpiRow?.total_profit || 0), subtext: 'currency', tone: 'emerald' },
            ],
      };
    }

    // =========================================================================
    // B. LOW STOCK ALERT (Purchase)
    // =========================================================================
    if (view === 'low-stock-alert') {
      const catClause = categoryFilter && categoryFilter !== 'all' ? 'AND COALESCE(c.category_name, \'General\') = ?' : '';
      const searchClause = search ? 'AND (i.item_name LIKE ? OR COALESCE(i.item_code, \'\') LIKE ? OR COALESCE(c.category_name, \'\') LIKE ?)' : '';
      const params: any[] = [];
      if (categoryFilter && categoryFilter !== 'all') params.push(categoryFilter);
      if (search) params.push(searchLike, searchLike, searchLike);

      const whereSql = `
        WHERE i.item_is_active = 1
          AND COALESCE(i.is_deleted, 0) = 0
          AND i.item_type = 1
          AND (COALESCE(i.item_stock_quantity, 0) <= COALESCE(i.item_min_stock_quantity, 0) OR COALESCE(i.item_stock_quantity, 0) <= 5)
          ${catClause}
          ${searchClause}
      `;

      const countRow = conn
        .prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(COALESCE(i.item_stock_value, 0)), 0) AS total_val FROM kb_items i LEFT JOIN kb_item_categories c ON i.category_id = c.category_id ${whereSql}`)
        .get(...params) as any;

      const sortMap: Record<string, string> = {
        name: 'i.item_name',
        category: 'category_name',
        stock: 'current_stock',
        minStock: 'min_stock',
        reorder: 'suggested_reorder',
        stockValue: 'stock_value',
      };
      const orderCol = sortMap[req.sortBy || ''] || 'current_stock';
      const actualDir = req.sortBy ? sortDir : 'ASC';

      const rawRows = conn
        .prepare(`
          SELECT
            i.item_id,
            i.item_name,
            COALESCE(i.item_code, '') AS item_code,
            COALESCE(c.category_name, 'General') AS category_name,
            COALESCE(i.item_stock_quantity, 0) AS current_stock,
            COALESCE(i.item_min_stock_quantity, 0) AS min_stock,
            MAX(0, MAX(COALESCE(i.item_min_stock_quantity, 0), 5) - COALESCE(i.item_stock_quantity, 0)) AS suggested_reorder,
            COALESCE(i.item_stock_value, 0) AS stock_value,
            COALESCE(i.item_purchase_unit_price, 0) AS purchase_price
          FROM kb_items i
          LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
          ${whereSql}
          ORDER BY ${orderCol} ${actualDir}, i.item_name ASC
          LIMIT ? OFFSET ?
        `)
        .all(...params, limit, offset) as any[];

      const outOfStock = rawRows.filter((r) => Number(r.current_stock) <= 0).length;

      return {
        view,
        mode: req.mode,
        rows: rawRows.map((r) => ({
          itemId: r.item_id,
          itemName: r.item_name,
          itemCode: r.item_code,
          categoryName: r.category_name,
          currentStock: r2(r.current_stock),
          minStock: r2(r.min_stock),
          suggestedReorder: r2(r.suggested_reorder),
          stockValue: r2(r.stock_value),
          purchasePrice: r2(r.purchase_price),
        })),
        totalCount: Number(countRow?.cnt || 0),
        categories,
        kpis: [
          { label: 'Low Stock Items', value: Number(countRow?.cnt || 0), tone: 'amber' },
          { label: 'Out of Stock (Page)', value: outOfStock, tone: 'rose' },
          { label: 'Stock Value', value: r2(countRow?.total_val || 0), subtext: 'currency', tone: 'blue' },
          { label: 'Mode', value: 'Reorder Alert', tone: 'slate' },
        ],
      };
    }

    // =========================================================================
    // C. TOP CUSTOMERS / TOP SUPPLIERS
    // =========================================================================
    if (view === 'top-customers' || view === 'top-suppliers') {
      const searchClause = search ? 'AND (n.full_name LIKE ? OR COALESCE(n.phone_number, \'\') LIKE ?)' : '';
      const params: any[] = [sDate, eDate];
      if (search) params.push(searchLike, searchLike);

      const cteSql = `
        SELECT
          n.name_id AS party_id,
          n.full_name AS party_name,
          COALESCE(n.phone_number, '') AS phone,
          COUNT(t.txn_id) AS bill_count,
          COALESCE(SUM(t.txn_total_amount), 0) AS total_amount,
          CASE WHEN COUNT(t.txn_id) > 0 THEN COALESCE(SUM(t.txn_total_amount), 0) / COUNT(t.txn_id) ELSE 0 END AS avg_bill,
          MAX(SUBSTR(t.txn_date, 1, 10)) AS last_txn_date,
          ABS(COALESCE(n.amount, 0)) AS balance
        FROM kb_transactions t
        INNER JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type IN (${primaryTypesSql})
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND SUBSTR(t.txn_date, 1, 10) >= ?
          AND SUBSTR(t.txn_date, 1, 10) <= ?
          ${searchClause}
        GROUP BY n.name_id
      `;

      const countRow = conn.prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS sum_amt, COALESCE(SUM(bill_count), 0) AS sum_bills FROM (${cteSql})`).get(...params) as any;
      const sortMap: Record<string, string> = {
        name: 'party_name',
        total: 'total_amount',
        bills: 'bill_count',
        avgBill: 'avg_bill',
        lastDate: 'last_txn_date',
        balance: 'balance',
      };
      const orderCol = sortMap[req.sortBy || ''] || 'total_amount';

      const rawRows = conn
        .prepare(`${cteSql} ORDER BY ${orderCol} ${sortDir}, party_name ASC LIMIT ? OFFSET ?`)
        .all(...params, limit, offset) as any[];

      return {
        view,
        mode: req.mode,
        rows: rawRows.map((r) => ({
          partyId: r.party_id,
          partyName: r.party_name,
          phone: r.phone,
          billCount: Number(r.bill_count || 0),
          totalAmount: r2(r.total_amount),
          avgBill: r2(r.avg_bill),
          lastTxnDate: r.last_txn_date || '-',
          balance: r2(r.balance),
        })),
        totalCount: Number(countRow?.cnt || 0),
        categories: [],
        kpis: [
          { label: isPurchase ? 'Active Suppliers' : 'Active Customers', value: Number(countRow?.cnt || 0), tone: 'blue' },
          { label: isPurchase ? 'Total Spend' : 'Total Revenue', value: r2(countRow?.sum_amt || 0), subtext: 'currency', tone: 'emerald' },
          { label: isPurchase ? 'Total Bills' : 'Total Invoices', value: Number(countRow?.sum_bills || 0), tone: 'purple' },
          { label: isPurchase ? 'Avg Bill' : 'Avg Order Value', value: Number(countRow?.sum_bills || 0) > 0 ? r2(Number(countRow?.sum_amt || 0) / Number(countRow?.sum_bills || 1)) : 0, subtext: 'currency', tone: 'slate' },
        ],
      };
    }

    // =========================================================================
    // D. INACTIVE CUSTOMERS / INACTIVE SUPPLIERS
    // =========================================================================
    if (view === 'inactive-customers' || view === 'inactive-suppliers') {
      const searchClause = search ? 'AND (n.full_name LIKE ? OR COALESCE(n.phone_number, \'\') LIKE ?)' : '';
      const inactivePartyFilter = isPurchase
        ? `AND (n.name_type = 2 OR (n.name_type = 3 AND EXISTS (
              SELECT 1 FROM kb_transactions tp
              WHERE tp.txn_name_id = n.name_id
                AND tp.txn_type IN (${primaryTypesSql})
                AND tp.txn_status != 4
                AND COALESCE(tp.is_deleted, 0) = 0
           )))`
        : `AND (n.name_type = 1 OR (n.name_type = 3 AND EXISTS (
              SELECT 1 FROM kb_transactions ts
              WHERE ts.txn_name_id = n.name_id
                AND ts.txn_type IN (${primaryTypesSql})
                AND ts.txn_status != 4
                AND COALESCE(ts.is_deleted, 0) = 0
           )))`;

      const inactiveDays = String(req.inactiveDays || 'all');
      let daysHaving = '';
      if (inactiveDays === 'never') {
        daysHaving = 'HAVING last_txn_date IS NULL';
      } else if (inactiveDays === '30' || inactiveDays === '60' || inactiveDays === '90') {
        daysHaving = `HAVING last_txn_date IS NULL OR days_inactive >= ${Number(inactiveDays)}`;
      }

      const params: any[] = [sDate, eDate];
      if (search) params.push(searchLike, searchLike);

      const cteSql = `
        SELECT
          n.name_id AS party_id,
          n.full_name AS party_name,
          COALESCE(n.phone_number, '') AS phone,
          MAX(SUBSTR(t.txn_date, 1, 10)) AS last_txn_date,
          COALESCE(SUM(t.txn_total_amount), 0) AS lifetime_value,
          ${isPurchase ? 'ABS(MIN(0, COALESCE(n.amount, 0.0)))' : 'MAX(0, COALESCE(n.amount, 0.0))'} AS balance,
          CASE
            WHEN MAX(t.txn_date) IS NULL THEN 99999
            ELSE CAST(julianday('now') - julianday(MAX(SUBSTR(t.txn_date, 1, 10))) AS INTEGER)
          END AS days_inactive
        FROM kb_names n
        LEFT JOIN kb_transactions t ON n.name_id = t.txn_name_id
          AND t.txn_type IN (${primaryTypesSql})
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
        WHERE n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0
          ${inactivePartyFilter}
          AND n.name_id NOT IN (
            SELECT DISTINCT t2.txn_name_id
            FROM kb_transactions t2
            WHERE t2.txn_type IN (${primaryTypesSql})
              AND t2.txn_status != 4
              AND COALESCE(t2.is_deleted, 0) = 0
              AND SUBSTR(t2.txn_date, 1, 10) >= ?
              AND SUBSTR(t2.txn_date, 1, 10) <= ?
              AND t2.txn_name_id IS NOT NULL
          )
          ${searchClause}
        GROUP BY n.name_id
        ${daysHaving}
      `;

      const countRow = conn.prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(balance), 0) AS sum_bal, COALESCE(SUM(lifetime_value), 0) AS sum_ltv FROM (${cteSql})`).get(...params) as any;
      const sortMap: Record<string, string> = {
        name: 'party_name',
        balance: 'balance',
        lifetime: 'lifetime_value',
        daysInactive: 'days_inactive',
        lastDate: 'last_txn_date',
      };
      const orderCol = sortMap[req.sortBy || ''] || 'balance';

      const rawRows = conn
        .prepare(`${cteSql} ORDER BY ${orderCol} ${sortDir}, party_name ASC LIMIT ? OFFSET ?`)
        .all(...params, limit, offset) as any[];

      return {
        view,
        mode: req.mode,
        rows: rawRows.map((r) => ({
          partyId: r.party_id,
          partyName: r.party_name,
          phone: r.phone,
          lastTxnDate: r.last_txn_date || 'Never',
          daysInactive: r.days_inactive >= 99999 ? null : Number(r.days_inactive || 0),
          lifetimeValue: r2(r.lifetime_value),
          balance: r2(r.balance),
        })),
        totalCount: Number(countRow?.cnt || 0),
        categories: [],
        kpis: [
          { label: isPurchase ? 'Inactive Suppliers' : 'Inactive Customers', value: Number(countRow?.cnt || 0), tone: 'amber' },
          { label: isPurchase ? 'Pending Payable' : 'Pending Receivable', value: r2(countRow?.sum_bal || 0), subtext: 'currency', tone: 'rose' },
          { label: 'Lifetime Value', value: r2(countRow?.sum_ltv || 0), subtext: 'currency', tone: 'blue' },
          { label: 'Filter', value: inactiveDays === 'all' ? 'All Inactive' : inactiveDays === 'never' ? 'Never Billed' : `${inactiveDays}+ Days`, tone: 'slate' },
        ],
      };
    }

    // =========================================================================
    // E. RECEIVABLES LEDGER / PAYABLES LEDGER (with Aging Buckets)
    // =========================================================================
    const searchClause = search ? 'AND (n.full_name LIKE ? OR COALESCE(n.phone_number, \'\') LIKE ?)' : '';
    const params: any[] = [];
    if (search) params.push(searchLike, searchLike);

    const aging = String(req.agingBucket || 'all');
    let agingHaving = '';
    if (aging === '0-30') agingHaving = 'HAVING overdue_days <= 30';
    else if (aging === '31-60') agingHaving = 'HAVING overdue_days BETWEEN 31 AND 60';
    else if (aging === '61-90') agingHaving = 'HAVING overdue_days BETWEEN 61 AND 90';
    else if (aging === '90+') agingHaving = 'HAVING overdue_days > 90';

    const cteSql = `
      SELECT
        n.name_id AS party_id,
        n.full_name AS party_name,
        COALESCE(n.phone_number, '') AS phone,
        ABS(COALESCE(n.amount, 0.0)) AS due_amount,
        COUNT(CASE WHEN t.txn_type IN (${primaryTypesSql}) AND t.txn_status IN (1, 2) AND COALESCE(t.is_deleted, 0) = 0 THEN 1 END) AS pending_bills,
        MIN(CASE WHEN t.txn_type IN (${primaryTypesSql}) AND t.txn_status IN (1, 2) AND COALESCE(t.is_deleted, 0) = 0 THEN SUBSTR(t.txn_date, 1, 10) END) AS oldest_due_date,
        COALESCE(
          CAST(
            julianday('now') - julianday(
              MIN(CASE WHEN t.txn_type IN (${primaryTypesSql}) AND t.txn_status IN (1, 2) AND COALESCE(t.is_deleted, 0) = 0 THEN SUBSTR(t.txn_date, 1, 10) END)
            ) AS INTEGER
          ),
          0
        ) AS overdue_days
      FROM kb_names n
      LEFT JOIN kb_transactions t ON n.name_id = t.txn_name_id
      WHERE n.name_is_active = 1
        AND COALESCE(n.is_deleted, 0) = 0
        AND ${isPurchase ? 'n.amount < -0.01' : 'n.amount > 0.01'}
        ${searchClause}
      GROUP BY n.name_id
      ${agingHaving}
    `;

    const countRow = conn.prepare(`SELECT COUNT(*) AS cnt, COALESCE(SUM(due_amount), 0) AS sum_due, COALESCE(SUM(pending_bills), 0) AS sum_bills FROM (${cteSql})`).get(...params) as any;
    const sortMap: Record<string, string> = {
      name: 'party_name',
      due: 'due_amount',
      pendingBills: 'pending_bills',
      overdueDays: 'overdue_days',
    };
    const orderCol = sortMap[req.sortBy || ''] || 'due_amount';

    const rawRows = conn
      .prepare(`${cteSql} ORDER BY ${orderCol} ${sortDir}, party_name ASC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as any[];

    return {
      view,
      mode: req.mode,
      rows: rawRows.map((r) => ({
        partyId: r.party_id,
        partyName: r.party_name,
        phone: r.phone,
        dueAmount: r2(r.due_amount),
        pendingBills: Number(r.pending_bills || 0),
        oldestDueDate: r.oldest_due_date || '-',
        overdueDays: Math.max(0, Number(r.overdue_days || 0)),
      })),
      totalCount: Number(countRow?.cnt || 0),
      categories: [],
      kpis: [
        { label: isPurchase ? 'Suppliers Pending' : 'Customers Pending', value: Number(countRow?.cnt || 0), tone: 'blue' },
        { label: isPurchase ? 'Total Payable' : 'Total Receivable', value: r2(countRow?.sum_due || 0), subtext: 'currency', tone: 'rose' },
        { label: 'Pending Bills', value: Number(countRow?.sum_bills || 0), tone: 'amber' },
        { label: 'Aging Filter', value: aging === 'all' ? 'All Buckets' : `${aging}d`, tone: 'slate' },
      ],
    };
  }
}
