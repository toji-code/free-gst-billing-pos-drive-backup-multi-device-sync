import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  ArrowDown,
  ArrowUp,
  Plus,
  Landmark,
  Wallet,
  AlertTriangle,
  FileText,
  ChevronRight,
  ShoppingCart,
  Truck,
  RotateCcw,
  Boxes,
  X,
  Check,
  Calendar,
  Receipt,
  Users,
  ArrowLeftRight,
  ClipboardList,
  Scale,
  Search,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore, AppRoute } from '../../store/ui.store';
import { useDashboardStore } from '../../store/dashboard.store';
import { AnalyticsModuleId } from '../../types/reports';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { MetricCardsSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import { SalesGraphWidget } from './SalesGraphWidget';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { formatShortTxnDate, getTxnBadgeMeta } from '../../utils/txn-badge';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

interface ActiveWidgets {
  stockValue: boolean;
  purchases: boolean;
  expenses: boolean;
  cashInHand: boolean;
  lowStock: boolean;
  bankBalance: boolean;
  onlineOrders: boolean;
  totalSales: boolean;
  netProfit: boolean;
  todaySales: boolean;
  netGstLiability: boolean;
  cashFlowSummary: boolean;
  openEstimates: boolean;
  openChallans: boolean;
  saleReturns: boolean;
  openPurchaseOrders: boolean;
  purchaseReturns: boolean;
  pendingCheques: boolean;
  partyCount: boolean;
}

const DEFAULT_WIDGETS: ActiveWidgets = {
  stockValue: true,
  purchases: true,
  expenses: true,
  cashInHand: true,
  lowStock: true,
  bankBalance: true,
  onlineOrders: true,
  totalSales: false,
  netProfit: false,
  todaySales: false,
  netGstLiability: false,
  cashFlowSummary: false,
  openEstimates: false,
  openChallans: false,
  saleReturns: false,
  openPurchaseOrders: false,
  purchaseReturns: false,
  pendingCheques: false,
  partyCount: false,
};

interface WidgetDef {
  key: keyof ActiveWidgets;
  category: 'Core Liquidity & Inventory' | 'Sales & Profitability' | 'GST, Compliance & Payables';
  title: string;
  description: string;
  badgeText: string;
  route: AppRoute;
  analyticsModule: AnalyticsModuleId;
  borderClass: string;
  iconBgClass: string;
  titleColorClass: string;
  icon: React.ComponentType<{ className?: string }>;
  getValue: (metrics: any) => string;
  getSubtext?: (metrics: any) => string;
}

const WIDGET_CATALOG: WidgetDef[] = [
  {
    key: 'stockValue',
    category: 'Core Liquidity & Inventory',
    title: 'Stock Value',
    description: 'Closing inventory valuation at purchase cost',
    badgeText: 'As of Now',
    route: 'items',
    analyticsModule: 'ITEMS',
    borderClass: 'border-indigo-400 dark:border-indigo-600',
    iconBgClass: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400',
    titleColorClass: 'text-indigo-700 dark:text-indigo-300',
    icon: Boxes,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.stockValue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  },
  {
    key: 'purchases',
    category: 'Core Liquidity & Inventory',
    title: 'Purchases',
    description: 'Cumulative supplier purchase bills in active FY',
    badgeText: 'As of Now',
    route: 'purchase-bills',
    analyticsModule: 'PURCHASES',
    borderClass: 'border-amber-400 dark:border-amber-600',
    iconBgClass: 'bg-amber-100 text-amber-600 dark:bg-amber-950/70 dark:text-amber-400',
    titleColorClass: 'text-amber-700 dark:text-amber-300',
    icon: ShoppingCart,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.totalPurchases || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    getSubtext: (m) => `${m?.purchaseBillsCount || 0} bills recorded`,
  },
  {
    key: 'expenses',
    category: 'Core Liquidity & Inventory',
    title: 'Expenses',
    description: 'Total business overheads & operating costs',
    badgeText: 'As of Now',
    route: 'purchase-expenses',
    analyticsModule: 'EXPENSES',
    borderClass: 'border-rose-400 dark:border-rose-600',
    iconBgClass: 'bg-rose-100 text-rose-500 dark:bg-rose-950/70 dark:text-rose-400',
    titleColorClass: 'text-rose-700 dark:text-rose-300',
    icon: FileText,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.totalExpenses || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    getSubtext: (m) => `${m?.expensesCount || 0} expense vouchers`,
  },
  {
    key: 'cashInHand',
    category: 'Core Liquidity & Inventory',
    title: 'Cash In Hand',
    description: 'Live physical cash register balance',
    badgeText: 'As of Now',
    route: 'banking-cash',
    analyticsModule: 'CASH_IN_HAND',
    borderClass: 'border-teal-400 dark:border-teal-600',
    iconBgClass: 'bg-teal-100 text-teal-600 dark:bg-teal-950/70 dark:text-teal-400',
    titleColorClass: 'text-teal-700 dark:text-teal-300',
    icon: Wallet,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.cashInHand || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  },
  {
    key: 'lowStock',
    category: 'Core Liquidity & Inventory',
    title: 'Low Stocks Items',
    description: 'Products at or below reorder alert level',
    badgeText: 'As of Now',
    route: 'items',
    analyticsModule: 'LOW_STOCK',
    borderClass: 'border-yellow-400 dark:border-yellow-600',
    iconBgClass: 'bg-yellow-100 text-yellow-600 dark:bg-yellow-950/70 dark:text-yellow-400',
    titleColorClass: 'text-yellow-700 dark:text-yellow-400',
    icon: AlertTriangle,
    getValue: (m) =>
      (m?.lowStockItems?.length || 0) > 0 ? `${m?.lowStockItems?.length} items alert` : 'No items to show',
  },
  {
    key: 'bankBalance',
    category: 'Core Liquidity & Inventory',
    title: 'Total Bank Balance',
    description: 'Combined balance across active bank accounts',
    badgeText: 'As of Now',
    route: 'banking-banks',
    analyticsModule: 'BANKING',
    borderClass: 'border-cyan-400 dark:border-cyan-600',
    iconBgClass: 'bg-cyan-100 text-cyan-600 dark:bg-cyan-950/70 dark:text-cyan-400',
    titleColorClass: 'text-cyan-700 dark:text-cyan-300',
    icon: Landmark,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.bankBalances || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  },
  {
    key: 'onlineOrders',
    category: 'Sales & Profitability',
    title: 'Online Store Orders',
    description: 'Website & WhatsApp storefront orders and cumulative revenue',
    badgeText: 'Live Store',
    route: 'online-store-orders',
    analyticsModule: 'ONLINE_ORDERS',
    borderClass: 'border-blue-400 dark:border-blue-600',
    iconBgClass: 'bg-blue-100 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400',
    titleColorClass: 'text-blue-700 dark:text-blue-300',
    icon: ShoppingCart,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.onlineOrdersRevenue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.onlineOrdersCount || 0} orders • ${m?.onlineOrdersPendingCount || 0} pending`,
  },
  {
    key: 'totalSales',
    category: 'Sales & Profitability',
    title: 'Total Sales Billing',
    description: 'Cumulative sales revenue & invoice volume',
    badgeText: 'As of Now',
    route: 'sales-invoices',
    analyticsModule: 'SALE_INVOICES',
    borderClass: 'border-blue-400 dark:border-blue-600',
    iconBgClass: 'bg-blue-100 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400',
    titleColorClass: 'text-blue-700 dark:text-blue-300',
    icon: CurrencyIcon,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.totalSales || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.salesInvoicesCount || 0} invoices issued`,
  },
  {
    key: 'netProfit',
    category: 'Sales & Profitability',
    title: 'Est. Net Profit & Margin',
    description: 'Net Sales less Item COGS & Business Expenses',
    badgeText: 'As of Now',
    route: 'sales-analytics',
    analyticsModule: 'SALE_INVOICES',
    borderClass: 'border-emerald-400 dark:border-emerald-600',
    iconBgClass: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400',
    titleColorClass: 'text-emerald-700 dark:text-emerald-300',
    icon: TrendingUp,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.estimatedNetProfit || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.estimatedMarginPercent ?? 0}% net margin`,
  },
  {
    key: 'todaySales',
    category: 'Sales & Profitability',
    title: "Today's Counter Billing",
    description: 'Sales invoices billed today',
    badgeText: 'Today',
    route: 'sales-invoices',
    analyticsModule: 'POS_BILLS',
    borderClass: 'border-sky-400 dark:border-sky-600',
    iconBgClass: 'bg-sky-100 text-sky-600 dark:bg-sky-950/70 dark:text-sky-400',
    titleColorClass: 'text-sky-700 dark:text-sky-300',
    icon: Calendar,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.todaySales || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.todayInvoicesCount || 0} bills today`,
  },
  {
    key: 'openEstimates',
    category: 'Sales & Profitability',
    title: 'Estimates / Quotations',
    description: 'Open customer quotes ready to convert',
    badgeText: 'As of Now',
    route: 'sales-estimates',
    analyticsModule: 'ESTIMATES',
    borderClass: 'border-violet-400 dark:border-violet-600',
    iconBgClass: 'bg-violet-100 text-violet-600 dark:bg-violet-950/70 dark:text-violet-400',
    titleColorClass: 'text-violet-700 dark:text-violet-300',
    icon: ClipboardList,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.openEstimatesValue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.openEstimatesCount || 0} active quotes`,
  },
  {
    key: 'openChallans',
    category: 'Sales & Profitability',
    title: 'Delivery Challans',
    description: 'Dispatched goods pending invoice closure',
    badgeText: 'As of Now',
    route: 'sales-challans',
    analyticsModule: 'DELIVERY_CHALLANS',
    borderClass: 'border-fuchsia-400 dark:border-fuchsia-600',
    iconBgClass: 'bg-fuchsia-100 text-fuchsia-600 dark:bg-fuchsia-950/70 dark:text-fuchsia-400',
    titleColorClass: 'text-fuchsia-700 dark:text-fuchsia-300',
    icon: Truck,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.openChallansValue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.openChallansCount || 0} open challans`,
  },
  {
    key: 'saleReturns',
    category: 'Sales & Profitability',
    title: 'Sale Returns / Credit Notes',
    description: 'Cumulative goods returned by customers',
    badgeText: 'As of Now',
    route: 'sales-returns',
    analyticsModule: 'CREDIT_NOTES',
    borderClass: 'border-orange-400 dark:border-orange-600',
    iconBgClass: 'bg-orange-100 text-orange-600 dark:bg-orange-950/70 dark:text-orange-400',
    titleColorClass: 'text-orange-700 dark:text-orange-300',
    icon: RotateCcw,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.totalSaleReturns || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
  },
  {
    key: 'netGstLiability',
    category: 'GST, Compliance & Payables',
    title: 'Net GST Liability',
    description: 'Output GST collected minus Input Tax Credit (ITC)',
    badgeText: 'As of Now',
    route: 'reports',
    analyticsModule: 'ACCOUNTING',
    borderClass: 'border-blue-500 dark:border-blue-500',
    iconBgClass: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
    titleColorClass: 'text-blue-800 dark:text-blue-300',
    icon: Scale,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.netGstPayable || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) =>
      `Out ${getActiveCurrencySymbol()}${(m?.outputGstTotal || 0).toLocaleString(getBaseCurrencyMeta().locale)} • ITC ${getActiveCurrencySymbol()}${(m?.inputGstTotal || 0).toLocaleString(getBaseCurrencyMeta().locale)}`,
  },
  {
    key: 'cashFlowSummary',
    category: 'GST, Compliance & Payables',
    title: 'Net Payment Cash Flow',
    description: 'Payment-In receipts minus Payment-Out payouts',
    badgeText: 'As of Now',
    route: 'banking-cash',
    analyticsModule: 'CASH_IN_HAND',
    borderClass: 'border-emerald-500 dark:border-emerald-500',
    iconBgClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300',
    titleColorClass: 'text-emerald-800 dark:text-emerald-300',
    icon: ArrowLeftRight,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.netCashFlow || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) =>
      `In ${getActiveCurrencySymbol()}${(m?.totalPaymentIn || 0).toLocaleString(getBaseCurrencyMeta().locale)} • Out ${getActiveCurrencySymbol()}${(m?.totalPaymentOut || 0).toLocaleString(getBaseCurrencyMeta().locale)}`,
  },
  {
    key: 'openPurchaseOrders',
    category: 'GST, Compliance & Payables',
    title: 'Pending Purchase Orders',
    description: 'Supplier POs awaiting inward stock delivery',
    badgeText: 'As of Now',
    route: 'purchase-orders',
    analyticsModule: 'PURCHASE_ORDERS',
    borderClass: 'border-amber-500 dark:border-amber-500',
    iconBgClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300',
    titleColorClass: 'text-amber-800 dark:text-amber-300',
    icon: ClipboardList,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.openPurchaseOrdersValue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.openPurchaseOrdersCount || 0} open POs`,
  },
  {
    key: 'purchaseReturns',
    category: 'GST, Compliance & Payables',
    title: 'Purchase Returns / Debit Notes',
    description: 'Cumulative supplier returns & debit notes',
    badgeText: 'As of Now',
    route: 'purchase-returns',
    analyticsModule: 'DEBIT_NOTES',
    borderClass: 'border-rose-500 dark:border-rose-500',
    iconBgClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
    titleColorClass: 'text-rose-800 dark:text-rose-300',
    icon: RotateCcw,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.totalPurchaseReturns || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
  },
  {
    key: 'pendingCheques',
    category: 'GST, Compliance & Payables',
    title: 'Uncleared Cheques',
    description: 'Post-dated & pending cheques in register',
    badgeText: 'As of Now',
    route: 'banking-cheques',
    analyticsModule: 'CHEQUES',
    borderClass: 'border-slate-400 dark:border-slate-600',
    iconBgClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    titleColorClass: 'text-slate-700 dark:text-slate-300',
    icon: Receipt,
    getValue: (m) => `${getActiveCurrencySymbol()} ${(m?.pendingChequesValue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}`,
    getSubtext: (m) => `${m?.pendingChequesCount || 0} cheques pending`,
  },
  {
    key: 'partyCount',
    category: 'GST, Compliance & Payables',
    title: 'Customers & Suppliers',
    description: 'Active party ledger directory breakdown',
    badgeText: 'As of Now',
    route: 'parties',
    analyticsModule: 'PARTIES',
    borderClass: 'border-teal-500 dark:border-teal-500',
    iconBgClass: 'bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
    titleColorClass: 'text-teal-800 dark:text-teal-300',
    icon: Users,
    getValue: (m) => `${(m?.activeCustomersCount || 0) + (m?.activeSuppliersCount || 0)} Parties`,
    getSubtext: (m) => `${m?.activeCustomersCount || 0} Customers • ${m?.activeSuppliersCount || 0} Suppliers`,
  },
];

export const DashboardView: React.FC = () => {
  useActiveCurrencySymbol();
  const { activeCompany } = useCompanyStore();
  const { setCurrentRoute, goBack, previousRoute, openEditableTransaction, openPageAnalytics } = useUIStore();
  const initialSnap = useMemo(() => getInitialRouteSnapshot('dashboard'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const { metrics, loading: metricsLoading, loadMetrics } = useDashboardStore();
  const showMetricsSkeleton = useDeferredLoading(metricsLoading && !metrics, 120);
  const [recentFilter, setRecentFilter] = useState<'ALL' | 'SALES' | 'PURCHASE' | 'PAYMENT' | 'EXPENSE'>(() => {
    const rf = initialSnapFilters?.recentFilter;
    return rf === 'SALES' || rf === 'PURCHASE' || rf === 'PAYMENT' || rf === 'EXPENSE' ? rf : 'ALL';
  });

  useRouteNavigationState({
    route: 'dashboard',
    filters: { recentFilter },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      const rf = f.recentFilter;
      if (rf === 'ALL' || rf === 'SALES' || rf === 'PURCHASE' || rf === 'PAYMENT' || rf === 'EXPENSE') {
        setRecentFilter(rf);
      }
    },
  });

  // Widget customizer drawer state - persisted in localStorage
  const [isWidgetDrawerOpen, setIsWidgetDrawerOpen] = useState(false);
  const [widgetSearch, setWidgetSearch] = useState('');
  const [activeWidgets, setActiveWidgets] = useState<ActiveWidgets>(() => {
    try {
      const saved = localStorage.getItem('billing_dashboard_widgets_v11');
      if (saved) return { ...DEFAULT_WIDGETS, ...JSON.parse(saved) };
    } catch {
      // fallback
    }
    return DEFAULT_WIDGETS;
  });

  const persistWidgets = (next: ActiveWidgets) => {
    localStorage.setItem('billing_dashboard_widgets_v11', JSON.stringify(next));
    return next;
  };

  const toggleWidget = (key: keyof ActiveWidgets) => {
    setActiveWidgets((prev) => persistWidgets({ ...prev, [key]: !prev[key] }));
  };

  const removeWidget = (key: keyof ActiveWidgets, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveWidgets((prev) => persistWidgets({ ...prev, [key]: false }));
  };

  const resetDefaultWidgets = () => {
    setActiveWidgets(persistWidgets({ ...DEFAULT_WIDGETS }));
  };

  const filteredCatalog = useMemo(() => {
    const q = widgetSearch.trim().toLowerCase();
    if (!q) return WIDGET_CATALOG;
    return WIDGET_CATALOG.filter(
      (w) =>
        w.title.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q) ||
        w.category.toLowerCase().includes(q)
    );
  }, [widgetSearch]);

  useEffect(() => {
    loadMetrics();
    const handler = () => loadMetrics();
    window.addEventListener('bgs:data-changed', handler);
    return () => window.removeEventListener('bgs:data-changed', handler);
  }, [loadMetrics]);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented) return;
      if (isWidgetDrawerOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsWidgetDrawerOpen(false);
        return;
      }
      const ui = useUIStore.getState();
      if (ui.isSearchOpen || ui.isCompanyProfileModalOpen || ui.globalEditorTarget) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (previousRoute && previousRoute !== 'dashboard') {
        e.preventDefault();
        e.stopPropagation();
        goBack('dashboard');
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [goBack, isWidgetDrawerOpen, previousRoute]);

  // Real-time cubic Bezier spline area chart (salesSplinePath) with makeCurvePath
  // Supported periods: 'This Week', 'This Month', 'Last Month', 'This Quarter', 'Half Year', 'This Year'
  // Interactive click links to 'sales-analytics'


  return (
    <div className="space-y-5 text-foreground select-none relative">
      {/* =========================================================================
          TOP & MIDDLE SECTION: 2-COLUMN LAYOUT
          Left Column (8 cols): Total Receivable, Total Payable & Spline Area Chart
          Right Column (4 cols): Dedicated Vertical Stack (Points 4, 6, 8)
      ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Hero Cards + Spline Chart (lg:col-span-8) */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          {/* Top Row: Total Receivable & Total Payable */}
          {showMetricsSkeleton ? (
            <MetricCardsSkeleton count={2} />
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Total Receivable */}
            <div
              onClick={() =>
                openPageAnalytics({
                  module: 'RECEIVABLES',
                  title: 'Customer Receivables Analytics',
                  subtitle: 'Outstanding customer dues, credit exposure, and collection pipeline',
                  sourceRoute: 'dashboard',
                  sourceLabel: 'Dashboard',
                })
              }
              className="bg-card border-2 border-emerald-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl p-5 shadow-sm transition-all cursor-pointer flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse" />
                  Total Receivable
                </div>
                <div className="text-[22px] sm:text-2xl font-bold tracking-tight tabular-nums text-foreground mt-1.5">
                  {getActiveCurrencySymbol()} {(metrics?.receivables || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}
                </div>
                <div className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                  {(metrics?.receivables || 0) === 0 ? (
                    <span>You don't have any receivables as of now.</span>
                  ) : (
                    <>
                      <span>From</span>
                      <span className="font-semibold text-foreground">
                        {metrics?.partyCountReceivable || 1} {metrics?.partyCountReceivable === 1 ? 'Party' : 'Parties'}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-emerald-600 group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </div>
              </div>
              <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform shadow-xs">
                <ArrowDown className="w-6 h-6 stroke-[2.5]" />
              </div>
            </div>

            {/* Total Payable */}
            <div
              onClick={() =>
                openPageAnalytics({
                  module: 'PAYABLES',
                  title: 'Supplier Payables Analytics',
                  subtitle: 'Outstanding supplier payables and payment commitments',
                  sourceRoute: 'dashboard',
                  sourceLabel: 'Dashboard',
                })
              }
              className="bg-card border-2 border-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl p-5 shadow-sm transition-all cursor-pointer flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 inline-block animate-pulse" />
                  Total Payable
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold font-mono text-foreground mt-1.5">
                  {getActiveCurrencySymbol()} {(metrics?.payables || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}
                </div>
                <div className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                  {(metrics?.payables || 0) === 0 ? (
                    <span>You don't have any payables as of now.</span>
                  ) : (
                    <>
                      <span>From</span>
                      <span className="font-semibold text-foreground">
                        {metrics?.partyCountPayable || 1} {metrics?.partyCountPayable === 1 ? 'Party' : 'Parties'}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-rose-500 group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </div>
              </div>
              <div className="w-12 h-12 rounded-xl bg-rose-100 text-rose-500 dark:bg-rose-950/70 dark:text-rose-400 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform shadow-xs">
                <ArrowUp className="w-6 h-6 stroke-[2.5]" />
              </div>
            </div>
          </div>
          )}

          {/* Real-Time SQLite Sales Graph Generator (Point 3 / Phase 12)
              Cubic Bezier Spline salesSplinePath, Bar & Pie Modes with 6 Periods (This Week, This Month, Last Month, This Quarter, Half Year, This Year)
              Links to sales-analytics on click */}
          <SalesGraphWidget enableDrillDown={true} height={350} className="min-h-[340px]" />
        </div>

        {/* RIGHT COLUMN: Dedicated Vertical Stack (As of Now FY Cumulative Cards) */}
        <div className="lg:col-span-4 flex flex-col gap-3.5">
          {WIDGET_CATALOG.filter((w) => activeWidgets[w.key]).map((widget) => {
            const Icon = widget.icon;
            const subtext = widget.getSubtext?.(metrics);
            return (
              <div
                key={widget.key}
                onClick={() =>
                  openPageAnalytics({
                    module: widget.analyticsModule,
                    title: `${widget.title} Analytics`,
                    subtitle: widget.description,
                    sourceRoute: 'dashboard',
                    sourceLabel: 'Dashboard',
                  })
                }
                className={`bg-card border-2 ${widget.borderClass} hover:bg-slate-100 dark:hover:bg-slate-800 p-4 rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-between group relative`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-lg ${widget.iconBgClass} flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className={`text-xs ${widget.titleColorClass} font-bold uppercase tracking-wider truncate`}>
                      {widget.title}
                    </div>
                    <div className="text-[14.5px] xl:text-[16px] font-extrabold font-mono tabular-nums text-foreground mt-0.5 whitespace-nowrap">
                      {widget.getValue(metrics)}
                    </div>
                    {subtext && (
                      <div className="text-[10px] text-muted-foreground mt-0.5 truncate">
                        {subtext}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                  <span className="text-[10px] font-mono text-muted-foreground bg-secondary/80 px-2 py-0.5 rounded-full">
                    {widget.badgeText}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => removeWidget(widget.key, e)}
                    title={`Hide ${widget.title}`}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-all"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Add Widget of Your Choice button */}
          <button
            onClick={() => setIsWidgetDrawerOpen(true)}
            className="w-full py-2.5 px-4 bg-card hover:bg-slate-100 dark:hover:bg-slate-800 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-foreground transition-all shadow-xs"
          >
            <span>Add Widget of Your Choice ({Object.values(activeWidgets).filter(Boolean).length}/{WIDGET_CATALOG.length})</span>
            <Plus className="w-4 h-4 text-primary" />
          </button>
        </div>
      </div>

      {/* =========================================================================
          POINT 5: MOST USED REPORTS QUICK BAR
          4 Cards: Sale Report, All Transactions, Daybook Report, Party Statement
      ========================================================================= */}
      <div className="bg-card border border-border/80 rounded-xl p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Most Used Reports
          </h3>
          <button
            onClick={() => setCurrentRoute('reports')}
            className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
          >
            View All
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: 'Sale Report', route: 'reports' as AppRoute },
            { label: 'All Transactions', route: 'reports' as AppRoute },
            { label: 'Daybook Report', route: 'reports' as AppRoute },
            { label: 'Party Statement', route: 'reports' as AppRoute },
          ].map((item) => (
            <button
              key={item.label}
              onClick={() => setCurrentRoute(item.route)}
              className="flex items-center justify-between p-3.5 rounded-xl border-2 border-slate-200 dark:border-slate-800 hover:border-blue-500 bg-card hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-foreground transition-all cursor-pointer group shadow-xs"
            >
              <span>{item.label}</span>
              <ChevronRight className="w-4 h-4 text-primary group-hover:translate-x-1 transition-transform" />
            </button>
          ))}
        </div>
      </div>

      {/* =========================================================================
          BOTTOM ROW: Open Orders/Challans & Recent Transactions
      ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Transactions Feed (Scrollable & Clickable -> Opens Editable Bill) */}
        <div className="lg:col-span-8 bg-card border border-border/90 rounded-xl p-5 shadow-xs flex flex-col">
          {(() => {
            const txns = (metrics?.recentTransactions || []).filter((t) => {
              if (recentFilter === 'ALL') return true;
              if (recentFilter === 'SALES') return [1, 21, 24, 27, 30, 83, 101].includes(t.txn_type);
              if (recentFilter === 'PURCHASE') return [2, 23, 28].includes(t.txn_type);
              if (recentFilter === 'PAYMENT') return t.txn_type === 3 || t.txn_type === 4;
              if (recentFilter === 'EXPENSE') return t.txn_type === 7;
              return true;
            });

            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">
                      Recent Transactions
                    </h3>
                    <span className="text-xs font-semibold font-mono px-2 py-0.5 rounded-md bg-secondary text-muted-foreground">
                      {txns.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 border border-border">
                      {(['ALL', 'SALES', 'PURCHASE', 'PAYMENT', 'EXPENSE'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setRecentFilter(tab)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            recentFilter === tab
                              ? 'bg-card text-primary font-semibold shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {tab === 'ALL'
                            ? 'All'
                            : tab === 'SALES'
                              ? 'Sales'
                              : tab === 'PURCHASE'
                                ? 'Purchases'
                                : tab === 'PAYMENT'
                                  ? 'Payments'
                                  : 'Expenses'}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setCurrentRoute(
                          recentFilter === 'EXPENSE'
                            ? 'purchase-expenses'
                            : recentFilter === 'PURCHASE'
                              ? 'purchase-bills'
                              : recentFilter === 'PAYMENT'
                                ? 'sales-payment-in'
                                : recentFilter === 'SALES'
                                  ? 'sales-invoices'
                                  : 'all-transactions'
                        )
                      }
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {recentFilter === 'EXPENSE'
                        ? 'Expenses List →'
                        : recentFilter === 'PURCHASE'
                          ? 'Purchases List →'
                          : recentFilter === 'PAYMENT'
                            ? 'Payments List →'
                            : recentFilter === 'SALES'
                              ? 'Sales List →'
                              : 'View All →'}
                    </button>
                  </div>
                </div>

                {txns.length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted-foreground space-y-2.5">
                    <div>
                      {recentFilter === 'EXPENSE'
                        ? 'No expense vouchers recorded yet.'
                        : 'No transactions recorded in this category yet.'}
                    </div>
                    {recentFilter === 'EXPENSE' && (
                      <button
                        type="button"
                        onClick={() => setCurrentRoute('purchase-expenses')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] transition-colors"
                      >
                        + Record Expense
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="max-h-[340px] overflow-y-auto pr-1 divide-y divide-slate-100 dark:divide-slate-800/70">
                    {txns.map((txn) => {
                      const meta = getTxnBadgeMeta(txn.txn_type);
                      const Icon = meta.icon;
                      const statusLabel =
                        txn.status === 3 ? 'Paid' : txn.status === 2 ? 'Partial' : 'Open';
                      const statusDotClass =
                        txn.status === 3
                          ? 'bg-emerald-500'
                          : txn.status === 2
                            ? 'bg-amber-500'
                            : 'bg-slate-400';
                      const statusTextClass =
                        txn.status === 3
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : txn.status === 2
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400';

                      return (
                        <div
                          key={txn.txn_id}
                          data-row-id={txn.txn_id}
                          onClick={() => openEditableTransaction(txn.txn_id, txn.txn_type)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openEditableTransaction(txn.txn_id, txn.txn_type);
                            }
                          }}
                          title="Click to open editable bill / voucher"
                          className="py-2.5 px-3 -mx-1 rounded-lg flex items-center justify-between gap-3 cursor-pointer hover:bg-secondary/50 transition-colors group"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${meta.boxClass}`}
                              title={txn.voucher_name || meta.label}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors truncate">
                                {txn.party_name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {txn.voucher_name || meta.label} · {txn.ref_number} · {formatShortTxnDate(txn.txn_date)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div className="text-[13px] font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {getActiveCurrencySymbol()} {txn.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                              </div>
                              <div className={`inline-flex items-center justify-end gap-1 text-[10.5px] font-medium ${statusTextClass}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
                                <span>{statusLabel}</span>
                              </div>
                            </div>
                            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40 group-hover:text-primary transition-colors shrink-0" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </div>

        {/* Right Column: Compact Online Orders + Anomalies */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Card 1: ONLINE ORDERS (Compact, no Delivery Challans) */}
          <div className="bg-card border border-border/90 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                Online Orders
              </h3>
              <button
                type="button"
                onClick={() => setCurrentRoute('online-store-orders')}
                className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
              >
                Open Store →
              </button>
            </div>

            <div className="space-y-2.5">
              {/* Online Store Sales */}
              <div
                onClick={() =>
                  openPageAnalytics({
                    module: 'ONLINE_ORDERS',
                    title: 'Online Store Orders Analytics',
                    subtitle: 'Website & WhatsApp storefront demand, fulfillment funnel, and customer orders',
                    sourceRoute: 'dashboard',
                    sourceLabel: 'Dashboard',
                  })
                }
                className="px-3 py-2.5 bg-secondary/40 hover:bg-secondary/70 border border-border/60 rounded-lg cursor-pointer transition-colors flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <ShoppingCart className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-foreground">Online Store Sales</div>
                    <div className="text-[10.5px] text-muted-foreground">Total revenue</div>
                  </div>
                </div>
                <div className="font-mono font-bold text-sm tabular-nums text-foreground">
                  {getActiveCurrencySymbol()} {(metrics?.onlineOrdersRevenue || 0).toLocaleString(getBaseCurrencyMeta().locale)}
                </div>
              </div>

              {/* Total Online Orders (Received / Completed / Pending in one box) */}
              <div
                onClick={() => setCurrentRoute('online-store-orders')}
                className="px-3 py-2.5 bg-secondary/40 hover:bg-secondary/70 border border-border/60 rounded-lg cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-foreground">Total Online Orders</span>
                  <span className="font-mono font-bold text-xs tabular-nums text-foreground">
                    {metrics?.onlineOrdersCount || 0}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-md bg-blue-500/10 border border-blue-500/20 py-1 px-1">
                    <div className="text-[10px] text-blue-700 dark:text-blue-300 font-medium">Received</div>
                    <div className="text-xs font-bold font-mono tabular-nums text-blue-700 dark:text-blue-300">
                      {metrics?.onlineOrdersCount || 0}
                    </div>
                  </div>
                  <div className="rounded-md bg-emerald-500/10 border border-emerald-500/20 py-1 px-1">
                    <div className="text-[10px] text-emerald-700 dark:text-emerald-300 font-medium">Completed</div>
                    <div className="text-xs font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                      {metrics?.onlineOrdersCompletedCount || 0}
                    </div>
                  </div>
                  <div className="rounded-md bg-amber-500/10 border border-amber-500/20 py-1 px-1">
                    <div className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">Pending</div>
                    <div className="text-xs font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
                      {metrics?.onlineOrdersPendingCount || 0}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: ANOMALIES (Directly below Online Orders) */}
          <div className="bg-card border border-border/90 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <span>Anomalies</span>
              </h3>
              <span className="text-[10px] font-medium text-muted-foreground">Live check</span>
            </div>

            <div className="space-y-2">
              {(() => {
                const negStockCount = Number(metrics?.negativeStockCount || 0);
                const negPartyCount = Number(metrics?.negativePartyBalanceCount || 0);
                return (
                  <>
                    <div
                      onClick={() => setCurrentRoute('negative-stock-anomalies')}
                      className="px-3 py-2.5 bg-secondary/40 hover:bg-secondary/70 border border-border/60 rounded-lg cursor-pointer transition-colors flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                            negStockCount > 0
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          <Boxes className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold text-foreground truncate">
                          Negative Stock Items
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold shrink-0 ${
                          negStockCount > 0
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {negStockCount > 0 ? `${negStockCount} items` : 'All Clear'}
                      </span>
                    </div>

                    <div
                      onClick={() => setCurrentRoute('parties')}
                      className="px-3 py-2.5 bg-secondary/40 hover:bg-secondary/70 border border-border/60 rounded-lg cursor-pointer transition-colors flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                            negPartyCount > 0
                              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          <Users className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold text-foreground truncate">
                          Negative Party Balances
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold shrink-0 ${
                          negPartyCount > 0
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {negPartyCount > 0 ? `${negPartyCount} parties` : 'All Clear'}
                      </span>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          WIDGET CUSTOMIZER SLIDE-OUT / DRAWER (19 Business, GST & Liquidity Widgets)
      ========================================================================= */}
      {isWidgetDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex justify-end"
          onClick={() => setIsWidgetDrawerOpen(false)}
        >
          <div
            className="w-full max-w-md bg-card border-l border-border h-full p-5 flex flex-col justify-between shadow-2xl animate-in slide-in-from-right duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col min-h-0 flex-1">
              <div className="flex items-center justify-between pb-3 border-b border-border shrink-0">
                <div>
                  <h3 className="text-sm font-bold text-foreground">Add Widget of Your Choice</h3>
                  <p className="text-[11px] text-muted-foreground">
                    All cards show cumulative <strong>As of Now</strong> fiscal year totals
                  </p>
                </div>
                <button
                  onClick={() => setIsWidgetDrawerOpen(false)}
                  className="p-1 text-muted-foreground hover:text-foreground rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3 flex items-center gap-2 shrink-0">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={widgetSearch}
                    onChange={(e) => setWidgetSearch(e.target.value)}
                    placeholder="Search GST, profit, cheques, orders..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-border bg-secondary/40 text-xs focus:outline-none focus:border-primary"
                  />
                </div>
                <button
                  type="button"
                  onClick={resetDefaultWidgets}
                  className="px-2.5 py-1.5 rounded-lg border border-border text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-secondary whitespace-nowrap"
                >
                  Reset 6
                </button>
              </div>

              <div className="mt-3 overflow-y-auto pr-1 space-y-4 flex-1">
                {(['Core Liquidity & Inventory', 'Sales & Profitability', 'GST, Compliance & Payables'] as const).map((cat) => {
                  const catItems = filteredCatalog.filter((w) => w.category === cat);
                  if (catItems.length === 0) return null;
                  return (
                    <div key={cat}>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                        {cat}
                      </div>
                      <div className="divide-y divide-border/70 border border-border/80 rounded-xl px-3 bg-secondary/15">
                        {catItems.map((item) => {
                          const enabled = activeWidgets[item.key];
                          const Icon = item.icon;
                          return (
                            <div key={item.key} className="py-2.5 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-8 h-8 rounded-lg ${item.iconBgClass} flex items-center justify-center shrink-0`}>
                                  <Icon className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-foreground truncate">{item.title}</div>
                                  <div className="text-[10px] text-muted-foreground truncate">{item.description}</div>
                                  <div className="text-[11px] font-mono font-bold text-primary mt-0.5">
                                    {item.getValue(metrics)}
                                  </div>
                                </div>
                              </div>
                              <button
                                onClick={() => toggleWidget(item.key)}
                                className={`p-1.5 rounded-lg border text-xs flex items-center justify-center shrink-0 transition-colors ${
                                  enabled
                                    ? 'bg-primary text-primary-foreground border-primary'
                                    : 'bg-secondary text-muted-foreground border-border hover:text-foreground'
                                }`}
                              >
                                {enabled ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <Button onClick={() => setIsWidgetDrawerOpen(false)} className="w-full text-xs mt-4 shrink-0">
              Done ({Object.values(activeWidgets).filter(Boolean).length} Active)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
