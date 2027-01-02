import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Wallet,
  SlidersHorizontal,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
  AlertTriangle,
  Printer,
  ExternalLink,
  XCircle,
  ArrowRightLeft,
  CheckCircle2,
  Edit2,
  Trash2,
  MessageCircle,
  Eye,
} from 'lucide-react';
import { RowActionMenu, RowActionMenuItem } from '../../components/common/RowActionMenu';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import { useBankingStore } from '../../store/banking.store';
import { useUIStore } from '../../store/ui.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { AccountStatementEntry } from '../../types/banking';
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
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type CashSortCol = 'type' | 'ref' | 'party' | 'date' | 'inflow' | 'outflow' | 'balance';

export const CashInHandView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    accounts,
    cashSummary,
    accountStatement,
    statementLoading,
    loadAccounts,
    loadCashSummary,
    loadAccountStatement,
    adjustCash,
    updateCashAdjustment,
    deleteCashAdjustment,
    deleteBankTransactionEntry,
    transferBankToBank,
  } = useBankingStore();
  const { openEditableTransaction } = useUIStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('banking-cash'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const defaultRange = useMemo(() => getPresetDateRange('this_month'), []);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [dateFilter, setDateFilter] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.dateFilter as StandardDatePreset) || 'this_month'
  );
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : defaultRange.startDate)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : defaultRange.endDate)
  );
  const [flowFilter, setFlowFilter] = useState<'ALL' | 'IN' | 'OUT'>(() => {
    const ff = initialSnapFilters?.flowFilter;
    return ff === 'IN' || ff === 'OUT' ? ff : 'ALL';
  });

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'banking-cash',
    filters: { searchQuery, dateFilter, startDate, endDate, flowFilter },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (f.flowFilter === 'ALL' || f.flowFilter === 'IN' || f.flowFilter === 'OUT') {
        setFlowFilter(f.flowFilter);
      }
    },
  });

  const [isAdjustOpen, setIsAdjustOpen] = useState(false);
  const [editingAdjId, setEditingAdjId] = useState<number | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    adj_type: 19 as 19 | 20,
    amount: 0,
    adj_date: toLocalYMD(new Date()),
    description: '',
  });

  const [isContraOpen, setIsContraOpen] = useState(false);
  const [contraForm, setContraForm] = useState({
    from_account_id: 1,
    to_account_id: 2,
    amount: 0,
    transfer_date: toLocalYMD(new Date()),
    reference_number: '',
    description: '',
  });

  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [visibleCashCount, setVisibleCashCount] = useState(100);
  const [loadingMore, setLoadingMore] = useState(false);
  const cashTableScrollRef = useRef<HTMLDivElement>(null);
  const showStatementLoader = useDeferredLoading(statementLoading, 120);

  useOverlayFocusRestore(
    Boolean(isAdjustOpen || isContraOpen || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(isAdjustOpen, () => setIsAdjustOpen(false));
  useEscapeKeyDismiss(isContraOpen, () => setIsContraOpen(false));

  useEffect(() => {
    setVisibleCashCount(100);
    loadAccounts();
    loadCashSummary({ startDate, endDate });
    loadAccountStatement(1, { startDate, endDate });
  }, [loadAccounts, loadCashSummary, loadAccountStatement, startDate, endDate]);

  useEffect(() => {
    const onChanged = () => {
      loadCashSummary({ startDate, endDate });
      loadAccountStatement(1, { startDate, endDate });
    };
    window.addEventListener('bgs:data-changed', onChanged);
    return () => window.removeEventListener('bgs:data-changed', onChanged);
  }, [loadCashSummary, loadAccountStatement, startDate, endDate]);

  const isCashStatementLoaded = accountStatement?.account.account_id === 1;
  const cashBalance = cashSummary?.cashInHandBalance ?? (isCashStatementLoaded ? accountStatement.closingBalance : 0);
  const totalInflow =
    cashSummary != null
      ? Number(
          (
            (cashSummary.totalCashSalesAndPos || 0) +
            (cashSummary.totalCashPaymentIn || 0) +
            (cashSummary.totalCashAdjustmentsIn || 0)
          ).toFixed(2)
        )
      : isCashStatementLoaded
        ? accountStatement.totalDeposits
        : 0;
  const totalOutflow =
    cashSummary != null
      ? Number(
          (
            (cashSummary.totalCashPurchasesAndExpenses || 0) +
            (cashSummary.totalCashPaymentOut || 0) +
            (cashSummary.totalCashAdjustmentsOut || 0)
          ).toFixed(2)
        )
      : isCashStatementLoaded
        ? accountStatement.totalWithdrawals
        : 0;
  const netCashFlow = totalInflow - totalOutflow;

  const periodStats = useMemo(() => {
    const entries = isCashStatementLoaded ? accountStatement.entries : [];
    const inCount =
      cashSummary?.inflowCount != null
        ? cashSummary.inflowCount
        : entries.filter((e) => e.deposit_amount > 0).length;
    const outCount =
      cashSummary?.outflowCount != null
        ? cashSummary.outflowCount
        : entries.filter((e) => e.withdrawal_amount > 0).length;
    const totalCount =
      cashSummary?.totalEntryCount != null ? cashSummary.totalEntryCount : entries.length;
    const periodOpeningBalance =
      cashSummary?.periodOpeningBalance != null
        ? Number(cashSummary.periodOpeningBalance.toFixed(2))
        : Number((cashSummary?.openingCash ?? accountStatement?.openingBalance ?? cashBalance).toFixed(2));
    return {
      totalCount,
      inCount,
      outCount,
      periodOpeningBalance,
    };
  }, [isCashStatementLoaded, accountStatement, cashSummary, cashBalance]);

  const filteredEntries = useMemo(() => {
    const raw = isCashStatementLoaded ? accountStatement.entries : [];
    const q = searchQuery.trim().toLowerCase();
    return raw.filter((e) => {
      if (flowFilter === 'IN' && e.deposit_amount <= 0) return false;
      if (flowFilter === 'OUT' && e.withdrawal_amount <= 0) return false;
      if (!q) return true;
      return (
        e.type_label.toLowerCase().includes(q) ||
        e.ref_number.toLowerCase().includes(q) ||
        e.party_or_desc.toLowerCase().includes(q)
      );
    });
  }, [isCashStatementLoaded, accountStatement, flowFilter, searchQuery]);

  const { sortState, toggleSort, sortedItems } = useTableSort<AccountStatementEntry, CashSortCol>(
    filteredEntries,
    {
      type: (r) => r.type_label,
      ref: (r) => r.ref_number,
      party: (r) => r.party_or_desc,
      date: (r) => r.entry_date,
      inflow: (r) => r.deposit_amount,
      outflow: (r) => r.withdrawal_amount,
      balance: (r) => r.running_balance,
    }
  );

  const handleAdjustCashSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = editingAdjId
      ? await updateCashAdjustment(editingAdjId, adjustForm)
      : await adjustCash(adjustForm);
    if (ok) {
      setIsAdjustOpen(false);
      setEditingAdjId(null);
      await Promise.all([loadCashSummary({ startDate, endDate }), loadAccountStatement(1, { startDate, endDate })]);
    }
  };

  const openEditAdjustment = (entry: AccountStatementEntry) => {
    if (!entry.adj_id) return;
    setEditingAdjId(entry.adj_id);
    setAdjustForm({
      adj_type: (entry.adj_type === 20 || entry.withdrawal_amount > 0 ? 20 : 19) as 19 | 20,
      amount: entry.deposit_amount > 0 ? entry.deposit_amount : entry.withdrawal_amount,
      adj_date: entry.entry_date || toLocalYMD(new Date()),
      description: entry.party_or_desc || '',
    });
    setIsAdjustOpen(true);
  };

  const handlePrintEntryVoucher = async (entry: AccountStatementEntry) => {
    const isIn = entry.deposit_amount > 0;
    const amt = isIn ? entry.deposit_amount : entry.withdrawal_amount;
    if (entry.txn_id && (entry.txn_type === 1 || entry.txn_type === 101 || entry.txn_type === 21)) {
      const txn = await window.api.getSalesTransaction(entry.txn_id);
      if (txn) {
        setPrintTarget({ kind: 'sale', transaction: txn });
        return;
      }
    }
    if (entry.txn_id && (entry.txn_type === 2 || entry.txn_type === 23)) {
      const txn = await window.api.getPurchaseTransaction(entry.txn_id);
      if (txn) {
        setPrintTarget({ kind: 'purchase', transaction: txn });
        return;
      }
    }
    setPrintTarget({
      kind: 'report',
      report: {
        title: entry.adj_id ? 'CASH ADJUSTMENT VOUCHER' : `CASH ${isIn ? 'RECEIPT' : 'PAYMENT'} VOUCHER`,
        subtitle: `Voucher Ref: ${entry.ref_number} • ${entry.type_label}`,
        dateRange: entry.entry_date,
        summaryCards: [
          { label: 'Voucher Ref #', value: entry.ref_number },
          { label: 'Entry Date', value: entry.entry_date },
          {
            label: isIn ? 'Cash In (+)' : 'Cash Out (-)',
            value: `${getActiveCurrencySymbol()}${amt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Drawer Balance After',
            value: `${getActiveCurrencySymbol()}${entry.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
        ],
        columns: [
          { key: 'date', label: 'Date', isMono: true },
          { key: 'ref', label: 'Voucher Ref', isMono: true },
          { key: 'type', label: 'Voucher Type' },
          { key: 'desc', label: 'Party / Narration / Reason' },
          { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: [
          {
            date: entry.entry_date,
            ref: entry.ref_number,
            type: entry.type_label,
            desc: entry.party_or_desc,
            amount: `${isIn ? '+' : '-'}${getActiveCurrencySymbol()}${amt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
        ],
      },
    });
  };

  const handleShareEntryWhatsApp = (entry: AccountStatementEntry) => {
    const isIn = entry.deposit_amount > 0;
    const amt = isIn ? entry.deposit_amount : entry.withdrawal_amount;
    openWhatsAppShare({
      documentType: entry.txn_type === 1 || entry.txn_type === 101 ? 'SALE_INVOICE' : 'ACCOUNTING_VOUCHER',
      title: `${entry.type_label} — ${entry.ref_number}`,
      refNumber: entry.ref_number,
      date: entry.entry_date,
      amount: amt,
      defaultPartyName: entry.party_or_desc,
      defaultMessage: `${entry.type_label} (${entry.ref_number})\nDate: ${entry.entry_date}\nAmount: ${isIn ? '+' : '-'}${getActiveCurrencySymbol()}${amt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\nDetails: ${entry.party_or_desc}`,
    });
  };

  const handleDeleteEntry = async (entry: AccountStatementEntry) => {
    if (entry.adj_id) {
      if (!window.confirm(`Delete Cash Adjustment ${entry.ref_number} (${getActiveCurrencySymbol()}${(entry.deposit_amount || entry.withdrawal_amount).toLocaleString(getBaseCurrencyMeta().locale)})?`)) {
        return;
      }
      await deleteCashAdjustment(entry.adj_id);
      await Promise.all([loadCashSummary({ startDate, endDate }), loadAccountStatement(1, { startDate, endDate })]);
      return;
    }

    if (!entry.txn_id) return;
    if (!window.confirm(`Delete / Cancel ${entry.type_label} "${entry.ref_number}"? This updates Cash in Hand immediately.`)) {
      return;
    }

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

    if (ok) {
      await Promise.all([loadAccounts(), loadCashSummary({ startDate, endDate }), loadAccountStatement(1, { startDate, endDate })]);
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
    }
  };

  const buildRowActions = (entry: AccountStatementEntry): RowActionMenuItem[] => {
    if (entry.adj_id) {
      return [
        {
          id: 'edit-adj',
          label: 'Edit Adjustment',
          icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
          onClick: () => openEditAdjustment(entry),
        },
        {
          id: 'wa-share',
          label: 'Share on WhatsApp',
          icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
          variant: 'success',
          onClick: () => handleShareEntryWhatsApp(entry),
        },
        {
          id: 'delete-adj',
          label: 'Delete Adjustment',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          variant: 'danger',
          dividerBefore: true,
          onClick: () => void handleDeleteEntry(entry),
        },
      ];
    }

    return [
      {
        id: 'view-edit',
        label: 'View / Edit Voucher',
        icon: <Eye className="w-3.5 h-3.5 text-indigo-500" />,
        hidden: !(entry.txn_id && entry.txn_type),
        onClick: () => openEditableTransaction(entry.txn_id!, entry.txn_type!),
      },
      {
        id: 'wa-share',
        label: 'Share on WhatsApp',
        icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
        variant: 'success',
        onClick: () => handleShareEntryWhatsApp(entry),
      },
      {
        id: 'delete-txn',
        label: 'Delete Transaction',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        variant: 'danger',
        dividerBefore: true,
        hidden: !entry.txn_id,
        onClick: () => void handleDeleteEntry(entry),
      },
    ];
  };

  const handleSaveContra = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await transferBankToBank(contraForm);
    if (ok) {
      setIsContraOpen(false);
      await loadAccountStatement(1, { startDate, endDate });
    }
  };

  const handleExportExcel = () => {
    exportReportToExcel(`Cash_In_Hand_Ledger_${startDate}_${endDate}`, [
      {
        name: 'Cash In Hand',
        data: sortedItems.map((r) => ({
          Date: r.entry_date,
          Type: r.type_label,
          'Reference ID': r.ref_number,
          'Party / Description': r.party_or_desc,
          [`Cash In (+${getActiveCurrencySymbol()})`]: r.deposit_amount,
          [`Cash Out (-${getActiveCurrencySymbol()})`]: r.withdrawal_amount,
          [`Running Balance (${getActiveCurrencySymbol()})`]: r.running_balance,
        })),
      },
    ]);
  };

  const handlePrint = () => {
    setPrintTarget({
      kind: 'report',
      report: {
        title: 'CASH IN HAND — DAILY DRAWER REGISTER',
        dateRange: `${startDate} to ${endDate}`,
        summaryCards: [
          {
            label: 'Current Drawer Balance',
            value: `${getActiveCurrencySymbol()}${cashBalance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Cash Inflow (Period)',
            value: `${getActiveCurrencySymbol()}${totalInflow.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Cash Outflow (Period)',
            value: `${getActiveCurrencySymbol()}${totalOutflow.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Net Cash Flow',
            value: `${getActiveCurrencySymbol()}${netCashFlow.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
        ],
        columns: [
          { key: 'date', label: 'Date', isMono: true },
          { key: 'type', label: 'Type' },
          { key: 'ref', label: 'Reference ID', isMono: true },
          { key: 'party', label: 'Party / Description' },
          { key: 'amount', label: `Cash Flow (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'balance', label: `Running Bal (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: sortedItems.map((r) => ({
          date: r.entry_date,
          type: r.type_label,
          ref: r.ref_number,
          party: r.party_or_desc,
          amount:
            r.deposit_amount > 0
              ? `+${getActiveCurrencySymbol()}${r.deposit_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`
              : `-${getActiveCurrencySymbol()}${r.withdrawal_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          balance: `${getActiveCurrencySymbol()}${r.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
        })),
      },
    });
  };

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<Wallet className="w-5 h-5" />}
        iconClassName="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
        title="Cash In Hand"
        subtitle="Physical cash register inflows from Cash & POS sales, customer receipts, expenses, bank deposits & adjustments"
        badge={
          cashBalance >= 0 ? (
            <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              Drawer Reconciled
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-rose-500/10 text-rose-500 border border-rose-500/25 inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              Negative Drawer Balance
            </span>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const firstBank = accounts.find((a) => a.account_id > 1)?.account_id || 2;
                setContraForm({
                  from_account_id: 1,
                  to_account_id: firstBank,
                  amount: 0,
                  transfer_date: toLocalYMD(new Date()),
                  reference_number: '',
                  description: 'Cash deposited to Bank',
                });
                setIsContraOpen(true);
              }}
              className="h-9 px-3.5 rounded-lg border border-border bg-secondary/80 hover:bg-secondary text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-primary" />
              <span>Deposit Cash to Bank</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingAdjId(null);
                setAdjustForm({
                  adj_type: 19,
                  amount: 0,
                  adj_date: toLocalYMD(new Date()),
                  description: '',
                });
                setIsAdjustOpen(true);
              }}
              className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Adjust Cash</span>
            </button>
          </div>
        }
      />

      {/* 4 Clean Reconciled KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`p-4 rounded-xl border bg-card shadow-xs ${
            cashBalance >= 0 ? 'border-emerald-500/25' : 'border-rose-500/35'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Current Drawer Balance</span>
            <Wallet className={`w-4 h-4 ${cashBalance >= 0 ? 'text-emerald-500' : 'text-rose-500'}`} />
          </div>
          <div
            className={`text-[22px] font-bold tracking-tight tabular-nums mt-1.5 ${
              cashBalance >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
            }`}
          >
            {getActiveCurrencySymbol()}{cashBalance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11.5px] text-muted-foreground mt-1 tabular-nums">
            Account Opening: {getActiveCurrencySymbol()}{(accountStatement?.openingBalance ?? 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Cash Inflow (Period)</span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-emerald-600 dark:text-emerald-400">
            +{getActiveCurrencySymbol()}{totalInflow.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11.5px] text-muted-foreground mt-1 tabular-nums">
            {periodStats.inCount} cash inflow {periodStats.inCount === 1 ? 'entry' : 'entries'}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Cash Outflow (Period)</span>
            <ArrowUpRight className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-rose-500">
            -{getActiveCurrencySymbol()}{totalOutflow.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1">
            {periodStats.outCount} cash outflow {periodStats.outCount === 1 ? 'entry' : 'entries'}
          </div>
        </div>

        <div className="p-4 rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Net Period Change</span>
            <TrendingUp className="w-4 h-4 text-blue-500" />
          </div>
          <div
            className={`text-2xl font-black font-mono mt-1.5 ${
              netCashFlow >= 0 ? 'text-blue-600 dark:text-blue-400' : 'text-rose-500'
            }`}
          >
            {netCashFlow >= 0 ? '+' : ''}{getActiveCurrencySymbol()}{netCashFlow.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1 font-mono">
            Period Opening: {getActiveCurrencySymbol()}{periodStats.periodOpeningBalance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Live Accounting Formula Breakdown Strip */}
      {cashSummary && (
        <div className="bg-card/70 border border-border/70 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-bold text-foreground uppercase tracking-wider text-[10px]">
              Cash Reconciliation:
            </span>
            <span className="text-muted-foreground">
              Period Opening:{' '}
              <strong className="font-mono text-foreground">
                {getActiveCurrencySymbol()}{periodStats.periodOpeningBalance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              + Cash Sales/POS:{' '}
              <strong className="font-mono">
                {getActiveCurrencySymbol()}{(cashSummary.totalCashSalesAndPos || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              + Cash Payment-In:{' '}
              <strong className="font-mono">
                {getActiveCurrencySymbol()}{(cashSummary.totalCashPaymentIn || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              + Cash Adj(+):{' '}
              <strong className="font-mono">
                {getActiveCurrencySymbol()}{(cashSummary.totalCashAdjustmentsIn || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
            <span className="text-rose-500">
              − Purchases/Exp:{' '}
              <strong className="font-mono">
                {getActiveCurrencySymbol()}{(cashSummary.totalCashPurchasesAndExpenses || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
            <span className="text-rose-500">
              − Payment-Out:{' '}
              <strong className="font-mono">
                {getActiveCurrencySymbol()}{(cashSummary.totalCashPaymentOut || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
            <span className="text-rose-500">
              − Cash Adj(-):{' '}
              <strong className="font-mono">
                {getActiveCurrencySymbol()}{(cashSummary.totalCashAdjustmentsOut || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </strong>
            </span>
          </div>
          <span className="font-mono font-black text-xs text-foreground">
            = {getActiveCurrencySymbol()}{(periodStats.periodOpeningBalance + netCashFlow).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </span>
        </div>
      )}

      {/* Unified Filter Bar + Flow Pills */}
      <TransactionFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search cash entries, invoice #, party..."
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
            module: 'CASH_IN_HAND',
            title: 'Cash-in-Hand Register Analytics',
            sourceRoute: 'banking-cash',
            sourceLabel: 'Cash in Hand',
            dateFrom: startDate,
            dateTo: endDate,
          })
        }
        analyticsTitle="Open Cash Flow Analytics"
        onExportClick={handleExportExcel}
        exportTitle="Export Cash Ledger (.xlsx)"
        onPrintClick={handlePrint}
        printTitle="Print Cash Register"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            {(
              [
                ['ALL', `All Entries (${periodStats.totalCount})`],
                ['IN', `Cash In (${periodStats.inCount})`],
                ['OUT', `Cash Out (${periodStats.outCount})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFlowFilter(id)}
                className={`px-3 py-1 rounded-lg font-medium transition-all ${
                  flowFilter === id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground">
            Showing <span className="font-semibold text-foreground">{sortedItems.length}</span> of{' '}
            {periodStats.totalCount} register {periodStats.totalCount === 1 ? 'entry' : 'entries'}
          </span>
        </div>
      </TransactionFilterBar>

      {/* Cash Register Table */}
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <TopProgressBar active={showStatementLoader} />
        <div
          ref={cashTableScrollRef}
          className="overflow-x-auto max-h-[68vh] overflow-y-auto"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollHeight - el.scrollTop - el.clientHeight >= 600) return;
            if (sortedItems.length > visibleCashCount) {
              setVisibleCashCount((c) => Math.min(sortedItems.length, c + 100));
            } else if (isCashStatementLoaded && accountStatement.hasMore && !loadingMore) {
              setLoadingMore(true);
              void loadAccountStatement(1, {
                startDate,
                endDate,
                limit: 200,
                offset: accountStatement.entries.length,
                append: true,
              }).finally(() => setLoadingMore(false));
            }
          }}
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/60 text-muted-foreground border-b border-border uppercase text-[10.5px] font-semibold">
              <tr>
                <SortableTh label="Type" sortKey="type" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Reference ID" sortKey="ref" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Party / Description" sortKey="party" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label={`Cash In (+${getActiveCurrencySymbol()})`} sortKey="inflow" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Cash Out (-${getActiveCurrencySymbol()})`} sortKey="outflow" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Running Balance (${getActiveCurrencySymbol()})`} sortKey="balance" sortState={sortState} onSort={toggleSort} align="right" />
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            {showStatementLoader && sortedItems.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="p-0">
                    <TableSkeleton rows={6} cols={7} label="Loading cash register..." />
                  </td>
                </tr>
              </tbody>
            ) : sortedItems.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground space-y-2.5">
                    <div>No physical cash drawer entries found for this date range.</div>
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
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : (
              <VirtualTableBody
                items={sortedItems}
                rowHeight={48}
                colCount={8}
                containerRef={cashTableScrollRef}
                resetKey={`${dateFilter}:${startDate}:${endDate}:${flowFilter}:${searchQuery}`}
                hasMore={Boolean(isCashStatementLoaded && accountStatement.hasMore)}
                isLoadingMore={loadingMore}
                onLoadMore={() => {
                  if (!isCashStatementLoaded || loadingMore || !accountStatement.hasMore) return;
                  setLoadingMore(true);
                  void loadAccountStatement(1, {
                    startDate,
                    endDate,
                    limit: 200,
                    offset: accountStatement.entries.length,
                    append: true,
                  }).finally(() => setLoadingMore(false));
                }}
                renderRow={(entry) => {
                  const isIn = entry.deposit_amount > 0;
                  return (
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
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${
                            isIn
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                          }`}
                        >
                          {entry.type_label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-foreground">{entry.ref_number}</td>
                      <td className="py-2.5 px-3 text-foreground">{entry.party_or_desc}</td>
                      <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap">{entry.entry_date}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {entry.deposit_amount > 0
                          ? `+${getActiveCurrencySymbol()}${entry.deposit_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-500">
                        {entry.withdrawal_amount > 0
                          ? `-${getActiveCurrencySymbol()}${entry.withdrawal_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`
                          : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-bold ${
                          entry.running_balance >= 0 ? 'text-foreground' : 'text-rose-500'
                        }`}
                      >
                        {getActiveCurrencySymbol()}{entry.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td
                        className="py-2.5 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title={entry.adj_id ? 'Print Cash Voucher' : 'Print Voucher'}
                            aria-label={entry.adj_id ? 'Print Cash Voucher' : 'Print Voucher'}
                            onClick={() => void handlePrintEntryVoucher(entry)}
                            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <RowActionMenu
                            title="Cash Entry Actions"
                            items={buildRowActions(entry)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                }}
              />
            )}
          </table>
        </div>
        {isCashStatementLoaded && accountStatement.hasMore ? (
          <div className="px-4 py-2 border-t border-border bg-secondary/10 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>
              Loaded {accountStatement.entries.length.toLocaleString()} entries — auto-loads more as you scroll
            </span>
            {loadingMore && <span className="text-primary font-medium">Loading more...</span>}
          </div>
        ) : sortedItems.length > 0 ? (
          <div className="px-4 py-1.5 text-center text-[10.5px] text-muted-foreground/80 border-t border-border/40 tabular-nums">
            All {sortedItems.length.toLocaleString()} entries loaded
          </div>
        ) : null}
      </div>

      {/* ADJUST CASH MODAL */}
      {isAdjustOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsAdjustOpen(false);
              setEditingAdjId(null);
            }
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">
                {editingAdjId ? `Edit Cash Adjustment CADJ-${String(editingAdjId).padStart(4, '0')}` : 'Adjust Cash Drawer'}
              </h3>
              <button
                onClick={() => {
                  setIsAdjustOpen(false);
                  setEditingAdjId(null);
                }}
                className="text-muted-foreground"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdjustCashSubmit} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAdjustForm({ ...adjustForm, adj_type: 19 })}
                  className={`py-2.5 px-3 rounded-lg border font-bold transition ${
                    adjustForm.adj_type === 19
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-border hover:bg-secondary'
                  }`}
                >
                  + Add Cash
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustForm({ ...adjustForm, adj_type: 20 })}
                  className={`py-2.5 px-3 rounded-lg border font-bold transition ${
                    adjustForm.adj_type === 20
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'border-border hover:bg-secondary'
                  }`}
                >
                  - Reduce Cash
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Date</label>
                  <CalendarDatePicker
                    value={adjustForm.adj_date}
                    onChange={(val) => setAdjustForm({ ...adjustForm, adj_date: val })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Description / Remarks</label>
                <input
                  value={adjustForm.description}
                  onChange={(e) => setAdjustForm({ ...adjustForm, description: e.target.value })}
                  placeholder="Opening cash / owner drawings / petty cash"
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsAdjustOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  {editingAdjId ? 'Update Cash Adjustment' : 'Save Cash Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DEPOSIT CASH TO BANK CONTRA MODAL */}
      {isContraOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsContraOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Deposit Cash into Bank</h3>
              <button onClick={() => setIsContraOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveContra} className="p-6 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Destination Bank *</label>
                <ModernSelect
                  value={contraForm.to_account_id}
                  onChange={(e) =>
                    setContraForm({ ...contraForm, to_account_id: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                >
                  {accounts
                    .filter((a) => a.account_id > 1)
                    .map((a) => (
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
                    value={contraForm.amount || ''}
                    onChange={(e) =>
                      setContraForm({ ...contraForm, amount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Date</label>
                  <CalendarDatePicker
                    value={contraForm.transfer_date}
                    onChange={(val) => setContraForm({ ...contraForm, transfer_date: val })}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsContraOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  Deposit Cash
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
