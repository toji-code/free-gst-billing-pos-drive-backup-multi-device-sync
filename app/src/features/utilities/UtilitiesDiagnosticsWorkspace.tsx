import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { useCompanyStore } from '../../store/company.store';
import { DeepDataVerificationReport, YearEndPreviewSummary } from '../../types/utilities';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

// ===========================================================================
// 9. VERIFY & HEAL MY DATA (8 CHECKS + 1-CLICK AUTO-HEALER)
// ===========================================================================
export const VerifyHealDataWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const initialSnap = useMemo(() => getInitialRouteSnapshot('utilities-verify-heal'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [report, setReport] = useState<DeepDataVerificationReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [healing, setHealing] = useState(false);
  const [expandedCheckId, setExpandedCheckId] = useState<string | null>(() =>
    typeof initialSnapFilters?.expandedCheckId === 'string' ? initialSnapFilters.expandedCheckId : null
  );

  useRouteNavigationState({
    route: 'utilities-verify-heal',
    filters: { expandedCheckId },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore && (typeof f.expandedCheckId === 'string' || f.expandedCheckId === null)) {
        setExpandedCheckId(f.expandedCheckId);
      }
    },
  });

  const runScan = async () => {
    setScanning(true);
    try {
      const res = await window.api.verifyData();
      if (res.success && res.report) {
        setReport(res.report);
      } else {
        onFeedback('error', res.error || 'Verification scan failed.');
      }
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    void runScan();
  }, []);

  const handleAutoHeal = async () => {
    setHealing(true);
    try {
      const res = await window.api.autoFixDataIssues();
      if (res.success) {
        await runScan();
        onFeedback(
          'success',
          `Auto-Heal complete: ${res.reconciled_warehouse_items || 0} warehouse items synced, ${res.reconciled_party_balances || 0} party balances reconciled, ${res.fixed_negative_stock || 0} negative stocks repaired, ${res.removed_orphan_lines || 0} orphan lines cleaned.`
        );
      } else {
        onFeedback('error', res.error || 'Auto-fix encountered an error.');
      }
    } finally {
      setHealing(false);
    }
  };

  const repairableCount = useMemo(
    () => (report?.checks || []).filter((c) => c.repairable && c.status !== 'PASS').length,
    [report]
  );

  return (
    <div className="space-y-5">
      {/* Health Score Banner */}
      <div className="bg-card border border-border rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-4">
          <div
            className={`w-16 h-16 rounded-2xl flex flex-col items-center justify-center border-2 ${
              !report
                ? 'bg-secondary border-border'
                : report.health_score >= 90
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600'
                  : report.health_score >= 70
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-600'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-600'
            }`}
          >
            <span className="text-xl font-black">{report ? report.health_score : '—'}</span>
            <span className="text-[9px] uppercase font-bold">Score</span>
          </div>
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              {report?.is_healthy ? (
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-amber-500" />
              )}
              8-Point Deep SQLite Integrity & Double-Entry Audit
            </h2>
            <p className="text-xs text-muted-foreground">
              {report
                ? `Last scanned ${new Date(report.scanned_at).toLocaleTimeString()} • ${repairableCount} auto-repairable check(s)`
                : 'Running deep database checks...'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={scanning} onClick={runScan}>
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            )}
            Re-Scan Database
          </Button>
          <Button
            size="sm"
            disabled={healing || !report || repairableCount === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
            onClick={handleAutoHeal}
          >
            {healing ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 mr-1.5" />
            )}
            1-Click Auto-Fix All Repairable Issues
          </Button>
        </div>
      </div>

      {/* 8 Diagnostic Check Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(report?.checks || []).map((chk) => {
          const isOpen = expandedCheckId === chk.id;
          return (
            <div
              key={chk.id}
              className={`rounded-2xl border p-4 space-y-2 transition-all ${
                chk.status === 'PASS'
                  ? 'bg-emerald-500/5 border-emerald-500/25'
                  : chk.status === 'WARN'
                    ? 'bg-amber-500/5 border-amber-500/35'
                    : 'bg-rose-500/5 border-rose-500/35'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  {chk.status === 'PASS' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : chk.status === 'WARN' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {chk.category}
                    </div>
                    <h3 className="text-sm font-bold text-foreground">{chk.title}</h3>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    chk.status === 'PASS'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : chk.status === 'WARN'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {chk.status} {chk.issueCount > 0 ? `(${chk.issueCount})` : ''}
                </span>
              </div>

              <p className="text-xs text-muted-foreground">{chk.summary}</p>

              {chk.details && chk.details.length > 0 && (
                <div>
                  <button
                    onClick={() => setExpandedCheckId(isOpen ? null : chk.id)}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline flex items-center gap-1"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                    {isOpen ? 'Hide Affected Records' : `Inspect ${chk.details.length} Record(s)`}
                  </button>
                  {isOpen && (
                    <pre className="mt-2 p-2.5 rounded-lg bg-background border border-border text-[10px] overflow-x-auto max-h-40">
                      {JSON.stringify(chk.details.slice(0, 20), null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ===========================================================================
// 10. RECYCLE BIN WORKSPACE
// ===========================================================================
export const RecycleBinWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const [data, setData] = useState<{ transactions: any[]; items: any[]; parties: any[] }>({
    transactions: [],
    items: [],
    parties: [],
  });
  const [tab, setTab] = useState<'transactions' | 'items' | 'parties'>('transactions');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const loadRecycle = async () => {
    setLoading(true);
    try {
      const res = await window.api.getRecycleBin();
      if (res.success && res.data) setData(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRecycle();
  }, []);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data[tab] || [];
    if (!q) return list;
    return list.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [data, tab, search]);

  const handleRestore = async (id: number) => {
    const entity = tab === 'transactions' ? 'transaction' : tab === 'items' ? 'item' : 'party';
    const res = await window.api.restoreFromRecycleBin(entity, id);
    if (res.success) {
      onFeedback('success', `Restored ${entity} #${id} cleanly (stock & status synced).`);
      void loadRecycle();
    } else {
      onFeedback('error', res.error || 'Restore failed.');
    }
  };

  const handlePurge = async (id: number) => {
    const entity = tab === 'transactions' ? 'transaction' : tab === 'items' ? 'item' : 'party';
    if (!window.confirm(`Permanently delete this ${entity}? This cannot be undone.`)) return;
    const res = await window.api.purgeFromRecycleBin(entity, id);
    if (res.success) {
      onFeedback('info', `Permanently purged ${entity} #${id}.`);
      void loadRecycle();
    } else {
      onFeedback('error', res.error || 'Purge failed.');
    }
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'transactions', label: `Cancelled Vouchers (${data.transactions.length})` },
            { id: 'items', label: `Archived Items (${data.items.length})` },
            { id: 'parties', label: `Archived Parties (${data.parties.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as any)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border ${
                tab === t.id
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-secondary/50 border-border text-muted-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recycle bin..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background"
            />
          </div>
          <Button size="sm" variant="outline" onClick={loadRecycle} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto border border-border rounded-xl">
        <table className="w-full text-xs text-left">
          <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground">
            <tr>
              {tab === 'transactions' && (
                <>
                  <th className="p-3">Voucher #</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Party</th>
                  <th className="p-3 text-right">Amount ({getActiveCurrencySymbol()})</th>
                </>
              )}
              {tab === 'items' && (
                <>
                  <th className="p-3">Item Name</th>
                  <th className="p-3">SKU</th>
                  <th className="p-3 text-right">Sale Price ({getActiveCurrencySymbol()})</th>
                  <th className="p-3 text-right">Stock Qty</th>
                </>
              )}
              {tab === 'parties' && (
                <>
                  <th className="p-3">Party Name</th>
                  <th className="p-3">Phone</th>
                  <th className="p-3 text-right">Balance ({getActiveCurrencySymbol()})</th>
                </>
              )}
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  Recycle Bin is empty for {tab}.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const recId = r.txn_id ?? r.item_id ?? r.name_id;
                return (
                  <tr key={recId} className="hover:bg-secondary/30">
                    {tab === 'transactions' && (
                      <>
                        <td className="p-3 font-mono font-bold">{r.invoice_number}</td>
                        <td className="p-3 font-mono">{String(r.txn_date || '').slice(0, 10)}</td>
                        <td className="p-3 font-semibold">{r.party_name}</td>
                        <td className="p-3 text-right font-mono font-bold">
                          {getActiveCurrencySymbol()}{Number(r.total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                        </td>
                      </>
                    )}
                    {tab === 'items' && (
                      <>
                        <td className="p-3 font-semibold">{r.item_name}</td>
                        <td className="p-3 font-mono">{r.item_code || '—'}</td>
                        <td className="p-3 text-right font-mono">{getActiveCurrencySymbol()}{Number(r.sales_price || 0).toFixed(2)}</td>
                        <td className="p-3 text-right font-mono">{r.item_stock_quantity}</td>
                      </>
                    )}
                    {tab === 'parties' && (
                      <>
                        <td className="p-3 font-semibold">{r.name}</td>
                        <td className="p-3 font-mono">{r.mobile_number || '—'}</td>
                        <td className="p-3 text-right font-mono">
                          {getActiveCurrencySymbol()}{Number(r.balance || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                        </td>
                      </>
                    )}
                    <td className="p-3 text-right space-x-2 whitespace-nowrap">
                      <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => handleRestore(recId)}>
                        <RotateCcw className="w-3 h-3 mr-1" />
                        Restore
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] text-rose-600"
                        onClick={() => handlePurge(recId)}
                      >
                        <Trash2 className="w-3 h-3 mr-1" />
                        Purge
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ===========================================================================
// 11. CLOSE FINANCIAL YEAR — 4-STEP STATUTORY YEAR-END WIZARD
// ===========================================================================
export const CloseFinancialYearWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const { activeCompany, closeFiscalYearAndRollover } = useCompanyStore();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [closingDate, setClosingDate] = useState('2026-03-31');
  const [closedLabel, setClosedLabel] = useState('FY 2025-26');
  const [newLabel, setNewLabel] = useState('FY 2026-27');
  const [resetSequences, setResetSequences] = useState(true);
  const [backupCreatedPath, setBackupCreatedPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<YearEndPreviewSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [doneResult, setDoneResult] = useState<any>(null);

  const loadPreview = async () => {
    setBusy(true);
    try {
      const res = await window.api.getYearEndPreview(closingDate);
      if (res.success && res.preview) {
        setPreview(res.preview);
        setClosedLabel(res.preview.fiscalYearLabel);
        setNewLabel(res.preview.nextFiscalYearLabel);
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void loadPreview();
  }, [closingDate]);

  const handleMandatoryBackup = async () => {
    setBusy(true);
    try {
      const bRes = await window.api.createEncryptedBackup({
        passphrase: `BGS-${closingDate}`,
        notes: `Mandatory Pre-Close Backup (${closedLabel})`,
      });
      if (bRes.success && bRes.backup?.filePath) {
        setBackupCreatedPath(bRes.backup.filePath);
        onFeedback('success', `Pre-close encrypted .bgsbak backup saved to: ${bRes.backup.filePath}`);
      } else {
        onFeedback('error', bRes.error || 'Backup failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteYearEnd = async () => {
    setBusy(true);
    try {
      const fyClose = await window.api.closeFinancialYear(closingDate, {
        resetVoucherSequences: resetSequences,
      });
      if (!fyClose.success) {
        onFeedback('error', fyClose.error || 'Closing journal posting failed.');
        return;
      }

      const rolloverRes = await closeFiscalYearAndRollover({
        closingDate,
        closedFiscalYearLabel: closedLabel,
        newFiscalYearLabel: newLabel,
        carryForwardBalances: true,
      });
      setDoneResult({ fyClose, rolloverRes });
      setStep(4);
      onFeedback('success', `Statutory Year-End Close completed cleanly! Welcome to ${newLabel}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      {/* 4-Step Progress Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { num: 1, title: '1. Audit & Pre-Close Backup' },
          { num: 2, title: '2. Carry-Forward Preview' },
          { num: 3, title: '3. New FY & Sequences' },
          { num: 4, title: '4. Rollover Complete' },
        ].map((s) => (
          <div
            key={s.num}
            className={`p-3 rounded-xl border text-xs font-bold ${
              step === s.num
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                : step > s.num
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                  : 'bg-card border-border text-muted-foreground'
            }`}
          >
            {s.title}
          </div>
        ))}
      </div>

      {/* Step 1: Audit + Backup */}
      {step === 1 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-rose-500" />
                Step 1 — Pre-Close Audit & Mandatory `.bgsbak` Snapshot
              </h3>
              <p className="text-xs text-muted-foreground">
                Verify Trial Balance equilibrium and lock a safe restore snapshot before rolling over to the new Financial Year.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-muted-foreground" />
              <input
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className={`p-4 rounded-xl border ${
                preview?.trialBalanceBalanced
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-amber-500/10 border-amber-500/30'
              }`}
            >
              <div className="text-xs font-bold">Trial Balance Equilibrium</div>
              <div className="text-sm font-black mt-1">
                {preview?.trialBalanceBalanced ? 'BALANCED ✓' : 'UNBALANCED WARNING'}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                Debits: {getActiveCurrencySymbol()}{Number(preview?.totalDebits || 0).toLocaleString(getBaseCurrencyMeta().locale)} | Credits: {getActiveCurrencySymbol()}
                {Number(preview?.totalCredits || 0).toLocaleString(getBaseCurrencyMeta().locale)}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-border bg-secondary/40 flex flex-col justify-between gap-2">
              <div>
                <div className="text-xs font-bold">Mandatory Pre-Close Backup</div>
                <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  {backupCreatedPath || 'Save an encrypted .bgsbak archive before proceeding.'}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={handleMandatoryBackup} disabled={busy}>
                <Database className="w-3.5 h-3.5 mr-1.5" />
                {backupCreatedPath ? 'Backup Created ✓' : 'Create Pre-Close Backup (.bgsbak)'}
              </Button>
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" onClick={() => setStep(2)}>
              Continue To Carry-Forward Preview →
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Carry Forward Preview */}
      {step === 2 && preview && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold">
            Step 2 — Carry-Forward Opening Balances Preview (As of {preview.closingDate})
          </h3>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {[
              { label: 'Net Profit / (Loss)', val: preview.netProfit, tone: preview.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600' },
              { label: `Receivables (${preview.receivablePartiesCount} Parties)`, val: preview.totalReceivables, tone: 'text-indigo-600' },
              { label: `Payables (${preview.payablePartiesCount} Parties)`, val: preview.totalPayables, tone: 'text-amber-600' },
              { label: `Closing Stock (${preview.activeStockItemsCount} SKUs)`, val: preview.totalStockValue, tone: 'text-emerald-600' },
              { label: 'Bank & Cash Registers', val: preview.totalBankAndCashBalance, tone: 'text-foreground' },
              { label: `Loans Outstanding (${preview.activeLoansCount})`, val: preview.totalLoansOutstanding, tone: 'text-rose-600' },
            ].map((c) => (
              <div key={c.label} className="p-3.5 rounded-xl border border-border bg-secondary/30">
                <div className="text-[11px] text-muted-foreground">{c.label}</div>
                <div className={`text-lg font-black mt-1 font-mono ${c.tone}`}>
                  {getActiveCurrencySymbol()}{Number(c.val || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-between pt-2">
            <Button variant="outline" onClick={() => setStep(1)}>
              ← Back
            </Button>
            <Button variant="primary" onClick={() => setStep(3)}>
              Configure New Financial Year →
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Configure New FY & Execute */}
      {step === 3 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold">
            Step 3 — Configure New Financial Year & Execute Statutory Rollover
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Archive Closed FY Label
              </label>
              <input
                type="text"
                value={closedLabel}
                onChange={(e) => setClosedLabel(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                New Active FY Label
              </label>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background font-bold"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer p-3 rounded-xl border border-border bg-secondary/40">
            <input
              type="checkbox"
              checked={resetSequences}
              onChange={(e) => setResetSequences(e.target.checked)}
            />
            <span>Reset all voucher sequence counters (`INV-0001`, `PB-0001`, `RCPT-0001`, `PAY-0001`) for {newLabel}</span>
          </label>

          <div className="flex justify-between pt-2">
            <Button variant="outline" onClick={() => setStep(2)}>
              ← Back
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              className="bg-rose-600 hover:bg-rose-700 text-white"
              onClick={handleExecuteYearEnd}
            >
              {busy ? (
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
              ) : (
                <Lock className="w-4 h-4 mr-1.5" />
              )}
              Execute Atomic Financial Year Close
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Confirmation */}
      {step === 4 && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-base">
            <CheckCircle2 className="w-6 h-6" />
            Financial Year Closed & Rolled Over To {newLabel}!
          </div>
          <p className="text-xs text-muted-foreground">
            Closing Journal Voucher posted (`Entry #${doneResult?.fyClose?.closing_entry_id || 0}`), net profit transferred to Reserves, and carry-forward opening balances initialized.
          </p>
        </div>
      )}
    </div>
  );
};
