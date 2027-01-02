import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Scale,
  Plus,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Printer,
  FileCode2,
  Edit2,
  Trash2,
  Copy,
  TrendingUp,
  TrendingDown,
  Building2,
  Landmark,
  Layers,
  ShieldCheck,
  Search,
  X,
  MessageSquare,
} from 'lucide-react';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildGenericReportAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { useLedgerStore } from '../../store/ledger.store';
import { useCompanyStore } from '../../store/company.store';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { normalizeRole } from '../../utils/role-permissions';
import { toLocalYMD } from '../../utils/date';
import {
  ACCOUNTING_VOUCHER_META,
  AccountingVoucherKind,
  AccountCategory,
  ChartOfAccount,
  CreateAccountInput,
  DayBookItem,
  JournalEntry,
  TrialBalanceItem,
} from '../../types/ledger';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import {
  TransactionFilterBar,
  StandardDatePreset,
  getPresetDateRange,
  resolveConfiguredDatePreset,
} from '../../components/common/TransactionFilterBar';
import { useAppSettingsStore } from '../../store/settings.store';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { FloatingRowMenu } from '../../components/common/FloatingRowMenu';
import { PrintPreviewTarget } from '../../types/print';
import { exportReportToExcel, exportToCsv, exportTallyXml } from '../../utils/export-utils';
import { AccountingVoucherModal } from './AccountingVoucherModal';
import {
  AuditAndTaxTab,
  BalanceSheetTab,
  BankReconciliationTab,
  ProfitAndLossTab,
} from './AccountingReportsTabs';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta } from '../../utils/currency';

type AccountingTab =
  | 'daybook'
  | 'chart'
  | 'trial'
  | 'pnl'
  | 'balance_sheet'
  | 'brs'
  | 'audit';

const ALL_VOUCHER_KINDS: AccountingVoucherKind[] = ['JV', 'CNTR', 'RCPT', 'PYMT', 'DN', 'CN', 'S-JV', 'P-JV'];

const VOUCHER_FILTER_PILLS: Array<{ id: string; label: string }> = [
  { id: 'ALL', label: 'All Vouchers' },
  { id: 'JV', label: 'Journal (JV)' },
  { id: 'CNTR', label: 'Contra' },
  { id: 'RCPT', label: 'Receipt' },
  { id: 'PYMT', label: 'Payment' },
  { id: 'DN', label: 'Debit Note' },
  { id: 'CN', label: 'Credit Note' },
  { id: 'S-JV', label: 'Sales' },
  { id: 'P-JV', label: 'Purchases' },
];

const SCHEDULE_CATEGORY_ORDER: Array<{ key: AccountCategory; label: string; colorClass: string }> = [
  { key: 'ASSET', label: 'Assets', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  { key: 'LIABILITY', label: 'Liabilities', colorClass: 'text-rose-500' },
  { key: 'EQUITY', label: 'Capital & Reserves', colorClass: 'text-indigo-600 dark:text-indigo-400' },
  { key: 'INCOME', label: 'Income / Revenue', colorClass: 'text-blue-600 dark:text-blue-400' },
  { key: 'EXPENSE', label: 'Expenses & COGS', colorClass: 'text-amber-600 dark:text-amber-400' },
];

const fmtINR = (val: number) =>
  `${getActiveCurrencySymbol()}${Math.abs(Number(val) || 0).toLocaleString(getBaseCurrencyMeta().locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const AccountingView: React.FC = () => {
  const {
    accounts,
    trialBalance,
    dayBook,
    financialStatements,
    bankReconciliation,
    auditLogs,
    currentLedger,
    loading,
    error: ledgerError,
    selectedAccountId,
    setSelectedAccountId,
    loadAccounts,
    loadTrialBalance,
    loadDayBook,
    loadAccountLedger,
    loadFinancialStatements,
    loadAuditLogs,
    createAccount,
    updateAccount,
    deleteJournalEntry,
    getJournalEntry,
  } = useLedgerStore();

  const { activeCompany } = useCompanyStore();
  const { openEditableTransaction, setCurrentSubTab, pendingScrollRestore, goBack } = useUIStore();
  const { currentUser } = useAuthStore();
  const isAccountantRole = normalizeRole(currentUser?.role) === 'ACCOUNTANT';

  const [activeTab, setActiveTab] = useState<AccountingTab>(() => {
    const st = useUIStore.getState();
    const restored =
      st.pendingScrollRestore?.route === 'accounting'
        ? st.pendingScrollRestore.subTab
        : st.routeHistory[st.routeHistory.length - 1]?.route === 'accounting'
          ? st.routeHistory[st.routeHistory.length - 1]?.subTab
          : undefined;
    if (
      restored === 'daybook' ||
      restored === 'chart' ||
      restored === 'trial' ||
      restored === 'pnl' ||
      restored === 'balance_sheet' ||
      restored === 'brs' ||
      restored === 'audit'
    ) {
      return restored;
    }
    return 'daybook';
  });

  useEffect(() => {
    const r = pendingScrollRestore?.route === 'accounting' ? pendingScrollRestore.subTab : undefined;
    if (
      r === 'daybook' ||
      r === 'chart' ||
      r === 'trial' ||
      r === 'pnl' ||
      r === 'balance_sheet' ||
      r === 'brs' ||
      r === 'audit'
    ) {
      setActiveTab(r);
    }
  }, [pendingScrollRestore]);

  useEffect(() => {
    setCurrentSubTab(activeTab);
  }, [activeTab, setCurrentSubTab]);

  // Top split dropdown for "+ New Accounting Voucher"
  const [showVoucherMenu, setShowVoucherMenu] = useState(false);
  const voucherMenuRef = useRef<HTMLDivElement>(null);

  // Voucher Builder Modal state
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [voucherModalKind, setVoucherModalKind] = useState<AccountingVoucherKind>('JV');
  const [editingVoucher, setEditingVoucher] = useState<JournalEntry | null>(null);
  const [duplicateVoucher, setDuplicateVoucher] = useState<JournalEntry | null>(null);

  // DayBook Filter & Action Menu State
  const initialSnap = useMemo(() => getInitialRouteSnapshot('accounting'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const configuredAccountingPeriod = useAppSettingsStore((s) => s.settings.default_period_accounting);
  const resolvedAccountingPreset = resolveConfiguredDatePreset(configuredAccountingPeriod, 'this_year');
  const defaultRange = useMemo(() => getPresetDateRange(resolvedAccountingPreset), [resolvedAccountingPreset]);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [activePreset, setActivePreset] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.activePreset as StandardDatePreset) || resolvedAccountingPreset
  );
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : defaultRange.startDate)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : defaultRange.endDate)
  );
  const [voucherFilter, setVoucherFilter] = useState<string>(
    () => (typeof initialSnapFilters?.voucherFilter === 'string' ? initialSnapFilters.voucherFilter : 'ALL')
  );

  // Chart of Accounts & Ledger state
  const [coaSearch, setCoaSearch] = useState(
    () => (typeof initialSnapFilters?.coaSearch === 'string' ? initialSnapFilters.coaSearch : '')
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const saved = initialSnapFilters?.expandedGroups;
    if (saved && typeof saved === 'object') return saved as Record<string, boolean>;
    return {
      ASSET: true,
      LIABILITY: true,
      EQUITY: true,
      INCOME: true,
      EXPENSE: true,
    };
  });
  const [pnlLayout, setPnlLayout] = useState<'horizontal' | 'vertical'>(() =>
    initialSnapFilters?.pnlLayout === 'vertical' ? 'vertical' : 'horizontal'
  );
  const [bsLayout, setBsLayout] = useState<'horizontal' | 'vertical'>(() =>
    initialSnapFilters?.bsLayout === 'vertical' ? 'vertical' : 'horizontal'
  );
  const [brsBankCoaId, setBrsBankCoaId] = useState<number>(() =>
    typeof initialSnapFilters?.brsBankCoaId === 'number' ? initialSnapFilters.brsBankCoaId : 2
  );
  const [brsAsOfDate, setBrsAsOfDate] = useState<string>(() =>
    typeof initialSnapFilters?.brsAsOfDate === 'string' ? initialSnapFilters.brsAsOfDate : toLocalYMD(new Date())
  );
  const [auditSearch, setAuditSearch] = useState<string>(() =>
    typeof initialSnapFilters?.auditSearch === 'string' ? initialSnapFilters.auditSearch : ''
  );
  const [auditAction, setAuditAction] = useState<string>(() =>
    typeof initialSnapFilters?.auditAction === 'string' ? initialSnapFilters.auditAction : 'ALL'
  );
  const [ledgerPreset, setLedgerPreset] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.ledgerPreset as StandardDatePreset) || resolvedAccountingPreset
  );
  const [ledgerStart, setLedgerStart] = useState(
    () => (typeof initialSnapFilters?.ledgerStart === 'string' ? initialSnapFilters.ledgerStart : defaultRange.startDate)
  );
  const [ledgerEnd, setLedgerEnd] = useState(
    () => (typeof initialSnapFilters?.ledgerEnd === 'string' ? initialSnapFilters.ledgerEnd : defaultRange.endDate)
  );
  const [ledgerSearch, setLedgerSearch] = useState(
    () => (typeof initialSnapFilters?.ledgerSearch === 'string' ? initialSnapFilters.ledgerSearch : '')
  );

  // Trial Balance View Options
  const [trialAsOfDate, setTrialAsOfDate] = useState<string>(
    () => (typeof initialSnapFilters?.trialAsOfDate === 'string' ? initialSnapFilters.trialAsOfDate : toLocalYMD(new Date()))
  );
  const [trialStartDate, setTrialStartDate] = useState<string>(
    () => (typeof initialSnapFilters?.trialStartDate === 'string' ? initialSnapFilters.trialStartDate : defaultRange.startDate)
  );

  const prevResolvedAccRef = useRef(resolvedAccountingPreset);
  useEffect(() => {
    if (prevResolvedAccRef.current === resolvedAccountingPreset) return;
    prevResolvedAccRef.current = resolvedAccountingPreset;
    const nextRange = getPresetDateRange(resolvedAccountingPreset);
    setActivePreset(resolvedAccountingPreset);
    setStartDate(nextRange.startDate);
    setEndDate(nextRange.endDate);
    setLedgerPreset(resolvedAccountingPreset);
    setLedgerStart(nextRange.startDate);
    setLedgerEnd(nextRange.endDate);
    setTrialStartDate(nextRange.startDate);
  }, [resolvedAccountingPreset]);
  const [trialViewMode, setTrialViewMode] = useState<'detailed' | 'grouped'>(() =>
    initialSnapFilters?.trialViewMode === 'grouped' ? 'grouped' : 'detailed'
  );
  const [trialSixCol, setTrialSixCol] = useState<boolean>(() => Boolean(initialSnapFilters?.trialSixCol));

  const lastEditedVoucherRowRef = useRef<string | number | null>(null);
  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'accounting',
    subTab: activeTab,
    filters: {
      searchQuery,
      activePreset,
      startDate,
      endDate,
      voucherFilter,
      coaSearch,
      ledgerPreset,
      ledgerStart,
      ledgerEnd,
      ledgerSearch,
      trialAsOfDate,
      trialStartDate,
      trialViewMode,
      trialSixCol,
      selectedAccountId,
      expandedGroups,
      pnlLayout,
      bsLayout,
      brsBankCoaId,
      brsAsOfDate,
      auditSearch,
      auditAction,
    },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.activePreset) setActivePreset(f.activePreset as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (typeof f.voucherFilter === 'string') setVoucherFilter(f.voucherFilter);
      if (typeof f.coaSearch === 'string') setCoaSearch(f.coaSearch);
      if (f.ledgerPreset) setLedgerPreset(f.ledgerPreset as StandardDatePreset);
      if (typeof f.ledgerStart === 'string') setLedgerStart(f.ledgerStart);
      if (typeof f.ledgerEnd === 'string') setLedgerEnd(f.ledgerEnd);
      if (typeof f.ledgerSearch === 'string') setLedgerSearch(f.ledgerSearch);
      if (typeof f.trialAsOfDate === 'string') setTrialAsOfDate(f.trialAsOfDate);
      if (typeof f.trialStartDate === 'string') setTrialStartDate(f.trialStartDate);
      if (f.trialViewMode === 'detailed' || f.trialViewMode === 'grouped') setTrialViewMode(f.trialViewMode);
      if (typeof f.trialSixCol === 'boolean') setTrialSixCol(f.trialSixCol);
      if (typeof f.selectedAccountId === 'number' || f.selectedAccountId === null) {
        setSelectedAccountId(f.selectedAccountId);
      }
      if (f.expandedGroups && typeof f.expandedGroups === 'object') setExpandedGroups(f.expandedGroups);
      if (f.pnlLayout === 'horizontal' || f.pnlLayout === 'vertical') setPnlLayout(f.pnlLayout);
      if (f.bsLayout === 'horizontal' || f.bsLayout === 'vertical') setBsLayout(f.bsLayout);
      if (typeof f.brsBankCoaId === 'number') setBrsBankCoaId(f.brsBankCoaId);
      if (typeof f.brsAsOfDate === 'string') setBrsAsOfDate(f.brsAsOfDate);
      if (typeof f.auditSearch === 'string') setAuditSearch(f.auditSearch);
      if (typeof f.auditAction === 'string') setAuditAction(f.auditAction);
    },
  });

  // Create / Edit Account Modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<ChartOfAccount | null>(null);
  const [accForm, setAccForm] = useState<CreateAccountInput>({
    account_code: '',
    account_name: '',
    account_type: 'EXPENSE',
    account_group: 'Indirect Expenses',
    sub_group: 'Operating Expenses',
    schedule_iii_head: 'Other Expenses',
    opening_balance: 0,
    opening_balance_type: 'DEBIT',
    description: '',
  });

  // Universal Print Modal Target
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  useOverlayFocusRestore(Boolean(accountModalOpen || printTarget), captureForOverlay, restoreAfterOverlay);
  useEscapeKeyDismiss(showVoucherMenu, () => setShowVoucherMenu(false));
  useEscapeKeyDismiss(accountModalOpen, () => setAccountModalOpen(false));

  useEffect(() => {
    const handleRouteEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented) return;
      const ui = useUIStore.getState();
      if (ui.isSearchOpen || ui.isCompanyProfileModalOpen || ui.globalEditorTarget) return;
      if (voucherModalOpen || accountModalOpen || printTarget || showVoucherMenu) return;
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (ui.routeHistory.length > 1) {
        e.preventDefault();
        goBack('dashboard');
      }
    };
    window.addEventListener('keydown', handleRouteEsc);
    return () => window.removeEventListener('keydown', handleRouteEsc);
  }, [accountModalOpen, goBack, printTarget, showVoucherMenu, voucherModalOpen]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (voucherMenuRef.current && !voucherMenuRef.current.contains(e.target as Node)) {
        setShowVoucherMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    loadAccounts();
    loadDayBook({ startDate, endDate });
    loadTrialBalance(trialAsOfDate, trialSixCol ? trialStartDate : undefined);
    loadFinancialStatements(startDate, endDate);
    loadAuditLogs();
  }, [
    loadAccounts,
    loadDayBook,
    loadTrialBalance,
    loadFinancialStatements,
    loadAuditLogs,
    startDate,
    endDate,
    trialAsOfDate,
    trialStartDate,
    trialSixCol,
  ]);

  // Refresh Accounting ledgers & statements immediately when billing vouchers are edited elsewhere
  useEffect(() => {
    const onDataChanged = () => {
      void loadAccounts();
      void loadDayBook({ startDate, endDate });
      void loadTrialBalance(trialAsOfDate, trialSixCol ? trialStartDate : undefined);
      void loadFinancialStatements(startDate, endDate);
      void loadAuditLogs();
      if (selectedAccountId) {
        void loadAccountLedger(selectedAccountId, { startDate: ledgerStart, endDate: ledgerEnd });
      }
    };
    window.addEventListener('bgs:data-changed', onDataChanged);
    return () => window.removeEventListener('bgs:data-changed', onDataChanged);
  }, [
    loadAccounts,
    loadDayBook,
    loadTrialBalance,
    loadFinancialStatements,
    loadAuditLogs,
    loadAccountLedger,
    startDate,
    endDate,
    trialAsOfDate,
    trialStartDate,
    trialSixCol,
    selectedAccountId,
    ledgerStart,
    ledgerEnd,
  ]);

  // Select first COA account automatically when entering COA tab
  useEffect(() => {
    if (activeTab === 'chart' && !selectedAccountId && accounts.length > 0) {
      const firstId = accounts[0].account_id;
      setSelectedAccountId(firstId);
      loadAccountLedger(firstId, { startDate: ledgerStart, endDate: ledgerEnd });
    }
  }, [activeTab, selectedAccountId, accounts, setSelectedAccountId, loadAccountLedger, ledgerStart, ledgerEnd]);

  const handleOpenCreateVoucher = (kind: AccountingVoucherKind) => {
    setShowVoucherMenu(false);
    setEditingVoucher(null);
    setDuplicateVoucher(null);
    setVoucherModalKind(kind);
    setVoucherModalOpen(true);
  };

  const handleDrillToAccount = (accountId: number) => {
    setSelectedAccountId(accountId);
    loadAccountLedger(accountId, { startDate: ledgerStart, endDate: ledgerEnd });
    setActiveTab('chart');
  };

  // Filtered & Sorted DayBook
  const filteredDayBook = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dayBook.filter((d) => {
      if (voucherFilter !== 'ALL' && d.voucher_kind !== voucherFilter) return false;
      if (!q) return true;
      return (
        d.voucher_number.toLowerCase().includes(q) ||
        (d.party_name || '').toLowerCase().includes(q) ||
        (d.account_name || '').toLowerCase().includes(q) ||
        (d.notes || '').toLowerCase().includes(q) ||
        d.voucher_type_name.toLowerCase().includes(q)
      );
    });
  }, [dayBook, voucherFilter, searchQuery]);

  const dayBookSort = useTableSort<
    DayBookItem,
    'entry_date' | 'voucher_number' | 'voucher_type_name' | 'debit_amount' | 'credit_amount'
  >(filteredDayBook, {
    entry_date: (d) => d.entry_date,
    voucher_number: (d) => d.voucher_number,
    voucher_type_name: (d) => d.voucher_type_name,
    debit_amount: (d) => d.debit_amount,
    credit_amount: (d) => d.credit_amount,
  });

  // COA grouped by Schedule III category
  const groupedCoa = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    const list = q
      ? accounts.filter(
        (a) =>
          a.account_name.toLowerCase().includes(q) ||
          a.account_code.toLowerCase().includes(q) ||
          (a.account_group || '').toLowerCase().includes(q)
      )
      : accounts;

    return SCHEDULE_CATEGORY_ORDER.map((cat) => {
      const accs = list.filter((a) => a.account_type === cat.key);
      const totalBal = accs.reduce((s, a) => s + (a.current_balance || 0), 0);
      return { ...cat, accounts: accs, totalBal };
    });
  }, [accounts, coaSearch]);

  // Filtered Account Ledger lines
  const filteredLedgerLines = useMemo(() => {
    if (!currentLedger) return [];
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return currentLedger.lines;
    return currentLedger.lines.filter(
      (l) =>
        l.entry_number.toLowerCase().includes(q) ||
        l.contra_particulars.toLowerCase().includes(q) ||
        l.narration.toLowerCase().includes(q) ||
        l.cost_center.toLowerCase().includes(q)
    );
  }, [currentLedger, ledgerSearch]);

  // Grouped Trial Balance rows
  const trialGroupRows = useMemo(() => {
    const items = trialBalance?.items || [];
    const map = new Map<
      string,
      { group: string; account_type: AccountCategory; opening_debit: number; opening_credit: number; period_debit: number; period_credit: number; debit_balance: number; credit_balance: number; count: number }
    >();
    for (const it of items) {
      const grp = it.account_group || it.account_type;
      const cur = map.get(grp) || {
        group: grp,
        account_type: it.account_type,
        opening_debit: 0,
        opening_credit: 0,
        period_debit: 0,
        period_credit: 0,
        debit_balance: 0,
        credit_balance: 0,
        count: 0,
      };
      cur.opening_debit += it.opening_debit || 0;
      cur.opening_credit += it.opening_credit || 0;
      cur.period_debit += it.period_debit || 0;
      cur.period_credit += it.period_credit || 0;
      cur.debit_balance += it.debit_balance || 0;
      cur.credit_balance += it.credit_balance || 0;
      cur.count += 1;
      map.set(grp, cur);
    }
    return Array.from(map.values());
  }, [trialBalance?.items]);

  // Print Single Accounting Voucher Helper
  const handlePrintVoucher = async (row: DayBookItem) => {
    if (row.entry_id) {
      const full = await getJournalEntry(row.entry_id);
      if (!full) return;
      setPrintTarget({
        kind: 'report',
        report: {
          title: `${ACCOUNTING_VOUCHER_META[full.voucher_type]?.label || 'VOUCHER'} — ${full.entry_number}`,
          subtitle: full.party_name ? `Party / Ref: ${full.party_name}` : 'Double-Entry Accounting Voucher',
          dateRange: `Voucher Date: ${full.entry_date}`,
          summaryCards: [
            { label: 'Voucher Number', value: full.entry_number },
            { label: 'Total Debit', value: fmtINR(full.total_debit), accent: 'green' },
            { label: 'Total Credit', value: fmtINR(full.total_credit), accent: 'blue' },
          ],
          columns: [
            { key: 'code', label: 'Code', isMono: true },
            { key: 'account', label: 'Account Ledger' },
            { key: 'cost_center', label: 'Cost Center' },
            { key: 'narration', label: 'Narration' },
            { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
            { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          ],
          rows: full.lines.map((l) => ({
            code: l.account_code || '',
            account: l.account_name || `Account #${l.account_id}`,
            cost_center: l.cost_center || '—',
            narration: l.narration || '—',
            debit: l.debit_amount,
            credit: l.credit_amount,
          })),
          totalsRow: {
            code: '',
            account: 'TOTAL',
            cost_center: '',
            narration: '',
            debit: full.total_debit,
            credit: full.total_credit,
          },
          notes: full.notes,
        },
      });
    } else if (row.txn_id) {
      try {
        const tp = row.voucher_kind === 'P-JV' || row.voucher_kind === 'DN' ? 'purchase' : 'sale';
        if (tp === 'purchase') {
          const pur = await window.api.getPurchaseTransaction(row.txn_id);
          if (pur) {
            setPrintTarget({ kind: 'purchase', transaction: pur });
            return;
          }
        } else {
          const sale = await window.api.getSalesTransaction(row.txn_id);
          if (sale) {
            setPrintTarget({ kind: 'sale', transaction: sale });
            return;
          }
        }
      } catch {
        // Fallback below if direct voucher isn't sales/purchase invoice
      }
      if (!isAccountantRole) {
        openEditableTransaction(row.txn_id, row.voucher_type);
      }
    }
  };

  // Universal Multi-Format Exports for Active Tab
  const buildPrintableForActiveTab = (): PrintPreviewTarget => {
    if (activeTab === 'chart' && currentLedger) {
      return {
        kind: 'report',
        report: {
          title: `General Ledger — [${currentLedger.account.account_code}] ${currentLedger.account.account_name}`,
          subtitle: `${currentLedger.account.account_group || currentLedger.account.account_type} • Opening: ${fmtINR(currentLedger.openingBalance)}`,
          dateRange: `${ledgerStart} to ${ledgerEnd}`,
          summaryCards: [
            { label: 'Opening Balance', value: fmtINR(currentLedger.openingBalance) },
            { label: 'Total Debit', value: fmtINR(filteredLedgerLines.reduce((a, l) => a + l.debit_amount, 0)), accent: 'green' },
            { label: 'Total Credit', value: fmtINR(filteredLedgerLines.reduce((a, l) => a + l.credit_amount, 0)), accent: 'blue' },
            { label: 'Closing Balance', value: fmtINR(currentLedger.closingBalance) },
          ],
          columns: [
            { key: 'entry_date', label: 'Date', isMono: true },
            { key: 'entry_number', label: 'Ref #', isMono: true },
            { key: 'voucher_type', label: 'Type' },
            { key: 'contra', label: 'Contra Particulars' },
            { key: 'narration', label: 'Narration' },
            { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
            { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
            { key: 'balance', label: 'Balance', align: 'right', isMono: true },
          ],
          rows: filteredLedgerLines.map((l) => ({
            entry_date: l.entry_date,
            entry_number: l.entry_number,
            voucher_type: l.voucher_type,
            contra: l.contra_particulars,
            narration: l.narration,
            debit: l.debit_amount,
            credit: l.credit_amount,
            balance: `${fmtINR(l.balance)} ${l.balance_side}`,
          })),
        },
      };
    }

    if (activeTab === 'trial') {
      return {
        kind: 'report',
        report: {
          title: `Trial Balance As Of ${trialAsOfDate}`,
          subtitle: trialBalance?.is_balanced ? 'AUDIT STATUS: BALANCED (Debits = Credits)' : 'OUT OF BALANCE',
          columns: [
            { key: 'code', label: 'Code', isMono: true },
            { key: 'name', label: 'Account Ledger' },
            { key: 'group', label: 'Schedule III Group' },
            { key: 'debit', label: `Debit Balance (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
            { key: 'credit', label: `Credit Balance (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          ],
          rows: (trialBalance?.items || []).map((i) => ({
            code: i.account_code,
            name: i.account_name,
            group: i.account_group || i.account_type,
            debit: i.debit_balance,
            credit: i.credit_balance,
          })),
          totalsRow: {
            code: '',
            name: 'GRAND TOTAL',
            group: '',
            debit: trialBalance?.total_debits || 0,
            credit: trialBalance?.total_credits || 0,
          },
        },
      };
    }

    if (activeTab === 'pnl' && financialStatements) {
      const { tradingAccount: tr, profitAndLoss: pl } = financialStatements;
      return {
        kind: 'report',
        report: {
          title: 'Trading & Profit & Loss Statement',
          dateRange: `${financialStatements.startDate} to ${financialStatements.endDate}`,
          columns: [
            { key: 'head', label: 'Particulars' },
            { key: 'cat', label: 'Category' },
            { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          ],
          rows: [
            { head: 'Sales Accounts (Net)', cat: 'Trading Income', amount: tr.salesNet },
            ...(tr.directIncomes > 0 ? [{ head: 'Direct Incomes', cat: 'Trading Income', amount: tr.directIncomes }] : []),
            { head: 'Opening Stock', cat: 'COGS', amount: tr.openingStock },
            { head: 'Purchases (Net)', cat: 'COGS', amount: tr.purchasesNet },
            ...(tr.directExpenses > 0 ? [{ head: 'Direct Expenses', cat: 'COGS', amount: tr.directExpenses }] : []),
            { head: 'Closing Stock', cat: 'Asset Credit', amount: tr.closingStock },
            { head: 'Gross Profit', cat: 'Trading Result', amount: tr.grossProfit },
            ...pl.indirectExpenses.map((e) => ({ head: e.label, cat: 'Indirect Expense', amount: e.amount })),
            ...pl.indirectIncomes.map((i) => ({ head: i.label, cat: 'Indirect Income', amount: i.amount })),
            { head: 'NET PROFIT / (LOSS)', cat: 'Bottom Line', amount: pl.netProfit },
          ],
        },
      };
    }

    if (activeTab === 'brs' && bankReconciliation) {
      const variance = Math.round((bankReconciliation.bookBalance - bankReconciliation.bankStatementBalance) * 100) / 100;
      return {
        kind: 'report',
        report: {
          title: `Bank Reconciliation Statement — ${bankReconciliation.account.account_name}`,
          subtitle: `Book: ${fmtINR(bankReconciliation.bookBalance)} • Bank: ${fmtINR(bankReconciliation.bankStatementBalance)} • Variance: ${fmtINR(variance)}`,
          dateRange: `As Of ${bankReconciliation.asOfDate}`,
          columns: [
            { key: 'entry_date', label: 'Date', isMono: true },
            { key: 'entry_number', label: 'Ref #', isMono: true },
            { key: 'party_name', label: 'Particulars / Narration' },
            { key: 'bank_ref_no', label: 'UTR / Chq #' },
            { key: 'debit', label: `Deposit Dr (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
            { key: 'credit', label: `Withdrawal Cr (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
            { key: 'reconciled_date', label: 'Cleared Date', isMono: true },
          ],
          rows: bankReconciliation.lines.map((l) => ({
            entry_date: l.entry_date,
            entry_number: l.entry_number,
            party_name: l.contra_particulars || l.narration || '—',
            bank_ref_no: l.bank_ref_no || '—',
            debit: l.debit_amount,
            credit: l.credit_amount,
            reconciled_date: l.reconciled_date || 'Pending',
          })),
        },
      };
    }

    if (activeTab === 'audit') {
      return {
        kind: 'report',
        report: {
          title: 'MCA Statutory Audit Trail Log',
          columns: [
            { key: 'created_at', label: 'Timestamp', isMono: true },
            { key: 'action', label: 'Action' },
            { key: 'entity_type', label: 'Entity' },
            { key: 'voucher_number', label: 'Voucher #' },
            { key: 'user_name', label: 'Recorded By' },
          ],
          rows: auditLogs.map((l) => ({
            created_at: String(l.created_at || '').replace('T', ' ').slice(0, 19),
            action: l.action,
            entity_type: l.entity_type,
            voucher_number: l.voucher_number || `#${l.entity_id}`,
            user_name: l.user_name,
          })),
        },
      };
    }

    if (activeTab === 'balance_sheet' && financialStatements) {
      const bs = financialStatements.balanceSheet;
      return {
        kind: 'report',
        report: {
          title: `Balance Sheet As Of ${financialStatements.endDate}`,
          columns: [
            { key: 'side', label: 'Section' },
            { key: 'head', label: 'Schedule III Head' },
            { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          ],
          rows: [
            ...bs.liabilitiesAndEquity.capitalAndReserves.map((x) => ({ side: 'Equity & Reserves', head: x.label, amount: x.amount })),
            ...bs.liabilitiesAndEquity.nonCurrentLiabilities.map((x) => ({ side: 'Non-Current Liabilities', head: x.label, amount: x.amount })),
            ...bs.liabilitiesAndEquity.currentLiabilities.map((x) => ({ side: 'Current Liabilities', head: x.label, amount: x.amount })),
            ...bs.assets.fixedAssets.map((x) => ({ side: 'Fixed Assets', head: x.label, amount: x.amount })),
            ...bs.assets.currentAssets.map((x) => ({ side: 'Current Assets', head: x.label, amount: x.amount })),
          ],
        },
      };
    }

    // Default: DayBook
    return {
      kind: 'report',
      report: {
        title: 'General Ledger Day Book & Vouchers',
        dateRange: `${startDate} to ${endDate}`,
        columns: [
          { key: 'entry_date', label: 'Date', isMono: true },
          { key: 'voucher_number', label: 'Ref #', isMono: true },
          { key: 'voucher_type_name', label: 'Type' },
          { key: 'particulars', label: 'Particulars' },
          { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: dayBookSort.sortedItems.map((r) => ({
          entry_date: r.entry_date,
          voucher_number: r.voucher_number,
          voucher_type_name: r.voucher_type_name,
          particulars: r.particulars_summary || r.party_name || r.account_name || '',
          debit: r.debit_amount,
          credit: r.credit_amount,
        })),
      },
    };
  };

  const handleShareActiveTabWhatsApp = () => {
    const p = buildPrintableForActiveTab();
    const compName = activeCompany?.name || 'Our Business';
    const reportData = p.kind === 'report' ? p.report : null;
    if (!reportData) return;
    const summaryText = reportData.summaryCards
      ?.map((c) => `• ${c.label}: ${c.value}`)
      .join('\n');

    useWhatsAppShareStore.getState().openWhatsAppShare({
      documentType: 'REPORT',
      title: `Share Accounting Statement — ${reportData.title}`,
      refNumber: reportData.title.replace(/\s+/g, '_'),
      defaultMessage: `*${reportData.title}* — ${compName}${reportData.dateRange ? `\nPeriod: ${reportData.dateRange}` : ''}${summaryText ? `\n\n${summaryText}` : ''}`,
      pdfHtmlBuilder: () =>
        buildGenericReportAttachmentHtml({
          title: reportData.title,
          subtitle: `${reportData.subtitle || ''}${reportData.dateRange ? ` (${reportData.dateRange})` : ''}`.trim(),
          companyName: compName,
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          summaryPairs: reportData.summaryCards?.map((c) => ({ label: c.label, value: c.value })),
          columns: reportData.columns.map((c) => ({ key: c.key, label: c.label, align: c.align })),
          rows: reportData.rows,
        }),
      pdfFileName: `Accounting_${activeTab}_${toLocalYMD(new Date())}`,
    });
  };

  const handleShareVoucherWhatsApp = async (row: DayBookItem) => {
    const compName = activeCompany?.name || 'Our Business';
    const entry = row.entry_id ? await getJournalEntry(row.entry_id) : null;
    const lines = entry?.lines || [];
    const rowAmt = Math.max(Number(row.debit_amount || 0), Number(row.credit_amount || 0));
    const rowDesc = row.particulars_summary || row.notes || 'Ledger Entry';
    useWhatsAppShareStore.getState().openWhatsAppShare({
      documentType: 'ACCOUNTING_VOUCHER',
      title: `Share Voucher ${row.voucher_number}`,
      refNumber: row.voucher_number,
      date: row.entry_date,
      amount: rowAmt,
      defaultPartyName: row.party_name || 'Accounting Contact',
      defaultMessage: `Accounting Voucher from ${compName}:\n• Ref #: ${row.voucher_number}\n• Type: ${row.voucher_type}\n• Date: ${row.entry_date}\n• Party / Narration: ${row.party_name || rowDesc}\n• Amount: ${fmtINR(rowAmt)}`,
      pdfHtmlBuilder: () =>
        buildGenericReportAttachmentHtml({
          title: `ACCOUNTING VOUCHER — ${row.voucher_number}`,
          subtitle: `${row.voucher_type} | Date: ${row.entry_date}`,
          companyName: compName,
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          summaryPairs: [
            { label: 'Voucher Ref', value: row.voucher_number },
            { label: 'Party / Narration', value: row.party_name || rowDesc || '—' },
            { label: 'Total Amount', value: fmtINR(rowAmt) },
          ],
          columns: [
            { key: 'account', label: 'Account Head' },
            { key: 'narration', label: 'Narration' },
            { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right' },
            { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right' },
          ],
          rows:
            lines.length > 0
              ? lines.map((ln) => ({
                  account: `${ln.account_code || ''} ${ln.account_name || ''}`.trim(),
                  narration: ln.narration || rowDesc || '—',
                  debit: ln.debit_amount > 0 ? fmtINR(ln.debit_amount) : '—',
                  credit: ln.credit_amount > 0 ? fmtINR(ln.credit_amount) : '—',
                }))
              : [
                  {
                    account: row.party_name || 'Voucher Entry',
                    narration: rowDesc || String(row.voucher_type),
                    debit: row.debit_amount > 0 ? fmtINR(row.debit_amount) : '—',
                    credit: row.credit_amount > 0 ? fmtINR(row.credit_amount) : '—',
                  },
                ],
        }),
      pdfFileName: row.voucher_number,
    });
  };

  const handleExportExcel = () => {
    const p = buildPrintableForActiveTab();
    if (p.kind !== 'report') return;
    exportReportToExcel(`Accounting_${activeTab}_${toLocalYMD(new Date())}`, [
      {
        name: activeTab.toUpperCase(),
        data: p.report.rows,
      },
    ]);
  };

  const handleExportCsv = () => {
    const p = buildPrintableForActiveTab();
    if (p.kind !== 'report') return;
    const headers = p.report.columns.map((c) => c.label);
    const keys = p.report.columns.map((c) => c.key);
    const rows = p.report.rows.map((r) => keys.map((k) => r[k] ?? ''));
    exportToCsv(`Accounting_${activeTab}_${toLocalYMD(new Date())}`, headers, rows);
  };

  const handleExportTallyXml = () => {
    exportTallyXml(
      `TallyPrime_Export_${toLocalYMD(new Date())}`,
      activeCompany?.name || 'My Company',
      accounts,
      dayBookSort.sortedItems
    );
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accForm.account_code.trim() || !accForm.account_name.trim()) return;
    const ok = editingAcc
      ? await updateAccount(editingAcc.account_id, accForm)
      : await createAccount(accForm);
    if (ok) {
      setAccountModalOpen(false);
      setEditingAcc(null);
    }
  };

  // Top 4 KPI figures
  const kpiAssets = financialStatements?.balanceSheet.assets.totalAssets || 0;
  const kpiLiabilitiesEq = financialStatements?.balanceSheet.liabilitiesAndEquity.totalLiabilitiesAndEquity || 0;
  const kpiNetProfit = financialStatements?.profitAndLoss.netProfit || 0;
  const tbDebits = trialBalance?.total_debits || 0;
  const tbCredits = trialBalance?.total_credits || 0;
  const tbBalanced = trialBalance?.is_balanced ?? true;

  return (
    <div className="min-h-full flex flex-col space-y-5 text-foreground">
      {/* TOP COMMAND HEADER */}
      <div className="rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px] shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Scale className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug">Accounting &amp; General Ledger</h1>
              <Badge variant="outline" className="text-[11px] font-mono tabular-nums">
                {activeCompany?.fiscalYearLabel || 'FY 2026-27'}
              </Badge>
            </div>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5">
              Double-entry accounting suite • Schedule III COA, all 8 vouchers, P&amp;L, Balance Sheet, BRS &amp; MCA Audit Trail
            </p>
          </div>
        </div>

        {/* Universal Export Bar + New Voucher Split Action */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={handleExportExcel} className="h-8 text-xs gap-1">
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            Excel
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCsv} className="h-8 text-xs gap-1">
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPrintTarget(buildPrintableForActiveTab())}
            className="h-8 text-xs gap-1"
          >
            <Printer className="w-3.5 h-3.5 text-primary" />
            PDF / Print
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleShareActiveTabWhatsApp}
            className="h-8 text-xs gap-1 text-emerald-600 border-emerald-500/40 hover:bg-emerald-500/10"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            WhatsApp
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportTallyXml} className="h-8 text-xs gap-1">
            <FileCode2 className="w-3.5 h-3.5 text-amber-600" />
            Tally XML
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingAcc(null);
              setAccForm({
                account_code: '',
                account_name: '',
                account_type: 'EXPENSE',
                account_group: 'Indirect Expenses',
                sub_group: 'Operating Expenses',
                schedule_iii_head: 'Other Expenses',
                opening_balance: 0,
                opening_balance_type: 'DEBIT',
                description: '',
              });
              setAccountModalOpen(true);
            }}
            className="h-8 text-xs gap-1 ml-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Ledger Account
          </Button>

          {/* Split Button: + New Accounting Voucher ▾ */}
          <div className="relative" ref={voucherMenuRef}>
            <div className="inline-flex rounded-lg overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => handleOpenCreateVoucher('JV')}
                className="h-8 px-3 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                New Accounting Voucher
              </button>
              <button
                type="button"
                onClick={() => setShowVoucherMenu((v) => !v)}
                className="h-8 px-2 bg-primary/90 hover:bg-primary text-primary-foreground border-l border-primary-foreground/20 flex items-center"
                title="Choose from all 8 Voucher Types"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {showVoucherMenu && (
              <div className="absolute right-0 mt-1.5 w-64 bg-card border border-border rounded-xl shadow-2xl py-1.5 z-50">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border/60">
                  Select Voucher Type
                </div>
                {ALL_VOUCHER_KINDS.map((kind) => {
                  const meta = ACCOUNTING_VOUCHER_META[kind];
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => handleOpenCreateVoucher(kind)}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-secondary flex flex-col gap-0.5 transition-colors"
                    >
                      <span className="font-semibold text-foreground">{meta.label}</span>
                      <span className="text-[10px] text-muted-foreground truncate">{meta.helper}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Ledger Error Banner */}
      {ledgerError && (
        <div className="mx-6 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{ledgerError}</span>
        </div>
      )}

      {/* 4 EXECUTIVE ACCOUNTING KPI CARDS */}
      <div className="px-6 py-3 grid grid-cols-2 lg:grid-cols-4 gap-3 border-b border-border bg-card/10 shrink-0">
        <div className="bg-card border border-border rounded-xl px-4 py-2.5 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
              Total Assets
            </span>
            <span className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {fmtINR(kpiAssets)}
            </span>
          </div>
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600">
            <Building2 className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-2.5 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
              Liabilities &amp; Capital
            </span>
            <span className="text-lg font-bold font-mono text-indigo-600 dark:text-indigo-400">
              {fmtINR(kpiLiabilitiesEq)}
            </span>
          </div>
          <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600">
            <Landmark className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-2.5 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
              Net Profit / (Loss) — FY
            </span>
            <span
              className={`text-lg font-bold font-mono ${kpiNetProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                }`}
            >
              {fmtINR(kpiNetProfit)}
            </span>
          </div>
          <div className={`p-2 rounded-lg ${kpiNetProfit >= 0 ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-500'}`}>
            {kpiNetProfit >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-2.5 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
              Trial Balance Audit
            </span>
            {tbBalanced ? (
              <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">
                BALANCED • {fmtINR(tbDebits)}
              </span>
            ) : (
              <span className="text-sm font-bold font-mono text-rose-500">
                DIFF: {fmtINR(Math.abs(tbDebits - tbCredits))}
              </span>
            )}
          </div>
          <div className={`p-2 rounded-lg ${tbBalanced ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-500'}`}>
            {tbBalanced ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          </div>
        </div>
      </div>

      {/* 7 SPECIALIZED ACCOUNTING TABS BAR */}
      <div className="px-6 py-2 border-b border-border bg-card/30 flex items-center gap-1 overflow-x-auto shrink-0">
        {[
          { id: 'daybook' as const, label: 'Day Book & Vouchers', icon: BookOpen },
          { id: 'chart' as const, label: 'Chart of Accounts & Ledger', icon: Layers },
          { id: 'trial' as const, label: 'Trial Balance', icon: Scale },
          { id: 'pnl' as const, label: 'Profit & Loss Statement', icon: TrendingUp },
          { id: 'balance_sheet' as const, label: 'Balance Sheet', icon: Building2 },
          { id: 'brs' as const, label: 'Bank Reconciliation (BRS)', icon: Landmark },
          { id: 'audit' as const, label: `CA Audit Trail (${auditLogs.length})`, icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${active
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: DAY BOOK & VOUCHERS                                          */}
      {/* =================================================================== */}
      {activeTab === 'daybook' && (
        <div className="flex flex-col">
          <div className="px-6 py-3 border-b border-border bg-card/10">
            <TransactionFilterBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Search Ref ID, ledger name, narration..."
              activePreset={activePreset}
              onPresetChange={(p, s, e) => {
                setActivePreset(p);
                setStartDate(s);
                setEndDate(e);
              }}
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={(d) => {
                setActivePreset('custom');
                setStartDate(d);
              }}
              onEndDateChange={(d) => {
                setActivePreset('custom');
                setEndDate(d);
              }}
              onAnalyticsClick={() =>
                useUIStore.getState().openPageAnalytics({
                  module: 'ACCOUNTING',
                  title: 'Accounting & General Ledger Analytics',
                  sourceRoute: 'accounting',
                  sourceLabel: 'Accounting',
                  dateFrom: startDate,
                  dateTo: endDate,
                })
              }
              analyticsTitle="Open Accounting & General Ledger Analytics"
              onExportClick={handleExportExcel}
              onPrintClick={() => setPrintTarget(buildPrintableForActiveTab())}
            >
              {/* 9 Voucher Type Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {VOUCHER_FILTER_PILLS.map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setVoucherFilter(pill.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${voucherFilter === pill.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
                      }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </TransactionFilterBar>
          </div>

          <div className="p-6">
            <div className="border border-border rounded-xl bg-card shadow-xs overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                  <tr>
                    <SortableTh label="Date" sortKey="entry_date" sortState={dayBookSort.sortState} onSort={dayBookSort.toggleSort} />
                    <SortableTh label="Reference ID" sortKey="voucher_number" sortState={dayBookSort.sortState} onSort={dayBookSort.toggleSort} />
                    <SortableTh label="Voucher Type" sortKey="voucher_type_name" sortState={dayBookSort.sortState} onSort={dayBookSort.toggleSort} />
                    <th className="py-3 px-4">Particulars (Dr / Cr Ledgers)</th>
                    <th className="py-3 px-4">Narration</th>
                    <SortableTh label={`Debit (${getActiveCurrencySymbol()})`} sortKey="debit_amount" sortState={dayBookSort.sortState} onSort={dayBookSort.toggleSort} align="right" />
                    <SortableTh label={`Credit (${getActiveCurrencySymbol()})`} sortKey="credit_amount" sortState={dayBookSort.sortState} onSort={dayBookSort.toggleSort} align="right" />
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {dayBookSort.sortedItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-muted-foreground">
                        {loading ? 'Loading Day Book entries...' : 'No vouchers found for selected date range and filter.'}
                      </td>
                    </tr>
                  ) : (
                    dayBookSort.sortedItems.map((row) => {
                      const meta = ACCOUNTING_VOUCHER_META[row.voucher_kind as AccountingVoucherKind];
                      const badgeCls =
                        meta?.badgeClass || 'bg-secondary text-foreground border-border';
                      return (
                        <tr
                          key={row.id}
                          data-row-id={row.txn_id || row.entry_id || row.id}
                          onClick={async () => {
                            if (row.entry_id) {
                              lastEditedVoucherRowRef.current = row.entry_id;
                              captureForOverlay(row.entry_id);
                              const full = await getJournalEntry(row.entry_id);
                              if (full) {
                                setEditingVoucher(full);
                                setDuplicateVoucher(null);
                                setVoucherModalKind(full.voucher_type);
                                setVoucherModalOpen(true);
                              }
                            } else if (row.txn_id) {
                              if (isAccountantRole) {
                                void handlePrintVoucher(row);
                              } else {
                                openEditableTransaction(row.txn_id, row.voucher_type);
                              }
                            }
                          }}
                          className="hover:bg-secondary/30 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-4 font-mono text-muted-foreground whitespace-nowrap">
                            {row.entry_date}
                          </td>
                          <td className="py-2.5 px-4 font-mono font-bold text-primary whitespace-nowrap">
                            {row.voucher_number}
                          </td>
                          <td className="py-2.5 px-4">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}>
                              {row.voucher_type_name}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-medium text-foreground max-w-xs truncate">
                            {row.particulars_summary || row.party_name || row.account_name}
                          </td>
                          <td className="py-2.5 px-4 text-muted-foreground max-w-[200px] truncate">
                            {row.notes || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold text-foreground">
                            {row.debit_amount > 0 ? fmtINR(row.debit_amount) : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold text-foreground">
                            {row.credit_amount > 0 ? fmtINR(row.credit_amount) : '—'}
                          </td>
                          <td
                            className="py-2.5 px-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                title="Print Voucher"
                                aria-label="Print Voucher"
                                onClick={() => handlePrintVoucher(row)}
                                className="p-1.5 rounded-lg text-muted-foreground hover:text-emerald-600 hover:bg-emerald-500/10 transition-colors"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <FloatingRowMenu
                                buttonClassName="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                                menuClassName="w-44 bg-card border border-border rounded-xl shadow-2xl py-1 text-left text-xs"
                                iconClassName="w-4 h-4"
                              >
                              {(closeMenu) => (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      closeMenu();
                                      if (row.entry_id) {
                                        lastEditedVoucherRowRef.current = row.entry_id;
                                        captureForOverlay(row.entry_id);
                                        const full = await getJournalEntry(row.entry_id);
                                        if (full) {
                                          setEditingVoucher(full);
                                          setDuplicateVoucher(null);
                                          setVoucherModalKind(full.voucher_type);
                                          setVoucherModalOpen(true);
                                        }
                                      } else if (row.txn_id) {
                                        if (isAccountantRole) {
                                          void handlePrintVoucher(row);
                                        } else {
                                          openEditableTransaction(row.txn_id, row.voucher_type);
                                        }
                                      }
                                    }}
                                    className="w-full px-3 py-1.5 text-xs hover:bg-secondary flex items-center gap-2"
                                  >
                                    <Edit2 className="w-3.5 h-3.5 text-primary" />
                                    View / Edit Voucher
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      closeMenu();
                                      void handleShareVoucherWhatsApp(row);
                                    }}
                                    className="w-full px-3 py-1.5 text-xs hover:bg-secondary flex items-center gap-2 text-emerald-600"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    Share via WhatsApp
                                  </button>
                                  {row.entry_id && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          closeMenu();
                                          const full = await getJournalEntry(row.entry_id!);
                                          if (full) {
                                            setEditingVoucher(null);
                                            setDuplicateVoucher(full);
                                            setVoucherModalKind(full.voucher_type);
                                            setVoucherModalOpen(true);
                                          }
                                        }}
                                        className="w-full px-3 py-1.5 text-xs hover:bg-secondary flex items-center gap-2"
                                      >
                                        <Copy className="w-3.5 h-3.5 text-blue-600" />
                                        Duplicate Voucher
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          closeMenu();
                                          if (window.confirm(`Delete voucher ${row.voucher_number}? This action is logged in MCA Audit Trail.`)) {
                                            await deleteJournalEntry(row.entry_id!);
                                          }
                                        }}
                                        className="w-full px-3 py-1.5 text-xs text-rose-500 hover:bg-rose-500/10 flex items-center gap-2"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Delete Voucher
                                      </button>
                                    </>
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
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: CHART OF ACCOUNTS & T-ACCOUNT GENERAL LEDGER (34% / 66%)     */}
      {/* =================================================================== */}
      {activeTab === 'chart' && (
        <div className="flex flex-col lg:flex-row">
          {/* Left ~34% Expandable Account Group Tree */}
          <aside className="w-full lg:w-80 xl:w-96 border-b lg:border-b-0 lg:border-r border-border flex flex-col bg-card/20 shrink-0">
            <div className="p-3 border-b border-border flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                <input
                  type="text"
                  value={coaSearch}
                  onChange={(e) => setCoaSearch(e.target.value)}
                  placeholder="Search account code, name, group..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-secondary border border-border"
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingAcc(null);
                  setAccForm({
                    account_code: '',
                    account_name: '',
                    account_type: 'EXPENSE',
                    account_group: 'Indirect Expenses',
                    sub_group: 'Operating Expenses',
                    schedule_iii_head: 'Other Expenses',
                    opening_balance: 0,
                    opening_balance_type: 'DEBIT',
                    description: '',
                  });
                  setAccountModalOpen(true);
                }}
                className="h-8 px-2"
                title="Add Ledger Account"
              >
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>

            <div
              data-scroll-key="accounting-coa-list"
              className="p-2.5 space-y-2 max-h-[68vh] overflow-y-auto"
            >
              {groupedCoa.map((grp) => {
                const isExp = expandedGroups[grp.key];
                return (
                  <div key={grp.key} className="border border-border/80 rounded-xl bg-card overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedGroups((prev) => ({ ...prev, [grp.key]: !isExp }))}
                      className="w-full px-3 py-2 bg-secondary/40 flex items-center justify-between text-xs font-bold"
                    >
                      <span className={`flex items-center gap-1.5 ${grp.colorClass}`}>
                        {isExp ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        {grp.label} ({grp.accounts.length})
                      </span>
                      <span className="font-mono text-[11px] text-foreground">{fmtINR(grp.totalBal)}</span>
                    </button>

                    {isExp && (
                      <div className="divide-y divide-border/50">
                        {grp.accounts.map((acc) => {
                          const active = selectedAccountId === acc.account_id;
                          const isDebitNatural = acc.account_type === 'ASSET' || acc.account_type === 'EXPENSE';
                          const sideLabel =
                            acc.current_balance >= 0 ? (isDebitNatural ? 'Dr' : 'Cr') : isDebitNatural ? 'Cr' : 'Dr';
                          return (
                            <div
                              key={acc.account_id}
                              onClick={() => handleDrillToAccount(acc.account_id)}
                              className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer group transition-colors ${active ? 'bg-primary/10 text-primary font-semibold' : 'hover:bg-secondary/40'
                                }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate font-medium">
                                  <span className="font-mono text-[10px] text-muted-foreground mr-1.5">
                                    {acc.account_code}
                                  </span>
                                  {acc.account_name}
                                </div>
                                <div className="text-[10px] text-muted-foreground truncate">
                                  {acc.account_group || acc.account_type}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="font-mono text-[11px] font-bold">
                                  {fmtINR(acc.current_balance)}{' '}
                                  <span className="text-[9px] font-sans text-muted-foreground">{sideLabel}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingAcc(acc);
                                    setAccForm({
                                      account_code: acc.account_code,
                                      account_name: acc.account_name,
                                      account_type: acc.account_type,
                                      account_group: acc.account_group || '',
                                      sub_group: acc.sub_group || '',
                                      schedule_iii_head: acc.schedule_iii_head || '',
                                      opening_balance: acc.opening_balance || 0,
                                      opening_balance_type: acc.opening_balance_type || 'DEBIT',
                                      description: acc.description || '',
                                    });
                                    setAccountModalOpen(true);
                                  }}
                                  className="p-1 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-primary"
                                  title="Edit Ledger Account"
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Right ~66% Running-Balance T-Account Ledger */}
          <section className="flex-1 flex flex-col min-w-0 bg-background">
            {currentLedger ? (
              <>
                <div className="px-5 py-3 border-b border-border bg-card/30 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {currentLedger.account.account_code}
                        </Badge>
                        <h3 className="text-sm font-bold text-foreground">{currentLedger.account.account_name}</h3>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Group: {currentLedger.account.account_group || currentLedger.account.account_type}
                        {currentLedger.account.schedule_iii_head ? ` • Schedule III: ${currentLedger.account.schedule_iii_head}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-4 text-xs font-mono">
                      <div className="px-3 py-1.5 rounded-lg bg-secondary/40 border border-border">
                        <span className="text-[10px] font-sans text-muted-foreground block">Opening Balance</span>
                        <span className="font-bold">{fmtINR(currentLedger.openingBalance)}</span>
                      </div>
                      <div className="px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-primary">
                        <span className="text-[10px] font-sans block">Closing Balance</span>
                        <span className="font-bold">{fmtINR(currentLedger.closingBalance)}</span>
                      </div>
                    </div>
                  </div>

                  <TransactionFilterBar
                    searchQuery={ledgerSearch}
                    onSearchChange={setLedgerSearch}
                    searchPlaceholder="Filter contra ledger, narration, cost center..."
                    activePreset={ledgerPreset}
                    onPresetChange={(p, s, e) => {
                      setLedgerPreset(p);
                      setLedgerStart(s);
                      setLedgerEnd(e);
                      loadAccountLedger(currentLedger.account.account_id, { startDate: s, endDate: e });
                    }}
                    startDate={ledgerStart}
                    endDate={ledgerEnd}
                    onStartDateChange={(d) => {
                      setLedgerPreset('custom');
                      setLedgerStart(d);
                      loadAccountLedger(currentLedger.account.account_id, { startDate: d, endDate: ledgerEnd });
                    }}
                    onEndDateChange={(d) => {
                      setLedgerPreset('custom');
                      setLedgerEnd(d);
                      loadAccountLedger(currentLedger.account.account_id, { startDate: ledgerStart, endDate: d });
                    }}
                    onAnalyticsClick={() =>
                      useUIStore.getState().openPageAnalytics({
                        module: 'ACCOUNTING',
                        title: 'Accounting & General Ledger Analytics',
                        sourceRoute: 'accounting',
                        sourceLabel: 'Accounting',
                        dateFrom: ledgerStart,
                        dateTo: ledgerEnd,
                      })
                    }
                    analyticsTitle="Open Accounting & General Ledger Analytics"
                    onExportClick={handleExportExcel}
                    onPrintClick={() => setPrintTarget(buildPrintableForActiveTab())}
                  />
                </div>

                <div className="p-5">
                  <div className="border border-border rounded-xl overflow-x-auto bg-card shadow-xs">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-secondary/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                        <tr>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Ref ID</th>
                          <th className="py-3 px-4">Vch Type</th>
                          <th className="py-3 px-4">Contra Particulars</th>
                          <th className="py-3 px-4">Narration</th>
                          <th className="py-3 px-4 text-right">Debit ({getActiveCurrencySymbol()})</th>
                          <th className="py-3 px-4 text-right">Credit ({getActiveCurrencySymbol()})</th>
                          <th className="py-3 px-4 text-right">Running Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {filteredLedgerLines.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-12 text-center text-muted-foreground">
                              No posted ledger entries for this account in the selected date window.
                            </td>
                          </tr>
                        ) : (
                          filteredLedgerLines.map((line) => (
                            <tr key={line.line_id} className="hover:bg-secondary/20">
                              <td className="py-2.5 px-4 font-mono text-muted-foreground whitespace-nowrap">
                                {line.entry_date}
                              </td>
                              <td className="py-2.5 px-4 font-mono font-bold text-primary whitespace-nowrap">
                                {line.entry_number}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-[11px]">{line.voucher_type}</td>
                              <td className="py-2.5 px-4 font-medium text-foreground">{line.contra_particulars}</td>
                              <td className="py-2.5 px-4 text-muted-foreground max-w-[220px] truncate">
                                {line.narration || '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-emerald-600 font-semibold">
                                {line.debit_amount > 0 ? fmtINR(line.debit_amount) : '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-rose-500 font-semibold">
                                {line.credit_amount > 0 ? fmtINR(line.credit_amount) : '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono font-bold text-foreground whitespace-nowrap">
                                {fmtINR(line.balance)}{' '}
                                <span className="text-[10px] font-sans text-muted-foreground">{line.balance_side}</span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                Select any Ledger Account on the left to inspect its T-Account Running Statement.
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: TRIAL BALANCE (GROUP / DETAILED + 6-COLUMN CA FORMAT)        */}
      {/* =================================================================== */}
      {activeTab === 'trial' && (
        <div className="flex flex-col">
          <div className="px-6 py-3 border-b border-border bg-card/20 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {trialSixCol && (
                <div>
                  <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">Period Start</label>
                  <CalendarDatePicker value={trialStartDate} onChange={setTrialStartDate} variant="form" />
                </div>
              )}
              <div>
                <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">As Of Date</label>
                <CalendarDatePicker value={trialAsOfDate} onChange={setTrialAsOfDate} variant="form" />
              </div>

              <div className="inline-flex bg-secondary/60 p-1 rounded-xl border border-border mt-3 sm:mt-0">
                <button
                  type="button"
                  onClick={() => setTrialViewMode('detailed')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${trialViewMode === 'detailed' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground'
                    }`}
                >
                  Detailed Ledger-Wise
                </button>
                <button
                  type="button"
                  onClick={() => setTrialViewMode('grouped')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${trialViewMode === 'grouped' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground'
                    }`}
                >
                  Group-Wise Summary
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={trialSixCol}
                  onChange={(e) => setTrialSixCol(e.target.checked)}
                />
                6-Column CA Format (Opening + Period + Closing)
              </label>
            </div>

            {tbBalanced ? (
              <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                BALANCED AUDIT SEAL
              </Badge>
            ) : (
              <Badge className="bg-rose-500/10 text-rose-500 border border-rose-500/20 gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                DIFF: {fmtINR(Math.abs(tbDebits - tbCredits))}
              </Badge>
            )}
          </div>

          <div className="p-6">
            <div className="border border-border rounded-xl bg-card shadow-xs overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-secondary/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                  <tr>
                    {trialViewMode === 'detailed' && <th className="py-3 px-4">Code</th>}
                    <th className="py-3 px-4">{trialViewMode === 'detailed' ? 'Ledger Account' : 'Schedule III Group'}</th>
                    <th className="py-3 px-4">Category</th>
                    {trialSixCol && (
                      <>
                        <th className="py-3 px-4 text-right">Op. Dr ({getActiveCurrencySymbol()})</th>
                        <th className="py-3 px-4 text-right">Op. Cr ({getActiveCurrencySymbol()})</th>
                        <th className="py-3 px-4 text-right">Period Dr ({getActiveCurrencySymbol()})</th>
                        <th className="py-3 px-4 text-right">Period Cr ({getActiveCurrencySymbol()})</th>
                      </>
                    )}
                    <th className="py-3 px-4 text-right">Closing Debit ({getActiveCurrencySymbol()})</th>
                    <th className="py-3 px-4 text-right">Closing Credit ({getActiveCurrencySymbol()})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {trialViewMode === 'detailed'
                    ? (trialBalance?.items || []).map((item: TrialBalanceItem) => (
                      <tr
                        key={item.account_id}
                        onClick={() => handleDrillToAccount(item.account_id)}
                        className="hover:bg-primary/5 cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono text-muted-foreground">{item.account_code}</td>
                        <td className="py-2.5 px-4 font-semibold text-foreground">{item.account_name}</td>
                        <td className="py-2.5 px-4 text-muted-foreground">{item.account_group || item.account_type}</td>
                        {trialSixCol && (
                          <>
                            <td className="py-2.5 px-4 text-right font-mono">{item.opening_debit > 0 ? fmtINR(item.opening_debit) : '—'}</td>
                            <td className="py-2.5 px-4 text-right font-mono">{item.opening_credit > 0 ? fmtINR(item.opening_credit) : '—'}</td>
                            <td className="py-2.5 px-4 text-right font-mono">{item.period_debit > 0 ? fmtINR(item.period_debit) : '—'}</td>
                            <td className="py-2.5 px-4 text-right font-mono">{item.period_credit > 0 ? fmtINR(item.period_credit) : '—'}</td>
                          </>
                        )}
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-foreground">
                          {item.debit_balance > 0 ? fmtINR(item.debit_balance) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-foreground">
                          {item.credit_balance > 0 ? fmtINR(item.credit_balance) : '—'}
                        </td>
                      </tr>
                    ))
                    : trialGroupRows.map((g, idx) => (
                      <tr key={idx} className="hover:bg-secondary/20">
                        <td className="py-2.5 px-4 font-semibold text-foreground">
                          {g.group} <span className="text-[10px] text-muted-foreground">({g.count})</span>
                        </td>
                        <td className="py-2.5 px-4 text-muted-foreground">{g.account_type}</td>
                        {trialSixCol && (
                          <>
                            <td className="py-2.5 px-4 text-right font-mono">{fmtINR(g.opening_debit)}</td>
                            <td className="py-2.5 px-4 text-right font-mono">{fmtINR(g.opening_credit)}</td>
                            <td className="py-2.5 px-4 text-right font-mono">{fmtINR(g.period_debit)}</td>
                            <td className="py-2.5 px-4 text-right font-mono">{fmtINR(g.period_credit)}</td>
                          </>
                        )}
                        <td className="py-2.5 px-4 text-right font-mono font-semibold">{fmtINR(g.debit_balance)}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold">{fmtINR(g.credit_balance)}</td>
                      </tr>
                    ))}
                  <tr className="bg-primary/10 font-bold text-sm">
                    <td colSpan={trialViewMode === 'detailed' ? 3 : 2} className="py-3 px-4">
                      GRAND TOTAL (TRIAL BALANCE EQUILIBRIUM)
                    </td>
                    {trialSixCol && (
                      <>
                        <td className="py-3 px-4 text-right font-mono"></td>
                        <td className="py-3 px-4 text-right font-mono"></td>
                        <td className="py-3 px-4 text-right font-mono">{fmtINR(trialBalance?.total_period_debits || 0)}</td>
                        <td className="py-3 px-4 text-right font-mono">{fmtINR(trialBalance?.total_period_credits || 0)}</td>
                      </>
                    )}
                    <td className="py-3 px-4 text-right font-mono">{fmtINR(tbDebits)}</td>
                    <td className="py-3 px-4 text-right font-mono">{fmtINR(tbCredits)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PROFIT & LOSS */}
      {activeTab === 'pnl' && (
        <ProfitAndLossTab
          onDrillAccount={handleDrillToAccount}
          startDate={startDate}
          endDate={endDate}
          layout={pnlLayout}
          onLayoutChange={setPnlLayout}
        />
      )}

      {/* TAB 5: BALANCE SHEET */}
      {activeTab === 'balance_sheet' && (
        <BalanceSheetTab
          onDrillAccount={handleDrillToAccount}
          startDate={startDate}
          endDate={endDate}
          layout={bsLayout}
          onLayoutChange={setBsLayout}
        />
      )}

      {/* TAB 6: BANK RECONCILIATION */}
      {activeTab === 'brs' && (
        <BankReconciliationTab
          accounts={accounts}
          selectedBankCoaId={brsBankCoaId}
          onSelectedBankCoaIdChange={setBrsBankCoaId}
          asOfDate={brsAsOfDate}
          onAsOfDateChange={setBrsAsOfDate}
        />
      )}

      {/* TAB 7: CA AUDIT TRAIL & TAX SUMMARY */}
      {activeTab === 'audit' && (
        <AuditAndTaxTab
          search={auditSearch}
          onSearchChange={setAuditSearch}
          actionFilter={auditAction}
          onActionFilterChange={setAuditAction}
        />
      )}

      {/* ADD / EDIT LEDGER ACCOUNT MODAL */}
      {accountModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAccountModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                {editingAcc ? `Edit Ledger Account [${editingAcc.account_code}]` : 'Create Ledger Account'}
              </h3>
              <button onClick={() => setAccountModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAccount} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Account Code *</label>
                  <input
                    type="text"
                    disabled={Boolean(editingAcc)}
                    value={accForm.account_code}
                    onChange={(e) => setAccForm({ ...accForm, account_code: e.target.value })}
                    placeholder="e.g. 5210"
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono disabled:opacity-50"
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Primary Category *</label>
                  <ModernSelect
                    disabled={Boolean(editingAcc)}
                    value={accForm.account_type}
                    onChange={(e) => setAccForm({ ...accForm, account_type: e.target.value as AccountCategory })}
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border disabled:opacity-50"
                  >
                    <option value="ASSET">ASSET</option>
                    <option value="LIABILITY">LIABILITY</option>
                    <option value="EQUITY">EQUITY / CAPITAL</option>
                    <option value="INCOME">INCOME</option>
                    <option value="EXPENSE">EXPENSE</option>
                  </ModernSelect>
                </div>
              </div>

              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Ledger Account Name *</label>
                <input
                  type="text"
                  value={accForm.account_name}
                  onChange={(e) => setAccForm({ ...accForm, account_name: e.target.value })}
                  placeholder="e.g. Office Broadband & Fiber Charges"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Account Group</label>
                  <input
                    type="text"
                    value={accForm.account_group || ''}
                    onChange={(e) => setAccForm({ ...accForm, account_group: e.target.value })}
                    placeholder="e.g. Indirect Expenses"
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border"
                  />
                </div>
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Schedule III Head</label>
                  <input
                    type="text"
                    value={accForm.schedule_iii_head || ''}
                    onChange={(e) => setAccForm({ ...accForm, schedule_iii_head: e.target.value })}
                    placeholder="e.g. Other Expenses"
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border"
                  />
                </div>
              </div>

              {!editingAcc && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-muted-foreground block mb-1">Opening Balance ({getActiveCurrencySymbol()})</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={accForm.opening_balance || ''}
                      onChange={(e) => setAccForm({ ...accForm, opening_balance: parseFloat(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-muted-foreground block mb-1">Dr / Cr Balance Side</label>
                    <ModernSelect
                      value={accForm.opening_balance_type || 'DEBIT'}
                      onChange={(e) => setAccForm({ ...accForm, opening_balance_type: e.target.value as 'DEBIT' | 'CREDIT' })}
                      className="w-full px-3 py-2 rounded-lg bg-secondary border border-border"
                    >
                      <option value="DEBIT">DEBIT (Dr)</option>
                      <option value="CREDIT">CREDIT (Cr)</option>
                    </ModernSelect>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAccountModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={loading}>
                  {editingAcc ? 'Update Account' : 'Create Ledger Account'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MULTI-LINE 8-VOUCHER ACCOUNTING MODAL */}
      <AccountingVoucherModal
        isOpen={voucherModalOpen}
        onClose={() => {
          const rid = lastEditedVoucherRowRef.current;
          lastEditedVoucherRowRef.current = null;
          setVoucherModalOpen(false);
          setEditingVoucher(null);
          setDuplicateVoucher(null);
          restoreAfterOverlay(rid);
        }}
        initialKind={voucherModalKind}
        editingVoucher={editingVoucher}
        duplicateFrom={duplicateVoucher}
      />

      {/* UNIVERSAL PRINT & PDF ENGINE MODAL */}
      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
