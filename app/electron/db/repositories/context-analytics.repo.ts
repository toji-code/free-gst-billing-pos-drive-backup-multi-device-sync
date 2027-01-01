import { SQLiteConnection } from '../connection';
import { cleanYMD, todayLocalYMD } from './reports-suite.repo';
import { roundMoney } from '../../../src/utils/money';
import {
  AnalyticsModuleId,
  ContextAnalyticsKpi,
  ContextAnalyticsResult,
} from '../../../src/types/reports';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

let _activeCurSym = '₹';
let _activeCurLocale = 'en-IN';
let _activeCurDec = 2;

function formatINR(val: number): string {
  const n = roundMoney(val);
  return `${_activeCurSym}${n.toLocaleString(_activeCurLocale, {
    minimumFractionDigits: _activeCurDec,
    maximumFractionDigits: _activeCurDec,
  })}`;
}

function formatNum(val: number): string {
  return (Number(val) || 0).toLocaleString('en-IN');
}

function round2(n: number): number {
  return roundMoney(n);
}

function calcGrowth(curr: number, prev: number): number {
  if (prev > 0 && Number.isFinite(curr) && Number.isFinite(prev)) {
    return Math.round(((curr - prev) / prev) * 100);
  }
  return 0;
}

function formatGrowthSubLabel(curr: number, prev: number): string {
  if (prev > 0) {
    const pct = Math.round(((curr - prev) / prev) * 100);
    return `${pct >= 0 ? '+' : ''}${pct}% vs prior period`;
  }
  if (curr > 0) return 'New vs prior period';
  return '— vs prior period';
}

function resolveDateRange(dateFrom?: string, dateTo?: string): {
  sDate: string;
  eDate: string;
  prevStart: string;
  prevEnd: string;
  isDaily: boolean;
  buckets: Array<{ key: string; label: string; value: number; secondaryValue: number; count: number }>;
  bucketMap: Map<string, { key: string; label: string; value: number; secondaryValue: number; count: number }>;
} {
  const now = new Date();
  const today = todayLocalYMD();
  const sDate = cleanYMD(dateFrom) || `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-01`;
  const eDate = cleanYMD(dateTo) || today;

  const parseParts = (ymd: string) => {
    const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
    return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
  };

  const sParts = parseParts(sDate);
  const eParts = parseParts(eDate);
  const sMs = Date.UTC(sParts.y, sParts.m, sParts.d);
  const eMs = Date.UTC(eParts.y, eParts.m, eParts.d);
  const diffDays = Math.max(1, Math.round((eMs - sMs) / 86400000) + 1);

  const prevStart = new Date(sMs - diffDays * 86400000).toISOString().slice(0, 10);
  const prevEnd = new Date(sMs - 86400000).toISOString().slice(0, 10);

  const isDaily = diffDays <= 45;
  const buckets: Array<{ key: string; label: string; value: number; secondaryValue: number; count: number }> = [];
  const bucketMap = new Map<string, { key: string; label: string; value: number; secondaryValue: number; count: number }>();

  if (isDaily) {
    let cur = sMs;
    while (cur <= eMs) {
      const d = new Date(cur);
      const k = d.toISOString().slice(0, 10);
      const label = `${d.getUTCDate()} ${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`;
      const b = { key: k, label, value: 0, secondaryValue: 0, count: 0 };
      buckets.push(b);
      bucketMap.set(k, b);
      cur += 86400000;
    }
  } else {
    let y = sParts.y;
    let m = sParts.m;
    const endYm = eParts.y * 12 + eParts.m;
    while (y * 12 + m <= endYm) {
      const k = `${y}-${pad2(m + 1)}`;
      const label = new Date(Date.UTC(y, m, 1)).toLocaleString('en-US', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
      const b = { key: k, label, value: 0, secondaryValue: 0, count: 0 };
      buckets.push(b);
      bucketMap.set(k, b);
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
    }
  }

  return { sDate, eDate, prevStart, prevEnd, isDaily, buckets, bucketMap };
}

function addBucketPoint(
  bucketMap: Map<string, { key: string; label: string; value: number; secondaryValue: number; count: number }>,
  isDaily: boolean,
  dateVal: string | null | undefined,
  val: number,
  secondary = 0,
  cnt = 1
) {
  const ymd = String(dateVal || '').slice(0, 10);
  if (!ymd) return;
  const key = isDaily ? ymd : ymd.slice(0, 7);
  const b = bucketMap.get(key);
  if (b) {
    b.value = round2(b.value + (Number(val) || 0));
    b.secondaryValue = round2(b.secondaryValue + (Number(secondary) || 0));
    b.count += cnt;
  }
}

function hasTable(conn: SQLiteConnection, tableName: string): boolean {
  try {
    const row = conn
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND LOWER(name)=LOWER(?) LIMIT 1")
      .get(tableName);
    return Boolean(row);
  } catch {
    return false;
  }
}

function hasColumn(conn: SQLiteConnection, tableName: string, colName: string): boolean {
  if (!hasTable(conn, tableName)) return false;
  try {
    const safeName = tableName.replace(/[^a-zA-Z0-9_]/g, '');
    const cols = conn.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
    return cols.some((c) => String(c?.name || '').toLowerCase() === colName.toLowerCase());
  } catch {
    return false;
  }
}

class SchemaInspector {
  private conn: SQLiteConnection;
  private tableCache = new Map<string, boolean>();
  private colsCache = new Map<string, Set<string>>();

  constructor(conn: SQLiteConnection) {
    this.conn = conn;
  }

  hasTable(tableName: string): boolean {
    const key = tableName.toLowerCase();
    const cached = this.tableCache.get(key);
    if (cached !== undefined) return cached;
    const exists = hasTable(this.conn, tableName);
    this.tableCache.set(key, exists);
    return exists;
  }

  getColumns(tableName: string): Set<string> {
    const key = tableName.toLowerCase();
    const cached = this.colsCache.get(key);
    if (cached) return cached;
    const cols = new Set<string>();
    if (this.hasTable(tableName)) {
      try {
        const safeName = tableName.replace(/[^a-zA-Z0-9_]/g, '');
        const rows = this.conn.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{ name: string }>;
        for (const r of rows) {
          if (r?.name) cols.add(String(r.name).toLowerCase());
        }
      } catch {
        // ignore pragma failure
      }
    }
    this.colsCache.set(key, cols);
    return cols;
  }

  hasColumn(tableName: string, colName: string): boolean {
    return this.getColumns(tableName).has(colName.toLowerCase());
  }

  notDeleted(tableName: string, alias = ''): string {
    if (!this.hasColumn(tableName, 'is_deleted')) return '';
    const prefix = alias ? `${alias}.` : '';
    return ` AND COALESCE(${prefix}is_deleted, 0) = 0`;
  }

  activeClause(tableName: string, activeCol: string, alias = ''): string {
    if (!this.hasColumn(tableName, activeCol)) return '';
    const prefix = alias ? `${alias}.` : '';
    return ` AND COALESCE(${prefix}${activeCol}, 1) = 1`;
  }

  safeAll<T = any>(sql: string, ...params: any[]): T[] {
    try {
      return this.conn.prepare(sql).all(...params) as T[];
    } catch (err) {
      console.warn('[context-analytics] safeAll fallback:', (err as any)?.message || err);
      return [];
    }
  }

  safeGet<T = any>(sql: string, ...params: any[]): T | undefined {
    try {
      return this.conn.prepare(sql).get(...params) as T | undefined;
    } catch (err) {
      console.warn('[context-analytics] safeGet fallback:', (err as any)?.message || err);
      return undefined;
    }
  }
}

function buildPercentages(items: Array<{ name: string; subLabel?: string; value: number }>) {
  const total = items.reduce((s, i) => s + Math.max(0, Number(i.value) || 0), 0);
  return items.map((i) => ({
    ...i,
    value: round2(i.value),
    percentage: total > 0 ? round2((Math.max(0, Number(i.value) || 0) / total) * 100) : 0,
  }));
}

export function buildContextAnalytics(
  conn: SQLiteConnection,
  input: {
    module: AnalyticsModuleId;
    dateFrom?: string;
    dateTo?: string;
    statusFilter?: string;
  }
): ContextAnalyticsResult {
  _activeCurSym = '₹';
  _activeCurLocale = 'en-IN';
  _activeCurDec = 2;
  try {
    const rows = conn
      .prepare(
        `SELECT setting_key, setting_value FROM kb_settings
         WHERE setting_key IN ('app_currency_symbol', 'currency_base_code', 'app_number_system', 'app_amount_decimals')`
      )
      .all() as Array<{ setting_key: string; setting_value: string }>;
    const m = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
    const symMap: Record<string, string> = {
      INR: '₹',
      USD: '$',
      EUR: '€',
      GBP: '£',
      AED: 'د.إ',
      SGD: 'S$',
    };
    const code = String(m.get('currency_base_code') || 'INR').trim().toUpperCase();
    const rawSym = String(m.get('app_currency_symbol') || '').trim();
    _activeCurSym = rawSym || symMap[code] || '₹';
    _activeCurLocale = m.get('app_number_system') === 'international' ? 'en-US' : 'en-IN';
    const d = Number(m.get('app_amount_decimals') ?? 2);
    if (Number.isFinite(d)) _activeCurDec = Math.min(3, Math.max(0, d));
  } catch {
    // fallback to default INR
  }

  const res = _buildContextAnalyticsInner(conn, input);
  if (_activeCurSym !== '₹' && Array.isArray(res.columns)) {
    res.columns = res.columns.map((c) => ({
      ...c,
      label: c.label.replace(/\(₹\)/g, `(${_activeCurSym})`),
    }));
  }
  return res;
}

function _buildContextAnalyticsInner(
  conn: SQLiteConnection,
  input: {
    module: AnalyticsModuleId;
    dateFrom?: string;
    dateTo?: string;
    statusFilter?: string;
  }
): ContextAnalyticsResult {
  const { module, statusFilter } = input;
  const schema = new SchemaInspector(conn);
  const range = resolveDateRange(input.dateFrom, input.dateTo);
  const { sDate, eDate, prevStart, prevEnd, isDaily, buckets, bucketMap } = range;

  const hasTxnsTbl = schema.hasTable('kb_transactions');
  const hasNamesTbl = schema.hasTable('kb_names');
  const hasItemsTbl = schema.hasTable('kb_items');
  const hasLineitemsTbl = schema.hasTable('kb_lineitems');
  const txnTotalExpr = (alias = '') => {
    const p = alias ? `${alias}.` : '';
    if (schema.hasColumn('kb_transactions', 'txn_total_amount')) {
      return `(CASE WHEN ${p}txn_total_amount > 0 THEN ${p}txn_total_amount ELSE (COALESCE(${p}txn_cash_amount, 0) + COALESCE(${p}txn_balance_amount, 0)) END)`;
    }
    return `(COALESCE(${p}txn_cash_amount, 0) + COALESCE(${p}txn_balance_amount, 0))`;
  };
  const txnTotalCol = (alias = '') => {
    const p = alias ? `${alias}.` : '';
    return schema.hasColumn('kb_transactions', 'txn_total_amount')
      ? `COALESCE(${p}txn_total_amount, 0)`
      : `(COALESCE(${p}txn_cash_amount, 0) + COALESCE(${p}txn_balance_amount, 0))`;
  };

  // =========================================================================
  // 4 DEDICATED KPI DEEP-DIVE PAGES (from Deep Business Analytics KPI cards)
  // =========================================================================
  if (
    module === 'REVENUE_ANALYSIS' ||
    module === 'COGS_ANALYSIS' ||
    module === 'GROSS_PROFIT_ANALYSIS' ||
    module === 'INVOICES_AOV_ANALYSIS'
  ) {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const lineDelL = schema.notDeleted('kb_lineitems', 'l');
    const hasTaxCol = schema.hasColumn('kb_transactions', 'txn_tax_amount');
    const hasDiscCol = schema.hasColumn('kb_transactions', 'txn_discount_amount');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const partyExpr = hasNamesTbl ? "COALESCE(n.full_name, 'Walk-in / Cash')" : "'Walk-in / Cash'";
    const hasPtTbl =
      schema.hasTable('kb_paymentTypes') && schema.hasColumn('kb_transactions', 'txn_payment_type_id');
    const ptNameCol = hasPtTbl
      ? schema.hasColumn('kb_paymentTypes', 'payment_type_name')
        ? 'payment_type_name'
        : schema.hasColumn('kb_paymentTypes', 'payment_type')
          ? 'payment_type'
          : null
      : null;
    const ptJoin = ptNameCol ? 'LEFT JOIN kb_paymentTypes pt ON t.txn_payment_type_id = pt.payment_type_id' : '';
    const ptExpr = ptNameCol ? `COALESCE(pt.${ptNameCol}, 'Cash')` : "'Cash'";

    if (module === 'REVENUE_ANALYSIS') {
      const txns = hasTxnsTbl
        ? schema.safeAll<any>(
            `SELECT t.txn_id, t.txn_type, t.txn_name_id, t.txn_date, t.txn_ref_number_char,
                    ${txnTotalCol('t')} as total_amt,
                    ${hasTaxCol ? 'COALESCE(t.txn_tax_amount, 0)' : '0'} as tax_amt,
                    ${hasDiscCol ? 'COALESCE(t.txn_discount_amount, 0)' : '0'} as disc_amt,
                    COALESCE(t.txn_cash_amount, 0) as cash_amt,
                    COALESCE(t.txn_balance_amount, 0) as bal_amt,
                    ${partyExpr} as party_name,
                    ${ptExpr} as payment_mode
             FROM kb_transactions t
             ${nameJoin}
             ${ptJoin}
             WHERE t.txn_type IN (1, 101)
               AND COALESCE(t.txn_status, 1) != 4
               ${txnDelT}
               AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
             ORDER BY t.txn_date DESC, t.txn_id DESC`,
            sDate,
            eDate
          )
        : [];

      let netRev = 0;
      let totalTax = 0;
      let totalDisc = 0;
      const byMode = new Map<string, { value: number; count: number }>();
      for (const t of txns) {
        const amt = round2(Number(t.total_amt || 0) || Number(t.cash_amt || 0) + Number(t.bal_amt || 0));
        const tax = round2(Number(t.tax_amt || 0));
        const disc = round2(Number(t.disc_amt || 0));
        netRev = round2(netRev + amt);
        totalTax = round2(totalTax + tax);
        totalDisc = round2(totalDisc + disc);
        addBucketPoint(bucketMap, isDaily, t.txn_date, amt, tax, 1);
        const mode = String(t.payment_mode || 'Cash');
        const mCur = byMode.get(mode) || { value: 0, count: 0 };
        mCur.value = round2(mCur.value + amt);
        mCur.count += 1;
        byMode.set(mode, mCur);
      }
      const grossRev = round2(netRev + totalDisc);
      return {
        module,
        title: 'Revenue Analysis',
        subtitle: 'Top-line sales revenue, discounts, GST collected, and payment mode split',
        startDate: sDate,
        endDate: eDate,
        kpis: [
          { label: 'Gross Revenue', value: formatINR(grossRev), subLabel: 'Before discounts', tone: 'primary' },
          { label: 'Tax Collected', value: formatINR(totalTax), subLabel: 'Output GST on sales', tone: 'amber' },
          { label: 'Discounts', value: formatINR(totalDisc), subLabel: 'Bill-level reductions', tone: 'rose' },
          { label: 'Net Revenue', value: formatINR(netRev), subLabel: `${txns.length} active invoice(s)`, tone: 'emerald' },
        ],
        trendTitle: 'Sales Revenue Trend',
        trendSeries: buckets,
        distributionTitle: 'Payment Mode Split',
        distribution: buildPercentages(
          Array.from(byMode.entries())
            .sort((a, b) => b[1].value - a[1].value)
            .map(([name, d]) => ({ name, subLabel: `${d.count} bill(s)`, value: d.value }))
        ),
        tableTitle: 'Sales Invoices Register',
        columns: [
          { key: 'ref', label: 'Ref #', isMono: true },
          { key: 'party', label: 'Customer' },
          { key: 'date', label: 'Date', isMono: true },
          { key: 'mode', label: 'Mode' },
          { key: 'tax', label: 'Tax (₹)', align: 'right', isCurrency: true },
          { key: 'total', label: 'Net Total (₹)', align: 'right', isCurrency: true },
        ],
        rows: txns.slice(0, 100).map((t) => ({
          ref: String(t.txn_ref_number_char || `INV-${t.txn_id}`),
          party: String(t.party_name || 'Walk-in / Cash'),
          date: String(t.txn_date || '').slice(0, 10),
          mode: String(t.payment_mode || 'Cash'),
          tax: formatINR(Number(t.tax_amt || 0)),
          total: formatINR(Number(t.total_amt || 0) || Number(t.cash_amt || 0) + Number(t.bal_amt || 0)),
          _drilldown: { kind: 'txn', id: Number(t.txn_id), txnType: Number(t.txn_type || 1) },
        })),
      };
    }

    if (module === 'COGS_ANALYSIS') {
      const purchases = hasTxnsTbl
        ? schema.safeAll<any>(
            `SELECT t.txn_id, t.txn_type, t.txn_name_id, t.txn_date, t.txn_ref_number_char,
                    ${txnTotalCol('t')} as total_amt,
                    ${hasTaxCol ? 'COALESCE(t.txn_tax_amount, 0)' : '0'} as tax_amt,
                    COALESCE(t.txn_cash_amount, 0) as cash_amt,
                    COALESCE(t.txn_balance_amount, 0) as bal_amt,
                    ${partyExpr} as party_name
             FROM kb_transactions t
             ${nameJoin}
             WHERE t.txn_type = 2
               AND COALESCE(t.txn_status, 1) != 4
               ${txnDelT}
               AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
             ORDER BY t.txn_date DESC, t.txn_id DESC`,
            sDate,
            eDate
          )
        : [];

      let totalPurchases = 0;
      let totalItc = 0;
      let totalPayables = 0;
      const bySupplier = new Map<string, { value: number; count: number }>();
      for (const p of purchases) {
        const amt = round2(Number(p.total_amt || 0) || Number(p.cash_amt || 0) + Number(p.bal_amt || 0));
        totalPurchases = round2(totalPurchases + amt);
        totalItc = round2(totalItc + Number(p.tax_amt || 0));
        totalPayables = round2(totalPayables + Number(p.bal_amt || 0));
        addBucketPoint(bucketMap, isDaily, p.txn_date, amt, Number(p.tax_amt || 0), 1);
        const sName = String(p.party_name || 'Supplier');
        const cur = bySupplier.get(sName) || { value: 0, count: 0 };
        cur.value = round2(cur.value + amt);
        cur.count += 1;
        bySupplier.set(sName, cur);
      }

      let cogsBaseline = 0;
      let unsetCostCount = 0;
      if (hasLineitemsTbl && hasItemsTbl && hasTxnsTbl) {
        const hasPPrice = schema.hasColumn('kb_items', 'item_purchase_unit_price');
        const soldLines = schema.safeAll<any>(
          `SELECT l.item_id, COALESCE(l.quantity, 0) as qty,
                  ${hasPPrice ? 'COALESCE(i.item_purchase_unit_price, 0)' : '0'} as pprice
           FROM kb_lineitems l
           JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
           LEFT JOIN kb_items i ON l.item_id = i.item_id
           WHERE t.txn_type IN (1, 101)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT} ${lineDelL}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          sDate,
          eDate
        );
        const unsetIds = new Set<number>();
        for (const sl of soldLines) {
          const pp = Number(sl.pprice || 0);
          if (pp <= 0) {
            if (sl.item_id) unsetIds.add(Number(sl.item_id));
          } else {
            cogsBaseline = round2(cogsBaseline + Number(sl.qty || 0) * pp);
          }
        }
        unsetCostCount = unsetIds.size;
      }

      return {
        module,
        title: 'Cost of Goods Analysis',
        subtitle:
          unsetCostCount > 0
            ? `Purchases, COGS baseline & ITC • ${unsetCostCount} sold item(s) have Unset Cost Price`
            : 'Purchases, COGS baseline, Input GST (ITC), and supplier payables',
        startDate: sDate,
        endDate: eDate,
        kpis: [
          { label: 'Total Purchases', value: formatINR(totalPurchases), subLabel: `${purchases.length} bill(s)`, tone: 'primary' },
          { label: 'COGS Baseline', value: formatINR(cogsBaseline), subLabel: unsetCostCount > 0 ? `${unsetCostCount} Unset Cost Price` : 'At purchase cost', tone: 'amber' },
          { label: 'Input GST / ITC', value: formatINR(totalItc), subLabel: 'Eligible tax credit', tone: 'emerald' },
          { label: 'Supplier Payables', value: formatINR(totalPayables), subLabel: 'Balance due on bills', tone: 'rose' },
        ],
        trendTitle: 'Purchase Cost & ITC Trend',
        trendSeries: buckets,
        distributionTitle: 'Top Suppliers Share',
        distribution: buildPercentages(
          Array.from(bySupplier.entries())
            .sort((a, b) => b[1].value - a[1].value)
            .slice(0, 8)
            .map(([name, d]) => ({ name, subLabel: `${d.count} bill(s)`, value: d.value }))
        ),
        tableTitle: 'Purchase Bills Breakdown',
        columns: [
          { key: 'ref', label: 'Bill #', isMono: true },
          { key: 'supplier', label: 'Supplier' },
          { key: 'date', label: 'Date', isMono: true },
          { key: 'tax', label: 'Input GST (₹)', align: 'right', isCurrency: true },
          { key: 'balance', label: 'Balance (₹)', align: 'right', isCurrency: true },
          { key: 'total', label: 'Total (₹)', align: 'right', isCurrency: true },
        ],
        rows: purchases.slice(0, 100).map((p) => ({
          ref: String(p.txn_ref_number_char || `PB-${p.txn_id}`),
          supplier: String(p.party_name || 'Supplier'),
          date: String(p.txn_date || '').slice(0, 10),
          tax: formatINR(Number(p.tax_amt || 0)),
          balance: formatINR(Number(p.bal_amt || 0)),
          total: formatINR(Number(p.total_amt || 0) || Number(p.cash_amt || 0) + Number(p.bal_amt || 0)),
          _drilldown: { kind: 'txn', id: Number(p.txn_id), txnType: 2 },
        })),
      };
    }

    if (module === 'GROSS_PROFIT_ANALYSIS') {
      const hasPPrice = hasItemsTbl && schema.hasColumn('kb_items', 'item_purchase_unit_price');
      const soldRows = hasLineitemsTbl && hasTxnsTbl
        ? schema.safeAll<any>(
            `SELECT l.item_id,
                    COALESCE(i.item_name, 'Item #' || COALESCE(l.item_id, 0)) as item_name,
                    COALESCE(SUM(l.quantity), 0) as qty,
                    COALESCE(SUM(l.total_amount), 0) as rev,
                    ${hasPPrice ? 'COALESCE(i.item_purchase_unit_price, 0)' : '0'} as unit_cost
             FROM kb_lineitems l
             JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
             LEFT JOIN kb_items i ON l.item_id = i.item_id
             WHERE t.txn_type IN (1, 101)
               AND COALESCE(t.txn_status, 1) != 4
               ${txnDelT} ${lineDelL}
               AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
             GROUP BY l.item_id`,
            sDate,
            eDate
          )
        : [];

      let totalRev = 0;
      let totalCost = 0;
      let profitableCount = 0;
      let lossCount = 0;

      const itemsProfit = soldRows
        .map((r) => {
          const qty = Number(r.qty || 0);
          const rev = round2(Number(r.rev || 0));
          const unitCost = Number(r.unit_cost || 0);
          const cost = round2(qty * unitCost);
          const profit = round2(rev - cost);
          const margin = rev > 0 ? round2((profit / rev) * 100) : 0;
          totalRev = round2(totalRev + rev);
          totalCost = round2(totalCost + cost);
          if (profit < 0) lossCount += 1;
          else profitableCount += 1;
          return {
            itemId: Number(r.item_id || 0),
            itemName: String(r.item_name || 'Item'),
            qty,
            rev,
            cost,
            profit,
            margin,
            unsetCost: unitCost <= 0,
          };
        })
        .sort((a, b) => b.profit - a.profit);

      const grossProfit = round2(totalRev - totalCost);
      const grossMargin = totalRev > 0 ? round2((grossProfit / totalRev) * 100) : 0;

      return {
        module,
        title: 'Gross Profit Analysis',
        subtitle: 'Revenue vs COGS, item margins, profitable leaders, and loss-making items',
        startDate: sDate,
        endDate: eDate,
        kpis: [
          { label: 'Gross Profit', value: formatINR(grossProfit), subLabel: 'Net revenue less COGS', tone: grossProfit >= 0 ? 'emerald' : 'rose' },
          { label: 'Gross Margin %', value: `${grossMargin.toFixed(2)}%`, subLabel: totalRev > 0 ? 'Profit / Revenue' : '0.00% (No sales)', tone: grossMargin >= 0 ? 'primary' : 'rose' },
          { label: 'Revenue vs COGS', value: formatINR(totalRev), subLabel: `COGS: ${formatINR(totalCost)}`, tone: 'amber' },
          { label: 'Profitable vs Loss', value: `${profitableCount} / ${lossCount}`, subLabel: `${lossCount} loss-making item(s)`, tone: lossCount > 0 ? 'rose' : 'emerald' },
        ],
        trendTitle: 'Top Items: Profit vs Cost',
        trendSeries: itemsProfit.slice(0, 12).map((it) => ({
          key: String(it.itemId),
          label: it.itemName.slice(0, 14),
          value: Math.max(0, it.profit),
          secondaryValue: it.cost,
          count: it.qty,
        })),
        distributionTitle: 'Revenue Share by Profitable Item',
        distribution: buildPercentages(
          itemsProfit
            .filter((i) => i.profit > 0)
            .slice(0, 8)
            .map((i) => ({ name: i.itemName, subLabel: `${i.margin}% margin`, value: i.profit }))
        ),
        tableTitle: 'Item Profit & Margin Breakdown',
        columns: [
          { key: 'item', label: 'Item Name' },
          { key: 'qty', label: 'Qty Sold', align: 'right', isMono: true },
          { key: 'rev', label: 'Revenue (₹)', align: 'right', isCurrency: true },
          { key: 'cost', label: 'COGS (₹)', align: 'right', isCurrency: true },
          { key: 'profit', label: 'Profit (₹)', align: 'right', isCurrency: true },
          { key: 'margin', label: 'Margin %', align: 'right', isMono: true },
        ],
        rows: itemsProfit.slice(0, 80).map((it) => ({
          item: it.unsetCost ? `${it.itemName} (Unset Cost)` : it.itemName,
          qty: it.qty,
          rev: formatINR(it.rev),
          cost: it.unsetCost ? 'Unset Cost Price' : formatINR(it.cost),
          profit: formatINR(it.profit),
          margin: `${it.margin.toFixed(2)}%`,
          _drilldown: it.itemId > 0 ? { kind: 'item', id: it.itemId } : undefined,
        })),
      };
    }

    if (module === 'INVOICES_AOV_ANALYSIS') {
      const txns = hasTxnsTbl
        ? schema.safeAll<any>(
            `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                    ${txnTotalCol('t')} as total_amt,
                    COALESCE(t.txn_cash_amount, 0) as cash_amt,
                    COALESCE(t.txn_balance_amount, 0) as bal_amt,
                    t.txn_status,
                    ${partyExpr} as party_name
             FROM kb_transactions t
             ${nameJoin}
             WHERE t.txn_type IN (1, 101)
               AND COALESCE(t.txn_status, 1) != 4
               ${txnDelT}
               AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
             ORDER BY t.txn_date DESC, t.txn_id DESC`,
            sDate,
            eDate
          )
        : [];

      let sumAmt = 0;
      let highest = 0;
      let lowest = txns.length > 0 ? Number.POSITIVE_INFINITY : 0;
      const valueBuckets = new Map<string, number>([
        ['< ₹500', 0],
        ['₹500 – ₹2k', 0],
        ['₹2k – ₹10k', 0],
        ['₹10k+', 0],
      ]);
      const statusCounts = { paid: 0, partial: 0, unpaid: 0 };

      for (const t of txns) {
        const amt = round2(Number(t.total_amt || 0) || Number(t.cash_amt || 0) + Number(t.bal_amt || 0));
        sumAmt = round2(sumAmt + amt);
        if (amt > highest) highest = amt;
        if (amt < lowest) lowest = amt;
        addBucketPoint(bucketMap, isDaily, t.txn_date, amt, 0, 1);

        if (amt < 500) valueBuckets.set('< ₹500', (valueBuckets.get('< ₹500') || 0) + 1);
        else if (amt < 2000) valueBuckets.set('₹500 – ₹2k', (valueBuckets.get('₹500 – ₹2k') || 0) + 1);
        else if (amt < 10000) valueBuckets.set('₹2k – ₹10k', (valueBuckets.get('₹2k – ₹10k') || 0) + 1);
        else valueBuckets.set('₹10k+', (valueBuckets.get('₹10k+') || 0) + 1);

        if (Number(t.txn_status) === 3 || Number(t.bal_amt || 0) <= 0.01) statusCounts.paid += 1;
        else if (Number(t.txn_status) === 2 || Number(t.cash_amt || 0) > 0) statusCounts.partial += 1;
        else statusCounts.unpaid += 1;
      }

      const aov = txns.length > 0 ? round2(sumAmt / txns.length) : 0;
      const lowestFinal = Number.isFinite(lowest) ? lowest : 0;

      return {
        module,
        title: 'Invoices & AOV Analysis',
        subtitle: `Order volume, ticket size distribution • Paid: ${statusCounts.paid}, Partial: ${statusCounts.partial}, Unpaid: ${statusCounts.unpaid}`,
        startDate: sDate,
        endDate: eDate,
        kpis: [
          { label: 'Total Invoices', value: formatNum(txns.length), subLabel: 'Excludes cancelled bills', tone: 'primary' },
          { label: 'Average Order Value', value: formatINR(aov), subLabel: 'Mean bill size', tone: 'violet' },
          { label: 'Highest Bill', value: formatINR(highest), subLabel: 'Peak invoice value', tone: 'emerald' },
          { label: 'Lowest Bill', value: formatINR(lowestFinal), subLabel: 'Smallest active invoice', tone: 'amber' },
        ],
        trendTitle: 'Invoice Value Trend',
        trendSeries: buckets,
        distributionTitle: 'Ticket Size Distribution',
        distribution: buildPercentages(
          Array.from(valueBuckets.entries()).map(([name, cnt]) => ({
            name,
            subLabel: `${cnt} bill(s)`,
            value: cnt,
          }))
        ),
        tableTitle: 'Invoices List',
        columns: [
          { key: 'ref', label: 'Ref #', isMono: true },
          { key: 'party', label: 'Customer' },
          { key: 'date', label: 'Date', isMono: true },
          { key: 'status', label: 'Status' },
          { key: 'total', label: 'Amount (₹)', align: 'right', isCurrency: true },
        ],
        rows: txns.slice(0, 100).map((t) => ({
          ref: String(t.txn_ref_number_char || `INV-${t.txn_id}`),
          party: String(t.party_name || 'Walk-in / Cash'),
          date: String(t.txn_date || '').slice(0, 10),
          status:
            Number(t.txn_status) === 3 || Number(t.bal_amt || 0) <= 0.01
              ? 'Paid'
              : Number(t.txn_status) === 2 || Number(t.cash_amt || 0) > 0
                ? 'Partial'
                : 'Unpaid',
          total: formatINR(Number(t.total_amt || 0) || Number(t.cash_amt || 0) + Number(t.bal_amt || 0)),
          _drilldown: { kind: 'txn', id: Number(t.txn_id), txnType: Number(t.txn_type || 1) },
        })),
      };
    }
  }
  const itemCatJoin = (itemAlias = 'i') => {
    const hasCatTbl = schema.hasTable('kb_item_categories');
    const hasItemCatFk = schema.hasColumn('kb_items', 'category_id');
    if (hasCatTbl && hasItemCatFk) {
      const catPk = schema.hasColumn('kb_item_categories', 'category_id') ? 'category_id' : 'id';
      const catLabel = schema.hasColumn('kb_item_categories', 'category_name') ? 'category_name' : 'name';
      if (schema.hasColumn('kb_item_categories', catPk) && schema.hasColumn('kb_item_categories', catLabel)) {
        return {
          selectExpr: `COALESCE(c.${catLabel}, 'Uncategorized') as category_name`,
          joinSql: `LEFT JOIN kb_item_categories c ON ${itemAlias}.category_id = c.${catPk}`,
        };
      }
    }
    return {
      selectExpr: `'Uncategorized' as category_name`,
      joinSql: '',
    };
  };

  const txnModuleConfig: Partial<
    Record<
      AnalyticsModuleId,
      { types: number[]; title: string; subtitle: string; partyRole: string; cashLabel: string; balLabel: string }
    >
  > = {
    SALE_INVOICES: {
      types: [1, 101],
      title: 'Sale Invoices Analytics',
      subtitle: 'Outward tax invoice & POS sales revenue, collections, and top customer breakdown',
      partyRole: 'Customer',
      cashLabel: 'Amount Received',
      balLabel: 'Balance Due',
    },
    POS_BILLS: {
      types: [101],
      title: 'POS Billing Analytics',
      subtitle: 'High-speed counter POS bill velocity, tender collections, and customer distribution',
      partyRole: 'Customer',
      cashLabel: 'Collected Cash/UPI',
      balLabel: 'Pending Balance',
    },
    ESTIMATES: {
      types: [27],
      title: 'Estimates & Quotations Analytics',
      subtitle: 'Quotation pipeline value, approval volume, and customer breakdown',
      partyRole: 'Customer',
      cashLabel: 'Advance Linked',
      balLabel: 'Open Quote Value',
    },
    PROFORMA: {
      types: [83],
      title: 'Proforma Invoices Analytics',
      subtitle: 'Proforma billing demand, advance receipts, and customer pipeline',
      partyRole: 'Customer',
      cashLabel: 'Advance Received',
      balLabel: 'Pending Balance',
    },
    SALE_ORDERS: {
      types: [24],
      title: 'Sale Orders Analytics',
      subtitle: 'Order backlog, advance payments, and fulfillment demand by customer',
      partyRole: 'Customer',
      cashLabel: 'Advance Paid',
      balLabel: 'Remaining Value',
    },
    DELIVERY_CHALLANS: {
      types: [30],
      title: 'Delivery Challans Analytics',
      subtitle: 'Dispatched consignment value, challan frequency, and consignee distribution',
      partyRole: 'Consignee',
      cashLabel: 'Settled Value',
      balLabel: 'Open Challan Value',
    },
    CREDIT_NOTES: {
      types: [21],
      title: 'Sale Returns / Credit Notes Analytics',
      subtitle: 'Customer returns, credit refunds, and impact by party',
      partyRole: 'Customer',
      cashLabel: 'Refunded Amount',
      balLabel: 'Credit Balance',
    },
    PURCHASES: {
      types: [2],
      title: 'Purchase Bills Analytics',
      subtitle: 'Supplier inward billing, settlements paid, and vendor spend distribution',
      partyRole: 'Supplier',
      cashLabel: 'Paid to Suppliers',
      balLabel: 'Payable Balance',
    },
    PURCHASE_ORDERS: {
      types: [28],
      title: 'Purchase Orders Analytics',
      subtitle: 'Procurement pipeline, supplier commitments, and pending order value',
      partyRole: 'Supplier',
      cashLabel: 'Advance Paid',
      balLabel: 'Open Order Value',
    },
    DEBIT_NOTES: {
      types: [23],
      title: 'Purchase Returns / Debit Notes Analytics',
      subtitle: 'Supplier return volume, claim adjustments, and vendor distribution',
      partyRole: 'Supplier',
      cashLabel: 'Recovered Value',
      balLabel: 'Debit Balance',
    },
    PAYMENT_IN: {
      types: [3],
      title: 'Payment-In Receipts Analytics',
      subtitle: 'Customer receipt inflows, settlement velocity, and top paying parties',
      partyRole: 'Customer',
      cashLabel: 'Total Collected',
      balLabel: 'Unallocated',
    },
    PAYMENT_OUT: {
      types: [4],
      title: 'Payment-Out Vouchers Analytics',
      subtitle: 'Supplier payout outflows, disbursement trend, and vendor distribution',
      partyRole: 'Supplier',
      cashLabel: 'Total Disbursed',
      balLabel: 'Unallocated',
    },
  };

  if (module in txnModuleConfig && txnModuleConfig[module]) {
    const cfg = txnModuleConfig[module]!;
    const typeList = cfg.types.join(', ');
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const txnDelPlain = schema.notDeleted('kb_transactions');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const partyExpr = hasNamesTbl ? "COALESCE(n.full_name, 'Walk-in / Cash Party')" : "'Walk-in / Cash Party'";
    const hasPtTbl =
      schema.hasTable('kb_paymentTypes') && schema.hasColumn('kb_transactions', 'txn_payment_type_id');
    const ptNameCol = hasPtTbl
      ? schema.hasColumn('kb_paymentTypes', 'payment_type_name')
        ? 'payment_type_name'
        : schema.hasColumn('kb_paymentTypes', 'payment_type')
          ? 'payment_type'
          : null
      : null;
    const ptJoin = ptNameCol ? 'LEFT JOIN kb_paymentTypes pt ON t.txn_payment_type_id = pt.payment_type_id' : '';
    const ptExpr = ptNameCol ? `COALESCE(pt.${ptNameCol}, 'Cash / Other')` : "'Cash / Other'";
    const hasTaxCol = schema.hasColumn('kb_transactions', 'txn_tax_amount');
    const taxExpr = hasTaxCol ? 'COALESCE(t.txn_tax_amount, 0)' : '0';

    // Exact query parity with sales.repo.ts (POS_BILLS includes txn_type=1 + txn_sub_type=3; SALE_ORDERS excludes online orders)
    const moduleWhereT =
      module === 'POS_BILLS'
        ? schema.hasColumn('kb_transactions', 'txn_sub_type')
          ? `(t.txn_type = 101 OR (t.txn_type = 1 AND t.txn_sub_type = 3))`
          : `t.txn_type = 101`
        : module === 'SALE_ORDERS' && schema.hasColumn('kb_transactions', 'is_online_order')
        ? `t.txn_type = 24 AND COALESCE(t.is_online_order, 0) = 0`
        : `t.txn_type IN (${typeList})`;

    const moduleWherePlain =
      module === 'POS_BILLS'
        ? schema.hasColumn('kb_transactions', 'txn_sub_type')
          ? `(txn_type = 101 OR (txn_type = 1 AND txn_sub_type = 3))`
          : `txn_type = 101`
        : module === 'SALE_ORDERS' && schema.hasColumn('kb_transactions', 'is_online_order')
        ? `txn_type = 24 AND COALESCE(is_online_order, 0) = 0`
        : `txn_type IN (${typeList})`;

    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_name_id, t.txn_date, t.txn_ref_number_char,
                  ${txnTotalCol('t')} as txn_total_amount,
                  COALESCE(t.txn_cash_amount, 0) as txn_cash_amount,
                  COALESCE(t.txn_balance_amount, 0) as txn_balance_amount,
                  ${taxExpr} as txn_tax_amount,
                  t.txn_status, ${partyExpr} as party_name,
                  ${ptExpr} as payment_mode
           FROM kb_transactions t
           ${nameJoin}
           ${ptJoin}
           WHERE ${moduleWhereT}
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    const prevRow = hasTxnsTbl
      ? schema.safeGet<any>(
          `SELECT COALESCE(SUM(${txnTotalExpr()}), 0.0) as prev_total
           FROM kb_transactions
           WHERE ${moduleWherePlain}
             AND COALESCE(txn_status, 1) != 4
             ${txnDelPlain}
             AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          prevStart,
          prevEnd
        )
      : undefined;

    let totalVal = 0;
    let totalCash = 0;
    let totalBal = 0;
    let totalTax = 0;
    const byParty = new Map<string, { partyId: number | null; value: number; count: number; cash: number; latestTxnId: number; latestTxnType: number }>();
    const byMode = new Map<string, { value: number; count: number }>();

    for (const t of txns) {
      const amt = Number(t.txn_total_amount) || Number(t.txn_cash_amount || 0) + Number(t.txn_balance_amount || 0);
      const rawCash = Number(t.txn_cash_amount || 0);
      const bal = Math.max(0, Number(t.txn_balance_amount || 0));
      // Canonical settled/paid amount includes linked Payment-In/Payment-Out settlements
      const cash = Math.max(rawCash, Math.max(0, amt - bal));
      totalVal += amt;
      totalCash += cash;
      totalBal += bal;
      totalTax += Number(t.txn_tax_amount || 0);
      addBucketPoint(bucketMap, isDaily, t.txn_date, amt, cash, 1);

      const pName = String(t.party_name || 'Walk-in / Cash Party');
      const cur = byParty.get(pName) || {
        partyId: t.txn_name_id ? Number(t.txn_name_id) : null,
        value: 0,
        count: 0,
        cash: 0,
        latestTxnId: Number(t.txn_id || 0),
        latestTxnType: Number(t.txn_type || cfg.types[0]),
      };
      cur.value += amt;
      cur.cash += cash;
      cur.count += 1;
      byParty.set(pName, cur);

      const mode = String(t.payment_mode || 'Cash / Other');
      const mCur = byMode.get(mode) || { value: 0, count: 0 };
      mCur.value += amt;
      mCur.count += 1;
      byMode.set(mode, mCur);
    }

    const avgVal = txns.length > 0 ? totalVal / txns.length : 0;
    const prevTotalVal = Number(prevRow?.prev_total || 0);
    const growth = calcGrowth(totalVal, prevTotalVal);
    const growthSub = formatGrowthSubLabel(totalVal, prevTotalVal);

    const sortedParties = Array.from(byParty.entries()).sort((a, b) => b[1].value - a[1].value);
    const sortedModes = Array.from(byMode.entries()).sort((a, b) => b[1].value - a[1].value);

    const isTenderModule = module === 'POS_BILLS' || module === 'PAYMENT_IN' || module === 'PAYMENT_OUT';
    const distribution = isTenderModule
      ? buildPercentages(
          sortedModes.slice(0, 8).map(([name, d]) => ({
            name,
            subLabel: `${d.count} bill(s)`,
            value: d.value,
          }))
        )
      : buildPercentages(
          sortedParties.slice(0, 8).map(([name, d]) => ({
            name,
            subLabel: `${d.count} voucher(s)`,
            value: d.value,
          }))
        );

    const kpis: [ContextAnalyticsKpi, ContextAnalyticsKpi, ContextAnalyticsKpi, ContextAnalyticsKpi] =
      module === 'POS_BILLS'
        ? [
            {
              label: 'Total POS Sales',
              value: formatINR(totalVal),
              subLabel: growthSub,
              growthPercent: growth,
              tone: 'primary',
            },
            {
              label: 'Collected (Cash / UPI)',
              value: formatINR(totalCash),
              subLabel: sortedModes[0] ? `Top: ${sortedModes[0][0]}` : 'No tenders yet',
              tone: 'emerald',
            },
            {
              label: 'POS Bill Count',
              value: formatNum(txns.length),
              subLabel: `${txns.filter((x) => Number(x.txn_balance_amount || 0) > 0.01).length} pending credit bill(s)`,
              tone: 'violet',
            },
            {
              label: 'Avg Basket Value',
              value: formatINR(avgVal),
              subLabel: totalTax > 0 ? `Tax included: ${formatINR(totalTax)}` : 'Per counter bill',
              tone: 'amber',
            },
          ]
        : [
            {
              label:
                module === 'SALE_INVOICES'
                  ? 'Period Revenue'
                  : module === 'PURCHASES'
                  ? 'Period Purchases'
                  : module === 'CREDIT_NOTES' || module === 'DEBIT_NOTES'
                  ? 'Total Return Value'
                  : 'Total Period Volume',
              value: formatINR(totalVal),
              subLabel: growthSub,
              growthPercent: growth,
              tone: 'primary',
            },
            {
              label: cfg.cashLabel,
              value: formatINR(totalCash),
              subLabel: totalVal > 0 ? `${round2((totalCash / totalVal) * 100)}% realization` : 'No inflows yet',
              tone: 'emerald',
            },
            {
              label:
                module === 'PAYMENT_IN' || module === 'PAYMENT_OUT'
                  ? 'Top Payment Mode'
                  : module === 'CREDIT_NOTES' || module === 'DEBIT_NOTES'
                  ? 'Tax Reversed / ITC'
                  : cfg.balLabel,
              value:
                module === 'PAYMENT_IN' || module === 'PAYMENT_OUT'
                  ? sortedModes[0]?.[0] || 'None'
                  : module === 'CREDIT_NOTES' || module === 'DEBIT_NOTES'
                  ? formatINR(totalTax)
                  : formatINR(totalBal),
              subLabel:
                module === 'PAYMENT_IN' || module === 'PAYMENT_OUT'
                  ? sortedModes[0]
                    ? `${sortedModes[0][1].count} voucher(s) • ${formatINR(sortedModes[0][1].value)}`
                    : 'No vouchers'
                  : `${txns.filter((x) => Number(x.txn_balance_amount || 0) > 0.01).length} open voucher(s)`,
              tone: module === 'PAYMENT_IN' || module === 'PAYMENT_OUT' ? 'amber' : 'rose',
            },
            {
              label:
                module === 'SALE_INVOICES'
                  ? 'Invoices & AOV'
                  : module === 'PURCHASES'
                  ? 'Bills & Avg Bill'
                  : 'Voucher Count & Avg',
              value: formatNum(txns.length),
              subLabel: `Avg: ${formatINR(avgVal)}`,
              tone: 'violet',
            },
          ];

    return {
      module,
      title: cfg.title,
      subtitle: cfg.subtitle,
      startDate: sDate,
      endDate: eDate,
      kpis,
      trendTitle:
        module === 'POS_BILLS'
          ? 'POS Sales Velocity & Tender Collections'
          : 'Period Value & Realization Trend',
      trendSeries: buckets,
      distributionTitle: isTenderModule ? 'Payment Mode / Tender Split' : `Top ${cfg.partyRole}s Share`,
      distribution,
      tableTitle: module === 'POS_BILLS' ? 'POS Customer & Counter Breakdown' : `Top ${cfg.partyRole} Breakdown`,
      columns: [
        { key: 'party', label: cfg.partyRole },
        { key: 'vouchers', label: 'Vouchers', align: 'right', isMono: true },
        { key: 'settled', label: cfg.cashLabel, align: 'right', isCurrency: true },
        { key: 'total', label: 'Total Amount (₹)', align: 'right', isCurrency: true },
      ],
      rows: sortedParties.slice(0, 20).map(([name, d]) => ({
        party: name,
        vouchers: d.count,
        settled: formatINR(d.cash),
        total: formatINR(d.value),
        _drilldown:
          d.partyId && d.partyId > 0
            ? { kind: 'party', id: d.partyId }
            : d.latestTxnId > 0
              ? { kind: 'txn', id: d.latestTxnId, txnType: d.latestTxnType }
              : undefined,
      })),
    };
  }

  if (module === 'EXPENSES') {
    const hasExpCat =
      schema.hasTable('kb_expense_categories') && schema.hasColumn('kb_transactions', 'expense_category_id');
    const expCatJoin = hasExpCat
      ? 'LEFT JOIN kb_expense_categories c ON t.expense_category_id = c.category_id'
      : '';
    const expCatExpr = hasExpCat ? "COALESCE(c.category_name, 'General Expense')" : "'General Expense'";
    const taxColExpr = schema.hasColumn('kb_transactions', 'txn_tax_amount') ? 'COALESCE(t.txn_tax_amount, 0)' : '0';
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const txnDelPlain = schema.notDeleted('kb_transactions');

    const rows = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_date, ${txnTotalExpr('t')} as txn_total_amount, ${taxColExpr} as txn_tax_amount,
                  ${expCatExpr} as category_name
           FROM kb_transactions t
           ${expCatJoin}
           WHERE t.txn_type = 7 AND COALESCE(t.txn_status, 1) != 4 ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC`,
          sDate,
          eDate
        )
      : [];
    const prevRow = hasTxnsTbl
      ? schema.safeGet<any>(
          `SELECT COALESCE(SUM(${txnTotalExpr()}), 0.0) as prev_total
           FROM kb_transactions
           WHERE txn_type = 7 AND COALESCE(txn_status, 1) != 4 ${txnDelPlain}
             AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          prevStart,
          prevEnd
        )
      : undefined;

    let totalExp = 0;
    let totalTax = 0;
    const byCat = new Map<string, { value: number; tax: number; count: number }>();
    for (const r of rows) {
      const amt = Number(r.txn_total_amount || 0);
      const tax = Number(r.txn_tax_amount || 0);
      totalExp += amt;
      totalTax += tax;
      addBucketPoint(bucketMap, isDaily, r.txn_date, amt, tax, 1);
      const cat = String(r.category_name || 'General Expense');
      const cur = byCat.get(cat) || { value: 0, tax: 0, count: 0 };
      cur.value += amt;
      cur.tax += tax;
      cur.count += 1;
      byCat.set(cat, cur);
    }
    const sorted = Array.from(byCat.entries()).sort((a, b) => b[1].value - a[1].value);
    const growth = calcGrowth(totalExp, Number(prevRow?.prev_total || 0));

    return {
      module,
      title: 'Business Expenses Analytics',
      subtitle: 'Operating overhead spend, GST input tax, and expense category distribution',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        {
          label: 'Total Period Expenses',
          value: formatINR(totalExp),
          subLabel: `${growth >= 0 ? '+' : ''}${growth}% vs prior period`,
          growthPercent: growth,
          tone: 'rose',
        },
        {
          label: 'Top Spend Category',
          value: sorted[0]?.[0] || 'None',
          subLabel: sorted[0] ? formatINR(sorted[0][1].value) : formatINR(0),
          tone: 'amber',
        },
        {
          label: 'Input GST on Expenses',
          value: formatINR(totalTax),
          subLabel: 'Recorded tax component',
          tone: 'emerald',
        },
        {
          label: 'Vouchers & Avg',
          value: formatNum(rows.length),
          subLabel: `Avg: ${formatINR(rows.length > 0 ? totalExp / rows.length : 0)}`,
          tone: 'violet',
        },
      ],
      trendTitle: 'Daily / Monthly Expense Outflow',
      trendSeries: buckets,
      distributionTitle: 'Category-Wise Spend Share',
      distribution: buildPercentages(
        sorted.slice(0, 8).map(([name, d]) => ({ name, subLabel: `${d.count} voucher(s)`, value: d.value }))
      ),
      tableTitle: 'Expense Category Breakdown',
      columns: [
        { key: 'category', label: 'Expense Category' },
        { key: 'count', label: 'Vouchers', align: 'right', isMono: true },
        { key: 'tax', label: 'GST (₹)', align: 'right', isCurrency: true },
        { key: 'total', label: 'Total Spend (₹)', align: 'right', isCurrency: true },
      ],
      rows: sorted.map(([cat, d]) => ({
        category: cat,
        count: d.count,
        tax: formatINR(d.tax),
        total: formatINR(d.value),
      })),
    };
  }

  if (module === 'ONLINE_ORDERS') {
    const hasOrdersTbl = schema.hasTable('online_store_orders');
    const codeExpr = schema.hasColumn('online_store_orders', 'order_code')
      ? 'order_code'
      : schema.hasColumn('online_store_orders', 'order_number')
        ? 'order_number'
        : "'ORD-' || order_id";
    const totalExpr = schema.hasColumn('online_store_orders', 'total_amount')
      ? 'total_amount'
      : schema.hasColumn('online_store_orders', 'grand_total')
        ? 'grand_total'
        : '0';
    const custNameExpr = schema.hasColumn('online_store_orders', 'customer_name') ? 'customer_name' : "'Online Customer'";
    const custPhoneExpr = schema.hasColumn('online_store_orders', 'customer_phone') ? 'customer_phone' : "''";
    const payModeExpr = schema.hasColumn('online_store_orders', 'payment_mode') ? 'payment_mode' : "'COD'";
    const sourceExpr = schema.hasColumn('online_store_orders', 'source') ? 'source' : "'STOREFRONT'";
    const statusClause =
      statusFilter && statusFilter !== 'ALL' ? ' AND UPPER(status) = UPPER(?)' : '';
    const params: any[] = [sDate, eDate];
    if (statusClause) params.push(statusFilter);

    const rows = hasOrdersTbl
      ? schema.safeAll<any>(
          `SELECT order_id, ${codeExpr} as order_code, ${custNameExpr} as customer_name,
                  ${custPhoneExpr} as customer_phone, ${payModeExpr} as payment_mode,
                  COALESCE(${totalExpr}, 0) as total_amount, status, ${sourceExpr} as source, created_at
           FROM online_store_orders
           WHERE DATE(SUBSTR(created_at, 1, 10)) BETWEEN DATE(?) AND DATE(?) ${statusClause}
           ORDER BY created_at DESC`,
          ...params
        )
      : [];

    const prevRow = hasOrdersTbl
      ? schema.safeGet<any>(
          `SELECT COALESCE(SUM(CASE WHEN UPPER(status) != 'CANCELLED' THEN COALESCE(${totalExpr}, 0) ELSE 0 END), 0.0) as prev_rev
           FROM online_store_orders
           WHERE DATE(SUBSTR(created_at, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          prevStart,
          prevEnd
        )
      : undefined;

    let revenue = 0;
    let activeOrders = 0;
    let fulfilledCount = 0;
    let pendingCount = 0;
    const byStatus = new Map<string, { count: number; value: number }>();

    for (const r of rows) {
      const st = String(r.status || 'PLACED').toUpperCase();
      const amt = Number(r.total_amount || 0);
      if (st !== 'CANCELLED') {
        revenue += amt;
        activeOrders += 1;
        addBucketPoint(bucketMap, isDaily, r.created_at, amt, 0, 1);
      }
      if (st === 'DELIVERED' || st === 'CONVERTED') fulfilledCount += 1;
      if (['PLACED', 'NEW', 'ACCEPTED', 'CONFIRMED', 'PACKED_DISPATCHED', 'DISPATCHED'].includes(st)) {
        pendingCount += 1;
      }
      const cur = byStatus.get(st) || { count: 0, value: 0 };
      cur.count += 1;
      cur.value += amt;
      byStatus.set(st, cur);
    }

    const fulfillmentRate = activeOrders > 0 ? round2((fulfilledCount / activeOrders) * 100) : 0;
    const aov = activeOrders > 0 ? revenue / activeOrders : 0;
    const growth = calcGrowth(revenue, Number(prevRow?.prev_rev || 0));

    return {
      module,
      title: 'Online Store Orders Analytics',
      subtitle: 'Website & WhatsApp storefront demand, fulfillment funnel, and customer orders breakdown',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        {
          label: 'Total Online Revenue',
          value: formatINR(revenue),
          subLabel: `${growth >= 0 ? '+' : ''}${growth}% vs prior period`,
          growthPercent: growth,
          tone: 'primary',
        },
        {
          label: 'Orders & Avg Order Value',
          value: formatNum(rows.length),
          subLabel: `Avg Order: ${formatINR(aov)}`,
          tone: 'violet',
        },
        {
          label: 'Fulfillment Rate',
          value: `${fulfillmentRate}%`,
          subLabel: `${fulfilledCount} Delivered / Billed`,
          tone: 'emerald',
        },
        {
          label: 'Pending Action Orders',
          value: formatNum(pendingCount),
          subLabel: 'Placed + Accepted + Dispatched',
          tone: 'amber',
        },
      ],
      trendTitle: 'Online Order Revenue Velocity',
      trendSeries: buckets,
      distributionTitle: 'Orders by Fulfillment Stage',
      distribution: buildPercentages(
        Array.from(byStatus.entries()).map(([st, d]) => ({
          name: st.replace(/_/g, ' '),
          subLabel: `${d.count} order(s)`,
          value: d.value || d.count,
        }))
      ),
      tableTitle: 'Recent Online Orders Breakdown',
      columns: [
        { key: 'code', label: 'Order #', isMono: true },
        { key: 'customer', label: 'Customer' },
        { key: 'status', label: 'Status' },
        { key: 'mode', label: 'Payment' },
        { key: 'amount', label: 'Order Total (₹)', align: 'right', isCurrency: true },
      ],
      rows: rows.slice(0, 20).map((r) => ({
        code: r.order_code,
        customer: `${r.customer_name}${r.customer_phone ? ` (${r.customer_phone})` : ''}`,
        status: String(r.status || 'PLACED').replace(/_/g, ' '),
        mode: r.payment_mode || 'COD',
        amount: formatINR(Number(r.total_amount || 0)),
      })),
    };
  }

  if (module === 'ONLINE_CATALOG') {
    const cat = itemCatJoin('i');
    const hasOsi = schema.hasTable('online_store_items');
    const osiJoin = hasOsi ? 'LEFT JOIN online_store_items osi ON i.item_id = osi.item_id' : '';
    const visibleExpr = hasOsi ? 'COALESCE(osi.is_visible, 0)' : '1';
    const saleCol = schema.hasColumn('kb_items', 'item_sale_unit_price') ? 'i.item_sale_unit_price' : '0';
    const priceExpr = hasOsi
      ? `COALESCE(osi.store_price_override, ${saleCol}, 0)`
      : `COALESCE(${saleCol}, 0)`;
    const stockCol = schema.hasColumn('kb_items', 'item_stock_quantity') ? 'COALESCE(i.item_stock_quantity, 0)' : '0';
    const itemActive = schema.activeClause('kb_items', 'item_is_active', 'i');
    const itemDel = schema.notDeleted('kb_items', 'i');

    const items = hasItemsTbl
      ? schema.safeAll<any>(
          `SELECT i.item_id, i.item_name, ${cat.selectExpr},
                  ${visibleExpr} as is_visible,
                  ${priceExpr} as store_price,
                  ${stockCol} as stock_qty
           FROM kb_items i
           ${osiJoin}
           ${cat.joinSql}
           WHERE 1=1 ${itemActive} ${itemDel}`
        )
      : [];

    const visibleItems = items.filter((i) => Number(i.is_visible) === 1);
    const hiddenCount = items.length - visibleItems.length;
    const totalValuation = visibleItems.reduce(
      (s, i) => s + Number(i.store_price || 0) * Math.max(0, Number(i.stock_qty || 0)),
      0
    );
    const avgPrice =
      visibleItems.length > 0
        ? visibleItems.reduce((s, i) => s + Number(i.store_price || 0), 0) / visibleItems.length
        : 0;

    const byCat = new Map<string, { count: number; value: number }>();
    for (const i of visibleItems) {
      const cat = String(i.category_name || 'General');
      const cur = byCat.get(cat) || { count: 0, value: 0 };
      cur.count += 1;
      cur.value += Number(i.store_price || 0) * Math.max(1, Number(i.stock_qty || 0));
      byCat.set(cat, cur);
    }
    const sortedCats = Array.from(byCat.entries()).sort((a, b) => b[1].value - a[1].value);

    return {
      module,
      title: 'Online Store Catalog Analytics',
      subtitle: 'Published SKU readiness, storefront pricing distribution, and stock coverage',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Published SKUs', value: formatNum(visibleItems.length), subLabel: `of ${items.length} active items`, tone: 'emerald' },
        { label: 'Hidden / Draft SKUs', value: formatNum(hiddenCount), subLabel: 'Not yet visible online', tone: 'slate' },
        { label: 'Avg Store Price', value: formatINR(avgPrice), subLabel: 'Across visible products', tone: 'primary' },
        { label: 'Catalog Retail Value', value: formatINR(totalValuation), subLabel: 'Published stock at store rate', tone: 'violet' },
      ],
      trendTitle: 'Category Value Comparison',
      trendSeries: sortedCats.slice(0, 10).map(([k, v]) => ({ key: k, label: k.slice(0, 14), value: round2(v.value), count: v.count })),
      distributionTitle: 'Published Catalog by Category',
      distribution: buildPercentages(sortedCats.slice(0, 8).map(([name, d]) => ({ name, subLabel: `${d.count} items`, value: d.value }))),
      tableTitle: 'Top Online Store Catalog Items',
      columns: [
        { key: 'item', label: 'Product Name' },
        { key: 'category', label: 'Category' },
        { key: 'stock', label: 'Stock Qty', align: 'right', isMono: true },
        { key: 'price', label: 'Store Price (₹)', align: 'right', isCurrency: true },
      ],
      rows: visibleItems.slice(0, 20).map((i) => ({
        item: i.item_name,
        category: i.category_name,
        stock: Number(i.stock_qty || 0),
        price: formatINR(Number(i.store_price || 0)),
      })),
    };
  }

  if (module === 'PARTIES' || module === 'RECEIVABLES' || module === 'PAYABLES') {
    const filterSql =
      module === 'RECEIVABLES'
        ? ' AND COALESCE(n.amount, 0) > 0.01'
        : module === 'PAYABLES'
          ? ' AND COALESCE(n.amount, 0) < -0.01'
          : '';
    const nameActive = schema.activeClause('kb_names', 'name_is_active', 'n');
    const nameDel = schema.notDeleted('kb_names', 'n');
    const txnDel = schema.notDeleted('kb_transactions', 't');
    const phoneExpr = schema.hasColumn('kb_names', 'phone_number') ? 'n.phone_number' : "''";

    const partiesBase = hasNamesTbl
      ? schema.safeAll<any>(
          `SELECT n.name_id, n.full_name, ${phoneExpr} as phone_number, COALESCE(n.name_type, 1) as name_type,
                  COALESCE(n.amount, 0.0) as balance
           FROM kb_names n
           WHERE 1=1 ${nameActive} ${nameDel} ${filterSql}`
        )
      : [];

    const periodAgg = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_name_id as name_id,
                  COALESCE(SUM(${txnTotalExpr('t')}), 0.0) as period_turnover,
                  COUNT(*) as period_txns
           FROM kb_transactions t
           WHERE t.txn_type IN (1, 101, 2)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDel}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           GROUP BY t.txn_name_id`,
          sDate,
          eDate
        )
      : [];
    const aggMap = new Map<number, { turnover: number; txns: number }>();
    for (const r of periodAgg) {
      aggMap.set(Number(r.name_id || 0), {
        turnover: Number(r.period_turnover || 0),
        txns: Number(r.period_txns || 0),
      });
    }
    const parties = partiesBase
      .map((p) => {
        const agg = aggMap.get(Number(p.name_id || 0));
        return {
          ...p,
          period_turnover: agg?.turnover || 0,
          period_txns: agg?.txns || 0,
        };
      })
      .sort(
        (a, b) =>
          Math.abs(Number(b.balance || 0)) - Math.abs(Number(a.balance || 0)) ||
          Number(b.period_turnover || 0) - Number(a.period_turnover || 0)
      );

    let totalRec = 0;
    let totalPay = 0;
    let totalTurnover = 0;
    for (const p of parties) {
      const bal = Number(p.balance || 0);
      if (bal > 0) totalRec += bal;
      else if (bal < 0) totalPay += Math.abs(bal);
      totalTurnover += Number(p.period_turnover || 0);
    }

    const title =
      module === 'RECEIVABLES'
        ? 'Customer Receivables Analytics'
        : module === 'PAYABLES'
          ? 'Supplier Payables Analytics'
          : 'Parties & Ledger Analytics';

    return {
      module,
      title,
      subtitle: 'Outstanding party balances, period billing volume, and ledger concentration',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Active Parties', value: formatNum(parties.length), subLabel: 'In selected view', tone: 'primary' },
        { label: 'Total Receivable', value: formatINR(totalRec), subLabel: 'To collect from customers', tone: 'emerald' },
        { label: 'Total Payable', value: formatINR(totalPay), subLabel: 'Owed to suppliers', tone: 'rose' },
        { label: 'Period Turnover', value: formatINR(totalTurnover), subLabel: 'Billed in date range', tone: 'violet' },
      ],
      trendTitle: 'Top Party Balance Distribution',
      trendSeries: parties.slice(0, 10).map((p) => ({
        key: String(p.name_id),
        label: String(p.full_name).slice(0, 14),
        value: round2(Math.abs(Number(p.balance || 0))),
        count: Number(p.period_txns || 0),
      })),
      distributionTitle: 'Party Exposure Share',
      distribution: buildPercentages(
        parties.slice(0, 8).map((p) => ({
          name: p.full_name,
          subLabel: Number(p.balance || 0) >= 0 ? 'Receivable' : 'Payable',
          value: Math.abs(Number(p.balance || 0)) || Number(p.period_turnover || 0),
        }))
      ),
      tableTitle: 'Top Parties Ledger Summary',
      columns: [
        { key: 'party', label: 'Party Name' },
        { key: 'phone', label: 'Phone', isMono: true },
        { key: 'txns', label: 'Period Bills', align: 'right', isMono: true },
        { key: 'turnover', label: 'Period Turnover (₹)', align: 'right', isCurrency: true },
        { key: 'balance', label: 'Net Balance (₹)', align: 'right', isCurrency: true },
      ],
      rows: parties.slice(0, 20).map((p) => ({
        party: p.full_name,
        phone: p.phone_number || '-',
        txns: Number(p.period_txns || 0),
        turnover: formatINR(Number(p.period_turnover || 0)),
        balance: formatINR(Number(p.balance || 0)),
        _drilldown: p.name_id ? { kind: 'party', id: Number(p.name_id) } : undefined,
      })),
    };
  }

  if (module === 'ITEMS' || module === 'LOW_STOCK' || (module as string) === 'STOCK_VALUE') {
    const cat = itemCatJoin('i');
    const hasStockQty = schema.hasColumn('kb_items', 'item_stock_quantity');
    const hasMinStock = schema.hasColumn('kb_items', 'item_min_stock_quantity');
    const hasPurchasePrice = schema.hasColumn('kb_items', 'item_purchase_unit_price');
    const hasSalePrice = schema.hasColumn('kb_items', 'item_sale_unit_price');
    const hasItemType = schema.hasColumn('kb_items', 'item_type');
    const itemActive = schema.activeClause('kb_items', 'item_is_active', 'i');
    const itemDel = schema.notDeleted('kb_items', 'i');

    const stockExpr = hasStockQty ? 'COALESCE(i.item_stock_quantity, 0)' : '0';
    const minStockExpr = hasMinStock ? 'COALESCE(i.item_min_stock_quantity, 0)' : '0';
    const purchaseExpr = hasPurchasePrice ? 'COALESCE(i.item_purchase_unit_price, 0)' : '0';
    const saleExpr = hasSalePrice ? 'COALESCE(i.item_sale_unit_price, 0)' : '0';

    // Always query ALL active items for accurate As-of-Now snapshot KPIs (Active SKUs, Closing Stock Value, Low Stock Alerts)
    const allItemsRaw = hasItemsTbl
      ? schema.safeAll<any>(
          `SELECT i.item_id, i.item_name, ${cat.selectExpr},
                  ${hasItemType ? 'COALESCE(i.item_type, 1)' : '1'} as item_type,
                  ${stockExpr} as stock_qty,
                  ${minStockExpr} as min_stock,
                  ${purchaseExpr} as purchase_price,
                  ${saleExpr} as sale_price
           FROM kb_items i
           ${cat.joinSql}
           WHERE 1=1 ${itemActive} ${itemDel}`
        )
      : [];

    // Negative stock (qty < 0) ALWAYS triggers low-stock alerts even when min_stock is 0 or NULL
    const isItemLowStock = (it: any) => {
      if (Number(it.item_type ?? 1) !== 1) return false;
      const qty = Number(it.stock_qty || 0);
      const minQ = Number(it.min_stock || 0);
      return qty < 0 || (minQ > 0 && qty <= minQ);
    };

    const baseItems = module === 'LOW_STOCK' ? allItemsRaw.filter(isItemLowStock) : allItemsRaw;

    const periodSalesMap = new Map<number, number>();
    if (
      hasLineitemsTbl &&
      hasTxnsTbl &&
      schema.hasColumn('kb_lineitems', 'item_id') &&
      schema.hasColumn('kb_lineitems', 'lineitem_txn_id')
    ) {
      const lineDel = schema.notDeleted('kb_lineitems', 'l');
      const txnDel = schema.notDeleted('kb_transactions', 't');
      const salesRows = schema.safeAll<any>(
        `SELECT l.item_id, COALESCE(SUM(l.total_amount), 0.0) as period_sales
         FROM kb_lineitems l
         JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
         WHERE t.txn_type IN (1, 101)
           AND COALESCE(t.txn_status, 1) != 4
           ${txnDel}
           ${lineDel}
           AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         GROUP BY l.item_id`,
        sDate,
        eDate
      );
      for (const sr of salesRows) {
        periodSalesMap.set(Number(sr.item_id || 0), Number(sr.period_sales || 0));
      }
    }

    const items = baseItems
      .map((it) => ({
        ...it,
        period_sales: periodSalesMap.get(Number(it.item_id || 0)) || 0,
      }))
      .sort(
        (a, b) =>
          Number(b.period_sales || 0) - Number(a.period_sales || 0) ||
          Number(b.stock_qty || 0) * Number(b.purchase_price || 0) -
            Number(a.stock_qty || 0) * Number(a.purchase_price || 0)
      );

    let stockVal = 0;
    let lowCount = 0;
    let totalSales = 0;
    const byCat = new Map<string, number>();

    // Snapshot KPIs across all active physical items (As of Now — independent of date filter)
    for (const it of allItemsRaw) {
      if (Number(it.item_type ?? 1) === 1) {
        const val = Math.max(0, Number(it.stock_qty || 0)) * Number(it.purchase_price || 0);
        stockVal += val;
        if (isItemLowStock(it)) {
          lowCount += 1;
        }
        const catName = String(it.category_name || 'General');
        byCat.set(catName, (byCat.get(catName) || 0) + val);
      }
      totalSales += periodSalesMap.get(Number(it.item_id || 0)) || 0;
    }
    const sortedCats = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]);

    return {
      module,
      title:
        module === 'LOW_STOCK'
          ? 'Low Stock & Reorder Analytics'
          : (module as string) === 'STOCK_VALUE'
            ? 'Closing Stock Valuation Analytics'
            : 'Items & Inventory Analytics',
      subtitle: 'Closing stock cost valuation (As of Now), category split, reorder & negative-stock alerts, and period sales',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Active SKUs', value: formatNum(allItemsRaw.length), subLabel: 'As of Now • Tracked items', tone: 'primary' },
        { label: 'Closing Stock Value', value: formatINR(stockVal), subLabel: 'As of Now • At purchase cost', tone: 'emerald' },
        { label: 'Low Stock Alerts', value: formatNum(lowCount), subLabel: 'Negative or at/below min stock', tone: 'amber' },
        { label: 'Period Item Sales', value: formatINR(totalSales), subLabel: 'Selected date window', tone: 'violet' },
      ],
      trendTitle: 'Top Items by Stock Value / Turnover',
      trendSeries: items.slice(0, 10).map((i) => ({
        key: String(i.item_id),
        label: String(i.item_name).slice(0, 14),
        value: round2(Number(i.period_sales || 0) || Math.max(0, Number(i.stock_qty || 0)) * Number(i.purchase_price || 0)),
      })),
      distributionTitle: 'Stock Valuation by Category',
      distribution: buildPercentages(sortedCats.slice(0, 8).map(([name, val]) => ({ name, value: val }))),
      tableTitle:
        module === 'LOW_STOCK'
          ? 'Low Stock & Negative Stock Items'
          : 'Inventory Valuation & Sales Breakdown',
      columns: [
        { key: 'item', label: 'Item Name' },
        { key: 'category', label: 'Category' },
        { key: 'stock', label: 'Stock Qty', align: 'right', isMono: true },
        { key: 'stockVal', label: 'Stock Value (₹)', align: 'right', isCurrency: true },
        { key: 'sales', label: 'Period Sales (₹)', align: 'right', isCurrency: true },
      ],
      rows: items.slice(0, 50).map((i) => ({
        item: i.item_name,
        category: i.category_name,
        stock: Number(i.stock_qty || 0),
        stockVal: formatINR(Math.max(0, Number(i.stock_qty || 0)) * Number(i.purchase_price || 0)),
        sales: formatINR(Number(i.period_sales || 0)),
        _drilldown: i.item_id ? { kind: 'item', id: Number(i.item_id) } : undefined,
      })),
    };
  }

  if (module === 'WAREHOUSES') {
    const hasStoresTbl = schema.hasTable('stores');
    const hasStoreStockTbl = schema.hasTable('store_stock');
    const hasTransfersTbl = schema.hasTable('store_transfers');
    const storeActive = schema.activeClause('stores', 'is_active', 's');
    const storeDel = schema.notDeleted('stores', 's');
    const stockJoin = hasStoreStockTbl ? 'LEFT JOIN store_stock ss ON s.store_id = ss.store_id' : '';
    const itemJoin = hasItemsTbl && hasStoreStockTbl ? 'LEFT JOIN kb_items i ON ss.item_id = i.item_id' : '';
    const qtyExpr = hasStoreStockTbl ? 'COALESCE(SUM(ss.quantity), 0.0)' : '0.0';
    const skuExpr = hasStoreStockTbl ? 'COUNT(DISTINCT CASE WHEN ss.quantity > 0 THEN ss.item_id END)' : '0';
    const valExpr =
      hasStoreStockTbl && hasItemsTbl && schema.hasColumn('kb_items', 'item_purchase_unit_price')
        ? 'COALESCE(SUM(ss.quantity * COALESCE(i.item_purchase_unit_price, 0)), 0.0)'
        : '0.0';

    const stores = hasStoresTbl
      ? schema.safeAll<any>(
          `SELECT s.store_id, s.store_name, s.store_code,
                  ${qtyExpr} as total_qty,
                  ${skuExpr} as active_skus,
                  ${valExpr} as stock_val
           FROM stores s
           ${stockJoin}
           ${itemJoin}
           WHERE 1=1 ${storeActive} ${storeDel}
           GROUP BY s.store_id
           ORDER BY stock_val DESC`
        )
      : [];

    const transferDel = schema.notDeleted('store_transfers');
    const transfersCount = hasTransfersTbl
      ? Number(
          schema.safeGet<any>(
            `SELECT COUNT(*) as cnt FROM store_transfers WHERE 1=1 ${transferDel} AND DATE(SUBSTR(transfer_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
            sDate,
            eDate
          )?.cnt || 0
        )
      : 0;

    const totalVal = stores.reduce((s, r) => s + Number(r.stock_val || 0), 0);
    const totalUnits = stores.reduce((s, r) => s + Number(r.total_qty || 0), 0);

    return {
      module,
      title: 'Godowns & Warehouses Analytics',
      subtitle: 'Multi-store stock distribution, godown valuation, and inter-warehouse transfers',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Active Godowns', value: formatNum(stores.length), subLabel: 'Configured locations', tone: 'primary' },
        { label: 'Combined Valuation', value: formatINR(totalVal), subLabel: 'Across all warehouses', tone: 'emerald' },
        { label: 'Total Units Held', value: formatNum(round2(totalUnits)), subLabel: 'All SKUs combined', tone: 'violet' },
        { label: 'Period Transfers', value: formatNum(transfersCount), subLabel: 'Stock transfers logged', tone: 'amber' },
      ],
      trendTitle: 'Valuation by Warehouse',
      trendSeries: stores.map((s) => ({
        key: String(s.store_id),
        label: String(s.store_name).slice(0, 14),
        value: round2(Number(s.stock_val || 0)),
        count: Number(s.active_skus || 0),
      })),
      distributionTitle: 'Warehouse Stock Share',
      distribution: buildPercentages(stores.map((s) => ({ name: s.store_name, subLabel: `${s.active_skus} SKUs`, value: Number(s.stock_val || 0) }))),
      tableTitle: 'Warehouse Valuation Breakdown',
      columns: [
        { key: 'store', label: 'Warehouse / Godown' },
        { key: 'code', label: 'Code', isMono: true },
        { key: 'skus', label: 'Active SKUs', align: 'right', isMono: true },
        { key: 'qty', label: 'Total Qty', align: 'right', isMono: true },
        { key: 'value', label: 'Valuation (₹)', align: 'right', isCurrency: true },
      ],
      rows: stores.map((s) => ({
        store: s.store_name,
        code: s.store_code,
        skus: Number(s.active_skus || 0),
        qty: round2(Number(s.total_qty || 0)),
        value: formatINR(Number(s.stock_val || 0)),
      })),
    };
  }

  if (module === 'BATCH_SERIAL') {
    const hasBatches = schema.hasTable('kb_item_batches');
    const batchActive = schema.activeClause('kb_item_batches', 'is_active', 'b');
    const batchDel = schema.notDeleted('kb_item_batches', 'b');
    const batches = hasBatches
      ? schema.safeAll<any>(
          `SELECT b.batch_id, b.batch_number, ${hasItemsTbl ? "COALESCE(i.item_name, 'Item')" : "'Item'"} as item_name,
                  b.expiry_date, b.available_qty, b.purchase_price
           FROM kb_item_batches b
           ${hasItemsTbl ? 'LEFT JOIN kb_items i ON b.item_id = i.item_id' : ''}
           WHERE 1=1 ${batchActive} ${batchDel}
           ORDER BY COALESCE(b.expiry_date, '9999-12-31') ASC`
        )
      : [];

    const today = todayLocalYMD();
    const soonDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    let expiredCount = 0;
    let expiringSoonCount = 0;
    let batchVal = 0;
    for (const b of batches) {
      batchVal += Math.max(0, Number(b.available_qty || 0)) * Number(b.purchase_price || 0);
      if (b.expiry_date) {
        if (b.expiry_date < today) expiredCount += 1;
        else if (b.expiry_date <= soonDate) expiringSoonCount += 1;
      }
    }

    return {
      module,
      title: 'Batch, Expiry & Serial Analytics',
      subtitle: 'Active batch valuation, shelf-life alerts, and expiry risk distribution',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Active Batches', value: formatNum(batches.length), subLabel: 'Tracked inventory lots', tone: 'primary' },
        { label: 'Batch Stock Value', value: formatINR(batchVal), subLabel: 'At purchase rate', tone: 'emerald' },
        { label: 'Expiring ≤30 Days', value: formatNum(expiringSoonCount), subLabel: 'Action required soon', tone: 'amber' },
        { label: 'Expired Batches', value: formatNum(expiredCount), subLabel: 'Past expiry date', tone: 'rose' },
      ],
      trendTitle: 'Top Batches by Value',
      trendSeries: batches.slice(0, 10).map((b) => ({
        key: String(b.batch_id),
        label: String(b.batch_number).slice(0, 14),
        value: round2(Math.max(0, Number(b.available_qty || 0)) * Number(b.purchase_price || 0)),
      })),
      distributionTitle: 'Shelf Status Mix',
      distribution: buildPercentages([
        { name: 'Healthy Shelf Life', value: Math.max(0, batches.length - expiredCount - expiringSoonCount) },
        { name: 'Expiring ≤30 Days', value: expiringSoonCount },
        { name: 'Expired', value: expiredCount },
      ]),
      tableTitle: 'Batch Stock & Expiry Breakdown',
      columns: [
        { key: 'batch', label: 'Batch #', isMono: true },
        { key: 'item', label: 'Item' },
        { key: 'expiry', label: 'Expiry Date', isMono: true },
        { key: 'qty', label: 'Available Qty', align: 'right', isMono: true },
        { key: 'value', label: 'Value (₹)', align: 'right', isCurrency: true },
      ],
      rows: batches.slice(0, 20).map((b) => ({
        batch: b.batch_number,
        item: b.item_name,
        expiry: b.expiry_date || 'N/A',
        qty: round2(Number(b.available_qty || 0)),
        value: formatINR(Math.max(0, Number(b.available_qty || 0)) * Number(b.purchase_price || 0)),
      })),
    };
  }

  if (module === 'MANUFACTURING') {
    const hasMfg = schema.hasTable('manufacturing_orders');
    const hasBoms = schema.hasTable('item_bom_headers');
    const orders = hasMfg
      ? schema.safeAll<any>(
          `SELECT m.mfg_id, m.mfg_number, m.mfg_date, m.produced_qty, m.total_production_cost, m.unit_cost,
                  ${hasItemsTbl ? "COALESCE(i.item_name, '-')" : "'-'"} as item_name
           FROM manufacturing_orders m
           ${hasItemsTbl ? 'LEFT JOIN kb_items i ON m.finished_item_id = i.item_id' : ''}
           WHERE DATE(SUBSTR(m.mfg_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY m.mfg_date DESC`,
          sDate,
          eDate
        )
      : [];
    const bomsCount = hasBoms
      ? Number(
          schema.safeGet<any>(
            `SELECT COUNT(*) as cnt FROM item_bom_headers WHERE 1=1 ${schema.activeClause('item_bom_headers', 'is_active')}`
          )?.cnt || 0
        )
      : 0;
    let totalCost = 0;
    let totalQty = 0;
    for (const o of orders) {
      totalCost += Number(o.total_production_cost || 0);
      totalQty += Number(o.produced_qty || 0);
      addBucketPoint(bucketMap, isDaily, o.mfg_date, Number(o.total_production_cost || 0), 0, 1);
    }

    return {
      module,
      title: 'Manufacturing & BOM Analytics',
      subtitle: 'Production batches, raw material cost absorption, and output velocity',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Production Cost', value: formatINR(totalCost), subLabel: 'Period batch cost', tone: 'primary' },
        { label: 'Units Produced', value: formatNum(round2(totalQty)), subLabel: 'Finished goods output', tone: 'emerald' },
        { label: 'Mfg Runs', value: formatNum(orders.length), subLabel: 'Completed batches', tone: 'violet' },
        { label: 'Active BOMs', value: formatNum(bomsCount), subLabel: 'Configured recipes', tone: 'amber' },
      ],
      trendTitle: 'Production Cost Trend',
      trendSeries: buckets,
      distributionTitle: 'Output Cost by Product',
      distribution: buildPercentages(
        orders.slice(0, 8).map((o) => ({
          name: o.item_name || o.mfg_number,
          value: Number(o.total_production_cost || 0),
        }))
      ),
      tableTitle: 'Recent Production Batches',
      columns: [
        { key: 'mfgNo', label: 'Mfg #', isMono: true },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'item', label: 'Finished Item' },
        { key: 'qty', label: 'Produced Qty', align: 'right', isMono: true },
        { key: 'cost', label: 'Total Cost (₹)', align: 'right', isCurrency: true },
      ],
      rows: orders.slice(0, 20).map((o) => ({
        mfgNo: o.mfg_number,
        date: o.mfg_date,
        item: o.item_name || '-',
        qty: round2(Number(o.produced_qty || 0)),
        cost: formatINR(Number(o.total_production_cost || 0)),
      })),
    };
  }

  if (module === 'BANKING' || module === 'CASH_IN_HAND') {
    const isCashOnly = module === 'CASH_IN_HAND';
    const hasBankTbl = schema.hasTable('kb_bank_accounts');
    const hasTxnBankCol = schema.hasColumn('kb_transactions', 'bank_account_id');
    const bankClause = !hasTxnBankCol
      ? isCashOnly
        ? '1=1'
        : '1=0'
      : isCashOnly
        ? 'COALESCE(t.bank_account_id, 1) = 1'
        : 'COALESCE(t.bank_account_id, 1) != 1';
    const bankActive = schema.activeClause('kb_bank_accounts', 'is_active');
    const bankDel = schema.notDeleted('kb_bank_accounts');
    const txnDel = schema.notDeleted('kb_transactions', 't');

    const accounts = hasBankTbl
      ? schema.safeAll<any>(
          `SELECT account_id, account_display_name, bank_name, current_balance
           FROM kb_bank_accounts
           WHERE 1=1 ${bankActive} ${bankDel} ${isCashOnly ? 'AND account_id = 1' : 'AND account_id != 1'}
           ORDER BY current_balance DESC`
        )
      : [];

    const bankJoin = hasBankTbl && hasTxnBankCol ? 'LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id' : '';
    const accNameExpr = hasBankTbl && hasTxnBankCol ? "COALESCE(b.account_display_name, 'Cash-in-Hand')" : "'Cash-in-Hand'";
    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_date, t.txn_type, t.txn_ref_number_char, t.txn_cash_amount, ${txnTotalCol('t')} as txn_total_amount,
                  ${accNameExpr} as account_name
           FROM kb_transactions t
           ${bankJoin}
           WHERE ${bankClause} AND COALESCE(t.txn_status, 1) != 4 ${txnDel}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    let inflows = 0;
    let outflows = 0;
    for (const t of txns) {
      const amt = Number(t.txn_cash_amount || t.txn_total_amount || 0);
      const isInflow = [1, 101, 3, 23].includes(Number(t.txn_type));
      if (isInflow) {
        inflows += amt;
        addBucketPoint(bucketMap, isDaily, t.txn_date, amt, 0, 1);
      } else {
        outflows += amt;
        addBucketPoint(bucketMap, isDaily, t.txn_date, 0, amt, 1);
      }
    }
    const closingBal = accounts.reduce((s, a) => s + Number(a.current_balance || 0), 0);

    return {
      module,
      title: isCashOnly ? 'Cash-in-Hand Register Analytics' : 'Bank Accounts & Liquidity Analytics',
      subtitle: 'Live liquidity balance, period inflows vs outflows, and account distribution',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: isCashOnly ? 'Live Cash Balance' : 'Total Bank Balance', value: formatINR(closingBal), subLabel: `${accounts.length} active account(s)`, tone: 'primary' },
        { label: 'Period Inflows', value: formatINR(inflows), subLabel: 'Receipts & cash sales', tone: 'emerald' },
        { label: 'Period Outflows', value: formatINR(outflows), subLabel: 'Payments & expenses', tone: 'rose' },
        { label: 'Net Period Cashflow', value: formatINR(inflows - outflows), subLabel: `${txns.length} ledger movement(s)`, tone: 'violet' },
      ],
      trendTitle: 'Inflows vs Outflows Velocity',
      trendSeries: buckets,
      distributionTitle: isCashOnly ? 'Inflow vs Outflow Split' : 'Balance by Bank Account',
      distribution: isCashOnly
        ? buildPercentages([
            { name: 'Cash Inflows', value: inflows },
            { name: 'Cash Outflows', value: outflows },
          ])
        : buildPercentages(accounts.map((a) => ({ name: a.account_display_name, subLabel: a.bank_name, value: Math.max(0, Number(a.current_balance || 0)) }))),
      tableTitle: isCashOnly ? 'Recent Cash Register Movements' : 'Bank Accounts Summary',
      columns: isCashOnly
        ? [
            { key: 'date', label: 'Date', isMono: true },
            { key: 'ref', label: 'Voucher #', isMono: true },
            { key: 'direction', label: 'Flow' },
            { key: 'amount', label: 'Amount (₹)', align: 'right', isCurrency: true },
          ]
        : [
            { key: 'account', label: 'Account Name' },
            { key: 'bank', label: 'Bank' },
            { key: 'balance', label: 'Closing Balance (₹)', align: 'right', isCurrency: true },
          ],
      rows: isCashOnly
        ? txns.slice(0, 20).map((t) => ({
            date: t.txn_date,
            ref: t.txn_ref_number_char || `TXN-${t.txn_id}`,
            direction: [1, 101, 3, 23].includes(Number(t.txn_type)) ? 'INFLOW' : 'OUTFLOW',
            amount: formatINR(Number(t.txn_cash_amount || t.txn_total_amount || 0)),
          }))
        : accounts.map((a) => ({
            account: a.account_display_name,
            bank: a.bank_name || '-',
            balance: formatINR(Number(a.current_balance || 0)),
          })),
    };
  }

  if (module === 'CHEQUES') {
    const hasCheques = schema.hasTable('kb_cheque_register');
    const chequeDel = schema.notDeleted('kb_cheque_register', 'c');
    const rows = hasCheques
      ? schema.safeAll<any>(
          `SELECT c.*, ${hasNamesTbl ? "COALESCE(n.full_name, 'Party')" : "'Party'"} as party_name
           FROM kb_cheque_register c
           ${hasNamesTbl ? 'LEFT JOIN kb_names n ON c.party_id = n.name_id' : ''}
           WHERE 1=1 ${chequeDel}
             AND DATE(SUBSTR(c.cheque_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY c.cheque_date DESC`,
          sDate,
          eDate
        )
      : [];
    let cleared = 0;
    let pending = 0;
    let bounced = 0;
    for (const r of rows) {
      const amt = Number(r.amount || 0);
      addBucketPoint(bucketMap, isDaily, r.cheque_date, amt, 0, 1);
      if (Number(r.status) === 3) cleared += amt;
      else if (Number(r.status) === 4) bounced += amt;
      else pending += amt;
    }

    return {
      module,
      title: 'Cheques & PDC Settlement Analytics',
      subtitle: 'Pending post-dated cheques, cleared realizations, and bounce monitoring',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Total Cheque Volume', value: formatINR(cleared + pending + bounced), subLabel: `${rows.length} instrument(s)`, tone: 'primary' },
        { label: 'Cleared Value', value: formatINR(cleared), subLabel: 'Successfully realized', tone: 'emerald' },
        { label: 'Pending / Deposited', value: formatINR(pending), subLabel: 'Awaiting clearing', tone: 'amber' },
        { label: 'Bounced Value', value: formatINR(bounced), subLabel: 'Requires follow-up', tone: 'rose' },
      ],
      trendTitle: 'Cheque Volume by Maturity Date',
      trendSeries: buckets,
      distributionTitle: 'Cheque Status Share',
      distribution: buildPercentages([
        { name: 'Cleared', value: cleared },
        { name: 'Pending', value: pending },
        { name: 'Bounced', value: bounced },
      ]),
      tableTitle: 'Cheque Register Breakdown',
      columns: [
        { key: 'chequeNo', label: 'Cheque #', isMono: true },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'party', label: 'Party' },
        { key: 'dir', label: 'Direction' },
        { key: 'amount', label: 'Amount (₹)', align: 'right', isCurrency: true },
      ],
      rows: rows.slice(0, 20).map((r) => ({
        chequeNo: r.cheque_number,
        date: r.cheque_date,
        party: r.party_name,
        dir: r.direction,
        amount: formatINR(Number(r.amount || 0)),
      })),
    };
  }

  if (module === 'LOANS') {
    const hasLoans = schema.hasTable('kb_loans');
    const hasLoanTxns = schema.hasTable('kb_loan_transactions');
    const loanDel = schema.notDeleted('kb_loans');
    const loanTxnDel = schema.notDeleted('kb_loan_transactions');
    const loans = hasLoans
      ? schema.safeAll<any>(`SELECT * FROM kb_loans WHERE 1=1 ${loanDel} ORDER BY current_balance DESC`)
      : [];
    const txns = hasLoanTxns
      ? schema.safeAll<any>(
          `SELECT * FROM kb_loan_transactions WHERE 1=1 ${loanTxnDel} AND DATE(SUBSTR(payment_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) ORDER BY payment_date DESC`,
          sDate,
          eDate
        )
      : [];
    let totalBal = 0;
    let totalPrincipal = 0;
    let periodInterest = 0;
    for (const l of loans) {
      totalBal += Number(l.current_balance || 0);
      totalPrincipal += Number(l.principal_amount || 0);
    }
    for (const t of txns) {
      const p = Number(t.principal_paid || 0);
      const intr = Number(t.interest_paid || 0);
      periodInterest += intr;
      addBucketPoint(bucketMap, isDaily, t.payment_date, p + intr, intr, 1);
    }

    return {
      module,
      title: 'Loan Accounts & EMI Analytics',
      subtitle: 'Outstanding loan liabilities, principal repayments, and interest burden',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Outstanding Loan Balance', value: formatINR(totalBal), subLabel: `${loans.length} loan facility(s)`, tone: 'rose' },
        { label: 'Sanctioned Principal', value: formatINR(totalPrincipal), subLabel: 'Original principal sum', tone: 'primary' },
        { label: 'Period Interest Paid', value: formatINR(periodInterest), subLabel: `${txns.length} EMI entries`, tone: 'amber' },
        { label: 'Repayment Progress', value: `${totalPrincipal > 0 ? round2(((totalPrincipal - totalBal) / totalPrincipal) * 100) : 0}%`, subLabel: 'Principal amortized', tone: 'emerald' },
      ],
      trendTitle: 'EMI & Interest Repayment Trend',
      trendSeries: buckets,
      distributionTitle: 'Balance by Loan Account',
      distribution: buildPercentages(loans.map((l) => ({ name: l.account_name, subLabel: l.lender_borrower_name, value: Number(l.current_balance || 0) }))),
      tableTitle: 'Loan Portfolio Summary',
      columns: [
        { key: 'account', label: 'Loan Account' },
        { key: 'lender', label: 'Lender / Party' },
        { key: 'rate', label: 'Rate (%)', align: 'right', isMono: true },
        { key: 'balance', label: 'Outstanding (₹)', align: 'right', isCurrency: true },
      ],
      rows: loans.map((l) => ({
        account: l.account_name,
        lender: l.lender_borrower_name,
        rate: `${Number(l.interest_rate || 0)}%`,
        balance: formatINR(Number(l.current_balance || 0)),
      })),
    };
  }

  if (module === 'FIXED_ASSETS') {
    const hasAssets = schema.hasTable('kb_fixed_assets');
    const assetDel = schema.notDeleted('kb_fixed_assets');
    const assets = hasAssets
      ? schema.safeAll<any>(`SELECT * FROM kb_fixed_assets WHERE 1=1 ${assetDel} ORDER BY current_value DESC`)
      : [];
    const cost = assets.reduce((s, a) => s + Number(a.purchase_cost || 0), 0);
    const book = assets.reduce((s, a) => s + Number(a.current_value || 0), 0);
    const dep = Math.max(0, cost - book);

    return {
      module,
      title: 'Fixed Assets & Depreciation Analytics',
      subtitle: 'Capitalized gross block, accumulated depreciation, and net book value',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Asset Register Count', value: formatNum(assets.length), subLabel: 'Capitalized assets', tone: 'primary' },
        { label: 'Gross Purchase Cost', value: formatINR(cost), subLabel: 'Historical cost basis', tone: 'violet' },
        { label: 'Net Book Value', value: formatINR(book), subLabel: 'Written-down value', tone: 'emerald' },
        { label: 'Total Depreciation', value: formatINR(dep), subLabel: 'Cumulative reduction', tone: 'amber' },
      ],
      trendTitle: 'Book Value by Asset',
      trendSeries: assets.slice(0, 10).map((a) => ({ key: String(a.asset_id), label: String(a.asset_name).slice(0, 14), value: round2(Number(a.current_value || 0)) })),
      distributionTitle: 'Asset Portfolio Allocation',
      distribution: buildPercentages(assets.slice(0, 8).map((a) => ({ name: a.asset_name, subLabel: a.depreciation_method, value: Number(a.current_value || 0) }))),
      tableTitle: 'Fixed Assets Register',
      columns: [
        { key: 'asset', label: 'Asset Name' },
        { key: 'method', label: 'Method' },
        { key: 'cost', label: 'Purchase Cost (₹)', align: 'right', isCurrency: true },
        { key: 'book', label: 'Book Value (₹)', align: 'right', isCurrency: true },
      ],
      rows: assets.map((a) => ({
        asset: a.asset_name,
        method: `${a.depreciation_method || 'SLM'} (${a.depreciation_rate || 0}%)`,
        cost: formatINR(Number(a.purchase_cost || 0)),
        book: formatINR(Number(a.current_value || 0)),
      })),
    };
  }

  if (module === 'ACCOUNTING') {
    const hasJe = schema.hasTable('journal_entries');
    const hasJl = schema.hasTable('journal_entry_lines');
    const hasCoa = schema.hasTable('chart_of_accounts');
    const jeDel = schema.notDeleted('journal_entries', 'je');
    const jlDel = schema.notDeleted('journal_entry_lines', 'jl');
    const entries = hasJe
      ? schema.safeAll<any>(
          `SELECT je.entry_id, je.entry_number, je.entry_date, je.notes,
                  ${hasJl ? 'COALESCE(SUM(jl.debit_amount), 0.0)' : '0.0'} as total_debit,
                  ${hasJl ? 'COALESCE(SUM(jl.credit_amount), 0.0)' : '0.0'} as total_credit
           FROM journal_entries je
           ${hasJl ? `LEFT JOIN journal_entry_lines jl ON je.entry_id = jl.entry_id ${jlDel}` : ''}
           WHERE 1=1 ${jeDel}
             AND DATE(SUBSTR(je.entry_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           GROUP BY je.entry_id
           ORDER BY je.entry_date DESC`,
          sDate,
          eDate
        )
      : [];

    const topLedgers =
      hasJe && hasJl && hasCoa
        ? schema.safeAll<any>(
            `SELECT ca.account_name, ca.account_type,
                    COALESCE(SUM(jl.debit_amount), 0.0) as dr,
                    COALESCE(SUM(jl.credit_amount), 0.0) as cr
             FROM journal_entry_lines jl
             JOIN journal_entries je ON jl.entry_id = je.entry_id
             JOIN chart_of_accounts ca ON jl.account_id = ca.account_id
             WHERE 1=1 ${jeDel} ${jlDel}
               AND DATE(SUBSTR(je.entry_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
             GROUP BY ca.account_id
             ORDER BY (dr + cr) DESC
             LIMIT 12`,
            sDate,
            eDate
          )
        : [];

    let totalDr = 0;
    let totalCr = 0;
    for (const e of entries) {
      totalDr += Number(e.total_debit || 0);
      totalCr += Number(e.total_credit || 0);
      addBucketPoint(bucketMap, isDaily, e.entry_date, Number(e.total_debit || 0), Number(e.total_credit || 0), 1);
    }

    return {
      module,
      title: 'Accounting & General Ledger Analytics',
      subtitle: 'Double-entry journal throughput, debit/credit equilibrium, and active chart of accounts',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Journal Vouchers', value: formatNum(entries.length), subLabel: 'Posted in date range', tone: 'primary' },
        { label: 'Total Debits (Dr)', value: formatINR(totalDr), subLabel: 'Period debit sum', tone: 'emerald' },
        { label: 'Total Credits (Cr)', value: formatINR(totalCr), subLabel: 'Period credit sum', tone: 'violet' },
        { label: 'Trial Variance', value: formatINR(Math.abs(totalDr - totalCr)), subLabel: Math.abs(totalDr - totalCr) < 0.01 ? 'Books Balanced' : 'Check Variance', tone: 'slate' },
      ],
      trendTitle: 'Daily / Monthly Journal Throughput',
      trendSeries: buckets,
      distributionTitle: 'Most Active Ledger Accounts',
      distribution: buildPercentages(topLedgers.slice(0, 8).map((l) => ({ name: l.account_name, subLabel: l.account_type, value: Number(l.dr || 0) + Number(l.cr || 0) }))),
      tableTitle: 'Top Active Ledger Accounts',
      columns: [
        { key: 'account', label: 'Account Name' },
        { key: 'type', label: 'Type' },
        { key: 'debit', label: 'Debits (₹)', align: 'right', isCurrency: true },
        { key: 'credit', label: 'Credits (₹)', align: 'right', isCurrency: true },
      ],
      rows: topLedgers.map((l) => ({
        account: l.account_name,
        type: l.account_type,
        debit: formatINR(Number(l.dr || 0)),
        credit: formatINR(Number(l.cr || 0)),
      })),
    };
  }

  if (module === 'COMPANY_REVENUE') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const txnDelPlain = schema.notDeleted('kb_transactions');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const partyExpr = hasNamesTbl
      ? "COALESCE(n.full_name, CASE WHEN t.txn_type = 101 THEN 'POS Walk-in' ELSE 'Direct Customer' END)"
      : "CASE WHEN t.txn_type = 101 THEN 'POS Walk-in' ELSE 'Direct Customer' END";
    const taxExpr = schema.hasColumn('kb_transactions', 'txn_tax_amount') ? 'COALESCE(t.txn_tax_amount, 0)' : '0';

    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                  ${txnTotalExpr('t')} AS total_amt,
                  COALESCE(t.txn_cash_amount, 0) AS cash_amt,
                  COALESCE(t.txn_balance_amount, 0) AS bal_amt,
                  ${taxExpr} AS tax_amt,
                  ${partyExpr} AS party_name
           FROM kb_transactions t
           ${nameJoin}
           WHERE t.txn_type IN (1, 101)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    const prevRow = hasTxnsTbl
      ? schema.safeGet<any>(
          `SELECT COALESCE(SUM(${txnTotalExpr()}), 0.0) as prev_total
           FROM kb_transactions
           WHERE txn_type IN (1, 101) AND COALESCE(txn_status, 1) != 4 ${txnDelPlain}
             AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          prevStart,
          prevEnd
        )
      : undefined;

    let totalRev = 0;
    let totalCash = 0;
    let invRev = 0;
    let posRev = 0;
    const byParty = new Map<string, number>();

    for (const r of txns) {
      const amt = Number(r.total_amt || 0);
      const cash = Number(r.cash_amt || 0);
      totalRev += amt;
      totalCash += cash;
      if (r.txn_type === 101) posRev += amt;
      else invRev += amt;
      addBucketPoint(bucketMap, isDaily, r.txn_date, amt, cash, 1);
      const pName = String(r.party_name || 'Customer');
      byParty.set(pName, (byParty.get(pName) || 0) + amt);
    }
    const growth = calcGrowth(totalRev, Number(prevRow?.prev_total || 0));
    const aov = txns.length > 0 ? totalRev / txns.length : 0;
    const sortedParties = Array.from(byParty.entries()).sort((a, b) => b[1] - a[1]);

    return {
      module,
      title: 'Gross Sales & POS Revenue Analytics',
      subtitle: 'Combined Sale Invoice + POS Terminal billing velocity, collections, and top customer contribution',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Gross Revenue', value: formatINR(totalRev), subLabel: `${growth >= 0 ? '+' : ''}${growth}% vs prior period`, growthPercent: growth, tone: 'primary' },
        { label: 'Collected Inflow', value: formatINR(totalCash), subLabel: totalRev > 0 ? `${round2((totalCash / totalRev) * 100)}% collected` : 'No sales yet', tone: 'emerald' },
        { label: 'POS vs Tax Invoices', value: formatINR(invRev), subLabel: `POS Counter: ${formatINR(posRev)}`, tone: 'violet' },
        { label: 'Bills & Avg Order', value: formatNum(txns.length), subLabel: `AOV: ${formatINR(aov)}`, tone: 'amber' },
      ],
      trendTitle: 'Daily / Monthly Gross Revenue Trend',
      trendSeries: buckets,
      distributionTitle: 'Revenue Share by Top Customers',
      distribution: buildPercentages(sortedParties.slice(0, 8).map(([name, val]) => ({ name, value: val }))),
      tableTitle: 'Revenue Vouchers Register (Sales + POS)',
      columns: [
        { key: 'ref', label: 'Voucher #', isMono: true },
        { key: 'channel', label: 'Channel' },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'party', label: 'Customer / Ledger' },
        { key: 'tax', label: 'GST (₹)', align: 'right', isCurrency: true },
        { key: 'total', label: 'Total (₹)', align: 'right', isCurrency: true },
      ],
      rows: txns.slice(0, 35).map((r) => ({
        ref: r.txn_ref_number_char || `#${r.txn_id}`,
        channel: r.txn_type === 101 ? 'POS Terminal' : 'Sale Invoice',
        date: String(r.txn_date || '').slice(0, 10),
        party: r.party_name,
        tax: formatINR(Number(r.tax_amt || 0)),
        total: formatINR(Number(r.total_amt || 0)),
      })),
    };
  }

  if (module === 'COMPANY_PROFIT') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const lineDel = schema.notDeleted('kb_lineitems', 'l');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const partyExpr = hasNamesTbl
      ? "COALESCE(n.full_name, COALESCE(t.txn_description, 'Ledger Voucher'))"
      : "COALESCE(t.txn_description, 'Ledger Voucher')";

    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                  ${txnTotalExpr('t')} AS total_amt,
                  ${partyExpr} AS party_name
           FROM kb_transactions t
           ${nameJoin}
           WHERE t.txn_type IN (1, 101, 21, 2, 7)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    const purchaseCol = hasItemsTbl && schema.hasColumn('kb_items', 'item_purchase_unit_price')
      ? 'COALESCE(i.item_purchase_unit_price, 0)'
      : '0';
    const cogsRow =
      hasLineitemsTbl && hasTxnsTbl
        ? schema.safeGet<any>(
            `SELECT COALESCE(SUM(l.quantity * ${purchaseCol}), 0.0) AS cogs
             FROM kb_lineitems l
             JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
             ${hasItemsTbl ? 'LEFT JOIN kb_items i ON i.item_id = l.item_id' : ''}
             WHERE t.txn_type IN (1, 101) AND COALESCE(t.txn_status, 1) != 4 ${txnDelT} ${lineDel}
               AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
            sDate,
            eDate
          )
        : undefined;

    let grossSales = 0;
    let returnsVal = 0;
    let purchasesVal = 0;
    let expensesVal = 0;

    for (const r of txns) {
      const amt = Number(r.total_amt || 0);
      if (r.txn_type === 1 || r.txn_type === 101) {
        grossSales += amt;
        addBucketPoint(bucketMap, isDaily, r.txn_date, amt, 0, 1);
      } else if (r.txn_type === 21) {
        returnsVal += amt;
      } else if (r.txn_type === 2) {
        purchasesVal += amt;
        addBucketPoint(bucketMap, isDaily, r.txn_date, 0, amt, 1);
      } else if (r.txn_type === 7) {
        expensesVal += amt;
        addBucketPoint(bucketMap, isDaily, r.txn_date, 0, amt, 1);
      }
    }
    const netRev = Math.max(0, grossSales - returnsVal);
    const cogs = Number(cogsRow?.cogs || 0);
    const grossProfit = netRev - cogs;
    const netProfit = grossProfit - expensesVal;
    const marginPct = netRev > 0 ? round2((netProfit / netRev) * 100) : 0;

    const typeLabel = (tp: number) =>
      tp === 101 ? 'POS Sale' : tp === 1 ? 'Sale Inv' : tp === 21 ? 'Credit Note' : tp === 2 ? 'Purchase' : 'Expense';

    return {
      module,
      title: 'Profitability & Net Margin Analytics',
      subtitle: 'Net revenue after returns, estimated COGS, operating expenses, and net profit margin',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Estimated Net Profit', value: formatINR(netProfit), subLabel: `${marginPct}% net margin`, tone: netProfit >= 0 ? 'emerald' : 'rose' },
        { label: 'Net Sales Revenue', value: formatINR(netRev), subLabel: `Returns deducted: ${formatINR(returnsVal)}`, tone: 'primary' },
        { label: 'Estimated COGS', value: formatINR(cogs), subLabel: `Gross Profit: ${formatINR(grossProfit)}`, tone: 'violet' },
        { label: 'Operating Expenses', value: formatINR(expensesVal), subLabel: `Purchases: ${formatINR(purchasesVal)}`, tone: 'amber' },
      ],
      trendTitle: 'Revenue vs Outgo Cash Trajectory',
      trendSeries: buckets,
      distributionTitle: 'Revenue Allocation (Profit vs COGS vs OpEx)',
      distribution: buildPercentages([
        { name: 'Net Profit (Positive)', value: Math.max(0, netProfit) },
        { name: 'Cost of Goods (COGS)', value: Math.max(0, cogs) },
        { name: 'Operating Expenses', value: Math.max(0, expensesVal) },
        { name: 'Sale Returns / CN', value: Math.max(0, returnsVal) },
      ]),
      tableTitle: 'P&L Contributing Vouchers',
      columns: [
        { key: 'ref', label: 'Voucher #', isMono: true },
        { key: 'type', label: 'Type' },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'party', label: 'Party / Head' },
        { key: 'amount', label: 'Amount (₹)', align: 'right', isCurrency: true },
      ],
      rows: txns.slice(0, 35).map((r) => ({
        ref: r.txn_ref_number_char || `#${r.txn_id}`,
        type: typeLabel(r.txn_type),
        date: String(r.txn_date || '').slice(0, 10),
        party: r.party_name,
        amount: formatINR(Number(r.total_amt || 0)),
      })),
    };
  }

  if (module === 'COMPANY_AR_AP') {
    const nameActive = schema.activeClause('kb_names', 'name_is_active', 'n');
    const nameDel = schema.notDeleted('kb_names', 'n');
    const txnDel = schema.notDeleted('kb_transactions');
    const phoneExpr = schema.hasColumn('kb_names', 'phone_number') ? "COALESCE(n.phone_number, '')" : "''";
    const gstExpr = schema.hasColumn('kb_names', 'name_gstin_number') ? "COALESCE(n.name_gstin_number, '')" : "''";

    const parties = hasNamesTbl
      ? schema.safeAll<any>(
          `SELECT n.name_id, n.full_name, ${phoneExpr} as phone,
                  ${gstExpr} as gstin, COALESCE(n.amount, 0.0) as balance
           FROM kb_names n
           WHERE 1=1 ${nameActive} ${nameDel} AND COALESCE(n.amount, 0) != 0
           ORDER BY ABS(n.amount) DESC`
        )
      : [];

    const periodFlow = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT txn_date, txn_type, COALESCE(txn_balance_amount, 0) as bal
           FROM kb_transactions
           WHERE txn_type IN (1, 2) AND COALESCE(txn_status, 1) != 4 ${txnDel}
             AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          sDate,
          eDate
        )
      : [];

    let totalAr = 0;
    let totalAp = 0;
    for (const p of parties) {
      const b = Number(p.balance || 0);
      if (b > 0) totalAr += b;
      else totalAp += Math.abs(b);
    }
    for (const f of periodFlow) {
      const b = Number(f.bal || 0);
      if (f.txn_type === 1) addBucketPoint(bucketMap, isDaily, f.txn_date, b, 0, 1);
      else addBucketPoint(bucketMap, isDaily, f.txn_date, 0, b, 1);
    }

    return {
      module,
      title: 'Receivables vs Payables Analytics',
      subtitle: 'Net working credit exposure across customer dues (AR) and supplier obligations (AP)',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Total Receivables (AR)', value: formatINR(totalAr), subLabel: `${parties.filter((p) => Number(p.balance) > 0).length} customer(s)`, tone: 'emerald' },
        { label: 'Total Payables (AP)', value: formatINR(totalAp), subLabel: `${parties.filter((p) => Number(p.balance) < 0).length} supplier(s)`, tone: 'rose' },
        { label: 'Net Working Position', value: formatINR(totalAr - totalAp), subLabel: totalAr >= totalAp ? 'Net credit positive' : 'Net payable heavy', tone: 'primary' },
        { label: 'Open Ledger Parties', value: formatNum(parties.length), subLabel: 'Active non-zero accounts', tone: 'amber' },
      ],
      trendTitle: 'Period Credit Sales vs Credit Purchases Added',
      trendSeries: buckets,
      distributionTitle: 'Largest Open Party Balances',
      distribution: buildPercentages(parties.slice(0, 8).map((p) => ({ name: p.full_name, subLabel: Number(p.balance) > 0 ? 'Receivable' : 'Payable', value: Math.abs(Number(p.balance || 0)) }))),
      tableTitle: 'Party Receivables & Payables Ledger',
      columns: [
        { key: 'party', label: 'Party Name' },
        { key: 'phone', label: 'Phone', isMono: true },
        { key: 'side', label: 'Position' },
        { key: 'balance', label: 'Balance (₹)', align: 'right', isCurrency: true },
      ],
      rows: parties.slice(0, 35).map((p) => ({
        party: p.full_name,
        phone: p.phone || '—',
        side: Number(p.balance) > 0 ? 'Receivable (To Collect)' : 'Payable (To Pay)',
        balance: formatINR(Math.abs(Number(p.balance || 0))),
      })),
    };
  }

  if (module === 'COMPANY_LIQUIDITY') {
    const hasBankTbl = schema.hasTable('kb_bank_accounts');
    const hasAccName = schema.hasColumn('kb_bank_accounts', 'account_name');
    const hasUpi = schema.hasColumn('kb_bank_accounts', 'upi_id');
    const bankDel = schema.notDeleted('kb_bank_accounts');
    const bankActive = schema.activeClause('kb_bank_accounts', 'is_active');
    const accNameExpr = hasAccName ? `COALESCE(NULLIF(account_name, ''), account_display_name)` : `account_display_name`;
    const upiExpr = hasUpi ? `COALESCE(upi_id, '')` : `''`;
    const txnDel = schema.notDeleted('kb_transactions');

    const accounts = hasBankTbl
      ? schema.safeAll<any>(
          `SELECT account_id, ${accNameExpr} as account_name, COALESCE(bank_name, '') as bank_name,
                  COALESCE(account_number, '') as account_number, COALESCE(ifsc_code, '') as ifsc_code,
                  ${upiExpr} as upi_id, COALESCE(account_type, 1) as account_type,
                  COALESCE(current_balance, 0) as current_balance
           FROM kb_bank_accounts
           WHERE 1=1 ${bankActive} ${bankDel}
           ORDER BY current_balance DESC`
        )
      : [];

    const flows = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT txn_date, txn_type, COALESCE(txn_cash_amount, 0) as cash_amt
           FROM kb_transactions
           WHERE txn_type IN (1, 101, 3, 2, 4, 7) AND COALESCE(txn_status, 1) != 4 ${txnDel}
             AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`,
          sDate,
          eDate
        )
      : [];

    let cashBal = 0;
    let bankBal = 0;
    for (const a of accounts) {
      const bal = Number(a.current_balance || 0);
      if (a.account_id === 1 || a.account_type === 2) cashBal += bal;
      else bankBal += bal;
    }
    for (const f of flows) {
      const amt = Number(f.cash_amt || 0);
      if (f.txn_type === 1 || f.txn_type === 101 || f.txn_type === 3) addBucketPoint(bucketMap, isDaily, f.txn_date, amt, 0, 1);
      else addBucketPoint(bucketMap, isDaily, f.txn_date, 0, amt, 1);
    }

    return {
      module,
      title: 'Cash, Bank & Liquidity Analytics',
      subtitle: 'Combined cash drawer & bank account balances with period inflow/outflow tracking',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Total Liquid Funds', value: formatINR(cashBal + bankBal), subLabel: `${accounts.length} active ledger(s)`, tone: 'primary' },
        { label: 'Cash in Hand', value: formatINR(cashBal), subLabel: 'Physical counter cash', tone: 'emerald' },
        { label: 'Bank Balances', value: formatINR(bankBal), subLabel: 'All bank accounts', tone: 'violet' },
        { label: 'Net Treasury Share', value: cashBal + bankBal > 0 ? `${round2((bankBal / (cashBal + bankBal)) * 100)}% Bank` : '0% Bank', subLabel: 'Banking vs cash ratio', tone: 'slate' },
      ],
      trendTitle: 'Cash & Bank Inflow vs Outflow',
      trendSeries: buckets,
      distributionTitle: 'Liquidity Split Across Ledgers',
      distribution: buildPercentages(accounts.map((a) => ({ name: a.account_name, subLabel: a.account_id === 1 ? 'Cash Drawer' : a.bank_name || 'Bank', value: Math.max(0, Number(a.current_balance || 0)) }))),
      tableTitle: 'Active Cash & Bank Accounts',
      columns: [
        { key: 'account', label: 'Account / Drawer' },
        { key: 'type', label: 'Type' },
        { key: 'details', label: 'Account # / IFSC / UPI', isMono: true },
        { key: 'balance', label: 'Current Balance (₹)', align: 'right', isCurrency: true },
      ],
      rows: accounts.map((a) => ({
        account: a.account_name,
        type: a.account_id === 1 || a.account_type === 2 ? 'Cash Drawer' : 'Bank Account',
        details: a.account_number || a.ifsc_code || a.upi_id || '—',
        balance: formatINR(Number(a.current_balance || 0)),
      })),
    };
  }

  if (module === 'COMPANY_GST') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const partyExpr = hasNamesTbl ? "COALESCE(n.full_name, 'Retail Walk-in')" : "'Retail Walk-in'";
    const gstExpr =
      hasNamesTbl && schema.hasColumn('kb_names', 'name_gstin_number') ? "COALESCE(n.name_gstin_number, '')" : "''";
    const taxExpr = schema.hasColumn('kb_transactions', 'txn_tax_amount') ? 'COALESCE(t.txn_tax_amount, 0)' : '0';

    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                  ${partyExpr} as party_name,
                  ${gstExpr} as gstin,
                  ${taxExpr} as tax_amt,
                  ${txnTotalExpr('t')} as total_amt
           FROM kb_transactions t
           ${nameJoin}
           WHERE t.txn_type IN (1, 101, 21, 2, 23)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    let outGst = 0;
    let inItc = 0;
    let b2bRev = 0;
    let b2cRev = 0;
    for (const r of txns) {
      const tax = Number(r.tax_amt || 0);
      const tot = Number(r.total_amt || 0);
      if (r.txn_type === 1 || r.txn_type === 101) {
        outGst += tax;
        if (String(r.gstin || '').trim().length >= 15) b2bRev += tot;
        else b2cRev += tot;
        addBucketPoint(bucketMap, isDaily, r.txn_date, tax, 0, 1);
      } else if (r.txn_type === 21) {
        inItc += tax;
        addBucketPoint(bucketMap, isDaily, r.txn_date, 0, tax, 1);
      } else if (r.txn_type === 2) {
        inItc += tax;
        addBucketPoint(bucketMap, isDaily, r.txn_date, 0, tax, 1);
      } else if (r.txn_type === 23) {
        outGst += tax;
      }
    }
    const netGst = outGst - inItc;

    return {
      module,
      title: 'GST Liability & B2B / B2C Tax Analytics',
      subtitle: 'Output GST collected vs Purchase Input Tax Credit (ITC) and B2B/B2C compliance breakdown',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Net GST Payable', value: formatINR(Math.max(0, netGst)), subLabel: netGst < 0 ? `Excess ITC credit: ${formatINR(Math.abs(netGst))}` : 'Output minus eligible ITC', tone: 'primary' },
        { label: 'Output GST Tax', value: formatINR(outGst), subLabel: 'Tax billed to buyers', tone: 'amber' },
        { label: 'Input ITC Credit', value: formatINR(inItc), subLabel: 'Tax paid on purchases', tone: 'emerald' },
        { label: 'B2B vs B2C Mix', value: formatINR(b2bRev), subLabel: `B2C Retail: ${formatINR(b2cRev)}`, tone: 'violet' },
      ],
      trendTitle: 'Output GST vs Input ITC Trend',
      trendSeries: buckets,
      distributionTitle: 'GST Supply Mix',
      distribution: buildPercentages([
        { name: 'B2B GSTIN Verified Sales', value: b2bRev },
        { name: 'B2C Walk-in Sales', value: b2cRev },
        { name: 'Purchase Input ITC', value: inItc },
      ]),
      tableTitle: 'Taxable Vouchers & GST Breakdown',
      columns: [
        { key: 'ref', label: 'Doc #', isMono: true },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'party', label: 'Party' },
        { key: 'gstin', label: 'GSTIN / Segment', isMono: true },
        { key: 'side', label: 'Tax Side' },
        { key: 'tax', label: 'GST (₹)', align: 'right', isCurrency: true },
      ],
      rows: txns.filter((r) => Number(r.tax_amt || 0) !== 0).slice(0, 35).map((r) => ({
        ref: r.txn_ref_number_char || `#${r.txn_id}`,
        date: String(r.txn_date || '').slice(0, 10),
        party: r.party_name,
        gstin: r.gstin || 'B2C Retail',
        side: r.txn_type === 2 || r.txn_type === 21 ? 'Input ITC' : 'Output GST',
        tax: formatINR(Number(r.tax_amt || 0)),
      })),
    };
  }

  if (module === 'COMPANY_PAYMENT_MIX') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const partyExpr = hasNamesTbl ? "COALESCE(n.full_name, 'Walk-in Customer')" : "'Walk-in Customer'";
    const hasPt =
      schema.hasTable('kb_paymentTypes') && schema.hasColumn('kb_transactions', 'txn_payment_type_id');
    const ptJoin = hasPt ? 'LEFT JOIN kb_paymentTypes pt ON pt.payment_type_id = t.txn_payment_type_id' : '';
    const ptExpr = hasPt ? "COALESCE(pt.payment_type_name, 'Cash')" : "'Cash'";

    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                  ${partyExpr} as party_name,
                  ${ptExpr} as pay_mode,
                  ${txnTotalExpr('t')} as total_amt,
                  COALESCE(t.txn_cash_amount, 0) as paid_amt,
                  COALESCE(t.txn_balance_amount, 0) as bal_amt
           FROM kb_transactions t
           ${nameJoin}
           ${ptJoin}
           WHERE t.txn_type IN (1, 101)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    let totalPaid = 0;
    let totalCredit = 0;
    const byMode = new Map<string, { amount: number; count: number }>();

    for (const r of txns) {
      const paid = Number(r.paid_amt || 0);
      const bal = Number(r.bal_amt || 0);
      totalPaid += paid;
      totalCredit += bal;
      addBucketPoint(bucketMap, isDaily, r.txn_date, paid, bal, 1);

      const modeKey = paid > 0 ? String(r.pay_mode || 'Cash') : 'Credit / Unpaid';
      const cur = byMode.get(modeKey) || { amount: 0, count: 0 };
      cur.amount += paid > 0 ? paid : bal;
      cur.count += 1;
      byMode.set(modeKey, cur);
    }
    const totalBilled = totalPaid + totalCredit;
    const sortedModes = Array.from(byMode.entries()).sort((a, b) => b[1].amount - a[1].amount);

    return {
      module,
      title: 'Payment Mode Breakdown Analytics',
      subtitle: 'Settlement preferences across Cash, UPI, Bank Transfer, Card, and Credit billing',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Collected Settlements', value: formatINR(totalPaid), subLabel: totalBilled > 0 ? `${round2((totalPaid / totalBilled) * 100)}% upfront paid` : 'No collections', tone: 'emerald' },
        { label: 'Credit / Unpaid Share', value: formatINR(totalCredit), subLabel: totalBilled > 0 ? `${round2((totalCredit / totalBilled) * 100)}% on credit` : 'No credit', tone: 'amber' },
        { label: 'Top Payment Mode', value: sortedModes[0]?.[0] || 'Cash', subLabel: sortedModes[0] ? formatINR(sortedModes[0][1].amount) : 'No vouchers', tone: 'primary' },
        { label: 'Total Sales Vouchers', value: formatNum(txns.length), subLabel: `${sortedModes.length} active mode(s)`, tone: 'violet' },
      ],
      trendTitle: 'Settled Receipts vs Credit Billed',
      trendSeries: buckets,
      distributionTitle: 'Collection Share by Payment Mode',
      distribution: buildPercentages(sortedModes.map(([name, d]) => ({ name, subLabel: `${d.count} bill(s)`, value: d.amount }))),
      tableTitle: 'Payment Collection Vouchers',
      columns: [
        { key: 'ref', label: 'Invoice #', isMono: true },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'party', label: 'Customer' },
        { key: 'mode', label: 'Mode' },
        { key: 'paid', label: 'Settled (₹)', align: 'right', isCurrency: true },
        { key: 'total', label: 'Bill Total (₹)', align: 'right', isCurrency: true },
      ],
      rows: txns.slice(0, 35).map((r) => ({
        ref: r.txn_ref_number_char || `#${r.txn_id}`,
        date: String(r.txn_date || '').slice(0, 10),
        party: r.party_name,
        mode: Number(r.paid_amt || 0) > 0 ? r.pay_mode : 'Credit / Unpaid',
        paid: formatINR(Number(r.paid_amt || 0)),
        total: formatINR(Number(r.total_amt || 0)),
      })),
    };
  }

  if (module === 'COMPANY_TOP_CUSTOMERS' || module === 'COMPANY_CUSTOMER_RFM') {
    const nameActive = schema.activeClause('kb_names', 'name_is_active', 'n');
    const nameDel = schema.notDeleted('kb_names', 'n');
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const phoneExpr = schema.hasColumn('kb_names', 'phone_number') ? "COALESCE(n.phone_number, '')" : "''";

    const customersBase = hasNamesTbl
      ? schema.safeAll<any>(
          `SELECT n.name_id, n.full_name, ${phoneExpr} as phone,
                  COALESCE(n.amount, 0.0) as balance
           FROM kb_names n
           WHERE 1=1 ${nameActive} ${nameDel} AND COALESCE(n.name_type, 1) IN (1, 3)`
        )
      : [];

    const custAggRows = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_name_id as name_id,
                  COUNT(CASE WHEN DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN t.txn_id END) as period_bills,
                  COALESCE(SUM(CASE WHEN DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) THEN ${txnTotalExpr('t')} ELSE 0 END), 0.0) as period_sales,
                  COALESCE(SUM(${txnTotalExpr('t')}), 0.0) as lifetime_sales,
                  MAX(SUBSTR(t.txn_date, 1, 10)) as last_order
           FROM kb_transactions t
           WHERE t.txn_type IN (1, 101) AND COALESCE(t.txn_status, 1) != 4 ${txnDelT}
           GROUP BY t.txn_name_id`,
          sDate,
          eDate,
          sDate,
          eDate
        )
      : [];
    const custAggMap = new Map<number, any>();
    for (const r of custAggRows) custAggMap.set(Number(r.name_id || 0), r);
    const customers = customersBase
      .map((c) => {
        const agg = custAggMap.get(Number(c.name_id || 0));
        return {
          ...c,
          period_bills: Number(agg?.period_bills || 0),
          period_sales: Number(agg?.period_sales || 0),
          lifetime_sales: Number(agg?.lifetime_sales || 0),
          last_order: agg?.last_order || null,
        };
      })
      .filter((c) => c.lifetime_sales > 0 || Number(c.balance || 0) > 0)
      .sort((a, b) => b.period_sales - a.period_sales || b.lifetime_sales - a.lifetime_sales);

    const nowMs = Date.now();
    let totalPeriod = 0;
    let champions = 0;
    let loyal = 0;
    let atRisk = 0;
    let newer = 0;

    const enriched = customers.map((c) => {
      const days = c.last_order ? Math.max(0, Math.floor((nowMs - new Date(c.last_order).getTime()) / 86400000)) : 999;
      totalPeriod += Number(c.period_sales || 0);
      let segment = 'Loyal';
      if (days >= 45) {
        segment = 'At Risk (45d+)';
        atRisk += 1;
      } else if (Number(c.period_bills || 0) >= 3) {
        segment = 'Champion';
        champions += 1;
      } else if (days <= 15 && Number(c.period_bills || 0) <= 1) {
        segment = 'New';
        newer += 1;
      } else {
        loyal += 1;
      }
      return { ...c, days, segment };
    });

    const isRfm = module === 'COMPANY_CUSTOMER_RFM';
    const ordered = isRfm ? [...enriched].sort((a, b) => b.days - a.days) : enriched;
    const top5Sum = enriched.slice(0, 5).reduce((s, c) => s + Number(c.period_sales || 0), 0);
    const concentration = totalPeriod > 0 ? round2((top5Sum / totalPeriod) * 100) : 0;

    return {
      module,
      title: isRfm ? 'Customer RFM Retention & Churn Radar' : 'Top Customers Leaderboard Analytics',
      subtitle: isRfm ? 'Customer recency, VIP champions, and 45+ day win-back opportunities' : 'Top buying customers, bill counts, and collectible receivables',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Active Buyer Base', value: formatNum(customers.length), subLabel: `${champions} VIP champion(s)`, tone: 'primary' },
        { label: isRfm ? 'At-Risk (45+ Days)' : 'Period Buyer Revenue', value: isRfm ? formatNum(atRisk) : formatINR(totalPeriod), subLabel: isRfm ? 'Ready for win-back WhatsApp' : `Top-5 share: ${concentration}%`, tone: isRfm ? 'rose' : 'emerald' },
        { label: 'Top-5 Concentration', value: `${concentration}%`, subLabel: 'Revenue from top 5 buyers', tone: 'amber' },
        { label: 'Loyal & New Buyers', value: formatNum(loyal + newer), subLabel: `${newer} new • ${loyal} steady`, tone: 'violet' },
      ],
      trendTitle: 'Top Customers by Revenue',
      trendSeries: enriched.slice(0, 10).map((c) => ({
        key: String(c.name_id),
        label: String(c.full_name).slice(0, 14),
        value: round2(Number(c.period_sales || 0) || Number(c.lifetime_sales || 0)),
        count: Number(c.period_bills || 0),
      })),
      distributionTitle: isRfm ? 'Customer RFM Segments' : 'Revenue Share by Customer',
      distribution: isRfm
        ? buildPercentages([
            { name: 'Champions', value: champions },
            { name: 'Loyal Repeat', value: loyal },
            { name: 'New Buyers', value: newer },
            { name: 'At Risk (45d+)', value: atRisk },
          ])
        : buildPercentages(enriched.slice(0, 8).map((c) => ({ name: c.full_name, value: Number(c.period_sales || 0) || Number(c.lifetime_sales || 0) }))),
      tableTitle: isRfm ? 'Customer Recency & Win-Back Table' : 'Customer Sales Leaderboard',
      columns: [
        { key: 'customer', label: 'Customer Name' },
        { key: 'segment', label: 'Segment' },
        { key: 'bills', label: 'Bills', align: 'right', isMono: true },
        { key: 'lastOrder', label: 'Last Order', isMono: true },
        { key: 'sales', label: 'Total Sales (₹)', align: 'right', isCurrency: true },
        { key: 'due', label: 'Open Due (₹)', align: 'right', isCurrency: true },
      ],
      rows: ordered.slice(0, 35).map((c) => ({
        customer: c.full_name,
        segment: c.segment,
        bills: Number(c.period_bills || 0),
        lastOrder: c.last_order ? `${c.last_order} (${c.days}d)` : '—',
        sales: formatINR(Number(isRfm ? c.lifetime_sales : c.period_sales) || 0),
        due: formatINR(Number(c.balance || 0)),
      })),
    };
  }

  if (module === 'COMPANY_TOP_PRODUCTS') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const lineDelL = schema.notDeleted('kb_lineitems', 'l');
    const purchaseExpr =
      hasItemsTbl && schema.hasColumn('kb_items', 'item_purchase_unit_price')
        ? 'COALESCE(i.item_purchase_unit_price, 0)'
        : '0';
    const itemNameExpr = hasItemsTbl ? "COALESCE(i.item_name, 'Item #' || l.item_id)" : "'Item #' || l.item_id";
    const items =
      hasLineitemsTbl && hasTxnsTbl
        ? schema.safeAll<any>(
            `SELECT l.item_id, ${itemNameExpr} AS item_name,
                    COALESCE(SUM(l.quantity), 0) AS qty_sold,
                    COALESCE(SUM(l.total_amount), 0) AS revenue,
                    COALESCE(SUM(l.quantity * ${purchaseExpr}), 0) AS cost_est
             FROM kb_lineitems l
             JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
             ${hasItemsTbl ? 'LEFT JOIN kb_items i ON i.item_id = l.item_id' : ''}
             WHERE t.txn_type IN (1, 101)
               AND COALESCE(t.txn_status, 1) != 4
               ${txnDelT} ${lineDelL}
               AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
             GROUP BY l.item_id
             ORDER BY (revenue - cost_est) DESC, revenue DESC`,
            sDate,
            eDate
          )
        : [];

    let totalRev = 0;
    let totalCost = 0;
    let totalUnits = 0;
    for (const p of items) {
      totalRev += Number(p.revenue || 0);
      totalCost += Number(p.cost_est || 0);
      totalUnits += Number(p.qty_sold || 0);
    }
    const totalProfit = totalRev - totalCost;
    const avgMargin = totalRev > 0 ? round2((totalProfit / totalRev) * 100) : 0;

    return {
      module,
      title: 'Top Items by Margin & Profit Analytics',
      subtitle: 'Live product revenue vs estimated purchase-cost COGS and gross profit margin per SKU',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Total Gross Margin', value: formatINR(totalProfit), subLabel: `${avgMargin}% blended margin`, tone: 'emerald' },
        { label: 'Product Revenue', value: formatINR(totalRev), subLabel: `${formatNum(items.length)} SKUs sold`, tone: 'primary' },
        { label: 'Estimated Cost (COGS)', value: formatINR(totalCost), subLabel: 'Baseline purchase valuation', tone: 'slate' },
        { label: 'Units Dispatched', value: formatNum(round2(totalUnits)), subLabel: 'Total sold quantity', tone: 'violet' },
      ],
      trendTitle: 'Top Items by Estimated Profit',
      trendSeries: items.slice(0, 10).map((p) => ({
        key: String(p.item_id),
        label: String(p.item_name).slice(0, 14),
        value: round2(Number(p.revenue || 0) - Number(p.cost_est || 0)),
      })),
      distributionTitle: 'Margin Contribution by Top Products',
      distribution: buildPercentages(items.slice(0, 8).map((p) => ({ name: p.item_name, subLabel: `${round2(Number(p.qty_sold || 0))} units`, value: Math.max(0, Number(p.revenue || 0) - Number(p.cost_est || 0)) }))),
      tableTitle: 'Product Margin Leaderboard',
      columns: [
        { key: 'item', label: 'Product / Item' },
        { key: 'qty', label: 'Qty Sold', align: 'right', isMono: true },
        { key: 'revenue', label: 'Revenue (₹)', align: 'right', isCurrency: true },
        { key: 'cost', label: 'Est. COGS (₹)', align: 'right', isCurrency: true },
        { key: 'profit', label: 'Est. Profit (₹)', align: 'right', isCurrency: true },
        { key: 'margin', label: 'Margin %', align: 'right', isMono: true },
      ],
      rows: items.slice(0, 35).map((p) => {
        const profit = Number(p.revenue || 0) - Number(p.cost_est || 0);
        const margin = Number(p.revenue || 0) > 0 ? `${round2((profit / Number(p.revenue)) * 100)}%` : '0%';
        return {
          item: p.item_name,
          qty: round2(Number(p.qty_sold || 0)),
          revenue: formatINR(Number(p.revenue || 0)),
          cost: formatINR(Number(p.cost_est || 0)),
          profit: formatINR(profit),
          margin,
        };
      }),
    };
  }

  if (module === 'COMPANY_SALES_DYNAMICS') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON n.name_id = t.txn_name_id' : '';
    const partyExpr = hasNamesTbl ? "COALESCE(n.full_name, 'Walk-in / Cash')" : "'Walk-in / Cash'";
    const discExpr = schema.hasColumn('kb_transactions', 'txn_discount_amount') ? 'COALESCE(t.txn_discount_amount, 0)' : '0';

    const txns = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                  ${partyExpr} AS party_name,
                  ${discExpr} AS disc_amt,
                  ${txnTotalExpr('t')} AS total_amt
           FROM kb_transactions t
           ${nameJoin}
           WHERE COALESCE(t.txn_status, 1) != 4 ${txnDelT}
             AND t.txn_type IN (1, 101, 21)
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    let grossSales = 0;
    let totalDisc = 0;
    let totalReturns = 0;
    const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const byDay = new Map<string, number>();

    for (const r of txns) {
      const amt = Number(r.total_amt || 0);
      const disc = Number(r.disc_amt || 0);
      if (r.txn_type === 21) {
        totalReturns += amt;
        addBucketPoint(bucketMap, isDaily, r.txn_date, 0, amt, 1);
      } else {
        grossSales += amt;
        totalDisc += disc;
        addBucketPoint(bucketMap, isDaily, r.txn_date, amt, disc, 1);
        const dt = new Date(String(r.txn_date || '').slice(0, 10));
        if (!Number.isNaN(dt.getTime())) {
          const wd = weekdayNames[dt.getUTCDay()] || 'Mon';
          byDay.set(wd, (byDay.get(wd) || 0) + amt);
        }
      }
    }
    const discPct = grossSales + totalDisc > 0 ? round2((totalDisc / (grossSales + totalDisc)) * 100) : 0;
    const retPct = grossSales > 0 ? round2((totalReturns / grossSales) * 100) : 0;
    const leakedRows = txns.filter((r) => Number(r.disc_amt || 0) > 0 || r.txn_type === 21);

    return {
      module,
      title: 'Sales Dynamics, Peak Days & Margin Leakage',
      subtitle: 'Weekday sales cadence, invoice discounts granted, and credit note return impact',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Gross Sales Billed', value: formatINR(grossSales), subLabel: `${txns.filter((r) => r.txn_type !== 21).length} sales bill(s)`, tone: 'primary' },
        { label: 'Discounts Granted', value: formatINR(totalDisc), subLabel: `${discPct}% discount rate`, tone: 'amber' },
        { label: 'Sale Returns (CN)', value: formatINR(totalReturns), subLabel: `${retPct}% return rate`, tone: 'rose' },
        { label: 'Peak Trading Day', value: Array.from(byDay.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'N/A', subLabel: 'Highest revenue weekday', tone: 'emerald' },
      ],
      trendTitle: 'Daily Sales vs Discount Leakage',
      trendSeries: buckets,
      distributionTitle: 'Revenue Share by Weekday',
      distribution: buildPercentages(weekdayNames.map((wd) => ({ name: wd, value: byDay.get(wd) || 0 })).filter((x) => x.value > 0)),
      tableTitle: 'Discounted Bills & Return Vouchers',
      columns: [
        { key: 'ref', label: 'Voucher #', isMono: true },
        { key: 'type', label: 'Type' },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'party', label: 'Customer' },
        { key: 'discount', label: 'Discount (₹)', align: 'right', isCurrency: true },
        { key: 'total', label: 'Net Total (₹)', align: 'right', isCurrency: true },
      ],
      rows: (leakedRows.length > 0 ? leakedRows : txns).slice(0, 35).map((r) => ({
        ref: r.txn_ref_number_char || `#${r.txn_id}`,
        type: r.txn_type === 21 ? 'Credit Note' : r.txn_type === 101 ? 'POS Sale' : 'Sale Invoice',
        date: String(r.txn_date || '').slice(0, 10),
        party: r.party_name,
        discount: formatINR(Number(r.disc_amt || 0)),
        total: formatINR(Number(r.total_amt || 0)),
      })),
    };
  }

  if (module === 'COMPANY_DEAD_STOCK') {
    const cat = itemCatJoin('i');
    const itemActive = schema.activeClause('kb_items', 'item_is_active', 'i');
    const itemDel = schema.notDeleted('kb_items', 'i');
    const hasStockQty = schema.hasColumn('kb_items', 'item_stock_quantity');
    const hasPurchasePrice = schema.hasColumn('kb_items', 'item_purchase_unit_price');
    const hasItemType = schema.hasColumn('kb_items', 'item_type');
    const qtyExpr = hasStockQty ? 'COALESCE(i.item_stock_quantity, 0)' : '0';
    const priceExpr = hasPurchasePrice ? 'COALESCE(i.item_purchase_unit_price, 0)' : '0';
    const physClause = hasItemType ? 'AND COALESCE(i.item_type, 1) = 1' : '';

    const itemsBase = hasItemsTbl
      ? schema.safeAll<any>(
          `SELECT i.item_id, i.item_name, ${cat.selectExpr},
                  ${qtyExpr} as qty,
                  ${priceExpr} as purchase_price,
                  (${qtyExpr} * ${priceExpr}) as stock_val
           FROM kb_items i
           ${cat.joinSql}
           WHERE 1=1 ${itemActive} ${itemDel} ${physClause}
             AND ${qtyExpr} > 0
           ORDER BY stock_val DESC`
        )
      : [];

    const lastSoldMap = new Map<number, string>();
    if (hasLineitemsTbl && hasTxnsTbl) {
      const txnDelT = schema.notDeleted('kb_transactions', 't');
      const lineDelL = schema.notDeleted('kb_lineitems', 'l');
      const soldRows = schema.safeAll<any>(
        `SELECT l.item_id, MAX(DATE(SUBSTR(t.txn_date, 1, 10))) as last_sold
         FROM kb_lineitems l
         JOIN kb_transactions t ON t.txn_id = l.lineitem_txn_id
         WHERE t.txn_type IN (1, 101) AND COALESCE(t.txn_status, 1) != 4 ${txnDelT} ${lineDelL}
         GROUP BY l.item_id`
      );
      for (const r of soldRows) {
        if (r.last_sold) lastSoldMap.set(Number(r.item_id || 0), String(r.last_sold));
      }
    }
    const items = itemsBase.map((it) => ({
      ...it,
      last_sold: lastSoldMap.get(Number(it.item_id || 0)) || null,
    }));

    const cutoff = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    const deadItems = items.filter((it) => !it.last_sold || it.last_sold < cutoff);
    const deadVal = deadItems.reduce((s, it) => s + Number(it.stock_val || 0), 0);
    const totalVal = items.reduce((s, it) => s + Number(it.stock_val || 0), 0);
    const byCat = new Map<string, number>();
    for (const it of deadItems) {
      byCat.set(it.category_name, (byCat.get(it.category_name) || 0) + Number(it.stock_val || 0));
    }

    return {
      module,
      title: 'Inventory ABC & 60+ Day Dead Stock Analytics',
      subtitle: 'Capital locked in slow-moving or unsold SKUs with zero sales in the past 60 days',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Dead / Slow SKUs', value: formatNum(deadItems.length), subLabel: 'No sales in 60+ days', tone: 'amber' },
        { label: 'Locked Dead Capital', value: formatINR(deadVal), subLabel: totalVal > 0 ? `${round2((deadVal / totalVal) * 100)}% of stock value` : 'No stock', tone: 'rose' },
        { label: 'Healthy Moving SKUs', value: formatNum(items.length - deadItems.length), subLabel: 'Sold within 60 days', tone: 'emerald' },
        { label: 'Total Stock Valuation', value: formatINR(totalVal), subLabel: 'Across active physical SKUs', tone: 'primary' },
      ],
      trendTitle: 'Top Capital Locked in Dead Stock',
      trendSeries: (deadItems.length > 0 ? deadItems : items).slice(0, 10).map((it) => ({
        key: String(it.item_id),
        label: String(it.item_name).slice(0, 14),
        value: round2(Number(it.stock_val || 0)),
      })),
      distributionTitle: 'Locked Dead Stock by Category',
      distribution: buildPercentages(Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, val]) => ({ name, value: val }))),
      tableTitle: '60+ Day Slow / Dead Stock Register',
      columns: [
        { key: 'item', label: 'Item Name' },
        { key: 'category', label: 'Category' },
        { key: 'qty', label: 'Stock Qty', align: 'right', isMono: true },
        { key: 'lastSold', label: 'Last Sold Date', isMono: true },
        { key: 'value', label: 'Locked Value (₹)', align: 'right', isCurrency: true },
      ],
      rows: (deadItems.length > 0 ? deadItems : items).slice(0, 35).map((it) => ({
        item: it.item_name,
        category: it.category_name,
        qty: round2(Number(it.qty || 0)),
        lastSold: it.last_sold || 'Never sold',
        value: formatINR(Number(it.stock_val || 0)),
      })),
    };
  }

  if (module === 'COMPANY_AGEING') {
    const nameActive = schema.activeClause('kb_names', 'name_is_active', 'n');
    const nameDel = schema.notDeleted('kb_names', 'n');
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const phoneExpr = schema.hasColumn('kb_names', 'phone_number') ? "COALESCE(n.phone_number, '')" : "''";

    const partiesBase = hasNamesTbl
      ? schema.safeAll<any>(
          `SELECT n.name_id, n.full_name, ${phoneExpr} as phone,
                  COALESCE(n.amount, 0.0) as due_amt
           FROM kb_names n
           WHERE 1=1 ${nameActive} ${nameDel} AND COALESCE(n.amount, 0) > 0
           ORDER BY n.amount DESC`
        )
      : [];

    const dueDateMap = new Map<number, string>();
    if (hasTxnsTbl) {
      const dueRows = schema.safeAll<any>(
        `SELECT t.txn_name_id as name_id, MAX(DATE(SUBSTR(t.txn_date, 1, 10))) as last_due_date
         FROM kb_transactions t
         WHERE COALESCE(t.txn_status, 1) != 4 ${txnDelT} AND COALESCE(t.txn_balance_amount, 0) > 0
         GROUP BY t.txn_name_id`
      );
      for (const dr of dueRows) {
        if (dr.last_due_date) dueDateMap.set(Number(dr.name_id || 0), String(dr.last_due_date));
      }
    }
    const parties = partiesBase.map((p) => ({
      ...p,
      last_due_date: dueDateMap.get(Number(p.name_id || 0)) || null,
    }));

    const nowMs = Date.now();
    const bucketTotals: Record<string, number> = { '0-30d': 0, '31-60d': 0, '61-90d': 0, '90d+': 0 };
    let totalRec = 0;
    let criticalOverdue = 0;

    const enriched = parties.map((p) => {
      const amt = Number(p.due_amt || 0);
      const age = p.last_due_date ? Math.max(0, Math.floor((nowMs - new Date(p.last_due_date).getTime()) / 86400000)) : 0;
      const bucket = age <= 30 ? '0-30d' : age <= 60 ? '31-60d' : age <= 90 ? '61-90d' : '90d+';
      bucketTotals[bucket] += amt;
      totalRec += amt;
      if (age > 30) criticalOverdue += amt;
      return { ...p, age, bucket };
    });

    return {
      module,
      title: 'Receivables Ageing & Overdue Recovery Analytics',
      subtitle: 'Customer balance ageing across 0-30, 31-60, 61-90, and 90+ day delinquency buckets',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Total Receivables', value: formatINR(totalRec), subLabel: `${enriched.length} customer(s) owing`, tone: 'primary' },
        { label: 'Overdue (31+ Days)', value: formatINR(criticalOverdue), subLabel: totalRec > 0 ? `${round2((criticalOverdue / totalRec) * 100)}% aged >30d` : 'All current', tone: 'rose' },
        { label: 'Severe 90+ Days', value: formatINR(bucketTotals['90d+']), subLabel: 'Immediate collection focus', tone: 'amber' },
        { label: 'Current (0-30 Days)', value: formatINR(bucketTotals['0-30d']), subLabel: 'Within normal terms', tone: 'emerald' },
      ],
      trendTitle: 'Receivables Exposure by Ageing Bracket',
      trendSeries: Object.entries(bucketTotals).map(([label, value]) => ({
        key: label,
        label,
        value: round2(value),
      })),
      distributionTitle: 'Ageing Bracket Distribution',
      distribution: buildPercentages(Object.entries(bucketTotals).map(([name, value]) => ({ name: `${name} Bucket`, value }))),
      tableTitle: 'Overdue Receivables Ageing Schedule',
      columns: [
        { key: 'party', label: 'Customer Name' },
        { key: 'phone', label: 'Phone', isMono: true },
        { key: 'bucket', label: 'Age Bracket' },
        { key: 'age', label: 'Age (Days)', align: 'right', isMono: true },
        { key: 'due', label: 'Outstanding (₹)', align: 'right', isCurrency: true },
      ],
      rows: enriched.slice(0, 35).map((r) => ({
        party: r.full_name,
        phone: r.phone || '—',
        bucket: r.bucket,
        age: `${r.age}d`,
        due: formatINR(Number(r.due_amt || 0)),
      })),
    };
  }

  if (module === 'COMPANY_CASHFLOW') {
    const txnDelT = schema.notDeleted('kb_transactions', 't');
    const nameJoin = hasNamesTbl ? 'LEFT JOIN kb_names n ON t.txn_name_id = n.name_id' : '';
    const hasExpCat =
      schema.hasTable('kb_expense_categories') && schema.hasColumn('kb_transactions', 'expense_category_id');
    const expCatJoin = hasExpCat
      ? 'LEFT JOIN kb_expense_categories c ON t.expense_category_id = c.category_id'
      : '';
    const hasPt =
      schema.hasTable('kb_paymentTypes') && schema.hasColumn('kb_transactions', 'txn_payment_type_id');
    const ptJoin = hasPt ? 'LEFT JOIN kb_paymentTypes pt ON pt.payment_type_id = t.txn_payment_type_id' : '';

    const fallbackHead = hasNamesTbl
      ? "COALESCE(n.full_name, COALESCE(t.txn_description, 'General'))"
      : "COALESCE(t.txn_description, 'General')";
    const headExpr = hasExpCat ? `COALESCE(c.category_name, ${fallbackHead})` : fallbackHead;
    const ptExpr = hasPt ? "COALESCE(pt.payment_type_name, 'Cash')" : "'Cash'";

    const rows = hasTxnsTbl
      ? schema.safeAll<any>(
          `SELECT t.txn_id, t.txn_type, t.txn_date, t.txn_ref_number_char,
                  ${headExpr} as head_name,
                  ${ptExpr} as pay_mode,
                  ${txnTotalExpr('t')} as total_amt,
                  COALESCE(t.txn_cash_amount, 0) as cash_amt
           FROM kb_transactions t
           ${nameJoin}
           ${expCatJoin}
           ${ptJoin}
           WHERE t.txn_type IN (1, 101, 3, 2, 4, 7)
             AND COALESCE(t.txn_status, 1) != 4
             ${txnDelT}
             AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
           ORDER BY t.txn_date DESC, t.txn_id DESC`,
          sDate,
          eDate
        )
      : [];

    let inflow = 0;
    let outflow = 0;
    let expensesOnly = 0;
    const byExpenseHead = new Map<string, number>();

    for (const r of rows) {
      const cash = r.txn_type === 7 ? Number(r.total_amt || 0) : Number(r.cash_amt || 0);
      if (r.txn_type === 1 || r.txn_type === 101 || r.txn_type === 3) {
        inflow += cash;
        addBucketPoint(bucketMap, isDaily, r.txn_date, cash, 0, 1);
      } else {
        outflow += cash;
        if (r.txn_type === 7) {
          expensesOnly += cash;
          byExpenseHead.set(r.head_name, (byExpenseHead.get(r.head_name) || 0) + cash);
        }
        addBucketPoint(bucketMap, isDaily, r.txn_date, 0, cash, 1);
      }
    }
    const netCf = inflow - outflow;
    const cfType = (tp: number) =>
      tp === 3 ? 'Payment-In' : tp === 4 ? 'Payment-Out' : tp === 7 ? 'Expense' : tp === 2 ? 'Purchase Paid' : tp === 101 ? 'POS Receipt' : 'Sale Receipt';

    return {
      module,
      title: 'Operating Cash Flow & Expense Burn Analytics',
      subtitle: 'Cash inflows, supplier payouts, operating expenses, and net operating cash runway',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Operating Inflow', value: formatINR(inflow), subLabel: 'Cash & receipts collected', tone: 'emerald' },
        { label: 'Operating Outflow', value: formatINR(outflow), subLabel: `Operating OpEx: ${formatINR(expensesOnly)}`, tone: 'rose' },
        { label: 'Net Operating Flow', value: formatINR(netCf), subLabel: netCf >= 0 ? 'Cash flow positive' : 'Net cash burn', tone: netCf >= 0 ? 'primary' : 'amber' },
        { label: 'Cash Flow Vouchers', value: formatNum(rows.length), subLabel: `${byExpenseHead.size} expense category(ies)`, tone: 'violet' },
      ],
      trendTitle: 'Daily Cash Inflow vs Outflow',
      trendSeries: buckets,
      distributionTitle: 'Operating Expenses by Category',
      distribution: buildPercentages(Array.from(byExpenseHead.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, val]) => ({ name, value: val }))),
      tableTitle: 'Cash Flow & Expense Vouchers',
      columns: [
        { key: 'ref', label: 'Voucher #', isMono: true },
        { key: 'type', label: 'Flow Type' },
        { key: 'date', label: 'Date', isMono: true },
        { key: 'head', label: 'Party / Expense Head' },
        { key: 'mode', label: 'Mode' },
        { key: 'amount', label: 'Cash Impact (₹)', align: 'right', isCurrency: true },
      ],
      rows: rows.filter((r) => (r.txn_type === 7 ? Number(r.total_amt || 0) : Number(r.cash_amt || 0)) > 0).slice(0, 35).map((r) => ({
        ref: r.txn_ref_number_char || `#${r.txn_id}`,
        type: cfType(r.txn_type),
        date: String(r.txn_date || '').slice(0, 10),
        head: r.head_name,
        mode: r.pay_mode,
        amount: formatINR(r.txn_type === 7 ? Number(r.total_amt || 0) : Number(r.cash_amt || 0)),
      })),
    };
  }

  // BROADCASTING fallback / default
  const hasCampaignLogs = schema.hasTable('marketing_campaign_logs');
  const logs = hasCampaignLogs
    ? schema.safeAll<any>(
        `SELECT log_id, party_name, phone_number, message_type, status, sent_at
         FROM marketing_campaign_logs
         WHERE DATE(SUBSTR(sent_at, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         ORDER BY sent_at DESC`,
        sDate,
        eDate
      )
    : [];
  const sent = logs.filter((l) => String(l.status).toUpperCase() === 'SENT').length;
  const failed = logs.filter((l) => String(l.status).toUpperCase() === 'FAILED').length;
  for (const l of logs) {
    addBucketPoint(bucketMap, isDaily, l.sent_at, 1, String(l.status).toUpperCase() === 'SENT' ? 1 : 0, 1);
  }
  const byType = new Map<string, number>();
  for (const l of logs) {
    const t = String(l.message_type || 'PROMO_POSTER');
    byType.set(t, (byType.get(t) || 0) + 1);
  }

  return {
    module,
    title: 'WhatsApp & Broadcast Analytics',
    subtitle: 'Campaign dispatch volume, delivery success rate, and recipient message log',
    startDate: sDate,
    endDate: eDate,
    kpis: [
      { label: 'Total Dispatches', value: formatNum(logs.length), subLabel: 'Messages attempted', tone: 'primary' },
      { label: 'Delivered / Sent', value: formatNum(sent), subLabel: `${logs.length > 0 ? round2((sent / logs.length) * 100) : 0}% success rate`, tone: 'emerald' },
      { label: 'Failed / Skipped', value: formatNum(failed), subLabel: 'Delivery errors', tone: 'rose' },
      { label: 'Unique Recipients', value: formatNum(new Set(logs.map((l) => l.phone_number)).size), subLabel: 'Distinct numbers', tone: 'violet' },
    ],
    trendTitle: 'Daily Dispatch Volume',
    trendSeries: buckets,
    distributionTitle: 'Dispatches by Campaign Type',
    distribution: buildPercentages(Array.from(byType.entries()).map(([name, val]) => ({ name: name.replace(/_/g, ' '), value: val }))),
    tableTitle: 'Recent Broadcast Activity',
    columns: [
      { key: 'party', label: 'Party' },
      { key: 'phone', label: 'Phone', isMono: true },
      { key: 'type', label: 'Message Type' },
      { key: 'status', label: 'Status' },
    ],
    rows: logs.slice(0, 20).map((l) => ({
      party: l.party_name || 'Recipient',
      phone: l.phone_number || '-',
      type: String(l.message_type || '').replace(/_/g, ' '),
      status: l.status || 'SENT',
    })),
  };
}
