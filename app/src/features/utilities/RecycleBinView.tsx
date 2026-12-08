import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { useAuthStore } from '../../store/auth.store';
import { formatINR } from '../../utils/print-calculations';
import { useActiveCurrencySymbol } from '../../utils/currency';
import { UtilitiesPageShell, cx, useUtilitiesFeedback } from './UtilitiesPageShell';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type BinFilter = 'all' | 'transactions' | 'items' | 'parties';

interface UnifiedTrashRow {
  entityType: 'transaction' | 'item' | 'party';
  id: number;
  title: string;
  docBadge: string;
  subtitle: string;
  amountOrStock: string;
  dateStr: string;
  raw: any;
}

function getVoucherLabel(txnType: number): string {
  switch (Number(txnType)) {
    case 1:
      return 'Sale Invoice';
    case 101:
      return 'POS Receipt';
    case 2:
      return 'Purchase Bill';
    case 3:
      return 'Payment-In';
    case 4:
      return 'Payment-Out';
    case 7:
      return 'Expense';
    case 21:
      return 'Credit Note';
    case 23:
      return 'Debit Note';
    case 24:
      return 'Sale Order';
    case 27:
      return 'Estimate';
    case 28:
      return 'Purchase Order';
    case 30:
      return 'Delivery Challan';
    case 83:
      return 'Proforma';
    default:
      return `Voucher #${txnType || 0}`;
  }
}

export const RecycleBinView: React.FC = () => {
  useActiveCurrencySymbol();
  const currentUser = useAuthStore((s) => s.currentUser);
  const isOwner = String(currentUser?.role || '').toUpperCase() === 'OWNER';
  const { feedback, pushFeedback, clearFeedback } = useUtilitiesFeedback();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('utilities-recycle-bin'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  const [data, setData] = useState<{ transactions: any[]; items: any[]; parties: any[] }>({
    transactions: [],
    items: [],
    parties: [],
  });
  const [filter, setFilter] = useState<BinFilter>(() => {
    const st = initialSnap?.subTab;
    return st === 'transactions' || st === 'items' || st === 'parties' || st === 'all' ? st : 'all';
  });
  const [search, setSearch] = useState(
    () => (typeof initialSnapFilters?.search === 'string' ? initialSnapFilters.search : '')
  );
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useRouteNavigationState({
    route: 'utilities-recycle-bin',
    subTab: filter,
    filters: { search },
    onRestore: (snap) => {
      if (
        snap.subTab === 'all' ||
        snap.subTab === 'transactions' ||
        snap.subTab === 'items' ||
        snap.subTab === 'parties'
      ) {
        setFilter(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore && typeof f.search === 'string') {
        setSearch(f.search);
      }
    },
  });

  const loadRecycle = async () => {
    setLoading(true);
    try {
      const res = await window.api.getRecycleBin();
      if (res.success && res.data) {
        setData(res.data);
      } else if (res.error) {
        pushFeedback('error', res.error);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRecycle();
  }, []);

  const unifiedRows = useMemo<UnifiedTrashRow[]>(() => {
    const out: UnifiedTrashRow[] = [];

    if (filter === 'all' || filter === 'transactions') {
      for (const t of data.transactions || []) {
        out.push({
          entityType: 'transaction',
          id: Number(t.txn_id),
          title: t.invoice_number || `TXN-${t.txn_id}`,
          docBadge: getVoucherLabel(t.txn_type),
          subtitle: t.party_name || 'Walk-in / Cash Party',
          amountOrStock: formatINR(Number(t.total_amount || 0)),
          dateStr: String(t.txn_date || t.deleted_at || '').slice(0, 10),
          raw: t,
        });
      }
    }

    if (filter === 'all' || filter === 'items') {
      for (const it of data.items || []) {
        out.push({
          entityType: 'item',
          id: Number(it.item_id),
          title: it.item_name || `Item #${it.item_id}`,
          docBadge: 'Item / SKU',
          subtitle: it.item_code ? `SKU: ${it.item_code}` : 'Archived product',
          amountOrStock: `${formatINR(Number(it.sales_price || 0))} • Qty ${Number(it.item_stock_quantity || 0)}`,
          dateStr: String(it.deleted_at || '').slice(0, 10) || '—',
          raw: it,
        });
      }
    }

    if (filter === 'all' || filter === 'parties') {
      for (const p of data.parties || []) {
        out.push({
          entityType: 'party',
          id: Number(p.name_id),
          title: p.name || `Party #${p.name_id}`,
          docBadge: 'Party',
          subtitle: p.mobile_number ? `Ph: ${p.mobile_number}` : 'Archived ledger party',
          amountOrStock: formatINR(Math.abs(Number(p.balance || 0))),
          dateStr: String(p.deleted_at || '').slice(0, 10) || '—',
          raw: p,
        });
      }
    }

    const q = search.trim().toLowerCase();
    if (!q) return out;
    return out.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.docBadge.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q) ||
        r.dateStr.toLowerCase().includes(q)
    );
  }, [data, filter, search]);

  const counts = {
    all: (data.transactions?.length || 0) + (data.items?.length || 0) + (data.parties?.length || 0),
    transactions: data.transactions?.length || 0,
    items: data.items?.length || 0,
    parties: data.parties?.length || 0,
  };

  const handleRestore = async (row: UnifiedTrashRow) => {
    const key = `restore:${row.entityType}:${row.id}`;
    setBusyKey(key);
    try {
      const res = await window.api.restoreFromRecycleBin(row.entityType, row.id);
      if (res.success) {
        pushFeedback(
          'success',
          `Restored ${row.docBadge} "${row.title}" cleanly (stock, party balance & GL entries synced).`
        );
        await loadRecycle();
      } else {
        pushFeedback('error', res.error || 'Could not restore record.');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handlePurge = async (row: UnifiedTrashRow) => {
    if (!isOwner) {
      pushFeedback('error', 'Only the Master Owner can permanently delete records.');
      return;
    }
    if (
      !window.confirm(
        `Permanently delete ${row.docBadge} "${row.title}"?\n\nThis removes the record and all linked journal/line-item history forever and cannot be undone.`
      )
    ) {
      return;
    }
    const key = `purge:${row.entityType}:${row.id}`;
    setBusyKey(key);
    try {
      const res = await window.api.purgeFromRecycleBin(row.entityType, row.id);
      if (res.success) {
        pushFeedback('info', `Permanently purged ${row.docBadge} "${row.title}".`);
        await loadRecycle();
      } else {
        pushFeedback('error', res.error || 'Permanent purge failed.');
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <UtilitiesPageShell
      title="Recycle Bin"
      subtitle="Safely restore soft-deleted invoices, vouchers, items & parties (re-syncing stock & accounting journals), or permanently purge old records."
      icon={<Trash2 className="w-5 h-5" />}
      iconBgClass="bg-rose-500/15 text-rose-600 dark:text-rose-400"
      headerRight={
        <Button size="sm" variant="outline" onClick={() => void loadRecycle()} disabled={loading}>
          <RefreshCw className={cx('w-3.5 h-3.5 mr-1.5', loading && 'animate-spin')} />
          Refresh Bin
        </Button>
      }
      feedback={feedback}
      onClearFeedback={clearFeedback}
    >
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        {/* Filter Tabs & Search Bar */}
        <div className="p-4 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `All (${counts.all})`, icon: null },
                { id: 'transactions', label: `Vouchers (${counts.transactions})`, icon: <FileText className="w-3.5 h-3.5" /> },
                { id: 'items', label: `Items (${counts.items})`, icon: <Package className="w-3.5 h-3.5" /> },
                { id: 'parties', label: `Parties (${counts.parties})`, icon: <Users className="w-3.5 h-3.5" /> },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={cx(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border',
                  filter === t.id
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                )}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref #, party, item, date..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-3 font-semibold">Reference / Name</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Party / Details</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold text-right">Amount / Impact</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {loading && unifiedRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
                    Loading deleted records from SQLite...
                  </td>
                </tr>
              ) : unifiedRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">
                    Recycle Bin is empty for this filter. All active records are healthy.
                  </td>
                </tr>
              ) : (
                unifiedRows.map((row) => {
                  const restoring = busyKey === `restore:${row.entityType}:${row.id}`;
                  const purging = busyKey === `purge:${row.entityType}:${row.id}`;
                  return (
                    <tr key={`${row.entityType}-${row.id}`} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-bold text-foreground">{row.title}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{row.docBadge}</Badge>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{row.subtitle}</td>
                      <td className="px-4 py-3 text-muted-foreground tabular-nums">{row.dateStr}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{row.amountOrStock}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyKey)}
                            onClick={() => handleRestore(row)}
                          >
                            {restoring ? (
                              <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3 mr-1 text-emerald-600" />
                            )}
                            Restore
                          </Button>
                          {isOwner && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={Boolean(busyKey)}
                              onClick={() => handlePurge(row)}
                              className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                            >
                              {purging ? (
                                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3 mr-1" />
                              )}
                              Delete Forever
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </UtilitiesPageShell>
  );
};
