import React, { useEffect, useState, useMemo, useRef } from 'react';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import {
  ShoppingBag,
  Plus,
  Search,
  Printer,
  ArrowRightLeft,
  XCircle,
  FileText,
  AlertCircle,
  RefreshCw,
  FileCheck,
  RotateCcw,
  Clock,
  CheckCircle2,
  Warehouse,
  ShieldCheck,
  Download,
  Calendar,
  SlidersHorizontal,
  ChevronDown,
  BarChart3,
  MessageSquare,
  Mail,
  Copy,
  Trash2,
} from 'lucide-react';
import { usePurchaseStore } from '../../store/purchase.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { formatVoucherDateShort, formatVoucherTime } from '../../utils/date';
import {
  PurchaseTransaction,
  TXN_STATUS_CANCELLED,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../../types/purchase';
import { PurchaseFormView } from './PurchaseFormView';
import { PurchasePrintPreviewModal } from './PurchasePrintPreviewModal';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';
import { useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildInvoiceAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import {
  TransactionFilterBar,
  StandardDatePreset,
  getPresetDateRange,
  useConfiguredDateRangeState,
} from '../../components/common/TransactionFilterBar';
import { useAppSettingsStore } from '../../store/settings.store';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { FloatingRowMenu } from '../../components/common/FloatingRowMenu';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import { useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
import {
  getActiveCurrencySymbol,
  getBaseCurrencyMeta,
  getDualCurrencyCellDisplay,
  resolveTransactionCurrencyMeta,
  useActiveCurrencySymbol,
} from '../../utils/currency';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import {
  PaymentStatusBadge,
  getBalanceDueColorClass,
  resolvePaymentStatus,
} from '../../components/common/PaymentStatusBadge';

type PurchaseSortCol = 'ref' | 'date' | 'supplier' | 'warehouse' | 'total' | 'balance' | 'status';

export const PurchasesListView: React.FC = () => {
  useActiveCurrencySymbol();
  const { currentRoute, setCurrentRoute, setAnalyticsMode } = useUIStore();
  const { activeCompany } = useCompanyStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();
  const {
    transactions,
    stats,
    activeDocType,
    filter,
    isEditorOpen,
    isPrintModalOpen,
    printingTransaction,
    isLoading,
    loadTransactions,
    loadStats,
    setActiveDocType,
    setFilter,
    openCreateEditor,
    openEditEditor,
    closeEditor,
    openPrintModal,
    closePrintModal,
    convertOrder,
    cancelTransaction,
  } = usePurchaseStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot(), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const appSettings = useAppSettingsStore((s) => s.settings);
  const defaultPurchasePeriod = appSettings.default_period_purchase;
  const [statusFilter, setStatusFilter] = useState<number | null>(
    () => (initialSnapFilters?.statusFilter as number | null | undefined) ?? null
  );
  const {
    dateFilter,
    setDateFilter,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
  } = useConfiguredDateRangeState(defaultPurchasePeriod, 'this_month');
  const [registerPrintTarget, setRegisterPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [visibleCount, setVisibleCount] = useState(150);
  const purchaseTableScrollRef = useRef<HTMLDivElement>(null);
  const showTableLoader = useDeferredLoading(isLoading, 120);
  const hasPagedTxnApi = typeof window !== 'undefined' && typeof window.api?.searchTransactionsPaged === 'function';
  const pagedPurchaseSearch = useSeamlessPagedQuery<{ id: number }>({
    query: filter.search || '',
    pageSize: 100,
    debounceMs: 90,
    enabled: hasPagedTxnApi && Boolean((filter.search || '').trim()),
    cacheScope: 'transactions',
    cacheKeyPrefix: `purchases:${activeDocType}`,
    getRowKey: (row) => row.id,
    fetcher: async ({ query: q, offset, limit, callerId }) => {
      const res = await window.api.searchTransactionsPaged({
        query: q,
        txnTypes: [activeDocType],
        offset,
        limit,
        callerId,
      });
      if (res?.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset, superseded: true };
      }
      if (!res?.success) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset };
      }
      return {
        items: (res.items || []).map((r) => ({ id: r.id })),
        totalCount: res.totalCount,
        hasMore: res.hasMore,
        nextOffset: res.nextOffset,
      };
    },
  });
  void pagedPurchaseSearch;
  const lastListScrollRef = useRef(0);
  const wasEditorOpenRef = useRef(isEditorOpen);

  useEffect(() => {
    const onCtrlP = () => {
      if (transactions.length > 0) {
        openPrintModal(transactions[0]);
      }
    };
    window.addEventListener('bgs:ctrl-p', onCtrlP);
    return () => window.removeEventListener('bgs:ctrl-p', onCtrlP);
  }, [transactions, openPrintModal]);

  useEffect(() => {
    if (isEditorOpen) return;
    const mainEl = document.querySelector('[data-main-scroll="true"]') as HTMLElement | null;
    if (!mainEl) return;
    const onScroll = () => {
      lastListScrollRef.current = Math.max(0, Math.round(mainEl.scrollTop));
    };
    onScroll();
    mainEl.addEventListener('scroll', onScroll, { passive: true });
    return () => mainEl.removeEventListener('scroll', onScroll);
  }, [isEditorOpen]);

  useEffect(() => {
    const prev = wasEditorOpenRef.current;
    wasEditorOpenRef.current = isEditorOpen;
    if (prev === isEditorOpen) return;
    if (!isEditorOpen && lastListScrollRef.current > 0) {
      const st = usePurchaseStore.getState();
      const ui = useUIStore.getState();
      if (!ui.pendingScrollRestore) {
        ui.setPendingScrollRestore({
          scrollTop: lastListScrollRef.current,
          lastInteractedId: st.lastSavedTransactionId ?? st.lastInteractedTransactionId ?? undefined,
          isOverlayRestore: true,
        });
      }
    }
  }, [isEditorOpen]);

  // History-safe Back guard: pressing global Back / Alt+Left / swipe closes inline editor first
  useEffect(() => {
    if (!isEditorOpen) return;
    useUIStore.getState().setBackInterceptor(() => {
      closeEditor();
      return true;
    });
    return () => {
      useUIStore.getState().setBackInterceptor(null);
    };
  }, [isEditorOpen, closeEditor]);

  useEffect(() => {
    if (initialSnapFilters && typeof initialSnapFilters.search === 'string') {
      setFilter({ search: initialSnapFilters.search });
    }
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

  useEffect(() => {
    if (currentRoute === 'purchase-orders') {
      setActiveDocType(TXN_TYPE_PURCHASE_ORDER);
    } else if (currentRoute === 'purchase-returns') {
      setActiveDocType(TXN_TYPE_PURCHASE_RETURN);
    } else if (currentRoute === 'purchase-bills' || currentRoute === 'purchases') {
      setActiveDocType(TXN_TYPE_PURCHASE_BILL);
    }
  }, [currentRoute, setActiveDocType]);

  useEffect(() => {
    loadTransactions();
    loadStats();
  }, [loadTransactions, loadStats]);

  const handleStatusFilter = (status: number | null) => {
    setStatusFilter(status);
    setFilter({ status: status || undefined });
  };

  const handleConvertPO = async (txn: PurchaseTransaction) => {
    if (window.confirm(`Convert Purchase Order ${txn.txn_ref_number_char} to Purchase Bill?`)) {
      await convertOrder(txn.txn_id);
    }
  };

  const handleCancel = async (txn: PurchaseTransaction) => {
    if (
      window.confirm(
        `Are you sure you want to cancel ${txn.txn_ref_number_char}? This will revert inventory stock and supplier balances.`
      )
    ) {
      await cancelTransaction(txn.txn_id);
    }
  };

  // Export current table to Excel / CSV
  const handleExportXLS = () => {
    const headers = ['Bill / Inv #', 'Date', 'Supplier', 'Warehouse', 'Total Amount', 'Paid', 'Balance Due', 'Status'];
    const rows = sortedAndFilteredTxns.map((t) => [
      t.txn_ref_number_char || t.supplier_invoice_number || '',
      t.txn_date,
      `"${t.supplier_name || 'Cash Supplier'}"`,
      t.store_name || 'Main Warehouse',
      t.txn_total_amount.toFixed(2),
      Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))).toFixed(2),
      t.txn_balance_amount.toFixed(2),
      t.txn_status === TXN_STATUS_PAID ? 'Paid' : t.txn_status === TXN_STATUS_PARTIAL ? 'Partial' : 'Unpaid',
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Purchase_Register_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShareRowWhatsApp = (txn: PurchaseTransaction) => {
    const docLabel =
      txn.txn_type === TXN_TYPE_PURCHASE_ORDER
        ? 'Purchase Order'
        : txn.txn_type === TXN_TYPE_PURCHASE_RETURN
          ? 'Debit Note / Purchase Return'
          : 'Purchase Bill';

    openWhatsAppShare({
      documentType:
        txn.txn_type === TXN_TYPE_PURCHASE_ORDER
          ? 'PURCHASE_ORDER'
          : txn.txn_type === TXN_TYPE_PURCHASE_RETURN
            ? 'DEBIT_NOTE'
            : 'PURCHASE_BILL',
      title: `Share ${docLabel} ${txn.txn_ref_number_char}`,
      refNumber: txn.txn_ref_number_char,
      date: txn.txn_date,
      amount: txn.txn_total_amount,
      balanceDue: txn.txn_balance_amount,
      defaultPartyId: txn.txn_name_id || null,
      defaultPartyName: txn.supplier_name || 'Supplier',
      defaultPhone: txn.supplier_phone || '',
      defaultMessage: `Hello ${txn.supplier_name || 'Supplier'},\n\nReference: ${docLabel} #${txn.txn_ref_number_char}\nDate: ${txn.txn_date}\nTotal Amount: ${getActiveCurrencySymbol()}${Number(txn.txn_total_amount || 0).toFixed(2)}\nBalance Due: ${getActiveCurrencySymbol()}${Number(txn.txn_balance_amount || 0).toFixed(2)}\n\nFrom: ${activeCompany?.name || 'Our Company'}`,
      pdfHtmlBuilder: async () => {
        const full = (await window.api.getPurchaseTransaction(txn.txn_id)) || txn;
        return buildInvoiceAttachmentHtml({
          kind: 'purchase',
          transaction: {
            ...full,
            party_name: full.supplier_name || 'Supplier',
            party_phone: full.supplier_phone || '',
          },
          companyName: activeCompany?.name || 'My Business',
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          companyAddress: (activeCompany as any)?.address || '',
          companyState: (activeCompany as any)?.state || '',
        });
      },
      pdfFileName: txn.txn_ref_number_char,
    });
  };

  const handleShareRowEmail = (txn: PurchaseTransaction) => {
    const label =
      txn.txn_type === TXN_TYPE_PURCHASE_ORDER
        ? 'Purchase Order'
        : txn.txn_type === TXN_TYPE_PURCHASE_RETURN
          ? 'Debit Note'
          : 'Purchase Bill';
    void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
      invoiceNumber: txn.txn_ref_number_char || 'Purchase',
      docLabel: label,
      companyName: activeCompany?.name || 'My Business',
      invoiceDate: txn.txn_date,
      totalAmount: Number(txn.txn_total_amount || 0),
      balanceDue: Number(txn.txn_balance_amount || 0),
      partyId: txn.txn_name_id || null,
      customerName: txn.supplier_name || 'Supplier',
      pdfFileName: txn.txn_ref_number_char || 'Purchase',
      paperSize: 'A4',
      pdfHtmlBuilder: async () => {
        const full = (await window.api.getPurchaseTransaction(txn.txn_id)) || txn;
        return buildInvoiceAttachmentHtml({
          kind: 'purchase',
          transaction: {
            ...full,
            party_name: full.supplier_name || 'Supplier',
            party_phone: full.supplier_phone || '',
          },
          companyName: activeCompany?.name || 'My Business',
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          companyAddress: (activeCompany as any)?.address || '',
          companyState: (activeCompany as any)?.state || '',
        });
      },
    });
  };

  const handleCopyRowSummary = (txn: PurchaseTransaction) => {
    const text = `Purchase: ${txn.txn_ref_number_char} | Supplier: ${txn.supplier_name || 'Cash Supplier'} | Date: ${txn.txn_date} | Total: ${getActiveCurrencySymbol()}${txn.txn_total_amount.toFixed(2)} | Balance Due: ${getActiveCurrencySymbol()}${txn.txn_balance_amount.toFixed(2)}`;
    navigator.clipboard.writeText(text);
    alert('Purchase summary copied to clipboard!');
  };

  // FTS5 transaction search ranking (supports numeric invoice suffix, party phone & exact amount)
  const [ftsTxnIds, setFtsTxnIds] = useState<number[] | null>(null);
  const ftsSearchReqRef = useRef(0);
  useEffect(() => {
    const q = (filter.search || '').trim();
    if (!q) {
      setFtsTxnIds(null);
      return;
    }
    const reqId = ++ftsSearchReqRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await window.api.searchTransactions({ query: q, txnType: activeDocType, limit: 100 });
        if (reqId !== ftsSearchReqRef.current) return;
        if (res?.success) {
          setFtsTxnIds((res.results || []).map((r) => r.id));
        }
      } catch {
        // non-fatal fallback
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [filter.search, activeDocType]);

  // Date & status filtering (timezone-safe string comparison on YYYY-MM-DD)
  const filteredTxns = useMemo(() => {
    let list = [...transactions];

    if (ftsTxnIds && ftsTxnIds.length > 0 && (filter.search || '').trim()) {
      const order = new Map(ftsTxnIds.map((id, i) => [id, i]));
      list.sort((a, b) => (order.get(a.txn_id) ?? 9999) - (order.get(b.txn_id) ?? 9999));
    }

    if (statusFilter !== null) {
      list = list.filter((t) => t.txn_status === statusFilter);
    }

    if (customStartDate) {
      list = list.filter((t) => (t.txn_date || '').slice(0, 10) >= customStartDate);
    }
    if (customEndDate) {
      list = list.filter((t) => (t.txn_date || '').slice(0, 10) <= customEndDate);
    }

    return list;
  }, [transactions, statusFilter, customStartDate, customEndDate, ftsTxnIds, filter.search]);

  // 3-State Clickable Column Sorting (Default: normal)
  const {
    sortState,
    setSortState,
    toggleSort,
    sortedItems: sortedAndFilteredTxns,
  } = useTableSort<PurchaseTransaction, PurchaseSortCol>(filteredTxns, {
    ref: (t) => t.txn_ref_number_char || t.supplier_invoice_number || '',
    date: (t) => (t.txn_date || '').slice(0, 10),
    supplier: (t) => t.supplier_name || 'Cash Supplier',
    warehouse: (t) => t.store_name || 'Main Warehouse',
    total: (t) => t.txn_total_amount || 0,
    balance: (t) => t.txn_balance_amount || 0,
    status: (t) => t.txn_status || 0,
  });

  useRouteNavigationState({
    route: currentRoute,
    filters: {
      search: filter.search || '',
      statusFilter,
      dateFilter,
      customStartDate,
      customEndDate,
      sortKey: sortState.key,
      sortDirection: sortState.direction,
    },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f) return;
      if (!snap.isOverlayRestore) {
        if (typeof f.search === 'string') setFilter({ search: f.search });
        if (f.statusFilter !== undefined) setStatusFilter((f.statusFilter as number | null) ?? null);
        if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
        if (typeof f.customStartDate === 'string') setCustomStartDate(f.customStartDate);
        if (typeof f.customEndDate === 'string') setCustomEndDate(f.customEndDate);
        if (f.sortKey !== undefined) {
          setSortState({
            key: (f.sortKey as PurchaseSortCol | null) ?? null,
            direction: (f.sortDirection as 'asc' | 'desc' | null) ?? null,
          });
        }
      }
    },
  });

  const {
    highlightedIndex: kbRowIdx,
    setHighlightedIndex: setKbRowIdx,
    setRowRef: setKbRowRef,
    handleKeyDown: handleSearchKeyDown,
  } = useKeyboardListNav({
    items: sortedAndFilteredTxns,
    onSelect: (txn) => {
      if (txn.txn_status !== TXN_STATUS_CANCELLED) openEditEditor(txn);
    },
  });

  // Keep full-period SQL KPIs synced to active date/status/search/docType filters (never truncated to LIMIT 500!)
  useEffect(() => {
    void loadStats({
      txn_type: activeDocType,
      start_date: customStartDate || undefined,
      end_date: customEndDate || undefined,
      status: statusFilter !== null && statusFilter !== undefined ? Number(statusFilter) : undefined,
      search: filter.search || undefined,
    });
  }, [activeDocType, customStartDate, customEndDate, statusFilter, filter.search, loadStats]);

  // Dynamic KPI Cards — strictly backed by full-period SQL stats (zero LIMIT 500 truncation!)
  const dynamicKpis = useMemo(() => {
    if (stats) {
      return {
        totalAmount: stats.totalPurchasesAmount || 0,
        paidAmount: stats.totalPaidAmount || 0,
        balanceDue: stats.totalBalanceDue || 0,
        count: stats.totalBillsCount || 0,
      };
    }
    const totalAmount = sortedAndFilteredTxns.reduce((sum, t) => sum + (t.txn_total_amount || 0), 0);
    const paidAmount = sortedAndFilteredTxns.reduce(
      (sum, t) => sum + Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))),
      0
    );
    const balanceDue = sortedAndFilteredTxns.reduce((sum, t) => sum + (t.txn_balance_amount || 0), 0);
    const count = sortedAndFilteredTxns.length;
    return { totalAmount, paidAmount, balanceDue, count };
  }, [stats, sortedAndFilteredTxns]);

  const getStatusBadge = (status: number) => {
    switch (status) {
      case TXN_STATUS_PAID:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" /> Paid
          </span>
        );
      case TXN_STATUS_PARTIAL:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <Clock className="w-3 h-3" /> Partial
          </span>
        );
      case TXN_STATUS_UNPAID:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
            <AlertCircle className="w-3 h-3" /> Unpaid
          </span>
        );
      case TXN_STATUS_CANCELLED:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
            <XCircle className="w-3 h-3" /> Cancelled
          </span>
        );
      default:
        return null;
    }
  };

  const getDocTypeTitle = () => {
    switch (activeDocType) {
      case TXN_TYPE_PURCHASE_ORDER:
        return 'Purchase Orders';
      case TXN_TYPE_PURCHASE_RETURN:
        return 'Debit Notes (Purchase Returns)';
      default:
        return 'Purchase Bills & Inward Supplies';
    }
  };

  const getPrimaryButtonLabel = () => {
    switch (activeDocType) {
      case TXN_TYPE_PURCHASE_ORDER:
        return 'Add Purchase Order';
      case TXN_TYPE_PURCHASE_RETURN:
        return 'Add Debit Note';
      default:
        return 'Add Purchase';
    }
  };

  return (
    <>
      <div className="space-y-5">
        <StandardPageHeader
        icon={<ShoppingBag className="w-5 h-5" />}
        title={getDocTypeTitle()}
        subtitle="Manage vendor bills, purchase orders, debit notes, warehouse stocks & ITC eligibility"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                loadTransactions();
                loadStats();
              }}
              disabled={isLoading}
              className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors inline-flex items-center justify-center"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={() => openCreateEditor(activeDocType)}
              className="h-9 px-4 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-[13px] shadow-xs transition-all inline-flex items-center gap-2 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{getPrimaryButtonLabel()}</span>
            </button>
          </div>
        }
      />

      {/* Dynamic KPI Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Purchases</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h3>
            <span className="text-[10px] text-muted-foreground">Filtered timeframe bills</span>
          </div>
          <div className="p-3 bg-primary/10 text-primary rounded-xl">
            <CurrencyIcon className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Amount Paid</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-emerald-500 mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.paidAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Settled via Cash / Bank / UPI</span>
          </div>
          <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Payables / Balance Due</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-rose-500 mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Pending supplier dues</span>
          </div>
          <div className="p-3 bg-rose-500/10 text-rose-500 rounded-xl">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Purchases Count</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {dynamicKpis.count}
            </h3>
            <span className="text-[11px] text-muted-foreground">Vouchers in active filter</span>
          </div>
          <div className="p-3 bg-primary/10 text-primary rounded-xl">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Standardized Filter & Action Icons Bar (Redundant DOC_TABS Removed) */}
      <TransactionFilterBar
        searchQuery={filter.search || ''}
        onSearchChange={(val) => setFilter({ search: val })}
        onSearchKeyDown={handleSearchKeyDown}
        searchPlaceholder="Search supplier, Bill / Inv #..."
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
        onAnalyticsClick={() => {
          const purchModuleMap: Record<number, { module: 'PURCHASES' | 'PURCHASE_ORDERS' | 'DEBIT_NOTES'; title: string; label: string }> = {
            [TXN_TYPE_PURCHASE_ORDER]: { module: 'PURCHASE_ORDERS', title: 'Purchase Orders Analytics', label: 'Purchase Orders' },
            [TXN_TYPE_PURCHASE_RETURN]: { module: 'DEBIT_NOTES', title: 'Purchase Returns / Debit Notes Analytics', label: 'Purchase Returns' },
          };
          const mapped = purchModuleMap[activeDocType] || {
            module: 'PURCHASES' as const,
            title: 'Purchase Bills Analytics',
            label: 'Purchase Bills',
          };
          useUIStore.getState().openPageAnalytics({
            module: mapped.module,
            title: mapped.title,
            sourceRoute: currentRoute,
            sourceLabel: mapped.label,
            dateFrom: customStartDate,
            dateTo: customEndDate,
          });
        }}
        analyticsTitle="Open Context Analytics"
        onExportClick={handleExportXLS}
        exportTitle="Export Purchases to Excel / CSV"
        onPrintClick={() =>
          setRegisterPrintTarget({
            kind: 'report',
            report: {
              title: 'PURCHASE TRANSACTIONS REGISTER',
              dateRange: `${customStartDate} to ${customEndDate}`,
              summaryCards: [
                { label: 'Bills Count', value: `${dynamicKpis.count}` },
                {
                  label: 'Total Purchase',
                  value: `${getActiveCurrencySymbol()}${dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                },
                {
                  label: 'Payable Balance',
                  value: `${getActiveCurrencySymbol()}${dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                },
              ],
              columns: [
                { key: 'date', label: 'Date', isMono: true },
                { key: 'ref', label: 'Bill #', isMono: true },
                { key: 'supplier', label: 'Supplier Name' },
                { key: 'total', label: `Total (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                { key: 'paid', label: `Paid (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                { key: 'balance', label: `Balance (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
              ],
              rows: sortedAndFilteredTxns.map((t) => ({
                date: t.txn_date,
                ref: t.txn_ref_number_char,
                supplier: t.supplier_name || 'Cash Supplier',
                total: `${getActiveCurrencySymbol()}${(t.txn_total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                paid: `${getActiveCurrencySymbol()}${Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                balance: `${getActiveCurrencySymbol()}${(t.txn_balance_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              })),
              totalsRow: {
                supplier: 'TOTAL',
                total: `${getActiveCurrencySymbol()}${dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                paid: `${getActiveCurrencySymbol()}${dynamicKpis.paidAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                balance: `${getActiveCurrencySymbol()}${dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              },
            },
          })
        }
        printTitle="Print Purchase Register"
      >
        {/* Status Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
          <button
            onClick={() => handleStatusFilter(null)}
            className={`px-3 py-1 rounded-lg font-medium transition-all ${
              statusFilter === null
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            All Status
          </button>
          <button
            onClick={() => handleStatusFilter(TXN_STATUS_PAID)}
            className={`px-3 py-1 rounded-lg font-medium transition-all ${
              statusFilter === TXN_STATUS_PAID
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-secondary/40 text-emerald-500 hover:bg-secondary'
            }`}
          >
            Paid
          </button>
          <button
            onClick={() => handleStatusFilter(TXN_STATUS_PARTIAL)}
            className={`px-3 py-1 rounded-lg font-medium transition-all ${
              statusFilter === TXN_STATUS_PARTIAL
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-secondary/40 text-amber-500 hover:bg-secondary'
            }`}
          >
            Partial
          </button>
          <button
            onClick={() => handleStatusFilter(TXN_STATUS_UNPAID)}
            className={`px-3 py-1 rounded-lg font-medium transition-all ${
              statusFilter === TXN_STATUS_UNPAID
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-secondary/40 text-rose-500 hover:bg-secondary'
            }`}
          >
            Unpaid
          </button>
        </div>
      </TransactionFilterBar>

      {/* Main Transactions Table */}
      <div className="bg-card border border-border/80 rounded-2xl shadow-sm overflow-hidden">
        <div
          ref={purchaseTableScrollRef}
          className="overflow-x-auto max-h-[68vh] overflow-y-auto"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (sortedAndFilteredTxns.length > visibleCount && el.scrollHeight - el.scrollTop - el.clientHeight < 600) {
              setVisibleCount((c) => Math.min(sortedAndFilteredTxns.length, c + 150));
            }
          }}
        >
          <TopProgressBar active={showTableLoader} />
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/50 text-muted-foreground border-b border-border uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <SortableTh label="Bill / Inv #" sortKey="ref" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Supplier" sortKey="supplier" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Warehouse" sortKey="warehouse" sortState={sortState} onSort={toggleSort} />
                <SortableTh label={`Total Amount (${getActiveCurrencySymbol()})`} sortKey="total" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Balance Due (${getActiveCurrencySymbol()})`} sortKey="balance" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label="Status" sortKey="status" sortState={sortState} onSort={toggleSort} align="center" />
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            {showTableLoader && sortedAndFilteredTxns.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="p-0">
                    <TableSkeleton rows={8} cols={7} label="Loading purchase transactions..." />
                  </td>
                </tr>
              </tbody>
            ) : sortedAndFilteredTxns.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="font-medium">No purchase transactions found</p>
                    <p className="text-[11px] mt-0.5">
                      {transactions.length > 0
                        ? 'No purchase bills in the selected date range — earlier bills exist.'
                        : 'Click the button above to create a new purchase bill or order.'}
                    </p>
                    {(dateFilter === 'this_month' || dateFilter === 'today' || dateFilter === 'this_week' || transactions.length > 0) && (
                      <div className="flex items-center justify-center gap-2 mt-3">
                        <button
                          type="button"
                          className="h-7 px-3 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-medium text-foreground transition-colors cursor-pointer"
                          onClick={() => {
                            const r = getPresetDateRange('last_month');
                            setDateFilter('last_month');
                            setCustomStartDate(r.startDate);
                            setCustomEndDate(r.endDate);
                          }}
                        >
                          View Last Month
                        </button>
                        <button
                          type="button"
                          className="h-7 px-3 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-medium text-foreground transition-colors cursor-pointer"
                          onClick={() => {
                            const r = getPresetDateRange('this_fiscal_year');
                            setDateFilter('this_fiscal_year');
                            setCustomStartDate(r.startDate);
                            setCustomEndDate(r.endDate);
                          }}
                        >
                          View This Fiscal Year
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              </tbody>
            ) : (
              <VirtualTableBody
                items={sortedAndFilteredTxns}
                rowHeight={56}
                colCount={8}
                containerRef={purchaseTableScrollRef}
                resetKey={`${dateFilter}:${customStartDate}:${customEndDate}`}
                renderRow={(txn, rowIdx) => {
                  const fxMeta = resolveTransactionCurrencyMeta(txn, appSettings);
                  const totalDisp = getDualCurrencyCellDisplay(txn.txn_total_amount, fxMeta, txn.txn_foreign_total);
                  const balDisp = getDualCurrencyCellDisplay(txn.txn_balance_amount, fxMeta);
                  return (
                  <tr
                    key={txn.txn_id}
                    data-row-id={txn.txn_id}
                    ref={setKbRowRef(rowIdx)}
                    onMouseEnter={() => setKbRowIdx(rowIdx)}
                    onClick={() => {
                      if (txn.txn_status !== TXN_STATUS_CANCELLED) openEditEditor(txn);
                    }}
                    title={txn.txn_status === TXN_STATUS_CANCELLED ? 'Cancelled bill' : 'Click to open editable purchase bill'}
                    className={`hover:bg-primary/5 transition-colors ${
                      txn.txn_status !== TXN_STATUS_CANCELLED ? 'cursor-pointer' : ''
                    } ${kbRowIdx === rowIdx ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : ''}`}
                  >
                    <td className="py-3 px-4 font-mono font-bold text-foreground">
                      {txn.txn_ref_number_char || txn.supplier_invoice_number || '-'}
                      {txn.supplier_invoice_date && txn.supplier_invoice_date !== (txn.txn_date || '').slice(0, 10) && (
                        <div className="text-[10px] text-muted-foreground font-sans font-normal">
                          Inv Date: {txn.supplier_invoice_date}
                        </div>
                      )}
                      {txn.converted_from_ref_number && (
                        <div className="text-[10px] text-blue-600 font-sans font-normal">
                          from {txn.converted_from_ref_number}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap tabular-nums">
                      <div className="text-[13px] font-medium text-foreground">
                        {formatVoucherDateShort(txn.txn_date)}
                      </div>
                      {formatVoucherTime(txn.txn_date_created) && (
                        <div className="text-[11px] font-normal text-slate-400">
                          {formatVoucherTime(txn.txn_date_created)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-foreground">
                        {txn.supplier_name || 'Cash Supplier'}
                      </div>
                      {txn.supplier_gstin && (
                        <div className="text-[10px] font-mono text-muted-foreground">
                          {txn.supplier_gstin}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">
                      <div className="flex items-center gap-1">
                        <Warehouse className="w-3.5 h-3.5 opacity-60" />
                        <span>{txn.store_name || 'Main Warehouse'}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-foreground tabular-nums">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span>{totalDisp.primaryText}</span>
                        {totalDisp.badgeCode && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-600 dark:text-blue-400 border border-blue-500/25 text-[10px] font-sans font-bold">
                            {totalDisp.badgeCode}
                          </span>
                        )}
                      </div>
                      {totalDisp.subText && (
                        <div className="text-[10.5px] font-normal text-muted-foreground mt-0.5 tabular-nums">
                          {totalDisp.subText}
                        </div>
                      )}
                    </td>
                    <td className={`py-3 px-4 text-right font-mono tabular-nums ${getBalanceDueColorClass(txn.txn_balance_amount, txn.txn_cash_amount)}`}>
                      <div>
                        <div>{balDisp.primaryText}</div>
                        {balDisp.subText && (
                          <div className="text-[10.5px] font-normal text-muted-foreground mt-0.5">
                            {balDisp.subText}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <PaymentStatusBadge
                        status={resolvePaymentStatus(txn.txn_balance_amount, txn.txn_cash_amount, txn.txn_status)}
                      />
                    </td>
                    <td className="py-3 px-4 text-right relative" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Quick Print button */}
                        <button
                          onClick={() => openPrintModal(txn)}
                          className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                          title="Print / Preview"
                        >
                          <Printer className="w-4 h-4" />
                        </button>

                        {/* Convert PO button */}
                        {txn.txn_type === TXN_TYPE_PURCHASE_ORDER &&
                          txn.txn_status !== TXN_STATUS_CANCELLED && (
                            <button
                              onClick={() => handleConvertPO(txn)}
                              className="px-2 py-1 text-[11px] font-semibold bg-primary/10 text-primary hover:bg-primary/20 rounded-lg flex items-center gap-1 transition-colors"
                              title="Convert to Purchase Bill"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              Convert
                            </button>
                          )}

                        {/* 3-Dot Action Menu Button (non-print actions only; printing lives in 🖨️ button) */}
                        <FloatingRowMenu
                          buttonClassName="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
                          iconClassName="w-4 h-4"
                        >
                          {(closeMenu) => (
                            <>
                              <div className="p-1 space-y-0.5">
                                <button
                                  onClick={() => {
                                    handleShareRowWhatsApp(txn);
                                    closeMenu();
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-foreground hover:bg-muted text-left rounded-md transition-colors"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>WhatsApp</span>
                                </button>
                                <button
                                  onClick={() => {
                                    handleShareRowEmail(txn);
                                    closeMenu();
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-foreground hover:bg-muted text-left rounded-md transition-colors"
                                >
                                  <Mail className="w-3.5 h-3.5 text-blue-600" />
                                  <span>Email</span>
                                </button>
                                <button
                                  onClick={() => {
                                    handleCopyRowSummary(txn);
                                    closeMenu();
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-foreground hover:bg-muted text-left rounded-md transition-colors"
                                >
                                  <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                                  <span>Copy Summary</span>
                                </button>
                              </div>

                              {txn.txn_status !== TXN_STATUS_CANCELLED && (
                                <div className="p-1">
                                  <button
                                    onClick={() => {
                                      closeMenu();
                                      handleCancel(txn);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3 py-1.5 text-rose-600 hover:bg-rose-500/10 text-left rounded-md transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Cancel Bill</span>
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </FloatingRowMenu>
                      </div>
                    </td>
                  </tr>
                  );
                }}
              />
            )}
          </table>
        </div>
        {sortedAndFilteredTxns.length > visibleCount ? (
          <div className="px-4 py-2 border-t border-border bg-secondary/20 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              Showing {Math.min(visibleCount, sortedAndFilteredTxns.length).toLocaleString()} of {sortedAndFilteredTxns.length.toLocaleString()} bills — auto-loads as you scroll
            </span>
          </div>
        ) : sortedAndFilteredTxns.length > 0 ? (
          <div className="px-4 py-1.5 text-center text-[10px] text-muted-foreground/70 border-t border-border/40">
            All {sortedAndFilteredTxns.length.toLocaleString()} bills loaded
          </div>
        ) : null}
      </div>
      </div>

      {/* Editor Modal */}
      {isEditorOpen && (
        <PurchaseFormView
          onClose={closeEditor}
          initialDocType={activeDocType}
        />
      )}

      {/* Print Preview Modal */}
      {isPrintModalOpen && printingTransaction && (
        <PurchasePrintPreviewModal
          isOpen={isPrintModalOpen}
          transaction={printingTransaction}
          onClose={closePrintModal}
        />
      )}

      <UniversalPrintPreviewModal
        target={registerPrintTarget}
        isOpen={Boolean(registerPrintTarget)}
        onClose={() => setRegisterPrintTarget(null)}
      />
    </>
  );
};
