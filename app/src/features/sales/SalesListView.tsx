import React, { useEffect, useState, useMemo, useRef } from 'react';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import {
  ShoppingCart,
  Plus,
  Search,
  Printer,
  ArrowRightLeft,
  XCircle,
  FileText,
  AlertCircle,
  RefreshCw,
  FileCheck,
  Truck,
  RotateCcw,
  Clock,
  CheckCircle2,
  BarChart3,
  FileSpreadsheet,
  Calendar,
  ArrowUpDown,
  Filter,
  Mail,
  MessageSquare,
  Copy,
  Trash2,
  X,
} from 'lucide-react';
import { useSalesStore } from '../../store/sales.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { formatVoucherDateShort, formatVoucherTime } from '../../utils/date';
import { useEmailShareStore } from '../../store/email-share.store';
import {
  SalesTransaction,
  TXN_STATUS_CANCELLED,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../types/transaction';
import { SaleInvoiceFormView } from './SaleInvoiceFormView';
import { InvoicePrintPreviewModal } from './InvoicePrintPreviewModal';
import { InvoiceCopyPickerModal } from '../../components/print/InvoiceCopyPickerModal';
import { EWayBillModal } from '../../components/print/EWayBillModal';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildInvoiceAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { AutoWhatsAppToggleBar } from '../../components/common/AutoWhatsAppToggleBar';
import {
  PaymentStatusBadge,
  getBalanceDueColorClass,
  resolvePaymentStatus,
} from '../../components/common/PaymentStatusBadge';
import { AutoWhatsAppScopeKey } from '../../utils/auto-whatsapp-rules';
import {
  PRESET_LABELS,
  StandardDatePreset,
  getPresetDateRange,
  useConfiguredDateRangeState,
} from '../../components/common/TransactionFilterBar';
import { useAppSettingsStore } from '../../store/settings.store';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { FloatingRowMenu } from '../../components/common/FloatingRowMenu';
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

type SalesSortCol = 'ref' | 'date' | 'customer' | 'total' | 'received' | 'balance' | 'status';

export const SalesListView: React.FC = () => {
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
    convertTransaction,
    cancelTransaction,
  } = useSalesStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot(), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const appSettings = useAppSettingsStore((s) => s.settings);
  const defaultSalesPeriod = appSettings.default_period_sales;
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
  } = useConfiguredDateRangeState(defaultSalesPeriod, 'this_month');
  const [registerPrintTarget, setRegisterPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [copyPickerTxn, setCopyPickerTxn] = useState<SalesTransaction | null>(null);
  const [ewbModalTxn, setEwbModalTxn] = useState<SalesTransaction | null>(null);
  const [ewbPendingOnly, setEwbPendingOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(150);
  const showTableLoader = useDeferredLoading(isLoading, 120);
  const lastListScrollRef = useRef(0);
  const wasEditorOpenRef = useRef(isEditorOpen);
  const [searchInput, setSearchInput] = useState(filter.search || '');
  const searchDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    setSearchInput(filter.search || '');
  }, [filter.search]);

  const handleSearchChange = (val: string) => {
    setSearchInput(val);
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = window.setTimeout(() => {
      setFilter({ search: val });
    }, 200);
  };

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    };
  }, []);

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
    if (isEditorOpen) {
      const mainEl = document.querySelector('[data-main-scroll="true"]') as HTMLElement | null;
      if (mainEl) mainEl.scrollTop = 0;
    } else if (lastListScrollRef.current > 0) {
      const st = useSalesStore.getState();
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

  // Point 15: Map current route from LeftSidebar directly to activeDocType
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

  // Point 15: Map current route from LeftSidebar directly to activeDocType
  useEffect(() => {
    if (currentRoute === 'sales-estimates') {
      setActiveDocType(TXN_TYPE_ESTIMATE);
    } else if (currentRoute === 'sales-proforma') {
      setActiveDocType(TXN_TYPE_PROFORMA_INVOICE);
    } else if (currentRoute === 'sales-orders') {
      setActiveDocType(TXN_TYPE_SALE_ORDER);
    } else if (currentRoute === 'sales-challans') {
      setActiveDocType(TXN_TYPE_DELIVERY_CHALLAN);
    } else if (currentRoute === 'sales-returns') {
      setActiveDocType(TXN_TYPE_SALE_RETURN);
    } else {
      setActiveDocType(TXN_TYPE_SALE_INVOICE);
    }
  }, [currentRoute, setActiveDocType]);

  useEffect(() => {
    loadTransactions();
    loadStats();
  }, [loadTransactions, loadStats, activeDocType]);

  useEffect(() => {
    const refreshSales = () => {
      loadTransactions();
      loadStats();
    };
    window.addEventListener('bgs:data-changed', refreshSales);
    const unsubWeb = window.api?.onStoreNewOrders?.(() => refreshSales());
    const unsubWa = window.api?.onWhatsAppStoreOrderReceived?.(() => refreshSales());
    return () => {
      window.removeEventListener('bgs:data-changed', refreshSales);
      unsubWeb?.();
      unsubWa?.();
    };
  }, [loadTransactions, loadStats]);

  const handleStatusFilter = (status: number | null) => {
    setStatusFilter(status);
    setFilter({ status: status || undefined });
  };

  const handleConvert = async (txn: SalesTransaction) => {
    if (txn.txn_type === TXN_TYPE_ESTIMATE) {
      if (window.confirm(`Convert Estimate "${txn.txn_ref_number_char}" to Tax Invoice?`)) {
        await convertTransaction(txn.txn_id, TXN_TYPE_SALE_INVOICE);
      }
    } else if (txn.txn_type === TXN_TYPE_SALE_ORDER) {
      if (window.confirm(`Convert Sale Order "${txn.txn_ref_number_char}" to Tax Invoice?`)) {
        await convertTransaction(txn.txn_id, TXN_TYPE_SALE_INVOICE);
      }
    } else if (txn.txn_type === TXN_TYPE_DELIVERY_CHALLAN) {
      if (
        window.confirm(
          `Convert Delivery Challan "${txn.txn_ref_number_char}" to Tax Invoice (stock already deducted)?`
        )
      ) {
        await convertTransaction(txn.txn_id, TXN_TYPE_SALE_INVOICE);
      }
    }
  };

  const handleCancel = async (txn: SalesTransaction) => {
    if (
      window.confirm(
        `Are you sure you want to cancel invoice "${txn.txn_ref_number_char}"? This will void the invoice and reverse any stock or ledger impacts.`
      )
    ) {
      await cancelTransaction(txn.txn_id);
    }
  };

  // Point 14: Export current table to Excel / CSV
  const handleExportXLS = () => {
    const headers = ['Reference ID', 'Date', 'Customer', 'Phone', 'GSTIN', 'Total Amount', 'Received', 'Balance Due', 'Status'];
    const rows = sortedAndFilteredTxns.map((t) => [
      t.txn_ref_number_char,
      t.txn_date,
      `"${t.customer_name || 'Walk-in'}"`,
      t.customer_phone || '',
      t.customer_gstin || '',
      t.txn_total_amount.toFixed(2),
      Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))).toFixed(2),
      t.txn_balance_amount.toFixed(2),
      t.txn_status === 1 ? 'Paid' : t.txn_status === 2 ? 'Partial' : 'Unpaid',
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Sales_Register_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShareRowWhatsApp = (txn: SalesTransaction) => {
    const docLabel =
      txn.txn_type === TXN_TYPE_ESTIMATE
        ? 'Estimate / Quotation'
        : txn.txn_type === TXN_TYPE_PROFORMA_INVOICE
          ? 'Proforma Invoice'
          : txn.txn_type === TXN_TYPE_SALE_ORDER
            ? 'Sale Order'
            : txn.txn_type === TXN_TYPE_DELIVERY_CHALLAN
              ? 'Delivery Challan'
              : txn.txn_type === TXN_TYPE_SALE_RETURN
                ? 'Credit Note'
                : 'Tax Invoice';

    openWhatsAppShare({
      documentType:
        txn.txn_type === TXN_TYPE_ESTIMATE
          ? 'ESTIMATE'
          : txn.txn_type === TXN_TYPE_PROFORMA_INVOICE
            ? 'PROFORMA'
            : txn.txn_type === TXN_TYPE_SALE_ORDER
              ? 'SALE_ORDER'
              : txn.txn_type === TXN_TYPE_DELIVERY_CHALLAN
                ? 'DELIVERY_CHALLAN'
                : txn.txn_type === TXN_TYPE_SALE_RETURN
                  ? 'CREDIT_NOTE'
                  : 'SALE_INVOICE',
      title: `Share ${docLabel} ${txn.txn_ref_number_char}`,
      refNumber: txn.txn_ref_number_char,
      date: txn.txn_date,
      amount: txn.txn_total_amount,
      balanceDue: txn.txn_balance_amount,
      defaultPartyId: txn.txn_name_id || null,
      defaultPartyName: txn.customer_name || 'Customer',
      defaultPhone: txn.customer_phone || '',
      defaultMessage: `Hello ${txn.customer_name || 'Customer'},\n\nHere are your ${docLabel.toLowerCase()} details from ${activeCompany?.name || 'our store'}:\n• Document #: ${txn.txn_ref_number_char}\n• Date: ${txn.txn_date}\n• Total Amount: ${getActiveCurrencySymbol()}${Number(txn.txn_total_amount || 0).toFixed(2)}\n• Amount Received: ${getActiveCurrencySymbol()}${Math.max(Number(txn.txn_cash_amount || 0), Math.max(0, Number(txn.txn_total_amount || 0) - Number(txn.txn_balance_amount || 0))).toFixed(2)}\n• Balance Due: ${getActiveCurrencySymbol()}${Number(txn.txn_balance_amount || 0).toFixed(2)}\n\nThank you for your business!`,
      pdfHtmlBuilder: async () => {
        const full = (await window.api.getSalesTransaction(txn.txn_id)) || txn;
        return buildInvoiceAttachmentHtml({
          transaction: {
            ...full,
            party_name: full.customer_name || 'Customer',
            party_phone: full.customer_phone || '',
          },
          companyName: activeCompany?.name || 'My Business',
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          companyAddress: (activeCompany as any)?.address || '',
          companyState: (activeCompany as any)?.state || '',
        });
      },
      pdfFileName: txn.txn_ref_number_char,
      includeUpiQrOption: true,
      upiAmount: Number(txn.txn_balance_amount || 0) > 0 ? txn.txn_balance_amount : txn.txn_total_amount,
    });
  };

  const handleShareRowEmail = (txn: SalesTransaction) => {
    const label =
      txn.txn_type === TXN_TYPE_ESTIMATE
        ? 'Estimate / Quotation'
        : txn.txn_type === TXN_TYPE_PROFORMA_INVOICE
          ? 'Proforma Invoice'
          : txn.txn_type === TXN_TYPE_SALE_ORDER
            ? 'Sale Order'
            : txn.txn_type === TXN_TYPE_DELIVERY_CHALLAN
              ? 'Delivery Challan'
              : txn.txn_type === TXN_TYPE_SALE_RETURN
                ? 'Credit Note'
                : 'Tax Invoice';

    void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
      invoiceNumber: txn.txn_ref_number_char || 'Invoice',
      docLabel: label,
      companyName: activeCompany?.name || 'My Business',
      invoiceDate: txn.txn_date,
      totalAmount: Number(txn.txn_total_amount || 0),
      balanceDue: Number(txn.txn_balance_amount || 0),
      partyId: txn.txn_name_id || null,
      customerName: txn.customer_name || 'Customer',
      defaultEmail: txn.customer_email || '',
      pdfFileName: txn.txn_ref_number_char || 'Invoice',
      paperSize: 'A4',
      pdfHtmlBuilder: async () => {
        const full = (await window.api.getSalesTransaction(txn.txn_id)) || txn;
        return buildInvoiceAttachmentHtml({
          transaction: {
            ...full,
            party_name: full.customer_name || 'Customer',
            party_phone: full.customer_phone || '',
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

  const handleCopyRowSummary = (txn: SalesTransaction) => {
    const text = `Invoice: ${txn.txn_ref_number_char} | Customer: ${txn.customer_name || 'Walk-in'} | Date: ${txn.txn_date} | Total: ${getActiveCurrencySymbol()}${txn.txn_total_amount.toFixed(2)} | Balance Due: ${getActiveCurrencySymbol()}${txn.txn_balance_amount.toFixed(2)}`;
    navigator.clipboard.writeText(text);
    alert('Invoice summary copied to clipboard!');
  };

  const ewbPendingCount = useMemo(
    () =>
      transactions.filter((t) => {
        if (Number(t.txn_type) !== 1 || Number(t.txn_status) === TXN_STATUS_CANCELLED) return false;
        const ewb = String(t.txn_eway_bill_number || '').replace(/\s+/g, '');
        return Number(t.txn_total_amount || 0) > 50000 && !/^\d{12}$/.test(ewb);
      }).length,
    [transactions]
  );

  // Date & status filtering (timezone-safe string comparison on YYYY-MM-DD)
  const filteredTxns = useMemo(() => {
    let list = [...transactions];

    if (statusFilter !== null) {
      list = list.filter((t) => t.txn_status === statusFilter);
    }

    if (ewbPendingOnly) {
      list = list.filter((t) => {
        if (Number(t.txn_type) !== 1 || Number(t.txn_status) === TXN_STATUS_CANCELLED) return false;
        const ewb = String(t.txn_eway_bill_number || '').replace(/\s+/g, '');
        return Number(t.txn_total_amount || 0) > 50000 && !/^\d{12}$/.test(ewb);
      });
    }

    if (customStartDate) {
      list = list.filter((t) => (t.txn_date || '').slice(0, 10) >= customStartDate);
    }
    if (customEndDate) {
      list = list.filter((t) => (t.txn_date || '').slice(0, 10) <= customEndDate);
    }

    return list;
  }, [transactions, statusFilter, ewbPendingOnly, customStartDate, customEndDate]);

  // 3-State Clickable Column Sorting (Default: normal)
  const {
    sortState,
    setSortState,
    toggleSort,
    sortedItems: sortedAndFilteredTxns,
  } = useTableSort<SalesTransaction, SalesSortCol>(filteredTxns, {
    ref: (t) => t.txn_ref_number_char || '',
    date: (t) => (t.txn_date || '').slice(0, 10),
    customer: (t) => t.customer_name || 'Walk-in Customer',
    total: (t) => t.txn_total_amount || 0,
    received: (t) => Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))),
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
            key: (f.sortKey as SalesSortCol | null) ?? null,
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
      status: statusFilter ? Number(statusFilter) : undefined,
      search: filter.search || undefined,
    });
  }, [activeDocType, customStartDate, customEndDate, statusFilter, filter.search, loadStats]);

  // Dynamic KPI Cards — strictly backed by full-period SQL stats (zero LIMIT 500 truncation!)
  const dynamicKpis = useMemo(() => {
    if (stats) {
      return {
        totalAmount: stats.totalSalesAmount || 0,
        receivedAmount: stats.totalReceivedAmount || 0,
        balanceDue: stats.totalBalanceDue || 0,
        count: stats.totalInvoicesCount || 0,
      };
    }
    const totalAmount = sortedAndFilteredTxns.reduce((sum, t) => sum + (t.txn_total_amount || 0), 0);
    const receivedAmount = sortedAndFilteredTxns.reduce((sum, t) => sum + Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))), 0);
    const balanceDue = sortedAndFilteredTxns.reduce((sum, t) => sum + (t.txn_balance_amount || 0), 0);
    const count = sortedAndFilteredTxns.length;
    return { totalAmount, receivedAmount, balanceDue, count };
  }, [stats, sortedAndFilteredTxns]);

  // Dynamic Page Title
  const getDocTypeTitle = () => {
    switch (activeDocType) {
      case TXN_TYPE_ESTIMATE:
        return 'Estimates & Quotations';
      case TXN_TYPE_PROFORMA_INVOICE:
        return 'Proforma Invoices';
      case TXN_TYPE_SALE_ORDER:
        return 'Sale Orders';
      case TXN_TYPE_DELIVERY_CHALLAN:
        return 'Delivery Challans';
      case TXN_TYPE_SALE_RETURN:
        return 'Sale Returns (Credit Notes)';
      default:
        return 'Sale Invoices';
    }
  };

  if (isEditorOpen) {
    return (
      <>
        <SaleInvoiceFormView
          onClose={closeEditor}
          onSuccess={() => {
            loadTransactions();
            loadStats();
          }}
          initialDocType={activeDocType}
        />
        <InvoicePrintPreviewModal
          isOpen={isPrintModalOpen}
          onClose={closePrintModal}
          transaction={printingTransaction}
        />
      </>
    );
  }

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<ShoppingCart className="w-5 h-5" />}
        title={getDocTypeTitle()}
        subtitle="Real-time sales lifecycle, invoice status tracking, payments received, and balance due"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                loadTransactions();
                loadStats();
              }}
              className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors inline-flex items-center justify-center"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => openCreateEditor(activeDocType)}
              className="h-9 px-4 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-[13px] shadow-xs transition-all inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Add {getDocTypeTitle().split(' ')[0]}</span>
            </button>
          </div>
        }
      />

      {/* Dynamic KPI Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Revenue</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Filtered timeframe sales</span>
          </div>
          <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-xl">
            <CurrencyIcon className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Amount Received</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-emerald-500 mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.receivedAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Collected payments</span>
          </div>
          <div className="p-3 bg-emerald-500/10 text-emerald-500 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Receivables / Balance Due</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-rose-500 mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Pending customer dues</span>
          </div>
          <div className="p-3 bg-rose-500/10 text-rose-500 rounded-xl">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Sales Count</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {dynamicKpis.count}
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Vouchers in active filter
            </span>
          </div>
          <div className="p-3 bg-primary/10 text-primary rounded-xl">
            <ShoppingCart className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Per-Tab Independent Auto-WhatsApp Toggle (defaults to OFF) */}
      {(() => {
        const waMap: Record<number, { scopeKey: AutoWhatsAppScopeKey; subject: string; anchor: string }> = {
          [TXN_TYPE_SALE_INVOICE]: { scopeKey: 'sales_invoices', subject: 'unpaid sale invoices', anchor: 'invoice date' },
          [TXN_TYPE_ESTIMATE]: { scopeKey: 'estimates', subject: 'estimates & quotations', anchor: 'estimate date' },
          [TXN_TYPE_SALE_ORDER]: { scopeKey: 'sale_orders', subject: 'sale orders', anchor: 'order date' },
          [TXN_TYPE_DELIVERY_CHALLAN]: { scopeKey: 'delivery_challans', subject: 'delivery challans', anchor: 'challan date' },
          [TXN_TYPE_SALE_RETURN]: { scopeKey: 'credit_notes', subject: 'credit notes / sale returns', anchor: 'return date' },
        };
        const cfg = waMap[activeDocType] || { scopeKey: 'sales_invoices' as const, subject: 'unpaid sale invoices', anchor: 'invoice date' };
        return (
          <AutoWhatsAppToggleBar
            scopeKey={cfg.scopeKey}
            subjectLabel={cfg.subject}
            dateAnchorLabel={cfg.anchor}
          />
        );
      })()}

      {/* Compact Two-Row Sales Filter & Action Bar */}
      <div className="bg-card border border-border rounded-xl px-3.5 py-2.5 shadow-xs space-y-2">
        {/* Row 1: Expanded Search Left + Right-Aligned Calendars & Quick Date Presets */}
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search Reference ID, Customer, Phone..."
              className="w-full h-8 bg-secondary/35 border border-border rounded-lg pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/40 transition-all"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
                  setFilter({ search: '' });
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 ml-auto shrink-0 max-w-full">
            <DateRangePickers
              startDate={customStartDate}
              endDate={customEndDate}
              onStartChange={(d) => {
                setCustomStartDate(d);
                setDateFilter('custom');
              }}
              onEndChange={(d) => {
                setCustomEndDate(d);
                setDateFilter('custom');
              }}
              variant="compact"
              className="shrink-0 flex-nowrap"
            />

            <div
              className="inline-flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-0.5 rounded-lg border border-border/70 overflow-x-auto max-w-full"
              role="group"
              aria-label="Quick date range presets"
            >
              {PRESET_LABELS.map((preset) => {
                const isActive = dateFilter === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const range = getPresetDateRange(preset.id);
                      setDateFilter(preset.id);
                      setCustomStartDate(range.startDate);
                      setCustomEndDate(range.endDate);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11.5px] leading-tight transition-all whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs ring-1 ring-border/60 font-semibold'
                        : 'text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-700/40 font-medium'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Row 2: Status Filter Pills & Analytics/Export/Print Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              onClick={() => handleStatusFilter(null)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${statusFilter === null
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
            >
              All Status
            </button>
            <button
              onClick={() => handleStatusFilter(TXN_STATUS_PAID)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${statusFilter === TXN_STATUS_PAID
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-secondary/40 text-emerald-500 hover:bg-secondary'
                }`}
            >
              Paid
            </button>
            <button
              onClick={() => handleStatusFilter(TXN_STATUS_PARTIAL)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${statusFilter === TXN_STATUS_PARTIAL
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-secondary/40 text-amber-500 hover:bg-secondary'
                }`}
            >
              Partial
            </button>
            <button
              onClick={() => handleStatusFilter(TXN_STATUS_UNPAID)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${statusFilter === TXN_STATUS_UNPAID
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-secondary/40 text-rose-500 hover:bg-secondary'
                }`}
            >
              Unpaid
            </button>
            {activeDocType === 1 && (
              <button
                type="button"
                onClick={() => setEwbPendingOnly((v) => !v)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 whitespace-nowrap ${
                  ewbPendingOnly
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20'
                }`}
                title="Show active Sale Invoices over ₹50,000 missing a 12-digit NIC E-Way Bill No."
              >
                <Truck className="w-3 h-3" />
                EWB Pending (&gt;₹50k)
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${ewbPendingOnly ? 'bg-white/25 text-white' : 'bg-amber-500/25'}`}>
                  {ewbPendingCount}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const docModuleMap: Record<number, { module: 'SALE_INVOICES' | 'ESTIMATES' | 'PROFORMA' | 'SALE_ORDERS' | 'DELIVERY_CHALLANS' | 'CREDIT_NOTES'; title: string; label: string }> = {
                  [TXN_TYPE_ESTIMATE]: { module: 'ESTIMATES', title: 'Estimates & Quotations Analytics', label: 'Estimates' },
                  [TXN_TYPE_PROFORMA_INVOICE]: { module: 'PROFORMA', title: 'Proforma Invoices Analytics', label: 'Proforma Invoices' },
                  [TXN_TYPE_SALE_ORDER]: { module: 'SALE_ORDERS', title: 'Sale Orders Analytics', label: 'Sale Orders' },
                  [TXN_TYPE_DELIVERY_CHALLAN]: { module: 'DELIVERY_CHALLANS', title: 'Delivery Challans Analytics', label: 'Delivery Challans' },
                  [TXN_TYPE_SALE_RETURN]: { module: 'CREDIT_NOTES', title: 'Sale Returns / Credit Notes Analytics', label: 'Sale Returns' },
                };
                const mapped = docModuleMap[activeDocType] || {
                  module: 'SALE_INVOICES' as const,
                  title: 'Sale Invoices Analytics',
                  label: 'Sale Invoices',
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
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-blue-600 hover:border-blue-500/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors"
              title="Open Context Analytics"
            >
              <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Analytics</span>
            </button>

            <button
              type="button"
              onClick={handleExportXLS}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/40 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors"
              title="Export to Excel / CSV (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Excel</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setRegisterPrintTarget({
                  kind: 'report',
                  report: {
                    title: 'SALES TRANSACTIONS REGISTER',
                    dateRange: `${customStartDate} to ${customEndDate}`,
                    summaryCards: [
                      { label: 'Bills Count', value: `${dynamicKpis.count}` },
                      {
                        label: 'Total Amount',
                        value: `${getActiveCurrencySymbol()}${dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                      },
                      {
                        label: 'Balance Due',
                        value: `${getActiveCurrencySymbol()}${dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                      },
                    ],
                    columns: [
                      { key: 'date', label: 'Date', isMono: true },
                      { key: 'ref', label: 'Invoice #', isMono: true },
                      { key: 'customer', label: 'Customer Name' },
                      { key: 'total', label: `Total (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                      { key: 'received', label: `Received (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                      { key: 'balance', label: `Balance (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                    ],
                    rows: sortedAndFilteredTxns.map((t) => ({
                      date: t.txn_date,
                      ref: t.txn_ref_number_char,
                      customer: t.customer_name || 'Walk-in Cash',
                      total: `${getActiveCurrencySymbol()}${(t.txn_total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                      received: `${getActiveCurrencySymbol()}${Math.max(t.txn_cash_amount || 0, Math.max(0, (t.txn_total_amount || 0) - (t.txn_balance_amount || 0))).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                      balance: `${getActiveCurrencySymbol()}${(t.txn_balance_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                    })),
                    totalsRow: {
                      customer: 'TOTAL',
                      total: `${getActiveCurrencySymbol()}${dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                      received: `${getActiveCurrencySymbol()}${dynamicKpis.receivedAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                      balance: `${getActiveCurrencySymbol()}${dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                    },
                  },
                })
              }
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:border-slate-400/50 hover:bg-secondary/70 transition-colors"
              title="Print Sales Register"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Transactions Table */}
      <div className="bg-card border border-border/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <TopProgressBar active={showTableLoader} />
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/50 text-muted-foreground border-b border-border uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <SortableTh label="Reference ID" sortKey="ref" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Customer Details" sortKey="customer" sortState={sortState} onSort={toggleSort} />
                <SortableTh label={`Total Amount (${getActiveCurrencySymbol()})`} sortKey="total" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Received (${getActiveCurrencySymbol()})`} sortKey="received" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Balance Due (${getActiveCurrencySymbol()})`} sortKey="balance" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label="Status" sortKey="status" sortState={sortState} onSort={toggleSort} align="center" />
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {showTableLoader && sortedAndFilteredTxns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-0">
                    <TableSkeleton rows={8} cols={7} label="Loading transactions..." />
                  </td>
                </tr>
              ) : isLoading && sortedAndFilteredTxns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <span>Loading transactions...</span>
                  </td>
                </tr>
              ) : sortedAndFilteredTxns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="font-medium">No transactions found</p>
                    <p className="text-[10px] mt-0.5">
                      {transactions.length > 0
                        ? 'No invoices in the selected date range — earlier bills exist.'
                        : 'Create your first invoice or quotation using the button above.'}
                    </p>
                    {(dateFilter === 'this_month' || dateFilter === 'today' || dateFilter === 'this_week' || transactions.length > 0) && (
                      <div className="flex items-center justify-center gap-2 mt-3">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px]"
                          onClick={() => {
                            const r = getPresetDateRange('last_month');
                            setDateFilter('last_month');
                            setCustomStartDate(r.startDate);
                            setCustomEndDate(r.endDate);
                          }}
                        >
                          View Last Month
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px]"
                          onClick={() => {
                            const r = getPresetDateRange('this_fiscal_year');
                            setDateFilter('this_fiscal_year');
                            setCustomStartDate(r.startDate);
                            setCustomEndDate(r.endDate);
                          }}
                        >
                          View This Fiscal Year
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                sortedAndFilteredTxns.slice(0, visibleCount).map((txn, rowIdx) => {
                  const isPaid = txn.txn_status === TXN_STATUS_PAID;
                  const isPartial = txn.txn_status === TXN_STATUS_PARTIAL;
                  const isUnpaid = txn.txn_status === TXN_STATUS_UNPAID;
                  const isCancelled = txn.txn_status === TXN_STATUS_CANCELLED;
                  const isKbActive = kbRowIdx === rowIdx;
                  const fxMeta = resolveTransactionCurrencyMeta(txn, appSettings);
                  const totalDisp = getDualCurrencyCellDisplay(txn.txn_total_amount, fxMeta, txn.txn_foreign_total);
                  const recDisp = getDualCurrencyCellDisplay(
                    Math.max(txn.txn_cash_amount || 0, Math.max(0, (txn.txn_total_amount || 0) - (txn.txn_balance_amount || 0))),
                    fxMeta
                  );
                  const balDisp = getDualCurrencyCellDisplay(txn.txn_balance_amount, fxMeta);

                  return (
                    <tr
                      key={txn.txn_id}
                      data-row-id={txn.txn_id}
                      ref={setKbRowRef(rowIdx)}
                      onMouseEnter={() => setKbRowIdx(rowIdx)}
                      onClick={() => {
                        if (!isCancelled) openEditEditor(txn);
                      }}
                      title={isCancelled ? 'Cancelled bill' : 'Click to open editable bill'}
                      className={`hover:bg-primary/5 transition-colors ${!isCancelled ? 'cursor-pointer' : ''} ${
                        isKbActive ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-foreground">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{txn.txn_ref_number_char}</span>
                          {Number(txn.txn_type) === 1 && !isCancelled && (() => {
                            const ewbNo = String(txn.txn_eway_bill_number || '').trim().replace(/\s+/g, '');
                            const totalAmt = Number(txn.txn_total_amount || 0);
                            if (/^\d{12}$/.test(ewbNo)) {
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEwbModalTxn(txn);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-sans text-[10px] font-bold hover:bg-emerald-500/25 transition-colors"
                                  title={`E-Way Bill: ${ewbNo} (click to edit/print)`}
                                >
                                  EWB: {ewbNo.slice(0, 4)}...
                                </button>
                              );
                            }
                            if (totalAmt > 50000) {
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEwbModalTxn(txn);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 font-sans text-[10px] font-bold hover:bg-amber-500/25 transition-colors"
                                  title="Invoice exceeds ₹50,000 — click to prepare NIC E-Way Bill"
                                >
                                  EWB Req (&gt;₹50k)
                                </button>
                              );
                            }
                            return null;
                          })()}
                          {Number(txn.is_online_order || 0) === 1 && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 font-sans text-[10px] font-bold"
                              title={txn.online_order_code ? `Synced from Online Store Order ${txn.online_order_code}` : 'Online Store Order'}
                            >
                              🛍️ Online Store Order{txn.online_order_code ? ` • ${txn.online_order_code}` : ''}
                            </span>
                          )}
                        </div>
                        {txn.converted_from_ref_number && (
                          <span className="block text-[10px] text-primary font-sans font-normal">
                            from {txn.converted_from_ref_number}
                          </span>
                        )}
                        {txn.converted_to_ref_number && (
                          <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-sans font-bold">
                            Invoiced → {txn.converted_to_ref_number}
                          </span>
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
                          {txn.customer_name || 'Walk-in Customer'}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono flex items-center gap-2">
                          {txn.customer_phone && <span>{txn.customer_phone}</span>}
                          {txn.customer_gstin && <span>&bull; {txn.customer_gstin}</span>}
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
                      <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        <div>{recDisp.primaryText}</div>
                        {recDisp.subText && (
                          <div className="text-[10.5px] font-normal text-muted-foreground mt-0.5 tabular-nums">
                            {recDisp.subText}
                          </div>
                        )}
                      </td>
                      <td className={`py-3 px-4 text-right font-mono tabular-nums ${getBalanceDueColorClass(txn.txn_balance_amount, txn.txn_cash_amount)}`}>
                        <div>{balDisp.primaryText}</div>
                        {balDisp.subText && (
                          <div className="text-[10.5px] font-normal text-muted-foreground mt-0.5 tabular-nums">
                            {balDisp.subText}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <PaymentStatusBadge
                          status={resolvePaymentStatus(txn.txn_balance_amount, txn.txn_cash_amount, txn.txn_status)}
                        />
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5 relative">
                          <div className="inline-flex items-center rounded-lg border border-border bg-card overflow-hidden">
                            <button
                              onClick={() => openPrintModal(txn)}
                              className="p-1.5 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                              title="Quick Print (Default)"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {Number(txn.txn_type) === 1 && !isCancelled && (
                              <FloatingRowMenu
                                title="Print Copies / E-Way Bill Options"
                                buttonClassName="h-full px-1.5 py-1.5 border-l border-border hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors inline-flex items-center justify-center"
                                trigger={<span className="text-[10px] leading-none">▾</span>}
                              >
                                {(closePrintMenu) => (
                                  <div className="p-1 space-y-0.5 min-w-[210px]">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        closePrintMenu();
                                        void import('../../services/print-dispatcher').then(async (m) => {
                                          const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
                                          await m.dispatchPrint({
                                            module: 'sale', kind: 'sale',
                                            data: { kind: 'sale', transaction: fullTxn, forceMode: 'thermal' },
                                            title: fullTxn.txn_ref_number_char || 'Receipt',
                                            forceMode: 'thermal',
                                          });
                                        });
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground text-xs font-medium"
                                    >
                                      <Printer className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                      <span>Thermal Receipt</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        closePrintMenu();
                                        void import('../../services/print-dispatcher').then(async (m) => {
                                          const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
                                          await m.dispatchPrint({
                                            module: 'sale', kind: 'sale',
                                            data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: ['ORIGINAL'] },
                                            title: `${fullTxn.txn_ref_number_char || 'INV'}-Orig`,
                                            forceMode: 'normal', selectedCopies: ['ORIGINAL'],
                                          });
                                        });
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground text-xs font-medium"
                                    >
                                      <Printer className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                      <span>Regular (Original)</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        closePrintMenu();
                                        void import('../../services/print-dispatcher').then(async (m) => {
                                          const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
                                          await m.dispatchPrint({
                                            module: 'sale', kind: 'sale',
                                            data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: ['ORIGINAL', 'DUPLICATE'] },
                                            title: `${fullTxn.txn_ref_number_char || 'INV'}-Orig-Dup`,
                                            forceMode: 'normal', selectedCopies: ['ORIGINAL', 'DUPLICATE'],
                                          });
                                        });
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground text-xs font-medium"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-primary shrink-0" />
                                      <span>Original + Duplicate</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        closePrintMenu();
                                        void import('../../services/print-dispatcher').then(async (m) => {
                                          const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
                                          await m.dispatchPrint({
                                            module: 'sale', kind: 'sale',
                                            data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'] },
                                            title: `${fullTxn.txn_ref_number_char || 'INV'}-All3`,
                                            forceMode: 'normal', selectedCopies: ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'],
                                          });
                                        });
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground text-xs font-semibold"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                      <span>All 3 GST Copies</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => { closePrintMenu(); setCopyPickerTxn(txn); }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground text-xs font-medium"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                      <span>Custom Copies...</span>
                                    </button>
                                    <div className="my-1 border-t border-border" />
                                    <button
                                      type="button"
                                      onClick={() => { closePrintMenu(); setEwbModalTxn(txn); }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-300 text-xs font-semibold"
                                    >
                                      <Truck className="w-3.5 h-3.5 shrink-0" />
                                      <span>E-Way Bill (Form EWB-01)</span>
                                    </button>
                                  </div>
                                )}
                              </FloatingRowMenu>
                            )}
                          </div>
                          {(txn.txn_type === TXN_TYPE_ESTIMATE ||
                            txn.txn_type === TXN_TYPE_SALE_ORDER ||
                            txn.txn_type === TXN_TYPE_DELIVERY_CHALLAN) &&
                            !isCancelled &&
                            !txn.converted_to_ref_number && (
                              <button
                                onClick={() => handleConvert(txn)}
                                className="p-1.5 rounded-lg border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                                title="Convert to Tax Invoice"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                              </button>
                            )}

                          {/* Point 6: 3-Dot Action Menu */}
                          <FloatingRowMenu>
                            {(closeMenu) => (
                              <>
                                <div className="p-1 space-y-0.5">
                                  {Number(txn.txn_type) === 1 && !isCancelled ? (
                                    <>
                                      <button
                                        onClick={() => {
                                          closeMenu();
                                          void import('../../services/print-dispatcher').then(async (m) => {
                                            const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
                                            await m.dispatchPrint({
                                              module: 'sale',
                                              kind: 'sale',
                                              data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: ['ORIGINAL'] },
                                              title: `${fullTxn.txn_ref_number_char || 'INV'}-Orig`,
                                              forceMode: 'normal',
                                              selectedCopies: ['ORIGINAL'],
                                            });
                                          });
                                        }}
                                        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-medium"
                                      >
                                        <Printer className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                        <span>Print 1 Copy (Original)</span>
                                      </button>
                                      <button
                                        onClick={() => {
                                          closeMenu();
                                          void import('../../services/print-dispatcher').then(async (m) => {
                                            const fullTxn = (await window.api?.getSalesTransaction?.(txn.txn_id)) || txn;
                                            await m.dispatchPrint({
                                              module: 'sale',
                                              kind: 'sale',
                                              data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'] },
                                              title: `${fullTxn.txn_ref_number_char || 'INV'}-All3`,
                                              forceMode: 'normal',
                                              selectedCopies: ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'],
                                            });
                                          });
                                        }}
                                        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-semibold"
                                      >
                                        <Copy className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                        <span>Print 3 Copies (Orig + Dup + Tri)</span>
                                      </button>
                                      <button
                                        onClick={() => {
                                          closeMenu();
                                          setCopyPickerTxn(txn);
                                        }}
                                        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-medium"
                                      >
                                        <Copy className="w-3.5 h-3.5 text-primary shrink-0" />
                                        <span>Custom Copies / Multi-Copy PDF...</span>
                                      </button>
                                      <button
                                        onClick={() => {
                                          closeMenu();
                                          setEwbModalTxn(txn);
                                        }}
                                        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-medium"
                                      >
                                        <Truck className="w-3.5 h-3.5 shrink-0" />
                                        <span>E-Way Bill (Form EWB-01)</span>
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      onClick={() => {
                                        closeMenu();
                                        openPrintModal(txn);
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-medium"
                                    >
                                      <Printer className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                      <span>Print / PDF</span>
                                    </button>
                                  )}

                                  <button
                                    onClick={() => {
                                      closeMenu();
                                      handleShareRowWhatsApp(txn);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 font-medium"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                    <span>WhatsApp</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      closeMenu();
                                      handleShareRowEmail(txn);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-medium"
                                  >
                                    <Mail className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                    <span>Email</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      closeMenu();
                                      handleCopyRowSummary(txn);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-medium"
                                  >
                                    <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                    <span>Copy Details</span>
                                  </button>
                                </div>

                                {!isCancelled && (
                                  <div className="p-1">
                                    <button
                                      onClick={() => {
                                        closeMenu();
                                        handleCancel(txn);
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 font-medium"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                      <span>Cancel Invoice</span>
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
                })
              )}
            </tbody>
          </table>
        </div>
        {sortedAndFilteredTxns.length > visibleCount && (
          <div className="p-3 border-t border-border bg-secondary/20 flex items-center justify-between text-xs">
            <span className="text-muted-foreground tabular-nums">
              Showing {Math.min(visibleCount, sortedAndFilteredTxns.length)} of {sortedAndFilteredTxns.length} transactions
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 150)}
              className="px-3.5 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold transition-colors"
            >
              Load {Math.min(150, sortedAndFilteredTxns.length - visibleCount)} More
            </button>
          </div>
        )}
      </div>

      <InvoicePrintPreviewModal
        isOpen={isPrintModalOpen}
        onClose={closePrintModal}
        transaction={printingTransaction}
      />

      <UniversalPrintPreviewModal
        target={registerPrintTarget}
        isOpen={Boolean(registerPrintTarget)}
        onClose={() => setRegisterPrintTarget(null)}
      />

      <InvoiceCopyPickerModal
        isOpen={Boolean(copyPickerTxn)}
        transaction={copyPickerTxn}
        onClose={() => setCopyPickerTxn(null)}
      />

      <EWayBillModal
        isOpen={Boolean(ewbModalTxn)}
        transaction={ewbModalTxn}
        onClose={() => setEwbModalTxn(null)}
        onSaved={() => {
          void loadTransactions();
        }}
      />
    </div>
  );
};
