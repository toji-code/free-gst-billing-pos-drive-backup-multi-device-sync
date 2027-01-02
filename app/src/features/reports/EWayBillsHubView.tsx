import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Copy,
  ExternalLink,
  FileJson,
  Printer,
  RefreshCw,
  Square,
  Truck,
} from 'lucide-react';
import { SalesTransaction, TXN_STATUS_CANCELLED, TXN_TYPE_DELIVERY_CHALLAN, TXN_TYPE_SALE_INVOICE } from '../../types/transaction';
import { EWayBillModal } from '../../components/print/EWayBillModal';
import { InvoiceCopyPickerModal } from '../../components/print/InvoiceCopyPickerModal';
import { dispatchPrint } from '../../services/print-dispatcher';

interface EWayBillsHubViewProps {
  startDate?: string;
  endDate?: string;
  query?: string;
}

const fmtInr = (n: number) =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const EWayBillsHubView: React.FC<EWayBillsHubViewProps> = ({ startDate, endDate, query }) => {
  const [rows, setRows] = useState<SalesTransaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [showAllSales, setShowAllSales] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [ewbModalTxn, setEwbModalTxn] = useState<SalesTransaction | null>(null);
  const [copyModalTxn, setCopyModalTxn] = useState<SalesTransaction | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const [salesRes, chalRes] = await Promise.all([
        window.api?.listSalesTransactions?.({ txn_type: TXN_TYPE_SALE_INVOICE, start_date: startDate, end_date: endDate }),
        window.api?.listSalesTransactions?.({ txn_type: TXN_TYPE_DELIVERY_CHALLAN, start_date: startDate, end_date: endDate }),
      ]);
      const combined = [...(Array.isArray(salesRes) ? salesRes : []), ...(Array.isArray(chalRes) ? chalRes : [])]
        .filter((t) => Number(t.txn_status) !== TXN_STATUS_CANCELLED)
        .sort((a, b) => String(b.txn_date || '').localeCompare(String(a.txn_date || '')) || b.txn_id - a.txn_id);
      setRows(combined);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const visibleRows = useMemo(() => {
    const q = String(query || '').trim().toLowerCase();
    return rows.filter((t) => {
      const total = Number(t.txn_total_amount || 0);
      const hasEwb = /^\d{12}$/.test(String(t.txn_eway_bill_number || '').replace(/\s+/g, ''));
      if (!showAllSales && total <= 50000 && !hasEwb) return false;
      if (q) {
        const hay = `${t.txn_ref_number_char || ''} ${t.customer_name || ''} ${t.vehicle_number || ''} ${t.txn_eway_bill_number || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, showAllSales, query]);

  const kpis = useMemo(() => {
    let pendingCount = 0;
    let generatedCount = 0;
    let totalCovered = 0;
    for (const t of rows) {
      const total = Number(t.txn_total_amount || 0);
      const hasEwb = /^\d{12}$/.test(String(t.txn_eway_bill_number || '').replace(/\s+/g, ''));
      if (hasEwb) {
        generatedCount++;
        totalCovered += total;
      } else if (total > 50000) {
        pendingCount++;
      }
    }
    return { pendingCount, generatedCount, totalCovered };
  }, [rows]);

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAllVisible = () => {
    const visIds = visibleRows.map((r) => r.txn_id);
    const allSelected = visIds.length > 0 && visIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : visIds);
  };

  const handleBulkExport = async () => {
    if (selectedIds.length === 0) return;
    setToast(null);
    const res = await window.api?.exportBulkEWayBillJson?.(selectedIds);
    if (!res || res.canceled) return;
    if (res.success) {
      const skipNote = res.skipped?.length ? ` (${res.skipped.length} skipped — check missing pincode/HSN)` : '';
      setToast({ type: 'ok', text: `Exported ${res.exportedCount} bill(s) to ${res.filePath}${skipNote}` });
    } else {
      const firstErr = res.skipped?.[0]
        ? `${res.skipped[0].refNo}: ${res.skipped[0].errors[0]}`
        : res.error || 'Bulk export failed.';
      setToast({ type: 'err', text: firstErr });
    }
  };

  const handlePrintEwb = async (txn: SalesTransaction) => {
    const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
    await dispatchPrint({
      module: 'sale',
      kind: 'eway_bill',
      data: { kind: 'eway_bill', transaction: fullTxn },
      title: `EWB-${fullTxn.txn_ref_number_char || fullTxn.txn_id}`,
      forceMode: 'normal',
    });
  };

  const handlePrint3Copies = async (txn: SalesTransaction) => {
    const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
    await dispatchPrint({
      module: 'sale',
      kind: 'sale',
      data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'] },
      title: `INV-${fullTxn.txn_ref_number_char || fullTxn.txn_id}-3Copies`,
      forceMode: 'normal',
      selectedCopies: ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'],
    });
  };

  const allVisChecked = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.includes(r.txn_id));

  return (
    <div className="w-full max-w-full min-w-0 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/8">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Pending (&gt;₹50k)
          </div>
          <div className="text-xl font-bold font-mono text-amber-700 dark:text-amber-300 mt-1">{kpis.pendingCount}</div>
        </div>
        <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/8">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
            EWB Generated
          </div>
          <div className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-1">{kpis.generatedCount}</div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Total Value Covered
          </div>
          <div className="text-xl font-bold font-mono text-foreground mt-1">{fmtInr(kpis.totalCovered)}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAllSales((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              showAllSales
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card text-foreground border-border hover:bg-secondary'
            }`}
          >
            {showAllSales ? 'Showing All Sales & Challans' : 'Showing > ₹50k & Generated Only'}
          </button>
          <button
            type="button"
            onClick={() => void loadRows()}
            className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-medium text-muted-foreground hover:text-foreground"
            title="Refresh E-Way Bills"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => void handleBulkExport()}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50 hover:bg-primary/90 transition-colors"
          >
            <FileJson className="w-3.5 h-3.5" />
            Bulk Export NIC JSON ({selectedIds.length})
          </button>
          <button
            type="button"
            onClick={() => void window.api?.openEWayBillPortal?.()}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-500" />
            Open ewaybillgst.gov.in
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`rounded-lg px-3 py-2 text-xs font-medium border break-all ${
            toast.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-secondary/50 border-b border-border text-muted-foreground uppercase text-[10.5px]">
            <tr>
              <th className="py-2.5 px-3 w-9 text-center">
                <button type="button" onClick={toggleAllVisible} className="align-middle" aria-label="Select all">
                  {allVisChecked ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4" />}
                </button>
              </th>
              <th className="py-2.5 px-3 text-left">Doc #</th>
              <th className="py-2.5 px-3 text-left">Date</th>
              <th className="py-2.5 px-3 text-left">Party</th>
              <th className="py-2.5 px-3 text-right">Total</th>
              <th className="py-2.5 px-3 text-left">Vehicle</th>
              <th className="py-2.5 px-3 text-left">EWB Status / No.</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-muted-foreground">
                  {loading ? 'Loading E-Way Bill candidates...' : 'No qualifying invoices (>₹50,000) found in this date range.'}
                </td>
              </tr>
            ) : (
              visibleRows.map((t) => {
                const ewbClean = String(t.txn_eway_bill_number || '').replace(/\s+/g, '');
                const hasEwb = /^\d{12}$/.test(ewbClean);
                const checked = selectedIds.includes(t.txn_id);
                return (
                  <tr key={t.txn_id} className="hover:bg-secondary/30 transition-colors">
                    <td className="py-2.5 px-3 text-center">
                      <button type="button" onClick={() => toggleOne(t.txn_id)} className="align-middle">
                        {checked ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4 text-muted-foreground" />}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-foreground whitespace-nowrap">
                      {t.txn_ref_number_char}
                      {Number(t.txn_type) === TXN_TYPE_DELIVERY_CHALLAN && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 text-[9.5px] font-sans">CHL</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground">{String(t.txn_date || '').slice(0, 10)}</td>
                    <td className="py-2.5 px-3 font-medium text-foreground">{t.customer_name || 'Walk-in'}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-foreground whitespace-nowrap">
                      {fmtInr(t.txn_total_amount)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">{t.vehicle_number || '—'}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {hasEwb ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10.5px] font-bold">
                          {ewbClean}
                        </span>
                      ) : Number(t.txn_total_amount || 0) > 50000 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10.5px] font-bold">
                          Pending (&gt;₹50k)
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Optional</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEwbModalTxn(t)}
                          className="px-2 py-1 rounded-md border border-border bg-card hover:bg-secondary text-[11px] font-semibold text-foreground inline-flex items-center gap-1"
                        >
                          <Truck className="w-3 h-3 text-amber-600" />
                          Edit EWB
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePrintEwb(t)}
                          className="px-2 py-1 rounded-md border border-border bg-card hover:bg-secondary text-[11px] font-semibold text-foreground inline-flex items-center gap-1"
                          title="Print Form GST EWB-01"
                        >
                          <Printer className="w-3 h-3 text-indigo-500" />
                          EWB-01
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePrint3Copies(t)}
                          className="px-2 py-1 rounded-md border border-border bg-card hover:bg-secondary text-[11px] font-semibold text-foreground inline-flex items-center gap-1"
                          title="Print All 3 GST Copies (Original + Duplicate + Triplicate)"
                        >
                          <Copy className="w-3 h-3 text-primary" />
                          3 Copies
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <EWayBillModal
        isOpen={Boolean(ewbModalTxn)}
        transaction={ewbModalTxn}
        onClose={() => setEwbModalTxn(null)}
        onSaved={() => void loadRows()}
      />
      <InvoiceCopyPickerModal
        isOpen={Boolean(copyModalTxn)}
        transaction={copyModalTxn}
        onClose={() => setCopyModalTxn(null)}
      />
    </div>
  );
};
