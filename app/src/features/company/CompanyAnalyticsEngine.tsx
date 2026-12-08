import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  Layers,
  MessageSquare,
  Package,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  Warehouse,
  Wifi,
  Wrench,
} from 'lucide-react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import {
  CompanyAnalyticsDrilldownKey,
  CompanyHubAnalytics,
  CompanyHubAnalyticsPeriod,
} from '../../types/company-hub';
import { AnalyticsModuleId } from '../../types/reports';
import { useUIStore } from '../../store/ui.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { toLocalYMD } from '../../utils/date';
import { getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';

const formatINR = (amount: number): string => {
  const meta = getBaseCurrencyMeta();
  return `${meta.symbol}${(Number(amount) || 0).toLocaleString(meta.locale, {
    maximumFractionDigits: 2,
  })}`;
};

interface CompanyAnalyticsEngineProps {
  companyName: string;
  onNotify?: (msg: string, isError?: boolean) => void;
  period?: CompanyHubAnalyticsPeriod;
  onPeriodChange?: (p: CompanyHubAnalyticsPeriod) => void;
  customStart?: string;
  onCustomStartChange?: (d: string) => void;
  customEnd?: string;
  onCustomEndChange?: (d: string) => void;
  showTableCounts?: boolean;
  onShowTableCountsChange?: React.Dispatch<React.SetStateAction<boolean>>;
}

const PERIOD_OPTIONS: Array<{ id: CompanyHubAnalyticsPeriod; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'this_fy', label: 'This Financial Year' },
  { id: 'all_time', label: 'All Time' },
];

export const CompanyAnalyticsEngine: React.FC<CompanyAnalyticsEngineProps> = ({
  companyName,
  onNotify,
  period: propPeriod,
  onPeriodChange,
  customStart: propCustomStart,
  onCustomStartChange,
  customEnd: propCustomEnd,
  onCustomEndChange,
  showTableCounts: propShowTableCounts,
  onShowTableCountsChange,
}) => {
  useActiveCurrencySymbol();
  const { setCurrentRoute, openPageAnalytics, setCompanyHubTargetTab } = useUIStore();
  const openWhatsAppShare = useWhatsAppShareStore((s) => s.openWhatsAppShare);
  const [localPeriod, setLocalPeriod] = useState<CompanyHubAnalyticsPeriod>('this_fy');
  const [localCustomStart, setLocalCustomStart] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [localCustomEnd, setLocalCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [analytics, setAnalytics] = useState<CompanyHubAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [localShowTableCounts, setLocalShowTableCounts] = useState(false);

  const period = propPeriod ?? localPeriod;
  const setPeriod = onPeriodChange ?? setLocalPeriod;
  const customStart = propCustomStart ?? localCustomStart;
  const setCustomStart = onCustomStartChange ?? setLocalCustomStart;
  const customEnd = propCustomEnd ?? localCustomEnd;
  const setCustomEnd = onCustomEndChange ?? setLocalCustomEnd;
  const showTableCounts = propShowTableCounts ?? localShowTableCounts;
  const setShowTableCounts = onShowTableCountsChange ?? setLocalShowTableCounts;
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [healingBusy, setHealingBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const openAnalyticsPage = useCallback(
    (metricKey: CompanyAnalyticsDrilldownKey, monthKey?: string) => {
      const configMap: Record<
        CompanyAnalyticsDrilldownKey,
        { module: AnalyticsModuleId; title: string; subtitle: string }
      > = {
        gross_revenue: {
          module: 'COMPANY_REVENUE',
          title: 'Gross Sales & POS Revenue Analytics',
          subtitle: 'Combined Sale Invoice + POS Terminal billing velocity, collections, and top buyers',
        },
        net_profit: {
          module: 'COMPANY_PROFIT',
          title: 'Profitability & Net Margin Analytics',
          subtitle: 'Net revenue after returns, estimated COGS, operating expenses, and net profit margin',
        },
        receivables_payables: {
          module: 'COMPANY_AR_AP',
          title: 'Receivables vs Payables Analytics',
          subtitle: 'Net working credit exposure across customer dues (AR) and supplier obligations (AP)',
        },
        cash_bank_liquidity: {
          module: 'COMPANY_LIQUIDITY',
          title: 'Cash, Bank & Liquidity Analytics',
          subtitle: 'Combined cash drawer & bank account balances with period inflow/outflow tracking',
        },
        inventory_valuation: {
          module: 'ITEMS',
          title: 'Inventory Valuation & SKU Analytics',
          subtitle: 'Closing stock cost valuation, category split, reorder alerts, and period item velocity',
        },
        gst_liability: {
          module: 'COMPANY_GST',
          title: 'GST Liability & B2B / B2C Tax Analytics',
          subtitle: 'Output GST collected vs Purchase Input Tax Credit (ITC) and compliance breakdown',
        },
        monthly_trend: {
          module: 'COMPANY_REVENUE',
          title: monthKey ? `Monthly Revenue & Billing (${monthKey})` : 'Monthly Revenue Trend Analytics',
          subtitle: 'Itemized invoices, POS counter sales, collections, and buyer distribution',
        },
        payment_mix: {
          module: 'COMPANY_PAYMENT_MIX',
          title: 'Payment Mode Breakdown Analytics',
          subtitle: 'Settlement preferences across Cash, UPI, Bank Transfer, Card, and Credit billing',
        },
        top_customers: {
          module: 'COMPANY_TOP_CUSTOMERS',
          title: 'Top Customers Leaderboard Analytics',
          subtitle: 'Top buying customers, bill counts, and collectible receivables',
        },
        top_products: {
          module: 'COMPANY_TOP_PRODUCTS',
          title: 'Top Items by Margin & Profit Analytics',
          subtitle: 'Live product revenue vs purchase-cost COGS and gross profit margin per SKU',
        },
        warehouse_stock: {
          module: 'WAREHOUSES',
          title: 'Godowns & Stock Health Analytics',
          subtitle: 'Multi-store stock distribution, godown valuation, and inter-warehouse transfers',
        },
        sales_dynamics: {
          module: 'COMPANY_SALES_DYNAMICS',
          title: 'Sales Dynamics, Peak Days & Margin Leakage',
          subtitle: 'Weekday sales cadence, invoice discounts granted, and credit note return impact',
        },
        dead_stock: {
          module: 'COMPANY_DEAD_STOCK',
          title: 'Inventory ABC & 60+ Day Dead Stock Analytics',
          subtitle: 'Capital locked in slow-moving or unsold SKUs with zero sales in the past 60 days',
        },
        customer_rfm: {
          module: 'COMPANY_CUSTOMER_RFM',
          title: 'Customer RFM Retention & Churn Radar',
          subtitle: 'Customer recency, VIP champions, and 45+ day win-back opportunities',
        },
        ageing_overdue: {
          module: 'COMPANY_AGEING',
          title: 'Receivables Ageing & Overdue Recovery Analytics',
          subtitle: 'Customer balance ageing across 0-30, 31-60, 61-90, and 90+ day buckets',
        },
        expenses_cashflow: {
          module: 'COMPANY_CASHFLOW',
          title: 'Operating Cash Flow & Expense Burn Analytics',
          subtitle: 'Cash inflows, supplier payouts, operating expenses, and net operating cash runway',
        },
      };

      const target = configMap[metricKey];
      let dateFrom = analytics?.startDate || (period === 'custom' ? customStart : undefined);
      let dateTo = analytics?.endDate || (period === 'custom' ? customEnd : undefined);

      if (monthKey && /^\d{4}-\d{2}$/.test(monthKey)) {
        const [yr, mo] = monthKey.split('-').map(Number);
        const lastDay = toLocalYMD(new Date(yr, mo, 0));
        dateFrom = `${monthKey}-01`;
        dateTo = lastDay;
      }

      setCompanyHubTargetTab('health');
      openPageAnalytics({
        module: target.module,
        title: target.title,
        subtitle: target.subtitle,
        sourceRoute: 'my-company',
        sourceLabel: 'Business Analytics',
        dateFrom,
        dateTo,
      });
    },
    [analytics?.endDate, analytics?.startDate, customEnd, customStart, openPageAnalytics, period, setCompanyHubTargetTab]
  );

  const loadAnalytics = useCallback(
    async (targetPeriod: CompanyHubAnalyticsPeriod, sDate?: string, eDate?: string) => {
      setLoading(true);
      try {
        const res = await window.api?.getCompanyHubAnalytics?.(
          targetPeriod,
          targetPeriod === 'custom' ? sDate : undefined,
          targetPeriod === 'custom' ? eDate : undefined
        );
        if (res?.success && res.analytics) {
          setAnalytics(res.analytics);
        }
      } catch (err) {
        console.error('[CompanyAnalyticsEngine] failed to load:', err);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadAnalytics(period, customStart, customEnd);
  }, [period, customStart, customEnd, loadAnalytics]);

  const handleVerifyAndHeal = async () => {
    setHealingBusy(true);
    try {
      const scanRes = await window.api?.verifyData?.();
      const totalIssues = Number(scanRes?.report?.totalIssues || 0);
      if (totalIssues > 0) {
        const fixRes = await window.api?.autoFixDataIssues?.();
        const repairedTotal =
          Number(fixRes?.fixed_negative_stock || 0) +
          Number(fixRes?.reconciled_warehouse_items || 0) +
          Number(fixRes?.removed_orphan_lines || 0) +
          Number(fixRes?.reconciled_party_balances || 0) +
          Number(fixRes?.fixed_hsn || 0);
        onNotify?.(
          `Integrity check complete: repaired ${repairedTotal || totalIssues} issue(s).`
        );
      } else {
        onNotify?.('Database integrity verified: 0 structural anomalies found.');
      }
      await loadAnalytics(period);
    } catch (err: any) {
      onNotify?.(err?.message || 'Verification failed', true);
    } finally {
      setHealingBusy(false);
    }
  };

  const handleRunCloudBackup = async () => {
    setBackupBusy(true);
    try {
      const gStatus = await window.api?.getGoogleCloudStatus?.();
      if (gStatus?.isConnected) {
        const res = await window.api?.createGoogleCloudBackup?.();
        if (res?.success) {
          onNotify?.('Encrypted cloud snapshot uploaded to Google Drive!');
          await loadAnalytics(period);
          return;
        }
        onNotify?.(res?.error || 'Cloud upload failed; saving local backup instead.', true);
      }
      const localRes = await window.api?.backupCompany?.();
      if (localRes?.success) {
        onNotify?.(`Local snapshot saved to ${localRes.backupPath}`);
        await loadAnalytics(period);
      } else {
        onNotify?.(localRes?.error || 'Backup failed', true);
      }
    } catch (err: any) {
      onNotify?.(err?.message || 'Backup failed', true);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (!analytics) return;
    const rows: string[][] = [
      ['Company Business & System Analytics Export', companyName],
      ['Period', `${analytics.periodLabel} (${analytics.startDate} to ${analytics.endDate})`],
      [],
      ['KPI Metric', 'Value'],
      ['Gross Revenue (Sale + POS)', String(analytics.kpis.grossRevenue)],
      ['POS Terminal Revenue', String(analytics.kpis.posRevenue)],
      ['Sale Returns', String(analytics.kpis.saleReturns)],
      ['Net Revenue', String(analytics.kpis.netRevenue)],
      ['COGS Estimate', String(analytics.kpis.cogs)],
      ['Expenses', String(analytics.kpis.expenses)],
      ['Estimated Net Profit', String(analytics.kpis.netProfit)],
      ['Net Margin %', `${analytics.kpis.netMarginPercent}%`],
      ['Total Receivables', String(analytics.kpis.receivables)],
      ['Total Payables', String(analytics.kpis.payables)],
      ['Cash + Bank Liquidity', String(analytics.kpis.totalLiquidity)],
      ['Inventory Valuation', String(analytics.kpis.inventoryValuation)],
      ['Net GST Liability', String(analytics.kpis.netGstLiability)],
      [],
      ['Month', 'Revenue', 'Purchase & Expense', 'Net'],
      ...analytics.monthlyTrend.map((m) => [
        m.label,
        String(m.revenue),
        String(m.purchaseAndExpense),
        String(m.netProfit),
      ]),
      [],
      ['Table Name', 'Label', 'Row Count'],
      ...analytics.systemWorkings.tableRowCounts.map((t) => [t.tableName, t.label, String(t.rowCount)]),
    ];
    const csv = rows
      .map((cols) => cols.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${companyName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Analytics_${analytics.period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('Analytics report exported to CSV.');
  };

  if (loading && !analytics) {
    return (
      <div className="p-10 text-center text-sm text-muted-foreground flex flex-col items-center gap-3">
        <RefreshCw className="w-6 h-6 animate-spin text-primary" />
        <span>Computing live SQLite financial &amp; engine telemetry...</span>
      </div>
    );
  }

  const k = analytics?.kpis;
  const sys = analytics?.systemWorkings;
  const maxChartVal = Math.max(
    1,
    ...(analytics?.monthlyTrend.map((m) => Math.max(m.revenue, m.purchaseAndExpense)) || [1])
  );

  return (
    <div className="space-y-6">
      {/* Spacious Control & Date-Range Strip */}
      <div className="bg-card border border-border rounded-xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-600" />
              <span>Deep Business Intelligence &amp; Internal App Workings</span>
              {analytics && (
                <Badge variant="outline" className="text-[10px] font-mono">
                  {analytics.periodLabel}
                </Badge>
              )}
            </h2>
            <p className="text-[12px] text-muted-foreground mt-0.5">
              Click any KPI card, bar, or analysis panel below to inspect live itemized SQLite records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadAnalytics(period, customStart, customEnd)}
              className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export CSV</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg text-[13px] font-semibold gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-indigo-600" />
              <span>Print PDF</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-border/60">
          <div className="flex flex-wrap items-center gap-1.5 bg-secondary/60 p-1.5 rounded-xl border border-border text-xs font-semibold">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                  period === opt.id
                    ? 'bg-blue-600 text-white shadow-xs font-bold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-background/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <DateRangePickers
              startDate={customStart}
              endDate={customEnd}
              onStartChange={(val) => {
                setCustomStart(val);
                setPeriod('custom');
              }}
              onEndChange={(val) => {
                setCustomEnd(val);
                setPeriod('custom');
              }}
              variant="compact"
            />
          </div>
        </div>
      </div>

      {/* Section A: 6 Clickable Financial KPIs */}
      {k && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Card
            onClick={() => openAnalyticsPage('gross_revenue')}
            className="p-4 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-blue-500/60 hover:shadow-md transition-all cursor-pointer shadow-xs space-y-2 group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span>Gross Sales &amp; POS Revenue</span>
              <span className="h-8 w-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <CurrencyIcon className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-2xl font-black text-foreground tabular-nums">
              {formatINR(k.grossRevenue)}
            </div>
            <div className="text-[11px] text-muted-foreground flex items-center justify-between">
              <span>
                {k.invoiceCount} bill{k.invoiceCount === 1 ? '' : 's'} ({k.posCount} POS)
              </span>
              {k.posRevenue > 0 && (
                <span className="text-blue-600 font-semibold">POS: {formatINR(k.posRevenue)}</span>
              )}
            </div>
            <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 pt-1 inline-flex items-center gap-1 group-hover:underline">
              <span>Open Full Analytics</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
          </Card>

          <Card
            onClick={() => openAnalyticsPage('net_profit')}
            className="p-4 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-emerald-500/60 hover:shadow-md transition-all cursor-pointer shadow-xs space-y-2 group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span>Estimated Net Profit</span>
              <span className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
            </div>
            <div
              className={`text-2xl font-black tabular-nums ${
                k.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'
              }`}
            >
              {formatINR(k.netProfit)}
            </div>
            <div className="text-[11px] text-muted-foreground flex items-center justify-between">
              <span>Margin: {k.netMarginPercent.toFixed(1)}%</span>
              <span>Exp: {formatINR(k.expenses)}</span>
            </div>
            <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 pt-1 inline-flex items-center gap-1 group-hover:underline">
              <span>Open Full Analytics</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
          </Card>

          <Card
            onClick={() => openAnalyticsPage('receivables_payables')}
            className="p-4 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-amber-500/60 hover:shadow-md transition-all cursor-pointer shadow-xs space-y-2 group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span>Receivables vs Payables</span>
              <span className="h-8 w-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Users className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-lg font-black text-foreground tabular-nums flex items-baseline gap-2">
              <span className="text-emerald-600">{formatINR(k.receivables)}</span>
              <span className="text-xs text-muted-foreground font-normal">/</span>
              <span className="text-rose-600">{formatINR(k.payables)}</span>
            </div>
            <div className="text-[11px] text-muted-foreground">
              Net Working Position: {formatINR(k.receivables - k.payables)}
            </div>
            <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 pt-1 inline-flex items-center gap-1 group-hover:underline">
              <span>Open Full Analytics</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
          </Card>

          <Card
            onClick={() => openAnalyticsPage('cash_bank_liquidity')}
            className="p-4 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-cyan-500/60 hover:shadow-md transition-all cursor-pointer shadow-xs space-y-2 group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span>Cash &amp; Bank Liquidity</span>
              <span className="h-8 w-8 rounded-lg bg-cyan-50 dark:bg-cyan-950/50 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                <Wallet className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-2xl font-black text-foreground tabular-nums">
              {formatINR(k.totalLiquidity)}
            </div>
            <div className="text-[11px] text-muted-foreground flex items-center justify-between">
              <span>Cash: {formatINR(k.cashInHand)}</span>
              <span>Bank: {formatINR(k.bankBalance)}</span>
            </div>
            <div className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 pt-1 inline-flex items-center gap-1 group-hover:underline">
              <span>Open Full Analytics</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
          </Card>

          <Card
            onClick={() => openAnalyticsPage('inventory_valuation')}
            className="p-4 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-purple-500/60 hover:shadow-md transition-all cursor-pointer shadow-xs space-y-2 group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span>Inventory Valuation</span>
              <span className="h-8 w-8 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                <Package className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-2xl font-black text-foreground tabular-nums">
              {formatINR(k.inventoryValuation)}
            </div>
            <div className="text-[11px] text-muted-foreground flex items-center justify-between">
              <span>{k.activeSkus} active SKUs</span>
              <span className={k.lowStockItems > 0 ? 'text-amber-600 font-semibold' : ''}>
                {k.lowStockItems} low stock
              </span>
            </div>
            <div className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 pt-1 inline-flex items-center gap-1 group-hover:underline">
              <span>Open Full Analytics</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
          </Card>

          <Card
            onClick={() => openAnalyticsPage('gst_liability')}
            className="p-4 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-indigo-500/60 hover:shadow-md transition-all cursor-pointer shadow-xs space-y-2 group"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
              <span>Net GST Liability</span>
              <span className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Layers className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-2xl font-black text-foreground tabular-nums">
              {formatINR(k.netGstLiability)}
            </div>
            <div className="text-[11px] text-muted-foreground flex items-center justify-between">
              <span>Out: {formatINR(k.outputGst)}</span>
              <span>ITC: {formatINR(k.inputGst)}</span>
            </div>
            <div className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 pt-1 inline-flex items-center gap-1 group-hover:underline">
              <span>Open Full Analytics</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
          </Card>
        </div>
      )}

      {/* Section B: 12-Month Trend & Payment Mode Mix */}
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 p-5 bg-card border-border shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  12-Month Revenue vs Purchase &amp; Expense Trend
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Live SQLite monthly aggregation across invoices, POS sales, purchases &amp; expenses
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-foreground">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" /> Revenue
                </span>
                <span className="flex items-center gap-1.5 font-semibold text-foreground">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-400 inline-block" /> Outgo
                </span>
              </div>
            </div>

            <div className="relative pt-2">
              <div className="grid grid-cols-12 gap-2 items-end h-52 border-b border-border pb-1">
                {analytics.monthlyTrend.map((m) => {
                  const revH = Math.max(2, Math.round((m.revenue / maxChartVal) * 100));
                  const expH = Math.max(2, Math.round((m.purchaseAndExpense / maxChartVal) * 100));
                  const isHovered = hoveredMonth === m.monthKey;
                  return (
                    <div
                      key={m.monthKey}
                      onMouseEnter={() => setHoveredMonth(m.monthKey)}
                      onMouseLeave={() => setHoveredMonth(null)}
                      onClick={() => openAnalyticsPage('monthly_trend', m.monthKey)}
                      title={`Click to open full analytics for ${m.label}`}
                      className="flex flex-col items-center justify-end h-full group relative cursor-pointer"
                    >
                      {isHovered && (
                        <div className="absolute -top-2 left-1/2 -translate-x-1/2 -translate-y-full z-20 bg-slate-900 text-white text-[10px] rounded-lg px-2.5 py-1.5 shadow-lg whitespace-nowrap pointer-events-none">
                          <div className="font-bold">{m.label}</div>
                          <div className="text-blue-300">Rev: {formatINR(m.revenue)}</div>
                          <div className="text-rose-300">Out: {formatINR(m.purchaseAndExpense)}</div>
                        </div>
                      )}
                      <div className="w-full flex items-end justify-center gap-0.5 h-44">
                        <div
                          style={{ height: `${m.revenue > 0 ? revH : 2}%` }}
                          className="w-2.5 sm:w-3 rounded-t bg-blue-600/90 group-hover:bg-blue-500 transition-all"
                        />
                        <div
                          style={{ height: `${m.purchaseAndExpense > 0 ? expH : 2}%` }}
                          className="w-2.5 sm:w-3 rounded-t bg-rose-400/80 group-hover:bg-rose-400 transition-all"
                        />
                      </div>
                      <span className="text-[9px] font-medium text-muted-foreground mt-1 truncate max-w-full">
                        {m.label.split(' ')[0]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card
            onClick={() => openAnalyticsPage('payment_mix')}
            className="p-5 bg-card border-border hover:border-blue-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground">Payment Mode Breakdown</h3>
              <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 group-hover:underline">
                <span>Open Analytics</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
            {analytics.paymentMix.length === 0 ? (
              <div className="text-xs text-muted-foreground py-8 text-center">
                No settled or credit sales found in {analytics.periodLabel}.
              </div>
            ) : (
              <div className="space-y-3">
                {analytics.paymentMix.map((pm, idx) => {
                  const barColors = [
                    'bg-blue-600',
                    'bg-emerald-500',
                    'bg-purple-500',
                    'bg-amber-500',
                    'bg-rose-500',
                  ];
                  return (
                    <div key={pm.mode} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">{pm.mode}</span>
                        <span className="font-mono font-bold text-foreground">
                          {formatINR(pm.amount)} ({pm.percent}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-secondary overflow-hidden">
                        <div
                          className={`h-full rounded-full ${barColors[idx % barColors.length]}`}
                          style={{ width: `${Math.min(100, Math.max(3, pm.percent))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Section C: Top 5 Customers, Top 5 Products, Godown Stock Health */}
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card
            onClick={() => openAnalyticsPage('top_customers')}
            className="p-5 bg-card border-border hover:border-blue-500/50 transition-all cursor-pointer shadow-xs space-y-3 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                <span>Top 5 Customers</span>
              </h3>
              <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5 group-hover:underline">
                <span>Open</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
            {analytics.topCustomers.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No customer invoices in period.</p>
            ) : (
              <div className="divide-y divide-border/60 text-xs">
                {analytics.topCustomers.map((c, idx) => (
                  <div key={c.partyId} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">
                        #{idx + 1} {c.partyName}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {c.invoiceCount} bill{c.invoiceCount === 1 ? '' : 's'}
                        {c.outstandingBalance > 0 ? ` • Due ${formatINR(c.outstandingBalance)}` : ''}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-emerald-600 shrink-0">
                      {formatINR(c.totalSales)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            onClick={() => openAnalyticsPage('top_products')}
            className="p-5 bg-card border-border hover:border-purple-500/50 transition-all cursor-pointer shadow-xs space-y-3 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Package className="w-4 h-4 text-purple-600" />
                <span>Top 5 Items by Margin</span>
              </h3>
              <span className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 inline-flex items-center gap-0.5 group-hover:underline">
                <span>Open</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
            {analytics.topProducts.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No item movement in period.</p>
            ) : (
              <div className="divide-y divide-border/60 text-xs">
                {analytics.topProducts.map((item, idx) => (
                  <div key={`${item.itemId}_${idx}`} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">
                        #{idx + 1} {item.itemName}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        Qty: {item.qtySold} • Sales: {formatINR(item.revenue)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-foreground">
                        {formatINR(item.estimatedProfit)}
                      </div>
                      <div className="text-[10px] text-emerald-600 font-semibold">
                        {item.marginPercent}% margin
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            onClick={() => openAnalyticsPage('warehouse_stock')}
            className="p-5 bg-card border-border hover:border-amber-500/50 transition-all cursor-pointer shadow-xs space-y-3 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Warehouse className="w-4 h-4 text-amber-600" />
                <span>Godown Stock Health</span>
              </h3>
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5 group-hover:underline">
                <span>Open</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
            <div className="divide-y divide-border/60 text-xs">
              {analytics.warehouseHealth.map((w) => (
                <div key={w.storeId} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground truncate">{w.storeName}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {w.skuCount} SKUs • {w.totalQty} units
                      {w.lowStockCount > 0 && (
                        <span className="text-amber-600 font-semibold"> • {w.lowStockCount} low</span>
                      )}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-foreground shrink-0">
                    {formatINR(w.stockValue)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Executive Ratios Strip (Clickable -> Opens Full Analytics Page) */}
      {k && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <Card
            onClick={() => openAnalyticsPage('top_products')}
            className="p-3.5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-emerald-500/50 hover:shadow-sm cursor-pointer shadow-xs transition-all"
          >
            <div className="text-[10px] font-bold uppercase text-muted-foreground">Gross Margin</div>
            <div className="text-base font-black text-emerald-600 mt-0.5 tabular-nums">
              {k.grossMarginPercent.toFixed(1)}%
            </div>
            <div className="text-[10px] text-muted-foreground">COGS {formatINR(k.cogs)}</div>
          </Card>
          <Card
            onClick={() => openAnalyticsPage('expenses_cashflow')}
            className="p-3.5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-blue-500/50 hover:shadow-sm cursor-pointer shadow-xs transition-all"
          >
            <div className="text-[10px] font-bold uppercase text-muted-foreground">OpEx Ratio</div>
            <div className="text-base font-black text-foreground mt-0.5 tabular-nums">
              {k.opexRatioPercent.toFixed(1)}%
            </div>
            <div className="text-[10px] text-muted-foreground">Expenses {formatINR(k.expenses)}</div>
          </Card>
          <Card
            onClick={() => openAnalyticsPage('gross_revenue')}
            className="p-3.5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-blue-500/50 hover:shadow-sm cursor-pointer shadow-xs transition-all"
          >
            <div className="text-[10px] font-bold uppercase text-muted-foreground">Avg Order Value</div>
            <div className="text-base font-black text-blue-600 mt-0.5 tabular-nums">
              {formatINR(k.averageOrderValue)}
            </div>
            <div className="text-[10px] text-muted-foreground">{k.invoiceCount} total bills</div>
          </Card>
          <Card
            onClick={() => openAnalyticsPage('cash_bank_liquidity')}
            className="p-3.5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-cyan-500/50 hover:shadow-sm cursor-pointer shadow-xs transition-all"
          >
            <div className="text-[10px] font-bold uppercase text-muted-foreground">Working Capital</div>
            <div className="text-base font-black text-foreground mt-0.5 tabular-nums">
              {formatINR(k.netWorkingCapital)}
            </div>
            <div className="text-[10px] text-muted-foreground">Cash + AR + Stock - AP</div>
          </Card>
          <Card
            onClick={() => openAnalyticsPage('ageing_overdue')}
            className="p-3.5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-amber-500/50 hover:shadow-sm cursor-pointer shadow-xs transition-all"
          >
            <div className="text-[10px] font-bold uppercase text-muted-foreground">DSO / DPO Cycle</div>
            <div className="text-base font-black text-foreground mt-0.5 tabular-nums">
              {k.dsoDays}d / {k.dpoDays}d
            </div>
            <div className="text-[10px] text-muted-foreground">Collection vs Payables</div>
          </Card>
          <Card
            onClick={() => openAnalyticsPage('expenses_cashflow')}
            className="p-3.5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-cyan-500/50 hover:shadow-sm cursor-pointer shadow-xs transition-all"
          >
            <div className="text-[10px] font-bold uppercase text-muted-foreground">Cash Runway</div>
            <div className="text-base font-black text-cyan-600 mt-0.5 tabular-nums">
              {k.cashRunwayDays !== null ? `${k.cashRunwayDays} days` : 'Positive / Zero Burn'}
            </div>
            <div className="text-[10px] text-muted-foreground">At current burn rate</div>
          </Card>
        </div>
      )}

      {/* Deep BI Modules Grid (Peak Hours, ABC/Dead Stock, RFM Churn, Ageing, Cash Flow, GST Split) */}
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 1. Peak Billing Hours, Weekday Pattern & Margin Leakage */}
          <Card
            onClick={() => openAnalyticsPage('sales_dynamics')}
            className="p-5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-blue-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                <span>Sales Dynamics, Peak Days &amp; Discount Leakage</span>
              </h3>
              <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 group-hover:underline">
                <span>Full Analysis ({analytics.salesDynamics.returnRatePercent}% ret)</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-lg bg-secondary/35 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Discounts Given</div>
                <div className="font-mono font-bold text-amber-600 mt-0.5">
                  {formatINR(analytics.salesDynamics.discountLeakageAmount)} ({analytics.salesDynamics.discountRatePercent}%)
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/35 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Returns / Credit Notes</div>
                <div className="font-mono font-bold text-rose-600 mt-0.5">
                  {formatINR(analytics.kpis.saleReturns)} ({analytics.salesDynamics.returnRatePercent}%)
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Revenue by Weekday</div>
              <div className="grid grid-cols-7 gap-1.5 items-end h-20 pt-2">
                {analytics.salesDynamics.peakDays.map((d) => {
                  const maxD = Math.max(1, ...analytics.salesDynamics.peakDays.map((x) => x.amount));
                  const pct = Math.max(8, Math.round((d.amount / maxD) * 100));
                  return (
                    <div key={d.dayLabel} className="flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        className="w-full rounded-t bg-blue-600/80"
                        style={{ height: `${pct}%` }}
                        title={`${d.dayLabel}: ${formatINR(d.amount)} (${d.count} bills)`}
                      />
                      <span className="text-[10px] font-semibold text-muted-foreground">{d.dayLabel}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {analytics.salesDynamics.peakHours.length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-[10px]">
                <span className="font-bold text-muted-foreground">Peak Hours:</span>
                {analytics.salesDynamics.peakHours.map((h) => (
                  <span key={h.hour} className="px-2 py-0.5 rounded bg-secondary border border-border font-mono">
                    {h.hourLabel} ({h.count} • {formatINR(h.amount)})
                  </span>
                ))}
              </div>
            )}
          </Card>

          {/* 2. Inventory ABC Classification & 60+ Day Dead Stock Alert */}
          <Card
            onClick={() => openAnalyticsPage('dead_stock')}
            className="p-5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-purple-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Package className="w-4 h-4 text-purple-600" />
                <span>Inventory ABC &amp; 60+ Day Dead Stock</span>
              </h3>
              <div className="flex items-center gap-2">
                {analytics.inventoryIntelligence.deadStockCount > 0 && (
                  <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[10px]">
                    {analytics.inventoryIntelligence.deadStockCount} Dead SKUs ({formatINR(analytics.inventoryIntelligence.deadStockValue)})
                  </Badge>
                )}
                <span className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 inline-flex items-center gap-1 group-hover:underline">
                  <span>Open Analytics</span>
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">CLASS A (Top 70%)</div>
                <div className="font-bold text-foreground mt-0.5">{analytics.inventoryIntelligence.abcCounts.aCount} items</div>
                <div className="text-[10px] text-muted-foreground">{formatINR(analytics.inventoryIntelligence.abcCounts.aRevenue)}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30">
                <div className="text-[10px] font-bold text-blue-700 dark:text-blue-300">CLASS B (Next 20%)</div>
                <div className="font-bold text-foreground mt-0.5">{analytics.inventoryIntelligence.abcCounts.bCount} items</div>
                <div className="text-[10px] text-muted-foreground">{formatINR(analytics.inventoryIntelligence.abcCounts.bRevenue)}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border">
                <div className="text-[10px] font-bold text-muted-foreground">CLASS C (Tail 10%)</div>
                <div className="font-bold text-foreground mt-0.5">{analytics.inventoryIntelligence.abcCounts.cCount} items</div>
                <div className="text-[10px] text-muted-foreground">{formatINR(analytics.inventoryIntelligence.abcCounts.cRevenue)}</div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">
                Slow / Dead Stock Alert (No Sale in 60+ Days)
              </div>
              {analytics.inventoryIntelligence.deadStockItems.length === 0 ? (
                <p className="text-[11px] text-emerald-600 font-medium py-2">
                  Healthy turnover — zero 60+ day dead stock detected.
                </p>
              ) : (
                <div className="divide-y divide-border/60 max-h-36 overflow-y-auto pr-1">
                  {analytics.inventoryIntelligence.deadStockItems.slice(0, 5).map((d) => (
                    <div key={d.itemId} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{d.itemName}</div>
                        <div className="text-[10px] text-muted-foreground">
                          Qty: {d.qty} • Last sold: {d.lastSoldDate || 'Never sold'}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-amber-600 shrink-0">{formatINR(d.stockValue)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* 3. Customer RFM Retention & 1-Click Win-Back WhatsApp */}
          <Card
            onClick={() => openAnalyticsPage('customer_rfm')}
            className="p-5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-emerald-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-600" />
                <span>Customer RFM &amp; Churn Radar</span>
              </h3>
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 group-hover:underline">
                <span>Full Analysis ({analytics.customerRfm.top5ConcentrationPercent}% Top-5)</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                <div className="text-sm font-black text-emerald-600">{analytics.customerRfm.championsCount}</div>
                <div className="text-[10px] text-muted-foreground">Champions</div>
              </div>
              <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20">
                <div className="text-sm font-black text-blue-600">{analytics.customerRfm.loyalCount}</div>
                <div className="text-[10px] text-muted-foreground">Loyal</div>
              </div>
              <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20">
                <div className="text-sm font-black text-indigo-600">{analytics.customerRfm.newCustomersCount}</div>
                <div className="text-[10px] text-muted-foreground">New</div>
              </div>
              <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20">
                <div className="text-sm font-black text-rose-600">{analytics.customerRfm.atRiskCount}</div>
                <div className="text-[10px] text-muted-foreground">At Risk (45d+)</div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">
                At-Risk Customers (No Purchase in 45+ Days)
              </div>
              {analytics.customerRfm.atRiskCustomers.length === 0 ? (
                <p className="text-[11px] text-muted-foreground py-2">No inactive / at-risk customers right now.</p>
              ) : (
                <div className="divide-y divide-border/60 max-h-40 overflow-y-auto pr-1">
                  {analytics.customerRfm.atRiskCustomers.slice(0, 5).map((c) => (
                    <div key={c.partyId} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{c.partyName}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {c.daysSinceLastOrder}d ago • Lifetime {formatINR(c.totalSales)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          openWhatsAppShare({
                            documentType: 'PARTY_REMINDER',
                            title: `Win-Back Offer — ${c.partyName}`,
                            defaultPartyId: c.partyId,
                            defaultPartyName: c.partyName,
                            defaultPhone: c.phone,
                            defaultMessage: `Hello ${c.partyName}, we miss you at ${companyName}! Enjoy a special welcome-back offer on your next order with us. Visit or reply on WhatsApp to order!`,
                          });
                        }}
                        className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1 shrink-0 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>Win-Back Offer</span>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* 4. Receivables & Payables Ageing + 1-Click UPI Reminder */}
          <Card
            onClick={() => openAnalyticsPage('ageing_overdue')}
            className="p-5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-amber-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <CurrencyIcon className="w-4 h-4 text-amber-600" />
                <span>Receivables &amp; Payables Ageing</span>
              </h3>
              <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 group-hover:underline">
                <span>Full Analysis ({analytics.ageingIntelligence.dsoDays}d DSO)</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2 text-xs">
              {analytics.ageingIntelligence.receivablesBuckets.map((b) => (
                <div key={b.bucket} className="p-2 rounded-lg bg-secondary/35 border border-border">
                  <div className="text-[10px] font-bold text-muted-foreground">{b.bucket}</div>
                  <div className="font-mono font-bold text-foreground mt-0.5 truncate">{formatINR(b.amount)}</div>
                  <div className="text-[10px] text-muted-foreground">{b.partyCount} parties</div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Top Overdue Receivables</div>
              {analytics.ageingIntelligence.topOverdueReceivables.length === 0 ? (
                <p className="text-[11px] text-emerald-600 font-medium py-2">All customer receivables settled!</p>
              ) : (
                <div className="divide-y divide-border/60 max-h-40 overflow-y-auto pr-1">
                  {analytics.ageingIntelligence.topOverdueReceivables.slice(0, 5).map((r) => (
                    <div key={r.partyId} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">
                          {r.partyName}{' '}
                          <span className="text-[10px] font-mono text-amber-600">({r.bucket})</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono">
                          Due: {formatINR(r.amount)} • {r.ageDays}d old
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          openWhatsAppShare({
                            documentType: 'PARTY_REMINDER',
                            title: `Payment Reminder — ${r.partyName}`,
                            defaultPartyId: r.partyId,
                            defaultPartyName: r.partyName,
                            defaultPhone: r.phone,
                            includeUpiQrOption: true,
                            upiAmount: r.amount,
                            defaultMessage: `Hello ${r.partyName}, friendly reminder regarding your outstanding balance of ${formatINR(r.amount)} (${r.ageDays} days) with ${companyName}. Please pay using the attached UPI QR or reply once settled. Thank you!`,
                          });
                        }}
                        className="h-8 px-2.5 rounded-lg text-xs font-semibold gap-1 shrink-0 text-blue-700 dark:text-blue-300 border-blue-500/30"
                      >
                        <Send className="w-3 h-3" />
                        <span>UPI Reminder</span>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* 5. Cash Flow Waterfall & Expense Category Breakdown */}
          <Card
            onClick={() => openAnalyticsPage('expenses_cashflow')}
            className="p-5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-cyan-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Wallet className="w-4 h-4 text-cyan-600" />
                <span>Cash Flow &amp; Operating Expenses</span>
              </h3>
              <span className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 inline-flex items-center gap-1 group-hover:underline">
                <span>Full Analysis ({formatINR(analytics.cashFlowIntelligence.dailyBurnRate)}/d)</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Cash Inflow</div>
                <div className="font-mono font-bold text-foreground mt-0.5">
                  {formatINR(analytics.cashFlowIntelligence.operatingInflow)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20">
                <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">Cash Outflow</div>
                <div className="font-mono font-bold text-foreground mt-0.5">
                  {formatINR(analytics.cashFlowIntelligence.operatingOutflow)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Net Operating</div>
                <div
                  className={`font-mono font-bold mt-0.5 ${
                    analytics.cashFlowIntelligence.netOperatingCashFlow >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {formatINR(analytics.cashFlowIntelligence.netOperatingCashFlow)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Top Expense Heads</div>
              {analytics.cashFlowIntelligence.expenseCategories.length === 0 ? (
                <p className="text-[11px] text-muted-foreground py-2">No expenses recorded in this period.</p>
              ) : (
                <div className="space-y-1.5">
                  {analytics.cashFlowIntelligence.expenseCategories.map((ex) => (
                    <div key={ex.category} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-foreground truncate">{ex.category}</span>
                        <span className="font-mono text-muted-foreground">
                          {formatINR(ex.amount)} ({ex.percent}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                        <div className="h-full bg-cyan-600 rounded-full" style={{ width: `${Math.min(100, ex.percent)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* 6. GST Output vs Input ITC & B2B/B2C Breakdown */}
          <Card
            onClick={() => openAnalyticsPage('gst_liability')}
            className="p-5 rounded-xl bg-white dark:bg-card border-slate-200/90 dark:border-border hover:border-indigo-500/50 transition-all cursor-pointer shadow-xs space-y-4 group"
          >
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-600" />
                <span>GST Liability &amp; B2B / B2C Tax Mix</span>
              </h3>
              <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 group-hover:underline">
                <span>Full Analysis ({analytics.taxCompliance.hsnSummaryCount} HSN)</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-secondary/35 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">
                  B2B (GSTIN Verified)
                </div>
                <div className="font-mono font-bold text-foreground mt-0.5">
                  {formatINR(analytics.taxCompliance.b2bRevenue)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {analytics.taxCompliance.b2bCount} tax invoices
                </div>
              </div>
              <div className="p-3 rounded-lg bg-secondary/35 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">
                  B2C / Walk-in Retail
                </div>
                <div className="font-mono font-bold text-foreground mt-0.5">
                  {formatINR(analytics.taxCompliance.b2cRevenue)}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {analytics.taxCompliance.b2cCount} retail invoices
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs text-center">
              <div className="p-2 rounded-lg bg-secondary/25 border border-border">
                <div className="text-[10px] font-bold text-muted-foreground">CGST Out</div>
                <div className="font-mono font-bold text-foreground mt-0.5">{formatINR(analytics.taxCompliance.cgstOutput)}</div>
              </div>
              <div className="p-2 rounded-lg bg-secondary/25 border border-border">
                <div className="text-[10px] font-bold text-muted-foreground">SGST Out</div>
                <div className="font-mono font-bold text-foreground mt-0.5">{formatINR(analytics.taxCompliance.sgstOutput)}</div>
              </div>
              <div className="p-2 rounded-lg bg-secondary/25 border border-border">
                <div className="text-[10px] font-bold text-muted-foreground">IGST Out</div>
                <div className="font-mono font-bold text-foreground mt-0.5">{formatINR(analytics.taxCompliance.igstOutput)}</div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Section D: Internal App Workings & SQLite Diagnostics */}
      {sys && (
        <Card className="p-5 bg-card border-border shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-600" />
                <span>Internal App Workings, Engine Health &amp; Live Subsystems</span>
              </h3>
              <p className="text-[11px] text-muted-foreground font-mono truncate max-w-2xl mt-0.5">
                {sys.databasePath || 'In-memory SQLite connection'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={healingBusy}
                onClick={handleVerifyAndHeal}
                className="text-xs h-8 gap-1.5"
              >
                <Wrench className={`w-3.5 h-3.5 text-amber-600 ${healingBusy ? 'animate-spin' : ''}`} />
                <span>{healingBusy ? 'Verifying...' : 'Verify & Auto-Heal Data'}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={backupBusy}
                onClick={handleRunCloudBackup}
                className="text-xs h-8 gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{backupBusy ? 'Backing Up...' : 'Run Cloud Backup Now'}</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                <Activity className="w-3 h-3 text-emerald-600" /> SQLite Engine
              </div>
              <div className="font-bold text-foreground mt-1">
                WAL • {sys.latencyMs}ms • {(sys.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                {sys.tablesCount} tables • {sys.taxesCount} GST slabs
              </div>
            </div>

            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                {sys.doubleEntryBalanced ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                )}
                Double-Entry Trial Check
              </div>
              <div
                className={`font-bold mt-1 ${
                  sys.doubleEntryBalanced ? 'text-emerald-600' : 'text-amber-600'
                }`}
              >
                {sys.doubleEntryBalanced ? 'BALANCED (PASS)' : `DIFF ${formatINR(sys.doubleEntryDiff)}`}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Dr {formatINR(sys.trialBalanceDebit)} = Cr {formatINR(sys.trialBalanceCredit)}
              </div>
            </div>

            <div
              onClick={() => setCurrentRoute('sync-backup')}
              className="p-3 rounded-xl bg-secondary/40 border border-border cursor-pointer hover:border-blue-400 transition-colors"
            >
              <div className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                <Wifi className="w-3 h-3 text-blue-600" /> Multi-PC Sync Engine
              </div>
              <div className="font-bold text-foreground mt-1">{sys.syncMode}</div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                {sys.syncPendingCount} pending packet{sys.syncPendingCount === 1 ? '' : 's'} in outbox
              </div>
            </div>

            <div
              onClick={() => setCurrentRoute('marketing')}
              className="p-3 rounded-xl bg-secondary/40 border border-border cursor-pointer hover:border-emerald-400 transition-colors"
            >
              <div className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-600" /> WhatsApp Multi-Device
              </div>
              <div className="font-bold text-foreground mt-1">{sys.whatsappStatus}</div>
              <div className="text-[10px] text-muted-foreground mt-0.5">Click to inspect QR session</div>
            </div>

            <div className="p-3 rounded-xl bg-secondary/40 border border-border">
              <div className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                <Cloud className="w-3 h-3 text-indigo-600" /> Google Cloud Backup
              </div>
              <div className="font-bold text-foreground mt-1 truncate">
                {sys.googleConnectedEmail || 'Not Linked'}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5 truncate">
                {sys.lastBackupAt
                  ? `Last: ${new Date(sys.lastBackupAt).toLocaleDateString('en-IN')}`
                  : 'Run backup above'}
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-foreground flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-primary" />
                <span>
                  Indexed Core Business Records ({sys.totalIndexedRecords.toLocaleString(getBaseCurrencyMeta().locale)} rows across 15 tables)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowTableCounts((v) => !v)}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {showTableCounts ? 'Hide Table Row Matrix' : 'Inspect All Table Row Counts'}
              </button>
            </div>

            {showTableCounts && (
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 mt-3">
                {sys.tableRowCounts.map((t) => (
                  <div
                    key={t.tableName}
                    className="p-2.5 rounded-lg bg-secondary/30 border border-border flex items-center justify-between text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="font-semibold text-foreground truncate">{t.label}</div>
                      <div className="text-[10px] font-mono text-muted-foreground truncate">
                        {t.tableName}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-foreground shrink-0">
                      {t.rowCount.toLocaleString(getBaseCurrencyMeta().locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
};
