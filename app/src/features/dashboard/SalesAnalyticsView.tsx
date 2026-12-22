import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  ShoppingBag,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Users,
  Package,
  Layers,
  ArrowUpRight,
  Filter,
  RefreshCw,
  PieChart as PieChartIcon,
  BarChart2,
  LineChart,
  AlertTriangle,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { useItemStore } from '../../store/item.store';
import { usePartyStore } from '../../store/party.store';
import { useCompanyStore } from '../../store/company.store';
import { toTitleCase } from '../../utils/text-format';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import {
  AnalyticsDrilldownView as DrilldownViewKey,
  DeepBusinessAnalytics,
} from '../../types/reports';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import {
  InteractiveSplineChart,
  InteractiveBarChart,
  InteractivePieChart,
} from '../../components/charts/AnalyticsCharts';
import {
  DATE_PRESET_OPTIONS,
  DatePresetKey,
  getDateRangeForPreset,
  toLocalYMD,
} from '../../utils/date';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { AnalyticsDrilldownView } from './AnalyticsDrilldownView';

type ChartMode = 'spline' | 'bar' | 'pie';
type ItemTab = 'top' | 'profit' | 'slow';

export const SalesAnalyticsView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    setCurrentRoute,
    goBack,
    previousRoute,
    analyticsMode,
    setAnalyticsMode,
    analyticsDrilldownView,
    openAnalyticsDrilldown,
    openPageAnalytics,
  } = useUIStore();
  const drilldownView = analyticsDrilldownView as DrilldownViewKey | null;
  const setDrilldownView = (view: DrilldownViewKey | null) => {
    if (view) openAnalyticsDrilldown(view);
    else goBack('sales-analytics');
  };
  const { activeCompany } = useCompanyStore();
  const isPurchaseMode = analyticsMode === 'purchase';

  // Date Range state (timezone-safe local YYYY-MM-DD)
  const todayStr = useMemo(() => toLocalYMD(new Date()), []);
  const monthStartStr = useMemo(() => {
    const d = new Date();
    return toLocalYMD(new Date(d.getFullYear(), d.getMonth(), 1));
  }, []);

  const initialSnap = useMemo(() => getInitialRouteSnapshot('sales-analytics'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : monthStartStr)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : todayStr)
  );
  const [activeChip, setActiveChip] = useState<DatePresetKey | 'custom'>(
    () => (initialSnapFilters?.activeChip as any) || 'this_month'
  );

  // View state
  const [analytics, setAnalytics] = useState<DeepBusinessAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>(() => {
    const cm = initialSnapFilters?.chartMode;
    return cm === 'spline' || cm === 'bar' || cm === 'pie' ? cm : 'spline';
  });
  const [activeItemTab, setActiveItemTab] = useState<ItemTab>(() => {
    const it = initialSnap?.subTab || initialSnapFilters?.activeItemTab;
    return it === 'top' || it === 'profit' || it === 'slow' ? it : 'profit';
  });
  const [itemSearchQuery, setItemSearchQuery] = useState(
    () => (typeof initialSnapFilters?.itemSearchQuery === 'string' ? initialSnapFilters.itemSearchQuery : '')
  );

  useRouteNavigationState({
    route: 'sales-analytics',
    subTab: activeItemTab,
    filters: { analyticsMode, startDate, endDate, activeChip, chartMode, activeItemTab, itemSearchQuery },
    onRestore: (snap) => {
      if (snap.subTab === 'top' || snap.subTab === 'profit' || snap.subTab === 'slow') {
        setActiveItemTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (f.analyticsMode === 'sales' || f.analyticsMode === 'purchase') {
        setAnalyticsMode(f.analyticsMode);
      }
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (f.activeChip) setActiveChip(f.activeChip);
      if (f.chartMode === 'spline' || f.chartMode === 'bar' || f.chartMode === 'pie') setChartMode(f.chartMode);
      if (typeof f.itemSearchQuery === 'string') setItemSearchQuery(f.itemSearchQuery);
    },
  });

  useEffect(() => {
    const mode = initialSnapFilters?.analyticsMode;
    if (mode === 'sales' || mode === 'purchase') {
      setAnalyticsMode(mode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load analytics from SQLite via IPC
  const fetchAnalytics = async (s: string, e: string, mode: 'sales' | 'purchase') => {
    if (!window.api?.getDeepBusinessAnalytics) return;
    setLoading(true);
    try {
      const res = await window.api.getDeepBusinessAnalytics({ startDate: s, endDate: e, mode });
      if (res.success && res.data) {
        setAnalytics(res.data);
      }
    } catch (err) {
      console.error('Failed to load deep business analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(startDate, endDate, analyticsMode);
  }, [startDate, endDate, analyticsMode]);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented) return;
      const ui = useUIStore.getState();
      if (ui.isSearchOpen || ui.isCompanyProfileModalOpen || ui.globalEditorTarget) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      goBack('dashboard');
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [goBack]);

  // Quick Date Filter Handlers (shared timezone-safe helper including This Fiscal Year)
  const handleQuickFilter = (type: DatePresetKey) => {
    setActiveChip(type);
    const range = getDateRangeForPreset(type);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  // Excel Export Handler (Generates clean CSV / Excel-ready file)
  const handleExportExcel = () => {
    if (!analytics) return;
    let csv = `EXECUTIVE SALES & REVENUE ANALYTICS REPORT\n`;
    csv += `Company: ${activeCompany?.name || 'Company'}\n`;
    csv += `Period: ${startDate} to ${endDate}\n\n`;

    csv += `EXECUTIVE ANNUAL KPIS\n`;
    csv += `Sales This Year,Cost This Year,Profits This Year,Margin %,Total Invoices,Average Order Value\n`;
    csv += `${analytics.annualKPIs.salesThisYear},${analytics.annualKPIs.costThisYear},${analytics.annualKPIs.profitsThisYear},${analytics.annualKPIs.marginPercentThisYear}%,${analytics.annualKPIs.totalInvoices},${analytics.annualKPIs.averageOrderValue}\n\n`;

    csv += `SELECTED PERIOD KPIS\n`;
    csv += `Period Sales,Period Cost,Period Profit,Margin %,Invoice Count,AOV,Growth vs Prev\n`;
    csv += `${analytics.periodKPIs.sales},${analytics.periodKPIs.cost},${analytics.periodKPIs.profits},${analytics.periodKPIs.marginPercent}%,${analytics.periodKPIs.invoiceCount},${analytics.periodKPIs.averageOrderValue},${analytics.periodKPIs.growthPercent}%\n\n`;

    csv += `TOP PERFORMING ITEMS\n`;
    csv += `Item Name,Category,Quantity Sold,Revenue,Profit\n`;
    analytics.topPerformingItems.forEach((i) => {
      csv += `"${i.itemName}","${i.categoryName}",${i.qtySold},${i.revenue},${i.profit}\n`;
    });
    csv += `\n`;

    csv += `MOST PROFITABLE ITEMS\n`;
    csv += `Item Name,Revenue,Cost,Profit,Margin %\n`;
    analytics.mostProfitableItems.forEach((i) => {
      csv += `"${i.itemName}",${i.revenue},${i.cost},${i.profit},${i.marginPercent}%\n`;
    });
    csv += `\n`;

    csv += `TOP CUSTOMERS\n`;
    csv += `Customer Name,Phone,Total Sales,Invoices,Receivable Balance\n`;
    analytics.topCustomers.forEach((c) => {
      csv += `"${c.partyName}","${c.phone}",${c.totalSales},${c.invoiceCount},${c.receivableBalance}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Sales_Analytics_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Chart Data Transformation
  const buckets = analytics?.trendBuckets || [];
  const chartSeries = useMemo(
    () =>
      buckets.map((b) => ({
        key: b.key,
        label: b.label,
        value: b.sales,
        secondaryValue: b.profit,
        count: b.invoiceCount,
      })),
    [buckets]
  );

  if (drilldownView) {
    return (
      <AnalyticsDrilldownView
        view={drilldownView}
        mode={analyticsMode}
        initialStartDate={startDate}
        initialEndDate={endDate}
        initialPreset={activeChip}
        companyName={activeCompany?.name}
        onBack={(nextS, nextE, nextP) => {
          setStartDate(nextS);
          setEndDate(nextE);
          setActiveChip(nextP);
          goBack('sales-analytics');
        }}
      />
    );
  }

  return (
    <div className="space-y-4 text-foreground select-text">
      {/* =========================================================================
          ROW 1: HEADER (Clean title on left, utility exports on right)
      ========================================================================= */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Deep Business Analytics
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track revenue, costs, profit margins, and top movers across your business.
          </p>
        </div>

        {/* Export Utility Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportExcel}
            className="gap-1.5 text-xs font-semibold"
            title="Export full analytics to Excel / CSV"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export Excel</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => window.print()}
            className="gap-1.5 text-xs font-semibold"
            title="Print or Save as PDF"
          >
            <Printer className="w-3.5 h-3.5 text-blue-600" />
            <span>PDF / Print</span>
          </Button>
        </div>
      </div>

      {/* =========================================================================
          PRIMARY MODE SWITCHER (Sales Analytics | Purchase Analytics)
      ========================================================================= */}
      <div className="flex items-center">
        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setAnalyticsMode('sales', { pushHistory: true })}
            className={`inline-flex items-center gap-2 px-5 py-2 text-sm rounded-lg transition-all cursor-pointer ${
              !isPurchaseMode
                ? 'font-semibold bg-white text-blue-600 shadow-sm dark:bg-slate-900 dark:text-blue-400'
                : 'font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Sales Analytics</span>
          </button>
          <button
            type="button"
            onClick={() => setAnalyticsMode('purchase', { pushHistory: true })}
            className={`inline-flex items-center gap-2 px-5 py-2 text-sm rounded-lg transition-all cursor-pointer ${
              isPurchaseMode
                ? 'font-semibold bg-white text-blue-600 shadow-sm dark:bg-slate-900 dark:text-blue-400'
                : 'font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Purchase Analytics</span>
          </button>
        </div>
      </div>

      {/* =========================================================================
          ROW 2: TIME FILTERING & DUAL CALENDAR BAR
      ========================================================================= */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3 shadow-xs">
        {/* Quick Filter Chips (includes This Fiscal Year) */}
        <div className="inline-flex flex-wrap items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
          {DATE_PRESET_OPTIONS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => handleQuickFilter(preset.key)}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                activeChip === preset.key
                  ? 'bg-white dark:bg-slate-700 text-primary shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Custom From / To Calendar Range Selectors */}
        <DateRangePickers
          startDate={startDate}
          endDate={endDate}
          onStartChange={(d) => {
            setStartDate(d);
            setActiveChip('custom');
          }}
          onEndChange={(d) => {
            setEndDate(d);
            setActiveChip('custom');
          }}
        />
      </div>

      {/* =========================================================================
          ROW 3: SELECTED PERIOD KPIS (4 Equal Clickable Cards directly below filter bar)
      ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PURCHASES' : 'REVENUE_ANALYSIS',
              title: isPurchaseMode ? 'Purchase Bills Analytics' : 'Revenue Analysis',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Deep Business Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="group p-4 bg-card border-border shadow-xs cursor-pointer hover:border-blue-500/50 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isPurchaseMode ? 'Period Purchases' : 'Period Revenue'}
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-blue-600 transition-colors shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
            {getActiveCurrencySymbol()} {(analytics?.periodKPIs.sales || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs mt-1.5 flex items-center flex-wrap gap-1.5 font-medium">
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-mono font-bold text-[11px] ${
                (analytics?.periodKPIs.growthPercent || 0) >= 0
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
              }`}
            >
              {(analytics?.periodKPIs.growthPercent || 0) >= 0 ? (
                <TrendingUp className="w-3 h-3 stroke-[2.5]" />
              ) : (
                <TrendingDown className="w-3 h-3 stroke-[2.5]" />
              )}
              <span>
                {(analytics?.periodKPIs.growthPercent || 0) >= 0 ? '+' : '-'}
                {Math.abs(analytics?.periodKPIs.growthPercent || 0)}%
              </span>
            </span>
            <span className="text-muted-foreground text-[11px] truncate">
              {analytics?.periodKPIs.comparisonText || 'vs previous period'}
            </span>
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: 'COGS_ANALYSIS',
              title: 'Cost of Goods Analysis',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Deep Business Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="group p-4 bg-card border-border shadow-xs cursor-pointer hover:border-blue-500/50 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isPurchaseMode ? 'Input GST / Tax' : 'Cost of Goods'}
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-blue-600 transition-colors shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300 mt-1">
            {getActiveCurrencySymbol()} {(analytics?.periodKPIs.cost || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {isPurchaseMode ? 'Eligible ITC tax total' : 'Item purchase baseline'}
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PAYMENT_OUT' : 'GROSS_PROFIT_ANALYSIS',
              title: isPurchaseMode ? 'Supplier Settlements Analytics' : 'Gross Profit Analysis',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Deep Business Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="group p-4 bg-card border-border shadow-xs cursor-pointer hover:border-emerald-500/50 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isPurchaseMode ? 'Paid to Suppliers' : 'Gross Profit'}
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-emerald-600 transition-colors shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {getActiveCurrencySymbol()} {(analytics?.periodKPIs.profits || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold mt-1">
            {analytics?.periodKPIs.marginPercent || 0}% {isPurchaseMode ? 'Settlement Ratio' : 'Gross Margin'}
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PURCHASES' : 'INVOICES_AOV_ANALYSIS',
              title: isPurchaseMode ? 'Purchase Bills Volume Analytics' : 'Invoices & AOV Analysis',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Deep Business Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="group p-4 bg-card border-border shadow-xs cursor-pointer hover:border-purple-500/50 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {isPurchaseMode ? 'Bills & Avg Bill' : 'Invoices & AOV'}
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-purple-600 transition-colors shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-purple-600 dark:text-purple-400 mt-1">
            {analytics?.periodKPIs.invoiceCount || 0}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {isPurchaseMode ? 'ABV' : 'AOV'}: {getActiveCurrencySymbol()} {(analytics?.periodKPIs.averageOrderValue || 0).toLocaleString(getBaseCurrencyMeta().locale)}
          </div>
        </Card>
      </div>

      {/* =========================================================================
          REAL-TIME TREND CHART (Spline Area, Bar, Pie Modes with Y-Axis Prices)
      ========================================================================= */}
      <Card className="p-5 bg-card border-border shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-border mb-4">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <LineChart className="w-4 h-4 text-primary" />
              <span>{isPurchaseMode ? 'Purchase Spend Trend & Supplier Distribution' : 'Revenue Trend & Velocity Distribution'}</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              Period breakdown over {buckets.length} timeline data points ({startDate} to {endDate})
            </p>
          </div>

          {/* Mode Switcher */}
          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
            <button
              onClick={() => setChartMode('spline')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                chartMode === 'spline' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LineChart className="w-3.5 h-3.5" />
              <span>Spline</span>
            </button>
            <button
              onClick={() => setChartMode('bar')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                chartMode === 'bar' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span>Bar</span>
            </button>
            <button
              onClick={() => setChartMode('pie')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                chartMode === 'pie' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <PieChartIcon className="w-3.5 h-3.5" />
              <span>Pie</span>
            </button>
          </div>
        </div>

        {/* Chart Render Area (Enlarged 370px) */}
        {loading ? (
          <div className="h-[370px] flex items-center justify-center text-xs text-muted-foreground">
            <RefreshCw className="w-5 h-5 animate-spin mr-2" />
            Loading analytics...
          </div>
        ) : buckets.length === 0 ? (
          <div className="h-[370px] flex flex-col items-center justify-center gap-3 text-xs text-muted-foreground">
            <p>No {isPurchaseMode ? 'purchase' : 'sales'} transactions found in selected period.</p>
            {activeChip === 'this_month' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickFilter('last_month')}
                  className="px-3 py-1.5 rounded-lg border border-border bg-secondary/70 hover:bg-secondary text-foreground font-semibold text-xs transition-colors"
                >
                  View Last Month
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickFilter('this_fiscal_year')}
                  className="px-3 py-1.5 rounded-lg border border-border bg-secondary/70 hover:bg-secondary text-foreground font-semibold text-xs transition-colors"
                >
                  View This Fiscal Year
                </button>
              </div>
            )}
          </div>
        ) : chartMode === 'spline' ? (
          <InteractiveSplineChart
            data={chartSeries}
            primaryLabel={isPurchaseMode ? 'Purchase' : 'Sale'}
            secondaryLabel={isPurchaseMode ? 'Paid' : 'Profit'}
            countLabel={isPurchaseMode ? 'Bills' : 'Invoices'}
            accentColor={isPurchaseMode ? '#4F46E5' : '#2563EB'}
            height={370}
          />
        ) : chartMode === 'bar' ? (
          <InteractiveBarChart
            data={chartSeries}
            primaryLabel={isPurchaseMode ? 'Purchase' : 'Sale'}
            secondaryLabel={isPurchaseMode ? 'Paid' : 'Profit'}
            countLabel={isPurchaseMode ? 'Bills' : 'Invoices'}
            accentColor={isPurchaseMode ? '#4F46E5' : '#2563EB'}
            height={370}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
            <InteractivePieChart
              title={isPurchaseMode ? 'Purchase Spend by Item' : 'Revenue Share by Product'}
              centerLabel={isPurchaseMode ? 'Spend' : 'Revenue'}
              items={(analytics?.salesByProduct || []).map((p) => ({
                name: p.name,
                subLabel: p.category,
                value: p.value,
                percentage: p.percentage,
              }))}
              emptyMessage={isPurchaseMode ? 'No purchased item lines in selected period.' : 'No product sales in selected period.'}
            />

            <InteractivePieChart
              title={isPurchaseMode ? 'Top Suppliers Spend Share' : 'Top Customers Revenue Share'}
              centerLabel={isPurchaseMode ? 'Suppliers' : 'Customers'}
              items={(analytics?.topCustomers || []).slice(0, 6).map((c) => ({
                name: c.partyName,
                subLabel: `${c.invoiceCount} ${isPurchaseMode ? 'bills' : 'invoices'}`,
                value: c.totalSales,
              }))}
              emptyMessage={isPurchaseMode ? 'No supplier bills in selected period.' : 'No customer invoices in selected period.'}
            />
          </div>
        )}
      </Card>

      {/* =========================================================================
          ITEM PERFORMANCE (Standardized 3-Zone Header, Fixed Height & Semantic Colors)
      ========================================================================= */}
      <Card className="p-5 bg-card border-border shadow-xs">
        {/* 3-Zone Header: Title (left) | Centered Tabs | Search + View Full Analysis (right) */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 mb-2 border-b border-border">
          <div className="flex items-center gap-2 shrink-0">
            <Package className="w-4 h-4 text-primary shrink-0" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-white whitespace-nowrap">
              {isPurchaseMode ? 'Purchased Items' : 'Item Performance'}
            </h3>
          </div>

          {/* Dead-center Segmented Tab Bar */}
          <div className="lg:mx-auto inline-flex flex-wrap items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveItemTab('profit')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                activeItemTab === 'profit'
                  ? 'bg-white dark:bg-slate-700 text-primary shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {isPurchaseMode
                ? `Highest Spend (${analytics?.mostProfitableItems.length || 0})`
                : `Most Profitable (${analytics?.mostProfitableItems.length || 0})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveItemTab('top')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                activeItemTab === 'top'
                  ? 'bg-white dark:bg-slate-700 text-primary shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {isPurchaseMode
                ? `Top Purchased (${analytics?.topPerformingItems.length || 0})`
                : `Most Sold (${analytics?.topPerformingItems.length || 0})`}
            </button>
            <button
              type="button"
              onClick={() => setActiveItemTab('slow')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                activeItemTab === 'slow'
                  ? 'bg-white dark:bg-slate-700 text-primary shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {isPurchaseMode
                ? `Low Stock Alert (${analytics?.slowMovingItems.length || 0})`
                : `Slow-Moving (${analytics?.slowMovingItems.length || 0})`}
            </button>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <div className="relative w-full sm:w-44">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Filter items..."
                value={itemSearchQuery}
                onChange={(e) => setItemSearchQuery(e.target.value)}
                className="w-full h-8 bg-secondary/40 border border-border rounded-lg pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const target: DrilldownViewKey = isPurchaseMode
                  ? activeItemTab === 'profit'
                    ? 'highest-spend'
                    : activeItemTab === 'top'
                      ? 'top-purchased'
                      : 'low-stock-alert'
                  : activeItemTab === 'profit'
                    ? 'most-profitable'
                    : activeItemTab === 'top'
                      ? 'top-performing'
                      : 'slow-moving';
                setDrilldownView(target);
              }}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/50 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
            >
              <span>View Full Analysis</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Fixed min-height table container so switching tabs never causes layout jump */}
        <div className="overflow-x-auto min-h-[420px]">
          {(() => {
            const openItemInRegister = async (itemId?: number) => {
              const store = useItemStore.getState();
              if (itemId) {
                let found = store.items.find((it) => Number(it.item_id) === Number(itemId));
                if (!found && window.api?.getItem) {
                  try {
                    found = (await window.api.getItem(itemId)) || undefined;
                  } catch {
                    // fallback to items list
                  }
                }
                if (found) store.selectItem(found);
              }
              useUIStore.getState().navigateTo('items');
            };

            const q = itemSearchQuery.trim().toLowerCase();
            const sym = getActiveCurrencySymbol();
            const locale = getBaseCurrencyMeta().locale;
            const fmtMoney = (v: number) =>
              `${sym} ${Number(v || 0).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

            const renderMarginBadge = (rev: number, cost: number, profit: number) => {
              const hasZeroCost = !isPurchaseMode && cost <= 0 && rev > 0;
              if (hasZeroCost) {
                return (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    Unset Cost
                  </span>
                );
              }
              const isLoss = profit < 0;
              const margin = rev > 0 ? (profit / rev) * 100 : 0;
              return (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono tabular-nums ${
                    isLoss
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  }`}
                >
                  {margin.toFixed(1)}%
                </span>
              );
            };

            if (activeItemTab === 'profit') {
              const rows = (analytics?.mostProfitableItems || []).filter(
                (i) => !q || i.itemName.toLowerCase().includes(q)
              );
              return (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                      <th className="py-2.5 px-3">Item Name</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Gross Spend' : 'Revenue'}</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Taxable Value' : 'Cost'}</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Input Tax' : 'Gross Profit'}</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Tax %' : 'Margin %'}</th>
                      <th className="py-2.5 px-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {rows.map((item, idx) => {
                      const rev = Number(item.revenue || 0);
                      const cost = Number(item.cost || 0);
                      const prof = Number(item.profit || 0);
                      const isLoss = prof < 0;
                      const cat = toTitleCase((item as any).categoryName || 'General');
                      return (
                        <tr
                          key={idx}
                          onClick={() => void openItemInRegister((item as any).itemId)}
                          className="h-[52px] group hover:bg-secondary/40 transition-colors cursor-pointer"
                        >
                          <td className="px-3">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors leading-tight truncate max-w-[260px]">
                              {toTitleCase(item.itemName)}
                            </div>
                            <div className="text-xs text-slate-400 dark:text-slate-500 leading-tight mt-0.5 truncate max-w-[260px]">
                              {cat}
                            </div>
                          </td>
                          <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {fmtMoney(rev)}
                          </td>
                          <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {!isPurchaseMode && cost <= 0 && rev > 0 ? '—' : fmtMoney(cost)}
                          </td>
                          <td
                            className={`px-3 text-right text-sm font-semibold tabular-nums whitespace-nowrap ${
                              isLoss ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {fmtMoney(prof)}
                          </td>
                          <td className="px-3 text-right whitespace-nowrap">
                            {renderMarginBadge(rev, cost, prof)}
                          </td>
                          <td className="px-2 w-8 text-right">
                            <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-primary transition-colors inline-block" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              );
            }

            if (activeItemTab === 'top') {
              const rows = [...(analytics?.topPerformingItems || [])]
                .sort((a, b) => Number(b.qtySold || 0) - Number(a.qtySold || 0))
                .filter((i) => !q || i.itemName.toLowerCase().includes(q));
              return (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                      <th className="py-2.5 px-3">Item Name</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Qty Purchased' : 'Qty Sold'}</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Total Spend' : 'Revenue'}</th>
                      <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'GST Tax' : 'Gross Profit'}</th>
                      <th className="py-2.5 px-3 text-right">Margin %</th>
                      <th className="py-2.5 px-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {rows.map((item, idx) => {
                      const rev = Number(item.revenue || 0);
                      const prof = Number(item.profit || 0);
                      const impliedCost = Math.max(0, rev - prof);
                      const isLoss = prof < 0;
                      const cat = toTitleCase(item.categoryName || 'General');
                      return (
                        <tr
                          key={idx}
                          onClick={() => void openItemInRegister((item as any).itemId)}
                          className="h-[52px] group hover:bg-secondary/40 transition-colors cursor-pointer"
                        >
                          <td className="px-3">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors leading-tight truncate max-w-[260px]">
                              {toTitleCase(item.itemName)}
                            </div>
                            <div className="text-xs text-slate-400 dark:text-slate-500 leading-tight mt-0.5 truncate max-w-[260px]">
                              {cat}
                            </div>
                          </td>
                          <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {item.qtySold}
                          </td>
                          <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {fmtMoney(rev)}
                          </td>
                          <td
                            className={`px-3 text-right text-sm font-semibold tabular-nums whitespace-nowrap ${
                              isLoss ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {fmtMoney(prof)}
                          </td>
                          <td className="px-3 text-right whitespace-nowrap">
                            {renderMarginBadge(rev, impliedCost, prof)}
                          </td>
                          <td className="px-2 w-8 text-right">
                            <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-primary transition-colors inline-block" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              );
            }

            const slowRows = (analytics?.slowMovingItems || []).filter(
              (i) => !q || i.itemName.toLowerCase().includes(q)
            );
            return (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                    <th className="py-2.5 px-3">Item Name</th>
                    <th className="py-2.5 px-3 text-right">Current Stock</th>
                    <th className="py-2.5 px-3 text-right">Stock Value</th>
                    <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Qty Purchased' : 'Qty Sold'}</th>
                    <th className="py-2.5 px-3 text-right">Status</th>
                    <th className="py-2.5 px-2 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {slowRows.map((item, idx) => {
                    const qtyPeriod = Number(item.qtySoldInPeriod || 0);
                    const isStagnant = qtyPeriod <= 0;
                    const cat = toTitleCase(item.categoryName || 'General');
                    return (
                      <tr
                        key={idx}
                        onClick={() => void openItemInRegister((item as any).itemId)}
                        className="h-[52px] group hover:bg-secondary/40 transition-colors cursor-pointer"
                      >
                        <td className="px-3">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors leading-tight truncate max-w-[260px]">
                            {toTitleCase(item.itemName)}
                          </div>
                          <div className="text-xs text-slate-400 dark:text-slate-500 leading-tight mt-0.5 truncate max-w-[260px]">
                            {cat}
                          </div>
                        </td>
                        <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {item.currentStock}
                        </td>
                        <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {fmtMoney(item.stockValue)}
                        </td>
                        <td className="px-3 text-right text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {qtyPeriod}
                        </td>
                        <td className="px-3 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              isStagnant
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {isStagnant ? 'Stagnant' : 'Slow'}
                          </span>
                        </td>
                        <td className="px-2 w-8 text-right">
                          <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-primary transition-colors inline-block" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            );
          })()}
        </div>
      </Card>

      {/* =========================================================================
          PARTY INTELLIGENCE (Top Customers/Suppliers, Inactive, Receivables/Payables)
      ========================================================================= */}
      {(() => {
        const openPartyLedger = async (partyId?: number) => {
          const store = usePartyStore.getState();
          if (partyId) {
            let found = store.parties.find((p) => Number(p.name_id) === Number(partyId));
            if (!found && window.api?.getParty) {
              try {
                found = (await window.api.getParty(partyId)) || undefined;
              } catch {
                // fallback to parties list
              }
            }
            if (found) store.selectParty(found);
          }
          useUIStore.getState().navigateTo('parties');
        };

        const getInitials = (name: string) => {
          const parts = toTitleCase(name).split(' ').filter(Boolean);
          if (parts.length === 0) return 'P';
          if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
          return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
        };

        const topList = analytics?.topCustomers || [];
        const inactiveList = analytics?.inactiveCustomers || [];
        const recList = analytics?.receivablesByCustomer || [];
        const sym = getActiveCurrencySymbol();
        const locale = getBaseCurrencyMeta().locale;

        return (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
            {/* Top Customers / Suppliers */}
            <Card className="p-5 bg-card border-border shadow-xs h-full flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border mb-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground truncate">
                    {isPurchaseMode ? 'Top Suppliers' : 'Top Customers'}
                  </h3>
                  <span className="text-[11px] font-semibold font-mono px-1.5 py-0.5 rounded-md bg-secondary text-muted-foreground">
                    {topList.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrilldownView(isPurchaseMode ? 'top-suppliers' : 'top-customers')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  <span>View All</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="max-h-[340px] overflow-y-auto divide-y divide-border/60 flex-1 pr-1">
                {topList.length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted-foreground">
                    No {isPurchaseMode ? 'supplier' : 'customer'} transactions in this period.
                  </div>
                ) : (
                  topList.map((c) => {
                    const display = toTitleCase(c.partyName);
                    return (
                      <div
                        key={c.partyId}
                        onClick={() => void openPartyLedger(c.partyId)}
                        className="h-[56px] px-2 -mx-1 rounded-lg flex items-center justify-between gap-3 hover:bg-secondary/40 transition-colors cursor-pointer group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="h-8 w-8 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[11px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(display)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors truncate">
                              {display}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                              {c.phone || 'No Phone'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {sym} {c.totalSales.toLocaleString(locale)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {c.invoiceCount} bills
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            {/* Inactive Customers / Suppliers */}
            <Card className="p-5 bg-card border-border shadow-xs h-full flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border mb-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground truncate">
                    {isPurchaseMode ? 'Inactive Suppliers' : 'Inactive Customers'}
                  </h3>
                  <span className="text-[11px] font-semibold font-mono px-1.5 py-0.5 rounded-md bg-secondary text-muted-foreground">
                    {inactiveList.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrilldownView(isPurchaseMode ? 'inactive-suppliers' : 'inactive-customers')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  <span>View All</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="max-h-[340px] overflow-y-auto divide-y divide-border/60 flex-1 pr-1">
                {inactiveList.length === 0 ? (
                  <div className="py-10 text-center space-y-1.5">
                    <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                    <div className="text-xs font-semibold text-foreground">
                      {isPurchaseMode ? 'All suppliers active' : 'All customers active'}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      No inactive {isPurchaseMode ? 'suppliers' : 'customers'} in this period
                    </div>
                  </div>
                ) : (
                  inactiveList.map((c) => {
                    const display = toTitleCase(c.partyName);
                    return (
                      <div
                        key={c.partyId}
                        onClick={() => void openPartyLedger(c.partyId)}
                        className="h-[56px] px-2 -mx-1 rounded-lg flex items-center justify-between gap-3 hover:bg-secondary/40 transition-colors cursor-pointer group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="h-8 w-8 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[11px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(display)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors truncate">
                              {display}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                              Last: {c.lastTxnDate}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-semibold font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            {sym} {c.receivableBalance.toLocaleString(locale)}
                          </div>
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">
                            Inactive
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            {/* Receivables / Payables Ledger */}
            <Card className="p-5 bg-card border-border shadow-xs h-full flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border mb-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground truncate">
                    {isPurchaseMode ? 'Payables Ledger' : 'Receivables Ledger'}
                  </h3>
                  <span className="text-[11px] font-semibold font-mono px-1.5 py-0.5 rounded-md bg-secondary text-muted-foreground">
                    {recList.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrilldownView(isPurchaseMode ? 'payables-ledger' : 'receivables-ledger')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  <span>View All</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="max-h-[340px] overflow-y-auto divide-y divide-border/60 flex-1 pr-1">
                {recList.length === 0 ? (
                  <div className="py-10 text-center space-y-1.5">
                    <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                    <div className="text-xs font-semibold text-foreground">
                      Zero outstanding {isPurchaseMode ? 'payables' : 'receivables'}
                    </div>
                  </div>
                ) : (
                  recList.map((c) => {
                    const display = toTitleCase(c.partyName);
                    return (
                      <div
                        key={c.partyId}
                        onClick={() => void openPartyLedger(c.partyId)}
                        className="h-[56px] px-2 -mx-1 rounded-lg flex items-center justify-between gap-3 hover:bg-secondary/40 transition-colors cursor-pointer group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="h-8 w-8 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(display)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors truncate">
                              {display}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {c.pendingInvoicesCount} pending bills
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-semibold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {sym} {c.receivableBalance.toLocaleString(locale)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Due
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>
          </div>
        );
      })()}
    </div>
  );
};
