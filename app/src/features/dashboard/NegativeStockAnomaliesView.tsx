import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  RefreshCw,
  Scissors,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { useItemStore } from '../../store/item.store';
import { useDashboardStore } from '../../store/dashboard.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { Button } from '../../components/ui/button';
import { getActiveCurrencySymbol, getBaseCurrencyMeta } from '../../utils/currency';
import { formatShortTxnDate } from '../../utils/txn-badge';

interface AnomalyLine {
  itemId: number;
  itemName: string;
  currentStock: number;
  txnId: number;
  lineItemId: number;
  txnType: number;
  txnRef: string;
  txnDate: string;
  partyId: number | null;
  partyName: string;
  partyGstin: string | null;
  lineQty: number;
  anomalyQty: number;
  lineTotal: number;
}

export const NegativeStockAnomaliesView: React.FC = () => {
  const { navigateTo, openEditableTransaction } = useUIStore();
  const { loadMetrics } = useDashboardStore();

  const [lines, setLines] = useState<AnomalyLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [confirmLine, setConfirmLine] = useState<AnomalyLine | null>(null);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);

  const loadAnomalies = useCallback(async () => {
    if (!window.api?.getNegativeStockAnomalies) return;
    setLoading(true);
    try {
      const res = await window.api.getNegativeStockAnomalies();
      if (res?.success && Array.isArray(res.data)) {
        setLines(res.data as AnomalyLine[]);
      } else {
        setLines([]);
      }
    } catch {
      setLines([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnomalies();
  }, [loadAnomalies]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const groupedByItem = useMemo(() => {
    const map = new Map<number, { itemId: number; itemName: string; currentStock: number; lines: AnomalyLine[] }>();
    for (const l of lines) {
      const g = map.get(l.itemId) || {
        itemId: l.itemId,
        itemName: l.itemName,
        currentStock: l.currentStock,
        lines: [],
      };
      g.lines.push(l);
      map.set(l.itemId, g);
    }
    return Array.from(map.values());
  }, [lines]);

  const stats = useMemo(() => {
    const totalAnomalyQty = lines.reduce((s, l) => s + Number(l.anomalyQty || 0), 0);
    const gstinLines = lines.filter((l) => Boolean(l.partyGstin));
    return {
      affectedItems: groupedByItem.length,
      totalAnomalyQty: Math.round(totalAnomalyQty * 100) / 100,
      gstinCount: gstinLines.length,
    };
  }, [lines, groupedByItem]);

  const handleOpenItem = async (itemId: number) => {
    const itemStore = useItemStore.getState();
    let found = itemStore.items.find((it) => Number(it.item_id) === Number(itemId));
    if (!found && window.api?.getItem) {
      try {
        found = (await window.api.getItem(itemId)) || undefined;
      } catch {
        // fallback to items list
      }
    }
    if (found) itemStore.selectItem(found);
    navigateTo('items');
  };

  const executeSingleTrim = async (line: AnomalyLine, allowGstin: boolean) => {
    setBusyKey(`${line.txnId}-${line.lineItemId}`);
    try {
      const res = await window.api.resolveNegativeStockAnomaly({
        txnId: line.txnId,
        lineItemId: line.lineItemId,
        trimQty: line.anomalyQty,
        allowGstin,
      });
      if (res?.requiresGstinConfirmation) {
        setConfirmLine(line);
        return;
      }
      if (res?.success) {
        setConfirmLine(null);
        setToast({
          type: 'success',
          text: `Trimmed ${line.anomalyQty} qty from ${line.txnRef}. Item stock is now ${res.newItemStock ?? 0}.`,
        });
        await Promise.all([loadAnomalies(), loadMetrics()]);
      } else {
        setToast({ type: 'error', text: res?.error || 'Could not trim anomaly quantity.' });
      }
    } catch (err: any) {
      setToast({ type: 'error', text: err?.message || 'Failed to trim anomaly quantity.' });
    } finally {
      setBusyKey(null);
    }
  };

  const executeBulkTrim = async (skipGstin: boolean) => {
    setBusyKey('bulk');
    try {
      const res = await window.api.resolveAllNegativeStockAnomalies({ skipGstin });
      if (res?.success) {
        setConfirmBulkOpen(false);
        const skippedNote =
          res.skippedGstinCount > 0 ? ` (${res.skippedGstinCount} GSTIN bill(s) skipped)` : '';
        setToast({
          type: 'success',
          text: `Resolved ${res.resolvedCount} line(s), trimmed ${res.totalQtyTrimmed} total qty${skippedNote}.`,
        });
        await Promise.all([loadAnomalies(), loadMetrics()]);
      } else {
        setToast({ type: 'error', text: res?.error || 'Bulk trim failed.' });
      }
    } catch (err: any) {
      setToast({ type: 'error', text: err?.message || 'Bulk trim failed.' });
    } finally {
      setBusyKey(null);
    }
  };

  const sym = getActiveCurrencySymbol();
  const locale = getBaseCurrencyMeta().locale;

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      <StandardPageHeader
        icon={<AlertTriangle className="w-5 h-5" />}
        iconClassName="bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20"
        title="Negative Stock Anomalies"
        subtitle="Review the exact sale line(s) that pushed stock below zero and trim only the excess anomaly quantity."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadAnomalies()}
              disabled={loading || busyKey !== null}
              className="h-9 px-3 rounded-lg text-xs font-semibold gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            {lines.length > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => setConfirmBulkOpen(true)}
                disabled={busyKey !== null}
                className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold gap-1.5 shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove All Anomaly Qty</span>
              </Button>
            )}
          </div>
        }
      />

      {/* Summary Pills */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Affected Items
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
            {stats.affectedItems}
          </div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Total Anomaly Qty
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
            {stats.totalAnomalyQty}
          </div>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            GSTIN Bills Flagged
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {stats.gstinCount}
          </div>
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {toast.text}
        </div>
      )}

      {loading ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center text-sm text-muted-foreground">
          Scanning item stock movements...
        </div>
      ) : groupedByItem.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center space-y-2.5">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="text-base font-bold text-foreground">No stock anomalies found</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            All physical inventory items have non-negative stock balances.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByItem.map((group) => (
            <div
              key={group.itemId}
              className="bg-card border border-border rounded-xl shadow-xs overflow-hidden"
            >
              {/* Item Header */}
              <div className="px-4 py-3 border-b border-border bg-secondary/40 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenItem(group.itemId)}
                  className="inline-flex items-center gap-2 text-sm font-bold text-foreground hover:text-primary transition-colors cursor-pointer"
                >
                  <Package className="w-4 h-4 text-primary" />
                  <span>{group.itemName}</span>
                </button>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-mono font-bold">
                  Current Stock: {group.currentStock}
                </span>
              </div>

              {/* Culprit Transaction Lines */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {group.lines.map((line) => {
                  const isBusy = busyKey === `${line.txnId}-${line.lineItemId}`;
                  return (
                    <div
                      key={`${line.txnId}-${line.lineItemId}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-secondary/30 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditableTransaction(line.txnId, line.txnType)}
                            className="font-mono text-xs font-bold text-primary hover:underline cursor-pointer"
                          >
                            {line.txnRef}
                          </button>
                          <span className="text-xs text-muted-foreground">
                            · {formatShortTxnDate(line.txnDate)}
                          </span>
                          <span className="text-xs font-semibold text-foreground">
                            · {line.partyName}
                          </span>
                          {line.partyGstin && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                              <ShieldAlert className="w-3 h-3" />
                              GSTIN: {line.partyGstin}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span>
                            Sold: <strong className="text-foreground font-mono">{line.lineQty}</strong>
                          </span>
                          <span>
                            Anomaly: <strong className="text-rose-600 dark:text-rose-400 font-mono">{line.anomalyQty}</strong>
                          </span>
                          <span>
                            Line Total: <strong className="text-foreground font-mono tabular-nums">{sym} {line.lineTotal.toLocaleString(locale, { minimumFractionDigits: 2 })}</strong>
                          </span>
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy || busyKey === 'bulk'}
                        onClick={() => setConfirmLine(line)}
                        className="h-8 px-3 text-xs font-semibold gap-1.5 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 shrink-0"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Trimming...' : `Remove Anomaly Qty (${line.anomalyQty})`}</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Single Line Confirm Modal */}
      {confirmLine && (
        <div
          onClick={() => setConfirmLine(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  confirmLine.partyGstin
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  {confirmLine.partyGstin ? 'GSTIN Invoice Warning' : 'Confirm Anomaly Qty Trim'}
                </h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {confirmLine.partyGstin
                    ? 'This customer has a GSTIN attached. Removing anomaly qty will alter the GST invoice total. Proceed?'
                    : `This will reduce "${confirmLine.itemName}" on ${confirmLine.txnRef} from ${confirmLine.lineQty} to ${Math.max(0, confirmLine.lineQty - confirmLine.anomalyQty)} and recalculate invoice totals.`}
                </p>
                {confirmLine.partyGstin && (
                  <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] font-mono text-amber-800 dark:text-amber-200">
                    {confirmLine.partyName} • {confirmLine.partyGstin}
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmLine(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void executeSingleTrim(confirmLine, true)}
                className={
                  confirmLine.partyGstin
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                }
              >
                Trim {confirmLine.anomalyQty} Qty
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Trim Confirm Modal */}
      {confirmBulkOpen && (
        <div
          onClick={() => setConfirmBulkOpen(false)}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-foreground">
                Remove All Anomaly Qty
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <strong>{lines.length}</strong> line item(s) across{' '}
                <strong>{stats.affectedItems}</strong> item(s) will be trimmed by{' '}
                <strong>{stats.totalAnomalyQty}</strong> total quantity.
              </p>
              {stats.gstinCount > 0 && (
                <div className="mt-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>{stats.gstinCount}</strong> flagged line(s) belong to customers with a GSTIN attached.
                  </span>
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmBulkOpen(false)}>
                Cancel
              </Button>
              {stats.gstinCount > 0 ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void executeBulkTrim(true)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    Skip GSTIN Bills
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void executeBulkTrim(false)}
                    className="bg-amber-600 hover:bg-amber-700 text-white"
                  >
                    Include All
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void executeBulkTrim(false)}
                  className="bg-rose-600 hover:bg-rose-700 text-white"
                >
                  Confirm Trim All
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
