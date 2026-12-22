import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart2,
  BarChart3,
  ChevronRight,
  FileSpreadsheet,
  LineChart,
  PieChart as PieChartIcon,
  Printer,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import {
  InteractiveBarChart,
  InteractivePieChart,
  InteractiveSplineChart,
} from '../../components/charts/AnalyticsCharts';
import { PRESET_LABELS, StandardDatePreset, getPresetDateRange } from '../../components/common/TransactionFilterBar';
import { ContextAnalyticsKpi, ContextAnalyticsResult } from '../../types/reports';
import { toLocalYMD } from '../../utils/date';
import { hasActiveTextSelection } from '../../utils/dom';
import { exportReportToExcel } from '../../utils/export-utils';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';

type ChartMode = 'spline' | 'bar' | 'pie';

function detectPresetFromRange(start: string, end: string): StandardDatePreset {
  for (const p of PRESET_LABELS) {
    const r = getPresetDateRange(p.id);
    if (r.startDate === start && r.endDate === end) {
      return p.id;
    }
  }
  return 'custom';
}

export const PageAnalyticsView: React.FC = () => {
  const { pageAnalyticsContext, goBack, navigateTo, openEditableTransaction } = useUIStore();

  const todayStr = useMemo(() => toLocalYMD(new Date()), []);
  const monthStartStr = useMemo(() => {
    const d = new Date();
    return toLocalYMD(new Date(d.getFullYear(), d.getMonth(), 1));
  }, []);

  const initialStart = pageAnalyticsContext?.dateFrom || monthStartStr;
  const initialEnd = pageAnalyticsContext?.dateTo || todayStr;
  const [startDate, setStartDate] = useState(initialStart);
  const [endDate, setEndDate] = useState(initialEnd);
  const [activePreset, setActivePreset] = useState<StandardDatePreset>(() =>
    pageAnalyticsContext?.dateFrom && pageAnalyticsContext?.dateTo
      ? detectPresetFromRange(initialStart, initialEnd)
      : 'this_month'
  );
  const [chartMode, setChartMode] = useState<ChartMode>('spline');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ContextAnalyticsResult | null>(null);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    const nextStart = pageAnalyticsContext?.dateFrom || monthStartStr;
    const nextEnd = pageAnalyticsContext?.dateTo || todayStr;
    setStartDate(nextStart);
    setEndDate(nextEnd);
    setActivePreset(
      pageAnalyticsContext?.dateFrom && pageAnalyticsContext?.dateTo
        ? detectPresetFromRange(nextStart, nextEnd)
        : 'this_month'
    );
  }, [pageAnalyticsContext?.module, pageAnalyticsContext?.dateFrom, pageAnalyticsContext?.dateTo, monthStartStr, todayStr]);

  const module = pageAnalyticsContext?.module || 'SALE_INVOICES';
  const sourceRoute = pageAnalyticsContext?.sourceRoute || 'dashboard';
  const sourceLabel = pageAnalyticsContext?.sourceLabel || 'Dashboard';

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented || printTarget) return;
      const ui = useUIStore.getState();
      if (ui.isSearchOpen || ui.isCompanyProfileModalOpen || ui.globalEditorTarget) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      goBack(sourceRoute);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [goBack, printTarget, sourceRoute]);

  const loadAnalytics = async () => {
    if (!window.api?.getContextAnalytics) return;
    setLoading(true);
    setError(null);
    try {
      const res = await window.api.getContextAnalytics({
        module,
        dateFrom: startDate,
        dateTo: endDate,
        statusFilter: pageAnalyticsContext?.statusFilter,
      });
      if (res.success && res.data) {
        setData(res.data);
      } else {
        setData(null);
        setError(res.error || 'Failed to load analytics data for this module.');
      }
    } catch (err: any) {
      console.error('Failed to load context analytics:', err);
      setData(null);
      setError(err?.message || 'Unexpected error while loading analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [module, startDate, endDate, pageAnalyticsContext?.statusFilter]);

  const handlePreset = (preset: Exclude<StandardDatePreset, 'custom'>) => {
    const range = getPresetDateRange(preset);
    setActivePreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleExportExcel = () => {
    if (!data) return;
    const summaryRows = data.kpis.map((k) => ({
      Metric: k.label,
      Value: k.value,
      Detail: k.subLabel,
    }));
    const breakdownRows = data.rows.map((r) => {
      const mapped: Record<string, string | number> = {};
      for (const col of data.columns) {
        mapped[col.label] = r[col.key] ?? '';
      }
      return mapped;
    });
    exportReportToExcel(`${data.title.replace(/\s+/g, '_')}_${startDate}_to_${endDate}`, [
      { name: 'Summary KPIs', data: summaryRows },
      { name: 'Breakdown', data: breakdownRows },
    ]);
  };

  const handlePrint = () => {
    if (!data) return;
    setPrintTarget({
      kind: 'report',
      report: {
        title: data.title.toUpperCase(),
        dateRange: `${startDate} to ${endDate}`,
        summaryCards: data.kpis.map((k) => ({ label: k.label, value: k.value })),
        columns: data.columns,
        rows: data.rows,
      },
    });
  };

  const getToneClasses = (tone?: string) => {
    switch (tone) {
      case 'emerald':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'rose':
        return 'text-rose-600 dark:text-rose-400';
      case 'amber':
        return 'text-amber-600 dark:text-amber-400';
      case 'violet':
        return 'text-violet-600 dark:text-violet-400';
      case 'slate':
        return 'text-slate-700 dark:text-slate-300';
      default:
        return 'text-blue-600 dark:text-blue-400';
    }
  };

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-5 animate-in fade-in duration-150">
      <StandardPageHeader
        icon={<BarChart3 className="w-5 h-5" />}
        iconClassName="bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/20"
        title={pageAnalyticsContext?.title || data?.title || 'Context Business Analytics'}
        subtitle={pageAnalyticsContext?.subtitle || data?.subtitle || 'Real-time operational analytics & period breakdown'}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAnalytics()}
            disabled={loading}
            className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        }
      />

      {/* Unified Filter Bar */}
      <div className="bg-card border border-border rounded-xl px-3.5 py-2.5 shadow-xs space-y-2">
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <DateRangePickers
              startDate={startDate}
              endDate={endDate}
              onStartChange={(val) => {
                setStartDate(val);
                setActivePreset('custom');
              }}
              onEndChange={(val) => {
                setEndDate(val);
                setActivePreset('custom');
              }}
              variant="compact"
              className="shrink-0 flex-nowrap"
            />
            <div className="inline-flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-0.5 rounded-lg border border-border/70 overflow-x-auto max-w-full">
              {PRESET_LABELS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePreset(p.id)}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] leading-tight transition-all whitespace-nowrap shrink-0 ${
                    activePreset === p.id
                      ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs ring-1 ring-border/60 font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-700/40 font-medium'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!data}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/40 transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!data}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:border-slate-400/50 transition-colors disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
          <span className="font-medium">{error}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadAnalytics()}
            className="h-7 px-2.5 text-[11px] font-semibold border-rose-500/30 hover:bg-rose-500/15"
          >
            Retry
          </Button>
        </div>
      )}

      {/* 4 Contextual KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 min-w-0">
        {(
          data?.kpis ||
          (['Metric 1', 'Metric 2', 'Metric 3', 'Metric 4'].map(
            (fallbackLabel): ContextAnalyticsKpi =>
              loading
                ? { label: 'Loading...', value: '—', subLabel: 'Fetching period metrics', tone: 'slate' }
                : {
                    label: error ? 'Unavailable' : fallbackLabel,
                    value: '—',
                    subLabel: error ? 'No data — check error above' : 'No data',
                    tone: 'slate',
                  }
          ))
        ).map((k, idx) => (
          <Card key={idx} className="p-4 bg-card border-border rounded-xl shadow-xs min-w-0 overflow-hidden">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground truncate">
              {k.label}
            </div>
            <div className={`text-[22px] font-bold tracking-tight tabular-nums mt-1 flex items-center gap-1.5 ${getToneClasses(k.tone)}`}>
              <span className="truncate">{k.value}</span>
              {typeof k.growthPercent === 'number' && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded-full font-semibold ${
                    k.growthPercent >= 0
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {k.growthPercent >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {Math.abs(k.growthPercent)}%
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground mt-1 truncate">{k.subLabel}</div>
          </Card>
        ))}
      </div>

      {/* Interactive Trend & Distribution Chart */}
      <Card className="p-5 bg-card border-border rounded-xl shadow-xs min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-start sm:items-center justify-between gap-3 pb-3 border-b border-border mb-4 min-w-0">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground flex items-center gap-2">
              <LineChart className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{data?.trendTitle || 'Trend & Distribution'}</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Window: {startDate} to {endDate} • {(data?.trendSeries || []).length} data point(s)
            </p>
          </div>
          <div className="inline-flex items-center shrink-0 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-border text-xs font-medium">
            {(
              [
                ['spline', LineChart, 'Spline'],
                ['bar', BarChart2, 'Bar'],
                ['pie', PieChartIcon, 'Pie'],
              ] as const
            ).map(([m, Icon, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setChartMode(m)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition-all ${
                  chartMode === m
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {chartMode === 'spline' && (
          <InteractiveSplineChart
            data={data?.trendSeries || []}
            primaryLabel="Period Value"
            countLabel="Entries"
            accentColor="#2563EB"
            height={280}
          />
        )}
        {chartMode === 'bar' && (
          <InteractiveBarChart
            data={data?.trendSeries || []}
            primaryLabel="Period Value"
            countLabel="Entries"
            accentColor="#2563EB"
            height={280}
          />
        )}
        {chartMode === 'pie' && (
          <InteractivePieChart
            title={data?.distributionTitle || 'Distribution'}
            centerLabel="Total"
            items={data?.distribution || []}
          />
        )}
      </Card>

      {/* Top Breakdown Table */}
      <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              {data?.tableTitle || 'Detailed Breakdown'}
            </h2>
            <span className="text-xs text-muted-foreground font-mono tabular-nums">
              {(() => {
                const rawRows = data?.rows || [];
                const q = tableSearch.trim().toLowerCase();
                const filtered = q
                  ? rawRows.filter((r) =>
                      (data?.columns || []).some((c) =>
                        String(r[c.key] ?? '').toLowerCase().includes(q)
                      )
                    )
                  : rawRows;
                return `${filtered.length} row(s)`;
              })()}
            </span>
          </div>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search breakdown rows..."
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              className="w-full bg-secondary/40 border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/50 text-slate-500 dark:text-muted-foreground border-b border-border uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                {(data?.columns || []).map((col) => {
                  const isSorted = sortKey === col.key;
                  return (
                    <th
                      key={col.key}
                      onClick={() => {
                        if (sortKey === col.key) {
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        } else {
                          setSortKey(col.key);
                          setSortDir(col.align === 'right' ? 'desc' : 'asc');
                        }
                      }}
                      className={`py-3 px-4 cursor-pointer hover:text-foreground transition-colors ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>{col.label}</span>
                        {!isSorted ? (
                          <ArrowUpDown className="w-3 h-3 opacity-40" />
                        ) : sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 text-blue-600" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-blue-600" />
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {(() => {
                if (!data || data.rows.length === 0) {
                  return (
                    <tr>
                      <td
                        colSpan={Math.max(1, data?.columns.length || 4)}
                        className="py-10 text-center text-muted-foreground text-xs"
                      >
                        No records matched this date range. Try widening your filter dates.
                      </td>
                    </tr>
                  );
                }
                const q = tableSearch.trim().toLowerCase();
                let visibleRows = q
                  ? data.rows.filter((r) =>
                      data.columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q))
                    )
                  : [...data.rows];
                if (sortKey) {
                  const parseVal = (val: unknown): number | string => {
                    if (typeof val === 'number') return val;
                    const s = String(val ?? '').trim();
                    const cleaned = s.replace(/[₹$,%\s,]/g, '');
                    if (cleaned !== '' && !Number.isNaN(Number(cleaned))) return Number(cleaned);
                    return s.toLowerCase();
                  };
                  visibleRows.sort((a, b) => {
                    const av = parseVal(a[sortKey]);
                    const bv = parseVal(b[sortKey]);
                    let cmp = 0;
                    if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
                    else cmp = String(av).localeCompare(String(bv));
                    return sortDir === 'asc' ? cmp : -cmp;
                  });
                }
                if (visibleRows.length === 0) {
                  return (
                    <tr>
                      <td
                        colSpan={Math.max(1, data.columns.length)}
                        className="py-10 text-center text-muted-foreground text-xs space-y-3"
                      >
                        <div>
                          {tableSearch
                            ? <>No rows matched &ldquo;{tableSearch}&rdquo;.</>
                            : 'No records found for this date window.'}
                        </div>
                        {!tableSearch && activePreset !== 'this_fiscal_year' && (
                          <button
                            type="button"
                            onClick={() => handlePreset('this_fiscal_year')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-semibold transition-colors cursor-pointer"
                          >
                            Switch to This Fiscal Year
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                }

                const openRowDrilldown = async (row: Record<string, any>) => {
                  const dd = row?._drilldown as
                    | { kind?: string; id?: number; txnType?: number; route?: string }
                    | undefined;
                  if (dd?.kind === 'txn' && dd.id && dd.txnType) {
                    openEditableTransaction(dd.id, dd.txnType);
                    return;
                  }
                  if (dd?.kind === 'party' && dd.id) {
                    const partyStore = usePartyStore.getState();
                    let found = partyStore.parties.find((p) => Number(p.name_id) === Number(dd.id));
                    if (!found && window.api?.getParty) {
                      try {
                        found = (await window.api.getParty(dd.id)) || undefined;
                      } catch {
                        // fall through to register
                      }
                    }
                    if (found) partyStore.selectParty(found);
                    navigateTo('parties');
                    return;
                  }
                  if (dd?.kind === 'item' && dd.id) {
                    const itemStore = useItemStore.getState();
                    let found = itemStore.items.find((it) => Number(it.item_id) === Number(dd.id));
                    if (!found && window.api?.getItem) {
                      try {
                        found = (await window.api.getItem(dd.id)) || undefined;
                      } catch {
                        // fall through to register
                      }
                    }
                    if (found) itemStore.selectItem(found);
                    navigateTo('items');
                    return;
                  }
                  if (dd?.kind === 'route' && dd.route) {
                    navigateTo(dd.route as any);
                    return;
                  }
                  navigateTo(sourceRoute || 'dashboard');
                };

                return visibleRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    data-nav-row=""
                    tabIndex={0}
                    onClick={() => {
                      if (hasActiveTextSelection()) return;
                      void openRowDrilldown(row);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void openRowDrilldown(row);
                      }
                    }}
                    title={
                      row?._drilldown?.kind === 'item'
                        ? 'Click to inspect item & stock history'
                        : row?._drilldown?.kind === 'party'
                          ? 'Click to open party ledger'
                          : row?._drilldown?.kind === 'txn'
                            ? 'Click to open voucher editor'
                            : `Click to open ${sourceLabel}`
                    }
                    className="group hover:bg-secondary/40 transition-colors cursor-pointer"
                  >
                    {data.columns.map((col, cIdx) => {
                      const isLast = cIdx === data.columns.length - 1;
                      return (
                        <td
                          key={col.key}
                          className={`py-3 px-4 text-[13.5px] tabular-nums select-text ${
                            col.align === 'right' ? 'text-right font-semibold' : ''
                          } ${cIdx === 0 ? 'font-medium text-foreground' : 'text-slate-700 dark:text-slate-300'} ${
                            col.isMono ? 'font-mono text-xs' : ''
                          }`}
                        >
                          {isLast ? (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span>{String(row[col.key] ?? '-')}</span>
                              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-primary transition-colors shrink-0" />
                            </span>
                          ) : (
                            String(row[col.key] ?? '-')
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
      </div>

      <UniversalPrintPreviewModal
        isOpen={Boolean(printTarget)}
        target={printTarget}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
