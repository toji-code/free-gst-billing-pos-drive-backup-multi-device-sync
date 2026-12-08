import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Database,
  FileDown,
  HeartPulse,
  Landmark,
  Loader2,
  Lock,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { useAuthStore } from '../../store/auth.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { YearEndPreviewSummary } from '../../types/utilities';
import { formatINR } from '../../utils/print-calculations';
import { useActiveCurrencySymbol } from '../../utils/currency';
import { UtilitiesPageShell, cx, useUtilitiesFeedback } from './UtilitiesPageShell';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

function getDefaultClosingDate(): string {
  const now = new Date();
  const yr = now.getFullYear();
  const mo = now.getMonth() + 1;
  // Standard Indian Financial Year closes March 31
  const fyEndYear = mo >= 4 ? yr + 1 : yr;
  return `${fyEndYear}-03-31`;
}

export const CloseFinancialYearView: React.FC = () => {
  useActiveCurrencySymbol();
  const currentUser = useAuthStore((s) => s.currentUser);
  const isOwner = String(currentUser?.role || '').toUpperCase() === 'OWNER';
  const { activeCompany, closeFiscalYearAndRollover, fetchCompanies } = useCompanyStore();
  const { setCurrentRoute, setCurrentSubTab } = useUIStore();
  const { feedback, pushFeedback, clearFeedback } = useUtilitiesFeedback();

  const initialSnap = React.useMemo(() => getInitialRouteSnapshot('utilities-close-year'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  const [step, setStep] = useState<1 | 2 | 3 | 4>(() => {
    const s = Number(initialSnap?.subTab || initialSnapFilters?.step);
    return s === 2 || s === 3 || s === 4 ? s : 1;
  });
  const [closingDate, setClosingDate] = useState<string>(() =>
    typeof initialSnapFilters?.closingDate === 'string'
      ? initialSnapFilters.closingDate
      : getDefaultClosingDate()
  );
  const [preview, setPreview] = useState<YearEndPreviewSummary | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Step 1: Backup status
  const [backingUp, setBackingUp] = useState(false);
  const [backupCompleted, setBackupCompleted] = useState(false);
  const [backupLabel, setBackupLabel] = useState('');

  // Step 3: Rollover options
  const [rolloverMode, setRolloverMode] = useState<'in_place' | 'archive_new_company'>(() =>
    initialSnapFilters?.rolloverMode === 'archive_new_company' ? 'archive_new_company' : 'in_place'
  );
  const [lockClosedBooks, setLockClosedBooks] = useState(() =>
    initialSnapFilters?.lockClosedBooks !== undefined ? Boolean(initialSnapFilters.lockClosedBooks) : true
  );
  const [resetVoucherSequences, setResetVoucherSequences] = useState(() =>
    initialSnapFilters?.resetVoucherSequences !== undefined ? Boolean(initialSnapFilters.resetVoucherSequences) : true
  );
  const [nextFyLabel, setNextFyLabel] = useState(
    () => (typeof initialSnapFilters?.nextFyLabel === 'string' ? initialSnapFilters.nextFyLabel : '')
  );

  useEffect(() => {
    setCurrentSubTab(String(step));
  }, [setCurrentSubTab, step]);

  useRouteNavigationState({
    route: 'utilities-close-year',
    subTab: String(step),
    filters: {
      step,
      closingDate,
      rolloverMode,
      lockClosedBooks,
      resetVoucherSequences,
      nextFyLabel,
    },
    onRestore: (snap) => {
      const s = Number(snap.subTab);
      if (s === 1 || s === 2 || s === 3 || s === 4) setStep(s);
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.closingDate === 'string') setClosingDate(f.closingDate);
      if (f.rolloverMode === 'in_place' || f.rolloverMode === 'archive_new_company') {
        setRolloverMode(f.rolloverMode);
      }
      if (typeof f.lockClosedBooks === 'boolean') setLockClosedBooks(f.lockClosedBooks);
      if (typeof f.resetVoucherSequences === 'boolean') setResetVoucherSequences(f.resetVoucherSequences);
      if (typeof f.nextFyLabel === 'string') setNextFyLabel(f.nextFyLabel);
    },
  });

  // Step 4: Final confirmation & certificate
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [closedResult, setClosedResult] = useState<{
    closingDate: string;
    netProfit: number;
    closingEntryId: number;
    lockedBeforeDate: string;
    nextFyLabel: string;
    resetSequences: boolean;
    archivedCompanyName?: string;
    totalSales: number;
    totalPurchases: number;
    totalExpenses: number;
  } | null>(null);

  const loadPreview = async (dateStr: string) => {
    setLoadingPreview(true);
    try {
      const res = await window.api.getYearEndPreview(dateStr);
      if (res.success && res.preview) {
        setPreview(res.preview);
        setNextFyLabel((prev) => prev || res.preview.nextFiscalYearLabel || '');
      } else if (res.error) {
        pushFeedback('error', res.error);
      }
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    void loadPreview(closingDate);
  }, [closingDate]);

  const handleCreatePreCloseBackup = async () => {
    setBackingUp(true);
    try {
      const res = await window.api.createEncryptedBackup({
        passphrase: '',
        notes: `Pre_Close_${closingDate}`,
        format: 'sqlite',
      });
      if (res.success && res.backup) {
        setBackupCompleted(true);
        setBackupLabel(res.backup.fileName || res.backup.filePath || 'SQLite pre-close snapshot saved');
        pushFeedback('success', `Pre-close safety backup created: ${res.backup.fileName}`);
      } else {
        const sqliteRes = await window.api.backupCompany();
        if (sqliteRes?.success && sqliteRes.backupPath) {
          setBackupCompleted(true);
          setBackupLabel(sqliteRes.backupPath);
          pushFeedback('success', `SQLite safety snapshot saved to: ${sqliteRes.backupPath}`);
        } else {
          pushFeedback('error', sqliteRes?.error || res.error || 'Backup creation failed or canceled.');
        }
      }
    } finally {
      setBackingUp(false);
    }
  };

  const handleAutoHealAndReload = async () => {
    setLoadingPreview(true);
    try {
      const res = await window.api.autoFixDataIssues();
      if (res.success) {
        pushFeedback('success', 'Ran automated SQLite data integrity healing. Rechecking Trial Balance...');
        await loadPreview(closingDate);
      } else {
        pushFeedback('error', res.error || 'Auto-heal failed.');
      }
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleExecuteClose = async () => {
    if (!isOwner) {
      pushFeedback('error', 'Only the Master Owner can close the Financial Year.');
      return;
    }
    if (confirmPhrase.trim().toUpperCase() !== 'CLOSE FY') {
      pushFeedback('error', 'Type CLOSE FY exactly in the confirmation box to proceed.');
      return;
    }

    setClosingBusy(true);
    try {
      const effectiveNextFy = (nextFyLabel || preview?.nextFiscalYearLabel || '').trim();
      const closeRes = await window.api.closeFinancialYear(closingDate, {
        resetVoucherSequences,
        lockClosedBooks,
        nextFyLabel: effectiveNextFy,
      });

      if (!closeRes.success) {
        pushFeedback('error', closeRes.error || 'Failed to execute year-end closing entry.');
        return;
      }

      let archivedName = '';
      if (rolloverMode === 'archive_new_company') {
        const rolloverRes = await closeFiscalYearAndRollover({
          closingDate,
          closedFiscalYearLabel: preview?.fiscalYearLabel || activeCompany?.fiscalYearLabel || 'Closed FY',
          newFiscalYearLabel: effectiveNextFy || 'Next FY',
          carryForwardBalances: true,
        });
        if (!rolloverRes?.success) {
          pushFeedback(
            'error',
            rolloverRes?.error || 'Closing journal succeeded, but company rollover archive encountered an error.'
          );
        } else {
          archivedName = rolloverRes.archivedCompany?.name || '';
          await fetchCompanies();
        }
      }

      setClosedResult({
        closingDate,
        netProfit: Number(closeRes.net_profit || 0),
        closingEntryId: Number(closeRes.closing_entry_id || 0),
        lockedBeforeDate: closeRes.locked_before_date || (lockClosedBooks ? closingDate : ''),
        nextFyLabel: closeRes.next_fy_label || effectiveNextFy,
        resetSequences: Boolean(closeRes.reset_sequences),
        archivedCompanyName: archivedName || undefined,
        totalSales: Number(preview?.totalSales || 0),
        totalPurchases: Number(preview?.totalPurchases || 0),
        totalExpenses: Number(preview?.totalExpenses || 0),
      });
      pushFeedback('success', `Financial Year successfully closed as of ${closingDate}!`);
      await loadPreview(closingDate);
    } finally {
      setClosingBusy(false);
    }
  };

  const handleDownloadClosingPdf = async () => {
    if (!closedResult) return;
    setExportingPdf(true);
    try {
      const compName = activeCompany?.name || 'Business Enterprise';
      const gstin = activeCompany?.gstin || 'N/A';
      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <style>
            body { font-family: Arial, sans-serif; padding: 32px; color: #0f172a; }
            .card { border: 2px solid #0f172a; border-radius: 12px; padding: 28px; }
            .header { border-bottom: 1px solid #cbd5e1; padding-bottom: 16px; margin-bottom: 20px; }
            h1 { margin: 0; font-size: 22px; color: #0f172a; }
            p.sub { margin: 4px 0 0; font-size: 12px; color: #475569; }
            table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
            th, td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; text-align: left; }
            th { background: #f8fafc; color: #475569; font-weight: 600; width: 42%; }
            .right { text-align: right; font-weight: 700; }
            .footer { margin-top: 28px; font-size: 11px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 12px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="header">
              <h1>Financial Year Closing Certificate</h1>
              <p class="sub">${compName} • GSTIN: ${gstin}</p>
            </div>
            <table>
              <tr><th>Closing Date</th><td>${closedResult.closingDate}</td></tr>
              <tr><th>Next Active Financial Year</th><td>${closedResult.nextFyLabel}</td></tr>
              <tr><th>Total Sales (Net)</th><td class="right">${formatINR(closedResult.totalSales)}</td></tr>
              <tr><th>Total Purchases (Net)</th><td class="right">${formatINR(closedResult.totalPurchases)}</td></tr>
              <tr><th>Total Operating Expenses</th><td class="right">${formatINR(closedResult.totalExpenses)}</td></tr>
              <tr><th>Net Profit / (Loss) Transferred to Retained Earnings (3020)</th><td class="right">${formatINR(closedResult.netProfit)}</td></tr>
              <tr><th>Closing Journal Entry ID</th><td>#${closedResult.closingEntryId || 'N/A'} (FY-CLOSE-${closedResult.closingDate})</td></tr>
              <tr><th>Period Lock Date Enforced</th><td>${closedResult.lockedBeforeDate || 'None'}</td></tr>
              <tr><th>Voucher Sequence Reset</th><td>${closedResult.resetSequences ? 'Reset to 0001' : 'Continuous'}</td></tr>
              ${
                closedResult.archivedCompanyName
                  ? `<tr><th>Archived Snapshot Company</th><td>${closedResult.archivedCompanyName}</td></tr>`
                  : ''
              }
            </table>
            <div class="footer">
              Generated automatically by BGS Billing & Accounting Software on ${new Date().toLocaleString()}.
            </div>
          </div>
        </body>
        </html>
      `;
      const res = await window.api.exportPdf(html, {
        defaultFileName: `FY_Closing_Certificate_${closedResult.closingDate}.pdf`,
        paperSize: 'A4',
        orientation: 'portrait',
      });
      if (res.success) {
        pushFeedback('success', 'Saved Financial Year Closing Certificate PDF.');
      } else if (res.error) {
        pushFeedback('error', res.error);
      }
    } finally {
      setExportingPdf(false);
    }
  };

  if (!isOwner) {
    return (
      <UtilitiesPageShell
        title="Close Financial Year"
        subtitle="Restricted Owner-only year-end accounting closure & period locking."
        icon={<Lock className="w-5 h-5" />}
        iconBgClass="bg-rose-500/15 text-rose-600"
      >
        <div className="bg-card border border-rose-200 dark:border-rose-900 rounded-2xl p-8 text-center space-y-2 max-w-xl mx-auto">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <h3 className="text-base font-bold text-foreground">Owner Access Required</h3>
          <p className="text-xs text-muted-foreground">
            Only the Master Business Owner (`OWNER`) can close a Financial Year, lock historical vouchers, or roll over fiscal sequences.
          </p>
        </div>
      </UtilitiesPageShell>
    );
  }

  const wizardSteps = [
    { num: 1 as const, label: 'Health Check & Backup' },
    { num: 2 as const, label: 'Carry-Forward Preview' },
    { num: 3 as const, label: 'Rollover & Lock Options' },
    { num: 4 as const, label: 'Confirm & Close FY' },
  ];

  const tbBalanced = preview?.trialBalanceBalanced ?? false;

  return (
    <UtilitiesPageShell
      title="Close Financial Year"
      subtitle="Safely verify Trial Balance parity, create a mandatory pre-close backup, transfer Net Profit to Retained Earnings (3020), lock closed books, and roll over to the new FY."
      icon={<CalendarCheck className="w-5 h-5" />}
      iconBgClass="bg-amber-500/15 text-amber-600 dark:text-amber-400"
      feedback={feedback}
      onClearFeedback={clearFeedback}
    >
      {/* 4-Step Progress Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 mb-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {wizardSteps.map((s) => {
            const active = step === s.num;
            const completed = Boolean(closedResult) || step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                disabled={Boolean(closedResult) && s.num < 4}
                onClick={() => setStep(s.num)}
                className={cx(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-all',
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : completed
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-background border-border text-muted-foreground hover:text-foreground'
                )}
              >
                <span
                  className={cx(
                    'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0',
                    active
                      ? 'bg-white text-primary'
                      : completed
                        ? 'bg-emerald-500 text-white'
                        : 'bg-muted text-muted-foreground'
                  )}
                >
                  {completed && !active ? <CheckCircle2 className="w-4 h-4" /> : s.num}
                </span>
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider opacity-80 font-semibold">Step {s.num}</div>
                  <div className="text-xs font-bold truncate">{s.label}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* STEP 1: Pre-Close Health Audit & Mandatory Backup                 */}
      {/* ================================================================= */}
      {step === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-card border border-border rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-foreground">Step 1 — Financial Year Closing Date & Health Check</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Verify Trial Balance integrity before closing books up to the selected date.
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void loadPreview(closingDate)} disabled={loadingPreview}>
                <RefreshCw className={cx('w-3.5 h-3.5 mr-1', loadingPreview && 'animate-spin')} />
                Recheck
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1.5">FY Closing Date *</label>
                <input
                  type="date"
                  value={closingDate}
                  onChange={(e) => setClosingDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-border bg-background text-foreground"
                />
              </div>
              <div className="p-3 rounded-xl border border-border bg-muted/40 text-xs space-y-0.5">
                <div className="text-muted-foreground">Period Being Closed</div>
                <div className="font-bold text-foreground">
                  {preview?.fiscalYearLabel || 'Active FY'} → Rolling into {preview?.nextFiscalYearLabel || 'Next FY'}
                </div>
              </div>
            </div>

            {preview?.alreadyClosedForDate && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Already Closed:</span> A closing journal entry (`FY-CLOSE-{closingDate}`) already exists for this exact date. Choose a newer closing date if rolling forward the next FY.
                </div>
              </div>
            )}

            {/* Health Audit Checklist */}
            <div className="space-y-2.5">
              <div className="rounded-xl border border-border bg-background/60 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <HeartPulse className={cx('w-5 h-5', tbBalanced ? 'text-emerald-600' : 'text-rose-600')} />
                  <div>
                    <div className="text-xs font-bold text-foreground">Double-Entry Trial Balance Parity</div>
                    <div className="text-[11px] text-muted-foreground">
                      Total Debits {formatINR(preview?.totalDebits || 0)} vs Credits {formatINR(preview?.totalCredits || 0)}
                    </div>
                  </div>
                </div>
                {tbBalanced ? (
                  <Badge variant="success">Balanced</Badge>
                ) : (
                  <div className="flex items-center gap-2">
                    <Badge variant="destructive">Mismatch</Badge>
                    <Button size="sm" variant="outline" onClick={handleAutoHealAndReload}>
                      Auto-Heal
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setCurrentRoute('utilities-verify-heal')}>
                      Inspect
                    </Button>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-background/60 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Lock className="w-4 h-4 text-slate-500" />
                  <div>
                    <div className="text-xs font-bold text-foreground">Current Period Lock Setting (`acc_lock_before_date`)</div>
                    <div className="text-[11px] text-muted-foreground">
                      {preview?.lockedBeforeDate
                        ? `Books currently locked through ${preview.lockedBeforeDate}`
                        : 'No lock date configured yet'}
                    </div>
                  </div>
                </div>
                <Badge variant="outline">{preview?.lockedBeforeDate || 'Unlocked'}</Badge>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-card border border-border rounded-2xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="w-11 h-11 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Mandatory Safety Snapshot Before Closing</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Create a full encrypted `.bgsbak` / SQLite backup of your company before posting year-end entries or rolling over balances.
                </p>
              </div>

              {backupCompleted ? (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/20 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Safety Backup Verified
                  </div>
                  <div className="font-mono text-[11px] break-all opacity-90">{backupLabel}</div>
                </div>
              ) : (
                <Button variant="primary" className="w-full" disabled={backingUp} onClick={handleCreatePreCloseBackup}>
                  {backingUp ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Archive className="w-4 h-4 mr-1.5" />}
                  Create Pre-Close Backup Now (.bgsbak)
                </Button>
              )}
            </div>

            <div className="pt-4 border-t border-border flex items-center justify-between gap-2">
              {!backupCompleted && (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline"
                >
                  Continue without backup
                </button>
              )}
              <Button
                variant={backupCompleted ? 'primary' : 'outline'}
                className="ml-auto"
                onClick={() => setStep(2)}
                disabled={loadingPreview}
              >
                Next: Carry-Forward Preview
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STEP 2: Carry-Forward Balances Preview                            */}
      {/* ================================================================= */}
      {step === 2 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-foreground">Step 2 — Closing Balances & Carry-Forward Preview (Up to {closingDate})</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Profit & Loss accounts summarize into Retained Earnings (`3020`), while Assets, Liabilities, Parties, Stock & Cash/Bank carry forward cleanly.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-border bg-background/70 p-4 space-y-1">
              <div className="text-[11px] font-semibold text-muted-foreground uppercase">Net Sales (Revenue)</div>
              <div className="text-lg font-extrabold text-foreground tabular-nums">{formatINR(preview?.totalSales || 0)}</div>
              <div className="text-[11px] text-muted-foreground">Net of Credit Notes</div>
            </div>
            <div className="rounded-xl border border-border bg-background/70 p-4 space-y-1">
              <div className="text-[11px] font-semibold text-muted-foreground uppercase">Purchases & Direct Cost</div>
              <div className="text-lg font-extrabold text-foreground tabular-nums">{formatINR(preview?.totalPurchases || 0)}</div>
              <div className="text-[11px] text-muted-foreground">Net of Debit Notes</div>
            </div>
            <div className="rounded-xl border border-border bg-background/70 p-4 space-y-1">
              <div className="text-[11px] font-semibold text-muted-foreground uppercase">Operating Expenses</div>
              <div className="text-lg font-extrabold text-foreground tabular-nums">{formatINR(preview?.totalExpenses || 0)}</div>
              <div className="text-[11px] text-muted-foreground">Indirect Expenses</div>
            </div>
            <div
              className={cx(
                'rounded-xl border p-4 space-y-1',
                (preview?.netProfit || 0) >= 0
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20'
                  : 'border-rose-200 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/20'
              )}
            >
              <div className="text-[11px] font-bold uppercase text-muted-foreground">
                Net {(preview?.netProfit || 0) >= 0 ? 'Profit' : 'Loss'} → Retained Earnings
              </div>
              <div
                className={cx(
                  'text-lg font-extrabold tabular-nums',
                  (preview?.netProfit || 0) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                )}
              >
                {formatINR(preview?.netProfit || 0)}
              </div>
              <div className="text-[11px] text-muted-foreground">Closes to COA `3020`</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-border p-4 flex items-start gap-3">
              <Users className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-foreground">Customer Receivables</div>
                <div className="text-base font-bold text-emerald-600 tabular-nums mt-0.5">
                  {formatINR(preview?.totalReceivables || 0)}
                </div>
                <div className="text-[11px] text-muted-foreground">{preview?.receivablePartiesCount || 0} debtor parties</div>
              </div>
            </div>
            <div className="rounded-xl border border-border p-4 flex items-start gap-3">
              <Users className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-foreground">Supplier Payables</div>
                <div className="text-base font-bold text-rose-600 tabular-nums mt-0.5">
                  {formatINR(preview?.totalPayables || 0)}
                </div>
                <div className="text-[11px] text-muted-foreground">{preview?.payablePartiesCount || 0} creditor parties</div>
              </div>
            </div>
            <div className="rounded-xl border border-border p-4 flex items-start gap-3">
              <Package className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-foreground">Closing Inventory Value</div>
                <div className="text-base font-bold text-foreground tabular-nums mt-0.5">
                  {formatINR(preview?.totalStockValue || 0)}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {preview?.activeStockItemsCount || 0} items • {Number(preview?.totalStockUnits || 0).toFixed(0)} units
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-border p-4 flex items-start gap-3">
              <Landmark className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-bold text-foreground">Bank, Cash & Loans</div>
                <div className="text-base font-bold text-foreground tabular-nums mt-0.5">
                  {formatINR(preview?.totalBankAndCashBalance || 0)}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Loans O/S: {formatINR(preview?.totalLoansOutstanding || 0)} ({preview?.activeLoansCount || 0})
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-border">
            <Button variant="outline" onClick={() => setStep(1)}>
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
            </Button>
            <Button variant="primary" onClick={() => setStep(3)}>
              Next: Rollover & Lock Options <ArrowRight className="w-4 h-4 ml-1.5" />
            </Button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STEP 3: Rollover Mode, Book Locking & Sequence Options            */}
      {/* ================================================================= */}
      {step === 3 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-5 max-w-4xl">
          <div>
            <h2 className="text-base font-bold text-foreground">Step 3 — Rollover Mode, Book Locking & Numbering</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Configure how historical books are protected and how the new Financial Year begins.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => setRolloverMode('in_place')}
              className={cx(
                'p-4 rounded-xl border text-left transition-all space-y-1.5',
                rolloverMode === 'in_place'
                  ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                  : 'border-border hover:border-slate-400'
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-foreground">In-Place Close & Period Lock</span>
                <Badge variant={rolloverMode === 'in_place' ? 'default' : 'outline'}>Recommended</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Keeps all historical invoices & ledgers searchable in one workspace, posts P&L close to Retained Earnings (`3020`), and locks edits on or before {closingDate}.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setRolloverMode('archive_new_company')}
              className={cx(
                'p-4 rounded-xl border text-left transition-all space-y-1.5',
                rolloverMode === 'archive_new_company'
                  ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                  : 'border-border hover:border-slate-400'
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-foreground">Archive & Roll Forward Clean FY</span>
                <Badge variant="outline">Separate Archive</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Freezes a separate read-only archive database for {preview?.fiscalYearLabel || 'this FY'} and carries forward opening party, item, stock & bank balances into clean new books.
              </p>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <Input
              label="Next Financial Year Label"
              value={nextFyLabel}
              onChange={(e) => setNextFyLabel(e.target.value)}
              placeholder="e.g. FY 2026-27"
            />
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-background/60 cursor-pointer">
              <input
                type="checkbox"
                checked={lockClosedBooks}
                onChange={(e) => setLockClosedBooks(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <div>
                <div className="text-xs font-bold text-foreground">Lock Closed FY Books (`acc_lock_before_date = {closingDate}`)</div>
                <div className="text-[11px] text-muted-foreground">
                  Blocks accidental creation, modification, or deletion of transactions dated on or before {closingDate}.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-border bg-background/60 cursor-pointer">
              <input
                type="checkbox"
                checked={resetVoucherSequences}
                onChange={(e) => setResetVoucherSequences(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <div>
                <div className="text-xs font-bold text-foreground">Reset Voucher Sequences (`kb_prefix`) to 0001 for New FY</div>
                <div className="text-[11px] text-muted-foreground">
                  Resets invoice, purchase, receipt, and payment auto-numbering sequences back to 1 (`INV-0001`, etc.).
                </div>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-border">
            <Button variant="outline" onClick={() => setStep(2)}>
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
            </Button>
            <Button variant="primary" onClick={() => setStep(4)}>
              Next: Final Confirmation <ArrowRight className="w-4 h-4 ml-1.5" />
            </Button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STEP 4: Confirmation & Closing Certificate                        */}
      {/* ================================================================= */}
      {step === 4 && (
        <div className="bg-card border border-border rounded-2xl p-6 space-y-5 max-w-3xl">
          {!closedResult ? (
            <>
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">Step 4 — Final Confirmation to Close Financial Year</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Review your final closing summary below. Once executed, the closing journal entry is posted and logged to the MCA Audit Trail.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/40 p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-muted-foreground">Closing Date</div>
                  <div className="font-bold text-foreground">{closingDate}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Net P&L Transfer</div>
                  <div className="font-bold text-foreground">{formatINR(preview?.netProfit || 0)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Rollover Mode</div>
                  <div className="font-bold text-foreground">
                    {rolloverMode === 'in_place' ? 'In-Place + Lock' : 'Archive + Fresh FY'}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Period Lock</div>
                  <div className="font-bold text-foreground">{lockClosedBooks ? `Through ${closingDate}` : 'Unlocked'}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Voucher Reset</div>
                  <div className="font-bold text-foreground">{resetVoucherSequences ? 'Reset to 0001' : 'Keep Continuous'}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Next FY Label</div>
                  <div className="font-bold text-foreground">{nextFyLabel || preview?.nextFiscalYearLabel}</div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-foreground block">
                  Type <span className="font-mono px-1.5 py-0.5 rounded bg-muted text-rose-600">CLOSE FY</span> to authorize year-end closure
                </label>
                <input
                  type="text"
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="Type CLOSE FY"
                  className="w-full max-w-xs px-3 py-2 text-sm font-mono uppercase rounded-xl border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-border">
                <Button variant="outline" onClick={() => setStep(3)} disabled={closingBusy}>
                  <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
                </Button>
                <Button
                  variant="primary"
                  disabled={closingBusy || confirmPhrase.trim().toUpperCase() !== 'CLOSE FY' || Boolean(preview?.alreadyClosedForDate)}
                  onClick={handleExecuteClose}
                >
                  {closingBusy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Lock className="w-4 h-4 mr-1.5" />}
                  Close Financial Year Now
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/20 p-6 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Official Year-End Closure Certificate
                      </div>
                      <h3 className="text-lg font-extrabold text-foreground">
                        Financial Year Closed as of {closedResult.closingDate}
                      </h3>
                    </div>
                  </div>
                  <Badge variant="success">Verified & Locked</Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-emerald-500/20">
                  <div className="p-3 rounded-xl bg-background/80 border border-border">
                    <div className="text-muted-foreground">Net Profit / (Loss) → Retained Earnings (3020)</div>
                    <div className="text-base font-extrabold text-foreground mt-0.5 tabular-nums">
                      {formatINR(closedResult.netProfit)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-background/80 border border-border">
                    <div className="text-muted-foreground">Closing Journal Reference</div>
                    <div className="text-sm font-bold font-mono text-foreground mt-0.5">
                      #{closedResult.closingEntryId || 'POSTED'} • FY-CLOSE-{closedResult.closingDate}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-background/80 border border-border">
                    <div className="text-muted-foreground">Closed Books Lock Date</div>
                    <div className="text-sm font-bold text-foreground mt-0.5">
                      {closedResult.lockedBeforeDate || 'None'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-background/80 border border-border">
                    <div className="text-muted-foreground">New Active Financial Year & Sequencing</div>
                    <div className="text-sm font-bold text-foreground mt-0.5">
                      {closedResult.nextFyLabel} • {closedResult.resetSequences ? 'Reset to 0001' : 'Continuous'}
                    </div>
                  </div>
                </div>

                {closedResult.archivedCompanyName && (
                  <div className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                    Archived Previous FY Company Database: <span className="font-bold">{closedResult.archivedCompanyName}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="primary" onClick={handleDownloadClosingPdf} disabled={exportingPdf}>
                  {exportingPdf ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <FileDown className="w-4 h-4 mr-1.5" />}
                  Download Closing Summary PDF
                </Button>
                <Button variant="outline" onClick={() => setCurrentRoute('accounting')}>
                  View Journal Entries in Accounting
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </UtilitiesPageShell>
  );
};
