import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarRange,
  Check,
  CheckCircle2,
  Edit2,
  FolderOpen,
  Lock,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useAuthStore } from '../../store/auth.store';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { toLocalYMD } from '../../utils/date';
import { CloseFiscalYearResult, CompanyDeletionStats } from '../../types/company';
import { getCompanySyncLabel, resolveCompanySyncKind } from '../../utils/company-sync-badge';

function suggestFyPair(closingDateStr: string): { current: string; next: string } {
  const m = closingDateStr.match(/^(\d{4})-(\d{2})-/);
  const year = m ? Number(m[1]) : new Date().getFullYear();
  const month = m ? Number(m[2]) : new Date().getMonth() + 1;
  const startYr = month <= 3 ? year - 1 : year;
  return {
    current: `FY ${startYr}-${String(startYr + 1).slice(-2)}`,
    next: `FY ${startYr + 1}-${String(startYr + 2).slice(-2)}`,
  };
}

export const FiscalYearManagerModal: React.FC = () => {
  const {
    companies,
    activeCompany,
    isFiscalYearModalOpen,
    setFiscalYearModalOpen,
    closeFiscalYearAndRollover,
    renameFiscalYear,
    setFiscalYearArchived,
    deleteFiscalYear,
    getCompanyDeletionStats,
    deleteEmptyCompany,
    switchCompany,
    isLoading,
  } = useCompanyStore();

  const defaultClosingDate = useMemo(() => toLocalYMD(new Date()), []);
  const initialPair = useMemo(() => suggestFyPair(defaultClosingDate), [defaultClosingDate]);
  const [closingDate, setClosingDate] = useState(defaultClosingDate);
  const [closedLabel, setClosedLabel] = useState(activeCompany?.fiscalYearLabel || initialPair.current);
  const [nextLabel, setNextLabel] = useState(initialPair.next);
  const [carryForwardBalances, setCarryForwardBalances] = useState(true);
  const [confirmReady, setConfirmReady] = useState(false);

  const [editingFyId, setEditingFyId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteCompId, setConfirmDeleteCompId] = useState<string | null>(null);
  const [companyStats, setCompanyStats] = useState<Record<string, CompanyDeletionStats>>({});
  const [result, setResult] = useState<CloseFiscalYearResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isFiscalYearModalOpen) {
      setClosedLabel(activeCompany?.fiscalYearLabel || initialPair.current);
      setEditingFyId(null);
      setConfirmDeleteId(null);
      setConfirmDeleteCompId(null);
      setConfirmReady(false);
      setErrorMsg(null);
      setResult(null);
      void getCompanyDeletionStats().then((st) => setCompanyStats(st));
    }
  }, [isFiscalYearModalOpen, activeCompany?.id, activeCompany?.fiscalYearLabel, initialPair.current, getCompanyDeletionStats]);

  if (!isFiscalYearModalOpen || !activeCompany) return null;

  // Strictly scope to the active company only (never show other companies' fiscal years)
  const currentRootId = activeCompany.parentCompanyId || activeCompany.id;
  const rootCompany = companies.find((c) => c.id === currentRootId) || activeCompany;
  const rootDisplayName = rootCompany.name.replace(/\s*\([^)]*\)\s*$/, '').trim() || rootCompany.name;
  const scopedFiscalYears = companies.filter((c) => (c.parentCompanyId || c.id) === currentRootId);
  const liveBooksInCompany = scopedFiscalYears.filter((c) => !c.isFiscalArchive);

  const handleClosingDateChange = (d: string) => {
    setClosingDate(d);
    const pair = suggestFyPair(d);
    setClosedLabel(activeCompany.fiscalYearLabel || pair.current);
    setNextLabel(pair.next);
    setConfirmReady(false);
  };

  const handleCloseYear = async () => {
    setErrorMsg(null);
    setResult(null);
    const res = await closeFiscalYearAndRollover({
      closingDate,
      closedFiscalYearLabel: closedLabel.trim() || initialPair.current,
      newFiscalYearLabel: nextLabel.trim() || initialPair.next,
      carryForwardBalances,
    });
    if (res.success) {
      setResult(res);
      setConfirmReady(false);
    } else {
      setErrorMsg(res.error || 'Failed to close fiscal year.');
    }
  };

  const handleSaveRename = async (companyId: string) => {
    setErrorMsg(null);
    if (!editingLabel.trim()) {
      setErrorMsg('Fiscal year name cannot be empty.');
      return;
    }
    const ok = await renameFiscalYear(companyId, editingLabel.trim());
    if (ok) {
      setEditingFyId(null);
      setEditingLabel('');
    }
  };

  const handleToggleArchive = async (companyId: string, archive: boolean) => {
    setErrorMsg(null);
    await setFiscalYearArchived(companyId, archive);
  };

  const handleDeleteFy = async (companyId: string) => {
    setErrorMsg(null);
    const res = await deleteFiscalYear(companyId);
    if (res.success) {
      setConfirmDeleteId(null);
    } else {
      setErrorMsg(res.error || 'Could not delete fiscal year.');
    }
  };

  const handleDeleteCompany = async (companyId: string) => {
    setErrorMsg(null);
    const res = await deleteEmptyCompany(companyId);
    if (res.success) {
      setConfirmDeleteCompId(null);
      if (res.zeroCompanies) {
        setFiscalYearModalOpen(false);
        await useAuthStore.getState().checkAuthStatus();
        return;
      }
      const nextStats = await getCompanyDeletionStats();
      setCompanyStats(nextStats);
    } else {
      setErrorMsg(res.error || 'Could not delete company.');
    }
  };

  const rootCompaniesList = companies.filter((c) => !c.parentCompanyId);

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setFiscalYearModalOpen(false)}
    >
      <div
        className="bg-card border border-border rounded-2xl shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden text-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-secondary/30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <CalendarRange className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm text-foreground flex items-center gap-2 truncate">
                <span className="truncate">Manage Fiscal Years &amp; Companies — {rootDisplayName}</span>
                <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                  {activeCompany.fiscalYearLabel || initialPair.current}
                </Badge>
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                Close year to keep Parties, Items &amp; Settings cleanly for the next year, or open, rename, unarchive &amp; delete saved years.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFiscalYearModalOpen(false)}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400">
              {errorMsg}
            </div>
          )}

          {result?.success && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Archived {result.archivedCompany?.fiscalYearLabel}. Active year is now {result.activeCompany?.fiscalYearLabel}.
                </span>
              </div>
            </div>
          )}

          {/* Archived Mode Banner */}
          {activeCompany.isFiscalArchive ? (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <Archive className="w-4 h-4" />
                  <span>Viewing Archive: {activeCompany.fiscalYearLabel}</span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Unarchive to use this fiscal year as a regular ledger, or return to a live year.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isLoading}
                  onClick={() => handleToggleArchive(activeCompany.id, false)}
                  className="text-xs border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                >
                  <ArchiveRestore className="w-3.5 h-3.5 mr-1" />
                  Unarchive (Use as Regular)
                </Button>
                {liveBooksInCompany[0] && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isLoading}
                    onClick={() => switchCompany(liveBooksInCompany[0].id)}
                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Open {liveBooksInCompany[0].fiscalYearLabel || 'Live Year'}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            /* Compact Close Current Year Form */
            <div className="border border-border rounded-xl p-4 bg-secondary/15 space-y-3">
              <div className="font-bold text-xs text-foreground flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-primary" />
                  <span>Close Current Year &amp; Open Next Fiscal Year</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Closing Date</label>
                  <CalendarDatePicker
                    value={closingDate}
                    onChange={handleClosingDateChange}
                    variant="form"
                    title="Select Closing Date"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">Archive Current As</label>
                  <input
                    type="text"
                    value={closedLabel}
                    onChange={(e) => setClosedLabel(e.target.value)}
                    placeholder="e.g. FY 2025-26"
                    className="w-full h-9 px-2.5 rounded-lg border border-border bg-card font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1 text-[11px]">New Year Name</label>
                  <input
                    type="text"
                    value={nextLabel}
                    onChange={(e) => setNextLabel(e.target.value)}
                    placeholder="e.g. FY 2026-27"
                    className="w-full h-9 px-2.5 rounded-lg border border-border bg-card font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={carryForwardBalances}
                    onChange={(e) => setCarryForwardBalances(e.target.checked)}
                    className="rounded border-border accent-primary"
                  />
                  <span>Carry forward unpaid party &amp; bank/cash balances</span>
                </label>

                {!confirmReady ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setConfirmReady(true)}
                    disabled={isLoading}
                    className="bg-primary text-primary-foreground text-xs font-semibold"
                  >
                    Close {closedLabel} &amp; Start {nextLabel}
                  </Button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmReady(false)}
                      disabled={isLoading}
                      className="text-xs h-8"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleCloseYear}
                      disabled={isLoading}
                      className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold h-8"
                    >
                      {isLoading ? 'Closing...' : 'Confirm Close'}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Scoped Fiscal Years List (Only Active Company's Years) */}
          <div className="space-y-2">
            <div className="font-bold text-foreground uppercase tracking-wider text-[11px] flex items-center justify-between">
              <span>Fiscal Years for {rootDisplayName} ({scopedFiscalYears.length})</span>
            </div>

            <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
              {scopedFiscalYears.map((fy) => {
                const isActive = fy.id === activeCompany.id;
                const isEditing = editingFyId === fy.id;
                const isConfirmingDelete = confirmDeleteId === fy.id;
                const canDelete = scopedFiscalYears.length > 1;

                return (
                  <div
                    key={fy.id}
                    className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      isActive ? 'bg-primary/5' : 'bg-card hover:bg-secondary/20'
                    } transition-colors`}
                  >
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={editingLabel}
                            onChange={(e) => setEditingLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveRename(fy.id);
                              if (e.key === 'Escape') setEditingFyId(null);
                            }}
                            placeholder="FY 2026-27"
                            className="h-8 px-2.5 rounded-lg border border-primary bg-background font-mono text-xs w-44"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveRename(fy.id)}
                            disabled={isLoading}
                            className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                            title="Save Fiscal Year Name"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFyId(null)}
                            className="p-1.5 rounded-lg border border-border hover:bg-secondary text-muted-foreground"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold font-mono text-sm text-foreground">
                              {fy.fiscalYearLabel || 'Active Fiscal Year'}
                            </span>
                            {fy.isFiscalArchive ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                              >
                                Archived
                              </Badge>
                            ) : (
                              <Badge variant="default" className="text-[10px] bg-emerald-600 text-white">
                                Regular
                              </Badge>
                            )}
                            {isActive && (
                              <Badge variant="outline" className="text-[10px] border-primary text-primary">
                                Open Now
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono mt-0.5 truncate">
                            {fy.closingDate
                              ? `Closed up to ${fy.closingDate}${
                                  fy.netProfitClosed !== undefined
                                    ? ` • Net Profit ₹${fy.netProfitClosed.toLocaleString('en-IN')}`
                                    : ''
                                }`
                              : `Created ${fy.createdAt.slice(0, 10)}`}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Full Controls: Open, Edit Name, Unarchive/Archive, Delete */}
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      {!isActive && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading}
                          onClick={() => switchCompany(fy.id)}
                          className="h-7 px-2.5 text-[11px] font-semibold"
                        >
                          <FolderOpen className="w-3 h-3 mr-1" />
                          Open
                        </Button>
                      )}

                      {!isEditing && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading}
                          onClick={() => {
                            setEditingFyId(fy.id);
                            setEditingLabel(fy.fiscalYearLabel || '');
                          }}
                          className="h-7 px-2 text-[11px]"
                          title="Edit Fiscal Year Name"
                        >
                          <Edit2 className="w-3 h-3 mr-1" />
                          Rename
                        </Button>
                      )}

                      {fy.isFiscalArchive ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading}
                          onClick={() => handleToggleArchive(fy.id, false)}
                          className="h-7 px-2 text-[11px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                          title="Unarchive & keep using as regular active fiscal year"
                        >
                          <ArchiveRestore className="w-3 h-3 mr-1" />
                          Unarchive
                        </Button>
                      ) : (
                        !isActive && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isLoading}
                            onClick={() => handleToggleArchive(fy.id, true)}
                            className="h-7 px-2 text-[11px] text-amber-600 border-amber-500/30 hover:bg-amber-500/10"
                            title="Mark fiscal year as Archive"
                          >
                            <Archive className="w-3 h-3 mr-1" />
                            Archive
                          </Button>
                        )
                      )}

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isLoading}
                            onClick={() => handleDeleteFy(fy.id)}
                            className="h-7 px-2 text-[11px] bg-rose-600 hover:bg-rose-700 text-white font-bold"
                          >
                            Confirm Delete
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-2 text-[11px]"
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading || !canDelete}
                          onClick={() => setConfirmDeleteId(fy.id)}
                          className="h-7 px-2 text-[11px] text-rose-600 border-rose-500/30 hover:bg-rose-500/10 disabled:opacity-40"
                          title={
                            canDelete
                              ? 'Delete this fiscal year permanently'
                              : 'Cannot delete the only fiscal year of this company'
                          }
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* All Companies on This PC — Safe Cleanup for Empty / Duplicate / Demo Workspaces */}
          <div className="space-y-2 pt-2 border-t border-border">
            <div className="font-bold text-foreground uppercase tracking-wider text-[11px] flex items-center justify-between">
              <span>All Companies on This PC ({rootCompaniesList.length})</span>
              <span className="text-[10px] font-normal text-muted-foreground">
                Safe Delete enabled only for 0-invoice, Duplicate, or Demo workspaces
              </span>
            </div>

            <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
              {rootCompaniesList.map((comp) => {
                const st = companyStats[comp.id];
                const invCount = st?.invoiceCount ?? 0;
                const canDeleteComp = st?.canDelete ?? false;
                const syncKind = resolveCompanySyncKind(comp);
                const confirming = confirmDeleteCompId === comp.id;

                return (
                  <div
                    key={comp.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-card hover:bg-secondary/20"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-foreground truncate">{comp.name}</span>
                        <Badge variant="outline" className="text-[9px] font-mono">
                          {getCompanySyncLabel(syncKind)}
                        </Badge>
                        {st?.isDemo && (
                          <Badge variant="outline" className="text-[9px] font-mono border-rose-500/40 text-rose-600 dark:text-rose-400">
                            DEMO SANDBOX
                          </Badge>
                        )}
                        {st?.isDuplicateOrDemo && !st?.isDemo && (
                          <Badge variant="outline" className="text-[9px] font-mono border-amber-500/40 text-amber-600">
                            DUPLICATE NAME
                          </Badge>
                        )}
                        <span className="text-[10px] font-mono text-muted-foreground">
                          • {invCount} invoice{invCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {comp.gstin || comp.state}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {confirming ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isLoading}
                            onClick={() => void handleDeleteCompany(comp.id)}
                            className="h-7 px-2.5 text-[11px] bg-rose-600 hover:bg-rose-700 text-white font-bold"
                          >
                            Confirm Delete
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmDeleteCompId(null)}
                            className="h-7 px-2 text-[11px]"
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading || !canDeleteComp}
                          onClick={() => setConfirmDeleteCompId(comp.id)}
                          className="h-7 px-2.5 text-[11px] text-rose-600 border-rose-500/30 hover:bg-rose-500/10 disabled:opacity-40"
                          title={
                            canDeleteComp
                              ? 'Delete this empty, duplicate, or demo company cleanly'
                              : `Protected: ${invCount} finalized invoice(s) exist`
                          }
                        >
                          <Trash2 className="w-3 h-3 mr-1" />
                          Delete Empty Company
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
