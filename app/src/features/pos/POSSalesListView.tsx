import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Zap,
  Plus,
  Printer,
  FileText,
  RefreshCw,
  Clock,
  CheckCircle2,
  Mail,
  MessageSquare,
  Copy,
  Trash2,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { formatVoucherDateShort, formatVoucherTime } from '../../utils/date';
import { useSalesStore } from '../../store/sales.store';
import { usePOSStore } from '../../store/pos.store';
import { usePrintStore } from '../../store/print.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { buildInvoiceAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import {
  SalesSummaryStats,
  SalesTransaction,
  TXN_STATUS_CANCELLED,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_TYPE_POS_SALE,
  TXN_TYPE_SALE_INVOICE,
} from '../../types/transaction';
import { SaleInvoiceFormView } from '../sales/SaleInvoiceFormView';
import { InvoicePrintPreviewModal } from '../sales/InvoicePrintPreviewModal';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';
import { Badge } from '../../components/ui/badge';
import {
  TransactionFilterBar,
  StandardDatePreset,
  getPresetDateRange,
  useConfiguredDateRangeState,
} from '../../components/common/TransactionFilterBar';
import { AutoWhatsAppToggleBar } from '../../components/common/AutoWhatsAppToggleBar';
import {
  PaymentStatusBadge,
  getBalanceDueColorClass,
  resolvePaymentStatus,
} from '../../components/common/PaymentStatusBadge';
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

type POSSortCol = 'ref' | 'date' | 'customer' | 'total' | 'received' | 'balance' | 'status';

export const POSSalesListView: React.FC = () => {
  useActiveCurrencySymbol();
  const { setCurrentRoute, setAnalyticsMode } = useUIStore();
  const { activeCompany } = useCompanyStore();
  const { cancelTransaction } = useSalesStore();
  const posDefaultPrintMode = usePrintStore((s) => s.config.posDefaultPrintMode || 'thermal');
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('sales-pos'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const appSettings = useAppSettingsStore((s) => s.settings);
  const defaultSalesPeriod = appSettings.default_period_sales;
  const [transactions, setTransactions] = useState<SalesTransaction[]>([]);
  const [stats, setStats] = useState<SalesSummaryStats | null>(null);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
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
  const [isLoading, setIsLoading] = useState(false);

  const [editingTransaction, setEditingTransaction] = useState<SalesTransaction | null>(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printingTransaction, setPrintingTransaction] = useState<SalesTransaction | null>(null);
  const [registerPrintTarget, setRegisterPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const lastEditedIdRef = React.useRef<number | null>(null);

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

  const searchReqIdRef = useRef(0);
  const loadPosTransactions = useCallback(async () => {
    const reqId = ++searchReqIdRef.current;
    setIsLoading(true);
    try {
      const q = searchQuery.trim();
      const [txns, statsRes, ftsRes] = await Promise.all([
        window.api.listSalesTransactions({
          txn_type: TXN_TYPE_POS_SALE,
          search: q || undefined,
          start_date: customStartDate || undefined,
          end_date: customEndDate || undefined,
          status: statusFilter ?? undefined,
        }),
        window.api
          .getSalesStats({
            txn_type: TXN_TYPE_POS_SALE,
            search: q || undefined,
            start_date: customStartDate || undefined,
            end_date: customEndDate || undefined,
            status: statusFilter ?? undefined,
          })
          .catch(() => null),
        q
          ? window.api.searchTransactions({ query: q, txnType: TXN_TYPE_POS_SALE, limit: 100 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (reqId !== searchReqIdRef.current) return;
      if (statsRes) setStats(statsRes);
      const base = txns || [];
      if (q && ftsRes?.success && ftsRes.results && ftsRes.results.length > 0) {
        const order = new Map(ftsRes.results.map((r, i) => [r.id, i]));
        const sorted = [...base].sort((a, b) => (order.get(a.txn_id) ?? 9999) - (order.get(b.txn_id) ?? 9999));
        setTransactions(sorted);
      } else {
        setTransactions(base);
      }
    } catch (err) {
      if (reqId !== searchReqIdRef.current) return;
      console.error('[POSSalesListView] Failed to load POS transactions:', err);
      setTransactions([]);
    } finally {
      if (reqId === searchReqIdRef.current) setIsLoading(false);
    }
  }, [searchQuery, customStartDate, customEndDate, statusFilter]);

  useEffect(() => {
    loadPosTransactions();
  }, [loadPosTransactions]);

  useEffect(() => {
    const handleDataChanged = () => {
      loadPosTransactions();
    };
    window.addEventListener('bgs:data-changed', handleDataChanged);
    return () => window.removeEventListener('bgs:data-changed', handleDataChanged);
  }, [loadPosTransactions]);

  const handleOpenEdit = async (txn: SalesTransaction) => {
    lastEditedIdRef.current = txn.txn_id;
    captureForOverlay(txn.txn_id);
    try {
      const full = await window.api.getSalesTransaction(txn.txn_id);
      setEditingTransaction(full || txn);
    } catch {
      setEditingTransaction(txn);
    }
  };

  const handleOpenPrint = async (txn: SalesTransaction) => {
    try {
      const full = await window.api.getSalesTransaction(txn.txn_id);
      setPrintingTransaction(full || txn);
    } catch {
      setPrintingTransaction(txn);
    }
    setIsPrintModalOpen(true);
  };

  const handleCancel = async (txn: SalesTransaction) => {
    if (
      window.confirm(
        `Are you sure you want to cancel POS bill "${txn.txn_ref_number_char}"? This will void the bill and reverse any stock or ledger impacts.`
      )
    ) {
      const ok = await cancelTransaction(txn.txn_id);
      if (ok) {
        await loadPosTransactions();
      }
    }
  };

  const filteredTxns = useMemo(() => {
    let list = [...transactions];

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
  }, [transactions, statusFilter, customStartDate, customEndDate]);

  const {
    sortState,
    setSortState,
    toggleSort,
    sortedItems: sortedAndFilteredTxns,
  } = useTableSort<SalesTransaction, POSSortCol>(filteredTxns, {
    ref: (t) => t.txn_ref_number_char || '',
    date: (t) => (t.txn_date || '').slice(0, 10),
    customer: (t) => t.customer_name || 'Walk-in Customer',
    total: (t) => t.txn_total_amount || 0,
    received: (t) => t.txn_cash_amount || 0,
    balance: (t) => t.txn_balance_amount || 0,
    status: (t) => t.txn_status || 0,
  });

  useEffect(() => {
    const onCtrlP = () => {
      if (sortedAndFilteredTxns.length > 0) {
        void handleOpenPrint(sortedAndFilteredTxns[0]);
      }
    };
    window.addEventListener('bgs:ctrl-p', onCtrlP);
    return () => window.removeEventListener('bgs:ctrl-p', onCtrlP);
  }, [sortedAndFilteredTxns]);

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'sales-pos',
    filters: {
      searchQuery,
      statusFilter,
      dateFilter,
      customStartDate,
      customEndDate,
      sortKey: sortState.key,
      sortDirection: sortState.direction,
    },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.statusFilter !== undefined) setStatusFilter((f.statusFilter as number | null) ?? null);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.customStartDate === 'string') setCustomStartDate(f.customStartDate);
      if (typeof f.customEndDate === 'string') setCustomEndDate(f.customEndDate);
      if (f.sortKey !== undefined) {
        setSortState({
          key: (f.sortKey as POSSortCol | null) ?? null,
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
    items: sortedAndFilteredTxns,
    onSelect: (txn) => {
      if (txn.txn_status !== TXN_STATUS_CANCELLED) handleOpenEdit(txn);
    },
  });

  const dynamicKpis = useMemo(() => {
    if (stats) {
      return {
        totalAmount: stats.totalSalesAmount || 0,
        receivedAmount: stats.totalReceivedAmount || 0,
        balanceDue: stats.totalBalanceDue || 0,
        count: stats.totalInvoicesCount || 0,
      };
    }
    return { totalAmount: 0, receivedAmount: 0, balanceDue: 0, count: 0 };
  }, [stats]);

  const handleExportXLS = () => {
    const headers = [
      'Reference ID',
      'Date',
      'Customer',
      'Phone',
      'Payment Mode',
      'Total Amount',
      'Received',
      'Balance Due',
      'Status',
    ];
    const rows = sortedAndFilteredTxns.map((t) => [
      t.txn_ref_number_char,
      t.txn_date,
      `"${t.customer_name || 'Walk-in Customer'}"`,
      t.customer_phone || '',
      `"${t.payment_type_name || 'Cash'}"`,
      t.txn_total_amount.toFixed(2),
      t.txn_cash_amount.toFixed(2),
      t.txn_balance_amount.toFixed(2),
      t.txn_status === TXN_STATUS_PAID
        ? 'Paid'
        : t.txn_status === TXN_STATUS_PARTIAL
        ? 'Partial'
        : t.txn_status === TXN_STATUS_CANCELLED
        ? 'Cancelled'
        : 'Unpaid',
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `POS_Sales_Register_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShareRowWhatsApp = (txn: SalesTransaction) => {
    openWhatsAppShare({
      documentType: 'POS_RECEIPT',
      title: `Share POS Bill ${txn.txn_ref_number_char}`,
      refNumber: txn.txn_ref_number_char,
      date: txn.txn_date,
      amount: txn.txn_total_amount,
      balanceDue: txn.txn_balance_amount,
      defaultPartyId: txn.txn_name_id || null,
      defaultPartyName: txn.customer_name || 'Walk-in Customer',
      defaultPhone: txn.customer_phone || '',
      defaultMessage: `Hello ${txn.customer_name || 'Customer'},\n\nHere are your POS bill details from ${activeCompany?.name || 'our store'}:\n• Receipt #: ${txn.txn_ref_number_char}\n• Date: ${txn.txn_date}\n• Total Amount: ${getActiveCurrencySymbol()}${Number(txn.txn_total_amount || 0).toFixed(2)}\n• Amount Received: ${getActiveCurrencySymbol()}${Number(txn.txn_cash_amount || 0).toFixed(2)}${Number(txn.txn_balance_amount || 0) > 0 ? `\n• Balance Due: ${getActiveCurrencySymbol()}${Number(txn.txn_balance_amount).toFixed(2)}` : ''}\n\nThank you for shopping with us!`,
      pdfHtmlBuilder: async () => {
        const full = (await window.api.getSalesTransaction(txn.txn_id)) || txn;
        return buildInvoiceAttachmentHtml({
          transaction: {
            ...full,
            party_name: full.customer_name || 'Walk-in Customer',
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
    void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
      invoiceNumber: txn.txn_ref_number_char || 'POS-Bill',
      docLabel: 'POS Receipt',
      companyName: activeCompany?.name || 'My Business',
      invoiceDate: txn.txn_date,
      totalAmount: Number(txn.txn_total_amount || 0),
      balanceDue: Number(txn.txn_balance_amount || 0),
      partyId: txn.txn_name_id || null,
      customerName: txn.customer_name || 'Walk-in Customer',
      defaultEmail: txn.customer_email || '',
      pdfFileName: txn.txn_ref_number_char || 'POS-Bill',
      isThermal: false,
      paperSize: 'A4',
      pdfHtmlBuilder: async () => {
        const full = (await window.api.getSalesTransaction(txn.txn_id)) || txn;
        return buildInvoiceAttachmentHtml({
          transaction: {
            ...full,
            party_name: full.customer_name || 'Walk-in Customer',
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
    const text = `POS Bill: ${txn.txn_ref_number_char} | Customer: ${txn.customer_name || 'Walk-in Customer'} | Date: ${txn.txn_date} | Mode: ${txn.payment_type_name || 'Cash'} | Total: ${getActiveCurrencySymbol()}${txn.txn_total_amount.toFixed(2)} | Balance Due: ${getActiveCurrencySymbol()}${txn.txn_balance_amount.toFixed(2)}`;
    navigator.clipboard.writeText(text);
    alert('POS bill summary copied to clipboard!');
  };

  if (editingTransaction) {
    return (
      <SaleInvoiceFormView
        onClose={() => {
          const id = lastEditedIdRef.current;
          setEditingTransaction(null);
          restoreAfterOverlay(id);
        }}
        onSuccess={(savedTxn) => {
          if (savedTxn?.txn_id) lastEditedIdRef.current = savedTxn.txn_id;
          setEditingTransaction(null);
          loadPosTransactions();
          restoreAfterOverlay(savedTxn?.txn_id ?? lastEditedIdRef.current);
        }}
        initialDocType={TXN_TYPE_SALE_INVOICE}
        editingTransaction={editingTransaction}
      />
    );
  }

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<Zap className="w-5 h-5" />}
        iconClassName="bg-rose-500/10 text-red-600 border border-rose-500/20"
        title="High-Speed POS Sales"
        subtitle="Fast counter checkouts, walk-in bills, payment modes, receipts, and POS sales history"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={loadPosTransactions}
              className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors inline-flex items-center justify-center"
              title="Refresh POS Sales"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                usePOSStore.getState().startFreshPOSBill();
                setCurrentRoute('pos');
              }}
              title="Start New High-Speed POS Bill (Alt+Z)"
              className="h-9 px-4 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-[13px] shadow-xs transition-all inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Add POS Bill</span>
              <kbd className="hidden sm:inline-block ml-1 text-[10px] bg-red-800/80 px-1.5 py-0.5 rounded font-mono">
                Alt+Z
              </kbd>
            </button>
          </div>
        }
      />

      {/* Dynamic KPI Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total POS Revenue</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {getActiveCurrencySymbol()}{dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Filtered timeframe POS sales</span>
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
            <span className="text-[11px] text-muted-foreground">Collected counter payments</span>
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
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total POS Bills Count</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {dynamicKpis.count}
            </h3>
            <span className="text-[11px] text-muted-foreground">POS bills in active filter</span>
          </div>
          <div className="p-3 bg-primary/10 text-primary rounded-xl">
            <Zap className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Standardized Filter & Action Icons Bar */}
      <AutoWhatsAppToggleBar
        scopeKey="pos_bills"
        subjectLabel="POS bills"
        dateAnchorLabel="bill date"
        className="mb-3"
      />
      <TransactionFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchKeyDown={handleSearchKeyDown}
        searchPlaceholder="Search Reference ID, Customer, Phone..."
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
            module: 'POS_BILLS',
            title: 'POS Bills Analytics',
            sourceRoute: 'sales-pos',
            sourceLabel: 'POS Bills',
            dateFrom: customStartDate,
            dateTo: customEndDate,
          })
        }
        analyticsTitle="Open POS Bills Analytics"
        onExportClick={handleExportXLS}
        exportTitle="Export POS Sales to Excel / CSV"
        onPrintClick={() =>
          setRegisterPrintTarget({
            kind: 'report',
            report: {
              title: 'POS SALES REGISTER',
              dateRange: `${customStartDate} to ${customEndDate}`,
              summaryCards: [
                { label: 'POS Bills', value: `${dynamicKpis.count}` },
                {
                  label: 'Total Sales',
                  value: `${getActiveCurrencySymbol()}${dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                },
              ],
              columns: [
                { key: 'date', label: 'Date', isMono: true },
                { key: 'ref', label: 'Bill #', isMono: true },
                { key: 'customer', label: 'Customer' },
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
                customer: 'TOTAL POS SALES',
                total: `${getActiveCurrencySymbol()}${dynamicKpis.totalAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                received: `${getActiveCurrencySymbol()}${dynamicKpis.receivedAmount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                balance: `${getActiveCurrencySymbol()}${dynamicKpis.balanceDue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              },
            },
          })
        }
        printTitle="Print POS Sales Register"
      >
        {/* Status Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            onClick={() => setStatusFilter(null)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              statusFilter === null
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            All Status
          </button>
          <button
            onClick={() => setStatusFilter(TXN_STATUS_PAID)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              statusFilter === TXN_STATUS_PAID
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-secondary/40 text-emerald-500 hover:bg-secondary'
            }`}
          >
            Paid
          </button>
          <button
            onClick={() => setStatusFilter(TXN_STATUS_PARTIAL)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              statusFilter === TXN_STATUS_PARTIAL
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-secondary/40 text-amber-500 hover:bg-secondary'
            }`}
          >
            Partial
          </button>
          <button
            onClick={() => setStatusFilter(TXN_STATUS_UNPAID)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              statusFilter === TXN_STATUS_UNPAID
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-secondary/40 text-rose-500 hover:bg-secondary'
            }`}
          >
            Unpaid
          </button>
        </div>
      </TransactionFilterBar>

      {/* Main POS Transactions Table */}
      <div className="bg-card border border-border/80 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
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
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-primary" />
                    <span>Loading POS transactions...</span>
                  </td>
                </tr>
              ) : sortedAndFilteredTxns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="font-medium">No POS bills found in this timeframe</p>
                    <p className="text-[10px] mt-0.5 mb-3">
                      Click &quot;Add POS Sale&quot; above to launch the High-Speed POS billing terminal, or expand the date filter.
                    </p>
                    <button
                      onClick={() => setCurrentRoute('pos')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm transition-colors"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Start New POS Sale</span>
                    </button>
                  </td>
                </tr>
              ) : (
                sortedAndFilteredTxns.map((txn, rowIdx) => {
                  const isPaid = txn.txn_status === TXN_STATUS_PAID;
                  const isPartial = txn.txn_status === TXN_STATUS_PARTIAL;
                  const isUnpaid = txn.txn_status === TXN_STATUS_UNPAID;
                  const isCancelled = txn.txn_status === TXN_STATUS_CANCELLED;
                  const isKbActive = kbRowIdx === rowIdx;
                  const fxMeta = resolveTransactionCurrencyMeta(txn, appSettings);
                  const totalDisp = getDualCurrencyCellDisplay(txn.txn_total_amount, fxMeta, txn.txn_foreign_total);
                  const recDisp = getDualCurrencyCellDisplay(txn.txn_cash_amount, fxMeta);
                  const balDisp = getDualCurrencyCellDisplay(txn.txn_balance_amount, fxMeta);

                  return (
                    <tr
                      key={txn.txn_id}
                      data-row-id={txn.txn_id}
                      ref={setKbRowRef(rowIdx)}
                      onMouseEnter={() => setKbRowIdx(rowIdx)}
                      onClick={() => {
                        if (!isCancelled) handleOpenEdit(txn);
                      }}
                      title={isCancelled ? 'Cancelled POS bill' : 'Click to open editable POS bill'}
                      className={`hover:bg-primary/5 transition-colors ${!isCancelled ? 'cursor-pointer' : ''} ${
                        isKbActive ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-foreground">
                        <div>{txn.txn_ref_number_char}</div>
                        <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 font-sans text-[10px] font-medium">
                          POS &bull; {txn.payment_type_name || 'Cash'}
                        </span>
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
                          <button
                            onClick={() => handleOpenPrint(txn)}
                            className="p-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                            title="Print / View POS Receipt"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          <FloatingRowMenu>
                            {(closeMenu) => (
                              <>
                                <div className="p-1 space-y-0.5">
                                  <button
                                    onClick={() => {
                                      closeMenu();
                                      handleOpenPrint(txn);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left rounded-md hover:bg-secondary text-foreground font-medium"
                                  >
                                    <Printer className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                    <span>Print / PDF</span>
                                  </button>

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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <InvoicePrintPreviewModal
        isOpen={isPrintModalOpen}
        onClose={() => {
          setIsPrintModalOpen(false);
          setPrintingTransaction(null);
        }}
        transaction={printingTransaction}
        forceMode={posDefaultPrintMode}
      />

      <UniversalPrintPreviewModal
        target={registerPrintTarget}
        isOpen={Boolean(registerPrintTarget)}
        onClose={() => setRegisterPrintTarget(null)}
      />
    </div>
  );
};
