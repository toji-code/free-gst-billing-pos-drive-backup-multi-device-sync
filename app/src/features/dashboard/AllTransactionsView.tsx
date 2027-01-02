import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  FileSpreadsheet,
  List,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { Button } from '../../components/ui/button';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import {
  PRESET_LABELS,
  StandardDatePreset,
  getPresetDateRange,
} from '../../components/common/TransactionFilterBar';
import { toLocalYMD } from '../../utils/date';
import { roundMoney } from '../../utils/money';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { formatShortTxnDate, getTxnBadgeMeta } from '../../utils/txn-badge';
import { exportReportToExcel } from '../../utils/export-utils';
import { hasActiveTextSelection } from '../../utils/dom';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';

type TypeTab = 'ALL' | 'SALES' | 'PURCHASE' | 'PAYMENT' | 'EXPENSE';
type StatusFilter = 'ALL' | 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERDUE';
type SortKey = 'date' | 'refNo' | 'partyName' | 'total' | 'balance';

interface AllTxnRow {
  txnId: number;
  txnType: number;
  date: string;
  refNo: string;
  voucherType: string;
  partyName: string;
  paymentMode: string;
  dueDate: string;
  tax: number;
  total: number;
  settled: number;
  balance: number;
  status: string;
}

const TYPE_TABS: Array<{ id: TypeTab; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'SALES', label: 'Sales' },
  { id: 'PURCHASE', label: 'Purchases' },
  { id: 'PAYMENT', label: 'Payments' },
  { id: 'EXPENSE', label: 'Expenses' },
];

const STATUS_OPTIONS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'ALL', label: 'All Statuses' },
  { id: 'PAID', label: 'Paid' },
  { id: 'PARTIAL', label: 'Partial' },
  { id: 'UNPAID', label: 'Unpaid / Open' },
  { id: 'OVERDUE', label: 'Overdue' },
];

function getStatusPillClass(status: string): string {
  const up = String(status || '').toUpperCase();
  if (up === 'PAID') return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20';
  if (up === 'PARTIAL') return 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20';
  if (up.startsWith('OVERDUE')) return 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20';
  return 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20';
}

export const AllTransactionsView: React.FC = () => {
  useActiveCurrencySymbol();
  const { openEditableTransaction } = useUIStore();

  const todayStr = useMemo(() => toLocalYMD(new Date()), []);
  const monthStartStr = useMemo(() => {
    const d = new Date();
    return toLocalYMD(new Date(d.getFullYear(), d.getMonth(), 1));
  }, []);

  const [startDate, setStartDate] = useState(monthStartStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activePreset, setActivePreset] = useState<StandardDatePreset>('this_month');
  const [isAllTime, setIsAllTime] = useState(false);

  const [typeTab, setTypeTab] = useState<TypeTab>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const allTxnScrollRef = useRef<HTMLDivElement>(null);
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<AllTxnRow[]>([]);

  const loadTransactions = useCallback(async () => {
    if (!window.api?.runReport) return;
    setLoading(true);
    setError(null);
    try {
      const params = isAllTime
        ? { isAllTime: true }
        : { startDate, endDate };
      const res = await window.api.runReport('all_transactions', params);
      if (res?.success && Array.isArray(res.data?.rows)) {
        setRows(res.data.rows as AllTxnRow[]);
      } else {
        setRows([]);
        setError(res?.error || 'Could not load transactions.');
      }
    } catch (err: any) {
      setRows([]);
      setError(err?.message || 'Failed to load transactions.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, isAllTime]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const handlePreset = (preset: StandardDatePreset) => {
    if (preset === 'custom') return;
    setIsAllTime(false);
    setActivePreset(preset);
    const range = getPresetDateRange(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (typeTab === 'SALES' && ![1, 101, 21, 24, 27, 30, 83].includes(Number(r.txnType))) return false;
      if (typeTab === 'PURCHASE' && ![2, 23, 28].includes(Number(r.txnType))) return false;
      if (typeTab === 'PAYMENT' && ![3, 4].includes(Number(r.txnType))) return false;
      if (typeTab === 'EXPENSE' && Number(r.txnType) !== 7) return false;

      if (statusFilter !== 'ALL') {
        const up = String(r.status || '').toUpperCase();
        if (statusFilter === 'OVERDUE' && !up.startsWith('OVERDUE')) return false;
        if (statusFilter === 'UNPAID' && !['UNPAID', 'OPEN', 'PENDING'].includes(up)) return false;
        if ((statusFilter === 'PAID' || statusFilter === 'PARTIAL') && up !== statusFilter) return false;
      }

      if (q) {
        return (
          String(r.partyName || '').toLowerCase().includes(q) ||
          String(r.refNo || '').toLowerCase().includes(q) ||
          String(r.voucherType || '').toLowerCase().includes(q) ||
          String(r.paymentMode || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'total' || sortKey === 'balance') {
        cmp = Number(a[sortKey] || 0) - Number(b[sortKey] || 0);
      } else if (sortKey === 'date') {
        cmp = String(a.date || '').localeCompare(String(b.date || '')) || a.txnId - b.txnId;
      } else {
        cmp = String(a[sortKey] || '').localeCompare(String(b[sortKey] || ''));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [rows, typeTab, statusFilter, searchQuery, sortKey, sortDir]);

  const summary = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const r of filteredRows) {
      const amt = Number(r.total || 0);
      if ([1, 101, 3, 23].includes(Number(r.txnType))) inflow = roundMoney(inflow + amt);
      else if ([2, 4, 7, 21].includes(Number(r.txnType))) outflow = roundMoney(outflow + amt);
    }
    return {
      count: filteredRows.length,
      inflow,
      outflow,
      net: roundMoney(inflow - outflow),
    };
  }, [filteredRows]);

  const sym = getActiveCurrencySymbol();
  const locale = getBaseCurrencyMeta().locale;
  const fmtMoney = (v: number) =>
    `${sym} ${roundMoney(v).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const handleExport = () => {
    const label = isAllTime ? 'all_time' : `${startDate}_to_${endDate}`;
    exportReportToExcel(`All_Transactions_${label}`, [
      {
        name: 'Summary',
        data: [
          { Metric: 'Total Records', Value: summary.count },
          { Metric: `Total Inflow (${sym})`, Value: summary.inflow },
          { Metric: `Total Outflow (${sym})`, Value: summary.outflow },
          { Metric: `Net Flow (${sym})`, Value: summary.net },
        ],
      },
      {
        name: 'Transactions',
        data: filteredRows.map((r) => ({
          Date: String(r.date || '').slice(0, 10),
          'Ref #': r.refNo,
          Type: r.voucherType,
          'Party / Category': r.partyName,
          Mode: r.paymentMode,
          [`Total (${sym})`]: roundMoney(r.total),
          [`Paid / Recd (${sym})`]: roundMoney(r.settled),
          [`Balance (${sym})`]: roundMoney(r.balance),
          Status: r.status,
        })),
      },
    ]);
  };

  const SortIcon: React.FC<{ col: SortKey }> = ({ col }) => {
    if (sortKey !== col) return <ArrowUpDown className="w-3 h-3 opacity-40" />;
    return sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-primary" /> : <ArrowDown className="w-3 h-3 text-primary" />;
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      <StandardPageHeader
        icon={<List className="w-5 h-5" />}
        iconClassName="bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/20"
        title="All Transactions"
        subtitle={`${summary.count} ${summary.count === 1 ? 'record' : 'records'} • Click any row to open its editor`}
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadTransactions()}
              disabled={loading}
              className="h-9 px-3 rounded-lg text-xs font-semibold gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExport}
              disabled={filteredRows.length === 0}
              className="h-9 px-3 rounded-lg text-xs font-semibold gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export Excel</span>
            </Button>
          </div>
        }
      />

      {/* Filter Toolbar */}
      <div className="bg-card border border-border rounded-xl p-3.5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Date Presets + All Time */}
          <div className="inline-flex flex-wrap items-center bg-secondary/60 p-1 rounded-lg border border-border text-xs font-medium gap-0.5">
            {PRESET_LABELS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePreset(p.id)}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  !isAllTime && activePreset === p.id
                    ? 'bg-card text-primary font-bold shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setIsAllTime(true)}
              className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                isAllTime
                  ? 'bg-card text-primary font-bold shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              All Time
            </button>
          </div>

          <DateRangePickers
            startDate={startDate}
            endDate={endDate}
            onStartChange={(d) => {
              setIsAllTime(false);
              setStartDate(d);
              setActivePreset('custom');
            }}
            onEndChange={(d) => {
              setIsAllTime(false);
              setEndDate(d);
              setActivePreset('custom');
            }}
          />
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-2 border-t border-border">
          {/* Type Tabs */}
          <div className="inline-flex flex-wrap items-center bg-secondary/60 p-1 rounded-lg border border-border text-xs font-medium gap-0.5">
            {TYPE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeTab(tab.id)}
                className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                  typeTab === tab.id
                    ? 'bg-card text-primary font-bold shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 md:flex-initial">
            <div className="relative flex-1 md:w-64">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search party, ref #, type..."
                className="w-full h-9 pl-9 pr-8 rounded-lg border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Count</div>
          <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
            {summary.count.toLocaleString(locale)}
          </div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Inflow</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {fmtMoney(summary.inflow)}
          </div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Outflow</div>
          <div className="text-xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
            {fmtMoney(summary.outflow)}
          </div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Net Flow</div>
          <div
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              summary.net >= 0 ? 'text-primary' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmtMoney(summary.net)}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {/* Full-Width Transactions Table */}
      <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
        <div ref={allTxnScrollRef} className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-border bg-secondary/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="py-3 px-4">
                  <button type="button" onClick={() => handleSort('partyName')} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    <span>Transaction</span>
                    <SortIcon col="partyName" />
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button type="button" onClick={() => handleSort('refNo')} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    <span>Ref #</span>
                    <SortIcon col="refNo" />
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button type="button" onClick={() => handleSort('date')} className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer">
                    <span>Date</span>
                    <SortIcon col="date" />
                  </button>
                </th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">
                  <button type="button" onClick={() => handleSort('total')} className="inline-flex items-center justify-end gap-1 hover:text-foreground cursor-pointer ml-auto">
                    <span>Total</span>
                    <SortIcon col="total" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">
                  <button type="button" onClick={() => handleSort('balance')} className="inline-flex items-center justify-end gap-1 hover:text-foreground cursor-pointer ml-auto">
                    <span>Balance</span>
                    <SortIcon col="balance" />
                  </button>
                </th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-3 w-8" />
              </tr>
            </thead>
            {loading ? (
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    Loading transactions...
                  </td>
                </tr>
              </tbody>
            ) : filteredRows.length === 0 ? (
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground space-y-2">
                    <div>No transactions found for the selected filters.</div>
                    {!isAllTime && (
                      <button
                        type="button"
                        onClick={() => setIsAllTime(true)}
                        className="inline-flex items-center px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-semibold transition-colors cursor-pointer"
                      >
                        Show All Time
                      </button>
                    )}
                  </td>
                </tr>
              </tbody>
            ) : (
              <VirtualTableBody
                items={filteredRows}
                rowHeight={56}
                colCount={8}
                containerRef={allTxnScrollRef}
                resetKey={`${typeTab}:${statusFilter}:${searchQuery}:${startDate}:${endDate}:${isAllTime}`}
                className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs"
                renderRow={(row) => {
                  const meta = getTxnBadgeMeta(row.txnType);
                  const Icon = meta.icon;
                  return (
                    <tr
                      key={`${row.txnType}-${row.txnId}`}
                      data-nav-row=""
                      tabIndex={0}
                      onClick={() => {
                        if (hasActiveTextSelection()) return;
                        openEditableTransaction(row.txnId, row.txnType);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          openEditableTransaction(row.txnId, row.txnType);
                        }
                      }}
                      className="group hover:bg-secondary/40 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${meta.boxClass}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-primary transition-colors truncate max-w-[280px]">
                              {row.partyName || 'Walk-in / Cash'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.voucherType || meta.label}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono font-medium text-foreground whitespace-nowrap">
                        {row.refNo || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                        {formatShortTxnDate(row.date)}
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground whitespace-nowrap">
                        {row.paymentMode || 'Cash'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-foreground whitespace-nowrap">
                        {fmtMoney(row.total)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          Number(row.balance || 0) > 0.01
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {fmtMoney(row.balance)}
                      </td>
                      <td className="py-2.5 px-4 text-center whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${getStatusPillClass(row.status)}`}>
                          {row.status || 'Open'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-primary transition-colors" />
                      </td>
                    </tr>
                  );
                }}
              />
            )}
          </table>
        </div>
        {filteredRows.length > 0 && (
          <div className="px-4 py-1.5 border-t border-border bg-secondary/20 text-[10.5px] text-muted-foreground text-center tabular-nums">
            All {filteredRows.length.toLocaleString(locale)} transactions virtualized — scroll smoothly
          </div>
        )}
      </div>
    </div>
  );
};
