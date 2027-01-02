import React, { useEffect, useState, useMemo, useRef } from 'react';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import {
  ArrowDownLeft,
  Plus,
  Trash2,
  CheckCircle2,
  RefreshCw,
  Clock,
  Link2,
  Printer,
  MessageSquare,
  Edit2,
  Download,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { usePaymentStore } from '../../store/payment.store';
import { PaymentTransaction } from '../../types/payment';
import { usePartyStore } from '../../store/party.store';
import { useBankingStore } from '../../store/banking.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { PrintPreviewTarget } from '../../types/print';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildPaymentReceiptAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { TXN_TYPE_PAYMENT_IN } from '../../types/transaction';
import { Button } from '../../components/ui/button';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import {
  TransactionFilterBar,
  StandardDatePreset,
  getPresetDateRange,
  useConfiguredDateRangeState,
} from '../../components/common/TransactionFilterBar';
import { AutoWhatsAppToggleBar } from '../../components/common/AutoWhatsAppToggleBar';
import { useAppSettingsStore } from '../../store/settings.store';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
import { toLocalYMD, formatVoucherDateShort, formatVoucherTime } from '../../utils/date';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getPreferredMsgChannel, renderTxnMessageTemplate, shouldAutoTriggerTxnMessage } from '../../utils/messaging';
import { useEmailShareStore } from '../../store/email-share.store';

type PaymentInSortCol = 'date' | 'voucher' | 'party' | 'mode' | 'settled' | 'amount';

export const PaymentInView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    payments,
    loading,
    unpaidInvoices,
    summaryStatsByType,
    loadPayments,
    loadPaymentSummaryStats,
    loadUnpaidInvoices,
    recordPayment,
    updatePayment,
    deletePayment,
  } = usePaymentStore();
  const sqlStats = summaryStatsByType[3];

  const { parties, loadParties } = usePartyStore();
  const { accounts, loadAccounts } = useBankingStore();
  const { activeCompany } = useCompanyStore();
  const { setCurrentRoute, setAnalyticsMode } = useUIStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('sales-payment-in'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const defaultSalesPeriod = useAppSettingsStore((s) => s.settings.default_period_sales);
  const [searchTerm, setSearchTerm] = useState(
    () => (typeof initialSnapFilters?.searchTerm === 'string' ? initialSnapFilters.searchTerm : '')
  );
  const {
    dateFilter,
    setDateFilter,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
  } = useConfiguredDateRangeState(defaultSalesPeriod, 'this_month');

  useEffect(() => {
    if (initialSnapFilters?.dateFilter) {
      setDateFilter(initialSnapFilters.dateFilter as StandardDatePreset);
    }
    if (typeof initialSnapFilters?.customStartDate === 'string') {
      setCustomStartDate(initialSnapFilters.customStartDate);
    }
    if (typeof initialSnapFilters?.customEndDate === 'string') {
      setCustomEndDate(initialSnapFilters.customEndDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(150);
  const paymentInScrollRef = useRef<HTMLDivElement>(null);
  const showTableLoader = useDeferredLoading(loading, 120);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    party_id: 0,
    payment_date: toLocalYMD(new Date()),
    total_amount: 0,
    payment_mode: 'CASH' as 'CASH' | 'BANK' | 'CHEQUE' | 'UPI',
    bank_account_id: 1,
    cheque_number: '',
    cheque_date: toLocalYMD(new Date()),
    cheque_bank_name: '',
    reference_number: '',
    notes: '',
    auto_allocate_fifo: true,
  });
  const [manualAllocations, setManualAllocations] = useState<Record<number, number>>({});
  const [billLookupScope, setBillLookupScope] = useState<'SALE' | 'PURCHASE' | 'ALL'>('SALE');
  const [editingPaymentId, setEditingPaymentId] = useState<number | null>(null);

  useEffect(() => {
    loadPayments({
      txn_type: 3,
      start_date: customStartDate || undefined,
      end_date: customEndDate || undefined,
    });
    loadParties();
    loadAccounts();
  }, [loadPayments, loadParties, loadAccounts, customStartDate, customEndDate]);

  useEffect(() => {
    loadPaymentSummaryStats(3, {
      start_date: customStartDate || undefined,
      end_date: customEndDate || undefined,
      search: searchTerm.trim() || undefined,
    });
  }, [loadPaymentSummaryStats, customStartDate, customEndDate, searchTerm]);

  useEffect(() => {
    const consumePending = () => {
      if ((window as any).__bgsPendingShortcutAction === 'new-payment-in') {
        (window as any).__bgsPendingShortcutAction = null;
        openNewPaymentModal();
      }
    };
    consumePending();
    const onAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string }>).detail;
      if (detail?.action === 'new-payment-in') {
        (window as any).__bgsPendingShortcutAction = null;
        openNewPaymentModal();
      }
    };
    window.addEventListener('bgs:shortcut-action', onAction);
    return () => window.removeEventListener('bgs:shortcut-action', onAction);
  }, [accounts]);

  // Filter payments strictly for Payment-In (Receipts)
  const filteredReceipts = useMemo(() => {
    let list = payments.filter((p) => p.txn_type === TXN_TYPE_PAYMENT_IN);

    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      list = list.filter((p) => {
        const matchParty = p.party_name?.toLowerCase().includes(q);
        const matchRef = p.txn_ref_number_char?.toLowerCase().includes(q);
        return matchParty || matchRef;
      });
    }

    if (customStartDate) {
      list = list.filter((p) => (p.txn_date || '').slice(0, 10) >= customStartDate);
    }
    if (customEndDate) {
      list = list.filter((p) => (p.txn_date || '').slice(0, 10) <= customEndDate);
    }

    return list;
  }, [payments, searchTerm, customStartDate, customEndDate]);

  const {
    sortState,
    setSortState,
    toggleSort,
    sortedItems: receipts,
  } = useTableSort<PaymentTransaction, PaymentInSortCol>(filteredReceipts, {
    date: (r) => (r.txn_date || '').slice(0, 10),
    voucher: (r) => r.txn_ref_number_char || '',
    party: (r) => r.party_name || '',
    mode: (r) => `${r.payment_mode || ''} ${r.bank_account_name || ''}`,
    settled: (r) => (r.allocated_invoices || []).map((i) => i.invoice_ref).join(', '),
    amount: (r) => r.total_amount || 0,
  });

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'sales-payment-in',
    filters: {
      searchTerm,
      dateFilter,
      customStartDate,
      customEndDate,
      sortKey: sortState.key,
      sortDirection: sortState.direction,
    },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchTerm === 'string') setSearchTerm(f.searchTerm);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.customStartDate === 'string') setCustomStartDate(f.customStartDate);
      if (typeof f.customEndDate === 'string') setCustomEndDate(f.customEndDate);
      if (f.sortKey !== undefined) {
        setSortState({
          key: (f.sortKey as PaymentInSortCol | null) ?? null,
          direction: (f.sortDirection as 'asc' | 'desc' | null) ?? null,
        });
      }
    },
  });

  const {
    highlightedIndex: kbRowIdx,
    setHighlightedIndex: setKbRowIdx,
    setRowRef: setKbRowRef,
    handleKeyDown: handleSearchKeyDown,
  } = useKeyboardListNav({
    items: receipts,
    onSelect: (r) => openEditPaymentModal(r),
  });

  useEscapeKeyDismiss(isModalOpen, () => {
    const id = editingPaymentId;
    setIsModalOpen(false);
    restoreAfterOverlay(id);
  });

  // KPIs — strictly backed by full-period SQL summary (zero LIMIT truncation)
  const totalReceived = sqlStats?.totalAmount ?? 0;
  const todayStr = toLocalYMD(new Date());
  const todayReceived = sqlStats?.todayAmount ?? 0;
  const linkedAmount = sqlStats?.linkedToBillsAmount ?? 0;
  const totalReceiptsCount = sqlStats?.totalCount ?? receipts.length;

  const allParties = useMemo(() => {
    return [...parties].sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
  }, [parties]);

  const handlePartyChange = async (partyId: number, scope: 'SALE' | 'PURCHASE' | 'ALL' = billLookupScope) => {
    setPaymentForm((prev) => ({ ...prev, party_id: partyId }));
    setManualAllocations({});
    if (partyId > 0) {
      await loadUnpaidInvoices(partyId, scope);
    }
  };

  const handleBillScopeChange = async (scope: 'SALE' | 'PURCHASE' | 'ALL') => {
    setBillLookupScope(scope);
    setManualAllocations({});
    if (paymentForm.party_id > 0) {
      await loadUnpaidInvoices(paymentForm.party_id, scope);
    }
  };

  const handleManualAllocationChange = (invId: number, amt: number) => {
    const next = { ...manualAllocations, [invId]: amt };
    setManualAllocations(next);
    const sum = Object.values(next).reduce((a, b) => a + (Number(b) || 0), 0);
    setPaymentForm((prev) => ({ ...prev, total_amount: sum }));
  };

  const openNewPaymentModal = () => {
    captureForOverlay();
    const pendingPartyId = Number((window as any).__bgsPendingPaymentPartyId || 0);
    (window as any).__bgsPendingPaymentPartyId = null;
    setEditingPaymentId(null);
    setBillLookupScope('SALE');
    setPaymentForm({
      party_id: pendingPartyId > 0 ? pendingPartyId : 0,
      payment_date: toLocalYMD(new Date()),
      total_amount: 0,
      payment_mode: 'CASH',
      bank_account_id: accounts[0]?.account_id || 1,
      cheque_number: '',
      cheque_date: toLocalYMD(new Date()),
      cheque_bank_name: '',
      reference_number: '',
      notes: '',
      auto_allocate_fifo: true,
    });
    setManualAllocations({});
    setIsModalOpen(true);
    if (pendingPartyId > 0) {
      void loadUnpaidInvoices(pendingPartyId, 'SALE');
    }
  };

  const openEditPaymentModal = async (r: PaymentTransaction) => {
    captureForOverlay(r.txn_id);
    setEditingPaymentId(r.txn_id);
    setBillLookupScope('SALE');
    setPaymentForm({
      party_id: r.party_id || 0,
      payment_date: (r.txn_date || '').slice(0, 10) || toLocalYMD(new Date()),
      total_amount: r.total_amount || 0,
      payment_mode: (r.payment_mode as any) || 'CASH',
      bank_account_id: r.bank_account_id || 1,
      cheque_number: r.cheque_number || '',
      cheque_date: r.cheque_date || toLocalYMD(new Date()),
      cheque_bank_name: '',
      reference_number: r.reference_number || '',
      notes: r.notes || '',
      auto_allocate_fifo: (r.allocated_invoices || []).length === 0,
    });
    const preAlloc: Record<number, number> = {};
    (r.allocated_invoices || []).forEach((inv) => {
      preAlloc[inv.invoice_txn_id] = inv.allocated_amount;
    });
    setManualAllocations(preAlloc);
    setIsModalOpen(true);
    if (r.party_id > 0) {
      await loadUnpaidInvoices(r.party_id, 'SALE');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentForm.party_id) {
      alert('Please select a party.');
      return;
    }
    if (paymentForm.total_amount <= 0) {
      alert('Payment amount must be greater than zero.');
      return;
    }

    setIsSubmitting(true);
    try {
      const allocations = paymentForm.auto_allocate_fifo
        ? []
        : Object.entries(manualAllocations)
          .filter(([_, amt]) => amt > 0)
          .map(([invId, amt]) => ({ invoice_txn_id: Number(invId), allocated_amount: amt }));

      const payload = {
        txn_type: TXN_TYPE_PAYMENT_IN as 3 | 4,
        party_id: paymentForm.party_id,
        total_amount: Number(paymentForm.total_amount),
        payment_date: paymentForm.payment_date,
        payment_mode: paymentForm.payment_mode,
        bank_account_id:
          paymentForm.payment_mode === 'CASH' ? 1 : (paymentForm.bank_account_id || 1),
        cheque_number:
          paymentForm.payment_mode === 'CHEQUE' ? (paymentForm.cheque_number || '') : '',
        cheque_date:
          paymentForm.payment_mode === 'CHEQUE' ? (paymentForm.cheque_date || '') : '',
        cheque_bank_name:
          paymentForm.payment_mode === 'CHEQUE' ? (paymentForm.cheque_bank_name || '') : '',
        reference_number: paymentForm.reference_number || '',
        notes: paymentForm.notes || '',
        auto_allocate_fifo: paymentForm.auto_allocate_fifo,
        allocations,
      };

      const success = editingPaymentId
        ? await updatePayment(editingPaymentId, payload)
        : await recordPayment(payload);

      if (success) {
        const wasNew = !editingPaymentId;
        const savedId = editingPaymentId;
        const pObj = parties.find((p) => p.name_id === paymentForm.party_id);
        setIsModalOpen(false);
        setEditingPaymentId(null);
        setManualAllocations({});
        await Promise.all([
          loadPayments({
            txn_type: 3,
            start_date: customStartDate || undefined,
            end_date: customEndDate || undefined,
          }),
          loadPaymentSummaryStats(3, {
            start_date: customStartDate || undefined,
            end_date: customEndDate || undefined,
            search: searchTerm.trim() || undefined,
          }),
        ]);
        restoreAfterOverlay(savedId);
        const appSettings = useAppSettingsStore.getState().settings;
        if (wasNew && shouldAutoTriggerTxnMessage('msg_trigger_payment_in', appSettings)) {
          const msg = renderTxnMessageTemplate(
            'msg_tpl_payment_in',
            {
              partyName: pObj?.full_name || 'Customer',
              invoiceNo: payload.reference_number || 'Receipt',
              date: payload.payment_date,
              amount: payload.total_amount,
              companyName: activeCompany?.name || 'Our Business',
            },
            appSettings
          );
          if (getPreferredMsgChannel(appSettings) === 'email') {
            void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
              invoiceNumber: payload.reference_number || 'Payment-Receipt',
              docLabel: 'Payment Receipt',
              companyName: activeCompany?.name || 'Our Business',
              invoiceDate: payload.payment_date,
              totalAmount: payload.total_amount,
              partyId: payload.party_id,
              customerName: pObj?.full_name || 'Customer',
              defaultEmail: pObj?.email || '',
              customMessage: msg,
            });
          } else {
            openWhatsAppShare({
              documentType: 'PAYMENT_IN',
              title: `Share Payment Receipt`,
              refNumber: payload.reference_number || 'Receipt',
              date: payload.payment_date,
              amount: payload.total_amount,
              defaultPartyId: payload.party_id,
              defaultPartyName: pObj?.full_name || 'Customer',
              defaultPhone: pObj?.phone_number || '',
              defaultMessage: msg,
            });
          }
        }
      }
    } catch (err) {
      console.error('Submit payment error:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (txnId: number) => {
    if (window.confirm('Are you sure you want to delete this payment receipt? Ledger balances will be rolled back.')) {
      await deletePayment(txnId);
      loadPayments({
        txn_type: 3,
        start_date: customStartDate || undefined,
        end_date: customEndDate || undefined,
      });
      loadPaymentSummaryStats(3, {
        start_date: customStartDate || undefined,
        end_date: customEndDate || undefined,
        search: searchTerm.trim() || undefined,
      });
    }
  };

  const handleExportExcel = () => {
    let csv = `PAYMENT IN (CUSTOMER RECEIPTS)\n`;
    csv += `Company: ${activeCompany?.name || 'Company'}\n`;
    csv += `Exported: ${new Date().toLocaleDateString()}\n\n`;
    csv += `Date,Reference ID,Customer Name,Payment Mode,Account,Settled Invoices,Amount\n`;

    receipts.forEach((r) => {
      const settled = (r.allocated_invoices || []).map((i) => i.invoice_ref).join('; ');
      csv += `"${r.txn_date}","${r.txn_ref_number_char}","${r.party_name}","${r.payment_mode}","${r.bank_account_name || 'Cash'}","${settled}",${r.total_amount}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Payment_In_Receipts_${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 text-foreground select-none">
      <StandardPageHeader
        icon={<ArrowDownLeft className="w-5 h-5" />}
        iconClassName="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
        title="Payment-In (Customer Receipts)"
        subtitle="Record incoming collections, bank credits, cash settlements & bill linking"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                loadPayments({
                  txn_type: 3,
                  start_date: customStartDate || undefined,
                  end_date: customEndDate || undefined,
                });
                loadPaymentSummaryStats(3, {
                  start_date: customStartDate || undefined,
                  end_date: customEndDate || undefined,
                  search: searchTerm.trim() || undefined,
                });
              }}
              disabled={loading}
              className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors inline-flex items-center justify-center"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={openNewPaymentModal}
              className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-[13px] shadow-xs transition-all inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Record Payment-In</span>
            </button>
          </div>
        }
      />

      {/* Dynamic KPI Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Collections</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-emerald-500 mt-1">
              {getActiveCurrencySymbol()}{totalReceived.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Filtered timeframe receipts</span>
          </div>
          <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-xl">
            <CurrencyIcon className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Today&apos;s Collections</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-blue-500 mt-1">
              {getActiveCurrencySymbol()}{todayReceived.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground tabular-nums">{todayStr}</span>
          </div>
          <div className="p-3 bg-blue-500/10 text-blue-500 rounded-xl">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Linked to Bills</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {getActiveCurrencySymbol()}{linkedAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Settled against invoices</span>
          </div>
          <div className="p-3 bg-primary/10 text-primary rounded-xl">
            <Link2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Vouchers Count</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {totalReceiptsCount}
            </h3>
            <span className="text-[11px] text-muted-foreground">Receipts in active filter</span>
          </div>
          <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Standardized Filter and Search Bar */}
      <AutoWhatsAppToggleBar
        scopeKey="payment_in_receipts"
        subjectLabel="payment-in receipts"
        dateAnchorLabel="receipt date"
        className="mb-3"
      />
      <TransactionFilterBar
        searchQuery={searchTerm}
        onSearchChange={setSearchTerm}
        onSearchKeyDown={handleSearchKeyDown}
        searchPlaceholder="Search Customer or Reference ID..."
        activePreset={dateFilter}
        onPresetChange={(preset, s, e) => {
          setDateFilter(preset);
          setCustomStartDate(s);
          setCustomEndDate(e);
        }}
        startDate={customStartDate}
        endDate={customEndDate}
        onStartDateChange={(d) => {
          setCustomStartDate(d);
          setDateFilter('custom');
        }}
        onEndDateChange={(d) => {
          setCustomEndDate(d);
          setDateFilter('custom');
        }}
        onAnalyticsClick={() =>
          useUIStore.getState().openPageAnalytics({
            module: 'PAYMENT_IN',
            title: 'Payment-In Receipts Analytics',
            sourceRoute: 'sales-payment-in',
            sourceLabel: 'Payment-In',
            dateFrom: customStartDate,
            dateTo: customEndDate,
          })
        }
        analyticsTitle="Open Payment-In Analytics"
        onExportClick={handleExportExcel}
        exportTitle="Export Payment-In Receipts to Excel / CSV"
        onPrintClick={() =>
          setPrintTarget({
            kind: 'report',
            report: {
              title: 'PAYMENT-IN RECEIPTS REGISTER',
              dateRange: `${customStartDate} to ${customEndDate}`,
              summaryCards: [
                {
                  label: 'Total Receipts',
                  value: `${totalReceiptsCount}`,
                },
                {
                  label: 'Total Collected',
                  value: `${getActiveCurrencySymbol()}${totalReceived.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                },
              ],
              columns: [
                { key: 'date', label: 'Date', isMono: true },
                { key: 'ref', label: 'Receipt No', isMono: true },
                { key: 'party', label: 'Party Name' },
                { key: 'mode', label: 'Mode' },
                { key: 'settled', label: 'Linked Bills' },
                { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
              ],
              rows: receipts.map((r) => ({
                date: r.txn_date,
                ref: r.txn_ref_number_char,
                party: r.party_name || 'Customer',
                mode: r.payment_mode,
                settled:
                  r.allocated_invoices?.map((i) => i.invoice_ref).join(', ') || 'On Account',
                amount: `${getActiveCurrencySymbol()}${(r.total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              })),
              totalsRow: {
                party: 'TOTAL COLLECTED',
                amount: `${getActiveCurrencySymbol()}${totalReceived.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              },
            },
          })
        }
        printTitle="Print Payment-In Register"
      />

      {/* Receipts Table */}
      <div className="bg-card border border-border/80 rounded-2xl shadow-sm overflow-hidden">
        <div
          ref={paymentInScrollRef}
          className="overflow-x-auto max-h-[68vh] overflow-y-auto"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (receipts.length > visibleCount && el.scrollHeight - el.scrollTop - el.clientHeight < 600) {
              setVisibleCount((c) => Math.min(receipts.length, c + 150));
            }
          }}
        >
          <TopProgressBar active={showTableLoader} />
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/50 text-muted-foreground border-b border-border uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Reference ID" sortKey="voucher" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Party Name" sortKey="party" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Mode / Account" sortKey="mode" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Linked Bills" sortKey="settled" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Amount Received" sortKey="amount" sortState={sortState} onSort={toggleSort} align="right" />
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            {showTableLoader && receipts.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={7} className="p-0">
                    <TableSkeleton rows={8} cols={6} label="Loading receipts..." />
                  </td>
                </tr>
              </tbody>
            ) : loading && receipts.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted-foreground">
                    Loading receipts...
                  </td>
                </tr>
              </tbody>
            ) : receipts.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-muted-foreground">
                    No Payment-In receipts recorded. Click <strong>+ Record Payment-In</strong> to record customer collections.
                  </td>
                </tr>
              </tbody>
            ) : (
              <VirtualTableBody
                items={receipts}
                rowHeight={56}
                colCount={7}
                containerRef={paymentInScrollRef}
                resetKey={`${dateFilter}:${customStartDate}:${customEndDate}`}
                renderRow={(r, rowIdx) => (
                  <tr
                    key={r.txn_id}
                    data-row-id={r.txn_id}
                    ref={setKbRowRef(rowIdx)}
                    onMouseEnter={() => setKbRowIdx(rowIdx)}
                    onClick={() => openEditPaymentModal(r)}
                    title="Click to open editable payment receipt"
                    className={`hover:bg-primary/5 cursor-pointer transition-colors ${
                      kbRowIdx === rowIdx ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                      <div className="text-[13px] font-medium text-foreground">
                        {formatVoucherDateShort(r.txn_date)}
                      </div>
                      {formatVoucherTime(r.txn_date_created) && (
                        <div className="text-[11px] font-normal text-slate-400">
                          {formatVoucherTime(r.txn_date_created)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {r.txn_ref_number_char}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-foreground">
                      {r.party_name}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-foreground">{r.payment_mode}</div>
                      <div className="text-[10px] text-muted-foreground">{r.bank_account_name || 'Cash in Hand'}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      {r.allocated_invoices && r.allocated_invoices.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {r.allocated_invoices.map((inv) => (
                            <span
                              key={inv.invoice_txn_id}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-secondary text-secondary-foreground font-mono"
                            >
                              {inv.invoice_ref} ({getActiveCurrencySymbol()}{inv.allocated_amount})
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground text-[10px]">On Account / Advance</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {getActiveCurrencySymbol()} {r.total_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setPrintTarget({
                              kind: 'voucher',
                              voucher: { kind: 'payment_in', payment: r },
                            })
                          }
                          className="p-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                          title="Print Payment Receipt"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <RowActionMenu
                          title="Receipt Actions"
                          items={[
                            {
                              id: 'edit-rec',
                              label: 'View / Edit Receipt',
                              icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                              onClick: () => openEditPaymentModal(r),
                            },
                            {
                              id: 'pdf-rec',
                            label: 'Download PDF',
                            icon: <Download className="w-3.5 h-3.5 text-rose-500" />,
                            onClick: async () => {
                              const html = buildPaymentReceiptAttachmentHtml({
                                payment: {
                                  txn_id: r.txn_id,
                                  txn_ref_number_char: r.txn_ref_number_char,
                                  txn_type: TXN_TYPE_PAYMENT_IN,
                                  txn_date: r.txn_date,
                                  party_id: r.party_id,
                                  party_name: r.party_name,
                                  party_phone: r.party_phone || '',
                                  total_amount: r.total_amount,
                                  payment_mode: r.payment_mode,
                                  reference_number: r.reference_number || r.cheque_number || '',
                                  party_balance: Number(
                                    parties.find((p) => p.name_id === r.party_id)?.amount || 0
                                  ),
                                },
                                companyName: activeCompany?.name || 'My Business',
                                companyPhone: (activeCompany as any)?.phone || '',
                                companyGstin: (activeCompany as any)?.gstin || '',
                                companyAddress: (activeCompany as any)?.address || '',
                              });
                              if (window.api?.exportPdf) {
                                await window.api.exportPdf(html, {
                                  paperSize: 'A5',
                                  defaultFileName: `${r.txn_ref_number_char || 'PaymentIn'}.pdf`,
                                });
                              }
                            },
                          },
                          {
                            id: 'wa-rec',
                            label: 'Share on WhatsApp',
                            icon: <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />,
                            variant: 'success',
                            onClick: () =>
                              openWhatsAppShare({
                                documentType: 'PAYMENT_IN',
                                title: `Share Payment Receipt ${r.txn_ref_number_char}`,
                                refNumber: r.txn_ref_number_char,
                                date: r.txn_date,
                                amount: r.total_amount,
                                defaultPartyId: r.party_id,
                                defaultPartyName: r.party_name,
                                defaultPhone: r.party_phone || '',
                                defaultMessage: useAppSettingsStore.getState().settings.msg_tpl_payment_in?.trim()
                                  ? renderTxnMessageTemplate('msg_tpl_payment_in', {
                                      partyName: r.party_name,
                                      invoiceNo: r.txn_ref_number_char,
                                      date: r.txn_date,
                                      amount: r.total_amount,
                                      companyName: activeCompany?.name || 'Our Business',
                                    })
                                  : `Hello ${r.party_name},\n\nPayment received! Here is your receipt from ${activeCompany?.name || 'Our Business'}:\n• Receipt #: ${r.txn_ref_number_char}\n• Date: ${r.txn_date}\n• Amount Received: ${getActiveCurrencySymbol()}${Number(r.total_amount || 0).toFixed(2)}\n• Payment Mode: ${r.payment_mode}\n\nThank you for your payment!`,
                                pdfHtmlBuilder: () =>
                                  buildPaymentReceiptAttachmentHtml({
                                    payment: {
                                      txn_id: r.txn_id,
                                      txn_ref_number_char: r.txn_ref_number_char,
                                      txn_type: TXN_TYPE_PAYMENT_IN,
                                      txn_date: r.txn_date,
                                      party_id: r.party_id,
                                      party_name: r.party_name,
                                      party_phone: r.party_phone || '',
                                      total_amount: r.total_amount,
                                      payment_mode: r.payment_mode,
                                      reference_number: r.reference_number || r.cheque_number || '',
                                      party_balance: Number(
                                        parties.find((p) => p.name_id === r.party_id)?.amount || 0
                                      ),
                                    },
                                    companyName: activeCompany?.name || 'My Business',
                                    companyPhone: (activeCompany as any)?.phone || '',
                                    companyGstin: (activeCompany as any)?.gstin || '',
                                    companyAddress: (activeCompany as any)?.address || '',
                                  }),
                                pdfFileName: r.txn_ref_number_char,
                              }),
                          },
                          {
                            id: 'del-rec',
                            label: 'Delete Receipt',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            variant: 'danger',
                            dividerBefore: true,
                            onClick: () => handleDelete(r.txn_id),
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
        </div>
        {(receipts.length > visibleCount || totalReceiptsCount > receipts.length) && (
          <div className="px-4 py-2 border-t border-border bg-secondary/20 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              Showing {Math.min(visibleCount, receipts.length).toLocaleString()} of {Math.max(totalReceiptsCount, receipts.length).toLocaleString()} receipts — auto-loads as you scroll
            </span>
          </div>
        )}
      </div>

      {/* RECORD PAYMENT-IN MODAL */}
      {isModalOpen && (
        <div
          onClick={() => {
            const id = editingPaymentId;
            setIsModalOpen(false);
            restoreAfterOverlay(id);
          }}
          className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-xl shadow-2xl max-w-lg w-full p-6 text-foreground max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border mb-4">
              <h3 className="font-bold text-base flex items-center gap-2">
                <ArrowDownLeft className="w-5 h-5 text-emerald-600" />
                <span>{editingPaymentId ? 'Edit Payment-In Receipt' : 'Record Payment-In'}</span>
              </h3>
              <button
                onClick={() => {
                  const id = editingPaymentId;
                  setIsModalOpen(false);
                  restoreAfterOverlay(id);
                }}
                className="text-muted-foreground hover:text-foreground text-sm font-bold"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Party (All Parties) *</label>
                <ModernSelect
                  value={paymentForm.party_id}
                  onChange={(e) => handlePartyChange(Number(e.target.value))}
                  required
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                >
                  <option value={0}>-- Select Party --</option>
                  {allParties.map((p) => (
                    <option key={p.name_id} value={p.name_id}>
                      {p.full_name} ({p.amount > 0 ? `Receivable: ${getActiveCurrencySymbol()}${p.amount.toFixed(2)}` : p.amount < 0 ? `Payable: ${getActiveCurrencySymbol()}${Math.abs(p.amount).toFixed(2)}` : 'Settled'})
                    </option>
                  ))}
                </ModernSelect>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Receipt Date *</label>
                  <CalendarDatePicker
                    value={paymentForm.payment_date}
                    onChange={(d) => setPaymentForm({ ...paymentForm, payment_date: d })}
                    variant="form"
                    title="Select Receipt Date"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Payment Mode *</label>
                  <ModernSelect
                    value={paymentForm.payment_mode}
                    onChange={(e) =>
                      setPaymentForm({
                        ...paymentForm,
                        payment_mode: e.target.value as any,
                      })
                    }
                    className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                  >
                    <option value="CASH">Cash in Hand</option>
                    <option value="BANK">Bank Transfer / IMPS / NEFT</option>
                    <option value="UPI">UPI QR / Virtual Payment</option>
                    <option value="CHEQUE">Cheque</option>
                  </ModernSelect>
                </div>
              </div>

              {paymentForm.payment_mode !== 'CASH' && (
                <div>
                  <label className="block font-semibold mb-1">Bank Account *</label>
                  <ModernSelect
                    value={paymentForm.bank_account_id}
                    onChange={(e) =>
                      setPaymentForm({ ...paymentForm, bank_account_id: Number(e.target.value) })
                    }
                    className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                  >
                    {accounts.map((a) => (
                      <option key={a.account_id} value={a.account_id}>
                        {a.account_name} ({a.bank_name || 'Bank'}) - Bal: {getActiveCurrencySymbol()}{a.current_balance}
                      </option>
                    ))}
                  </ModernSelect>
                </div>
              )}

              {paymentForm.payment_mode === 'CHEQUE' && (
                <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-secondary/30 border border-border">
                  <div>
                    <label className="block font-semibold mb-1">Cheque No.</label>
                    <input
                      type="text"
                      placeholder="e.g. 000123"
                      value={paymentForm.cheque_number}
                      onChange={(e) => setPaymentForm({ ...paymentForm, cheque_number: e.target.value })}
                      className="w-full bg-background border border-border rounded p-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Cheque Date</label>
                    <CalendarDatePicker
                      value={paymentForm.cheque_date}
                      onChange={(d) => setPaymentForm({ ...paymentForm, cheque_date: d })}
                      variant="form"
                      title="Select Cheque Date"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Bank Name</label>
                    <input
                      type="text"
                      placeholder="e.g. HDFC Bank"
                      value={paymentForm.cheque_bank_name}
                      onChange={(e) => setPaymentForm({ ...paymentForm, cheque_bank_name: e.target.value })}
                      className="w-full bg-background border border-border rounded p-1.5 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-7">
                  <label className="block font-semibold mb-1">Amount Received ({getActiveCurrencySymbol()}) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={paymentForm.total_amount || ''}
                    onChange={(e) =>
                      setPaymentForm({ ...paymentForm, total_amount: parseFloat(e.target.value) || 0 })
                    }
                    required
                    placeholder="0.00"
                    className="w-full bg-secondary/40 border border-border rounded-lg p-2.5 text-base font-bold font-mono text-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!paymentForm.party_id) {
                        alert('Please select a party first to view and link their bills.');
                        return;
                      }
                      setPaymentForm((prev) => ({
                        ...prev,
                        auto_allocate_fifo: !prev.auto_allocate_fifo,
                      }));
                    }}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-md transition-all cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>{!paymentForm.auto_allocate_fifo ? 'Hide Link Bills' : 'Link Payment'}</span>
                  </button>
                </div>
              </div>

              {/* Link Payment / Unpaid Bills Allocation */}
              {paymentForm.party_id > 0 && (
                <div className="p-3 bg-secondary/20 border border-border rounded-lg space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-xs">
                      Link Bills ({unpaidInvoices.length} open)
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center bg-background border border-border rounded-lg p-0.5 text-[10px]">
                        {(['SALE', 'PURCHASE', 'ALL'] as const).map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => handleBillScopeChange(sc)}
                            className={`px-2 py-0.5 rounded font-medium ${billLookupScope === sc
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:text-foreground'
                              }`}
                          >
                            {sc === 'SALE' ? 'Sales' : sc === 'PURCHASE' ? 'Purchases' : 'All Bills'}
                          </button>
                        ))}
                      </div>
                      <label className="flex items-center gap-1 text-muted-foreground text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={paymentForm.auto_allocate_fifo}
                          onChange={(e) =>
                            setPaymentForm({ ...paymentForm, auto_allocate_fifo: e.target.checked })
                          }
                        />
                        <span>Auto FIFO</span>
                      </label>
                    </div>
                  </div>

                  {!paymentForm.auto_allocate_fifo && (
                    unpaidInvoices.length === 0 ? (
                      <div className="py-3 text-center text-[11px] text-muted-foreground">
                        No open bills in this scope. Try switching to &quot;All Bills&quot;.
                      </div>
                    ) : (
                      <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                        {unpaidInvoices.map((inv) => {
                          const isAllocated = (manualAllocations[inv.txn_id] || 0) > 0;
                          return (
                            <div
                              key={inv.txn_id}
                              className={`flex items-center justify-between p-2 rounded text-xs transition-colors border ${isAllocated
                                ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                                : 'bg-background border-border'
                                }`}
                            >
                              <label className="flex items-center gap-2 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={isAllocated}
                                  onChange={(e) => {
                                    handleManualAllocationChange(
                                      inv.txn_id,
                                      e.target.checked ? inv.txn_balance_amount : 0
                                    );
                                  }}
                                  className="rounded text-emerald-600 focus:ring-emerald-500"
                                />
                                <div>
                                  <span className="font-semibold text-foreground">{inv.txn_ref_number_char}</span>
                                  <span className="text-[10px] text-muted-foreground ml-2 font-mono">
                                    Due: {getActiveCurrencySymbol()}{inv.txn_balance_amount.toFixed(2)}
                                  </span>
                                </div>
                              </label>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-muted-foreground">Allocate: {getActiveCurrencySymbol()}</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max={inv.txn_balance_amount}
                                  placeholder="0.00"
                                  value={manualAllocations[inv.txn_id] || ''}
                                  onChange={(e) =>
                                    handleManualAllocationChange(inv.txn_id, parseFloat(e.target.value) || 0)
                                  }
                                  className="w-24 bg-secondary/50 border border-border rounded px-2 py-0.5 text-right font-mono text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">Reference / Note</label>
                <input
                  type="text"
                  placeholder="Optional reference / transaction notes"
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const id = editingPaymentId;
                    setIsModalOpen(false);
                    restoreAfterOverlay(id);
                  }}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  {isSubmitting ? 'Saving...' : editingPaymentId ? 'Update Payment-In' : 'Record Payment-In'}
                </Button>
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
