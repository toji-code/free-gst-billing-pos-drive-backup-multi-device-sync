import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Landmark,
  Plus,
  Search,
  QrCode,
  Edit2,
  ChevronDown,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  SlidersHorizontal,
  Printer,
  ExternalLink,
  XCircle,
  Building2,
  Trash2,
  AlertTriangle,
  Star,
  CheckCircle2,
  MessageCircle,
  Eye,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import { useBankingStore } from '../../store/banking.store';
import { useUIStore } from '../../store/ui.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { AccountStatementEntry, BankAccount } from '../../types/banking';
import { PrintPreviewTarget } from '../../types/print';
import { UpiQrCode } from '../../components/common/UpiQrCode';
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
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type BankStmtSortCol = 'type' | 'ref' | 'party' | 'date' | 'deposit' | 'withdrawal' | 'balance';

function maskAccountNumber(accNo?: string): string {
  const s = (accNo || '').trim();
  if (!s) return 'No A/C #';
  if (s.length <= 4) return s;
  return `•••• ${s.slice(-4)}`;
}

export const BankAccountsView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    accounts,
    upiIds,
    accountStatement,
    statementLoading,
    loadAccounts,
    loadUpiIds,
    loadCashSummary,
    loadAccountStatement,
    createAccount,
    updateAccount,
    deleteAccount,
    transferBankToBank,
    adjustBankBalance,
    toggleBankEntryReconciled,
    deleteBankTransactionEntry,
  } = useBankingStore();
  const { openEditableTransaction, navigateToBusinessUpiForBank } = useUIStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const bankAccounts = useMemo(
    () => accounts.filter((a) => a.account_id > 1 && a.account_type !== 'CASH'),
    [accounts]
  );

  const initialSnap = useMemo(() => getInitialRouteSnapshot('banking-banks'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [selectedBankId, setSelectedBankId] = useState<number | null>(
    () => (typeof initialSnapFilters?.selectedBankId === 'number' ? initialSnapFilters.selectedBankId : null)
  );
  const [accountSearch, setAccountSearch] = useState(
    () => (typeof initialSnapFilters?.accountSearch === 'string' ? initialSnapFilters.accountSearch : '')
  );

  // Statement Filters
  const defaultRange = useMemo(() => getPresetDateRange('this_year'), []);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  const [loadingMore, setLoadingMore] = useState(false);
  const [visibleStmtCount, setVisibleStmtCount] = useState(100);
  const bankTableScrollRef = useRef<HTMLDivElement>(null);
  const showStatementLoader = useDeferredLoading(statementLoading, 120);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);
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
    route: 'banking-banks',
    filters: { selectedBankId, accountSearch, searchQuery, dateFilter, startDate, endDate },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.selectedBankId === 'number' || f.selectedBankId === null) setSelectedBankId(f.selectedBankId);
      if (typeof f.accountSearch === 'string') setAccountSearch(f.accountSearch);
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
    },
  });

  // Action Dropdowns & Row Menus
  const [depositMenuOpen, setDepositMenuOpen] = useState(false);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  // Modals
  const [isBankModalOpen, setIsBankModalOpen] = useState(false);
  const [editingBank, setEditingBank] = useState<BankAccount | null>(null);
  const [bankForm, setBankForm] = useState({
    account_name: '',
    bank_name: '',
    account_number: '',
    ifsc_code: '',
    upi_id: '',
    opening_balance: 0,
    account_type: 'BANK' as 'BANK' | 'OD_LOAN',
    is_default: false,
  });

  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    from_account_id: 1,
    to_account_id: 2,
    amount: 0,
    transfer_date: toLocalYMD(new Date()),
    reference_number: '',
    description: '',
  });

  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    direction: 'ADD' as 'ADD' | 'REDUCE',
    reason: 'INTEREST' as 'INTEREST' | 'CHARGES' | 'OPENING_ADJ' | 'OTHER',
    amount: 0,
    adj_date: toLocalYMD(new Date()),
    description: '',
  });

  const [upiPreviewBank, setUpiPreviewBank] = useState<BankAccount | null>(null);
  const [deleteBankTarget, setDeleteBankTarget] = useState<BankAccount | null>(null);
  const [reassignBankId, setReassignBankId] = useState<string>('');

  useOverlayFocusRestore(
    Boolean(isBankModalOpen || transferModalOpen || adjustModalOpen || upiPreviewBank || deleteBankTarget || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(depositMenuOpen, () => setDepositMenuOpen(false));
  useEscapeKeyDismiss(isBankModalOpen, () => setIsBankModalOpen(false));
  useEscapeKeyDismiss(transferModalOpen, () => setTransferModalOpen(false));
  useEscapeKeyDismiss(adjustModalOpen, () => setAdjustModalOpen(false));
  useEscapeKeyDismiss(Boolean(upiPreviewBank), () => setUpiPreviewBank(null));
  useEscapeKeyDismiss(Boolean(deleteBankTarget), () => setDeleteBankTarget(null));

  useEffect(() => {
    loadAccounts();
    loadUpiIds();
    loadCashSummary();
  }, [loadAccounts, loadUpiIds, loadCashSummary]);

  useEffect(() => {
    const onChanged = () => {
      loadAccounts();
      loadUpiIds();
      loadCashSummary();
      if (selectedBankId) loadAccountStatement(selectedBankId, { startDate, endDate });
    };
    window.addEventListener('bgs:data-changed', onChanged);
    return () => window.removeEventListener('bgs:data-changed', onChanged);
  }, [loadAccounts, loadUpiIds, loadCashSummary, loadAccountStatement, selectedBankId, startDate, endDate]);

  useEffect(() => {
    if (bankAccounts.length > 0 && (!selectedBankId || !bankAccounts.some((b) => b.account_id === selectedBankId))) {
      setSelectedBankId(bankAccounts[0].account_id);
    }
  }, [bankAccounts, selectedBankId]);

  useEffect(() => {
    setVisibleStmtCount(100);
    if (selectedBankId) {
      loadAccountStatement(selectedBankId, {
        startDate,
        endDate,
        search: debouncedSearch || undefined,
        limit: 50000,
        offset: 0,
      });
    }
  }, [selectedBankId, startDate, endDate, debouncedSearch, loadAccountStatement]);


  const activeBank = useMemo(
    () => bankAccounts.find((b) => b.account_id === selectedBankId) || null,
    [bankAccounts, selectedBankId]
  );

  const activeBankLinkedUpiIds = useMemo(
    () =>
      activeBank
        ? upiIds.filter((u) => u.bank_account_id === activeBank.account_id)
        : [],
    [upiIds, activeBank]
  );

  const targetBankLinkedUpiIds = useMemo(
    () =>
      deleteBankTarget
        ? upiIds.filter((u) => u.bank_account_id === deleteBankTarget.account_id)
        : [],
    [upiIds, deleteBankTarget]
  );

  const handleConfirmDeleteBank = async () => {
    if (!deleteBankTarget) return;
    const targetId = reassignBankId ? Number(reassignBankId) : null;
    const ok = await deleteAccount(deleteBankTarget.account_id, targetId);
    if (ok) {
      setDeleteBankTarget(null);
      setReassignBankId('');
    }
  };

  const totalBankBalance = useMemo(
    () => bankAccounts.reduce((s, b) => s + Number(b.current_balance || 0), 0),
    [bankAccounts]
  );

  const filteredRailBanks = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return bankAccounts;
    return bankAccounts.filter(
      (b) =>
        b.account_name.toLowerCase().includes(q) ||
        (b.bank_name || '').toLowerCase().includes(q) ||
        (b.account_number || '').toLowerCase().includes(q)
    );
  }, [bankAccounts, accountSearch]);

  const filteredEntries = useMemo(() => {
    return accountStatement?.account.account_id === selectedBankId ? accountStatement.entries : [];
  }, [accountStatement, selectedBankId]);

  const { sortState, toggleSort, sortedItems } = useTableSort<AccountStatementEntry, BankStmtSortCol>(
    filteredEntries,
    {
      type: (r) => r.type_label,
      ref: (r) => r.ref_number,
      party: (r) => r.party_or_desc,
      date: (r) => r.entry_date,
      deposit: (r) => r.deposit_amount,
      withdrawal: (r) => r.withdrawal_amount,
      balance: (r) => r.running_balance,
    }
  );

  const openAddBank = () => {
    setEditingBank(null);
    setBankForm({
      account_name: '',
      bank_name: '',
      account_number: '',
      ifsc_code: '',
      upi_id: '',
      opening_balance: 0,
      account_type: 'BANK',
      is_default: bankAccounts.length === 0,
    });
    setIsBankModalOpen(true);
  };

  const handleShareStatementWhatsApp = (bank: BankAccount) => {
    openWhatsAppShare({
      documentType: 'REPORT',
      title: `Bank Statement — ${bank.account_name}`,
      refNumber: bank.account_number || bank.account_name,
      date: endDate,
      amount: bank.current_balance,
      defaultPartyName: bank.account_name,
      defaultMessage: `Bank Statement Summary: ${bank.account_name} (${bank.bank_name || 'Bank'})\nPeriod: ${startDate} to ${endDate}\nCurrent Balance: ${getActiveCurrencySymbol()}${bank.current_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
    });
  };

  const handleDeleteBankStatementEntry = async (entry: AccountStatementEntry) => {
    if (!entry.txn_id) return;
    if (!window.confirm(`Delete / Cancel "${entry.ref_number}" (${entry.type_label}) from bank statement?`)) return;
    let ok = false;
    if (entry.txn_type === 1 || entry.txn_type === 101 || entry.txn_type === 21) {
      const res = await window.api.cancelSalesTransaction(entry.txn_id);
      ok = Boolean(res?.success);
    } else if (entry.txn_type === 2 || entry.txn_type === 23) {
      const res = await window.api.cancelPurchaseTransaction(entry.txn_id);
      ok = Boolean(res?.success);
    } else if (entry.txn_type === 3 || entry.txn_type === 4 || entry.txn_type === 7) {
      const res = await window.api.deletePayment(entry.txn_id);
      ok = Boolean(res?.success);
    } else {
      ok = await deleteBankTransactionEntry(entry.txn_id);
    }
    if (ok && selectedBankId) {
      await Promise.all([loadAccounts(), loadAccountStatement(selectedBankId, { startDate, endDate })]);
    }
  };

  const openEditBank = (acc: BankAccount) => {
    setEditingBank(acc);
    setBankForm({
      account_name: acc.account_name,
      bank_name: acc.bank_name || '',
      account_number: acc.account_number || '',
      ifsc_code: acc.ifsc_code || '',
      upi_id: acc.upi_id || '',
      opening_balance: acc.opening_balance,
      account_type: acc.account_type === 'OD_LOAN' ? 'OD_LOAN' : 'BANK',
      is_default: acc.is_default === 1,
    });
    setIsBankModalOpen(true);
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingBank) {
      await updateAccount(editingBank.account_id, bankForm);
    } else {
      await createAccount(bankForm);
    }
    setIsBankModalOpen(false);
  };

  const openContraMode = (mode: 'BANK_TO_CASH' | 'CASH_TO_BANK' | 'BANK_TO_BANK') => {
    setDepositMenuOpen(false);
    const activeId = activeBank?.account_id || bankAccounts[0]?.account_id || 2;
    const otherBank = bankAccounts.find((b) => b.account_id !== activeId)?.account_id || activeId;

    setTransferForm({
      from_account_id:
        mode === 'BANK_TO_CASH' ? activeId : mode === 'CASH_TO_BANK' ? 1 : activeId,
      to_account_id:
        mode === 'BANK_TO_CASH' ? 1 : mode === 'CASH_TO_BANK' ? activeId : otherBank,
      amount: 0,
      transfer_date: toLocalYMD(new Date()),
      reference_number: '',
      description: '',
    });
    setTransferModalOpen(true);
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (transferForm.from_account_id === transferForm.to_account_id) return;
    const ok = await transferBankToBank(transferForm);
    if (ok) {
      setTransferModalOpen(false);
      if (selectedBankId) await loadAccountStatement(selectedBankId, { startDate, endDate });
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBank) return;
    const ok = await adjustBankBalance({
      account_id: activeBank.account_id,
      ...adjustForm,
    });
    if (ok) setAdjustModalOpen(false);
  };

  const handleExportExcel = () => {
    exportReportToExcel(
      `Bank_Statement_${activeBank?.account_name || 'All'}_${startDate}_${endDate}`,
      [
        {
          name: 'Bank Statement',
          data: sortedItems.map((r) => ({
            Date: r.entry_date,
            Type: r.type_label,
            'Reference ID': r.ref_number,
            'Party / Description': r.party_or_desc,
            [`Deposit (+${getActiveCurrencySymbol()})`]: r.deposit_amount,
            [`Withdrawal (-${getActiveCurrencySymbol()})`]: r.withdrawal_amount,
            [`Running Balance (${getActiveCurrencySymbol()})`]: r.running_balance,
          })),
        },
      ]
    );
  };

  const handlePrintStatement = () => {
    if (!activeBank) return;
    setPrintTarget({
      kind: 'report',
      report: {
        title: `BANK ACCOUNT STATEMENT — ${activeBank.account_name}`,
        subtitle: `${activeBank.bank_name || ''} ${activeBank.account_number ? `• A/C: ${activeBank.account_number}` : ''} ${activeBank.ifsc_code ? `• IFSC: ${activeBank.ifsc_code}` : ''}`.trim(),
        dateRange: `${startDate} to ${endDate}`,
        summaryCards: [
          {
            label: 'Opening Balance',
            value: `${getActiveCurrencySymbol()}${(accountStatement?.openingBalance ?? activeBank.opening_balance).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Total Deposits',
            value: `${getActiveCurrencySymbol()}${(accountStatement?.totalDeposits || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Total Withdrawals',
            value: `${getActiveCurrencySymbol()}${(accountStatement?.totalWithdrawals || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Closing Balance',
            value: `${getActiveCurrencySymbol()}${activeBank.current_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
        ],
        columns: [
          { key: 'date', label: 'Date', isMono: true },
          { key: 'type', label: 'Type' },
          { key: 'ref', label: 'Ref No', isMono: true },
          { key: 'party', label: 'Party / Description' },
          { key: 'deposit', label: `Deposit (+${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'withdrawal', label: `Withdrawal (-${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'balance', label: `Running Bal (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: sortedItems.map((r) => ({
          date: r.entry_date,
          type: r.type_label,
          ref: r.ref_number,
          party: r.party_or_desc,
          deposit: r.deposit_amount > 0 ? `${getActiveCurrencySymbol()}${r.deposit_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
          withdrawal: r.withdrawal_amount > 0 ? `${getActiveCurrencySymbol()}${r.withdrawal_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
          balance: `${getActiveCurrencySymbol()}${r.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
        })),
      },
    });
  };

  return (
    <div className="min-h-full flex flex-col space-y-5">
      {/* Top Header */}
      <div className="rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug">Bank Accounts</h1>
              <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold tabular-nums leading-none whitespace-nowrap bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                Total Bank Balance: {getActiveCurrencySymbol()}{totalBankBalance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </span>
            </div>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5">
              Master-detail bank ledger, UPI QR billing handles &amp; contra transfers
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openContraMode('BANK_TO_CASH')}
            className="px-3 py-1.5 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-primary" />
            <span>Contra Transfer</span>
          </button>

          <button
            type="button"
            onClick={openAddBank}
            className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Bank</span>
          </button>
        </div>
      </div>

      {/* Master-Detail Split Workspace (~28% Left / ~72% Right) */}
      <div className="flex-1 flex flex-col md:flex-row">
        {/* LEFT MASTER RAIL */}
        <div className="w-full md:w-[28%] md:min-w-[260px] md:max-w-[360px] border-r border-border bg-card/30 flex flex-col md:sticky md:top-0 md:self-start md:max-h-[calc(100vh-5.5rem)]">
          <div className="p-3 border-b border-border">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by Account / Bank Name"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                className="bgs-input-curved w-full h-8 pl-8 pr-3 rounded-[7px] border border-border bg-background text-xs outline-none"
              />
            </div>
          </div>

          <div className="px-3 py-1.5 bg-secondary/40 border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex justify-between">
            <span>Account Name</span>
            <span>Balance</span>
          </div>

          <div data-scroll-key="banks-rail-list" className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/50">
            {filteredRailBanks.length === 0 ? (
              <div className="p-8 text-center space-y-2 text-xs text-muted-foreground">
                <Landmark className="w-8 h-8 mx-auto opacity-30" />
                <p>No bank accounts added yet</p>
                <button
                  type="button"
                  onClick={openAddBank}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
                >
                  + Add First Bank
                </button>
              </div>
            ) : (
              filteredRailBanks.map((acc) => {
                const isSelected = activeBank?.account_id === acc.account_id;
                return (
                  <div
                    key={acc.account_id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedBankId(acc.account_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedBankId(acc.account_id);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-sky-50 dark:bg-sky-950/35 border-l-4 border-sky-600'
                        : 'hover:bg-secondary/40 border-l-4 border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-foreground truncate">
                          {acc.account_name}
                        </span>
                        {acc.is_default === 1 && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-primary/15 text-primary font-bold">
                            DEFAULT
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
                        {acc.bank_name ? `${acc.bank_name} • ` : ''}
                        {maskAccountNumber(acc.account_number)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span
                          className={`text-xs font-mono font-bold block ${
                            acc.current_balance >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500'
                          }`}
                        >
                          {getActiveCurrencySymbol()}{acc.current_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                        </span>
                        {acc.upi_id && (
                          <span className="text-[9.5px] text-indigo-500 font-semibold">UPI Ready</span>
                        )}
                      </div>
                      <button
                        type="button"
                        title="Print Bank Statement"
                        aria-label="Print Bank Statement"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedBankId(acc.account_id);
                          setTimeout(handlePrintStatement, 80);
                        }}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      <RowActionMenu
                        title="Bank Account Actions"
                        buttonClassName="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                        items={[
                          {
                            id: 'edit-bank',
                            label: 'Edit Bank Account',
                            icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                            onClick: () => openEditBank(acc),
                          },
                          {
                            id: 'set-primary',
                            label: 'Set as Primary Account',
                            icon: <Star className="w-3.5 h-3.5 text-emerald-500" />,
                            hidden: acc.is_default === 1,
                            onClick: () => void updateAccount(acc.account_id, { is_default: true }),
                          },
                          {
                            id: 'contra',
                            label: 'Deposit / Withdraw',
                            icon: <ArrowRightLeft className="w-3.5 h-3.5 text-sky-500" />,
                            onClick: () => {
                              setSelectedBankId(acc.account_id);
                              openContraMode('CASH_TO_BANK');
                            },
                          },
                          {
                            id: 'wa-stmt',
                            label: 'Share Statement on WhatsApp',
                            icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
                            variant: 'success',
                            onClick: () => handleShareStatementWhatsApp(acc),
                          },
                          {
                            id: 'del-bank',
                            label: 'Delete Bank Account',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            variant: 'danger',
                            dividerBefore: true,
                            hidden: acc.account_id <= 1,
                            onClick: () => {
                              setReassignBankId('');
                              setDeleteBankTarget(acc);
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

        {/* RIGHT DETAIL WORKSPACE */}
        <div className="flex-1 flex flex-col min-w-0 bg-background">
          {activeBank ? (
            <>
              {/* Active Bank Account Header Card */}
              <div className="px-5 py-3.5 border-b border-border bg-card/30 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Building2 className="w-4 h-4 text-sky-600" />
                    <h2 className="text-base font-bold text-foreground">{activeBank.account_name}</h2>
                    {activeBank.bank_name && (
                      <span className="text-xs text-muted-foreground">({activeBank.bank_name})</span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold ${
                        activeBank.current_balance >= 0
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/10 text-rose-500'
                      }`}
                    >
                      {getActiveCurrencySymbol()}{activeBank.current_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground font-mono">
                    <span>A/C: {activeBank.account_number || '—'}</span>
                    <span>IFSC: {activeBank.ifsc_code || '—'}</span>
                    {activeBank.upi_id && (
                      <span className="text-indigo-500 font-semibold">UPI: {activeBank.upi_id}</span>
                    )}
                    {activeBankLinkedUpiIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => navigateToBusinessUpiForBank(activeBank.account_id)}
                        className="font-sans inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 font-semibold transition-colors"
                        title="View UPI IDs linked to this bank account"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>
                          {activeBankLinkedUpiIds.length} Linked UPI{' '}
                          {activeBankLinkedUpiIds.length === 1 ? 'ID' : 'IDs'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeBank.upi_id && (
                    <button
                      type="button"
                      onClick={() => setUpiPreviewBank(activeBank)}
                      className="px-2.5 py-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Show UPI QR</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openEditBank(activeBank)}
                    className="px-2.5 py-1.5 rounded-lg border border-border bg-secondary/60 hover:bg-secondary text-foreground text-xs font-semibold flex items-center gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit Bank</span>
                  </button>

                  {activeBank.account_id > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setReassignBankId('');
                        setDeleteBankTarget(activeBank);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-500/25 bg-rose-500/5 hover:bg-rose-500/15 text-rose-500 text-xs font-semibold flex items-center gap-1"
                      title="Delete / Archive Bank Account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {/* Deposit / Withdraw Split Dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setDepositMenuOpen((o) => !o)}
                      className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>Deposit / Withdraw</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>

                    {depositMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-64 rounded-xl border border-border bg-card shadow-xl z-40 py-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => openContraMode('BANK_TO_CASH')}
                          className="w-full px-3.5 py-2 text-left hover:bg-secondary flex items-center gap-2"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5 text-rose-500" />
                          <span>Bank to Cash Transfer (Withdraw)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openContraMode('CASH_TO_BANK')}
                          className="w-full px-3.5 py-2 text-left hover:bg-secondary flex items-center gap-2"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Cash to Bank Transfer (Deposit)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openContraMode('BANK_TO_BANK')}
                          className="w-full px-3.5 py-2 text-left hover:bg-secondary flex items-center gap-2"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 text-blue-500" />
                          <span>Bank to Bank Transfer (Contra)</span>
                        </button>
                        <div className="my-1 border-t border-border" />
                        <button
                          type="button"
                          onClick={() => {
                            setDepositMenuOpen(false);
                            setAdjustForm({
                              direction: 'ADD',
                              reason: 'INTEREST',
                              amount: 0,
                              adj_date: toLocalYMD(new Date()),
                              description: '',
                            });
                            setAdjustModalOpen(true);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-secondary flex items-center gap-2"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500" />
                          <span>Adjust Bank Balance / Interest</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Standardized TransactionFilterBar + Statement Table */}
              <div className="p-4 space-y-3">
                <TransactionFilterBar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder="Search statement reference, type, party..."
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
                      module: 'BANKING',
                      title: 'Bank Accounts & Liquidity Analytics',
                      sourceRoute: 'banking-banks',
                      sourceLabel: 'Bank Accounts',
                      dateFrom: startDate,
                      dateTo: endDate,
                    })
                  }
                  analyticsTitle="Open Bank Liquidity Analytics"
                  onExportClick={handleExportExcel}
                  exportTitle="Export Bank Statement (.xlsx)"
                  onPrintClick={handlePrintStatement}
                  printTitle="Print / PDF Bank Statement"
                  stackPresetsBelow
                />

                <div
                  ref={bankTableScrollRef}
                  className="bg-card border border-border rounded-xl overflow-x-auto max-h-[68vh] overflow-y-auto"
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 600;
                    if (!nearBottom) return;
                    if (sortedItems.length > visibleStmtCount) {
                      setVisibleStmtCount((c) => Math.min(sortedItems.length, c + 100));
                    } else if (
                      accountStatement?.account.account_id === selectedBankId &&
                      accountStatement.hasMore &&
                      !loadingMore &&
                      selectedBankId
                    ) {
                      setLoadingMore(true);
                      void loadAccountStatement(selectedBankId, {
                        startDate,
                        endDate,
                        search: debouncedSearch || undefined,
                        limit: 50000,
                        offset: accountStatement.entries.length,
                        append: true,
                      }).finally(() => setLoadingMore(false));
                    }
                  }}
                >
                  <TopProgressBar active={showStatementLoader} />
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-secondary/60 text-muted-foreground border-b border-border uppercase text-[10.5px] font-semibold">
                      <tr>
                        <SortableTh label="Type" sortKey="type" sortState={sortState} onSort={toggleSort} />
                        <SortableTh label="Ref ID" sortKey="ref" sortState={sortState} onSort={toggleSort} />
                        <SortableTh label="Party / Description" sortKey="party" sortState={sortState} onSort={toggleSort} />
                        <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                        <SortableTh label={`Deposit (+${getActiveCurrencySymbol()})`} sortKey="deposit" sortState={sortState} onSort={toggleSort} align="right" />
                        <SortableTh label={`Withdrawal (-${getActiveCurrencySymbol()})`} sortKey="withdrawal" sortState={sortState} onSort={toggleSort} align="right" />
                        <SortableTh label={`Balance (${getActiveCurrencySymbol()})`} sortKey="balance" sortState={sortState} onSort={toggleSort} align="right" />
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    {showStatementLoader && sortedItems.length === 0 ? (
                      <tbody className="divide-y divide-border/60">
                        <tr>
                          <td colSpan={8} className="p-0">
                            <TableSkeleton rows={6} cols={7} label="Loading bank statement..." />
                          </td>
                        </tr>
                      </tbody>
                    ) : sortedItems.length === 0 ? (
                      <tbody className="divide-y divide-border/60">
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-muted-foreground space-y-2.5">
                            <div>No bank statement entries found in this period.</div>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const r = getPresetDateRange('last_month');
                                  setDateFilter('last_month');
                                  setStartDate(r.startDate);
                                  setEndDate(r.endDate);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold transition-colors"
                              >
                                View Last Month
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const r = getPresetDateRange('this_fiscal_year');
                                  setDateFilter('this_fiscal_year');
                                  setStartDate(r.startDate);
                                  setEndDate(r.endDate);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold transition-colors"
                              >
                                View This Fiscal Year
                              </button>
                              {accountStatement?.account.account_id === selectedBankId &&
                                accountStatement.hasAnyEntries &&
                                !(startDate === '1970-01-01' && endDate === '2099-12-31') && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDateFilter('custom');
                                      setStartDate('1970-01-01');
                                      setEndDate('2099-12-31');
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold transition-colors"
                                  >
                                    View All Time
                                  </button>
                                )}
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    ) : (
                      <VirtualTableBody
                        items={sortedItems}
                        rowHeight={48}
                        colCount={8}
                        containerRef={bankTableScrollRef}
                        resetKey={`${selectedBankId}:${dateFilter}:${startDate}:${endDate}:${debouncedSearch}`}
                        hasMore={Boolean(accountStatement?.account.account_id === selectedBankId && accountStatement.hasMore)}
                        isLoadingMore={loadingMore}
                        onLoadMore={() => {
                          if (!selectedBankId || loadingMore || !accountStatement?.hasMore) return;
                          setLoadingMore(true);
                          void loadAccountStatement(selectedBankId, {
                            startDate,
                            endDate,
                            search: debouncedSearch || undefined,
                            limit: 50000,
                            offset: accountStatement.entries.length,
                            append: true,
                          }).finally(() => setLoadingMore(false));
                        }}
                        renderRow={(entry) => (
                          <tr
                            key={entry.id}
                            data-row-id={entry.txn_id || undefined}
                            onClick={() => {
                              if (entry.txn_id && entry.txn_type) {
                                openEditableTransaction(entry.txn_id, entry.txn_type);
                              }
                            }}
                            className={`hover:bg-primary/5 transition-colors ${
                              entry.txn_id && entry.txn_type ? 'cursor-pointer' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded bg-secondary text-foreground text-[10.5px] font-semibold">
                                  {entry.type_label}
                                </span>
                                {entry.is_reconciled && (
                                  <span
                                    title="Reconciled with Bank Statement"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[9.5px] font-bold"
                                  >
                                    <CheckCircle2 className="w-2.5 h-2.5" /> Reconciled
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-semibold text-foreground whitespace-nowrap tabular-nums">
                              {entry.ref_number}
                            </td>
                            <td className="py-2.5 px-3 text-foreground max-w-[220px] truncate">
                              {entry.party_or_desc}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap tabular-nums">
                              {entry.entry_date}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                              {entry.deposit_amount > 0
                                ? `+${getActiveCurrencySymbol()}${entry.deposit_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-500 whitespace-nowrap tabular-nums">
                              {entry.withdrawal_amount > 0
                                ? `-${getActiveCurrencySymbol()}${entry.withdrawal_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                              {getActiveCurrencySymbol()}{entry.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                            </td>
                            <td
                              className="py-2.5 px-3 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  title="Print Receipt / Statement"
                                  aria-label="Print Receipt / Statement"
                                  onClick={async () => {
                                    if (entry.txn_id && (entry.txn_type === 1 || entry.txn_type === 101 || entry.txn_type === 21)) {
                                      const txn = await window.api.getSalesTransaction(entry.txn_id);
                                      if (txn) {
                                        setPrintTarget({ kind: 'sale', transaction: txn });
                                        return;
                                      }
                                    } else if (entry.txn_id && (entry.txn_type === 2 || entry.txn_type === 23)) {
                                      const txn = await window.api.getPurchaseTransaction(entry.txn_id);
                                      if (txn) {
                                        setPrintTarget({ kind: 'purchase', transaction: txn });
                                        return;
                                      }
                                    }
                                    handlePrintStatement();
                                  }}
                                  className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <RowActionMenu
                                  title="Bank Entry Actions"
                                  items={[
                                    {
                                      id: 'view-edit',
                                      label: 'View / Edit Linked Voucher',
                                      icon: <Eye className="w-3.5 h-3.5 text-indigo-500" />,
                                      hidden: !(entry.txn_id && entry.txn_type),
                                      onClick: () => openEditableTransaction(entry.txn_id!, entry.txn_type!),
                                    },
                                    {
                                      id: 'reconcile',
                                      label: entry.is_reconciled ? 'Mark Unreconciled' : 'Mark Reconciled',
                                      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />,
                                      hidden: !entry.txn_id,
                                      onClick: async () => {
                                        if (!entry.txn_id) return;
                                        await toggleBankEntryReconciled(entry.txn_id);
                                        if (selectedBankId) {
                                          await loadAccountStatement(selectedBankId, { startDate, endDate });
                                        }
                                      },
                                    },
                                    {
                                      id: 'wa-share',
                                    label: 'Share on WhatsApp',
                                    icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
                                    variant: 'success',
                                    onClick: () => {
                                      const amt = entry.deposit_amount > 0 ? entry.deposit_amount : entry.withdrawal_amount;
                                      openWhatsAppShare({
                                        documentType: 'ACCOUNTING_VOUCHER',
                                        title: `${entry.type_label} — ${entry.ref_number}`,
                                        refNumber: entry.ref_number,
                                        date: entry.entry_date,
                                        amount: amt,
                                        defaultPartyName: entry.party_or_desc,
                                        defaultMessage: `Bank Entry (${activeBank.account_name}): ${entry.type_label} ${entry.ref_number}\nDate: ${entry.entry_date}\nAmount: ${getActiveCurrencySymbol()}${amt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\nDetails: ${entry.party_or_desc}`,
                                      });
                                    },
                                  },
                                  {
                                    id: 'delete-entry',
                                    label: 'Delete Entry',
                                    icon: <Trash2 className="w-3.5 h-3.5" />,
                                    variant: 'danger',
                                    dividerBefore: true,
                                    hidden: !entry.txn_id,
                                    onClick: () => void handleDeleteBankStatementEntry(entry),
                                  },
                                ]}
                              />
                              </div>
                            </td>
                          </tr>
                        )}
                      />
                    )}
                  </table>
                  {sortedItems.length > 0 && !(accountStatement?.account.account_id === selectedBankId && accountStatement.hasMore) && (
                    <div className="px-4 py-1.5 text-center text-[10.5px] text-muted-foreground/80 border-t border-border/40 tabular-nums">
                      All {sortedItems.length.toLocaleString()} entries loaded
                    </div>
                  )}
                  {accountStatement?.account.account_id === selectedBankId && accountStatement.hasMore && (
                    <div className="px-4 py-2 border-t border-border bg-secondary/20 text-[11px] text-muted-foreground tabular-nums">
                      {loadingMore
                        ? `Loading entries… (${accountStatement.entries.length} / ${accountStatement.totalCount ?? accountStatement.entries.length})`
                        : `${accountStatement.entries.length} of ${accountStatement.totalCount ?? accountStatement.entries.length} entries loaded`}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Landmark className="w-12 h-12 text-muted-foreground/30" />
              <h3 className="text-sm font-semibold">No Bank Account Selected</h3>
              <p className="text-xs text-muted-foreground max-w-sm">
                Add your business bank account to track deposits, withdrawals, UPI collections, and contra transfers.
              </p>
              <button
                type="button"
                onClick={openAddBank}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold"
              >
                + Add Bank Account
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ADD / EDIT BANK MODAL */}
      {isBankModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsBankModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">
                {editingBank ? 'Edit Bank Account' : 'Add Bank Account'}
              </h3>
              <button onClick={() => setIsBankModalOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveBank} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Account Display Name *</label>
                  <input
                    required
                    value={bankForm.account_name}
                    onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })}
                    placeholder="e.g. HDFC Current A/c"
                    className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Bank Name</label>
                  <input
                    value={bankForm.bank_name}
                    onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                    placeholder="e.g. HDFC Bank"
                    className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Account Number</label>
                  <input
                    value={bankForm.account_number}
                    onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value })}
                    placeholder="50200012345678"
                    className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">IFSC Code</label>
                  <input
                    value={bankForm.ifsc_code}
                    onChange={(e) => setBankForm({ ...bankForm, ifsc_code: e.target.value.toUpperCase() })}
                    placeholder="HDFC0001234"
                    className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">UPI ID (Optional)</label>
                  <input
                    value={bankForm.upi_id}
                    onChange={(e) => setBankForm({ ...bankForm, upi_id: e.target.value })}
                    placeholder="shop@okhdfcbank"
                    className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border font-mono outline-none"
                  />
                </div>
                {!editingBank && (
                  <div>
                    <label className="block font-semibold text-muted-foreground mb-1">Opening Balance ({getActiveCurrencySymbol()})</label>
                    <input
                      type="number"
                      step="any"
                      value={bankForm.opening_balance}
                      onChange={(e) =>
                        setBankForm({ ...bankForm, opening_balance: Number(e.target.value) || 0 })
                      }
                      className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border font-mono outline-none"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bankForm.is_default}
                  onChange={(e) => setBankForm({ ...bankForm, is_default: e.target.checked })}
                  className="rounded accent-primary"
                />
                <span>Set as Primary / Default Bank Account</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsBankModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  {editingBank ? 'Update Bank' : 'Save Bank Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONTRA TRANSFER MODAL */}
      {transferModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Contra Transfer (Bank ↔ Cash)</h3>
              <button onClick={() => setTransferModalOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTransfer} className="p-6 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">From Account *</label>
                <ModernSelect
                  value={transferForm.from_account_id}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, from_account_id: Number(e.target.value) })
                  }
                  className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.account_id} value={a.account_id}>
                      {a.account_name} ({getActiveCurrencySymbol()}{a.current_balance.toLocaleString(getBaseCurrencyMeta().locale)})
                    </option>
                  ))}
                </ModernSelect>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">To Account *</label>
                <ModernSelect
                  value={transferForm.to_account_id}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, to_account_id: Number(e.target.value) })
                  }
                  className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.account_id} value={a.account_id}>
                      {a.account_name} ({getActiveCurrencySymbol()}{a.current_balance.toLocaleString(getBaseCurrencyMeta().locale)})
                    </option>
                  ))}
                </ModernSelect>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Amount ({getActiveCurrencySymbol()}) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="any"
                    value={transferForm.amount || ''}
                    onChange={(e) =>
                      setTransferForm({ ...transferForm, amount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Date</label>
                  <CalendarDatePicker
                    value={transferForm.transfer_date}
                    onChange={(val) => setTransferForm({ ...transferForm, transfer_date: val })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Description</label>
                <input
                  value={transferForm.description}
                  onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
                  placeholder="Cash withdrawal / deposit notes"
                  className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setTransferModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-sky-600 text-white font-bold"
                >
                  Post Contra Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADJUST BANK BALANCE MODAL */}
      {adjustModalOpen && activeBank && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAdjustModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Adjust Balance — {activeBank.account_name}</h3>
              <button onClick={() => setAdjustModalOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAdjustment} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustForm({ ...adjustForm, direction: 'ADD', reason: 'INTEREST' })}
                  className={`py-2 rounded-lg border font-bold ${
                    adjustForm.direction === 'ADD'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-border'
                  }`}
                >
                  + Increase Balance
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustForm({ ...adjustForm, direction: 'REDUCE', reason: 'CHARGES' })}
                  className={`py-2 rounded-lg border font-bold ${
                    adjustForm.direction === 'REDUCE'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'border-border'
                  }`}
                >
                  - Decrease Balance
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Reason</label>
                  <ModernSelect
                    value={adjustForm.reason}
                    onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value as any })}
                    className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                  >
                    <option value="INTEREST">Bank Interest</option>
                    <option value="CHARGES">Bank Charges / Fee</option>
                    <option value="OPENING_ADJ">Opening Balance Adj.</option>
                    <option value="OTHER">Other Adjustment</option>
                  </ModernSelect>
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Amount ({getActiveCurrencySymbol()}) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="any"
                    value={adjustForm.amount || ''}
                    onChange={(e) =>
                      setAdjustForm({ ...adjustForm, amount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Date</label>
                <CalendarDatePicker
                  value={adjustForm.adj_date}
                  onChange={(val) => setAdjustForm({ ...adjustForm, adj_date: val })}
                />
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Remarks</label>
                <input
                  value={adjustForm.description}
                  onChange={(e) => setAdjustForm({ ...adjustForm, description: e.target.value })}
                  placeholder="Quarterly interest / bank charges"
                  className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold">
                  Save Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BANK ACCOUNT UPI QR MODAL */}
      {upiPreviewBank && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUpiPreviewBank(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl p-6 max-w-sm w-full text-center space-y-4">
            <h3 className="font-bold text-base">{upiPreviewBank.account_name} — UPI QR</h3>
            <UpiQrCode
              upiId={upiPreviewBank.upi_id || ''}
              payeeName={upiPreviewBank.account_name}
              size={200}
              showDetails
            />
            <button
              type="button"
              onClick={() => setUpiPreviewBank(null)}
              className="w-full py-2 rounded-lg bg-secondary font-semibold text-xs"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* SAFE BANK DELETE / ARCHIVE MODAL (With UPI Reassign or Unlink Choice) */}
      {deleteBankTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteBankTarget(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center gap-2 text-rose-500">
                <AlertTriangle className="w-4 h-4" />
                <h3 className="font-bold text-sm text-foreground">
                  Remove Bank Account — {deleteBankTarget.account_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteBankTarget(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-muted-foreground leading-relaxed">
                This will remove <strong className="text-foreground">{deleteBankTarget.account_name}</strong> from active
                Bank Accounts while preserving historical ledger vouchers.
              </p>

              {targetBankLinkedUpiIds.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2.5">
                  <div className="font-semibold text-amber-700 dark:text-amber-300">
                    {targetBankLinkedUpiIds.length} Business UPI{' '}
                    {targetBankLinkedUpiIds.length === 1 ? 'ID is' : 'IDs are'} linked to this bank:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {targetBankLinkedUpiIds.map((u) => (
                      <span
                        key={u.id}
                        className="px-2 py-0.5 rounded bg-background/80 border border-border font-mono text-[11px]"
                      >
                        {u.upi_id}
                      </span>
                    ))}
                  </div>
                  <div>
                    <label className="block font-semibold text-foreground mb-1">
                      What should happen to these UPI IDs?
                    </label>
                    <ModernSelect
                      value={reassignBankId}
                      onChange={(e) => setReassignBankId(e.target.value)}
                      className="bgs-input-curved w-full px-3 py-2 rounded-[7px] bg-background border border-border outline-none"
                    >
                      <option value="">Set as Unlinked (Standalone / Manual Settlement)</option>
                      {bankAccounts
                        .filter((b) => b.account_id !== deleteBankTarget.account_id)
                        .map((b) => (
                          <option key={b.account_id} value={b.account_id}>
                            Reassign to {b.account_name} ({maskAccountNumber(b.account_number)})
                          </option>
                        ))}
                    </ModernSelect>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setDeleteBankTarget(null)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteBank}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold"
                >
                  {targetBankLinkedUpiIds.length > 0 ? 'Apply & Remove Bank' : 'Remove Bank Account'}
                </button>
              </div>
            </div>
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
