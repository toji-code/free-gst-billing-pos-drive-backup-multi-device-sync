import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  RefreshCw,
  Search,
  X,
  MessageSquare,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildGenericReportAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import {
  DatePreset,
  useReportsStore,
} from '../../store/reports.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { useBankingStore } from '../../store/banking.store';
import { useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { normalizeRole } from '../../utils/role-permissions';
import {
  REPORT_CATALOG,
  ReportCategory,
  ReportColumnDef,
  ReportKpiItem,
  ReportType,
} from '../../types/reports';
import { PrintableReportData, PrintPreviewTarget } from '../../types/print';
import { exportGstr1GstnExcel } from '../../utils/gstr1-gstn-export';
import { Button } from '../../components/ui/button';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import {
  exportReportToExcel,
  exportReportToPdf,
  exportToCsv,
  printReportView,
} from '../../utils/export-utils';
import { formatDisplayDate } from '../../utils/date';
import {
  BalanceSheetView,
  CashFlowView,
  Gstr1View,
  Gstr2View,
  Gstr3BView,
  NicPayloadInspector,
  ProfitAndLossView,
} from './ReportsCustomViews';
import { EWayBillsHubView } from './EWayBillsHubView';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { TableSkeleton, TopProgressBar, useDeferredLoading } from '../../components/ui/DataLoader';

const inr = (n: number): string =>
  `${getActiveCurrencySymbol()}${(Number(n) || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function formatCellValue(val: any, col: ReportColumnDef): string {
  if (val === undefined || val === null || val === '') return '—';
  if (col.format === 'currency') return inr(Number(val) || 0);
  if (col.format === 'percent') return `${(Number(val) || 0).toFixed(2)}%`;
  if (col.format === 'number') {
    const num = Number(val);
    return Number.isNaN(num) ? String(val) : num.toLocaleString(getBaseCurrencyMeta().locale);
  }
  if (col.format === 'date') {
    return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)
      ? formatDisplayDate(val, val)
      : String(val);
  }
  return String(val);
}

function getBadgeClass(val: string): string {
  const s = val.toLowerCase();
  if (
    s.includes('paid') ||
    s.includes('eligible') && !s.includes('ineligible') ||
    s.includes('cleared') ||
    s.includes('healthy') ||
    s.includes('active') ||
    s.includes('converted') ||
    s.includes('invoiced') ||
    s.includes('generated') ||
    s.includes('inward') ||
    s.includes('receivable') ||
    s.includes('created') ||
    s.includes('ready')
  ) {
    return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
  }
  if (
    s.includes('overdue') ||
    s.includes('cancelled') ||
    s.includes('expired') ||
    s.includes('bounced') ||
    s.includes('out of stock') ||
    s.includes('payable') ||
    s.includes('ineligible') ||
    s.includes('deleted')
  ) {
    return 'bg-rose-500/10 text-rose-500 border-rose-500/20';
  }
  if (s.includes('partial') || s.includes('expiring') || s.includes('pending') || s.includes('low stock') || s.includes('due') || s.includes('edited')) {
    return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
  }
  return 'bg-secondary text-foreground border-border';
}

function kpiToneClass(tone?: ReportKpiItem['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'rose':
      return 'text-rose-500';
    case 'blue':
      return 'text-blue-600 dark:text-blue-400';
    case 'amber':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-foreground';
  }
}

export const ReportsView: React.FC = () => {
  useActiveCurrencySymbol();
  const { activeCompany } = useCompanyStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();
  const [ewayBillFeatureEnabled, setEwayBillFeatureEnabled] = useState(false);

  useEffect(() => {
    const syncEwb = async () => {
      try {
        const res = await window.api?.getApiSettingsConfig?.();
        setEwayBillFeatureEnabled(Boolean(res?.success && res?.config?.ewayBillApi?.featureEnabled));
      } catch {
        setEwayBillFeatureEnabled(false);
      }
    };
    void syncEwb();
    const onChanged = () => void syncEwb();
    window.addEventListener('bgs:api-settings-changed', onChanged);
    return () => window.removeEventListener('bgs:api-settings-changed', onChanged);
  }, []);
  const {
    category,
    report,
    preset,
    startDate,
    endDate,
    isAllTime,
    selectedPartyId,
    selectedItemId,
    selectedBankAccountId,
    selectedStoreId,
    selectedTxnId,
    voucherTypeFilter,
    paymentModeFilter,
    statusFilter,
    loading,
    error,
    activeResult,
    pnl,
    balanceSheet,
    cashFlow,
    gstr1,
    gstr2,
    gstr3b,
    ewayPayload,
    einvoicePayload,
    setReport,
    setDatePreset,
    setDateRange,
    setFyStartMonth,
    setSelectedPartyId,
    setSelectedItemId,
    setSelectedBankAccountId,
    setSelectedStoreId,
    setSelectedTxnId,
    setVoucherTypeFilter,
    setPaymentModeFilter,
    setStatusFilter,
    loadActiveReport,
  } = useReportsStore();

  const { parties, loadParties } = usePartyStore();
  const { items, loadItems } = useItemStore();
  const { accounts, loadAccounts } = useBankingStore();
  const { openEditableTransaction } = useUIStore();
  const { currentUser } = useAuthStore();
  const isAccountantRole = normalizeRole(currentUser?.role) === 'ACCOUNTANT';

  const initialSnap = useMemo(() => getInitialRouteSnapshot('reports'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [stores, setStores] = useState<Array<{ store_id: number; store_name: string }>>([]);
  const [navSearch, setNavSearch] = useState(
    () => (typeof initialSnapFilters?.navSearch === 'string' ? initialSnapFilters.navSearch : '')
  );
  const [tableSearch, setTableSearch] = useState(
    () => (typeof initialSnapFilters?.tableSearch === 'string' ? initialSnapFilters.tableSearch : '')
  );
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [isCategorySidebarCollapsed, setIsCategorySidebarCollapsed] = useState(false);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [visibleReportRows, setVisibleReportRows] = useState<number>(200);
  const showDeferredReportLoader = useDeferredLoading(loading, 120);
  const [anomalyCount, setAnomalyCount] = useState<number>(0);
  const [anomalyBannerDismissed, setAnomalyBannerDismissed] = useState<boolean>(false);
  const [pendingExportModal, setPendingExportModal] = useState<{
    count: number;
    action: () => void;
  } | null>(null);
  const skipNextSearchResetRef = useRef(false);

  useEffect(() => {
    setVisibleReportRows(200);
  }, [report, startDate, endDate, tableSearch, voucherTypeFilter, paymentModeFilter, statusFilter]);

  const fetchAnomalyCount = async (): Promise<number> => {
    try {
      if (!window.api?.getNegativeStockAnomalies) return 0;
      const res = await window.api.getNegativeStockAnomalies();
      const count = res?.success && Array.isArray(res.data) ? res.data.length : 0;
      setAnomalyCount(count);
      return count;
    } catch {
      return 0;
    }
  };

  const runWithAnomalyCheck = (action: () => void) => {
    void fetchAnomalyCount().then((count) => {
      if (count > 0) {
        setPendingExportModal({ count, action });
      } else {
        action();
      }
    });
  };

  useEffect(() => {
    if (initialSnap?.subTab && initialSnap.subTab !== report) {
      skipNextSearchResetRef.current = true;
      setReport(initialSnap.subTab as any);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useRouteNavigationState({
    route: 'reports',
    subTab: report,
    filters: { navSearch, tableSearch },
    onRestore: (snap) => {
      if (snap.subTab && snap.subTab !== report) {
        skipNextSearchResetRef.current = true;
        setReport(snap.subTab as any);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.navSearch === 'string') setNavSearch(f.navSearch);
      if (typeof f.tableSearch === 'string') setTableSearch(f.tableSearch);
    },
  });

  useEffect(() => {
    void loadParties();
    void loadItems();
    void loadAccounts();
    void loadActiveReport();
    void fetchAnomalyCount();
    window.api?.listStores?.().then((list: any[]) => {
      if (Array.isArray(list)) setStores(list);
    }).catch(() => {});
    window.api?.getSettings?.().then((settings: any) => {
      const m = Number(settings?.fy_start_month || settings?.acc_fiscal_year_start_month);
      const d = Number(settings?.fy_start_day) || 1;
      if (m >= 1 && m <= 12) setFyStartMonth(m, d);
    }).catch(() => {});
  }, [loadParties, loadItems, loadAccounts, loadActiveReport, setFyStartMonth]);

  useEffect(() => {
    const onDataChanged = () => {
      void loadActiveReport();
      void fetchAnomalyCount();
    };
    window.addEventListener('bgs:data-changed', onDataChanged);
    return () => window.removeEventListener('bgs:data-changed', onDataChanged);
  }, [loadActiveReport]);

  useEffect(() => {
    if (skipNextSearchResetRef.current) {
      skipNextSearchResetRef.current = false;
      return;
    }
    setTableSearch('');
  }, [report]);

  useEffect(() => {
    if (!selectedPartyId && parties.length > 0) {
      setSelectedPartyId(parties[0].name_id);
    }
  }, [parties, selectedPartyId, setSelectedPartyId]);

  useEffect(() => {
    const goods = items.filter((it) => it.item_type === 1);
    if (!selectedItemId && goods.length > 0) {
      setSelectedItemId(goods[0].item_id);
    }
  }, [items, selectedItemId, setSelectedItemId]);

  useEffect(() => {
    const bankList = accounts.filter((a) => a.account_id > 1 && a.account_type !== 'CASH');
    if (!selectedBankAccountId && bankList.length > 0) {
      setSelectedBankAccountId(bankList[0].account_id);
    }
  }, [accounts, selectedBankAccountId, setSelectedBankAccountId]);

  useEffect(() => {
    if (report === 'eway_bill' && !selectedTxnId && activeResult?.rows?.length) {
      const firstTxnId = Number(activeResult.rows[0]?.txnId || 0);
      if (firstTxnId > 0) setSelectedTxnId(firstTxnId);
    }
  }, [report, selectedTxnId, activeResult, setSelectedTxnId]);

  const activeCatalogItem = useMemo(() => {
    for (const g of REPORT_CATALOG) {
      const found = g.items.find((i) => i.id === report);
      if (found) return found;
    }
    return REPORT_CATALOG[0].items[0];
  }, [report]);

  const filteredCatalog = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return REPORT_CATALOG;
    return REPORT_CATALOG.map((g) => ({
      ...g,
      items: g.items.filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          g.title.toLowerCase().includes(q) ||
          (it.keywords || '').toLowerCase().includes(q)
      ),
    })).filter((g) => g.items.length > 0);
  }, [navSearch]);

  // Filter table rows by inline tableSearch
  const filteredRows = useMemo(() => {
    if (!activeResult) return [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return activeResult.rows;
    return activeResult.rows.filter((row) =>
      activeResult.columns.some((col) =>
        String(row[col.key] ?? '').toLowerCase().includes(q)
      )
    );
  }, [activeResult, tableSearch]);

  // Recalculate totalsRow live when inline search filters rows
  const dynamicTotalsRow = useMemo(() => {
    if (!activeResult || filteredRows.length === 0) return undefined;
    const cols = activeResult.columns;
    const hasSumCol = cols.some((c) => c.sumInTotal);
    if (!hasSumCol && !activeResult.totalsRow) return undefined;
    if (!tableSearch.trim() && activeResult.totalsRow && !hasSumCol) {
      return activeResult.totalsRow;
    }
    const tot: Record<string, any> = {};
    for (const col of cols) {
      if (col.sumInTotal) {
        tot[col.key] = Math.round(
          filteredRows.reduce((s, r) => s + (Number(r[col.key]) || 0), 0) * 100
        ) / 100;
      } else {
        tot[col.key] = '';
      }
    }
    if (cols[0]?.key && !tot[cols[0].key]) {
      tot[cols[0].key] = `TOTAL (${filteredRows.length})`;
    }
    return tot;
  }, [activeResult, filteredRows, tableSearch]);

  const sortExtractors = useMemo(() => {
    const map: Record<string, (row: Record<string, any>) => string | number> = {};
    for (const col of activeResult?.columns || []) {
      map[col.key] = (row: Record<string, any>) => {
        const val = row?.[col.key];
        return typeof val === 'number' ? val : String(val ?? '');
      };
    }
    return map;
  }, [activeResult]);
  const tableSort = useTableSort<Record<string, any>, string>(filteredRows, sortExtractors);

  const bankAccountsOnly = useMemo(
    () => accounts.filter((a) => a.account_id > 1 && a.account_type !== 'CASH'),
    [accounts]
  );

  // Build printable data for active tabular report
  const buildPrintableReport = (): PrintableReportData | null => {
    if (!activeResult) return null;
    const formattedTotals: Record<string, string | number> | undefined = dynamicTotalsRow
      ? Object.fromEntries(
        activeResult.columns.map((c) => [
          c.key,
          dynamicTotalsRow[c.key] !== '' && dynamicTotalsRow[c.key] !== undefined
            ? formatCellValue(dynamicTotalsRow[c.key], c)
            : '',
        ])
      )
      : undefined;

    return {
      title: activeResult.title,
      subtitle: activeResult.subtitle,
      dateRange: isAllTime ? 'All Time' : `${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)}`,
      filtersText: [
        tableSearch ? `Search: "${tableSearch}"` : '',
        voucherTypeFilter !== 'ALL' ? `Voucher: ${voucherTypeFilter}` : '',
        statusFilter !== 'ALL' ? `Status: ${statusFilter}` : '',
        paymentModeFilter !== 'ALL' ? `Payment: ${paymentModeFilter}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      summaryCards: activeResult.kpis.slice(0, 4).map((k) => ({
        label: k.label,
        value: k.value,
      })),
      columns: activeResult.columns.map((c) => ({
        key: c.key,
        label: c.label,
        align: c.align,
        isCurrency: c.format === 'currency',
        isMono: c.format === 'currency' || c.format === 'number' || c.format === 'percent' || c.format === 'date',
      })),
      rows: tableSort.sortedItems.map((row) =>
        Object.fromEntries(
          activeResult.columns.map((c) => [c.key, formatCellValue(row[c.key], c)])
        )
      ),
      totalsRow: formattedTotals,
    };
  };

  // Exports: Excel, CSV, PDF, Print
  const handleExportExcel = () => {
    const fileBase = `${report.toUpperCase()}_${isAllTime ? 'ALL_TIME' : `${startDate}_to_${endDate}`}`;
    if (activeResult) {
      const sheetRows: Record<string, any>[] = tableSort.sortedItems.map((r) => {
        const obj: Record<string, any> = {};
        for (const c of activeResult.columns) {
          obj[c.label] = r[c.key] ?? '';
        }
        return obj;
      });
      if (dynamicTotalsRow) {
        const totObj: Record<string, any> = {};
        for (const c of activeResult.columns) {
          totObj[c.label] = dynamicTotalsRow[c.key] ?? '';
        }
        sheetRows.push(totObj);
      }
      exportReportToExcel(fileBase, [
        { name: activeResult.title.slice(0, 31), data: sheetRows },
        ...(activeResult.kpis.length > 0
          ? [{ name: 'Summary KPIs', data: activeResult.kpis.map((k) => ({ Metric: k.label, Value: k.value })) }]
          : []),
      ]);
      return;
    }

    if (report === 'pnl' && pnl) {
      exportReportToExcel(fileBase, [
        {
          name: 'Trading & P&L',
          data: [
            { Particular: 'Gross Sales', Amount: pnl.tradingAccount.grossSales },
            { Particular: 'Sale Returns', Amount: pnl.tradingAccount.saleReturns },
            { Particular: 'Net Sales Revenue', Amount: pnl.tradingAccount.salesRevenue },
            { Particular: 'Direct Incomes', Amount: pnl.tradingAccount.directIncomes || 0 },
            { Particular: 'Opening Stock', Amount: pnl.tradingAccount.openingStockValue },
            { Particular: 'Net Purchases', Amount: pnl.tradingAccount.purchasesCost },
            { Particular: 'Direct Expenses', Amount: pnl.tradingAccount.directExpenses || 0 },
            { Particular: 'Closing Stock', Amount: pnl.tradingAccount.closingStockValue },
            { Particular: 'COGS', Amount: pnl.tradingAccount.costOfGoodsSold },
            { Particular: 'Gross Profit', Amount: pnl.tradingAccount.grossProfit },
            { Particular: 'Other Incomes', Amount: pnl.pnlAccount.otherIncomes || 0 },
            { Particular: 'Indirect Expenses', Amount: pnl.pnlAccount.totalIndirectExpenses },
            { Particular: 'Net Profit', Amount: pnl.pnlAccount.netProfit },
          ],
        },
        {
          name: 'Indirect Expenses',
          data: pnl.pnlAccount.indirectExpenses.map((e) => ({ Category: e.category_name, Amount: e.amount })),
        },
      ]);
    } else if (report === 'balance_sheet' && balanceSheet) {
      exportReportToExcel(fileBase, [
        {
          name: 'Balance Sheet',
          data: [
            { Side: 'Assets', Head: 'Fixed Assets', Amount: balanceSheet.assets.fixedAssets },
            { Side: 'Assets', Head: 'Closing Stock', Amount: balanceSheet.assets.currentAssets.closingStockValue },
            { Side: 'Assets', Head: 'Sundry Debtors', Amount: balanceSheet.assets.currentAssets.sundryDebtors },
            { Side: 'Assets', Head: 'Cash in Hand', Amount: balanceSheet.assets.currentAssets.cashInHand },
            { Side: 'Assets', Head: 'Bank Balances', Amount: balanceSheet.assets.currentAssets.bankBalances },
            { Side: 'Assets', Head: 'ITC Receivable', Amount: balanceSheet.assets.currentAssets.itcReceivable },
            { Side: 'Assets', Head: 'TDS / Other Current Assets', Amount: balanceSheet.assets.currentAssets.otherCurrentAssets },
            { Side: 'Assets', Head: 'TOTAL ASSETS', Amount: balanceSheet.assets.totalAssets },
            { Side: 'Liabilities', Head: 'Sundry Creditors', Amount: balanceSheet.liabilitiesAndEquity.currentLiabilities.sundryCreditors },
            { Side: 'Liabilities', Head: 'Output GST Payable', Amount: balanceSheet.liabilitiesAndEquity.currentLiabilities.outputGstPayable },
            { Side: 'Liabilities', Head: 'Other Current Liabilities', Amount: balanceSheet.liabilitiesAndEquity.currentLiabilities.otherCurrentLiabilities || 0 },
            { Side: 'Liabilities', Head: 'Loans & Borrowings', Amount: balanceSheet.liabilitiesAndEquity.currentLiabilities.loansAndBorrowings },
            { Side: 'Equity', Head: "Owner's Capital", Amount: balanceSheet.liabilitiesAndEquity.equity.ownersCapital },
            { Side: 'Equity', Head: 'Retained Earnings', Amount: balanceSheet.liabilitiesAndEquity.equity.retainedEarnings },
            { Side: 'Liabilities & Equity', Head: 'TOTAL', Amount: balanceSheet.liabilitiesAndEquity.totalLiabilitiesAndEquity },
          ],
        },
      ]);
    } else if (report === 'cash_flow' && cashFlow) {
      exportReportToExcel(fileBase, [
        {
          name: 'Cash Flow',
          data: [
            { Activity: 'Opening Cash + Bank', Amount: cashFlow.openingCashAndBank },
            { Activity: 'Receipts from Customers', Amount: cashFlow.operatingActivities.receiptsFromCustomers },
            { Activity: 'Payments to Suppliers', Amount: -cashFlow.operatingActivities.paymentsToSuppliers },
            { Activity: 'Operating Expenses Paid', Amount: -cashFlow.operatingActivities.operatingExpensesPaid },
            { Activity: 'Net Operating Cash Flow', Amount: cashFlow.operatingActivities.netOperatingCashFlow },
            { Activity: 'Fixed Asset Purchases', Amount: -cashFlow.investingActivities.fixedAssetPurchases },
            { Activity: 'Net Investing Cash Flow', Amount: cashFlow.investingActivities.netInvestingCashFlow },
            { Activity: 'Capital Introduced', Amount: cashFlow.financingActivities.capitalIntroduced },
            { Activity: 'Drawings / Dividends', Amount: -cashFlow.financingActivities.drawingsOrDividends },
            { Activity: 'Net Financing Cash Flow', Amount: cashFlow.financingActivities.netFinancingCashFlow },
            { Activity: 'Net Change in Cash', Amount: cashFlow.netCashFlow },
            { Activity: 'Closing Cash + Bank', Amount: cashFlow.closingCashAndBank },
          ],
        },
      ]);
    } else if (report === 'gstr1' && gstr1) {
      exportGstr1GstnExcel(gstr1, fileBase);
    } else if (report === 'gstr2' && gstr2) {
      exportReportToExcel(fileBase, [{ name: 'GSTR-2 Inward', data: gstr2.b2bPurchases }]);
    } else if (report === 'gstr3b' && gstr3b) {
      exportReportToExcel(fileBase, [
        {
          name: 'GSTR-3B Summary',
          data: [
            { Table: '3.1(a) Outward Taxable', ...gstr3b.table31_outwardSupplies.taxableOutward },
            { Table: '4 Net ITC Available', ...gstr3b.table4_eligibleItc.netItcAvailable },
            { Table: '6.1 Paid via ITC', ...gstr3b.table61_paymentOfTax.paidThroughItc },
            { Table: '6.1 Cash Payable', ...gstr3b.table61_paymentOfTax.taxPayableInCash },
          ],
        },
      ]);
    }
  };

  const handleExportCsv = () => {
    const fileBase = `${report.toUpperCase()}_${isAllTime ? 'ALL_TIME' : `${startDate}_to_${endDate}`}`;
    if (activeResult) {
      const headers = activeResult.columns.map((c) => c.label);
      const dataRows = tableSort.sortedItems.map((r) =>
        activeResult.columns.map((c) => r[c.key] ?? '')
      );
      if (dynamicTotalsRow) {
        dataRows.push(activeResult.columns.map((c) => dynamicTotalsRow[c.key] ?? ''));
      }
      exportToCsv(fileBase, headers, dataRows);
    } else if (report === 'gstr1' && gstr1) {
      exportToCsv(
        fileBase,
        ['GSTIN', 'Party', 'Invoice #', 'Date', 'POS', 'Rate %', 'Taxable', 'CGST', 'SGST', 'IGST', 'Value'],
        gstr1.b2b.map((r) => [
          r.gstin,
          r.partyName,
          r.invoiceNumber,
          r.invoiceDate,
          r.placeOfSupply,
          r.taxRate,
          r.taxableValue,
          r.cgst,
          r.sgst,
          r.igst,
          r.invoiceValue,
        ])
      );
    } else if (report === 'gstr2' && gstr2) {
      exportToCsv(
        fileBase,
        ['GSTIN', 'Supplier', 'Bill #', 'Date', 'Taxable', 'CGST', 'SGST', 'IGST', 'Value', 'ITC'],
        gstr2.b2bPurchases.map((b) => [
          b.supplierGstin,
          b.supplierName,
          b.billNumber,
          b.billDate,
          b.taxableValue,
          b.cgst,
          b.sgst,
          b.igst,
          b.billValue,
          b.itcEligibility,
        ])
      );
    } else if (report === 'pnl' && pnl) {
      exportToCsv(
        fileBase,
        ['Section', 'Particulars', 'Amount'],
        [
          ['Trading', 'Gross Sales', pnl.tradingAccount.grossSales],
          ['Trading', 'Sale Returns', pnl.tradingAccount.saleReturns],
          ['Trading', 'Net Sales Revenue', pnl.tradingAccount.salesRevenue],
          ['Trading', 'Opening Stock', pnl.tradingAccount.openingStockValue],
          ['Trading', 'Net Purchases', pnl.tradingAccount.purchasesCost],
          ['Trading', 'Closing Stock', pnl.tradingAccount.closingStockValue],
          ['Trading', 'Gross Profit', pnl.tradingAccount.grossProfit],
          ['P&L', 'Other Incomes', pnl.pnlAccount.otherIncomes || 0],
          ['P&L', 'Indirect Expenses', pnl.pnlAccount.totalIndirectExpenses],
          ['P&L', 'Net Profit / (Loss)', pnl.pnlAccount.netProfit],
        ]
      );
    } else if (report === 'balance_sheet' && balanceSheet) {
      exportToCsv(
        fileBase,
        ['Side', 'Account Head', 'Amount'],
        [
          ['Assets', 'Fixed Assets', balanceSheet.assets.fixedAssets],
          ['Assets', 'Closing Stock', balanceSheet.assets.currentAssets.closingStockValue],
          ['Assets', 'Sundry Debtors', balanceSheet.assets.currentAssets.sundryDebtors],
          ['Assets', 'Cash in Hand', balanceSheet.assets.currentAssets.cashInHand],
          ['Assets', 'Bank Balances', balanceSheet.assets.currentAssets.bankBalances],
          ['Assets', 'ITC Receivable', balanceSheet.assets.currentAssets.itcReceivable],
          ['Assets', 'TDS / Other Current Assets', balanceSheet.assets.currentAssets.otherCurrentAssets],
          ['Assets', 'TOTAL ASSETS', balanceSheet.assets.totalAssets],
          ['Liabilities', 'Sundry Creditors', balanceSheet.liabilitiesAndEquity.currentLiabilities.sundryCreditors],
          ['Liabilities', 'Output GST Payable', balanceSheet.liabilitiesAndEquity.currentLiabilities.outputGstPayable],
          ['Liabilities', 'Other Current Liabilities', balanceSheet.liabilitiesAndEquity.currentLiabilities.otherCurrentLiabilities || 0],
          ['Liabilities', 'Loans & Borrowings', balanceSheet.liabilitiesAndEquity.currentLiabilities.loansAndBorrowings],
          ['Equity', "Owner's Capital", balanceSheet.liabilitiesAndEquity.equity.ownersCapital],
          ['Equity', 'Retained Earnings', balanceSheet.liabilitiesAndEquity.equity.retainedEarnings],
          ['Liabilities & Equity', 'TOTAL LIABILITIES & EQUITY', balanceSheet.liabilitiesAndEquity.totalLiabilitiesAndEquity],
        ]
      );
    } else if (report === 'cash_flow' && cashFlow) {
      exportToCsv(
        fileBase,
        ['Activity', 'Amount'],
        [
          ['Opening Cash + Bank', cashFlow.openingCashAndBank],
          ['Receipts from Customers', cashFlow.operatingActivities.receiptsFromCustomers],
          ['Payments to Suppliers', -cashFlow.operatingActivities.paymentsToSuppliers],
          ['Operating Expenses Paid', -cashFlow.operatingActivities.operatingExpensesPaid],
          ['Net Operating Cash Flow', cashFlow.operatingActivities.netOperatingCashFlow],
          ['Net Investing Cash Flow', cashFlow.investingActivities.netInvestingCashFlow],
          ['Net Financing Cash Flow', cashFlow.financingActivities.netFinancingCashFlow],
          ['Net Cash Change', cashFlow.netCashFlow],
          ['Closing Cash + Bank', cashFlow.closingCashAndBank],
        ]
      );
    } else if (report === 'gstr3b' && gstr3b) {
      exportToCsv(
        fileBase,
        ['Table', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Cess'],
        [
          ['3.1(a) Outward Taxable', gstr3b.table31_outwardSupplies.taxableOutward.taxableValue, gstr3b.table31_outwardSupplies.taxableOutward.igst, gstr3b.table31_outwardSupplies.taxableOutward.cgst, gstr3b.table31_outwardSupplies.taxableOutward.sgst, gstr3b.table31_outwardSupplies.taxableOutward.cess],
          ['4 Net ITC Available', 0, gstr3b.table4_eligibleItc.netItcAvailable.igst, gstr3b.table4_eligibleItc.netItcAvailable.cgst, gstr3b.table4_eligibleItc.netItcAvailable.sgst, gstr3b.table4_eligibleItc.netItcAvailable.cess],
          ['6.1 Paid Through ITC', 0, gstr3b.table61_paymentOfTax.paidThroughItc.igst, gstr3b.table61_paymentOfTax.paidThroughItc.cgst, gstr3b.table61_paymentOfTax.paidThroughItc.sgst, gstr3b.table61_paymentOfTax.paidThroughItc.cess],
          ['6.1 Cash Payable', 0, gstr3b.table61_paymentOfTax.taxPayableInCash.igst, gstr3b.table61_paymentOfTax.taxPayableInCash.cgst, gstr3b.table61_paymentOfTax.taxPayableInCash.sgst, gstr3b.table61_paymentOfTax.taxPayableInCash.cess],
        ]
      );
    } else {
      void exportReportToPdf(fileBase);
    }
  };

  const handleShareWhatsApp = () => {
    const compName = activeCompany?.name || 'Our Business';
    const rangeLabel = isAllTime
      ? 'All Time'
      : `${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)}`;
    const printable = buildPrintableReport();
    const summaryText = printable?.summaryCards
      ?.map((c) => `• ${c.label}: ${c.value}`)
      .join('\n');

    openWhatsAppShare({
      documentType: 'REPORT',
      title: `Share Report — ${activeCatalogItem.label}`,
      refNumber: activeCatalogItem.label.replace(/\s+/g, '_'),
      defaultMessage: `*${activeCatalogItem.label}* — ${compName}\nPeriod: ${rangeLabel}${summaryText ? `\n\n${summaryText}` : ''}`,
      pdfHtmlBuilder: () => {
        if (printable) {
          return buildGenericReportAttachmentHtml({
            title: printable.title,
            subtitle: `${printable.subtitle || ''}${printable.dateRange ? ` (${printable.dateRange})` : ''}`.trim(),
            companyName: compName,
            companyPhone: (activeCompany as any)?.phone || '',
            companyGstin: (activeCompany as any)?.gstin || '',
            summaryPairs: printable.summaryCards?.map((c) => ({ label: c.label, value: c.value })),
            columns: printable.columns.map((c) => ({ key: c.key, label: c.label, align: c.align })),
            rows: printable.rows,
            totalsRow: printable.totalsRow,
          });
        }
        const dom = document.getElementById('reports-printable-area');
        return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${activeCatalogItem.label}</title><style>@page{size:A4 portrait;margin:10mm;}body{font-family:Inter,sans-serif;font-size:12px;color:#0f172a;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left;}</style></head><body><h2>${compName} — ${activeCatalogItem.label}</h2><p>${rangeLabel}</p>${dom ? dom.innerHTML : ''}</body></html>`;
      },
      pdfFileName: `${report}_${startDate}_${endDate}`,
    });
  };

  const handlePrint = () => {
    const printable = buildPrintableReport();
    if (printable) {
      setPrintTarget({ kind: 'report', report: printable });
    } else {
      void printReportView(activeCatalogItem.label);
    }
  };

  useEffect(() => {
    const onCtrlP = () => {
      void printReportView(activeCatalogItem.label);
    };
    window.addEventListener('bgs:ctrl-p', onCtrlP);
    return () => window.removeEventListener('bgs:ctrl-p', onCtrlP);
  }, [activeCatalogItem.label]);

  const handleRowPrint = async (row: Record<string, any>) => {
    if (!row.txnId || !row.txnType) return;
    const tp = Number(row.txnType);
    try {
      if (tp === 2 || tp === 23 || tp === 28) {
        const res = await window.api.getPurchaseTransaction(row.txnId);
        if (res) {
          setPrintTarget({ kind: 'purchase', transaction: res });
          return;
        }
      } else if ([1, 101, 21, 24, 27, 30, 83].includes(tp)) {
        const res = await window.api.getSalesTransaction(row.txnId);
        if (res) {
          setPrintTarget({ kind: 'sale', transaction: res });
          return;
        }
      }
      if (!isAccountantRole) {
        openEditableTransaction(row.txnId, tp);
      }
    } catch {
      if (!isAccountantRole) {
        openEditableTransaction(row.txnId, tp);
      }
    }
  };

  const isCustomStructuredView = ['pnl', 'balance_sheet', 'cash_flow', 'gstr1', 'gstr2', 'gstr3b', 'eway_bill'].includes(report);
  const totalReportsCount = REPORT_CATALOG.reduce((s, g) => s + g.items.length, 0);

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden flex flex-col md:flex-row min-h-full text-foreground">
      {/* 1. LEFT REPORT NAVIGATOR RAIL (Collapsible, Expanded by Default) */}
      {!isCategorySidebarCollapsed && (
        <aside className="w-full md:w-72 border-r border-border bg-card/40 flex flex-col shrink-0 md:sticky md:top-0 md:self-start md:max-h-[calc(100vh-5.5rem)]">
          <div className="p-3.5 border-b border-border space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-foreground min-w-0">
                <FileBarChart2 className="w-5 h-5 text-primary shrink-0" />
                <span className="truncate">Reports &amp; Analytics</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold">
                  {totalReportsCount}
                </span>
                <button
                  type="button"
                  onClick={() => setIsCategorySidebarCollapsed(true)}
                  title="Collapse Reports Category Sidebar"
                  className="p-1 rounded-lg border border-border bg-background/80 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-muted-foreground" />
            <input
              type="text"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder={`Search ${totalReportsCount} reports...`}
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg bg-secondary border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {navSearch && (
              <button
                type="button"
                onClick={() => setNavSearch('')}
                className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div data-scroll-key="reports-nav-list" className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
          {filteredCatalog.map((group) => {
            const isCollapsed = !navSearch && Boolean(collapsedCats[group.category]);
            const hasActiveChild = group.items.some((i) => i.id === report);
            return (
              <div key={group.category} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedCats((prev) => ({ ...prev, [group.category]: !prev[group.category] }))
                  }
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[10.5px] uppercase tracking-wider font-bold transition-colors ${hasActiveChild || category === group.category
                    ? 'text-primary bg-primary/5'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
                    }`}
                >
                  <span>{group.title}</span>
                  {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                {!isCollapsed && (
                  <div className="space-y-0.5 pl-1">
                    {group.items.map((item) => {
                      const active = report === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setReport(item.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-between ${active
                            ? 'bg-primary text-primary-foreground font-semibold shadow-xs'
                            : 'text-foreground/85 hover:bg-secondary'
                            }`}
                        >
                          <span className="truncate">{item.label}</span>
                          {active && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </aside>
      )}

      {/* 2. MAIN REPORT WORKSPACE (Full-Page Natural Scroll) */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Unified Filter & Export Header */}
        <div className="p-4 border-b border-border bg-card/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Sidebar Expand Pill + Time Presets */}
            <div className="flex flex-wrap items-center gap-2">
              {isCategorySidebarCollapsed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCategorySidebarCollapsed(false)}
                  className="h-8 gap-1.5 text-xs font-semibold shrink-0"
                  title="Expand Reports Category Sidebar"
                >
                  <PanelLeftOpen className="w-3.5 h-3.5 text-primary" />
                  <span>Reports Menu ({totalReportsCount})</span>
                </Button>
              )}
              <div className="flex flex-wrap items-center gap-1 bg-secondary/80 rounded-xl p-1 border border-border">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'this_week', label: 'This Week' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_month', label: 'Last Month' },
                  { id: 'this_quarter', label: 'Quarter' },
                  { id: 'half_year', label: 'Half Year' },
                  { id: 'this_fy', label: activeCompany?.fiscalYearLabel || 'This FY' },
                  { id: 'all_time', label: 'All Time' },
                ] as { id: DatePreset; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDatePreset(p.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${preset === p.id
                    ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  {p.label}
                </button>
              ))}
              </div>
            </div>

            {/* Dual Date Pickers + Refresh */}
            <div className="flex items-center gap-2">
              <DateRangePickers
                startDate={startDate}
                endDate={endDate}
                onStartChange={(d) => setDateRange(d, endDate)}
                onEndChange={(d) => setDateRange(startDate, d)}
                variant="pill"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => loadActiveReport()}
                disabled={loading}
                className="h-8 gap-1.5 text-xs"
                title="Re-query SQLite Report"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
            </div>
          </div>

          {/* Export Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-border/50">
            <div className="text-xs text-muted-foreground">
              Active Report: <strong className="text-foreground">{activeCatalogItem.label}</strong>
              <span className="mx-2 text-border">|</span>
              Range:{' '}
              <span className="font-mono text-foreground">
                {isAllTime ? 'All Time' : `${formatDisplayDate(startDate)} → ${formatDisplayDate(endDate)}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => runWithAnomalyCheck(handleExportExcel)} className="h-8 gap-1.5 text-xs">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                <span>Export Excel</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => runWithAnomalyCheck(handleExportCsv)} className="h-8 gap-1.5 text-xs">
                <FileText className="w-3.5 h-3.5 text-sky-500" />
                <span>Export CSV</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => runWithAnomalyCheck(() => exportReportToPdf(`${report}_${startDate}_${endDate}`))}
                className="h-8 gap-1.5 text-xs"
              >
                <Download className="w-3.5 h-3.5 text-indigo-500" />
                <span>Save PDF</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleShareWhatsApp}
                className="h-8 gap-1.5 text-xs text-emerald-600 border-emerald-500/40 hover:bg-emerald-500/10"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </Button>
              <Button size="sm" onClick={() => runWithAnomalyCheck(handlePrint)} className="h-8 gap-1.5 text-xs">
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Report Body Content */}
        <TopProgressBar active={showDeferredReportLoader} />
        <div id="reports-printable-area" className="p-6 space-y-5">
          {error && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!anomalyBannerDismissed &&
            anomalyCount > 0 &&
            ['gstr1', 'gstr2', 'gstr3b', 'gstr9', 'hsn_summary', 'sale_summary_hsn'].includes(report) && (
              <div className="no-print p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong>{anomalyCount}</strong> negative stock anomaly line{anomalyCount === 1 ? '' : 's'} detected.
                    Trimming them later may change GST &amp; report totals.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => useUIStore.getState().setCurrentRoute('negative-stock-anomalies')}
                    className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors"
                  >
                    Review Anomalies →
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnomalyBannerDismissed(true)}
                    className="p-1 rounded hover:bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    title="Dismiss banner"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

          {/* Contextual Filters & Inline Search inside Report Card */}
          <div className="no-print bg-card border border-border rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Inline Search */}
              <div className="relative w-64 sm:w-72">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search within report..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg bg-secondary border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                {tableSearch && (
                  <button
                    type="button"
                    onClick={() => setTableSearch('')}
                    className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Dynamic Entity Pickers */}
              {activeCatalogItem.needsPartySelector && (
                <ModernSelect
                  value={selectedPartyId || ''}
                  onChange={(e) => setSelectedPartyId(Number(e.target.value))}
                  className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {parties.map((p) => (
                    <option key={p.name_id} value={p.name_id}>
                      {p.full_name}
                    </option>
                  ))}
                </ModernSelect>
              )}

              {activeCatalogItem.needsItemSelector && (
                <ModernSelect
                  value={selectedItemId || ''}
                  onChange={(e) => setSelectedItemId(Number(e.target.value))}
                  className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {items
                    .filter((it) => it.item_type === 1)
                    .map((it) => (
                      <option key={it.item_id} value={it.item_id}>
                        {it.item_name}
                      </option>
                    ))}
                </ModernSelect>
              )}

              {activeCatalogItem.needsBankSelector && (
                <ModernSelect
                  value={selectedBankAccountId || ''}
                  onChange={(e) => setSelectedBankAccountId(Number(e.target.value))}
                  className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {bankAccountsOnly.map((b) => (
                    <option key={b.account_id} value={b.account_id}>
                      {b.account_name} {b.bank_name ? `(${b.bank_name})` : ''}
                    </option>
                  ))}
                </ModernSelect>
              )}

              {activeCatalogItem.needsStoreSelector && (
                <ModernSelect
                  value={selectedStoreId || ''}
                  onChange={(e) => setSelectedStoreId(e.target.value ? Number(e.target.value) : undefined)}
                  className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">All Godowns / Warehouses</option>
                  {stores.map((st) => (
                    <option key={st.store_id} value={st.store_id}>
                      {st.store_name}
                    </option>
                  ))}
                </ModernSelect>
              )}

              {/* Voucher Type Filter */}
              {activeCatalogItem.needsVoucherFilter && (
                <ModernSelect
                  value={voucherTypeFilter}
                  onChange={(e) => setVoucherTypeFilter(e.target.value)}
                  className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="ALL">All Voucher Types</option>
                  <option value="SALE">Sale / POS Invoices</option>
                  <option value="PURCHASE">Purchase Bills</option>
                  <option value="PAYMENT_IN">Payment-In</option>
                  <option value="PAYMENT_OUT">Payment-Out</option>
                  <option value="EXPENSE">Expenses</option>
                  <option value="CREDIT_NOTE">Credit Notes (Sale Return)</option>
                  <option value="DEBIT_NOTE">Debit Notes (Pur. Return)</option>
                  <option value="SALE_ORDER">Sale Orders</option>
                  <option value="PURCHASE_ORDER">Purchase Orders</option>
                  <option value="DELIVERY_CHALLAN">Delivery Challans</option>
                  <option value="ESTIMATE">Estimates / Proforma</option>
                  <option value="CONTRA">Contra Transfers</option>
                  <option value="JV">Accounting Journal (JV)</option>
                </ModernSelect>
              )}

              {/* Payment Mode & Status Filter */}
              {activeCatalogItem.needsStatusFilter && (
                <>
                  {(report === 'sale_register' || report === 'purchase_register' || report === 'all_transactions') && (
                    <ModernSelect
                      value={paymentModeFilter}
                      onChange={(e) => setPaymentModeFilter(e.target.value)}
                      className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="ALL">All Payment Modes</option>
                      <option value="Cash">Cash</option>
                      <option value="UPI / QR">UPI / QR</option>
                      <option value="Bank Transfer / NEFT">Bank Transfer / NEFT</option>
                      <option value="Credit / Debit Card">Credit / Debit Card</option>
                      <option value="Cheque">Cheque</option>
                    </ModernSelect>
                  )}

                  <ModernSelect
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="h-8 text-xs bg-secondary border border-border rounded-lg px-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="ALL">All Statuses</option>
                    {['sale_orders_summary', 'purchase_orders_summary', 'delivery_challans_summary'].includes(report) ? (
                      <>
                        <option value="OPEN">Open / Pending</option>
                        <option value="CONVERTED">Converted / Invoiced</option>
                        <option value="OVERDUE">Overdue</option>
                        <option value="CANCELLED">Cancelled</option>
                      </>
                    ) : (
                      <>
                        <option value="PAID">Paid</option>
                        <option value="PARTIAL">Partial</option>
                        <option value="UNPAID">Unpaid</option>
                        <option value="OVERDUE">Overdue</option>
                        {report === 'all_transactions' && <option value="CANCELLED">Cancelled</option>}
                      </>
                    )}
                  </ModernSelect>
                </>
              )}
            </div>

            {activeResult && (
              <div className="text-xs font-mono text-muted-foreground">
                Showing <strong className="text-foreground">{tableSort.sortedItems.length}</strong> of{' '}
                {activeResult.rows.length} rows
              </div>
            )}
          </div>

          {/* 1. Custom Financial & GST Structured Statements */}
          {report === 'pnl' && pnl && <ProfitAndLossView pnl={pnl} query={tableSearch} />}
          {report === 'balance_sheet' && balanceSheet && <BalanceSheetView bs={balanceSheet} />}
          {report === 'cash_flow' && cashFlow && <CashFlowView cashFlow={cashFlow} />}
          {report === 'gstr1' && gstr1 && (
            <Gstr1View gstr1={gstr1} query={tableSearch} companyGstin={(activeCompany as any)?.gstin || ''} />
          )}
          {report === 'gstr2' && gstr2 && <Gstr2View gstr2={gstr2} query={tableSearch} />}
          {report === 'gstr3b' && gstr3b && <Gstr3BView gstr3b={gstr3b} />}
          {report === 'eway_bill' && (
            <div className="space-y-3">
              {ewayBillFeatureEnabled ? (
                <EWayBillsHubView startDate={startDate} endDate={endDate} query={tableSearch} />
              ) : (
                <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-2">
                  <div className="text-sm font-bold text-foreground">E-Way Bill Module is OFF</div>
                  <p className="text-xs text-muted-foreground">
                    Enable E-Way Bill in <strong>Settings → E-Way Bill</strong> to access Form GST EWB-01 and bulk NIC JSON export.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 2. Unified Sortable SQLite Report Renderer (50+ Reports) */}
          {!isCustomStructuredView && activeResult && (
            <div className="space-y-4">
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-foreground">{activeResult.title}</h2>
                  <p className="text-xs text-muted-foreground">{activeResult.subtitle}</p>
                </div>
              </div>

              {/* 4-Card Dynamic KPI Strip */}
              {activeResult.kpis.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {activeResult.kpis.map((k, idx) => (
                    <div key={idx} className="p-3.5 rounded-xl border border-border bg-card shadow-2xs">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {k.label}
                      </div>
                      <div className={`text-base font-bold font-mono mt-1 ${kpiToneClass(k.tone)}`}>
                        {k.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Sortable Data Table */}
              <div className="border border-border rounded-xl bg-card shadow-xs overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-secondary/70 text-muted-foreground uppercase text-[10.5px] font-semibold border-b border-border sticky top-0 z-10">
                    <tr>
                      {activeResult.columns.map((col) =>
                        col.sortable !== false ? (
                          <SortableTh
                            key={col.key}
                            label={col.label}
                            sortKey={col.key}
                            sortState={tableSort.sortState}
                            onSort={tableSort.toggleSort}
                            align={col.align}
                          />
                        ) : (
                          <th
                            key={col.key}
                            className={`py-2.5 px-3 ${col.align === 'right'
                              ? 'text-right'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                              }`}
                          >
                            {col.label}
                          </th>
                        )
                      )}
                      {tableSort.sortedItems.some((r) => Boolean(r.txnId)) && (
                        <th className="no-print py-2.5 px-3 text-right">Actions</th>
                      )}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-border/60">
                    {loading && tableSort.sortedItems.length === 0 ? (
                      <tr>
                        <td colSpan={activeResult.columns.length + 1} className="p-0">
                          {showDeferredReportLoader ? (
                            <TableSkeleton rows={8} cols={Math.min(7, activeResult.columns.length)} label="Loading report..." />
                          ) : (
                            <div className="h-[220px]" />
                          )}
                        </td>
                      </tr>
                    ) : tableSort.sortedItems.length === 0 ? (
                      <tr>
                        <td colSpan={activeResult.columns.length + 1} className="py-12 text-center text-muted-foreground">
                          No records found for this date range and filter criteria.
                        </td>
                      </tr>
                    ) : (
                      tableSort.sortedItems.slice(0, visibleReportRows).map((row, rIdx) => {
                        const isInteractive = Boolean(row.txnId && row.txnType);
                        return (
                          <tr
                            key={row.txnId ? `${row.txnId}-${rIdx}` : rIdx}
                            data-row-id={row.txnId || undefined}
                            onClick={() => {
                              if (isInteractive) {
                                if (report === 'eway_bill') {
                                  setSelectedTxnId(row.txnId);
                                } else if (isAccountantRole) {
                                  void handleRowPrint(row);
                                } else {
                                  openEditableTransaction(row.txnId, row.txnType);
                                }
                              }
                            }}
                            className={`hover:bg-primary/5 transition-colors ${isInteractive ? 'cursor-pointer' : ''
                              }`}
                            title={
                              report === 'eway_bill' && isInteractive
                                ? 'Click to inspect NIC E-Way Bill / E-Invoice JSON'
                                : isInteractive
                                  ? 'Click to open editable bill / voucher'
                                  : undefined
                            }
                          >
                            {activeResult.columns.map((col) => {
                              const rawVal = row[col.key];
                              const text = formatCellValue(rawVal, col);
                              const alignCls =
                                col.align === 'right'
                                  ? 'text-right'
                                  : col.align === 'center'
                                    ? 'text-center'
                                    : 'text-left';
                              const monoCls =
                                col.format === 'currency' ||
                                  col.format === 'number' ||
                                  col.format === 'percent' ||
                                  col.format === 'date'
                                  ? 'font-mono'
                                  : '';

                              return (
                                <td key={col.key} className={`py-2.5 px-3 ${alignCls} ${monoCls}`}>
                                  {col.format === 'badge' ? (
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-md border text-[10.5px] font-semibold whitespace-nowrap ${getBadgeClass(text)}`}
                                    >
                                      {text}
                                    </span>
                                  ) : col.format === 'currency' && Number(rawVal) < 0 ? (
                                    <span className="text-rose-500 font-semibold">{text}</span>
                                  ) : (
                                    <span>{text}</span>
                                  )}
                                </td>
                              );
                            })}

                            {tableSort.sortedItems.some((r) => Boolean(r.txnId)) && (
                              <td className="no-print py-2 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                                {isInteractive && (
                                  <div className="inline-flex items-center gap-1">
                                    {!isAccountantRole && (
                                      <button
                                        type="button"
                                        onClick={() => openEditableTransaction(row.txnId, row.txnType)}
                                        className="p-1.5 rounded-md hover:bg-secondary text-muted-foreground hover:text-primary"
                                        title="Open Voucher"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleRowPrint(row)}
                                      className="p-1.5 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground"
                                      title="Print Voucher"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>

                  {dynamicTotalsRow && (
                    <tfoot>
                      <tr className="bg-secondary/80 border-t-2 border-border font-bold text-foreground">
                        {activeResult.columns.map((col) => {
                          const v = dynamicTotalsRow[col.key];
                          const text =
                            v !== '' && v !== undefined && v !== null
                              ? col.sumInTotal
                                ? formatCellValue(v, col)
                                : String(v)
                              : '';
                          return (
                            <td
                              key={col.key}
                              className={`py-2.5 px-3 ${col.align === 'right'
                                ? 'text-right'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                                } ${col.sumInTotal ? 'font-mono' : ''}`}
                            >
                              {text}
                            </td>
                          );
                        })}
                        {tableSort.sortedItems.some((r) => Boolean(r.txnId)) && <td />}
                      </tr>
                    </tfoot>
                  )}
                </table>
                {tableSort.sortedItems.length > visibleReportRows && (
                  <div className="no-print flex items-center justify-between px-4 py-2.5 border-t border-border bg-secondary/40 text-xs">
                    <span className="text-muted-foreground tabular-nums">
                      Showing {Math.min(visibleReportRows, tableSort.sortedItems.length).toLocaleString()} of{' '}
                      {tableSort.sortedItems.length.toLocaleString()} rows (Exports include all rows)
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setVisibleReportRows((c) => c + 200)}
                      className="h-7 text-xs font-semibold"
                    >
                      Show 200 More
                    </Button>
                  </div>
                )}
              </div>

              {/* Optional NIC E-Way Bill & E-Invoice JSON Inspector for eway_bill */}
              {report === 'eway_bill' && (
                <NicPayloadInspector
                  ewayPayload={ewayPayload}
                  einvoicePayload={einvoicePayload}
                  selectedTxnId={selectedTxnId || tableSort.sortedItems[0]?.txnId}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Non-Blocking Negative Stock Anomaly Warning Modal */}
      {pendingExportModal && (
        <div
          className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPendingExportModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="anomaly-warn-title"
            className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 id="anomaly-warn-title" className="text-sm font-bold text-foreground">
                  Negative Stock Anomalies Detected
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">{pendingExportModal.count}</strong> item line
                  {pendingExportModal.count === 1 ? '' : 's'} have negative stock anomalies. If you trim
                  them later, GSTR-1 and report totals may change. Would you like to review them before
                  exporting?
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 text-xs"
                onClick={() => setPendingExportModal(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 text-xs"
                onClick={() => {
                  const fn = pendingExportModal.action;
                  setPendingExportModal(null);
                  fn();
                }}
              >
                Continue Anyway
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-9 text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                onClick={() => {
                  setPendingExportModal(null);
                  useUIStore.getState().setCurrentRoute('negative-stock-anomalies');
                }}
              >
                Fix Anomalies →
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Universal Print Preview Modal */}
      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
