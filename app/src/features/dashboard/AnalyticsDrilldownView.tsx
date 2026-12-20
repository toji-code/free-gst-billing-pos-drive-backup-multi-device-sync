import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  Package,
  Printer,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { ModernSelect } from '../../components/common/ModernSelect';
import {
  AnalyticsDrilldownResult,
  AnalyticsDrilldownView as DrilldownViewKey,
} from '../../types/reports';
import {
  DATE_PRESET_OPTIONS,
  DatePresetKey,
  getDateRangeForPreset,
} from '../../utils/date';
import {
  getActiveCurrencySymbol,
  getBaseCurrencyMeta,
  useActiveCurrencySymbol,
} from '../../utils/currency';

interface Props {
  view: DrilldownViewKey;
  mode: 'sales' | 'purchase';
  initialStartDate: string;
  initialEndDate: string;
  initialPreset: DatePresetKey | 'custom';
  companyName?: string;
  onBack: (nextStartDate: string, nextEndDate: string, nextPreset: DatePresetKey | 'custom') => void;
}

const VIEW_META: Record<
  DrilldownViewKey,
  {
    title: string;
    subtitle: string;
    icon: 'package' | 'users' | 'alert' | 'credit';
    defaultSort: string;
    defaultDir: 'asc' | 'desc';
    hasCategory?: boolean;
    hasMetricToggle?: 'sales' | 'purchase';
    hasMinMargin?: boolean;
    hasMaxQty?: boolean;
    hasInactiveDays?: boolean;
    hasAging?: boolean;
  }
> = {
  'item-performance': {
    title: 'Item Performance & Inventory Intelligence',
    subtitle: 'Full catalog performance across category, stock status, quantity sold, revenue & profit',
    icon: 'package',
    defaultSort: 'revenue',
    defaultDir: 'desc',
    hasCategory: true,
  },
  'top-performing': {
    title: 'Top Performing Items',
    subtitle: 'Ranked by revenue or quantity sold in the selected period',
    icon: 'package',
    defaultSort: 'revenue',
    defaultDir: 'desc',
    hasCategory: true,
    hasMetricToggle: 'sales',
  },
  'most-profitable': {
    title: 'Most Profitable Items',
    subtitle: 'Ranked by gross profit & margin percentage with minimum margin filtering',
    icon: 'package',
    defaultSort: 'profit',
    defaultDir: 'desc',
    hasCategory: true,
    hasMinMargin: true,
  },
  'slow-moving': {
    title: 'Slow-Moving Inventory',
    subtitle: 'Low-velocity items tying up stock value with configurable max-qty threshold',
    icon: 'alert',
    defaultSort: 'stockValue',
    defaultDir: 'desc',
    hasCategory: true,
    hasMaxQty: true,
  },
  'top-customers': {
    title: 'Top Customers',
    subtitle: 'Customers ranked by total spend, invoice count, AOV & last purchase date',
    icon: 'users',
    defaultSort: 'total',
    defaultDir: 'desc',
  },
  'inactive-customers': {
    title: 'Inactive Customers',
    subtitle: 'Customers with zero sales in the selected period, filterable by inactivity duration',
    icon: 'alert',
    defaultSort: 'balance',
    defaultDir: 'desc',
    hasInactiveDays: true,
  },
  'receivables-ledger': {
    title: 'Receivables Ledger',
    subtitle: 'Pending customer balances with aging bucket analysis and overdue tracking',
    icon: 'credit',
    defaultSort: 'due',
    defaultDir: 'desc',
    hasAging: true,
  },
  'purchased-items': {
    title: 'Purchased Items & Procurement Intelligence',
    subtitle: 'Complete procurement catalog with category, GST tax, qty purchased & total spend',
    icon: 'package',
    defaultSort: 'spend',
    defaultDir: 'desc',
    hasCategory: true,
  },
  'top-purchased': {
    title: 'Top Purchased Items',
    subtitle: 'Items ranked by purchase quantity or spend in the selected period',
    icon: 'package',
    defaultSort: 'qty',
    defaultDir: 'desc',
    hasCategory: true,
    hasMetricToggle: 'purchase',
  },
  'highest-spend': {
    title: 'Highest Spend Items',
    subtitle: 'Items ranked by total purchase spend with GST tax breakdown',
    icon: 'package',
    defaultSort: 'spend',
    defaultDir: 'desc',
    hasCategory: true,
  },
  'low-stock-alert': {
    title: 'Low Stock Alert',
    subtitle: 'Items at or below reorder threshold with suggested reorder quantities',
    icon: 'alert',
    defaultSort: 'stock',
    defaultDir: 'asc',
    hasCategory: true,
  },
  'top-suppliers': {
    title: 'Top Suppliers',
    subtitle: 'Suppliers ranked by total purchase spend, bill count & average bill value',
    icon: 'users',
    defaultSort: 'total',
    defaultDir: 'desc',
  },
  'inactive-suppliers': {
    title: 'Inactive Suppliers',
    subtitle: 'Verified suppliers with zero bills in the selected period (customer-only parties excluded)',
    icon: 'alert',
    defaultSort: 'balance',
    defaultDir: 'desc',
    hasInactiveDays: true,
  },
  'payables-ledger': {
    title: 'Payables Ledger',
    subtitle: 'Pending supplier balances with aging bucket filters and overdue tracking',
    icon: 'credit',
    defaultSort: 'due',
    defaultDir: 'desc',
    hasAging: true,
  },
};

const PAGE_SIZE = 50;

export const AnalyticsDrilldownView: React.FC<Props> = ({
  view,
  mode,
  initialStartDate,
  initialEndDate,
  initialPreset,
  companyName,
  onBack,
}) => {
  useActiveCurrencySymbol();
  const sym = getActiveCurrencySymbol();
  const locale = getBaseCurrencyMeta().locale;
  const meta = VIEW_META[view];

  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [activePreset, setActivePreset] = useState<DatePresetKey | 'custom'>(initialPreset);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [minMargin, setMinMargin] = useState<number>(0);
  const [maxQty, setMaxQty] = useState<number>(5);
  const [inactiveDays, setInactiveDays] = useState<string>('all');
  const [agingBucket, setAgingBucket] = useState<string>('all');
  const [sortBy, setSortBy] = useState(meta.defaultSort);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(meta.defaultDir);
  const [page, setPage] = useState(0);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalyticsDrilldownResult | null>(null);

  const isItemView =
    view === 'item-performance' ||
    view === 'top-performing' ||
    view === 'most-profitable' ||
    view === 'slow-moving' ||
    view === 'purchased-items' ||
    view === 'top-purchased' ||
    view === 'highest-spend';

  const isPartyTop = view === 'top-customers' || view === 'top-suppliers';
  const isPartyInactive = view === 'inactive-customers' || view === 'inactive-suppliers';
  const isLedger = view === 'receivables-ledger' || view === 'payables-ledger';
  const isLowStock = view === 'low-stock-alert';

  const fetchData = async () => {
    if (!window.api?.getAnalyticsDrilldown) return;
    setLoading(true);
    try {
      const res = await window.api.getAnalyticsDrilldown({
        view,
        mode,
        startDate,
        endDate,
        search,
        category,
        minMargin,
        maxQty,
        inactiveDays,
        agingBucket,
        sortBy,
        sortDir,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      if (res.success && res.data) {
        setResult(res.data);
      }
    } catch (err) {
      console.error('Failed to load drill-down analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, mode, startDate, endDate, search, category, minMargin, maxQty, inactiveDays, agingBucket, sortBy, sortDir, page]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        e.stopPropagation();
        onBack(startDate, endDate, activePreset);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack, startDate, endDate, activePreset]);

  const handlePreset = (preset: DatePresetKey) => {
    const range = getDateRangeForPreset(preset);
    setActivePreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setPage(0);
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'name' || col === 'category' ? 'asc' : 'desc');
    }
    setPage(0);
  };

  const SortIcon = ({ col }: { col: string }) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 opacity-40 inline ml-1" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600 inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600 inline ml-1" />
    );
  };

  const fmtMoney = (v: number) =>
    `${sym} ${(Number(v) || 0).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const totalCount = result?.totalCount || 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rows = result?.rows || [];

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const headers = Object.keys(rows[0]);
    const lines = [
      `${meta.title} (${companyName || 'Company'})`,
      `Period: ${startDate} to ${endDate}`,
      '',
      headers.join(','),
      ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? '')).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${view}_${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const headerIcon = useMemo(() => {
    if (meta.icon === 'users') return <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
    if (meta.icon === 'alert') return <AlertTriangle className="w-5 h-5 text-amber-500" />;
    if (meta.icon === 'credit') return <CreditCard className="w-5 h-5 text-rose-500" />;
    return <Package className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />;
  }, [meta.icon]);

  return (
    <div className="space-y-5 text-foreground select-text">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onBack(startDate, endDate, activePreset)}
            className="gap-1.5 font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Analytics</span>
          </Button>
          <div className="h-5 w-px bg-border" />
          <div>
            <h1 className="text-lg font-bold tracking-tight text-foreground flex items-center gap-2">
              {headerIcon}
              <span>{meta.title}</span>
            </h1>
            <p className="text-xs text-muted-foreground">{meta.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button size="sm" variant="outline" onClick={handleExportCsv} className="gap-1.5 text-xs font-semibold">
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export Excel</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 text-xs font-semibold">
            <Printer className="w-3.5 h-3.5 text-blue-600" />
            <span>PDF / Print</span>
          </Button>
        </div>
      </div>

      {/* Date Filter Bar (includes This Fiscal Year) */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 bg-card border border-border rounded-xl p-3 shadow-xs">
        <div className="inline-flex flex-wrap items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
          {DATE_PRESET_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => handlePreset(p.key)}
              className={`px-3 py-1.5 rounded-md transition-all ${
                activePreset === p.key
                  ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <DateRangePickers
          startDate={startDate}
          endDate={endDate}
          onStartChange={(d) => {
            setStartDate(d);
            setActivePreset('custom');
            setPage(0);
          }}
          onEndChange={(d) => {
            setEndDate(d);
            setActivePreset('custom');
            setPage(0);
          }}
        />
      </div>

      {/* Contextual KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {(result?.kpis || []).map((k, idx) => {
          const colorCls =
            k.tone === 'emerald'
              ? 'text-emerald-600 dark:text-emerald-400'
              : k.tone === 'rose'
                ? 'text-rose-600 dark:text-rose-400'
                : k.tone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400'
                  : k.tone === 'purple'
                    ? 'text-purple-600 dark:text-purple-400'
                    : k.tone === 'blue'
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-foreground';
          const displayVal =
            k.subtext === 'currency' && typeof k.value === 'number'
              ? fmtMoney(k.value)
              : typeof k.value === 'number'
                ? k.value.toLocaleString(locale)
                : k.value;
          return (
            <Card key={idx} className="p-4 bg-card border-border shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {k.label}
              </div>
              <div className={`text-2xl font-bold font-mono mt-1 ${colorCls}`}>{displayVal}</div>
            </Card>
          );
        })}
      </div>

      {/* Focused Filters & Table */}
      <Card className="p-5 bg-card border-border shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder={isItemView || isLowStock ? 'Search item name, code, category...' : 'Search party name or phone...'}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                className="w-full bg-secondary/40 border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {meta.hasCategory && (
              <ModernSelect
                aria-label="Filter by category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(0);
                }}
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-foreground min-w-[148px]"
              >
                <option value="all">All Categories</option>
                {(result?.categories || []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </ModernSelect>
            )}

            {meta.hasMetricToggle && (
              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-border text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setSortBy('qty');
                    setSortDir('desc');
                    setPage(0);
                  }}
                  className={`px-2.5 py-1 rounded-md ${sortBy === 'qty' ? 'bg-white dark:bg-slate-700 font-bold text-blue-600 shadow-xs' : 'text-muted-foreground'}`}
                >
                  By Qty
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSortBy(meta.hasMetricToggle === 'purchase' ? 'spend' : 'revenue');
                    setSortDir('desc');
                    setPage(0);
                  }}
                  className={`px-2.5 py-1 rounded-md ${sortBy === 'revenue' || sortBy === 'spend' ? 'bg-white dark:bg-slate-700 font-bold text-blue-600 shadow-xs' : 'text-muted-foreground'}`}
                >
                  By {meta.hasMetricToggle === 'purchase' ? 'Spend' : 'Revenue'}
                </button>
              </div>
            )}

            {meta.hasMinMargin && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Min Margin %:</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minMargin}
                  onChange={(e) => {
                    setMinMargin(Number(e.target.value) || 0);
                    setPage(0);
                  }}
                  className="w-16 bg-secondary/40 border border-border rounded-md px-2 py-1 text-xs text-foreground font-mono"
                />
              </label>
            )}

            {meta.hasMaxQty && (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Max Qty Moved:</span>
                <input
                  type="number"
                  min={0}
                  value={maxQty}
                  onChange={(e) => {
                    setMaxQty(Math.max(0, Number(e.target.value) || 0));
                    setPage(0);
                  }}
                  className="w-16 bg-secondary/40 border border-border rounded-md px-2 py-1 text-xs text-foreground font-mono"
                />
              </label>
            )}

            {meta.hasInactiveDays && (
              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-border text-xs">
                {[
                  { k: 'all', l: 'All' },
                  { k: '30', l: '30+d' },
                  { k: '60', l: '60+d' },
                  { k: '90', l: '90+d' },
                  { k: 'never', l: 'Never' },
                ].map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => {
                      setInactiveDays(opt.k);
                      setPage(0);
                    }}
                    className={`px-2.5 py-1 rounded-md ${inactiveDays === opt.k ? 'bg-white dark:bg-slate-700 font-bold text-amber-600 shadow-xs' : 'text-muted-foreground'}`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>
            )}

            {meta.hasAging && (
              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-border text-xs">
                {[
                  { k: 'all', l: 'All' },
                  { k: '0-30', l: '0-30d' },
                  { k: '31-60', l: '31-60d' },
                  { k: '61-90', l: '61-90d' },
                  { k: '90+', l: '90+d' },
                ].map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => {
                      setAgingBucket(opt.k);
                      setPage(0);
                    }}
                    className={`px-2.5 py-1 rounded-md ${agingBucket === opt.k ? 'bg-white dark:bg-slate-700 font-bold text-rose-600 shadow-xs' : 'text-muted-foreground'}`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="text-xs text-muted-foreground font-mono">
            {totalCount.toLocaleString(locale)} records &bull; Page {page + 1} / {totalPages}
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="h-64 flex items-center justify-center text-xs text-muted-foreground">
              <RefreshCw className="w-5 h-5 animate-spin mr-2" />
              Loading analytics...
            </div>
          ) : rows.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-muted-foreground">
              No records match the current filters.
            </div>
          ) : isItemView ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('name')}>Item Name <SortIcon col="name" /></th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('category')}>Category <SortIcon col="category" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('qty')}>{mode === 'purchase' ? 'Qty Purchased' : 'Qty Sold'} <SortIcon col="qty" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('revenue')}>{mode === 'purchase' ? 'Total Spend' : 'Revenue'} <SortIcon col="revenue" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort(mode === 'purchase' ? 'tax' : 'profit')}>{mode === 'purchase' ? 'GST Tax' : 'Gross Profit'} <SortIcon col={mode === 'purchase' ? 'tax' : 'profit'} /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('margin')}>{mode === 'purchase' ? 'Tax %' : 'Margin %'} <SortIcon col="margin" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('stock')}>Stock <SortIcon col="stock" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('stockValue')}>Stock Value <SortIcon col="stockValue" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('lastDate')}>Last Activity <SortIcon col="lastDate" /></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((r, i) => (
                  <tr key={`${r.itemId}-${i}`} className="hover:bg-secondary/40 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-foreground">{r.itemName}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">{r.categoryName}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold">{r.qty}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400">{fmtMoney(r.revenue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">{fmtMoney(mode === 'purchase' ? r.tax : r.profit)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{mode === 'purchase' ? `${r.taxPercent}%` : `${r.marginPercent}%`}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{r.currentStock}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-600 dark:text-amber-400">{fmtMoney(r.stockValue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">{r.lastTxnDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : isLowStock ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('name')}>Item Name <SortIcon col="name" /></th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('category')}>Category <SortIcon col="category" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('stock')}>Current Stock <SortIcon col="stock" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('minStock')}>Min Stock <SortIcon col="minStock" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('reorder')}>Suggested Reorder <SortIcon col="reorder" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('stockValue')}>Stock Value <SortIcon col="stockValue" /></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((r, i) => (
                  <tr key={`${r.itemId}-${i}`} className="hover:bg-secondary/40 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-foreground">{r.itemName}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">{r.categoryName}</td>
                    <td className={`py-2.5 px-3 text-right font-mono font-bold ${r.currentStock <= 0 ? 'text-rose-600' : 'text-amber-600'}`}>{r.currentStock}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{r.minStock}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400">{r.suggestedReorder}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtMoney(r.stockValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : isPartyTop ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('name')}>Party Name <SortIcon col="name" /></th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('bills')}>Bills <SortIcon col="bills" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('total')}>{mode === 'purchase' ? 'Total Spend' : 'Total Revenue'} <SortIcon col="total" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('avgBill')}>{mode === 'purchase' ? 'Avg Bill' : 'AOV'} <SortIcon col="avgBill" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('lastDate')}>Last Date <SortIcon col="lastDate" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('balance')}>Balance <SortIcon col="balance" /></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((r, i) => (
                  <tr key={`${r.partyId}-${i}`} className="hover:bg-secondary/40 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-foreground">{r.partyName}</td>
                    <td className="py-2.5 px-3 font-mono text-muted-foreground">{r.phone || '-'}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{r.billCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400">{fmtMoney(r.totalAmount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtMoney(r.avgBill)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">{r.lastTxnDate}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtMoney(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : isPartyInactive ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('name')}>Party Name <SortIcon col="name" /></th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('lastDate')}>Last Date <SortIcon col="lastDate" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('daysInactive')}>Days Inactive <SortIcon col="daysInactive" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('lifetime')}>Lifetime Value <SortIcon col="lifetime" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('balance')}>Current Balance <SortIcon col="balance" /></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((r, i) => (
                  <tr key={`${r.partyId}-${i}`} className="hover:bg-secondary/40 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-foreground">{r.partyName}</td>
                    <td className="py-2.5 px-3 font-mono text-muted-foreground">{r.phone || '-'}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">{r.lastTxnDate}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-600">{r.daysInactive === null ? 'Never' : `${r.daysInactive}d`}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{fmtMoney(r.lifetimeValue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">{fmtMoney(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : isLedger ? (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-[11px] font-semibold uppercase">
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort('name')}>Party Name <SortIcon col="name" /></th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('pendingBills')}>Pending Bills <SortIcon col="pendingBills" /></th>
                  <th className="py-2.5 px-3 text-right">Oldest Bill Date</th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('overdueDays')}>Overdue Days <SortIcon col="overdueDays" /></th>
                  <th className="py-2.5 px-3 text-right cursor-pointer" onClick={() => toggleSort('due')}>{mode === 'purchase' ? 'Payable Amount' : 'Receivable Amount'} <SortIcon col="due" /></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((r, i) => (
                  <tr key={`${r.partyId}-${i}`} className="hover:bg-secondary/40 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-foreground">{r.partyName}</td>
                    <td className="py-2.5 px-3 font-mono text-muted-foreground">{r.phone || '-'}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{r.pendingBills}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">{r.oldestDueDate}</td>
                    <td className={`py-2.5 px-3 text-right font-mono font-bold ${r.overdueDays > 60 ? 'text-rose-600' : r.overdueDays > 30 ? 'text-amber-600' : 'text-foreground'}`}>{r.overdueDays}d</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">{fmtMoney(r.dueAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-3 border-t border-border">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="gap-1 text-xs"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </Button>
            <span className="text-xs text-muted-foreground font-mono">
              Showing {page * PAGE_SIZE + 1}–{Math.min(totalCount, (page + 1) * PAGE_SIZE)} of {totalCount}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="gap-1 text-xs"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
};
