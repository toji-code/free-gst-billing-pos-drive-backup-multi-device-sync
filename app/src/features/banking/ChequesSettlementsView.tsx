import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Plus,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Edit2,
  Trash2,
  Printer,
  MessageCircle,
  Landmark,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { useBankingStore } from '../../store/banking.store';
import { usePartyStore } from '../../store/party.store';
import { useUIStore } from '../../store/ui.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import {
  CHEQUE_STATUS_BOUNCED,
  CHEQUE_STATUS_CLEARED,
  CHEQUE_STATUS_DEPOSITED,
  CHEQUE_STATUS_PENDING,
  ChequeRecord,
} from '../../types/banking';
import { PrintPreviewTarget } from '../../types/print';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import {
  getPresetDateRange,
  StandardDatePreset,
  TransactionFilterBar,
} from '../../components/common/TransactionFilterBar';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { exportReportToExcel } from '../../utils/export-utils';
import { toLocalYMD } from '../../utils/date';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type ChequeSortCol = 'number' | 'direction' | 'party' | 'bank' | 'date' | 'amount' | 'status';

export const ChequesSettlementsView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    accounts,
    cheques,
    loadAccounts,
    loadCheques,
    createCheque,
    updateChequeEntry,
    deleteChequeEntry,
    updateChequeStatus,
  } = useBankingStore();
  const { parties, loadParties } = usePartyStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('banking-cheques'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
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

  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'INWARD' | 'OUTWARD'>(() => {
    const df = initialSnapFilters?.directionFilter;
    return df === 'INWARD' || df === 'OUTWARD' ? df : 'ALL';
  });
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLEARED' | 'BOUNCED'>(() => {
    const sf = initialSnapFilters?.statusFilter;
    return sf === 'OPEN' || sf === 'CLEARED' || sf === 'BOUNCED' ? sf : 'ALL';
  });

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'banking-cheques',
    filters: { searchQuery, dateFilter, startDate, endDate, directionFilter, statusFilter },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (f.directionFilter === 'ALL' || f.directionFilter === 'INWARD' || f.directionFilter === 'OUTWARD') {
        setDirectionFilter(f.directionFilter);
      }
      if (f.statusFilter === 'ALL' || f.statusFilter === 'OPEN' || f.statusFilter === 'CLEARED' || f.statusFilter === 'BOUNCED') {
        setStatusFilter(f.statusFilter);
      }
    },
  });

  const [isNewChequeOpen, setIsNewChequeOpen] = useState(false);
  const [editingChequeId, setEditingChequeId] = useState<number | null>(null);
  const [newChequeForm, setNewChequeForm] = useState({
    cheque_number: '',
    cheque_date: toLocalYMD(new Date()),
    direction: 'INWARD' as 'INWARD' | 'OUTWARD',
    amount: 0,
    party_id: 0,
    bank_name: '',
    target_bank_id: 2,
  });

  const [clearModalCheque, setClearModalCheque] = useState<ChequeRecord | null>(null);
  const [clearForm, setClearForm] = useState({
    target_bank_id: 2,
    cleared_date: toLocalYMD(new Date()),
  });

  const [bounceModalCheque, setBounceModalCheque] = useState<ChequeRecord | null>(null);
  const [bounceReason, setBounceReason] = useState('Insufficient Funds');

  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  useOverlayFocusRestore(
    Boolean(isNewChequeOpen || clearModalCheque || bounceModalCheque || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(isNewChequeOpen, () => setIsNewChequeOpen(false));
  useEscapeKeyDismiss(Boolean(clearModalCheque), () => setClearModalCheque(null));
  useEscapeKeyDismiss(Boolean(bounceModalCheque), () => setBounceModalCheque(null));

  useEffect(() => {
    loadAccounts();
    loadCheques();
    loadParties();
  }, [loadAccounts, loadCheques, loadParties]);

  useEffect(() => {
    const onChanged = () => {
      loadCheques();
      loadAccounts();
    };
    window.addEventListener('bgs:data-changed', onChanged);
    return () => window.removeEventListener('bgs:data-changed', onChanged);
  }, [loadCheques, loadAccounts]);

  const bankAccountsOnly = useMemo(
    () => accounts.filter((a) => a.account_id > 1 && a.account_type !== 'CASH'),
    [accounts]
  );

  // KPI Metrics
  const stats = useMemo(() => {
    let openInCount = 0;
    let openInAmt = 0;
    let openOutCount = 0;
    let openOutAmt = 0;
    let clearedCount = 0;
    let clearedAmt = 0;
    let bouncedCount = 0;
    let bouncedAmt = 0;

    for (const c of cheques) {
      if (c.status === CHEQUE_STATUS_PENDING || c.status === CHEQUE_STATUS_DEPOSITED) {
        if (c.direction === 'INWARD') {
          openInCount++;
          openInAmt += c.amount;
        } else {
          openOutCount++;
          openOutAmt += c.amount;
        }
      } else if (c.status === CHEQUE_STATUS_CLEARED) {
        const eff = (c.cleared_date || c.cheque_date || '').slice(0, 10);
        if ((!startDate || eff >= startDate) && (!endDate || eff <= endDate)) {
          clearedCount++;
          clearedAmt += c.amount;
        }
      } else if (c.status === CHEQUE_STATUS_BOUNCED) {
        bouncedCount++;
        bouncedAmt += c.amount;
      }
    }

    return {
      openInCount,
      openInAmt,
      openOutCount,
      openOutAmt,
      clearedCount,
      clearedAmt,
      bouncedCount,
      bouncedAmt,
    };
  }, [cheques, startDate, endDate]);

  const filteredCheques = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cheques.filter((c) => {
      if (directionFilter !== 'ALL' && c.direction !== directionFilter) return false;
      if (statusFilter === 'OPEN' && c.status !== CHEQUE_STATUS_PENDING && c.status !== CHEQUE_STATUS_DEPOSITED) {
        return false;
      }
      if (statusFilter === 'CLEARED' && c.status !== CHEQUE_STATUS_CLEARED) return false;
      if (statusFilter === 'BOUNCED' && c.status !== CHEQUE_STATUS_BOUNCED) return false;

      const d = (c.cheque_date || '').slice(0, 10);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;

      if (!q) return true;
      return (
        c.cheque_number.toLowerCase().includes(q) ||
        (c.party_name || '').toLowerCase().includes(q) ||
        (c.bank_name || '').toLowerCase().includes(q)
      );
    });
  }, [cheques, directionFilter, statusFilter, startDate, endDate, searchQuery]);

  const { sortState, toggleSort, sortedItems } = useTableSort<ChequeRecord, ChequeSortCol>(
    filteredCheques,
    {
      number: (c) => c.cheque_number,
      direction: (c) => c.direction,
      party: (c) => c.party_name || '',
      bank: (c) => c.bank_name || '',
      date: (c) => c.cheque_date,
      amount: (c) => c.amount,
      status: (c) => c.status,
    }
  );

  const handleCreateCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      cheque_number: newChequeForm.cheque_number,
      cheque_date: newChequeForm.cheque_date,
      direction: newChequeForm.direction,
      amount: newChequeForm.amount,
      party_id: newChequeForm.party_id || null,
      bank_name: newChequeForm.bank_name,
      target_bank_id: newChequeForm.target_bank_id || null,
    };
    const ok = editingChequeId
      ? await updateChequeEntry(editingChequeId, payload)
      : await createCheque(payload);
    if (ok) {
      setIsNewChequeOpen(false);
      setEditingChequeId(null);
    }
  };

  const openEditCheque = (c: ChequeRecord) => {
    setEditingChequeId(c.cheque_id);
    setNewChequeForm({
      cheque_number: c.cheque_number,
      cheque_date: c.cheque_date,
      direction: c.direction,
      amount: c.amount,
      party_id: c.party_id || 0,
      bank_name: c.bank_name || '',
      target_bank_id: c.target_bank_id || bankAccountsOnly[0]?.account_id || 2,
    });
    setIsNewChequeOpen(true);
  };

  const handlePrintChequeSlip = (c: ChequeRecord) => {
    setPrintTarget({
      kind: 'report',
      report: {
        title: `CHEQUE SETTLEMENT SLIP — #${c.cheque_number}`,
        subtitle: `${c.direction === 'INWARD' ? 'Inward Cheque Received' : 'Outward Cheque Issued'} • ${c.party_name || 'Counterparty'}`,
        dateRange: c.cheque_date,
        summaryCards: [
          { label: 'Cheque Number', value: c.cheque_number },
          { label: 'Cheque Date', value: c.cheque_date },
          { label: 'Amount', value: `${getActiveCurrencySymbol()}${c.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` },
          {
            label: 'Status',
            value:
              c.status === 3 ? 'CLEARED' : c.status === 4 ? 'BOUNCED' : c.status === 2 ? 'DEPOSITED' : 'OPEN',
          },
        ],
        columns: [
          { key: 'number', label: 'Cheque #', isMono: true },
          { key: 'direction', label: 'Direction' },
          { key: 'party', label: 'Party' },
          { key: 'bank', label: 'Bank / Target Account' },
          { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: [
          {
            number: c.cheque_number,
            direction: c.direction,
            party: c.party_name || '—',
            bank: c.bank_name || c.target_bank_name || '—',
            amount: `${getActiveCurrencySymbol()}${c.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
        ],
      },
    });
  };

  const handleConfirmClear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clearModalCheque) return;
    await updateChequeStatus({
      cheque_id: clearModalCheque.cheque_id,
      new_status: CHEQUE_STATUS_CLEARED,
      target_bank_id: clearForm.target_bank_id,
      cleared_date: clearForm.cleared_date,
    });
    setClearModalCheque(null);
  };

  const handleConfirmBounce = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bounceModalCheque) return;
    await updateChequeStatus({
      cheque_id: bounceModalCheque.cheque_id,
      new_status: CHEQUE_STATUS_BOUNCED,
      bounce_reason: bounceReason,
    });
    setBounceModalCheque(null);
  };

  const handleExportExcel = () => {
    exportReportToExcel(`Cheques_Register_${startDate}_${endDate}`, [
      {
        name: 'Cheques & PDC',
        data: sortedItems.map((c) => ({
          'Cheque No': c.cheque_number,
          Direction: c.direction,
          'Party Name': c.party_name || '—',
          'Bank & Branch': c.bank_name || '—',
          'Cheque Date': c.cheque_date,
          [`Amount (${getActiveCurrencySymbol()})`]: c.amount,
          Status:
            c.status === 3
              ? 'CLEARED'
              : c.status === 4
                ? 'BOUNCED'
                : c.status === 2
                  ? 'DEPOSITED'
                  : 'OPEN',
        })),
      },
    ]);
  };

  const handlePrint = () => {
    setPrintTarget({
      kind: 'report',
      report: {
        title: 'CHEQUES & POST-DATED SETTLEMENTS REGISTER',
        dateRange: `${startDate} to ${endDate}`,
        summaryCards: [
          {
            label: 'Open Inward',
            value: `${stats.openInCount} (${getActiveCurrencySymbol()}${stats.openInAmt.toLocaleString(getBaseCurrencyMeta().locale)})`,
          },
          {
            label: 'Open Outward',
            value: `${stats.openOutCount} (${getActiveCurrencySymbol()}${stats.openOutAmt.toLocaleString(getBaseCurrencyMeta().locale)})`,
          },
          {
            label: 'Cleared (Period)',
            value: `${stats.clearedCount} (${getActiveCurrencySymbol()}${stats.clearedAmt.toLocaleString(getBaseCurrencyMeta().locale)})`,
          },
          {
            label: 'Bounced',
            value: `${stats.bouncedCount} (${getActiveCurrencySymbol()}${stats.bouncedAmt.toLocaleString(getBaseCurrencyMeta().locale)})`,
          },
        ],
        columns: [
          { key: 'number', label: 'Cheque #', isMono: true },
          { key: 'direction', label: 'Direction' },
          { key: 'party', label: 'Party Name' },
          { key: 'bank', label: 'Bank' },
          { key: 'date', label: 'PDC Date', isMono: true },
          { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'status', label: 'Status' },
        ],
        rows: sortedItems.map((c) => ({
          number: c.cheque_number,
          direction: c.direction,
          party: c.party_name || '—',
          bank: c.bank_name || '—',
          date: c.cheque_date,
          amount: `${getActiveCurrencySymbol()}${c.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          status:
            c.status === 3 ? 'CLEARED' : c.status === 4 ? 'BOUNCED' : c.status === 2 ? 'DEPOSITED' : 'OPEN',
        })),
      },
    });
  };

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<CreditCard className="w-5 h-5" />}
        iconClassName="bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
        title="Cheques & Settlements"
        subtitle="Inward & outward Post-Dated Cheques (PDC), bank clearing, and bounce reversal lifecycle"
        actions={
          <button
            type="button"
            onClick={() => {
              setNewChequeForm({
                cheque_number: '',
                cheque_date: toLocalYMD(new Date()),
                direction: 'INWARD',
                amount: 0,
                party_id: 0,
                bank_name: '',
                target_bank_id: bankAccountsOnly[0]?.account_id || 1,
              });
              setIsNewChequeOpen(true);
            }}
            className="h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[13px] font-semibold inline-flex items-center gap-2 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Record Cheque Entry</span>
          </button>
        }
      />

      {/* 4 Executive Cheque KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Open Inward Cheques</span>
            <ArrowDownLeft className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-emerald-600 dark:text-emerald-400">
            {getActiveCurrencySymbol()}{stats.openInAmt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11.5px] text-muted-foreground tabular-nums">{stats.openInCount} Pending Clearance</span>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Open Outward Cheques</span>
            <ArrowUpRight className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-rose-500">
            {getActiveCurrencySymbol()}{stats.openOutAmt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11.5px] text-muted-foreground tabular-nums">{stats.openOutCount} Awaiting Debit</span>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Cleared Cheques (Period)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-emerald-600 dark:text-emerald-400">
            {getActiveCurrencySymbol()}{stats.clearedAmt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11.5px] text-muted-foreground tabular-nums">{stats.clearedCount} Settled</span>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Bounced / Dishonoured</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-rose-600">
            {getActiveCurrencySymbol()}{stats.bouncedAmt.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11.5px] text-muted-foreground tabular-nums">{stats.bouncedCount} Reversed</span>
        </div>
      </div>

      {/* Filter Toolbar + Direction / Status Pills */}
      <TransactionFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search cheque #, party, issuing bank..."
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
            module: 'CHEQUES',
            title: 'Cheques & PDC Settlement Analytics',
            sourceRoute: 'banking-cheques',
            sourceLabel: 'Cheques & Settlements',
            dateFrom: startDate,
            dateTo: endDate,
          })
        }
        analyticsTitle="Open Cheques Analytics"
        onExportClick={handleExportExcel}
        exportTitle="Export Cheques (.xlsx)"
        onPrintClick={handlePrint}
        printTitle="Print Cheques Register"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', 'All Cheques'],
                ['INWARD', 'Inward (Received)'],
                ['OUTWARD', 'Outward (Issued)'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDirectionFilter(k)}
                className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
                  directionFilter === k
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', 'All Statuses'],
                ['OPEN', 'Open / Pending'],
                ['CLEARED', 'Cleared'],
                ['BOUNCED', 'Bounced'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
                  statusFilter === k
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </TransactionFilterBar>

      {/* Interactive Cheque Register Table */}
      <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-slate-50/90 dark:bg-secondary/60 text-slate-500 dark:text-muted-foreground border-b border-border uppercase tracking-wider text-[11px] font-semibold">
              <tr>
                <SortableTh label="Cheque Number" sortKey="number" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Direction" sortKey="direction" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Party Name" sortKey="party" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Bank & Branch" sortKey="bank" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Cheque Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label={`Amount (${getActiveCurrencySymbol()})`} sortKey="amount" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label="Status" sortKey="status" sortState={sortState} onSort={toggleSort} align="center" />
                <th className="py-2.5 px-4 text-right font-semibold">Lifecycle Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {sortedItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[13px] text-muted-foreground">
                    No cheques match your active filters.
                  </td>
                </tr>
              ) : (
                sortedItems.map((c) => {
                  const isOpen = c.status === CHEQUE_STATUS_PENDING || c.status === CHEQUE_STATUS_DEPOSITED;
                  return (
                    <tr key={c.cheque_id} className="hover:bg-primary/5 transition-colors">
                      <td className="py-3 px-3 font-medium tabular-nums text-foreground">{c.cheque_number}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap ${
                            c.direction === 'INWARD'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/10 text-rose-500'
                          }`}
                        >
                          {c.direction === 'INWARD' ? 'Inward (Received)' : 'Outward (Issued)'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[13.5px] font-medium text-foreground">{c.party_name || '—'}</td>
                      <td className="py-3 px-3 text-muted-foreground">
                        {c.bank_name || c.target_bank_name || '—'}
                      </td>
                      <td className="py-3 px-3 tabular-nums text-muted-foreground">{c.cheque_date}</td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums text-foreground">
                        {getActiveCurrencySymbol()}{c.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-center">
                        {c.status === CHEQUE_STATUS_CLEARED ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-emerald-500/15 text-emerald-600">
                            <CheckCircle2 className="w-3 h-3" /> CLEARED
                          </span>
                        ) : c.status === CHEQUE_STATUS_BOUNCED ? (
                          <span
                            title={c.bounce_reason || 'Dishonoured'}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-rose-500/15 text-rose-500"
                          >
                            <XCircle className="w-3 h-3" /> BOUNCED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-amber-500/15 text-amber-600">
                            <Clock className="w-3 h-3" /> {c.status === CHEQUE_STATUS_DEPOSITED ? 'DEPOSITED' : 'OPEN'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-2">
                          {isOpen ? (
                            <button
                              type="button"
                              onClick={() => {
                                setClearForm({
                                  target_bank_id:
                                    c.target_bank_id || bankAccountsOnly[0]?.account_id || 1,
                                  cleared_date: toLocalYMD(new Date()),
                                });
                                setClearModalCheque(c);
                              }}
                              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                            >
                              Clear
                            </button>
                          ) : (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              {c.cleared_date || c.bounce_reason || 'Settled'}
                            </span>
                          )}

                          <button
                            type="button"
                            title="Print Cheque Slip"
                            aria-label="Print Cheque Slip"
                            onClick={() => handlePrintChequeSlip(c)}
                            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          <RowActionMenu
                            title="Cheque Actions"
                            items={[
                              {
                                id: 'mark-deposited',
                                label: 'Mark as Deposited',
                                icon: <Landmark className="w-3.5 h-3.5 text-sky-500" />,
                                hidden: c.status !== CHEQUE_STATUS_PENDING,
                                onClick: () =>
                                  void updateChequeStatus({
                                    cheque_id: c.cheque_id,
                                    new_status: CHEQUE_STATUS_DEPOSITED,
                                    target_bank_id: c.target_bank_id || bankAccountsOnly[0]?.account_id || 1,
                                  }),
                              },
                              {
                                id: 'mark-cleared',
                                label: 'Mark as Cleared / Realized',
                                icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />,
                                variant: 'success',
                                hidden: !isOpen,
                                onClick: () => {
                                  setClearForm({
                                    target_bank_id:
                                      c.target_bank_id || bankAccountsOnly[0]?.account_id || 1,
                                    cleared_date: toLocalYMD(new Date()),
                                  });
                                  setClearModalCheque(c);
                                },
                              },
                              {
                                id: 'mark-bounced',
                                label: 'Mark as Bounced',
                                icon: <XCircle className="w-3.5 h-3.5 text-amber-500" />,
                                variant: 'warning',
                                hidden: !isOpen,
                                onClick: () => {
                                  setBounceReason('Insufficient Funds');
                                  setBounceModalCheque(c);
                                },
                              },
                              {
                                id: 'edit-cheque',
                                label: 'Edit Cheque Details',
                                icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                                dividerBefore: isOpen,
                                onClick: () => openEditCheque(c),
                              },
                              {
                                id: 'wa-cheque',
                                label: 'Share on WhatsApp',
                                icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
                                variant: 'success',
                                onClick: () =>
                                  openWhatsAppShare({
                                    documentType: 'ACCOUNTING_VOUCHER',
                                    title: `Cheque #${c.cheque_number}`,
                                    refNumber: c.cheque_number,
                                    date: c.cheque_date,
                                    amount: c.amount,
                                    defaultPartyId: c.party_id || null,
                                    defaultPartyName: c.party_name || '',
                                    defaultMessage: `Cheque Update #${c.cheque_number} (${c.direction})\nAmount: ${getActiveCurrencySymbol()}${c.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\nDate: ${c.cheque_date}\nBank: ${c.bank_name || c.target_bank_name || 'Bank'}`,
                                  }),
                              },
                              {
                                id: 'delete-cheque',
                                label: 'Delete Cheque',
                                icon: <Trash2 className="w-3.5 h-3.5" />,
                                variant: 'danger',
                                dividerBefore: true,
                                onClick: async () => {
                                  if (window.confirm(`Delete cheque #${c.cheque_number}?`)) {
                                    await deleteChequeEntry(c.cheque_id);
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

      {/* NEW CHEQUE ENTRY MODAL */}
      {isNewChequeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsNewChequeOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">
                {editingChequeId ? 'Edit Cheque Entry' : 'Record Cheque Entry (PDC / Clearing)'}
              </h3>
              <button
                onClick={() => {
                  setIsNewChequeOpen(false);
                  setEditingChequeId(null);
                }}
                className="text-muted-foreground"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCheque} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewChequeForm({ ...newChequeForm, direction: 'INWARD' })}
                  className={`py-2 rounded-lg border font-bold ${
                    newChequeForm.direction === 'INWARD'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-border'
                  }`}
                >
                  Inward (Received)
                </button>
                <button
                  type="button"
                  onClick={() => setNewChequeForm({ ...newChequeForm, direction: 'OUTWARD' })}
                  className={`py-2 rounded-lg border font-bold ${
                    newChequeForm.direction === 'OUTWARD'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'border-border'
                  }`}
                >
                  Outward (Issued)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Cheque Number *</label>
                  <input
                    required
                    value={newChequeForm.cheque_number}
                    onChange={(e) =>
                      setNewChequeForm({ ...newChequeForm, cheque_number: e.target.value })
                    }
                    placeholder="e.g. 448912"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Amount ({getActiveCurrencySymbol()}) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="any"
                    value={newChequeForm.amount || ''}
                    onChange={(e) =>
                      setNewChequeForm({ ...newChequeForm, amount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Party (Optional)</label>
                  <ModernSelect
                    value={newChequeForm.party_id}
                    onChange={(e) =>
                      setNewChequeForm({ ...newChequeForm, party_id: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  >
                    <option value={0}>Select Party...</option>
                    {parties.map((p) => (
                      <option key={p.name_id} value={p.name_id}>
                        {p.full_name}
                      </option>
                    ))}
                  </ModernSelect>
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Cheque / PDC Date</label>
                  <CalendarDatePicker
                    value={newChequeForm.cheque_date}
                    onChange={(val) => setNewChequeForm({ ...newChequeForm, cheque_date: val })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Bank &amp; Branch</label>
                <input
                  value={newChequeForm.bank_name}
                  onChange={(e) => setNewChequeForm({ ...newChequeForm, bank_name: e.target.value })}
                  placeholder="SBI Main Branch / HDFC"
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsNewChequeOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  {editingChequeId ? 'Update Cheque' : 'Save Cheque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CLEAR / DEPOSIT CHEQUE MODAL */}
      {clearModalCheque && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setClearModalCheque(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Clear Cheque #{clearModalCheque.cheque_number}</h3>
              <button onClick={() => setClearModalCheque(null)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmClear} className="p-6 space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex justify-between items-center">
                <span className="font-semibold">
                  {clearModalCheque.direction === 'INWARD' ? 'Credit To Account' : 'Debit From Account'}
                </span>
                <span className="font-mono font-black text-emerald-600 text-sm">
                  {getActiveCurrencySymbol()}{clearModalCheque.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                </span>
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Select Bank / Cash Account *</label>
                <ModernSelect
                  value={clearForm.target_bank_id}
                  onChange={(e) =>
                    setClearForm({ ...clearForm, target_bank_id: Number(e.target.value) })
                  }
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
                <label className="block font-semibold text-muted-foreground mb-1">Clearance Date</label>
                <CalendarDatePicker
                  value={clearForm.cleared_date}
                  onChange={(val) => setClearForm({ ...clearForm, cleared_date: val })}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setClearModalCheque(null)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  Confirm &amp; Post Ledger
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BOUNCE CHEQUE MODAL */}
      {bounceModalCheque && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBounceModalCheque(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base text-rose-500">
                Mark Cheque #{bounceModalCheque.cheque_number} Bounced
              </h3>
              <button onClick={() => setBounceModalCheque(null)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmBounce} className="p-6 space-y-4 text-xs">
              <p className="text-muted-foreground">
                Marking this cheque as bounced will automatically restore the linked invoice/bill balance
                due and reverse party settlement for {getActiveCurrencySymbol()}{bounceModalCheque.amount.toLocaleString(getBaseCurrencyMeta().locale)}.
              </p>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Bounce Reason</label>
                <input
                  required
                  value={bounceReason}
                  onChange={(e) => setBounceReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setBounceModalCheque(null)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-rose-600 text-white font-bold"
                >
                  Confirm Cheque Bounce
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
