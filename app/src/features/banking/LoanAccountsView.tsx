import React, { useEffect, useMemo, useState } from 'react';
import {
  Building,
  Plus,
  Search,
  Edit2,
  Trash2,
  XCircle,
  TrendingUp,
  Printer,
  MessageCircle,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { useBankingStore } from '../../store/banking.store';
import { useUIStore } from '../../store/ui.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { LoanAccount, LoanTransactionRecord } from '../../types/banking';
import { PrintPreviewTarget } from '../../types/print';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import {
  getPresetDateRange,
  StandardDatePreset,
  TransactionFilterBar,
} from '../../components/common/TransactionFilterBar';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { exportReportToExcel } from '../../utils/export-utils';
import { toLocalYMD } from '../../utils/date';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type LoanTxnSortCol = 'date' | 'kind' | 'principal' | 'interest' | 'total' | 'mode';

export const LoanAccountsView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    accounts,
    loans,
    loadAccounts,
    loadLoans,
    createLoan,
    updateLoan,
    topUpLoan,
    recordLoanPayment,
    deleteLoan,
    deleteLoanTransaction,
  } = useBankingStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('banking-loans'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [selectedLoanId, setSelectedLoanId] = useState<number | null>(
    () => (typeof initialSnapFilters?.selectedLoanId === 'number' ? initialSnapFilters.selectedLoanId : null)
  );
  const [selectedLoanDetail, setSelectedLoanDetail] = useState<LoanAccount | null>(null);
  const [railSearch, setRailSearch] = useState(
    () => (typeof initialSnapFilters?.railSearch === 'string' ? initialSnapFilters.railSearch : '')
  );

  const defaultRange = useMemo(() => getPresetDateRange('this_year'), []);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [dateFilter, setDateFilter] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.dateFilter as StandardDatePreset) || 'this_year'
  );
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : defaultRange.startDate)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : defaultRange.endDate)
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'banking-loans',
    filters: { selectedLoanId, railSearch, searchQuery, dateFilter, startDate, endDate },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.selectedLoanId === 'number' || f.selectedLoanId === null) setSelectedLoanId(f.selectedLoanId);
      if (typeof f.railSearch === 'string') setRailSearch(f.railSearch);
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
    },
  });

  const [isLoanModalOpen, setIsLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LoanAccount | null>(null);
  const [loanForm, setLoanForm] = useState({
    account_name: '',
    lender_borrower_name: '',
    loan_type: 'BORROWED' as 'BORROWED' | 'LENT',
    principal_amount: 0,
    interest_rate: 10.5,
    term_months: 12,
    account_number: '',
    processing_fee: 0,
    start_date: toLocalYMD(new Date()),
    bank_account_id: 2,
    notes: '',
  });

  const [isEmiModalOpen, setIsEmiModalOpen] = useState(false);
  const [emiForm, setEmiForm] = useState({
    principal_paid: 0,
    interest_paid: 0,
    payment_date: toLocalYMD(new Date()),
    payment_mode: 'BANK' as 'BANK' | 'CASH' | 'UPI',
    bank_account_id: 2,
    ref_no: '',
    notes: '',
  });

  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  const [topUpForm, setTopUpForm] = useState({
    amount: 0,
    payment_date: toLocalYMD(new Date()),
    payment_mode: 'BANK' as 'BANK' | 'CASH' | 'UPI',
    bank_account_id: 2,
    notes: '',
  });

  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  useOverlayFocusRestore(
    Boolean(isLoanModalOpen || isEmiModalOpen || isTopUpOpen || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(isLoanModalOpen, () => setIsLoanModalOpen(false));
  useEscapeKeyDismiss(isEmiModalOpen, () => setIsEmiModalOpen(false));
  useEscapeKeyDismiss(isTopUpOpen, () => setIsTopUpOpen(false));

  useEffect(() => {
    loadAccounts();
    loadLoans();
  }, [loadAccounts, loadLoans]);

  useEffect(() => {
    if (loans.length > 0 && (!selectedLoanId || !loans.some((l) => l.loan_id === selectedLoanId))) {
      setSelectedLoanId(loans[0].loan_id);
    }
  }, [loans, selectedLoanId]);

  useEffect(() => {
    if (!selectedLoanId || !window.api?.getLoan) {
      setSelectedLoanDetail(null);
      return;
    }
    window.api.getLoan(selectedLoanId).then((res) => {
      if (res.success && res.loan) setSelectedLoanDetail(res.loan);
    });
  }, [selectedLoanId, loans]);

  const activeLoan = useMemo(
    () => selectedLoanDetail || loans.find((l) => l.loan_id === selectedLoanId) || null,
    [selectedLoanDetail, loans, selectedLoanId]
  );

  const filteredRailLoans = useMemo(() => {
    const q = railSearch.trim().toLowerCase();
    if (!q) return loans;
    return loans.filter(
      (l) =>
        l.account_name.toLowerCase().includes(q) ||
        l.lender_borrower_name.toLowerCase().includes(q)
    );
  }, [loans, railSearch]);

  const paymentRows = useMemo(() => {
    const rows = (activeLoan?.payments || []) as LoanTransactionRecord[];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((p) => {
      const d = (p.payment_date || '').slice(0, 10);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      if (!q) return true;
      return (
        (p.txn_kind || 'EMI').toLowerCase().includes(q) ||
        (p.ref_no || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    });
  }, [activeLoan, searchQuery, startDate, endDate]);

  const { sortState, toggleSort, sortedItems } = useTableSort<LoanTransactionRecord, LoanTxnSortCol>(
    paymentRows,
    {
      date: (r) => r.payment_date,
      kind: (r) => r.txn_kind || 'EMI',
      principal: (r) => r.principal_paid,
      interest: (r) => r.interest_paid,
      total: (r) => r.principal_paid + r.interest_paid,
      mode: (r) => r.payment_mode,
    }
  );

  const totalBorrowedRemaining = useMemo(
    () =>
      loans
        .filter((l) => l.loan_type === 'BORROWED')
        .reduce((s, l) => s + Number(l.remaining_balance ?? l.current_balance ?? 0), 0),
    [loans]
  );

  const openAddLoan = () => {
    setEditingLoan(null);
    const defaultBank = accounts.find((a) => a.account_id > 1)?.account_id || 1;
    setLoanForm({
      account_name: '',
      lender_borrower_name: '',
      loan_type: 'BORROWED',
      principal_amount: 0,
      interest_rate: 10.5,
      term_months: 12,
      account_number: '',
      processing_fee: 0,
      start_date: toLocalYMD(new Date()),
      bank_account_id: defaultBank,
      notes: '',
    });
    setIsLoanModalOpen(true);
  };

  const openEmiModalForLoan = (l: LoanAccount) => {
    setSelectedLoanId(l.loan_id);
    const defaultBank = accounts.find((a) => a.account_id > 1)?.account_id || 1;
    setEmiForm({
      principal_paid: 0,
      interest_paid: 0,
      payment_date: toLocalYMD(new Date()),
      payment_mode: defaultBank === 1 ? 'CASH' : 'BANK',
      bank_account_id: defaultBank,
      ref_no: '',
      notes: '',
    });
    setIsEmiModalOpen(true);
  };

  const openTopUpModalForLoan = (l: LoanAccount) => {
    setSelectedLoanId(l.loan_id);
    const defaultBank = accounts.find((a) => a.account_id > 1)?.account_id || 1;
    setTopUpForm({
      amount: 0,
      payment_date: toLocalYMD(new Date()),
      payment_mode: defaultBank === 1 ? 'CASH' : 'BANK',
      bank_account_id: defaultBank,
      notes: '',
    });
    setIsTopUpOpen(true);
  };

  const handleShareLoanWhatsApp = (l: LoanAccount) => {
    const remaining = Number(l.remaining_balance ?? l.current_balance ?? 0);
    openWhatsAppShare({
      documentType: 'REPORT',
      title: `Loan Statement — ${l.account_name}`,
      refNumber: l.account_number || `LOAN-${l.loan_id}`,
      date: toLocalYMD(new Date()),
      amount: remaining,
      defaultPartyName: l.lender_borrower_name,
      defaultMessage: `Loan Account Summary: ${l.account_name} (${l.lender_borrower_name})\nSanctioned: ${getActiveCurrencySymbol()}${l.principal_amount.toLocaleString(getBaseCurrencyMeta().locale)}\nRemaining Balance: ${getActiveCurrencySymbol()}${remaining.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\nInterest: ${l.interest_rate}% p.a.`,
    });
  };

  const openEditLoan = (l: LoanAccount) => {
    setEditingLoan(l);
    setLoanForm({
      account_name: l.account_name,
      lender_borrower_name: l.lender_borrower_name,
      loan_type: l.loan_type,
      principal_amount: l.principal_amount,
      interest_rate: l.interest_rate,
      term_months: l.term_months,
      account_number: l.account_number || '',
      processing_fee: l.processing_fee || 0,
      start_date: l.start_date,
      bank_account_id: l.bank_account_id || 1,
      notes: l.notes || '',
    });
    setIsLoanModalOpen(true);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingLoan) {
      const updated = await updateLoan(editingLoan.loan_id, loanForm);
      if (updated) {
        setSelectedLoanId(updated.loan_id);
        setIsLoanModalOpen(false);
      }
    } else {
      const created = await createLoan(loanForm);
      if (created) {
        setSelectedLoanId(created.loan_id);
        setIsLoanModalOpen(false);
      }
    }
  };

  const handleSaveEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLoan) return;
    const updated = await recordLoanPayment({
      loan_id: activeLoan.loan_id,
      ...emiForm,
    });
    if (updated) {
      setSelectedLoanDetail(updated);
      setIsEmiModalOpen(false);
    }
  };

  const handleSaveTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLoan) return;
    const updated = await topUpLoan({
      loan_id: activeLoan.loan_id,
      ...topUpForm,
    });
    if (updated) {
      setSelectedLoanDetail(updated);
      setIsTopUpOpen(false);
    }
  };

  const handlePrintLoan = () => {
    if (!activeLoan) return;
    const remaining = Number(activeLoan.remaining_balance ?? activeLoan.current_balance ?? 0);
    setPrintTarget({
      kind: 'report',
      report: {
        title: `LOAN ACCOUNT STATEMENT — ${activeLoan.account_name}`,
        subtitle: `${activeLoan.lender_borrower_name} • ${activeLoan.loan_type} • Rate: ${activeLoan.interest_rate}% p.a.`,
        dateRange: `${startDate} to ${endDate}`,
        summaryCards: [
          {
            label: 'Sanctioned Principal',
            value: `${getActiveCurrencySymbol()}${activeLoan.principal_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Remaining Principal',
            value: `${getActiveCurrencySymbol()}${remaining.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          { label: 'Tenure', value: `${activeLoan.term_months} Months` },
        ],
        columns: [
          { key: 'date', label: 'Date', isMono: true },
          { key: 'kind', label: 'Entry Type' },
          { key: 'principal', label: `Principal (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'interest', label: `Interest (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'total', label: `Total Paid (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'mode', label: 'Mode / Ref' },
        ],
        rows: sortedItems.map((p) => ({
          date: p.payment_date,
          kind: p.txn_kind || 'EMI',
          principal: `${getActiveCurrencySymbol()}${(p.principal_paid || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          interest: `${getActiveCurrencySymbol()}${(p.interest_paid || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          total: `${getActiveCurrencySymbol()}${((p.principal_paid || 0) + (p.interest_paid || 0)).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          mode: `${p.payment_mode}${p.ref_no ? ` (${p.ref_no})` : ''}`,
        })),
      },
    });
  };

  const totalEmi = Number(emiForm.principal_paid || 0) + Number(emiForm.interest_paid || 0);

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<Building className="w-5 h-5" />}
        iconClassName="bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20"
        title="Loan Accounts"
        subtitle="Business term loans, vehicle/equipment finance, EMI Principal + Interest split & top-ups"
        badge={
          <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold tabular-nums leading-none whitespace-nowrap bg-rose-500/10 text-rose-500 border border-rose-500/20">
            Active Liability: {getActiveCurrencySymbol()}{totalBorrowedRemaining.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </span>
        }
        actions={
          <button
            type="button"
            onClick={openAddLoan}
            className="h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[13px] font-semibold inline-flex items-center gap-2 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Loan Account</span>
          </button>
        }
      />

      {/* Master-Detail Split-Pane (~28% Left / ~72% Right) */}
      <div className="rounded-xl border border-border bg-card overflow-hidden flex flex-col md:flex-row min-h-[540px]">
        {/* LEFT LOAN RAIL */}
        <div className="w-full md:w-[28%] md:min-w-[260px] md:max-w-[360px] border-r border-border bg-card/30 flex flex-col md:sticky md:top-0 md:self-start md:max-h-[calc(100vh-5.5rem)]">
          <div className="p-3 border-b border-border">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search loan or lender name"
                value={railSearch}
                onChange={(e) => setRailSearch(e.target.value)}
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          </div>

          <div data-scroll-key="loans-rail-list" className="flex-1 overflow-y-auto divide-y divide-border/50">
            {filteredRailLoans.length === 0 ? (
              <div className="p-8 text-center space-y-2 text-xs text-muted-foreground">
                <Building className="w-8 h-8 mx-auto opacity-30" />
                <p>No loan accounts added yet</p>
              </div>
            ) : (
              filteredRailLoans.map((l) => {
                const isSelected = activeLoan?.loan_id === l.loan_id;
                const rem = Number(l.remaining_balance ?? l.current_balance ?? 0);
                return (
                  <div
                    key={l.loan_id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedLoanId(l.loan_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedLoanId(l.loan_id);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-sky-50 dark:bg-sky-950/35 border-l-4 border-sky-600'
                        : 'hover:bg-secondary/40 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-xs text-foreground truncate">{l.account_name}</div>
                      <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {l.lender_borrower_name}
                      </div>
                      <span
                        className={`inline-block mt-1 px-1.5 py-0.2 rounded text-[9.5px] font-bold ${
                          l.loan_type === 'BORROWED'
                            ? 'bg-rose-500/10 text-rose-500'
                            : 'bg-emerald-500/10 text-emerald-500'
                        }`}
                      >
                        {l.loan_type} {l.is_closed === 1 ? '• CLOSED' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span className="text-xs font-mono font-bold text-foreground block">
                          {getActiveCurrencySymbol()}{rem.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[10px] text-muted-foreground">{l.interest_rate}% p.a.</span>
                      </div>
                      <button
                        type="button"
                        title="Print Loan Statement"
                        aria-label="Print Loan Statement"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLoanId(l.loan_id);
                          setTimeout(handlePrintLoan, 80);
                        }}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      <RowActionMenu
                        title="Loan Account Actions"
                        buttonClassName="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                        items={[
                          {
                            id: 'record-emi',
                            label: 'Record EMI Payment',
                            icon: <CurrencyIcon className="w-3.5 h-3.5 text-emerald-500" />,
                            onClick: () => openEmiModalForLoan(l),
                          },
                          {
                            id: 'top-up',
                            label: 'Record Disbursement / Top-Up',
                            icon: <TrendingUp className="w-3.5 h-3.5 text-sky-500" />,
                            onClick: () => openTopUpModalForLoan(l),
                          },
                          {
                            id: 'edit-loan',
                            label: 'Edit Loan Account',
                            icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                            onClick: () => openEditLoan(l),
                          },
                          {
                            id: 'wa-loan',
                            label: 'Share Statement on WhatsApp',
                            icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
                            variant: 'success',
                            onClick: () => handleShareLoanWhatsApp(l),
                          },
                          {
                            id: 'del-loan',
                            label: 'Delete Loan Account',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            variant: 'danger',
                            dividerBefore: true,
                            onClick: async () => {
                              if (window.confirm(`Delete loan account "${l.account_name}"?`)) {
                                await deleteLoan(l.loan_id);
                              }
                            },
                          },
                        ]}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT LOAN DETAIL PANE */}
        <div className="flex-1 flex flex-col min-w-0 bg-background">
          {activeLoan ? (
            <>
              {/* Loan Summary Header Card */}
              <div className="px-5 py-4 border-b border-border bg-card/30 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold text-foreground">{activeLoan.account_name}</h2>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-foreground">
                        {activeLoan.lender_borrower_name}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground font-mono mt-1">
                      <span>A/C: {activeLoan.account_number || '—'}</span>
                      <span>Sanctioned: {getActiveCurrencySymbol()}{activeLoan.principal_amount.toLocaleString(getBaseCurrencyMeta().locale)}</span>
                      <span>Rate: {activeLoan.interest_rate}% p.a.</span>
                      <span>Tenure: {activeLoan.term_months} Mo</span>
                      <span>Processing Fee: {getActiveCurrencySymbol()}{(activeLoan.processing_fee || 0).toLocaleString(getBaseCurrencyMeta().locale)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const defaultBank = accounts.find((a) => a.account_id > 1)?.account_id || 1;
                        setEmiForm({
                          principal_paid: 0,
                          interest_paid: 0,
                          payment_date: toLocalYMD(new Date()),
                          payment_mode: defaultBank === 1 ? 'CASH' : 'BANK',
                          bank_account_id: defaultBank,
                          ref_no: '',
                          notes: '',
                        });
                        setIsEmiModalOpen(true);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                    >
                      <CurrencyIcon className="w-3.5 h-3.5" />
                      <span>Make Payment / Record EMI</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const defaultBank = accounts.find((a) => a.account_id > 1)?.account_id || 1;
                        setTopUpForm({
                          amount: 0,
                          payment_date: toLocalYMD(new Date()),
                          payment_mode: defaultBank === 1 ? 'CASH' : 'BANK',
                          bank_account_id: defaultBank,
                          notes: '',
                        });
                        setIsTopUpOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-xs font-semibold flex items-center gap-1"
                    >
                      <TrendingUp className="w-3.5 h-3.5 text-primary" />
                      <span>Add Top-Up</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditLoan(activeLoan)}
                      className="px-2.5 py-1.5 rounded-lg border border-border bg-secondary/60 hover:bg-secondary text-xs font-semibold flex items-center gap-1"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm(`Delete loan account "${activeLoan.account_name}"?`)) {
                          await deleteLoan(activeLoan.loan_id);
                        }
                      }}
                      className="p-1.5 rounded-lg border border-rose-500/30 text-rose-500 hover:bg-rose-500/10"
                      title="Delete Loan Account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="p-2.5 rounded-lg border border-border bg-background">
                    <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                      Sanctioned Principal
                    </span>
                    <span className="text-sm font-mono font-bold">
                      {getActiveCurrencySymbol()}{activeLoan.principal_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg border border-border bg-background">
                    <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                      Principal Paid So Far
                    </span>
                    <span className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {getActiveCurrencySymbol()}{(activeLoan.total_principal_paid || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg border border-border bg-background">
                    <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                      Remaining Principal Balance
                    </span>
                    <span className="text-[15px] font-semibold tabular-nums text-rose-500">
                      {getActiveCurrencySymbol()}{Number(activeLoan.remaining_balance ?? activeLoan.current_balance ?? 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Filter Bar & Amortization / History Table */}
              <div className="p-4 space-y-3">
                <TransactionFilterBar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder="Search EMI reference, notes..."
                  activePreset={dateFilter}
                  onPresetChange={(p, s, e) => {
                    setDateFilter(p);
                    setStartDate(s);
                    setEndDate(e);
                  }}
                  startDate={startDate}
                  endDate={endDate}
                  onStartDateChange={(d) => {
                    setStartDate(d);
                    setDateFilter('custom');
                  }}
                  onEndDateChange={(d) => {
                    setEndDate(d);
                    setDateFilter('custom');
                  }}
                  onAnalyticsClick={() =>
                    useUIStore.getState().openPageAnalytics({
                      module: 'LOANS',
                      title: 'Loan Accounts & EMI Analytics',
                      sourceRoute: 'banking-loans',
                      sourceLabel: 'Loan Accounts',
                      dateFrom: startDate,
                      dateTo: endDate,
                    })
                  }
                  analyticsTitle="Open Loan Accounts Analytics"
                  onExportClick={() =>
                    exportReportToExcel(`Loan_History_${activeLoan.account_name}`, [
                      {
                        name: 'Loan Schedule',
                        data: sortedItems.map((p) => ({
                          Date: p.payment_date,
                          Type: p.txn_kind || 'EMI',
                          [`Principal (${getActiveCurrencySymbol()})`]: p.principal_paid,
                          [`Interest (${getActiveCurrencySymbol()})`]: p.interest_paid,
                          [`Total Paid (${getActiveCurrencySymbol()})`]: p.principal_paid + p.interest_paid,
                          Mode: p.payment_mode,
                          Notes: p.notes || '',
                        })),
                      },
                    ])
                  }
                  onPrintClick={handlePrintLoan}
                  printTitle="Print Loan Statement"
                  stackPresetsBelow
                />

                <div className="bg-card border border-border rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead className="bg-slate-50/90 dark:bg-secondary/60 text-slate-500 dark:text-muted-foreground border-b border-border uppercase tracking-wider text-[11px] font-semibold">
                      <tr>
                        <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                        <SortableTh label="Type" sortKey="kind" sortState={sortState} onSort={toggleSort} />
                        <SortableTh label={`Principal (${getActiveCurrencySymbol()})`} sortKey="principal" sortState={sortState} onSort={toggleSort} align="right" />
                        <SortableTh label={`Interest (${getActiveCurrencySymbol()})`} sortKey="interest" sortState={sortState} onSort={toggleSort} align="right" />
                        <SortableTh label={`Total Paid (${getActiveCurrencySymbol()})`} sortKey="total" sortState={sortState} onSort={toggleSort} align="right" />
                        <SortableTh label="Mode / Account" sortKey="mode" sortState={sortState} onSort={toggleSort} />
                        <th className="py-2.5 px-3 font-semibold">Ref / Notes</th>
                        <th className="py-2.5 px-4 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {sortedItems.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-muted-foreground">
                            No loan repayments or disbursal logs recorded in this period.
                          </td>
                        </tr>
                      ) : (
                        sortedItems.map((p) => {
                          const totalAmt = Number(p.principal_paid || 0) + Number(p.interest_paid || 0);
                          return (
                            <tr key={p.txn_id} className="hover:bg-primary/5">
                              <td className="py-2.5 px-3 font-mono text-muted-foreground">{p.payment_date}</td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                                    p.txn_kind === 'DISBURSAL' || p.txn_kind === 'TOP_UP'
                                      ? 'bg-blue-500/10 text-blue-500'
                                      : 'bg-emerald-500/10 text-emerald-600'
                                  }`}
                                >
                                  {p.txn_kind === 'DISBURSAL'
                                    ? 'Loan Disbursal'
                                    : p.txn_kind === 'TOP_UP'
                                      ? 'Additional Top-Up'
                                      : 'EMI Payment'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold">
                                {getActiveCurrencySymbol()}{(p.principal_paid || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-amber-600">
                                {getActiveCurrencySymbol()}{(p.interest_paid || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">
                                {getActiveCurrencySymbol()}{totalAmt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3">
                                {p.bank_account_name || p.payment_mode}
                              </td>
                              <td className="py-2.5 px-3 text-muted-foreground">
                                {p.ref_no ? `[${p.ref_no}] ` : ''}
                                {p.notes || '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    title="Print Loan Statement"
                                    aria-label="Print Loan Statement"
                                    onClick={handlePrintLoan}
                                    className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  <RowActionMenu
                                    title="Loan Entry Actions"
                                    items={[
                                      {
                                        id: 'record-next-emi',
                                        label: 'Record EMI Payment',
                                        icon: <CurrencyIcon className="w-3.5 h-3.5 text-emerald-500" />,
                                        onClick: () => openEmiModalForLoan(activeLoan),
                                      },
                                      {
                                        id: 'wa-entry',
                                      label: 'Share on WhatsApp',
                                      icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
                                      variant: 'success',
                                      onClick: () =>
                                        openWhatsAppShare({
                                          documentType: 'ACCOUNTING_VOUCHER',
                                          title: `${activeLoan.account_name} — ${p.txn_kind || 'EMI'}`,
                                          refNumber: p.ref_no || `LN-${p.txn_id}`,
                                          date: p.payment_date,
                                          amount: totalAmt,
                                          defaultPartyName: activeLoan.lender_borrower_name,
                                          defaultMessage: `Loan Entry (${activeLoan.account_name}): ${p.txn_kind || 'EMI'}\nDate: ${p.payment_date}\nPrincipal: ${getActiveCurrencySymbol()}${(p.principal_paid || 0).toLocaleString(getBaseCurrencyMeta().locale)}\nInterest: ${getActiveCurrencySymbol()}${(p.interest_paid || 0).toLocaleString(getBaseCurrencyMeta().locale)}\nTotal: ${getActiveCurrencySymbol()}${totalAmt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                        }),
                                    },
                                    {
                                      id: 'delete-entry',
                                      label: 'Delete Loan Entry',
                                      icon: <Trash2 className="w-3.5 h-3.5" />,
                                      variant: 'danger',
                                      dividerBefore: true,
                                      onClick: async () => {
                                        if (window.confirm(`Delete loan entry dated ${p.payment_date} (${getActiveCurrencySymbol()}${totalAmt.toLocaleString(getBaseCurrencyMeta().locale)})?`)) {
                                          const updated = await deleteLoanTransaction(p.txn_id);
                                          if (updated) setSelectedLoanDetail(updated);
                                        }
                                      },
                                    },
                                  ]}
                                />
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
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Building className="w-12 h-12 text-muted-foreground/30" />
              <h3 className="text-sm font-semibold">No Loan Account Selected</h3>
              <button
                type="button"
                onClick={openAddLoan}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold"
              >
                + Add Loan Account
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ADD / EDIT LOAN MODAL */}
      {isLoanModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsLoanModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">
                {editingLoan ? 'Edit Loan Account' : 'Add Business Loan Account'}
              </h3>
              <button onClick={() => setIsLoanModalOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveLoan} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Loan Account Name *</label>
                  <input
                    required
                    value={loanForm.account_name}
                    onChange={(e) => setLoanForm({ ...loanForm, account_name: e.target.value })}
                    placeholder="e.g. HDFC Business Term Loan"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Lender / Bank Name *</label>
                  <input
                    required
                    value={loanForm.lender_borrower_name}
                    onChange={(e) =>
                      setLoanForm({ ...loanForm, lender_borrower_name: e.target.value })
                    }
                    placeholder="e.g. HDFC Bank Ltd"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  />
                </div>
              </div>

              {!editingLoan && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-muted-foreground mb-1">Loan Type</label>
                    <ModernSelect
                      value={loanForm.loan_type}
                      onChange={(e) => setLoanForm({ ...loanForm, loan_type: e.target.value as any })}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                    >
                      <option value="BORROWED">Borrowed (Liability)</option>
                      <option value="LENT">Lent (Asset)</option>
                    </ModernSelect>
                  </div>
                  <div>
                    <label className="block font-semibold text-muted-foreground mb-1">Principal Amount ({getActiveCurrencySymbol()}) *</label>
                    <input
                      required
                      type="number"
                      min="1"
                      step="any"
                      value={loanForm.principal_amount || ''}
                      onChange={(e) =>
                        setLoanForm({ ...loanForm, principal_amount: Number(e.target.value) || 0 })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-muted-foreground mb-1">Disbursed Account</label>
                    <ModernSelect
                      value={loanForm.bank_account_id}
                      onChange={(e) =>
                        setLoanForm({ ...loanForm, bank_account_id: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                    >
                      {accounts.map((a) => (
                        <option key={a.account_id} value={a.account_id}>
                          {a.account_name}
                        </option>
                      ))}
                    </ModernSelect>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Interest (% p.a.)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={loanForm.interest_rate}
                    onChange={(e) =>
                      setLoanForm({ ...loanForm, interest_rate: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Tenure (Months)</label>
                  <input
                    type="number"
                    min="1"
                    value={loanForm.term_months}
                    onChange={(e) =>
                      setLoanForm({ ...loanForm, term_months: Number(e.target.value) || 12 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Processing Fee ({getActiveCurrencySymbol()})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={loanForm.processing_fee}
                    onChange={(e) =>
                      setLoanForm({ ...loanForm, processing_fee: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Loan A/C Number</label>
                  <input
                    value={loanForm.account_number}
                    onChange={(e) => setLoanForm({ ...loanForm, account_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Start Date</label>
                  <CalendarDatePicker
                    value={loanForm.start_date}
                    onChange={(val) => setLoanForm({ ...loanForm, start_date: val })}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsLoanModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  {editingLoan ? 'Update Loan' : 'Save Loan Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD EMI MODAL (Principal + Interest Split) */}
      {isEmiModalOpen && activeLoan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsEmiModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Record EMI — {activeLoan.account_name}</h3>
              <button onClick={() => setIsEmiModalOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEmi} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Principal Paid ({getActiveCurrencySymbol()}) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="any"
                    value={emiForm.principal_paid || ''}
                    onChange={(e) =>
                      setEmiForm({ ...emiForm, principal_paid: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Interest Paid ({getActiveCurrencySymbol()})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={emiForm.interest_paid || ''}
                    onChange={(e) =>
                      setEmiForm({ ...emiForm, interest_paid: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex justify-between items-center">
                <span className="font-semibold">Total EMI Paid</span>
                <span className="font-mono font-black text-emerald-600 text-sm">
                  {getActiveCurrencySymbol()}{totalEmi.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Paid From Account</label>
                  <ModernSelect
                    value={emiForm.bank_account_id}
                    onChange={(e) => {
                      const accId = Number(e.target.value);
                      setEmiForm({
                        ...emiForm,
                        bank_account_id: accId,
                        payment_mode: accId === 1 ? 'CASH' : 'BANK',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  >
                    {accounts.map((a) => (
                      <option key={a.account_id} value={a.account_id}>
                        {a.account_name} ({getActiveCurrencySymbol()}{a.current_balance.toLocaleString(getBaseCurrencyMeta().locale)})
                      </option>
                    ))}
                  </ModernSelect>
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Payment Date</label>
                  <CalendarDatePicker
                    value={emiForm.payment_date}
                    onChange={(val) => setEmiForm({ ...emiForm, payment_date: val })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Ref / UTR</label>
                  <input
                    value={emiForm.ref_no}
                    onChange={(e) => setEmiForm({ ...emiForm, ref_no: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Notes</label>
                  <input
                    value={emiForm.notes}
                    onChange={(e) => setEmiForm({ ...emiForm, notes: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsEmiModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  Post EMI Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TOP-UP MODAL */}
      {isTopUpOpen && activeLoan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsTopUpOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Additional Loan / Top-Up</h3>
              <button onClick={() => setIsTopUpOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTopUp} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Top-Up Amount ({getActiveCurrencySymbol()}) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="any"
                    value={topUpForm.amount || ''}
                    onChange={(e) =>
                      setTopUpForm({ ...topUpForm, amount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Date</label>
                  <CalendarDatePicker
                    value={topUpForm.payment_date}
                    onChange={(val) => setTopUpForm({ ...topUpForm, payment_date: val })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Account</label>
                <ModernSelect
                  value={topUpForm.bank_account_id}
                  onChange={(e) =>
                    setTopUpForm({ ...topUpForm, bank_account_id: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                >
                  {accounts.map((a) => (
                    <option key={a.account_id} value={a.account_id}>
                      {a.account_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsTopUpOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  Save Top-Up
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
