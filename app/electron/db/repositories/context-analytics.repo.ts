import { SQLiteConnection } from '../connection';
import { cleanYMD, todayLocalYMD } from './reports-suite.repo';
import {
  AnalyticsModuleId,
  ContextAnalyticsKpi,
  ContextAnalyticsResult,
} from '../../../src/types/reports';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatINR(val: number): string {
  const n = Math.round((Number(val) || 0) * 100) / 100;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatNum(val: number): string {
  return (Number(val) || 0).toLocaleString('en-IN');
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function calcGrowth(curr: number, prev: number): number {
  if (prev > 0) return Math.round(((curr - prev) / prev) * 100);
  if (curr > 0) return 100;
  return 0;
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
  const { module, statusFilter } = input;
  const range = resolveDateRange(input.dateFrom, input.dateTo);
  const { sDate, eDate, prevStart, prevEnd, isDaily, buckets, bucketMap } = range;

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
    const txns = conn
      .prepare(
        `SELECT t.txn_id, t.txn_date, t.txn_ref_number_char, t.txn_total_amount, t.txn_cash_amount, t.txn_balance_amount,
                t.txn_status, COALESCE(n.full_name, 'Walk-in / Cash Party') as party_name
         FROM kb_transactions t
         LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
         WHERE t.txn_type IN (${typeList})
           AND t.txn_status != 4
           AND COALESCE(t.is_deleted, 0) = 0
           AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         ORDER BY t.txn_date DESC, t.txn_id DESC`
      )
      .all(sDate, eDate) as any[];

    const prevRow = conn
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN txn_total_amount > 0 THEN txn_total_amount ELSE (txn_cash_amount + txn_balance_amount) END), 0.0) as prev_total
         FROM kb_transactions
         WHERE txn_type IN (${typeList})
           AND txn_status != 4
           AND COALESCE(is_deleted, 0) = 0
           AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`
      )
      .get(prevStart, prevEnd) as any;

    let totalVal = 0;
    let totalCash = 0;
    let totalBal = 0;
    const byParty = new Map<string, { value: number; count: number; cash: number }>();

    for (const t of txns) {
      const amt = Number(t.txn_total_amount) || Number(t.txn_cash_amount || 0) + Number(t.txn_balance_amount || 0);
      const cash = Number(t.txn_cash_amount || 0);
      const bal = Number(t.txn_balance_amount || 0);
      totalVal += amt;
      totalCash += cash;
      totalBal += bal;
      addBucketPoint(bucketMap, isDaily, t.txn_date, amt, cash, 1);

      const pName = String(t.party_name || 'Walk-in / Cash Party');
      const cur = byParty.get(pName) || { value: 0, count: 0, cash: 0 };
      cur.value += amt;
      cur.cash += cash;
      cur.count += 1;
      byParty.set(pName, cur);
    }

    const avgVal = txns.length > 0 ? totalVal / txns.length : 0;
    const growth = calcGrowth(totalVal, Number(prevRow?.prev_total || 0));

    const sortedParties = Array.from(byParty.entries()).sort((a, b) => b[1].value - a[1].value);
    const distribution = buildPercentages(
      sortedParties.slice(0, 8).map(([name, d]) => ({
        name,
        subLabel: `${d.count} voucher(s)`,
        value: d.value,
      }))
    );

    const kpis: [ContextAnalyticsKpi, ContextAnalyticsKpi, ContextAnalyticsKpi, ContextAnalyticsKpi] = [
      {
        label: 'Total Period Volume',
        value: formatINR(totalVal),
        subLabel: `${growth >= 0 ? '+' : ''}${growth}% vs prior period`,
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
        label: cfg.balLabel,
        value: formatINR(totalBal),
        subLabel: `${txns.filter((x) => Number(x.txn_balance_amount || 0) > 0.01).length} open voucher(s)`,
        tone: 'rose',
      },
      {
        label: 'Voucher Count & Avg',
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
      trendTitle: 'Period Value & Realization Trend',
      trendSeries: buckets,
      distributionTitle: `Top ${cfg.partyRole}s Share`,
      distribution,
      tableTitle: `Top ${cfg.partyRole} Breakdown`,
      columns: [
        { key: 'party', label: cfg.partyRole },
        { key: 'vouchers', label: 'Vouchers', align: 'right', isMono: true },
        { key: 'settled', label: cfg.cashLabel, align: 'right', isCurrency: true },
        { key: 'total', label: 'Total Amount (₹)', align: 'right', isCurrency: true },
      ],
      rows: sortedParties.slice(0, 15).map(([name, d]) => ({
        party: name,
        vouchers: d.count,
        settled: formatINR(d.cash),
        total: formatINR(d.value),
      })),
    };
  }

  if (module === 'EXPENSES') {
    const rows = conn
      .prepare(
        `SELECT t.txn_id, t.txn_date, t.txn_total_amount, t.txn_tax_amount,
                COALESCE(c.category_name, 'General Expense') as category_name
         FROM kb_transactions t
         LEFT JOIN kb_expense_categories c ON t.expense_category_id = c.category_id
         WHERE t.txn_type = 7 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
           AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         ORDER BY t.txn_date DESC`
      )
      .all(sDate, eDate) as any[];
    const prevRow = conn
      .prepare(
        `SELECT COALESCE(SUM(txn_total_amount), 0.0) as prev_total
         FROM kb_transactions
         WHERE txn_type = 7 AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
           AND DATE(SUBSTR(txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`
      )
      .get(prevStart, prevEnd) as any;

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
          subLabel: sorted[0] ? formatINR(sorted[0][1].value) : '₹0.00',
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
    const statusClause =
      statusFilter && statusFilter !== 'ALL' ? ' AND UPPER(status) = UPPER(?)' : '';
    const params: any[] = [sDate, eDate];
    if (statusClause) params.push(statusFilter);

    const rows = conn
      .prepare(
        `SELECT order_id, order_code, customer_name, customer_phone, payment_mode, total_amount, status, source, created_at
         FROM online_store_orders
         WHERE DATE(SUBSTR(created_at, 1, 10)) BETWEEN DATE(?) AND DATE(?) ${statusClause}
         ORDER BY created_at DESC`
      )
      .all(...params) as any[];

    const prevRow = conn
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN UPPER(status) != 'CANCELLED' THEN total_amount ELSE 0 END), 0.0) as prev_rev
         FROM online_store_orders
         WHERE DATE(SUBSTR(created_at, 1, 10)) BETWEEN DATE(?) AND DATE(?)`
      )
      .get(prevStart, prevEnd) as any;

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
    const items = conn
      .prepare(
        `SELECT i.item_id, i.item_name, COALESCE(c.category_name, 'General') as category_name,
                COALESCE(osi.is_visible, 0) as is_visible,
                COALESCE(osi.store_price_override, i.item_sale_unit_price, 0) as store_price,
                COALESCE(i.item_stock_quantity, 0) as stock_qty
         FROM kb_items i
         LEFT JOIN online_store_items osi ON i.item_id = osi.item_id
         LEFT JOIN kb_categories c ON i.category_id = c.category_id
         WHERE i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0`
      )
      .all() as any[];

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
        ? ' AND n.amount > 0.01'
        : module === 'PAYABLES'
          ? ' AND n.amount < -0.01'
          : '';
    const parties = conn
      .prepare(
        `SELECT n.name_id, n.full_name, n.phone_number, n.name_type, COALESCE(n.amount, 0.0) as balance,
                COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101, 2) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
                                   AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
                              THEN t.txn_total_amount ELSE 0 END), 0.0) as period_turnover,
                COUNT(CASE WHEN t.txn_type IN (1, 101, 2) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
                                AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
                           THEN 1 END) as period_txns
         FROM kb_names n
         LEFT JOIN kb_transactions t ON n.name_id = t.txn_name_id
         WHERE n.name_is_active = 1 AND COALESCE(n.is_deleted, 0) = 0 ${filterSql}
         GROUP BY n.name_id
         ORDER BY ABS(n.amount) DESC, period_turnover DESC`
      )
      .all(sDate, eDate, sDate, eDate) as any[];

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
      })),
    };
  }

  if (module === 'ITEMS' || module === 'LOW_STOCK') {
    const lowFilter =
      module === 'LOW_STOCK'
        ? ' AND COALESCE(i.item_stock_quantity, 0) <= COALESCE(i.item_min_stock, 0) AND COALESCE(i.item_min_stock, 0) > 0'
        : '';
    const items = conn
      .prepare(
        `SELECT i.item_id, i.item_name, COALESCE(c.category_name, 'General') as category_name,
                COALESCE(i.item_stock_quantity, 0) as stock_qty,
                COALESCE(i.item_min_stock, 0) as min_stock,
                COALESCE(i.item_purchase_unit_price, 0) as purchase_price,
                COALESCE(i.item_sale_unit_price, 0) as sale_price,
                COALESCE(SUM(CASE WHEN t.txn_type IN (1, 101) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
                                   AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
                              THEN l.total_amount ELSE 0 END), 0.0) as period_sales
         FROM kb_items i
         LEFT JOIN kb_categories c ON i.category_id = c.category_id
         LEFT JOIN kb_lineitems l ON l.item_id = i.item_id
         LEFT JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
         WHERE i.item_is_active = 1 AND COALESCE(i.is_deleted, 0) = 0 ${lowFilter}
         GROUP BY i.item_id
         ORDER BY period_sales DESC, (COALESCE(i.item_stock_quantity, 0) * COALESCE(i.item_purchase_unit_price, 0)) DESC`
      )
      .all(sDate, eDate) as any[];

    let stockVal = 0;
    let lowCount = 0;
    let totalSales = 0;
    const byCat = new Map<string, number>();

    for (const it of items) {
      const val = Math.max(0, Number(it.stock_qty || 0)) * Number(it.purchase_price || 0);
      stockVal += val;
      totalSales += Number(it.period_sales || 0);
      if (Number(it.min_stock || 0) > 0 && Number(it.stock_qty || 0) <= Number(it.min_stock || 0)) {
        lowCount += 1;
      }
      const cat = String(it.category_name || 'General');
      byCat.set(cat, (byCat.get(cat) || 0) + val);
    }
    const sortedCats = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]);

    return {
      module,
      title: module === 'LOW_STOCK' ? 'Low Stock & Reorder Analytics' : 'Items & Inventory Analytics',
      subtitle: 'Closing stock cost valuation, category split, reorder alerts, and period item velocity',
      startDate: sDate,
      endDate: eDate,
      kpis: [
        { label: 'Active SKUs', value: formatNum(items.length), subLabel: 'Tracked inventory items', tone: 'primary' },
        { label: 'Closing Stock Value', value: formatINR(stockVal), subLabel: 'Valued at purchase cost', tone: 'emerald' },
        { label: 'Low Stock Alerts', value: formatNum(lowCount), subLabel: 'At or below minimum stock', tone: 'amber' },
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
      tableTitle: 'Inventory Valuation & Sales Breakdown',
      columns: [
        { key: 'item', label: 'Item Name' },
        { key: 'category', label: 'Category' },
        { key: 'stock', label: 'Stock Qty', align: 'right', isMono: true },
        { key: 'stockVal', label: 'Stock Value (₹)', align: 'right', isCurrency: true },
        { key: 'sales', label: 'Period Sales (₹)', align: 'right', isCurrency: true },
      ],
      rows: items.slice(0, 20).map((i) => ({
        item: i.item_name,
        category: i.category_name,
        stock: Number(i.stock_qty || 0),
        stockVal: formatINR(Math.max(0, Number(i.stock_qty || 0)) * Number(i.purchase_price || 0)),
        sales: formatINR(Number(i.period_sales || 0)),
      })),
    };
  }

  if (module === 'WAREHOUSES') {
    const stores = conn
      .prepare(
        `SELECT s.store_id, s.store_name, s.store_code,
                COALESCE(SUM(ss.quantity), 0.0) as total_qty,
                COUNT(DISTINCT CASE WHEN ss.quantity > 0 THEN ss.item_id END) as active_skus,
                COALESCE(SUM(ss.quantity * COALESCE(i.item_purchase_unit_price, 0)), 0.0) as stock_val
         FROM stores s
         LEFT JOIN store_stock ss ON s.store_id = ss.store_id
         LEFT JOIN kb_items i ON ss.item_id = i.item_id
         WHERE s.is_active = 1
         GROUP BY s.store_id
         ORDER BY stock_val DESC`
      )
      .all() as any[];

    const transfersCount = (
      conn
        .prepare(
          `SELECT COUNT(*) as cnt FROM store_transfers WHERE DATE(SUBSTR(transfer_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)`
        )
        .get(sDate, eDate) as any
    )?.cnt || 0;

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
    const batches = conn
      .prepare(
        `SELECT b.batch_id, b.batch_number, i.item_name, b.expiry_date, b.available_qty, b.purchase_price
         FROM kb_item_batches b
         JOIN kb_items i ON b.item_id = i.item_id
         WHERE b.is_active = 1
         ORDER BY COALESCE(b.expiry_date, '9999-12-31') ASC`
      )
      .all() as any[];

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
    const orders = conn
      .prepare(
        `SELECT m.mfg_id, m.mfg_number, m.mfg_date, m.produced_qty, m.total_production_cost, m.unit_cost, i.item_name
         FROM manufacturing_orders m
         LEFT JOIN kb_items i ON m.finished_item_id = i.item_id
         WHERE DATE(SUBSTR(m.mfg_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         ORDER BY m.mfg_date DESC`
      )
      .all(sDate, eDate) as any[];
    const bomsCount = (conn.prepare('SELECT COUNT(*) as cnt FROM item_bom_headers WHERE is_active = 1').get() as any)?.cnt || 0;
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
    const bankClause = isCashOnly ? 't.bank_account_id = 1' : 'COALESCE(t.bank_account_id, 1) != 1';
    const accounts = conn
      .prepare(
        `SELECT account_id, account_display_name, bank_name, current_balance
         FROM kb_bank_accounts
         WHERE is_active = 1 ${isCashOnly ? 'AND account_id = 1' : 'AND account_id != 1'}
         ORDER BY current_balance DESC`
      )
      .all() as any[];

    const txns = conn
      .prepare(
        `SELECT t.txn_id, t.txn_date, t.txn_type, t.txn_ref_number_char, t.txn_cash_amount, t.txn_total_amount,
                COALESCE(b.account_display_name, 'Cash-in-Hand') as account_name
         FROM kb_transactions t
         LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id
         WHERE ${bankClause} AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
           AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         ORDER BY t.txn_date DESC, t.txn_id DESC`
      )
      .all(sDate, eDate) as any[];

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
    const rows = conn
      .prepare(
        `SELECT c.*, COALESCE(n.full_name, 'Party') as party_name
         FROM kb_cheque_register c
         LEFT JOIN kb_names n ON c.party_id = n.name_id
         WHERE DATE(SUBSTR(c.cheque_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         ORDER BY c.cheque_date DESC`
      )
      .all(sDate, eDate) as any[];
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
    const loans = conn.prepare('SELECT * FROM kb_loans ORDER BY current_balance DESC').all() as any[];
    const txns = conn
      .prepare(
        `SELECT * FROM kb_loan_transactions WHERE DATE(SUBSTR(payment_date, 1, 10)) BETWEEN DATE(?) AND DATE(?) ORDER BY payment_date DESC`
      )
      .all(sDate, eDate) as any[];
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
    const assets = conn.prepare('SELECT * FROM kb_fixed_assets ORDER BY current_value DESC').all() as any[];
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
    const entries = conn
      .prepare(
        `SELECT je.entry_id, je.entry_number, je.entry_date, je.notes,
                COALESCE(SUM(jl.debit_amount), 0.0) as total_debit,
                COALESCE(SUM(jl.credit_amount), 0.0) as total_credit
         FROM journal_entries je
         LEFT JOIN journal_entry_lines jl ON je.entry_id = jl.entry_id
         WHERE DATE(SUBSTR(je.entry_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         GROUP BY je.entry_id
         ORDER BY je.entry_date DESC`
      )
      .all(sDate, eDate) as any[];

    const topLedgers = conn
      .prepare(
        `SELECT ca.account_name, ca.account_type,
                COALESCE(SUM(jl.debit_amount), 0.0) as dr,
                COALESCE(SUM(jl.credit_amount), 0.0) as cr
         FROM journal_entry_lines jl
         JOIN journal_entries je ON jl.entry_id = je.entry_id
         JOIN chart_of_accounts ca ON jl.account_id = ca.account_id
         WHERE DATE(SUBSTR(je.entry_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
         GROUP BY ca.account_id
         ORDER BY (dr + cr) DESC
         LIMIT 12`
      )
      .all(sDate, eDate) as any[];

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

  // BROADCASTING fallback / default
  const logs = conn
    .prepare(
      `SELECT log_id, party_name, phone_number, message_type, status, sent_at
       FROM marketing_campaign_logs
       WHERE DATE(SUBSTR(sent_at, 1, 10)) BETWEEN DATE(?) AND DATE(?)
       ORDER BY sent_at DESC`
    )
    .all(sDate, eDate) as any[];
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
