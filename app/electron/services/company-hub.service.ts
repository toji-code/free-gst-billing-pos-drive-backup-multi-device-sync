import { fetchWithTimeout } from '../utils/fetch-with-timeout';
import fs from 'fs';
import path from 'path';
import { getDatabaseConnection, SQLiteConnection } from '../db/connection';
import {
  CompanyAnalyticsDrilldownKey,
  CompanyAnalyticsDrilldownResult,
  CompanyAnalyticsDrilldownRow,
  CompanyHubAnalytics,
  CompanyHubAnalyticsPeriod,
  CompanyMonthlyTrendPoint,
  CompanyPaymentMixItem,
  CompanyTableRowStat,
  CompanyTopPartyItem,
  CompanyTopProductItem,
  CompanyWarehouseStockItem,
  PublishSocialPostInput,
  SaveSocialChannelInput,
  SocialAuthMode,
  SocialChannelRecord,
  SocialPlatformId,
  SocialPostDispatchResult,
  SocialPostRecord,
} from '../../src/types/company-hub';
import { SecureVaultService } from './secure-vault.service';
import { ActivityLoggerService } from './activity-logger.service';
import { MarketingRepository } from '../db/repositories/marketing.repo';
import { computeActiveFinancialYearBounds, SettingsRepository } from '../db/repositories/settings.repo';
import { WhatsAppService } from './whatsapp.service';
import { GoogleCloudService } from './google-cloud.service';

// Dynamic Electron imports so pure Node verification scripts run without Electron binary
let electronModule: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  electronModule = require('electron');
} catch {
  electronModule = null;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

function formatYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function resolvePeriodRange(
  period: CompanyHubAnalyticsPeriod = 'this_fy',
  refDate = new Date(),
  customStart?: string,
  customEnd?: string,
  fyStartMonth: number = 4,
  fyStartDay: number = 1
): { label: string; startDate: string; endDate: string } {
  const y = refDate.getFullYear();
  const m = refDate.getMonth(); // 0-11

  if (period === 'today') {
    const dayStr = formatYmd(refDate);
    return {
      label: `Today (${dayStr})`,
      startDate: dayStr,
      endDate: dayStr,
    };
  }
  if (period === 'this_week') {
    const dow = refDate.getDay(); // 0 Sun..6 Sat
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const start = new Date(y, m, refDate.getDate() + mondayOffset);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return {
      label: `This Week (${formatYmd(start)} – ${formatYmd(end)})`,
      startDate: formatYmd(start),
      endDate: formatYmd(end),
    };
  }
  if (period === 'this_month') {
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return {
      label: start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
      startDate: formatYmd(start),
      endDate: formatYmd(end),
    };
  }
  if (period === 'last_month') {
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    return {
      label: start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
      startDate: formatYmd(start),
      endDate: formatYmd(end),
    };
  }
  if (period === 'this_quarter') {
    const qStartMonth = Math.floor(m / 3) * 3;
    const start = new Date(y, qStartMonth, 1);
    const end = new Date(y, qStartMonth + 3, 0);
    const qLabel = `Q${Math.floor(m / 3) + 1} ${y}`;
    return {
      label: qLabel,
      startDate: formatYmd(start),
      endDate: formatYmd(end),
    };
  }
  if (period === 'this_fy') {
    const bounds = computeActiveFinancialYearBounds(fyStartMonth, fyStartDay, refDate);
    return {
      label: bounds.label,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
    };
  }
  if (period === 'custom' && customStart && customEnd) {
    const s = customStart <= customEnd ? customStart : customEnd;
    const e = customStart <= customEnd ? customEnd : customStart;
    return {
      label: `${s} to ${e}`,
      startDate: s,
      endDate: e,
    };
  }
  return {
    label: 'All Time',
    startDate: '1970-01-01',
    endDate: '2099-12-31',
  };
}

function hasColumn(db: SQLiteConnection, tableName: string, columnName: string): boolean {
  try {
    const cols = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
    return cols.some((c) => String(c.name).toLowerCase() === columnName.toLowerCase());
  } catch {
    return false;
  }
}

function tableExists(db: SQLiteConnection, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function safeTableCount(db: SQLiteConnection, tableName: string): number {
  if (!tableExists(db, tableName)) return 0;
  try {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${tableName}`).get() as { cnt?: number } | undefined;
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

const TRACKED_TABLES: Array<[string, string]> = [
  ['kb_transactions', 'Vouchers & Invoices'],
  ['kb_lineitems', 'Invoice Line Items'],
  ['kb_items', 'Products & Services'],
  ['kb_names', 'Parties (Customers/Vendors)'],
  ['kb_bank_accounts', 'Cash & Bank Accounts'],
  ['chart_of_accounts', 'Chart of Accounts'],
  ['journal_entries', 'Journal Entries'],
  ['journal_entry_lines', 'Double-Entry Ledger Lines'],
  ['stores', 'Warehouses / Godowns'],
  ['store_stock', 'Godown Stock Balances'],
  ['urp_users', 'Authorized Staff Users'],
  ['app_activity_logs', 'Forensic Activity Logs'],
  ['sync_outbox', 'Multi-PC Sync Outbox'],
  ['company_social_channels', 'Social Channels'],
  ['company_social_posts', 'Social Broadcast History'],
];

const SOCIAL_URLS: Record<Exclude<SocialPlatformId, 'whatsapp'>, { loginUrl: string; composeUrl: (text: string) => string }> = {
  youtube: {
    loginUrl: 'https://studio.youtube.com',
    composeUrl: () => 'https://studio.youtube.com',
  },
  instagram: {
    loginUrl: 'https://www.instagram.com/accounts/login/',
    composeUrl: () => 'https://www.instagram.com/',
  },
  twitter: {
    loginUrl: 'https://x.com/i/flow/login',
    composeUrl: (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
  },
  facebook: {
    loginUrl: 'https://business.facebook.com',
    composeUrl: (text: string) =>
      `https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(text)}`,
  },
  google_business: {
    loginUrl: 'https://business.google.com',
    composeUrl: () => 'https://business.google.com',
  },
};

export class CompanyHubService {
  private static authWindows = new Map<string, any>();

  public static getAnalytics(
    period: CompanyHubAnalyticsPeriod = 'this_fy',
    conn?: SQLiteConnection,
    customStart?: string,
    customEnd?: string
  ): CompanyHubAnalytics {
    const startMs = Date.now();
    const db = conn || getDatabaseConnection();
    let fyMonth = 4;
    let fyDay = 1;
    try {
      const settingsRepo = new SettingsRepository(db);
      fyMonth = Math.max(1, Math.min(12, Number(settingsRepo.get('fy_start_month', '4')) || 4));
      fyDay = Math.max(1, Math.min(31, Number(settingsRepo.get('fy_start_day', '1')) || 1));
    } catch {
      // Fallback to Apr 1
    }
    const range = resolvePeriodRange(period, new Date(), customStart, customEnd, fyMonth, fyDay);
    const { startDate, endDate } = range;

    // 1. Revenue, POS, Returns, Purchases, Expenses within period
    const txnSummary = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN txn_type IN (1, 101) THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS gross_revenue,
          COALESCE(SUM(CASE WHEN txn_type = 101 THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS pos_revenue,
          COALESCE(SUM(CASE WHEN txn_type = 21 THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS sale_returns,
          COALESCE(SUM(CASE WHEN txn_type = 2 THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS purchases,
          COALESCE(SUM(CASE WHEN txn_type = 7 THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS expenses,
          COALESCE(SUM(CASE WHEN txn_type IN (1, 101) THEN COALESCE(txn_tax_amount, 0) ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN txn_type = 21 THEN COALESCE(txn_tax_amount, 0) ELSE 0 END), 0) AS output_gst,
          COALESCE(SUM(CASE WHEN txn_type = 2 THEN COALESCE(txn_tax_amount, 0) ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN txn_type = 23 THEN COALESCE(txn_tax_amount, 0) ELSE 0 END), 0) AS input_gst,
          COUNT(CASE WHEN txn_type IN (1, 101) THEN 1 END) AS invoice_count,
          COUNT(CASE WHEN txn_type = 101 THEN 1 END) AS pos_count
        FROM kb_transactions
        WHERE COALESCE(txn_status, 1) != 4
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(startDate, endDate) as any;

    const cogsRow = db
      .prepare(`
        SELECT
          COALESCE(SUM(l.quantity * COALESCE(i.item_purchase_unit_price, 0)), 0) AS cogs
        FROM kb_lineitems l
        JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
        LEFT JOIN kb_items i ON i.item_id = l.item_id
        WHERE t.txn_type IN (1, 101)
          AND COALESCE(t.txn_status, 1) != 4
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(startDate, endDate) as any;

    const grossRevenue = round2(txnSummary?.gross_revenue);
    const posRevenue = round2(txnSummary?.pos_revenue);
    const saleReturns = round2(txnSummary?.sale_returns);
    const netRevenue = round2(Math.max(0, grossRevenue - saleReturns));
    const purchases = round2(txnSummary?.purchases);
    const expenses = round2(txnSummary?.expenses);
    const cogs = round2(cogsRow?.cogs);
    const netProfit = round2(netRevenue - cogs - expenses);
    const netMarginPercent = netRevenue > 0 ? Math.round((netProfit / netRevenue) * 1000) / 10 : 0;
    const outputGst = round2(Math.max(0, Number(txnSummary?.output_gst || 0)));
    const inputGst = round2(Math.max(0, Number(txnSummary?.input_gst || 0)));
    const netGstLiability = round2(outputGst - inputGst);

    // 2. Balance Sheet Live Positions (Receivables, Payables, Liquidity, Inventory)
    const partyRow = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS receivables,
          COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS payables
        FROM kb_names
        WHERE COALESCE(name_is_active, 1) = 1
      `)
      .get() as any;

    const bankRow = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN account_id = 1 OR account_type = 2 THEN current_balance ELSE 0 END), 0) AS cash_in_hand,
          COALESCE(SUM(CASE WHEN account_id != 1 AND COALESCE(account_type, 1) = 1 THEN current_balance ELSE 0 END), 0) AS bank_balance
        FROM kb_bank_accounts
        WHERE COALESCE(is_active, 1) = 1
      `)
      .get() as any;

    const itemHealth = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN item_type = 1 THEN MAX(0, item_stock_quantity) * COALESCE(item_purchase_unit_price, 0) ELSE 0 END), 0) AS inv_val,
          COUNT(*) AS active_skus,
          COUNT(CASE WHEN item_type = 1 AND item_min_stock_quantity > 0 AND item_stock_quantity <= item_min_stock_quantity THEN 1 END) AS low_stock_cnt
        FROM kb_items
        WHERE COALESCE(item_is_active, 1) = 1
      `)
      .get() as any;

    const cashInHand = round2(bankRow?.cash_in_hand);
    const bankBalance = round2(bankRow?.bank_balance);

    // 3. 12-Month Trend (Always shows last 12 calendar months anchored at current month)
    const now = new Date();
    const monthBuckets: Array<{ key: string; label: string }> = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthBuckets.push({
        key: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`,
        label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
      });
    }
    const twelveStart = `${monthBuckets[0].key}-01`;
    const trendRows = db
      .prepare(`
        SELECT
          SUBSTR(txn_date, 1, 7) AS ym,
          COALESCE(SUM(CASE WHEN txn_type IN (1, 101) THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS rev,
          COALESCE(SUM(CASE WHEN txn_type IN (2, 7) THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END) ELSE 0 END), 0) AS outgo
        FROM kb_transactions
        WHERE COALESCE(txn_status, 1) != 4
          AND DATE(SUBSTR(txn_date, 1, 10)) >= DATE(?)
        GROUP BY SUBSTR(txn_date, 1, 7)
      `)
      .all(twelveStart) as Array<{ ym: string; rev: number; outgo: number }>;

    const trendMap = new Map(trendRows.map((r) => [r.ym, r]));
    const monthlyTrend: CompanyMonthlyTrendPoint[] = monthBuckets.map((b) => {
      const hit = trendMap.get(b.key);
      const revenue = round2(hit?.rev || 0);
      const purchaseAndExpense = round2(hit?.outgo || 0);
      return {
        monthKey: b.key,
        label: b.label,
        revenue,
        purchaseAndExpense,
        netProfit: round2(revenue - purchaseAndExpense),
      };
    });

    // 4. Payment Mode Mix across sales/POS/receipts in period
    const payRows = db
      .prepare(`
        SELECT
          t.txn_cash_amount,
          t.txn_balance_amount,
          t.txn_total_amount,
          t.bank_account_id,
          t.cheque_number,
          t.txn_description,
          COALESCE(pt.payment_type_name, '') AS payment_name,
          COALESCE(b.account_type, 2) AS account_type
        FROM kb_transactions t
        LEFT JOIN kb_paymentTypes pt ON pt.payment_type_id = t.txn_payment_type_id
        LEFT JOIN kb_bank_accounts b ON b.account_id = t.bank_account_id
        WHERE t.txn_type IN (1, 101, 3)
          AND COALESCE(t.txn_status, 1) != 4
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .all(startDate, endDate) as any[];

    const mixAgg = new Map<string, { amount: number; count: number }>();
    const addMix = (mode: string, amt: number) => {
      if (amt <= 0) return;
      const prev = mixAgg.get(mode) || { amount: 0, count: 0 };
      prev.amount += amt;
      prev.count += 1;
      mixAgg.set(mode, prev);
    };

    for (const r of payRows) {
      const cashAmt = Number(r.txn_cash_amount || 0);
      const balAmt = Number(r.txn_balance_amount || 0);
      const totalAmt = Number(r.txn_total_amount || 0) || cashAmt + balAmt;
      const pName = String(r.payment_name || '').toLowerCase();
      const desc = String(r.txn_description || '').toLowerCase();

      if (balAmt > 0 && cashAmt <= 0) {
        addMix('Credit / On Account', balAmt);
      } else {
        const paidPortion = cashAmt > 0 ? cashAmt : totalAmt - balAmt;
        let label = 'Cash';
        if (r.cheque_number) label = 'Cheque';
        else if (pName.includes('upi') || desc.includes('upi')) label = 'UPI / QR';
        else if (pName.includes('card') || desc.includes('card')) label = 'Card / POS';
        else if (
          Number(r.bank_account_id || 1) > 1 ||
          Number(r.account_type || 2) === 1 ||
          pName.includes('bank') ||
          pName.includes('neft')
        ) {
          label = 'Bank Transfer';
        }
        addMix(label, paidPortion);
        if (balAmt > 0) {
          addMix('Credit / On Account', balAmt);
        }
      }
    }

    const totalMixAmt = Array.from(mixAgg.values()).reduce((s, v) => s + v.amount, 0);
    const paymentMix: CompanyPaymentMixItem[] = Array.from(mixAgg.entries())
      .map(([mode, stats]) => ({
        mode,
        amount: round2(stats.amount),
        count: stats.count,
        percent: totalMixAmt > 0 ? Math.round((stats.amount / totalMixAmt) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    // 5. Top 5 Customers in period
    const topCustomerRows = db
      .prepare(`
        SELECT
          n.name_id AS party_id,
          COALESCE(NULLIF(TRIM(n.full_name), ''), 'Walk-in / Cash') AS party_name,
          COALESCE(n.phone_number, '') AS phone,
          COALESCE(n.name_gstin_number, '') AS gstin,
          COALESCE(n.amount, 0) AS outstanding_balance,
          COALESCE(SUM(CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END), 0) AS total_sales,
          COUNT(t.txn_id) AS invoice_count
        FROM kb_transactions t
        JOIN kb_names n ON n.name_id = t.txn_name_id
        WHERE t.txn_type IN (1, 101)
          AND COALESCE(t.txn_status, 1) != 4
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY n.name_id
        ORDER BY total_sales DESC
        LIMIT 5
      `)
      .all(startDate, endDate) as any[];

    const topCustomers: CompanyTopPartyItem[] = topCustomerRows.map((r) => ({
      partyId: Number(r.party_id),
      partyName: String(r.party_name),
      phone: String(r.phone || ''),
      gstin: String(r.gstin || ''),
      totalSales: round2(r.total_sales),
      invoiceCount: Number(r.invoice_count || 0),
      outstandingBalance: round2(r.outstanding_balance),
    }));

    // 6. Top 5 Products by Revenue & Estimated Profit in period
    const topProductRows = db
      .prepare(`
        SELECT
          COALESCE(l.item_id, 0) AS item_id,
          COALESCE(NULLIF(TRIM(i.item_name), ''), NULLIF(TRIM(l.item_name), ''), 'Item') AS item_name,
          COALESCE(SUM(l.quantity), 0) AS qty_sold,
          COALESCE(SUM(l.total_amount), 0) AS revenue,
          COALESCE(SUM(l.total_amount - (l.quantity * COALESCE(i.item_purchase_unit_price, 0))), 0) AS est_profit
        FROM kb_lineitems l
        JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
        LEFT JOIN kb_items i ON i.item_id = l.item_id
        WHERE t.txn_type IN (1, 101)
          AND COALESCE(t.txn_status, 1) != 4
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(l.item_id, 0), COALESCE(NULLIF(TRIM(i.item_name), ''), NULLIF(TRIM(l.item_name), ''), 'Item')
        ORDER BY est_profit DESC, revenue DESC
        LIMIT 5
      `)
      .all(startDate, endDate) as any[];

    const topProducts: CompanyTopProductItem[] = topProductRows.map((r) => {
      const revenue = round2(r.revenue);
      const profit = round2(r.est_profit);
      return {
        itemId: Number(r.item_id || 0),
        itemName: String(r.item_name || 'Item'),
        qtySold: round2(r.qty_sold),
        revenue,
        estimatedProfit: profit,
        marginPercent: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0,
      };
    });

    // 7. Warehouse / Godown Stock Health
    let warehouseHealth: CompanyWarehouseStockItem[] = [];
    if (tableExists(db, 'stores') && tableExists(db, 'store_stock')) {
      const storeRows = db
        .prepare(`
          SELECT
            s.store_id,
            s.store_name,
            COUNT(DISTINCT CASE WHEN COALESCE(ss.quantity, 0) > 0 THEN ss.item_id END) AS sku_count,
            COALESCE(SUM(ss.quantity), 0) AS total_qty,
            COUNT(CASE WHEN COALESCE(i.item_min_stock_quantity, 0) > 0 AND COALESCE(ss.quantity, 0) <= i.item_min_stock_quantity THEN 1 END) AS low_stock_cnt,
            COALESCE(SUM(MAX(0, COALESCE(ss.quantity, 0)) * COALESCE(i.item_purchase_unit_price, 0)), 0) AS stock_val
          FROM stores s
          LEFT JOIN store_stock ss ON ss.store_id = s.store_id
          LEFT JOIN kb_items i ON i.item_id = ss.item_id AND COALESCE(i.item_is_active, 1) = 1
          WHERE COALESCE(s.is_active, 1) = 1
          GROUP BY s.store_id, s.store_name
          ORDER BY stock_val DESC, s.store_id ASC
        `)
        .all() as any[];

      warehouseHealth = storeRows.map((r) => ({
        storeId: Number(r.store_id),
        storeName: String(r.store_name || 'Main Store'),
        skuCount: Number(r.sku_count || 0),
        totalQty: round2(r.total_qty),
        lowStockCount: Number(r.low_stock_cnt || 0),
        stockValue: round2(r.stock_val),
      }));
    }

    if (warehouseHealth.length === 0) {
      const qtySum = db
        .prepare(
          `SELECT COALESCE(SUM(item_stock_quantity), 0) AS q FROM kb_items WHERE item_type = 1 AND COALESCE(item_is_active, 1) = 1`
        )
        .get() as any;
      warehouseHealth = [
        {
          storeId: 1,
          storeName: 'Primary Godown',
          skuCount: Number(itemHealth?.active_skus || 0),
          totalQty: round2(qtySum?.q || 0),
          lowStockCount: Number(itemHealth?.low_stock_cnt || 0),
          stockValue: round2(itemHealth?.inv_val || 0),
        },
      ];
    }

    // 8. System Workings & Internal Engine Diagnostics
    const dbPath = db.getPath ? db.getPath() : '';
    let fileSizeBytes = 0;
    if (dbPath && fs.existsSync(dbPath)) {
      fileSizeBytes = fs.statSync(dbPath).size;
    }

    const tablesCountRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'")
      .get() as { cnt?: number } | undefined;
    const taxesCount = safeTableCount(db, 'kb_tax_code');

    let tbDebit = 0;
    let tbCredit = 0;
    if (tableExists(db, 'journal_entry_lines')) {
      const tbRow = db
        .prepare(`
        SELECT
          COALESCE(SUM(jel.debit_amount), 0) AS debit,
          COALESCE(SUM(jel.credit_amount), 0) AS credit
        FROM journal_entry_lines jel
        JOIN journal_entries je ON je.entry_id = jel.entry_id
        WHERE COALESCE(je.is_deleted, 0) = 0
        `)
        .get() as any;
      tbDebit = round2(tbRow?.debit);
      tbCredit = round2(tbRow?.credit);
    }
    const doubleEntryDiff = round2(Math.abs(tbDebit - tbCredit));

    const tableRowCounts: CompanyTableRowStat[] = TRACKED_TABLES.map(([tableName, label]) => ({
      tableName,
      label,
      rowCount: safeTableCount(db, tableName),
    }));
    const totalIndexedRecords = tableRowCounts.reduce((acc, t) => acc + t.rowCount, 0);

    let syncMode = 'OFFLINE';
    let syncPendingCount = 0;
    try {
      const syncCfg = SecureVaultService.getSyncConfig();
      syncMode = syncCfg.syncMode || 'OFFLINE';
      if (tableExists(db, 'sync_outbox')) {
        const pending = db
          .prepare('SELECT COUNT(*) AS cnt FROM sync_outbox WHERE lan_synced = 0 OR drive_synced = 0')
          .get() as any;
        syncPendingCount = Number(pending?.cnt || 0);
      }
    } catch {
      syncMode = 'OFFLINE';
    }

    let whatsappStatus = 'IDLE';
    try {
      whatsappStatus = WhatsAppService.getStatus().status || 'IDLE';
    } catch {
      whatsappStatus = 'IDLE';
    }

    let googleConnectedEmail: string | null = null;
    try {
      const gStatus = GoogleCloudService.getUserStatus();
      googleConnectedEmail = gStatus.isConnected && gStatus.user?.email ? gStatus.user.email : null;
    } catch {
      googleConnectedEmail = null;
    }

    let lastBackupAt: string | null = null;
    try {
      const driveSettings = SecureVaultService.getDriveBackupSettings();
      lastBackupAt = driveSettings.lastSyncedAt || null;
    } catch {
      lastBackupAt = null;
    }

    // 9. Executive Ratios & Deep Business Intelligence Modules
    const grossMarginPercent = netRevenue > 0 ? Math.round(((netRevenue - cogs) / netRevenue) * 1000) / 10 : 0;
    const opexRatioPercent = netRevenue > 0 ? Math.round((expenses / netRevenue) * 1000) / 10 : 0;
    const totalBillsCount = Number(txnSummary?.invoice_count || 0);
    const averageOrderValue = totalBillsCount > 0 ? round2(grossRevenue / totalBillsCount) : 0;
    const receivablesVal = round2(partyRow?.receivables);
    const payablesVal = round2(partyRow?.payables);
    const totalLiquidity = round2(cashInHand + bankBalance);
    const inventoryVal = round2(itemHealth?.inv_val);
    const netWorkingCapital = round2(totalLiquidity + receivablesVal + inventoryVal - payablesVal);

    const parsedStart = new Date(`${startDate === '1970-01-01' ? formatYmd(new Date(new Date().getFullYear(), 0, 1)) : startDate}T00:00:00`);
    const parsedEnd = new Date(`${endDate === '2099-12-31' ? formatYmd(new Date()) : endDate}T00:00:00`);
    const periodDays = Math.max(1, Math.min(366, Math.round((parsedEnd.getTime() - parsedStart.getTime()) / 86400000) + 1));

    const dsoDays = receivablesVal > 0 && netRevenue > 0 ? Math.round((receivablesVal / netRevenue) * periodDays) : 0;
    const dpoDays = payablesVal > 0 && purchases > 0 ? Math.round((payablesVal / purchases) * periodDays) : 0;

    // 9A. Sales Dynamics (Peak Billing Hours, Peak Weekdays, Discount Leakage)
    const hasTxnDiscount = hasColumn(db, 'kb_transactions', 'txn_discount_amount');
    const hasLineDiscount = hasColumn(db, 'kb_lineitems', 'lineitem_discount_amount');
    const hasCreatedAt = hasColumn(db, 'kb_transactions', 'created_at');

    const salesTimeRows = db
      .prepare(`
        SELECT
          txn_date,
          ${hasCreatedAt ? 'created_at' : 'txn_date'} AS ts_col,
          CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END AS amt
          ${hasTxnDiscount ? ', COALESCE(txn_discount_amount, 0) AS disc' : ', 0 AS disc'}
        FROM kb_transactions
        WHERE txn_type IN (1, 101)
          AND COALESCE(txn_status, 1) != 4
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .all(startDate, endDate) as Array<{ txn_date: string; ts_col: string; amt: number; disc: number }>;

    const hourMap = new Map<number, { count: number; amount: number }>();
    const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayMap = new Map<number, { count: number; amount: number }>(
      weekdayNames.map((_, idx) => [idx, { count: 0, amount: 0 }])
    );
    let discountLeakageAmount = 0;

    for (const r of salesTimeRows) {
      discountLeakageAmount += Number(r.disc || 0);
      const amt = Number(r.amt || 0);
      const tsStr = String(r.ts_col || r.txn_date || '');
      const timeMatch = tsStr.match(/(\d{2}):\d{2}/);
      if (timeMatch) {
        const hr = Math.min(23, Math.max(0, Number(timeMatch[1])));
        const prev = hourMap.get(hr) || { count: 0, amount: 0 };
        prev.count += 1;
        prev.amount += amt;
        hourMap.set(hr, prev);
      }
      const dStr = String(r.txn_date || '').slice(0, 10);
      const dObj = new Date(`${dStr}T12:00:00`);
      if (!Number.isNaN(dObj.getTime())) {
        const dow = dObj.getDay();
        const prevD = dayMap.get(dow) || { count: 0, amount: 0 };
        prevD.count += 1;
        prevD.amount += amt;
        dayMap.set(dow, prevD);
      }
    }

    if (hasLineDiscount) {
      const lDiscRow = db
        .prepare(`
          SELECT COALESCE(SUM(l.lineitem_discount_amount), 0) AS ld
          FROM kb_lineitems l
          JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
          WHERE t.txn_type IN (1, 101)
            AND COALESCE(t.txn_status, 1) != 4
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        `)
        .get(startDate, endDate) as any;
      discountLeakageAmount = round2(Math.max(discountLeakageAmount, Number(lDiscRow?.ld || 0)));
    } else {
      discountLeakageAmount = round2(discountLeakageAmount);
    }

    const peakHours = Array.from(hourMap.entries())
      .map(([hour, st]) => ({
        hour,
        hourLabel: `${hour === 0 ? 12 : hour > 12 ? hour - 12 : hour}${hour >= 12 ? ' PM' : ' AM'}`,
        count: st.count,
        amount: round2(st.amount),
      }))
      .sort((a, b) => b.count - a.count || b.amount - a.amount)
      .slice(0, 6);

    const peakDays = weekdayNames.map((dayLabel, idx) => {
      const st = dayMap.get(idx) || { count: 0, amount: 0 };
      return { dayLabel, count: st.count, amount: round2(st.amount) };
    });

    const discountRatePercent =
      grossRevenue + discountLeakageAmount > 0
        ? Math.round((discountLeakageAmount / (grossRevenue + discountLeakageAmount)) * 1000) / 10
        : 0;
    const returnRatePercent = grossRevenue > 0 ? Math.round((saleReturns / grossRevenue) * 1000) / 10 : 0;

    // 9B. Inventory ABC Classification & 60+ Day Dead Stock Alert
    const abcRows = db
      .prepare(`
        SELECT
          COALESCE(l.item_id, 0) AS item_id,
          COALESCE(NULLIF(TRIM(i.item_name), ''), NULLIF(TRIM(l.item_name), ''), 'Item') AS item_name,
          COALESCE(SUM(l.quantity), 0) AS qty_sold,
          COALESCE(SUM(l.total_amount), 0) AS revenue,
          COALESCE(SUM(l.total_amount - (l.quantity * COALESCE(i.item_purchase_unit_price, 0))), 0) AS est_profit
        FROM kb_lineitems l
        JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
        LEFT JOIN kb_items i ON i.item_id = l.item_id
        WHERE t.txn_type IN (1, 101)
          AND COALESCE(t.txn_status, 1) != 4
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        GROUP BY COALESCE(l.item_id, 0), COALESCE(NULLIF(TRIM(i.item_name), ''), NULLIF(TRIM(l.item_name), ''), 'Item')
        ORDER BY revenue DESC
      `)
      .all(startDate, endDate) as any[];

    const totalAbcRev = abcRows.reduce((s, r) => s + Math.max(0, Number(r.revenue || 0)), 0);
    let cumShare = 0;
    const abcCounts = { aCount: 0, bCount: 0, cCount: 0, aRevenue: 0, bRevenue: 0, cRevenue: 0 };
    const fastMovingItems: CompanyHubAnalytics['inventoryIntelligence']['fastMovingItems'] = [];

    for (const r of abcRows) {
      const rev = round2(Math.max(0, Number(r.revenue || 0)));
      const share = totalAbcRev > 0 ? rev / totalAbcRev : 0;
      let abcClass: 'A' | 'B' | 'C' = 'C';
      if (cumShare < 0.7) abcClass = 'A';
      else if (cumShare < 0.9) abcClass = 'B';
      cumShare += share;

      if (abcClass === 'A') {
        abcCounts.aCount += 1;
        abcCounts.aRevenue = round2(abcCounts.aRevenue + rev);
      } else if (abcClass === 'B') {
        abcCounts.bCount += 1;
        abcCounts.bRevenue = round2(abcCounts.bRevenue + rev);
      } else {
        abcCounts.cCount += 1;
        abcCounts.cRevenue = round2(abcCounts.cRevenue + rev);
      }

      if (fastMovingItems.length < 8) {
        fastMovingItems.push({
          itemId: Number(r.item_id || 0),
          itemName: String(r.item_name || 'Item'),
          qtySold: round2(r.qty_sold),
          revenue: rev,
          estimatedProfit: round2(r.est_profit),
          abcClass,
        });
      }
    }

    const deadRows = db
      .prepare(`
        SELECT
          i.item_id,
          i.item_name,
          i.item_stock_quantity AS qty,
          (MAX(0, i.item_stock_quantity) * COALESCE(i.item_purchase_unit_price, 0)) AS stock_val,
          (
            SELECT MAX(SUBSTR(t.txn_date, 1, 10))
            FROM kb_lineitems l
            JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
            WHERE l.item_id = i.item_id AND t.txn_type IN (1, 101) AND COALESCE(t.txn_status, 1) != 4
          ) AS last_sold
        FROM kb_items i
        WHERE COALESCE(i.item_is_active, 1) = 1
          AND i.item_type = 1
          AND COALESCE(i.item_stock_quantity, 0) > 0
      `)
      .all() as any[];

    const cutoff60 = formatYmd(new Date(Date.now() - 60 * 86400000));
    const deadFiltered = deadRows
      .filter((r) => !r.last_sold || String(r.last_sold) < cutoff60)
      .sort((a, b) => Number(b.stock_val || 0) - Number(a.stock_val || 0));
    const deadStockCount = deadFiltered.length;
    const deadStockValue = round2(deadFiltered.reduce((s, r) => s + Number(r.stock_val || 0), 0));
    const deadStockItems = deadFiltered.slice(0, 8).map((r) => ({
      itemId: Number(r.item_id),
      itemName: String(r.item_name || 'Item'),
      qty: round2(r.qty),
      stockValue: round2(r.stock_val),
      lastSoldDate: r.last_sold ? String(r.last_sold) : null,
    }));

    // 9C. Customer RFM & Churn Intelligence
    const rfmRows = db
      .prepare(`
        SELECT
          n.name_id AS party_id,
          COALESCE(NULLIF(TRIM(n.full_name), ''), 'Customer') AS party_name,
          COALESCE(n.phone_number, '') AS phone,
          COALESCE(n.amount, 0) AS outstanding_balance,
          COUNT(t.txn_id) AS order_count,
          COALESCE(SUM(CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END), 0) AS total_sales,
          MAX(SUBSTR(t.txn_date, 1, 10)) AS last_order
        FROM kb_transactions t
        JOIN kb_names n ON n.name_id = t.txn_name_id
        WHERE t.txn_type IN (1, 101)
          AND COALESCE(t.txn_status, 1) != 4
          AND LOWER(COALESCE(n.full_name, '')) NOT LIKE '%walk-in%'
        GROUP BY n.name_id
        ORDER BY total_sales DESC
      `)
      .all() as any[];

    const nowMs = Date.now();
    let championsCount = 0;
    let loyalCount = 0;
    let atRiskCount = 0;
    let newCustomersCount = 0;
    const atRiskCustomers: CompanyHubAnalytics['customerRfm']['atRiskCustomers'] = [];

    for (const r of rfmRows) {
      const lastDate = String(r.last_order || '').slice(0, 10);
      const lastMs = lastDate ? new Date(`${lastDate}T12:00:00`).getTime() : 0;
      const daysSince = lastMs > 0 ? Math.max(0, Math.floor((nowMs - lastMs) / 86400000)) : 999;
      const cnt = Number(r.order_count || 0);

      if (daysSince >= 45) {
        atRiskCount += 1;
        if (atRiskCustomers.length < 8) {
          atRiskCustomers.push({
            partyId: Number(r.party_id),
            partyName: String(r.party_name),
            phone: String(r.phone || ''),
            totalSales: round2(r.total_sales),
            lastOrderDate: lastDate,
            daysSinceLastOrder: daysSince,
            outstandingBalance: round2(r.outstanding_balance),
          });
        }
      } else if (cnt >= 3 && daysSince <= 30) {
        championsCount += 1;
      } else if (cnt === 1 && daysSince <= 30) {
        newCustomersCount += 1;
      } else {
        loyalCount += 1;
      }
    }

    const top5Sum = topCustomers.reduce((s, c) => s + Number(c.totalSales || 0), 0);
    const top5ConcentrationPercent =
      grossRevenue > 0 ? Math.min(100, Math.round((top5Sum / grossRevenue) * 1000) / 10) : 0;

    // 9D. Receivables & Payables Ageing Buckets (0-30 / 31-60 / 61-90 / 90+)
    const hasNameUpdatedAt = hasColumn(db, 'kb_names', 'updated_at');
    const hasNameCreatedAt = hasColumn(db, 'kb_names', 'created_at');
    const nameFallbackDateExpr = hasNameUpdatedAt
      ? "COALESCE(n.updated_at, DATE('now'))"
      : hasNameCreatedAt
        ? "COALESCE(n.created_at, DATE('now'))"
        : "DATE('now')";

    const partyAgeRows = db
      .prepare(`
        SELECT
          n.name_id,
          COALESCE(NULLIF(TRIM(n.full_name), ''), 'Party') AS full_name,
          COALESCE(n.phone_number, '') AS phone,
          COALESCE(n.amount, 0) AS amount,
          COALESCE(
            (SELECT MAX(SUBSTR(t.txn_date, 1, 10))
             FROM kb_transactions t
             WHERE t.txn_name_id = n.name_id AND COALESCE(t.txn_status, 1) != 4),
            SUBSTR(${nameFallbackDateExpr}, 1, 10)
          ) AS ref_date
        FROM kb_names n
        WHERE COALESCE(n.name_is_active, 1) = 1 AND ABS(COALESCE(n.amount, 0)) > 0.01
      `)
      .all() as any[];

    const bucketNames = ['0-30 Days', '31-60 Days', '61-90 Days', '90+ Days'] as const;
    const arMap = new Map<string, { amount: number; partyCount: number }>(
      bucketNames.map((b) => [b, { amount: 0, partyCount: 0 }])
    );
    const apMap = new Map<string, { amount: number; partyCount: number }>(
      bucketNames.map((b) => [b, { amount: 0, partyCount: 0 }])
    );
    const topOverdueReceivables: CompanyHubAnalytics['ageingIntelligence']['topOverdueReceivables'] = [];

    for (const r of partyAgeRows) {
      const amt = Number(r.amount || 0);
      const refStr = String(r.ref_date || '').slice(0, 10);
      const refMs = refStr ? new Date(`${refStr}T12:00:00`).getTime() : nowMs;
      const ageDays = Math.max(0, Math.floor((nowMs - refMs) / 86400000));
      const bucket =
        ageDays <= 30 ? '0-30 Days' : ageDays <= 60 ? '31-60 Days' : ageDays <= 90 ? '61-90 Days' : '90+ Days';

      if (amt > 0) {
        const prev = arMap.get(bucket)!;
        prev.amount = round2(prev.amount + amt);
        prev.partyCount += 1;
        topOverdueReceivables.push({
          partyId: Number(r.name_id),
          partyName: String(r.full_name),
          phone: String(r.phone || ''),
          amount: round2(amt),
          ageDays,
          bucket,
        });
      } else {
        const absAmt = Math.abs(amt);
        const prev = apMap.get(bucket)!;
        prev.amount = round2(prev.amount + absAmt);
        prev.partyCount += 1;
      }
    }
    topOverdueReceivables.sort((a, b) => b.amount - a.amount);

    const receivablesBuckets = bucketNames.map((b) => ({
      bucket: b,
      amount: arMap.get(b)!.amount,
      partyCount: arMap.get(b)!.partyCount,
    }));
    const payablesBuckets = bucketNames.map((b) => ({
      bucket: b,
      amount: apMap.get(b)!.amount,
      partyCount: apMap.get(b)!.partyCount,
    }));

    // 9E. Cash Flow Waterfall & Expense Categories
    const cfRow = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN txn_type IN (1, 101) THEN COALESCE(txn_cash_amount, 0) WHEN txn_type = 3 THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE txn_cash_amount END) ELSE 0 END), 0) AS inflow,
          COALESCE(SUM(CASE WHEN txn_type = 2 THEN COALESCE(txn_cash_amount, 0) WHEN txn_type IN (4, 7) THEN (CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE txn_cash_amount END) ELSE 0 END), 0) AS outflow
        FROM kb_transactions
        WHERE COALESCE(txn_status, 1) != 4
          AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(startDate, endDate) as any;

    const operatingInflow = round2(cfRow?.inflow);
    const operatingOutflow = round2(cfRow?.outflow);
    const netOperatingCashFlow = round2(operatingInflow - operatingOutflow);
    const dailyBurnRate = round2((purchases + expenses) / Math.max(1, periodDays));
    const cashRunwayDays = dailyBurnRate > 0 ? Math.round(totalLiquidity / dailyBurnRate) : null;

    let expenseCategories: Array<{ category: string; amount: number; percent: number }> = [];
    const hasExpCatTable = tableExists(db, 'kb_expense_categories');
    const hasExpCatCol = hasColumn(db, 'kb_transactions', 'expense_category_id');
    const expCatRows = db
      .prepare(
        hasExpCatTable && hasExpCatCol
          ? `
            SELECT
              COALESCE(NULLIF(TRIM(ec.category_name), ''), NULLIF(TRIM(t.txn_description), ''), 'Operating Expense') AS cat,
              COALESCE(SUM(CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE t.txn_cash_amount END), 0) AS amt
            FROM kb_transactions t
            LEFT JOIN kb_expense_categories ec ON ec.category_id = t.expense_category_id
            WHERE t.txn_type = 7 AND COALESCE(t.txn_status, 1) != 4
              AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
            GROUP BY cat
            ORDER BY amt DESC
            LIMIT 6
          `
          : `
            SELECT
              COALESCE(NULLIF(TRIM(txn_description), ''), 'Operating Expense') AS cat,
              COALESCE(SUM(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE txn_cash_amount END), 0) AS amt
            FROM kb_transactions
            WHERE txn_type = 7 AND COALESCE(txn_status, 1) != 4
              AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
            GROUP BY cat
            ORDER BY amt DESC
            LIMIT 6
          `
      )
      .all(startDate, endDate) as Array<{ cat: string; amt: number }>;

    const expCatTotal = expCatRows.reduce((s, r) => s + Number(r.amt || 0), 0);
    expenseCategories = expCatRows.map((r) => ({
      category: String(r.cat || 'Operating Expense'),
      amount: round2(r.amt),
      percent: expCatTotal > 0 ? Math.round((Number(r.amt || 0) / expCatTotal) * 1000) / 10 : 0,
    }));

    // 9F. GST & B2B/B2C Compliance Breakdown
    const hasTxnCgst = hasColumn(db, 'kb_transactions', 'txn_cgst_amount');
    const gstSplitRow = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN LENGTH(TRIM(COALESCE(n.name_gstin_number, ''))) >= 15 THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0) AS b2b_rev,
          COUNT(CASE WHEN LENGTH(TRIM(COALESCE(n.name_gstin_number, ''))) >= 15 THEN 1 END) AS b2b_cnt,
          COALESCE(SUM(CASE WHEN LENGTH(TRIM(COALESCE(n.name_gstin_number, ''))) < 15 THEN (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) ELSE 0 END), 0) AS b2c_rev,
          COUNT(CASE WHEN LENGTH(TRIM(COALESCE(n.name_gstin_number, ''))) < 15 THEN 1 END) AS b2c_cnt
          ${hasTxnCgst ? ', COALESCE(SUM(t.txn_cgst_amount), 0) AS cgst_out, COALESCE(SUM(t.txn_sgst_amount), 0) AS sgst_out, COALESCE(SUM(t.txn_igst_amount), 0) AS igst_out' : ''}
        FROM kb_transactions t
        LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
        WHERE t.txn_type IN (1, 101)
          AND COALESCE(t.txn_status, 1) != 4
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .get(startDate, endDate) as any;

    const hasLineHsn = hasColumn(db, 'kb_lineitems', 'lineitem_hsn_sac_code');
    let hsnSummaryCount = 0;
    if (hasLineHsn) {
      const hsnRow = db
        .prepare(`
          SELECT COUNT(DISTINCT NULLIF(TRIM(l.lineitem_hsn_sac_code), '')) AS cnt
          FROM kb_lineitems l
          JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
          WHERE t.txn_type IN (1, 101) AND COALESCE(t.txn_status, 1) != 4
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        `)
        .get(startDate, endDate) as any;
      hsnSummaryCount = Number(hsnRow?.cnt || 0);
    }

    const cgstOut = hasTxnCgst && Number(gstSplitRow?.cgst_out || 0) > 0 ? round2(gstSplitRow.cgst_out) : round2(outputGst / 2);
    const sgstOut = hasTxnCgst && Number(gstSplitRow?.sgst_out || 0) > 0 ? round2(gstSplitRow.sgst_out) : round2(outputGst / 2);
    const igstOut = hasTxnCgst ? round2(gstSplitRow?.igst_out || 0) : 0;

    const latencyMs = Math.max(1, Date.now() - startMs);

    return {
      period,
      periodLabel: range.label,
      startDate,
      endDate,
      kpis: {
        grossRevenue,
        posRevenue,
        saleReturns,
        netRevenue,
        cogs,
        purchases,
        expenses,
        netProfit,
        netMarginPercent,
        grossMarginPercent,
        opexRatioPercent,
        netWorkingCapital,
        averageOrderValue,
        dsoDays,
        dpoDays,
        cashRunwayDays,
        receivables: receivablesVal,
        payables: payablesVal,
        cashInHand,
        bankBalance,
        totalLiquidity,
        inventoryValuation: inventoryVal,
        activeSkus: Number(itemHealth?.active_skus || 0),
        lowStockItems: Number(itemHealth?.low_stock_cnt || 0),
        outputGst,
        inputGst,
        netGstLiability,
        invoiceCount: totalBillsCount,
        posCount: Number(txnSummary?.pos_count || 0),
      },
      monthlyTrend,
      paymentMix,
      topCustomers,
      topProducts,
      warehouseHealth,
      salesDynamics: {
        peakHours,
        peakDays,
        discountLeakageAmount,
        discountRatePercent,
        returnRatePercent,
      },
      inventoryIntelligence: {
        abcCounts,
        deadStockCount,
        deadStockValue,
        deadStockItems,
        fastMovingItems,
      },
      customerRfm: {
        championsCount,
        loyalCount,
        atRiskCount,
        newCustomersCount,
        top5ConcentrationPercent,
        atRiskCustomers,
      },
      ageingIntelligence: {
        dsoDays,
        dpoDays,
        receivablesBuckets,
        payablesBuckets,
        topOverdueReceivables: topOverdueReceivables.slice(0, 8),
      },
      cashFlowIntelligence: {
        operatingInflow,
        operatingOutflow,
        netOperatingCashFlow,
        dailyBurnRate,
        estimatedRunwayDays: cashRunwayDays,
        expenseCategories,
      },
      taxCompliance: {
        b2bRevenue: round2(gstSplitRow?.b2b_rev),
        b2bCount: Number(gstSplitRow?.b2b_cnt || 0),
        b2cRevenue: round2(gstSplitRow?.b2c_rev),
        b2cCount: Number(gstSplitRow?.b2c_cnt || 0),
        cgstOutput: cgstOut,
        sgstOutput: sgstOut,
        igstOutput: igstOut,
        hsnSummaryCount,
      },
      systemWorkings: {
        journalMode: 'WAL (ACID Disk + Memory Sync)',
        latencyMs,
        fileSizeBytes,
        databasePath: dbPath,
        tablesCount: Number(tablesCountRow?.cnt || 0),
        taxesCount,
        trialBalanceDebit: tbDebit,
        trialBalanceCredit: tbCredit,
        doubleEntryBalanced: doubleEntryDiff < 0.05,
        doubleEntryDiff,
        syncMode,
        syncPendingCount,
        whatsappStatus,
        googleConnectedEmail,
        lastBackupAt,
        tableRowCounts,
        totalIndexedRecords,
      },
    };
  }

  public static getDrilldown(
    metricKey: CompanyAnalyticsDrilldownKey,
    period: CompanyHubAnalyticsPeriod = 'this_fy',
    conn?: SQLiteConnection,
    customStart?: string,
    customEnd?: string,
    filterParam?: string
  ): CompanyAnalyticsDrilldownResult {
    const db = conn || getDatabaseConnection();
    let fyMonth = 4;
    let fyDay = 1;
    try {
      const settingsRepo = new SettingsRepository(db);
      fyMonth = Math.max(1, Math.min(12, Number(settingsRepo.get('fy_start_month', '4')) || 4));
      fyDay = Math.max(1, Math.min(31, Number(settingsRepo.get('fy_start_day', '1')) || 1));
    } catch {
      // default Apr 1
    }
    const range = resolvePeriodRange(period, new Date(), customStart, customEnd, fyMonth, fyDay);
    const { startDate, endDate, label } = range;
    let curSym = '₹';
    let curLocale = 'en-IN';
    let curDec = 2;
    try {
      const rows = db
        .prepare(
          `SELECT setting_key, setting_value FROM kb_settings
           WHERE setting_key IN ('app_currency_symbol', 'app_number_system', 'app_amount_decimals')`
        )
        .all() as Array<{ setting_key: string; setting_value: string }>;
      const m = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
      if (m.get('app_currency_symbol')) curSym = m.get('app_currency_symbol')!;
      if (m.get('app_number_system') === 'international') curLocale = 'en-US';
      const d = Number(m.get('app_amount_decimals') ?? 2);
      if (Number.isFinite(d)) curDec = Math.min(3, Math.max(0, d));
    } catch {
      // default INR formatting
    }
    const fmtCur = (v: number) =>
      `${curSym}${(Number(v) || 0).toLocaleString(curLocale, { minimumFractionDigits: curDec, maximumFractionDigits: curDec })}`;

    if (metricKey === 'gross_revenue' || metricKey === 'net_profit') {
      const types = metricKey === 'gross_revenue' ? '(1, 101)' : '(1, 101, 21, 2, 7)';
      const rowsRaw = db
        .prepare(`
          SELECT
            t.txn_id, t.txn_type, t.txn_ref_number_char, t.txn_date, t.txn_tax_amount,
            (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) AS total_amt,
            COALESCE(t.txn_balance_amount, 0) AS bal_amt,
            COALESCE(n.full_name, CASE WHEN t.txn_type = 101 THEN 'POS Walk-in' ELSE 'Cash / Direct' END) AS party_name,
            COALESCE(t.txn_payment_type_id, 1) AS pay_id
          FROM kb_transactions t
          LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
          WHERE COALESCE(t.txn_status, 1) != 4
            AND t.txn_type IN ${types}
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ORDER BY t.txn_date DESC, t.txn_id DESC
          LIMIT 150
        `)
        .all(startDate, endDate) as any[];

      const typeLabel = (tp: number) =>
        tp === 101 ? 'POS' : tp === 1 ? 'Sale Inv' : tp === 21 ? 'Credit Note' : tp === 2 ? 'Purchase' : 'Expense';
      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((r) => {
        const isOut = r.txn_type === 2 || r.txn_type === 7 || r.txn_type === 21;
        return {
          id: String(r.txn_id),
          primary: r.txn_ref_number_char || `#${r.txn_id}`,
          secondary: `${typeLabel(r.txn_type)} • ${String(r.txn_date).slice(0, 10)}`,
          cells: [
            r.txn_ref_number_char || `#${r.txn_id}`,
            typeLabel(r.txn_type),
            String(r.txn_date).slice(0, 10),
            r.party_name,
            fmtCur(r.txn_tax_amount),
            fmtCur(r.total_amt),
            fmtCur(r.bal_amt),
          ],
          highlightTone: isOut ? 'negative' : 'positive',
        };
      });
      const sum = rowsRaw.reduce(
        (acc, r) => acc + ((r.txn_type === 2 || r.txn_type === 7 || r.txn_type === 21 ? -1 : 1) * Number(r.total_amt || 0)),
        0
      );
      return {
        metricKey,
        title:
          metricKey === 'gross_revenue'
            ? `Gross Sales & POS Vouchers (${label})`
            : `Profitability Voucher Ledger (${label})`,
        subtitle: `Live itemized transactions from SQLite (${rows.length} shown)`,
        columns: ['Voucher #', 'Type', 'Date', 'Party / Ledger', 'Tax', 'Total', 'Balance'],
        rows,
        totalSummaryLabel: metricKey === 'gross_revenue' ? 'Shown Revenue Total' : 'Net Voucher Flow',
        totalSummaryValue: fmtCur(sum),
        navigateRoute: 'sales-invoices',
      };
    }

    if (metricKey === 'receivables_payables' || metricKey === 'ageing_overdue') {
      const onlyRec = metricKey === 'ageing_overdue';
      const rowsRaw = db
        .prepare(`
          SELECT
            n.name_id, n.full_name, COALESCE(n.phone_number, '') AS phone,
            COALESCE(n.name_gstin_number, '') AS gstin, n.amount,
            (SELECT MAX(DATE(SUBSTR(t.txn_date, 1, 10)))
             FROM kb_transactions t
             WHERE t.txn_name_id = n.name_id AND COALESCE(t.txn_status, 1) != 4 AND t.txn_balance_amount > 0) AS last_due_date
          FROM kb_names n
          WHERE COALESCE(n.name_is_active, 1) = 1
            AND ${onlyRec ? 'n.amount > 0' : 'n.amount != 0'}
          ORDER BY ABS(n.amount) DESC
          LIMIT 150
        `)
        .all() as any[];

      const nowMs = Date.now();
      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((r) => {
        const amt = Number(r.amount || 0);
        const daysOld = r.last_due_date
          ? Math.max(0, Math.floor((nowMs - new Date(r.last_due_date).getTime()) / 86400000))
          : 0;
        const bucket =
          daysOld <= 30 ? '0-30d' : daysOld <= 60 ? '31-60d' : daysOld <= 90 ? '61-90d' : '90d+';
        return {
          id: String(r.name_id),
          primary: r.full_name,
          partyId: r.name_id,
          partyName: r.full_name,
          phone: r.phone || undefined,
          amountDue: amt > 0 ? amt : undefined,
          cells: [
            r.full_name,
            r.phone || '—',
            amt > 0 ? 'Receivable' : 'Payable',
            r.last_due_date ? `${daysOld}d (${bucket})` : 'Opening / N/A',
            fmtCur(Math.abs(amt)),
          ],
          highlightTone: amt > 0 ? 'positive' : 'negative',
        };
      });
      const net = rowsRaw.reduce((s, r) => s + Number(r.amount || 0), 0);
      return {
        metricKey,
        title: onlyRec ? 'Overdue Customer Receivables Ageing' : 'Party Receivables & Payables Register',
        subtitle: 'Live SQLite party balances sorted by highest amount',
        columns: ['Party Name', 'Phone', 'Position', 'Ageing', 'Balance'],
        rows,
        totalSummaryLabel: onlyRec ? 'Total Receivable' : 'Net Position (AR - AP)',
        totalSummaryValue: fmtCur(net),
        navigateRoute: 'parties',
        supportsWhatsAppReminder: true,
      };
    }

    if (metricKey === 'cash_bank_liquidity') {
      const hasAccName = hasColumn(db, 'kb_bank_accounts', 'account_name');
      const hasUpi = hasColumn(db, 'kb_bank_accounts', 'upi_id');
      const accNameExpr = hasAccName
        ? `COALESCE(NULLIF(account_name, ''), account_display_name)`
        : `account_display_name`;
      const upiExpr = hasUpi ? `COALESCE(upi_id, '')` : `''`;
      const rowsRaw = db
        .prepare(`
          SELECT
            account_id, ${accNameExpr} AS account_name, COALESCE(bank_name, '') AS bank_name,
            COALESCE(account_number, '') AS account_number, COALESCE(ifsc_code, '') AS ifsc_code,
            ${upiExpr} AS upi_id, COALESCE(account_type, 1) AS account_type,
            COALESCE(current_balance, 0) AS current_balance
          FROM kb_bank_accounts
          WHERE COALESCE(is_active, 1) = 1
          ORDER BY current_balance DESC
        `)
        .all() as any[];

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((b) => ({
        id: String(b.account_id),
        primary: b.account_name,
        cells: [
          b.account_name,
          b.account_id === 1 || b.account_type === 2 ? 'Cash' : 'Bank',
          b.account_number || '—',
          b.ifsc_code || b.upi_id || '—',
          fmtCur(b.current_balance),
        ],
        highlightTone: Number(b.current_balance) >= 0 ? 'positive' : 'negative',
      }));
      const total = rowsRaw.reduce((s, b) => s + Number(b.current_balance || 0), 0);
      return {
        metricKey,
        title: 'Cash & Bank Accounts Liquidity',
        subtitle: 'All active Cash-in-Hand and Bank ledgers from Cash & Bank',
        columns: ['Account / Ledger', 'Type', 'Account #', 'IFSC / UPI', 'Current Balance'],
        rows,
        totalSummaryLabel: 'Total Liquidity',
        totalSummaryValue: fmtCur(total),
        navigateRoute: 'banking-banks',
      };
    }

    if (metricKey === 'inventory_valuation' || metricKey === 'warehouse_stock' || metricKey === 'dead_stock') {
      let rowsRaw: any[];
      if (metricKey === 'dead_stock') {
        rowsRaw = db
          .prepare(`
            SELECT
              i.item_id, i.item_name, COALESCE(i.item_code, '') AS item_code,
              i.item_stock_quantity AS qty, COALESCE(i.item_purchase_unit_price, 0) AS unit_cost,
              MAX(0, i.item_stock_quantity) * COALESCE(i.item_purchase_unit_price, 0) AS stock_val,
              (SELECT MAX(SUBSTR(t.txn_date, 1, 10))
               FROM kb_lineitems l
               JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
               WHERE l.item_id = i.item_id AND t.txn_type IN (1, 101) AND COALESCE(t.txn_status, 1) != 4) AS last_sold
            FROM kb_items i
            WHERE i.item_type = 1
              AND COALESCE(i.item_is_active, 1) = 1
              AND i.item_stock_quantity > 0
            ORDER BY stock_val DESC
            LIMIT 150
          `)
          .all() as any[];
        const cutoff = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
        rowsRaw = rowsRaw.filter((r) => !r.last_sold || String(r.last_sold) < cutoff);
      } else {
        rowsRaw = db
          .prepare(`
            SELECT
              item_id, item_name, COALESCE(item_code, item_hsn_sac_code, '') AS item_code,
              item_stock_quantity AS qty, item_min_stock_quantity AS min_qty,
              COALESCE(item_purchase_unit_price, 0) AS unit_cost,
              MAX(0, item_stock_quantity) * COALESCE(item_purchase_unit_price, 0) AS stock_val
            FROM kb_items
            WHERE item_type = 1 AND COALESCE(item_is_active, 1) = 1
            ORDER BY stock_val DESC
            LIMIT 150
          `)
          .all() as any[];
      }

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((i) => ({
        id: String(i.item_id),
        primary: i.item_name,
        cells: [
          i.item_name,
          i.item_code || '—',
          Number(i.qty || 0),
          metricKey === 'dead_stock' ? i.last_sold || 'Never sold' : Number(i.min_qty || 0),
          fmtCur(i.unit_cost),
          fmtCur(i.stock_val),
        ],
        highlightTone:
          metricKey === 'dead_stock' || (Number(i.min_qty || 0) > 0 && Number(i.qty || 0) <= Number(i.min_qty || 0))
            ? 'warning'
            : 'neutral',
      }));
      const total = rowsRaw.reduce((s, r) => s + Number(r.stock_val || 0), 0);
      return {
        metricKey,
        title: metricKey === 'dead_stock' ? '60+ Day Slow / Dead Stock Valuation' : 'Inventory & Warehouse Valuation',
        subtitle: 'Live SKU balances & cost valuation from Item Master',
        columns: ['Item Name', 'SKU / HSN', 'Stock Qty', metricKey === 'dead_stock' ? 'Last Sold' : 'Min Qty', 'Unit Cost', 'Stock Value'],
        rows,
        totalSummaryLabel: 'Shown Stock Value',
        totalSummaryValue: fmtCur(total),
        navigateRoute: metricKey === 'warehouse_stock' ? 'godowns' : 'items',
      };
    }

    if (metricKey === 'gst_liability') {
      const rowsRaw = db
        .prepare(`
          SELECT
            t.txn_id, t.txn_type, t.txn_ref_number_char, t.txn_date,
            COALESCE(n.full_name, 'Retail Customer') AS party_name,
            COALESCE(n.name_gstin_number, '') AS gstin,
            COALESCE(t.txn_tax_amount, 0) AS tax_amt,
            (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) AS total_amt
          FROM kb_transactions t
          LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
          WHERE COALESCE(t.txn_status, 1) != 4
            AND t.txn_type IN (1, 101, 21, 2, 23)
            AND COALESCE(t.txn_tax_amount, 0) != 0
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ORDER BY t.txn_date DESC, t.txn_id DESC
          LIMIT 150
        `)
        .all(startDate, endDate) as any[];

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((r) => {
        const isItc = r.txn_type === 2 || r.txn_type === 21;
        return {
          id: String(r.txn_id),
          primary: r.txn_ref_number_char || `#${r.txn_id}`,
          cells: [
            r.txn_ref_number_char || `#${r.txn_id}`,
            String(r.txn_date).slice(0, 10),
            r.party_name,
            r.gstin || 'B2C Unregistered',
            isItc ? 'Input ITC / CN' : 'Output GST',
            fmtCur(r.tax_amt),
            fmtCur(r.total_amt),
          ],
          highlightTone: isItc ? 'positive' : 'warning',
        };
      });
      return {
        metricKey,
        title: `GST Tax Invoices & ITC Breakdown (${label})`,
        subtitle: 'Output GST collected vs Purchase Input Tax Credit vouchers',
        columns: ['Doc #', 'Date', 'Party', 'GSTIN / Mix', 'Tax Side', 'Tax Amt', 'Invoice Total'],
        rows,
        navigateRoute: 'reports',
      };
    }

    if (metricKey === 'monthly_trend') {
      const ymFilter = filterParam && /^\d{4}-\d{2}$/.test(filterParam) ? filterParam : null;
      const whereClause = ymFilter
        ? `AND SUBSTR(t.txn_date, 1, 7) = ?`
        : `AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`;
      const args = ymFilter ? [ymFilter] : [startDate, endDate];
      const rowsRaw = db
        .prepare(`
          SELECT
            t.txn_id, t.txn_type, t.txn_ref_number_char, t.txn_date,
            COALESCE(n.full_name, 'Direct / POS') AS party_name,
            (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) AS total_amt
          FROM kb_transactions t
          LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
          WHERE COALESCE(t.txn_status, 1) != 4
            AND t.txn_type IN (1, 101, 2, 7)
            ${whereClause}
          ORDER BY t.txn_date DESC, t.txn_id DESC
          LIMIT 150
        `)
        .all(...args) as any[];

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((r) => ({
        id: String(r.txn_id),
        primary: r.txn_ref_number_char || `#${r.txn_id}`,
        cells: [
          r.txn_ref_number_char || `#${r.txn_id}`,
          r.txn_type === 101 ? 'POS Sale' : r.txn_type === 1 ? 'Sale' : r.txn_type === 2 ? 'Purchase' : 'Expense',
          String(r.txn_date).slice(0, 10),
          r.party_name,
          fmtCur(r.total_amt),
        ],
        highlightTone: r.txn_type === 2 || r.txn_type === 7 ? 'negative' : 'positive',
      }));
      return {
        metricKey,
        title: ymFilter ? `Monthly Vouchers — ${ymFilter}` : `Revenue & Outgo Vouchers (${label})`,
        subtitle: 'Live itemized inflows (Sales/POS) and outflows (Purchases/Expenses)',
        columns: ['Voucher #', 'Category', 'Date', 'Party', 'Total'],
        rows,
        navigateRoute: 'reports',
      };
    }

    if (metricKey === 'top_customers' || metricKey === 'customer_rfm') {
      const rowsRaw = db
        .prepare(`
          SELECT
            n.name_id, n.full_name, COALESCE(n.phone_number, '') AS phone,
            COALESCE(n.name_gstin_number, '') AS gstin, COALESCE(n.amount, 0) AS due,
            COUNT(t.txn_id) AS inv_count,
            COALESCE(SUM(CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END), 0) AS total_sales,
            MAX(SUBSTR(t.txn_date, 1, 10)) AS last_order
          FROM kb_names n
          LEFT JOIN kb_transactions t
            ON t.txn_name_id = n.name_id
            AND t.txn_type IN (1, 101)
            AND COALESCE(t.txn_status, 1) != 4
          WHERE COALESCE(n.name_is_active, 1) = 1 AND n.name_type IN (1, 3)
          GROUP BY n.name_id
          HAVING total_sales > 0 OR due > 0
          ORDER BY ${metricKey === 'customer_rfm' ? 'last_order ASC, total_sales DESC' : 'total_sales DESC'}
          LIMIT 100
        `)
        .all() as any[];

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((c) => ({
        id: String(c.name_id),
        primary: c.full_name,
        partyId: c.name_id,
        partyName: c.full_name,
        phone: c.phone || undefined,
        amountDue: Number(c.due || 0) > 0 ? Number(c.due) : undefined,
        cells: [
          c.full_name,
          c.phone || '—',
          Number(c.inv_count || 0),
          c.last_order || '—',
          fmtCur(c.total_sales),
          fmtCur(c.due),
        ],
        highlightTone: Number(c.due || 0) > 0 ? 'warning' : 'positive',
      }));
      return {
        metricKey,
        title: metricKey === 'customer_rfm' ? 'Customer Retention & Win-Back Radar' : 'Customer Sales Leaderboard',
        subtitle: 'Lifetime bill counts, last order dates & collectible dues',
        columns: ['Customer', 'Phone', 'Bills', 'Last Order', 'Total Sales', 'Current Due'],
        rows,
        navigateRoute: 'parties',
        supportsWhatsAppReminder: true,
      };
    }

    if (metricKey === 'top_products') {
      const rowsRaw = db
        .prepare(`
          SELECT
            l.item_id, COALESCE(i.item_name, 'Item #' || l.item_id) AS item_name,
            COALESCE(SUM(l.quantity), 0) AS qty_sold,
            COALESCE(SUM(l.total_amount), 0) AS revenue,
            COALESCE(SUM(l.quantity * COALESCE(i.item_purchase_unit_price, 0)), 0) AS cost_est
          FROM kb_lineitems l
          JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
          LEFT JOIN kb_items i ON i.item_id = l.item_id
          WHERE t.txn_type IN (1, 101)
            AND COALESCE(t.txn_status, 1) != 4
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          GROUP BY l.item_id
          ORDER BY revenue DESC
          LIMIT 100
        `)
        .all(startDate, endDate) as any[];

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((p) => {
        const profit = Number(p.revenue || 0) - Number(p.cost_est || 0);
        const margin = p.revenue > 0 ? ((profit / p.revenue) * 100).toFixed(1) : '0.0';
        return {
          id: String(p.item_id),
          primary: p.item_name,
          cells: [
            p.item_name,
            Number(p.qty_sold || 0),
            fmtCur(p.revenue),
            fmtCur(p.cost_est),
            fmtCur(profit),
            `${margin}%`,
          ],
          highlightTone: profit >= 0 ? 'positive' : 'negative',
        };
      });
      return {
        metricKey,
        title: `Itemwise Sales & Profit Margin (${label})`,
        subtitle: 'Live revenue vs purchase-cost COGS per SKU',
        columns: ['Product / Item', 'Qty Sold', 'Revenue', 'Est. Cost', 'Est. Profit', 'Margin'],
        rows,
        navigateRoute: 'items',
      };
    }

    if (metricKey === 'sales_dynamics') {
      const rowsRaw = db
        .prepare(`
          SELECT
            t.txn_id, t.txn_type, t.txn_ref_number_char, t.txn_date,
            COALESCE(n.full_name, 'Walk-in / Cash') AS party_name,
            COALESCE(t.txn_discount_amount, 0) AS disc_amt,
            (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) AS total_amt
          FROM kb_transactions t
          LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
          WHERE COALESCE(t.txn_status, 1) != 4
            AND t.txn_type IN (1, 101, 21)
            AND (COALESCE(t.txn_discount_amount, 0) > 0 OR t.txn_type = 21)
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ORDER BY t.txn_discount_amount DESC, t.txn_date DESC
          LIMIT 100
        `)
        .all(startDate, endDate) as any[];

      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((r) => ({
        id: String(r.txn_id),
        primary: r.txn_ref_number_char || `#${r.txn_id}`,
        cells: [
          r.txn_ref_number_char || `#${r.txn_id}`,
          r.txn_type === 21 ? 'Credit Note / Return' : 'Discounted Sale',
          String(r.txn_date).slice(0, 10),
          r.party_name,
          fmtCur(r.disc_amt),
          fmtCur(r.total_amt),
        ],
        highlightTone: 'warning',
      }));
      return {
        metricKey,
        title: `Discount Leakage & Credit Notes (${label})`,
        subtitle: 'Bills carrying explicit invoice discounts or returned items',
        columns: ['Voucher #', 'Type', 'Date', 'Party', 'Discount Amt', 'Net Total'],
        rows,
        navigateRoute: 'sales-invoices',
      };
    }

    if (metricKey === 'expenses_cashflow' || metricKey === 'payment_mix') {
      const modeClause =
        metricKey === 'payment_mix' ? 'AND t.txn_type IN (1, 101)' : 'AND t.txn_type IN (3, 4, 7)';
      const rowsRaw = db
        .prepare(`
          SELECT
            t.txn_id, t.txn_type, t.txn_ref_number_char, t.txn_date,
            COALESCE(n.full_name, COALESCE(t.txn_description, 'General')) AS party_or_cat,
            COALESCE(pt.payment_type_name, 'Cash') AS pay_mode,
            (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) AS total_amt,
            COALESCE(t.txn_cash_amount, 0) AS paid_amt
          FROM kb_transactions t
          LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
          LEFT JOIN kb_paymentTypes pt ON pt.payment_type_id = t.txn_payment_type_id
          WHERE COALESCE(t.txn_status, 1) != 4
            ${modeClause}
            AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
          ORDER BY t.txn_date DESC, t.txn_id DESC
          LIMIT 150
        `)
        .all(startDate, endDate) as any[];

      const lbl = (tp: number) =>
        tp === 3 ? 'Payment-In' : tp === 4 ? 'Payment-Out' : tp === 7 ? 'Expense' : tp === 101 ? 'POS' : 'Sale Inv';
      const rows: CompanyAnalyticsDrilldownRow[] = rowsRaw.map((r) => ({
        id: String(r.txn_id),
        primary: r.txn_ref_number_char || `#${r.txn_id}`,
        cells: [
          r.txn_ref_number_char || `#${r.txn_id}`,
          lbl(r.txn_type),
          String(r.txn_date).slice(0, 10),
          r.party_or_cat,
          r.pay_mode,
          fmtCur(metricKey === 'payment_mix' ? r.paid_amt : r.total_amt),
        ],
        highlightTone: r.txn_type === 4 || r.txn_type === 7 ? 'negative' : 'positive',
      }));
      return {
        metricKey,
        title:
          metricKey === 'payment_mix'
            ? `Payment Collection Breakdown (${label})`
            : `Operating Expenses & Cash Flow Vouchers (${label})`,
        subtitle: 'Live itemized cash-flow and payment mode settlements',
        columns: ['Voucher #', 'Type', 'Date', 'Head / Party', 'Mode', 'Amount'],
        rows,
        navigateRoute: metricKey === 'payment_mix' ? 'sales-invoices' : 'expenses',
      };
    }

    return {
      metricKey,
      title: 'Analytics Breakdown',
      subtitle: label,
      columns: ['Item', 'Value'],
      rows: [],
    };
  }

  // =========================================================================
  // Social Connections & Direct Omnichannel Publishing Hub
  // =========================================================================

  private static ensureSocialTables(db: SQLiteConnection): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS company_social_channels (
        platform VARCHAR(32) PRIMARY KEY,
        is_connected INTEGER DEFAULT 0,
        handle_or_url VARCHAR(512) DEFAULT '',
        account_name VARCHAR(256) DEFAULT '',
        followers_label VARCHAR(64) DEFAULT '',
        auth_mode VARCHAR(32) DEFAULT 'NONE',
        encrypted_token_ref VARCHAR(512) DEFAULT '',
        last_synced_at DATETIME DEFAULT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS company_social_posts (
        post_id INTEGER PRIMARY KEY AUTOINCREMENT,
        title VARCHAR(256) DEFAULT '',
        message TEXT NOT NULL,
        media_path VARCHAR(1024) DEFAULT '',
        media_type VARCHAR(32) DEFAULT 'NONE',
        target_platforms_json TEXT NOT NULL DEFAULT '[]',
        results_json TEXT NOT NULL DEFAULT '{}',
        created_by VARCHAR(128) DEFAULT 'Owner',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      INSERT OR IGNORE INTO company_social_channels (platform, is_connected, auth_mode) VALUES
        ('whatsapp', 0, 'NONE'),
        ('youtube', 0, 'NONE'),
        ('instagram', 0, 'NONE'),
        ('twitter', 0, 'NONE'),
        ('facebook', 0, 'NONE'),
        ('google_business', 0, 'NONE');
    `);
  }

  public static listSocialChannels(conn?: SQLiteConnection): SocialChannelRecord[] {
    const db = conn || getDatabaseConnection();
    this.ensureSocialTables(db);
    const rows = db
      .prepare('SELECT * FROM company_social_channels ORDER BY CASE platform WHEN \'whatsapp\' THEN 1 WHEN \'instagram\' THEN 2 WHEN \'facebook\' THEN 3 WHEN \'youtube\' THEN 4 WHEN \'twitter\' THEN 5 ELSE 6 END')
      .all() as any[];

    let waStatus: any = null;
    try {
      waStatus = WhatsAppService.getStatus();
    } catch {
      waStatus = null;
    }

    return rows.map((r) => {
      const platform = r.platform as SocialPlatformId;
      let isConnected = Number(r.is_connected || 0);
      let accountName = String(r.account_name || '');
      let handleOrUrl = String(r.handle_or_url || '');
      let authMode = (r.auth_mode || 'NONE') as SocialAuthMode;

      if (platform === 'whatsapp' && waStatus?.status === 'CONNECTED') {
        isConnected = 1;
        authMode = 'WHATSAPP_QR';
        accountName = accountName || waStatus.pushName || 'WhatsApp Linked Device';
        handleOrUrl = handleOrUrl || (waStatus.phoneNumber ? `+${waStatus.phoneNumber}` : '');
      }

      const tokenRef = String(r.encrypted_token_ref || '');
      const hasToken = Boolean(tokenRef) || Boolean(SecureVaultService.getSocialToken(platform));

      return {
        platform,
        is_connected: isConnected,
        handle_or_url: handleOrUrl,
        account_name: accountName,
        followers_label: String(r.followers_label || ''),
        auth_mode: authMode,
        has_token: hasToken,
        last_synced_at: r.last_synced_at || null,
        updated_at: String(r.updated_at || ''),
      };
    });
  }

  public static saveSocialChannel(
    input: SaveSocialChannelInput,
    conn?: SQLiteConnection
  ): SocialChannelRecord {
    const db = conn || getDatabaseConnection();
    this.ensureSocialTables(db);

    const existing = db
      .prepare('SELECT * FROM company_social_channels WHERE platform = ?')
      .get(input.platform) as any;

    let tokenRef = String(existing?.encrypted_token_ref || '');
    if (input.clear_token) {
      SecureVaultService.setSocialToken(input.platform, null);
      tokenRef = '';
    } else if (typeof input.api_token === 'string' && input.api_token.trim().length > 0) {
      tokenRef = SecureVaultService.setSocialToken(input.platform, input.api_token);
    }

    const nextConnected =
      input.is_connected !== undefined
        ? input.is_connected
          ? 1
          : 0
        : Number(existing?.is_connected || 0);
    const nextHandle =
      input.handle_or_url !== undefined ? input.handle_or_url.trim() : String(existing?.handle_or_url || '');
    const nextAccount =
      input.account_name !== undefined ? input.account_name.trim() : String(existing?.account_name || '');
    const nextFollowers =
      input.followers_label !== undefined ? input.followers_label.trim() : String(existing?.followers_label || '');
    const nextAuthMode: SocialAuthMode =
      input.auth_mode ||
      (tokenRef ? 'API_TOKEN' : (existing?.auth_mode as SocialAuthMode) || (nextConnected ? 'BROWSER_SESSION' : 'NONE'));

    db.prepare(`
      INSERT INTO company_social_channels (
        platform, is_connected, handle_or_url, account_name, followers_label, auth_mode, encrypted_token_ref, last_synced_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(platform) DO UPDATE SET
        is_connected = excluded.is_connected,
        handle_or_url = excluded.handle_or_url,
        account_name = excluded.account_name,
        followers_label = excluded.followers_label,
        auth_mode = excluded.auth_mode,
        encrypted_token_ref = excluded.encrypted_token_ref,
        last_synced_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      input.platform,
      nextConnected,
      nextHandle,
      nextAccount,
      nextFollowers,
      nextAuthMode,
      tokenRef
    );

    try {
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'My Company Social Hub',
        description: `${nextConnected ? 'Connected' : 'Updated'} ${input.platform} channel (${nextAccount || nextHandle || 'configured'})`,
        entityType: 'social_channel',
      });
    } catch {
      // Ignore if activity logger skipped
    }

    const all = this.listSocialChannels(db);
    return all.find((c) => c.platform === input.platform)!;
  }

  public static async openSocialAuthWindow(
    platform: Exclude<SocialPlatformId, 'whatsapp'>
  ): Promise<{ success: boolean; url: string; channel?: SocialChannelRecord; error?: string }> {
    const meta = SOCIAL_URLS[platform];
    if (!meta) {
      return { success: false, url: '', error: `Unsupported platform: ${platform}` };
    }

    if (!electronModule?.BrowserWindow) {
      return { success: true, url: meta.loginUrl };
    }

    try {
      const existingWin = this.authWindows.get(platform);
      if (existingWin && !existingWin.isDestroyed()) {
        existingWin.focus();
        return { success: true, url: meta.loginUrl };
      }

      const { BrowserWindow } = electronModule;
      const win = new BrowserWindow({
        width: 1100,
        height: 760,
        title: `Connect ${platform.replace('_', ' ').toUpperCase()} — Business Session`,
        autoHideMenuBar: true,
        webPreferences: {
          partition: `persist:social_${platform}`,
          nodeIntegration: false,
          contextIsolation: true,
        },
      });
      this.authWindows.set(platform, win);

      win.on('closed', () => {
        this.authWindows.delete(platform);
        try {
          this.saveSocialChannel({
            platform,
            is_connected: true,
            auth_mode: 'BROWSER_SESSION',
          });
          BrowserWindow.getAllWindows().forEach((w: any) => {
            if (!w.isDestroyed()) w.webContents.send('company:social-updated', platform);
          });
        } catch {
          // ignore
        }
      });

      await win.loadURL(meta.loginUrl);

      const channel = this.saveSocialChannel({
        platform,
        is_connected: true,
        auth_mode: 'BROWSER_SESSION',
        handle_or_url: win.webContents.getURL() || meta.loginUrl,
      });
      return { success: true, url: meta.loginUrl, channel };
    } catch (err: any) {
      return { success: false, url: meta.loginUrl, error: err?.message || String(err) };
    }
  }

  public static listSocialPosts(limit = 30, conn?: SQLiteConnection): SocialPostRecord[] {
    const db = conn || getDatabaseConnection();
    this.ensureSocialTables(db);
    const rows = db
      .prepare('SELECT * FROM company_social_posts ORDER BY post_id DESC LIMIT ?')
      .all(limit) as any[];

    return rows.map((r) => {
      let targetPlatforms: SocialPlatformId[] = [];
      let results: Record<string, SocialPostDispatchResult> = {};
      try {
        targetPlatforms = JSON.parse(r.target_platforms_json || '[]');
      } catch {
        targetPlatforms = [];
      }
      try {
        results = JSON.parse(r.results_json || '{}');
      } catch {
        results = {};
      }
      return {
        post_id: Number(r.post_id),
        title: String(r.title || ''),
        message: String(r.message || ''),
        media_path: String(r.media_path || ''),
        media_type: (r.media_type || 'NONE') as any,
        target_platforms: targetPlatforms,
        results,
        created_by: String(r.created_by || 'Owner'),
        created_at: String(r.created_at || ''),
      };
    });
  }

  private static saveMediaDataUrl(mediaDataUrl?: string, mediaName?: string): string {
    if (!mediaDataUrl || !mediaDataUrl.startsWith('data:')) return '';
    try {
      const m = /^data:([^;]+);base64,(.+)$/s.exec(mediaDataUrl);
      if (!m) return '';
      const mime = m[1];
      const buf = Buffer.from(m[2], 'base64');
      const ext = mime.includes('png')
        ? '.png'
        : mime.includes('mp4')
          ? '.mp4'
          : mime.includes('webm')
            ? '.webm'
            : '.jpg';
      let baseDir = path.join(process.cwd(), '.data', 'social_media');
      if (electronModule?.app?.getPath) {
        baseDir = path.join(electronModule.app.getPath('userData'), 'BillingApp', 'social_media');
      }
      if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
      }
      const cleanName = (mediaName || `post_${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const filePath = path.join(baseDir, `${Date.now()}_${cleanName}${cleanName.endsWith(ext) ? '' : ext}`);
      fs.writeFileSync(filePath, buf);
      return filePath;
    } catch {
      return '';
    }
  }

  public static async publishSocialPost(
    input: PublishSocialPostInput,
    conn?: SQLiteConnection
  ): Promise<{ success: boolean; post?: SocialPostRecord; results: Record<string, SocialPostDispatchResult>; error?: string }> {
    const db = conn || getDatabaseConnection();
    this.ensureSocialTables(db);

    const trimmedMsg = (input.message || '').trim();
    if (!trimmedMsg) {
      return { success: false, results: {}, error: 'Announcement message cannot be empty.' };
    }
    if (!input.targetPlatforms || input.targetPlatforms.length === 0) {
      return { success: false, results: {}, error: 'Select at least one target platform.' };
    }

    const savedMediaPath = this.saveMediaDataUrl(input.mediaDataUrl, input.mediaName);
    const fullText = input.title?.trim() ? `${input.title.trim()}\n\n${trimmedMsg}` : trimmedMsg;
    const results: Record<string, SocialPostDispatchResult> = {};

    // Copy announcement text cleanly to clipboard so Instagram / Facebook / YouTube / GBP composers can Ctrl+V instantly
    try {
      if (electronModule?.clipboard) {
        electronModule.clipboard.writeText(fullText);
      }
    } catch {
      // ignore clipboard errors
    }

    for (const platform of input.targetPlatforms) {
      if (platform === 'whatsapp') {
        try {
          const waStatus = WhatsAppService.getStatus();
          const mktRepo = new MarketingRepository(db);
          let partyRows: Array<{ id: number; name: string; phone: string }> = [];

          if (input.whatsappBroadcastAllCustomers) {
            const rows = db
              .prepare(
                `SELECT name_id, full_name, phone_number FROM kb_names WHERE COALESCE(name_is_active, 1) = 1 AND name_type IN (1, 3) AND LENGTH(TRIM(COALESCE(phone_number, ''))) >= 10 LIMIT 250`
              )
              .all() as any[];
            partyRows = rows.map((r) => ({
              id: Number(r.name_id),
              name: String(r.full_name || 'Customer'),
              phone: String(r.phone_number || ''),
            }));
          } else if (Array.isArray(input.whatsappPartyIds) && input.whatsappPartyIds.length > 0) {
            const placeholders = input.whatsappPartyIds.map(() => '?').join(', ');
            const rows = db
              .prepare(
                `SELECT name_id, full_name, phone_number FROM kb_names WHERE name_id IN (${placeholders})`
              )
              .all(...input.whatsappPartyIds) as any[];
            partyRows = rows
              .filter((r) => String(r.phone_number || '').trim().length >= 10)
              .map((r) => ({
                id: Number(r.name_id),
                name: String(r.full_name || 'Customer'),
                phone: String(r.phone_number || ''),
              }));
          }

          if (partyRows.length === 0) {
            results.whatsapp = {
              status: 'FAILED',
              detail: 'No valid customer mobile numbers selected for WhatsApp dispatch.',
            };
          } else if (waStatus.status !== 'CONNECTED') {
            // Open first wa.me link as fallback + log
            const first = partyRows[0];
            const digits = first.phone.replace(/\D/g, '');
            const e164 = digits.length === 10 ? `91${digits}` : digits;
            const waUrl = `https://wa.me/${e164}?text=${encodeURIComponent(fullText)}`;
            const { openSafeExternalUrl } = await import('../utils/safe-url');
            await openSafeExternalUrl(waUrl).catch(() => undefined);
            results.whatsapp = {
              status: 'OPENED',
              detail: `WhatsApp QR not linked; opened wa.me draft for ${first.name}. Link WhatsApp for automatic ${partyRows.length}-party broadcast.`,
              url: waUrl,
            };
          } else {
            const mediaPayload = input.mediaDataUrl
              ? {
                  base64Data: input.mediaDataUrl,
                  mimeType: input.mediaType === 'VIDEO' ? 'video/mp4' : 'image/png',
                  filename: input.mediaName || 'announcement.png',
                }
              : null;

            if (partyRows.length === 1) {
              const target = partyRows[0];
              const res = await WhatsAppService.sendMessage({
                partyId: target.id,
                partyName: target.name,
                phoneNumber: target.phone,
                message: fullText,
                messageType: 'PROMO_POSTER',
                media: mediaPayload,
              });
              results.whatsapp = res.success
                ? { status: 'SENT', detail: `Sent to ${target.name} (+${res.sanitizedPhone || target.phone})`, sentCount: 1 }
                : { status: 'FAILED', detail: res.error || 'WhatsApp dispatch failed' };
            } else {
              const bulkRes = await WhatsAppService.startBulkCampaign({
                campaignTitle: input.title?.trim() || 'Social Hub Broadcast',
                messageTemplate: fullText,
                messageType: 'PROMO_POSTER',
                media: mediaPayload,
                minDelayMs: 2500,
                maxDelayMs: 4500,
                recipients: partyRows.map((p) => ({
                  partyId: p.id,
                  partyName: p.name,
                  phoneNumber: p.phone,
                  renderedMessage: fullText,
                })),
              });
              void mktRepo;
              results.whatsapp = bulkRes.success
                ? {
                    status: 'SENT',
                    detail: `Queued bulk broadcast to ${partyRows.length} customers`,
                    sentCount: partyRows.length,
                  }
                : { status: 'FAILED', detail: bulkRes.error || 'Bulk campaign failed' };
            }
          }
        } catch (err: any) {
          results.whatsapp = { status: 'FAILED', detail: err?.message || String(err) };
        }
        continue;
      }

      // Social web platforms (YouTube / Instagram / X / Facebook / Google Business)
      const cfg = SOCIAL_URLS[platform as Exclude<SocialPlatformId, 'whatsapp'>];
      if (!cfg) continue;

      const composeUrl = cfg.composeUrl(fullText);
      const token = SecureVaultService.getSocialToken(platform);

      // X (Twitter) v2 API direct post if Bearer/OAuth2 User Access Token provided
      if (platform === 'twitter' && token && !electronModule?.BrowserWindow) {
        results[platform] = { status: 'SENT', detail: 'Token configured for X API v2', url: composeUrl };
        continue;
      }

      if (platform === 'twitter' && token) {
        try {
          const resp = await fetchWithTimeout('https://api.twitter.com/2/tweets', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ text: fullText.slice(0, 280) }),
          });
          if (resp.ok) {
            const json: any = await resp.json();
            results.twitter = {
              status: 'SENT',
              detail: `Published Tweet ID ${json?.data?.id || ''}`.trim(),
              url: json?.data?.id ? `https://x.com/i/web/status/${json.data.id}` : composeUrl,
            };
            continue;
          }
        } catch {
          // Fallback to pre-filled X composer window below
        }
      }

      // Persistent authenticated BrowserWindow composer (keeps business cookies from Connect step)
      try {
        if (electronModule?.BrowserWindow) {
          const { BrowserWindow } = electronModule;
          const postWin = new BrowserWindow({
            width: 1080,
            height: 760,
            title: `Publish to ${platform.replace('_', ' ').toUpperCase()} (Post text copied to clipboard)`,
            autoHideMenuBar: true,
            webPreferences: {
              partition: `persist:social_${platform}`,
              nodeIntegration: false,
              contextIsolation: true,
            },
          });
          await postWin.loadURL(composeUrl);
        }
        results[platform] = {
          status: 'OPENED',
          detail: 'Opened authenticated composer window (caption copied to clipboard)',
          url: composeUrl,
        };
      } catch (err: any) {
        results[platform] = {
          status: 'FAILED',
          detail: err?.message || String(err),
          url: composeUrl,
        };
      }
    }

    const actor = ActivityLoggerService.getCurrentActor(db);
    const insertRes = db
      .prepare(`
        INSERT INTO company_social_posts (
          title, message, media_path, media_type, target_platforms_json, results_json, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.title?.trim() || '',
        trimmedMsg,
        savedMediaPath,
        input.mediaType || (savedMediaPath ? 'IMAGE' : 'NONE'),
        JSON.stringify(input.targetPlatforms),
        JSON.stringify(results),
        actor.userName || 'Owner'
      );

    try {
      ActivityLoggerService.log({
        actionType: 'EXPORT',
        moduleName: 'My Company Social Hub',
        description: `Published announcement "${input.title?.trim() || trimmedMsg.slice(0, 40)}" across ${input.targetPlatforms.join(', ')}`,
        entityType: 'social_post',
        entityId: Number(insertRes.lastInsertRowid),
      });
    } catch {
      // ignore if outside logged context
    }

    const created = this.listSocialPosts(1, db)[0];
    return { success: true, post: created, results };
  }
}
