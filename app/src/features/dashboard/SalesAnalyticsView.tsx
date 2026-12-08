import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Calendar,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Users,
  Package,
  Layers,
  ArrowUpRight,
  Filter,
  RefreshCw,
  Sparkles,
  PieChart as PieChartIcon,
  BarChart2,
  LineChart,
  AlertTriangle,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { DeepBusinessAnalytics } from '../../types/reports';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import {
  InteractiveSplineChart,
  InteractiveBarChart,
  InteractivePieChart,
} from '../../components/charts/AnalyticsCharts';
import { toLocalYMD } from '../../utils/date';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type ChartMode = 'spline' | 'bar' | 'pie';
type ItemTab = 'top' | 'profit' | 'slow';

export const SalesAnalyticsView: React.FC = () => {
  useActiveCurrencySymbol();
  const { setCurrentRoute, goBack, previousRoute, analyticsMode, setAnalyticsMode, openPageAnalytics } = useUIStore();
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
  const [activeChip, setActiveChip] = useState<'today' | 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'half_year' | 'this_year' | 'custom'>(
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
    return it === 'top' || it === 'profit' || it === 'slow' ? it : 'top';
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

  // Quick Date Filter Handlers (timezone-safe local dates)
  const handleQuickFilter = (type: 'today' | 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'half_year' | 'this_year') => {
    const now = new Date();
    setActiveChip(type);
    let s = '';
    let e = todayStr;

    if (type === 'today') {
      s = todayStr;
      e = todayStr;
    } else if (type === 'this_week') {
      const oneWeekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
      s = toLocalYMD(oneWeekAgo);
      e = todayStr;
    } else if (type === 'this_month') {
      s = toLocalYMD(new Date(now.getFullYear(), now.getMonth(), 1));
      e = todayStr;
    } else if (type === 'last_month') {
      s = toLocalYMD(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      e = toLocalYMD(new Date(now.getFullYear(), now.getMonth(), 0));
    } else if (type === 'this_quarter') {
      const currentQuarter = Math.floor(now.getMonth() / 3);
      s = toLocalYMD(new Date(now.getFullYear(), currentQuarter * 3, 1));
      e = todayStr;
    } else if (type === 'half_year') {
      const halfYearAgo = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
      s = toLocalYMD(halfYearAgo);
      e = todayStr;
    } else if (type === 'this_year') {
      s = `${now.getFullYear()}-01-01`;
      e = todayStr;
    }

    setStartDate(s);
    setEndDate(e);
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

  return (
    <div className="space-y-5 text-foreground select-none">
      {/* =========================================================================
          TOP EXECUTIVE HEADER & EXPORT CONTROLS
      ========================================================================= */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => goBack('dashboard')}
            className="gap-2 text-muted-foreground hover:text-foreground font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{previousRoute === 'my-company' ? 'Business Analytics' : 'Dashboard'}</span>
          </Button>

          <div className="h-4 w-px bg-border" />

          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <span>Deep Business Analytics & Executive Intelligence</span>
            </h1>
            <p className="text-xs text-muted-foreground">
              Real-time SQLite transaction telemetry, profit margins, product velocity & receivables
            </p>
          </div>
        </div>

        {/* Mode Switcher (Sales Analysis | Purchase Analysis) + Export Toolbar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
            <button
              type="button"
              onClick={() => setAnalyticsMode('sales')}
              className={`px-3 py-1 rounded-md transition-all ${
                !isPurchaseMode
                  ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Sales Analysis
            </button>
            <button
              type="button"
              onClick={() => setAnalyticsMode('purchase')}
              className={`px-3 py-1 rounded-md transition-all ${
                isPurchaseMode
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Purchase Analysis
            </button>
          </div>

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
          EXECUTIVE ANNUAL PERFORMANCE STRIP (Placed at Top)
      ========================================================================= */}
      <div className={`bg-gradient-to-r ${isPurchaseMode ? 'from-slate-900 via-indigo-950 to-purple-950' : 'from-blue-900 via-indigo-900 to-slate-900'} text-white rounded-xl p-4 shadow-sm`}>
        <div className="flex items-center justify-between pb-3 border-b border-indigo-700/50 mb-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-200">
              {isPurchaseMode ? `Annual Purchase Pace (${new Date().getFullYear()})` : `Annual Cumulative Pace (${new Date().getFullYear()})`}
            </span>
            <Badge variant="outline" className="text-[10px] bg-blue-500/20 text-blue-200 border-blue-400/30">
              Calendar Year
            </Badge>
          </div>
          <span className="text-[11px] text-blue-300 font-mono">
            {isPurchaseMode ? 'Direct SQLite Purchase Synthesis' : 'Direct SQLite Database Synthesis'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <div>
            <div className="text-[11px] text-blue-300 font-medium">{isPurchaseMode ? 'Purchases This Year' : 'Sales This Year'}</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-white">
              {getActiveCurrencySymbol()} {(analytics?.annualKPIs.salesThisYear || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-blue-300 font-medium">{isPurchaseMode ? 'Input GST / Tax' : 'Cost This Year'}</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-blue-100">
              {getActiveCurrencySymbol()} {(analytics?.annualKPIs.costThisYear || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-blue-300 font-medium">{isPurchaseMode ? 'Amount Paid (Settled)' : 'Profits This Year'}</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-emerald-300">
              {getActiveCurrencySymbol()} {(analytics?.annualKPIs.profitsThisYear || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              <span className="text-xs font-normal text-emerald-400 ml-1.5">
                ({analytics?.annualKPIs.marginPercentThisYear || 0}%)
              </span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-blue-300 font-medium">{isPurchaseMode ? 'Average Bill Value' : 'Average Order Value'}</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-white">
              {getActiveCurrencySymbol()} {(analytics?.annualKPIs.averageOrderValue || 0).toLocaleString(getBaseCurrencyMeta().locale)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-blue-300 font-medium">{isPurchaseMode ? 'Total Purchase Bills' : 'Total Invoices'}</div>
            <div className="text-lg font-bold font-mono mt-0.5 text-white">
              {analytics?.annualKPIs.totalInvoices || 0}
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          TIME FILTERING & DUAL CALENDAR BAR (Below Annual Cumulative Pace)
      ========================================================================= */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3 shadow-xs">
        {/* Quick Filter Chips */}
        <div className="inline-flex flex-wrap items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
          <button
            onClick={() => handleQuickFilter('today')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'today' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Today
          </button>
          <button
            onClick={() => handleQuickFilter('this_week')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'this_week' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            This Week
          </button>
          <button
            onClick={() => handleQuickFilter('this_month')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'this_month' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            This Month
          </button>
          <button
            onClick={() => handleQuickFilter('last_month')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'last_month' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Last Month
          </button>
          <button
            onClick={() => handleQuickFilter('this_quarter')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'this_quarter' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            This Quarter
          </button>
          <button
            onClick={() => handleQuickFilter('half_year')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'half_year' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Half Year
          </button>
          <button
            onClick={() => handleQuickFilter('this_year')}
            className={`px-3 py-1.5 rounded-md transition-all ${
              activeChip === 'this_year' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            This Year
          </button>
        </div>

        {/* Custom From / To Calendar Range Selectors (2 clickable Calendar Symbols) */}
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
          SELECTED PERIOD KPIS (5 Cards)
      ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PURCHASES' : 'SALE_INVOICES',
              title: isPurchaseMode ? 'Purchase Bills Analytics' : 'Sale Invoices Analytics',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Sales Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="p-4 bg-card border-border shadow-xs cursor-pointer hover:border-blue-500/50 transition-all"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {isPurchaseMode ? 'Period Purchases' : 'Period Revenue'}
          </div>
          <div className="text-2xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">
            {getActiveCurrencySymbol()} {(analytics?.periodKPIs.sales || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1 font-medium">
            <span>{isPurchaseMode ? 'Purchased in period' : 'Billed in period'}</span>
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PURCHASES' : 'ITEMS',
              title: isPurchaseMode ? 'Purchase Input Tax Breakdown' : 'Items Cost & Valuation Analytics',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Sales Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="p-4 bg-card border-border shadow-xs cursor-pointer hover:border-blue-500/50 transition-all"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {isPurchaseMode ? 'Input GST / Tax' : 'Cost of Goods'}
          </div>
          <div className="text-2xl font-bold font-mono text-slate-700 dark:text-slate-300 mt-1">
            {getActiveCurrencySymbol()} {(analytics?.periodKPIs.cost || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {isPurchaseMode ? 'Eligible ITC tax total' : 'Item purchase baseline'}
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PAYMENT_OUT' : 'ACCOUNTING',
              title: isPurchaseMode ? 'Supplier Settlements Analytics' : 'Gross Profit & Margin Ledger',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Sales Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="p-4 bg-card border-border shadow-xs cursor-pointer hover:border-emerald-500/50 transition-all"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {isPurchaseMode ? 'Paid to Suppliers' : 'Gross Profit'}
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
            {getActiveCurrencySymbol()} {(analytics?.periodKPIs.profits || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold mt-1">
            {analytics?.periodKPIs.marginPercent || 0}% {isPurchaseMode ? 'Settlement Ratio' : 'Gross Margin'}
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PURCHASES' : 'POS_BILLS',
              title: isPurchaseMode ? 'Purchase Bills Volume Analytics' : 'POS & Counter Invoice Velocity',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Sales Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="p-4 bg-card border-border shadow-xs cursor-pointer hover:border-purple-500/50 transition-all"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {isPurchaseMode ? 'Bills & Avg Bill' : 'Invoices & AOV'}
          </div>
          <div className="text-2xl font-bold font-mono text-purple-600 dark:text-purple-400 mt-1">
            {analytics?.periodKPIs.invoiceCount || 0}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {isPurchaseMode ? 'ABV' : 'AOV'}: {getActiveCurrencySymbol()} {(analytics?.periodKPIs.averageOrderValue || 0).toLocaleString(getBaseCurrencyMeta().locale)}
          </div>
        </Card>

        <Card
          onClick={() =>
            openPageAnalytics({
              module: isPurchaseMode ? 'PURCHASES' : 'ONLINE_ORDERS',
              title: isPurchaseMode ? 'Spend Velocity Analytics' : 'Online & Storefront Velocity Analytics',
              sourceRoute: 'sales-analytics',
              sourceLabel: 'Sales Analytics',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          className="p-4 bg-card border-border shadow-xs cursor-pointer hover:border-emerald-500/50 transition-all"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {isPurchaseMode ? 'Spend Velocity' : 'Velocity Growth'}
          </div>
          <div
            className={`text-2xl font-bold font-mono mt-1 flex items-center gap-1 ${
              (analytics?.periodKPIs.growthPercent || 0) >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {(analytics?.periodKPIs.growthPercent || 0) >= 0 ? (
              <TrendingUp className="w-5 h-5 stroke-[2.5]" />
            ) : (
              <TrendingDown className="w-5 h-5 stroke-[2.5]" />
            )}
            <span>{Math.abs(analytics?.periodKPIs.growthPercent || 0)}%</span>
          </div>
          <div className="text-xs text-muted-foreground mt-1 truncate">
            {analytics?.periodKPIs.comparisonText || 'vs previous period'}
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

        {/* Chart Render Area */}
        {loading ? (
          <div className="h-72 flex items-center justify-center text-xs text-muted-foreground">
            <RefreshCw className="w-5 h-5 animate-spin mr-2" />
            Synthesizing SQLite data...
          </div>
        ) : buckets.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-xs text-muted-foreground">
            No {isPurchaseMode ? 'purchase' : 'sales'} transactions found in selected period.
          </div>
        ) : chartMode === 'spline' ? (
          <InteractiveSplineChart
            data={chartSeries}
            primaryLabel={isPurchaseMode ? 'Purchase' : 'Sale'}
            secondaryLabel={isPurchaseMode ? 'Paid' : 'Profit'}
            countLabel={isPurchaseMode ? 'Bills' : 'Invoices'}
            accentColor={isPurchaseMode ? '#4F46E5' : '#2563EB'}
            height={290}
          />
        ) : chartMode === 'bar' ? (
          <InteractiveBarChart
            data={chartSeries}
            primaryLabel={isPurchaseMode ? 'Purchase' : 'Sale'}
            secondaryLabel={isPurchaseMode ? 'Paid' : 'Profit'}
            countLabel={isPurchaseMode ? 'Bills' : 'Invoices'}
            accentColor={isPurchaseMode ? '#4F46E5' : '#2563EB'}
            height={290}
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
          ITEM INTELLIGENCE (Top Performing, Most Profitable, Slow-Moving)
      ========================================================================= */}
      <Card className="p-5 bg-card border-border shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-border mb-3">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-primary" />
            <span className="text-sm font-bold text-foreground">
              {isPurchaseMode ? 'Purchased Items & Procurement Intelligence' : 'Item Performance & Inventory Intelligence'}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {/* Tabs */}
            <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
              <button
                onClick={() => setActiveItemTab('top')}
                className={`px-3 py-1 rounded-md transition-all ${
                  activeItemTab === 'top' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {isPurchaseMode ? `Top Purchased (${analytics?.topPerformingItems.length || 0})` : `Top Performing (${analytics?.topPerformingItems.length || 0})`}
              </button>
              <button
                onClick={() => setActiveItemTab('profit')}
                className={`px-3 py-1 rounded-md transition-all ${
                  activeItemTab === 'profit' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {isPurchaseMode ? `Highest Spend (${analytics?.mostProfitableItems.length || 0})` : `Most Profitable (${analytics?.mostProfitableItems.length || 0})`}
              </button>
              <button
                onClick={() => setActiveItemTab('slow')}
                className={`px-3 py-1 rounded-md transition-all ${
                  activeItemTab === 'slow' ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {isPurchaseMode ? `Low Stock Alert (${analytics?.slowMovingItems.length || 0})` : `Slow-Moving (${analytics?.slowMovingItems.length || 0})`}
              </button>
            </div>

            <div className="relative w-44">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2" />
              <input
                type="text"
                placeholder="Filter items..."
                value={itemSearchQuery}
                onChange={(e) => setItemSearchQuery(e.target.value)}
                className="w-full bg-secondary/40 border border-border rounded-lg pl-7 pr-2 py-1 text-xs text-foreground focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Tab Content Table */}
        <div className="overflow-x-auto">
          {activeItemTab === 'top' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3">Item Name</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Qty Purchased' : 'Qty Sold'}</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Total Spend' : 'Revenue'}</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'GST Tax' : 'Gross Profit'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {(analytics?.topPerformingItems || [])
                  .filter((i) => !itemSearchQuery || i.itemName.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                  .map((item, idx) => (
                    <tr key={idx} className="hover:bg-secondary/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">{item.itemName}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">{item.categoryName}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">{item.qtySold}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400">
                        {getActiveCurrencySymbol()} {item.revenue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {getActiveCurrencySymbol()} {item.profit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}

          {activeItemTab === 'profit' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3">Item Name</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Gross Spend' : 'Revenue'}</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Taxable Value' : 'Cost'}</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Input Tax' : 'Profit'}</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Tax %' : 'Margin %'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {(analytics?.mostProfitableItems || [])
                  .filter((i) => !itemSearchQuery || i.itemName.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                  .map((item, idx) => (
                    <tr key={idx} className="hover:bg-secondary/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground">{item.itemName}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">
                        {getActiveCurrencySymbol()} {item.revenue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">
                        {getActiveCurrencySymbol()} {item.cost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {getActiveCurrencySymbol()} {item.profit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                          {item.marginPercent}%
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}

          {activeItemTab === 'slow' && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3">Item Name</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Current Stock</th>
                  <th className="py-2.5 px-3 text-right">Stock Value</th>
                  <th className="py-2.5 px-3 text-right">{isPurchaseMode ? 'Qty Purchased' : 'Qty Sold in Period'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {(analytics?.slowMovingItems || [])
                  .filter((i) => !itemSearchQuery || i.itemName.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                  .map((item, idx) => (
                    <tr key={idx} className="hover:bg-secondary/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-foreground flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>{item.itemName}</span>
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">{item.categoryName}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">{item.currentStock}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                        {getActiveCurrencySymbol()} {item.stockValue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-600 dark:text-rose-400">
                        {item.qtySoldInPeriod} {isPurchaseMode ? 'purchased' : 'sold'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* =========================================================================
          PARTY INTELLIGENCE (Top Customers/Suppliers, Inactive, Receivables/Payables)
      ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Top 10 Customers / Suppliers */}
        <Card className="p-5 bg-card border-border shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-border mb-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              <span>{isPurchaseMode ? 'Top Suppliers' : 'Top Customers'}</span>
            </h3>
            <span className="text-[11px] text-muted-foreground font-mono">
              {analytics?.topCustomers.length || 0} Listed
            </span>
          </div>

          <div className="space-y-3">
            {(!analytics?.topCustomers || analytics.topCustomers.length === 0) ? (
              <div className="text-xs text-muted-foreground py-6 text-center">
                No {isPurchaseMode ? 'supplier' : 'customer'} transactions in period.
              </div>
            ) : (
              analytics.topCustomers.map((c) => (
                <div key={c.partyId} className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-0">
                  <div className="overflow-hidden pr-2">
                    <div className="font-semibold text-foreground truncate">{c.partyName}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">{c.phone || 'No Phone'}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold font-mono text-blue-600 dark:text-blue-400">
                      {getActiveCurrencySymbol()} {c.totalSales.toLocaleString(getBaseCurrencyMeta().locale)}
                    </div>
                    <div className="text-[10px] text-muted-foreground font-mono">
                      {c.invoiceCount} bills
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Inactive Customers / Suppliers */}
        <Card className="p-5 bg-card border-border shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-border mb-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>{isPurchaseMode ? 'Inactive Suppliers' : 'Inactive Customers'}</span>
            </h3>
            <span className="text-[11px] text-muted-foreground font-mono">
              0 {isPurchaseMode ? 'Bills' : 'Sales'} in Period
            </span>
          </div>

          <div className="space-y-3">
            {(!analytics?.inactiveCustomers || analytics.inactiveCustomers.length === 0) ? (
              <div className="text-xs text-muted-foreground py-6 text-center">
                All {isPurchaseMode ? 'suppliers actively billed!' : 'customers actively purchased!'}
              </div>
            ) : (
              analytics.inactiveCustomers.map((c) => (
                <div key={c.partyId} className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-0">
                  <div className="overflow-hidden pr-2">
                    <div className="font-semibold text-foreground truncate">{c.partyName}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">Last: {c.lastTxnDate}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs text-muted-foreground">
                      Bal: {getActiveCurrencySymbol()} {c.receivableBalance.toLocaleString(getBaseCurrencyMeta().locale)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Receivables / Payables Ledger */}
        <Card className="p-5 bg-card border-border shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-border mb-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-rose-600" />
              <span>{isPurchaseMode ? 'Payables Ledger' : 'Receivables Ledger'}</span>
            </h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setCurrentRoute('parties')}
              className="text-[11px] text-blue-600 hover:text-blue-700 h-6 px-1.5"
            >
              All Parties &rarr;
            </Button>
          </div>

          <div className="space-y-3">
            {(!analytics?.receivablesByCustomer || analytics.receivablesByCustomer.length === 0) ? (
              <div className="text-xs text-muted-foreground py-6 text-center">
                Zero outstanding {isPurchaseMode ? 'payables!' : 'receivables!'}
              </div>
            ) : (
              analytics.receivablesByCustomer.map((c) => (
                <div key={c.partyId} className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-0">
                  <div className="overflow-hidden pr-2">
                    <div className="font-semibold text-foreground truncate">{c.partyName}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">
                      {c.pendingInvoicesCount} pending bills
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold font-mono text-rose-600 dark:text-rose-400">
                      {getActiveCurrencySymbol()} {c.receivableBalance.toLocaleString(getBaseCurrencyMeta().locale)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
