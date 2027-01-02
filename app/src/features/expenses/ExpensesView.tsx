import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import { createPortal } from 'react-dom';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import {
  Plus,
  TrendingDown,
  Tag,
  Receipt,
  CreditCard,
  Building2,
  X,
  Check,
  ChevronDown,
  Search,
  AlertCircle,
  RefreshCw,
  Printer,
  MessageSquare,
  Edit2,
  Trash2,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { ExpenseTransaction, ExpenseCategory, CreateExpenseInput } from '../../types/payment';
import { useBankingStore } from '../../store/banking.store';
import { usePaymentStore } from '../../store/payment.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { PrintPreviewTarget } from '../../types/print';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildExpenseAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import {
  TransactionFilterBar,
  StandardDatePreset,
  getPresetDateRange,
  useConfiguredDateRangeState,
} from '../../components/common/TransactionFilterBar';
import { useAppSettingsStore } from '../../store/settings.store';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
import { toLocalYMD, formatVoucherDateShort, formatVoucherTime } from '../../utils/date';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type ExpenseSortCol = 'date' | 'ref' | 'category' | 'vendor' | 'account' | 'notes' | 'amount';

interface ExpenseCategoryDropdownProps {
  categories: ExpenseCategory[];
  selectedCategory: string;
  onSelect: (categoryName: string) => void;
}

interface ExpenseDropdownCoords {
  top: number;
  left: number;
  width: number;
  flipUp: boolean;
}

function computeExpenseDropdownCoords(
  triggerEl: HTMLElement,
  menuHeight?: number
): ExpenseDropdownCoords {
  const rect = triggerEl.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const threshold = menuHeight && menuHeight > 0 ? menuHeight + 12 : 260;
  const flipUp = spaceBelow < threshold && rect.top > 240;
  return {
    top: flipUp ? rect.top - 6 : rect.bottom + 6,
    left: Math.min(rect.left, window.innerWidth - 260),
    width: Math.max(rect.width, 236),
    flipUp,
  };
}

const ExpenseCategoryDropdown: React.FC<ExpenseCategoryDropdownProps> = ({
  categories,
  selectedCategory,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<ExpenseDropdownCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.category_name.toLowerCase().includes(q));
  }, [categories, query]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setPos(null);
  }, []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    setPos(computeExpenseDropdownCoords(triggerRef.current, menuRef.current?.offsetHeight));
  }, [open, filteredCategories.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        closeMenu();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    const handleReposition = () => {
      if (!triggerRef.current) return;
      setPos(computeExpenseDropdownCoords(triggerRef.current, menuRef.current?.offsetHeight));
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [closeMenu, open]);

  const isFiltered = selectedCategory !== 'ALL';

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          if (open) {
            closeMenu();
          } else {
            setPos(computeExpenseDropdownCoords(e.currentTarget));
            setOpen(true);
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 border transition-colors cursor-pointer ${
          isFiltered
            ? 'bg-primary text-primary-foreground border-primary shadow-xs'
            : 'bg-secondary/45 text-foreground border-border hover:bg-secondary/80 hover:border-border/90'
        }`}
      >
        <Tag className={`w-3.5 h-3.5 shrink-0 ${isFiltered ? 'text-primary-foreground' : 'text-primary'}`} />
        <span className="truncate max-w-[190px]">
          {isFiltered ? selectedCategory : 'All Categories'}
        </span>
        <span
          className={`text-[10.5px] px-1.5 py-0.2 rounded-md tabular-nums font-semibold ${
            isFiltered
              ? 'bg-white/20 text-white'
              : 'bg-background/80 text-muted-foreground border border-border/60'
          }`}
        >
          {categories.length}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isFiltered && (
        <button
          type="button"
          onClick={() => onSelect('ALL')}
          title="Reset to All Categories"
          className="h-8 px-2 rounded-lg text-[11.5px] font-medium border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary/60 inline-flex items-center gap-1 transition-colors"
        >
          <X className="w-3 h-3" />
          <span>Reset</span>
        </button>
      )}

      {open &&
        pos !== null &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: pos.flipUp ? undefined : pos.top,
              bottom: pos.flipUp ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              minWidth: pos.width,
            }}
            className={`z-[9999] max-w-[280px] rounded-xl border border-border bg-card/95 backdrop-blur-md shadow-xl p-1.5 space-y-1 transition-[opacity,transform] duration-100 ${
              pos.flipUp ? 'origin-bottom' : 'origin-top'
            } animate-in fade-in zoom-in-95`}
          >
            {categories.length > 5 && (
              <div className="relative pb-0.5">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter categories..."
                  autoFocus
                  className="w-full h-7 pl-7 pr-6 rounded-lg bg-secondary/40 border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <div className="max-h-60 overflow-y-auto space-y-0.5 pr-0.5">
              <button
                type="button"
                role="option"
                aria-selected={selectedCategory === 'ALL'}
                onClick={() => {
                  onSelect('ALL');
                  closeMenu();
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                  selectedCategory === 'ALL'
                    ? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
                    : 'text-foreground hover:bg-secondary/70 font-medium'
                }`}
              >
                <span className="truncate">All Categories</span>
                {selectedCategory === 'ALL' ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span className="text-[10.5px] text-muted-foreground tabular-nums">{categories.length}</span>
                )}
              </button>

              {filteredCategories.length > 0 ? (
                filteredCategories.map((c) => {
                  const active = selectedCategory === c.category_name;
                  return (
                    <button
                      key={c.category_id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onSelect(c.category_name);
                        closeMenu();
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                        active
                          ? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
                          : 'text-foreground hover:bg-secondary/70 font-medium'
                      }`}
                    >
                      <span className="truncate">{c.category_name}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              ) : (
                <div className="px-2.5 py-3 text-center text-[11px] text-muted-foreground">
                  No matching categories
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export const ExpensesView: React.FC = () => {
  useActiveCurrencySymbol();
  const initialSnap = useMemo(() => getInitialRouteSnapshot('purchase-expenses'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const defaultPurchasePeriod = useAppSettingsStore((s) => s.settings.default_period_purchase);
  const [expenses, setExpenses] = useState<ExpenseTransaction[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [visibleCount, setVisibleCount] = useState(150);
  const expensesScrollRef = useRef<HTMLDivElement>(null);
  const showTableLoader = useDeferredLoading(isLoading, 120);
  const [searchQuery, setSearchQuery] = useState<string>(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [selectedCategory, setSelectedCategory] = useState<string>(
    () => (typeof initialSnapFilters?.selectedCategory === 'string' ? initialSnapFilters.selectedCategory : 'ALL')
  );
  const {
    dateFilter,
    setDateFilter,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
  } = useConfiguredDateRangeState(defaultPurchasePeriod, 'this_month');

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

  const { setCurrentRoute, setAnalyticsMode } = useUIStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  // Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [editingExpenseId, setEditingExpenseId] = useState<number | null>(null);
  const [isAddCatModalOpen, setIsAddCatModalOpen] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New Expense Form State
  const [formDate, setFormDate] = useState<string>(() => toLocalYMD(new Date()));
  const [formCategoryId, setFormCategoryId] = useState<number>(1);
  const [formAmount, setFormAmount] = useState<string>('');
  const [formPaymentMode, setFormPaymentMode] = useState<'CASH' | 'BANK'>('CASH');
  const [formBankAccountId, setFormBankAccountId] = useState<number>(1);
  const [formTaxRate, setFormTaxRate] = useState<number>(0);
  const [formTaxType, setFormTaxType] = useState<1 | 2>(1); // 1=Exclusive, 2=Inclusive
  const [formVendorName, setFormVendorName] = useState<string>('');
  const [formVendorGstin, setFormVendorGstin] = useState<string>('');
  const [formRefNumber, setFormRefNumber] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');

  // New Category Form State
  const [newCatName, setNewCatName] = useState<string>('');
  const [newCatDesc, setNewCatDesc] = useState<string>('');

  const { accounts, loadAccounts } = useBankingStore();
  const { summaryStatsByType, loadPaymentSummaryStats } = usePaymentStore();
  const expStats = summaryStatsByType[7];
  const { activeCompany } = useCompanyStore();

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [expRes, catRes] = await Promise.all([
        window.api.listExpenses(),
        window.api.listExpenseCategories(),
        loadPaymentSummaryStats(7, {
          start_date: customStartDate || undefined,
          end_date: customEndDate || undefined,
          category_name: selectedCategory !== 'ALL' ? selectedCategory : undefined,
          search: searchQuery.trim() || undefined,
        }),
      ]);
      if (expRes.success && expRes.expenses) {
        setExpenses(expRes.expenses);
      }
      if (catRes.success && catRes.categories) {
        setCategories(catRes.categories);
        if (catRes.categories.length > 0 && !formCategoryId) {
          setFormCategoryId(catRes.categories[0].category_id);
        }
      }
    } catch (err) {
      console.error('Failed to load expenses data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    loadAccounts();
  }, []);

  useEffect(() => {
    loadPaymentSummaryStats(7, {
      start_date: customStartDate || undefined,
      end_date: customEndDate || undefined,
      category_name: selectedCategory !== 'ALL' ? selectedCategory : undefined,
      search: searchQuery.trim() || undefined,
    });
  }, [loadPaymentSummaryStats, customStartDate, customEndDate, selectedCategory, searchQuery]);

  useEffect(() => {
    const consumePending = () => {
      if ((window as any).__bgsPendingShortcutAction === 'new-expense') {
        (window as any).__bgsPendingShortcutAction = null;
        handleOpenNewExpense();
      }
    };
    consumePending();
    const onAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string }>).detail;
      if (detail?.action === 'new-expense') {
        (window as any).__bgsPendingShortcutAction = null;
        handleOpenNewExpense();
      }
    };
    window.addEventListener('bgs:shortcut-action', onAction);
    return () => window.removeEventListener('bgs:shortcut-action', onAction);
  }, [categories]);

  // Filtered Expenses (timezone-safe YYYY-MM-DD bounds)
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      const expDate = (exp.txn_date || '').slice(0, 10);
      if (customStartDate && expDate < customStartDate) return false;
      if (customEndDate && expDate > customEndDate) return false;

      // Category filter
      if (selectedCategory !== 'ALL' && exp.category_name !== selectedCategory) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesRef = exp.txn_ref_number_char?.toLowerCase().includes(q);
        const matchesCat = exp.category_name?.toLowerCase().includes(q);
        const matchesNotes = exp.notes?.toLowerCase().includes(q);
        const matchesVendor = exp.vendor_name?.toLowerCase().includes(q);
        return matchesRef || matchesCat || matchesNotes || matchesVendor;
      }

      return true;
    });
  }, [expenses, customStartDate, customEndDate, selectedCategory, searchQuery]);

  // 3-State Clickable Column Sorting (Default: normal)
  const {
    sortState,
    setSortState,
    toggleSort,
    sortedItems: sortedExpenses,
  } = useTableSort<ExpenseTransaction, ExpenseSortCol>(filteredExpenses, {
    date: (e) => (e.txn_date || '').slice(0, 10),
    ref: (e) => e.txn_ref_number_char || '',
    category: (e) => e.category_name || '',
    vendor: (e) => e.vendor_name || '',
    account: (e) => (e.payment_mode === 'CASH' ? 'Cash in Hand' : e.bank_account_name || 'Bank Account'),
    notes: (e) => e.notes || '',
    amount: (e) => e.amount || 0,
  });

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'purchase-expenses',
    filters: {
      searchQuery,
      selectedCategory,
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
      if (typeof f.selectedCategory === 'string') setSelectedCategory(f.selectedCategory);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.customStartDate === 'string') setCustomStartDate(f.customStartDate);
      if (typeof f.customEndDate === 'string') setCustomEndDate(f.customEndDate);
      if (f.sortKey !== undefined) {
        setSortState({
          key: (f.sortKey as ExpenseSortCol | null) ?? null,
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
    items: sortedExpenses,
    onSelect: (exp) => handleOpenEditExpense(exp),
  });

  useEscapeKeyDismiss(isAddModalOpen, () => {
    const id = editingExpenseId;
    setIsAddModalOpen(false);
    restoreAfterOverlay(id);
  });
  useEscapeKeyDismiss(isAddCatModalOpen, () => {
    setIsAddCatModalOpen(false);
    restoreAfterOverlay();
  });

  const handleExportXLS = () => {
    const headers = ['Date', 'Reference ID', 'Expense Category', 'Vendor / Payee', 'Payment Account', 'Description / Notes', 'Amount'];
    const rows = sortedExpenses.map((exp) => [
      exp.txn_date,
      `"${exp.txn_ref_number_char || ''}"`,
      `"${exp.category_name || ''}"`,
      `"${exp.vendor_name || ''}"`,
      `"${exp.payment_mode === 'CASH' ? 'Cash in Hand' : exp.bank_account_name || 'Bank Account'}"`,
      `"${(exp.notes || '').replace(/"/g, '""')}"`,
      (exp.amount || 0).toFixed(2),
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Expenses_Register_${toLocalYMD(new Date())}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Metrics — strictly backed by full-period SQL summary (zero client-side LIMIT reductions)
  const metrics = {
    total: expStats?.totalAmount ?? 0,
    direct: expStats?.directAmount ?? 0,
    indirect: expStats?.indirectAmount ?? 0,
    count: expStats?.totalCount ?? filteredExpenses.length,
  };

  const handleOpenEditExpense = (exp: ExpenseTransaction) => {
    captureForOverlay(exp.txn_id);
    setEditingExpenseId(exp.txn_id);
    setFormDate((exp.txn_date || '').slice(0, 10) || toLocalYMD(new Date()));
    setFormCategoryId(exp.category_id || categories[0]?.category_id || 1);
    setFormAmount(String(exp.amount || 0));
    setFormPaymentMode(exp.payment_mode === 'BANK' ? 'BANK' : 'CASH');
    setFormBankAccountId(exp.bank_account_id || 1);
    setFormTaxRate(exp.tax_rate || 0);
    setFormTaxType(1);
    setFormVendorName(exp.vendor_name || '');
    setFormVendorGstin(exp.vendor_gstin || '');
    setFormRefNumber(exp.reference_number || '');
    setFormNotes(exp.notes || '');
    setErrorMsg(null);
    setIsAddModalOpen(true);
  };

  const handleOpenNewExpense = () => {
    captureForOverlay();
    setEditingExpenseId(null);
    setFormDate(toLocalYMD(new Date()));
    setFormCategoryId(categories[0]?.category_id || 1);
    setFormAmount('');
    setFormPaymentMode('CASH');
    setFormBankAccountId(1);
    setFormTaxRate(0);
    setFormTaxType(1);
    setFormVendorName('');
    setFormVendorGstin('');
    setFormRefNumber('');
    setFormNotes('');
    setErrorMsg(null);
    setIsAddModalOpen(true);
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(formAmount);
    if (!amt || amt <= 0) {
      setErrorMsg('Please enter a valid expense amount.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const payload: CreateExpenseInput = {
        category_id: formCategoryId,
        expense_date: formDate,
        amount: amt,
        payment_mode: formPaymentMode,
        bank_account_id: formPaymentMode === 'BANK' ? formBankAccountId : 1,
        tax_rate: formTaxRate,
        is_tax_inclusive: formTaxType === 2,
        vendor_name: formVendorName.trim() || '',
        vendor_gstin: formVendorGstin.trim() || '',
        reference_number: formRefNumber.trim() || '',
        notes: formNotes.trim() || '',
      };

      const res = editingExpenseId
        ? await window.api.updateExpense(editingExpenseId, payload)
        : await window.api.recordExpense(payload);
      if (res.success) {
        const savedId = editingExpenseId;
        setIsAddModalOpen(false);
        setEditingExpenseId(null);
        setFormAmount('');
        setFormVendorName('');
        setFormVendorGstin('');
        setFormRefNumber('');
        setFormNotes('');
        await loadData();
        restoreAfterOverlay(savedId ?? (res as any).txn_id);
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      } else {
        setErrorMsg(res.error || 'Failed to save expense.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Error occurred while saving expense.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;

    try {
      const res = await window.api.createExpenseCategory(newCatName.trim(), newCatDesc.trim());
      if (res.success && res.category) {
        setCategories((prev) => [...prev, res.category!]);
        setFormCategoryId(res.category.category_id);
        setIsAddCatModalOpen(false);
        setNewCatName('');
        setNewCatDesc('');
        restoreAfterOverlay();
      }
    } catch (err) {
      console.error('Failed to create category:', err);
    }
  };

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<Receipt className="w-5 h-5" />}
        title="Expenses & Overhead Register"
        subtitle="Track business operating costs, indirect overheads, GST input claims & petty cash outflows"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => loadData()}
              disabled={isLoading}
              className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors inline-flex items-center justify-center"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => {
                captureForOverlay();
                setIsAddCatModalOpen(true);
              }}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 border border-border bg-card hover:bg-secondary text-foreground rounded-lg text-[13px] font-semibold shadow-xs transition-all"
            >
              <Tag className="w-3.5 h-3.5 text-primary" />
              <span>Add Category</span>
            </button>
            <button
              onClick={handleOpenNewExpense}
              className="h-9 px-4 inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-[13px] shadow-xs transition-all shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Record Expense</span>
            </button>
          </div>
        }
      />

      {/* Dynamic KPI Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Total Expenses</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-rose-500 mt-1">
              {getActiveCurrencySymbol()}{metrics.total.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[10px] text-muted-foreground">Filtered timeframe outflows</span>
          </div>
          <div className="p-3 bg-rose-500/10 text-rose-500 rounded-xl">
            <TrendingDown className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Direct Expenses</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-blue-500 mt-1">
              {getActiveCurrencySymbol()}{metrics.direct.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Freight, wages &amp; packing</span>
          </div>
          <div className="p-3 bg-blue-500/10 text-blue-500 rounded-xl">
            <CurrencyIcon className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Indirect Overheads</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-amber-500 mt-1">
              {getActiveCurrencySymbol()}{metrics.indirect.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </h3>
            <span className="text-[11px] text-muted-foreground">Rent, utilities &amp; office</span>
          </div>
          <div className="p-3 bg-amber-500/10 text-amber-500 rounded-xl">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Expense Entries</p>
            <h3 className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1">
              {metrics.count}
            </h3>
            <span className="text-[11px] text-muted-foreground tabular-nums">{categories.length} active categories</span>
          </div>
          <div className="p-3 bg-primary/10 text-primary rounded-xl">
            <Building2 className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Standardized Filter Toolbar */}
      <TransactionFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchKeyDown={handleSearchKeyDown}
        searchPlaceholder="Search vendor, Reference ID, notes..."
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
            module: 'EXPENSES',
            title: 'Business Expenses Analytics',
            sourceRoute: 'purchase-expenses',
            sourceLabel: 'Expenses',
            dateFrom: customStartDate,
            dateTo: customEndDate,
          })
        }
        analyticsTitle="Open Expenses Analytics"
        onExportClick={handleExportXLS}
        exportTitle="Export Expenses to Excel / CSV"
        onPrintClick={() =>
          setPrintTarget({
            kind: 'report',
            report: {
              title: 'EXPENSES REGISTER',
              dateRange: `${customStartDate} to ${customEndDate}`,
              filtersText: selectedCategory !== 'ALL' ? `Category: ${selectedCategory}` : undefined,
              summaryCards: [
                { label: 'Total Entries', value: `${metrics.count}` },
                {
                  label: 'Total Expense',
                  value: `${getActiveCurrencySymbol()}${metrics.total.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                },
              ],
              columns: [
                { key: 'date', label: 'Date', isMono: true },
                { key: 'ref', label: 'Voucher No', isMono: true },
                { key: 'category', label: 'Category' },
                { key: 'vendor', label: 'Vendor / Payee' },
                { key: 'account', label: 'Account' },
                { key: 'amount', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
              ],
              rows: sortedExpenses.map((e) => ({
                date: e.txn_date,
                ref: e.txn_ref_number_char,
                category: e.category_name,
                vendor: e.vendor_name || '—',
                account: e.payment_mode === 'CASH' ? 'Cash in Hand' : e.bank_account_name || 'Bank',
                amount: `${getActiveCurrencySymbol()}${(e.amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              })),
              totalsRow: {
                vendor: 'TOTAL EXPENSES',
                amount: `${getActiveCurrencySymbol()}${metrics.total.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              },
            },
          })
        }
        printTitle="Print Expenses Register"
      >
        {/* Modern Category Filter Dropdown (All Categories default) */}
        <ExpenseCategoryDropdown
          categories={categories}
          selectedCategory={selectedCategory}
          onSelect={setSelectedCategory}
        />
      </TransactionFilterBar>

      {/* Expenses Table */}
      <div className="bg-card border border-border/80 rounded-2xl shadow-sm overflow-hidden">
        <div
          ref={expensesScrollRef}
          className="overflow-x-auto max-h-[68vh] overflow-y-auto"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (sortedExpenses.length > visibleCount && el.scrollHeight - el.scrollTop - el.clientHeight < 600) {
              setVisibleCount((c) => Math.min(sortedExpenses.length, c + 150));
            }
          }}
        >
          <TopProgressBar active={showTableLoader} />
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/50 text-muted-foreground border-b border-border uppercase text-[11px] font-semibold tracking-wider">
              <tr>
                <SortableTh label="Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Reference ID" sortKey="ref" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Expense Category" sortKey="category" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Vendor / Payee" sortKey="vendor" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Payment Account" sortKey="account" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Description / Notes" sortKey="notes" sortState={sortState} onSort={toggleSort} />
                <SortableTh label={`Amount (${getActiveCurrencySymbol()})`} sortKey="amount" sortState={sortState} onSort={toggleSort} align="right" />
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            {showTableLoader && sortedExpenses.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="p-0">
                    <TableSkeleton rows={8} cols={7} label="Loading expenses register..." />
                  </td>
                </tr>
              </tbody>
            ) : isLoading && sortedExpenses.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    Loading expenses register...
                  </td>
                </tr>
              </tbody>
            ) : sortedExpenses.length === 0 ? (
              <tbody className="divide-y divide-border/60">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    <Receipt className="w-10 h-10 mx-auto mb-2 opacity-30" />
                    <p className="font-semibold text-foreground">No expense records found</p>
                    <p className="text-xs mt-0.5">Click "+ Record Expense" to log your first business expense</p>
                  </td>
                </tr>
              </tbody>
            ) : (
              <VirtualTableBody
                items={sortedExpenses}
                rowHeight={56}
                colCount={8}
                containerRef={expensesScrollRef}
                resetKey={`${dateFilter}:${customStartDate}:${customEndDate}`}
                renderRow={(exp, rowIdx) => (
                  <tr
                    key={exp.txn_id}
                    data-row-id={exp.txn_id}
                    ref={setKbRowRef(rowIdx)}
                    onMouseEnter={() => setKbRowIdx(rowIdx)}
                    onClick={() => handleOpenEditExpense(exp)}
                    title="Click to open editable expense entry"
                    className={`hover:bg-primary/5 cursor-pointer transition-colors ${
                      kbRowIdx === rowIdx ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : ''
                    }`}
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap tabular-nums">
                      <div className="text-[13px] font-medium text-foreground">
                        {formatVoucherDateShort(exp.txn_date)}
                      </div>
                      {formatVoucherTime(exp.txn_date_created) && (
                        <div className="text-[11px] font-normal text-slate-400">
                          {formatVoucherTime(exp.txn_date_created)}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-foreground">
                      {exp.txn_ref_number_char}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2.5 py-0.5 rounded-full">
                        <Tag className="w-3 h-3" />
                        {exp.category_name}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-foreground font-medium">
                      {exp.vendor_name || <span className="text-muted-foreground">-</span>}
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground">
                      <span className="inline-flex items-center gap-1 text-foreground font-medium">
                        {exp.payment_mode === 'CASH' ? 'Cash in Hand' : exp.bank_account_name || 'Bank Account'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground truncate max-w-xs">
                      {exp.notes || '-'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-rose-500 text-sm">
                      {getActiveCurrencySymbol()} {(exp.amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setPrintTarget({
                              kind: 'voucher',
                              voucher: { kind: 'expense', expense: exp },
                            })
                          }
                          className="p-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                          title="Print Expense Voucher"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <RowActionMenu
                          title="Expense Actions"
                          items={[
                            {
                              id: 'edit-exp',
                              label: 'View / Edit Expense',
                              icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                              onClick: () => handleOpenEditExpense(exp),
                            },
                            {
                              id: 'wa-exp',
                            label: 'Share on WhatsApp',
                            icon: <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />,
                            variant: 'success',
                            onClick: () =>
                              openWhatsAppShare({
                                documentType: 'EXPENSE',
                                title: `Share Expense ${exp.txn_ref_number_char}`,
                                refNumber: exp.txn_ref_number_char,
                                date: exp.txn_date,
                                amount: exp.amount,
                                defaultPartyName: exp.vendor_name || exp.category_name,
                                defaultMessage: `Expense Voucher from ${activeCompany?.name || 'Our Business'}:\n• Voucher #: ${exp.txn_ref_number_char}\n• Date: ${exp.txn_date}\n• Category: ${exp.category_name}\n• Amount: ${getActiveCurrencySymbol()}${Number(exp.amount || 0).toFixed(2)}${exp.vendor_name ? `\n• Paid To: ${exp.vendor_name}` : ''}`,
                                pdfHtmlBuilder: () =>
                                  buildExpenseAttachmentHtml({
                                    expense: exp,
                                    companyName: activeCompany?.name || 'My Business',
                                    companyPhone: (activeCompany as any)?.phone || '',
                                    companyGstin: (activeCompany as any)?.gstin || '',
                                  }),
                                pdfFileName: exp.txn_ref_number_char,
                              }),
                          },
                          {
                            id: 'del-exp',
                            label: 'Delete Expense',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            variant: 'danger',
                            dividerBefore: true,
                            onClick: async () => {
                              if (
                                window.confirm(
                                  `Delete expense "${exp.txn_ref_number_char}" (${getActiveCurrencySymbol()}${Number(exp.amount || 0).toLocaleString(getBaseCurrencyMeta().locale)})?`
                                )
                              ) {
                                const res = await window.api.deletePayment(exp.txn_id);
                                if (res.success) {
                                  await loadData();
                                  window.dispatchEvent(new CustomEvent('bgs:data-changed'));
                                }
                              }
                            },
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
        {(sortedExpenses.length > visibleCount || metrics.count > sortedExpenses.length) && (
          <div className="px-4 py-2 border-t border-border bg-secondary/20 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              Showing {Math.min(visibleCount, sortedExpenses.length).toLocaleString()} of {Math.max(metrics.count, sortedExpenses.length).toLocaleString()} expenses — auto-loads as you scroll
            </span>
          </div>
        )}
      </div>

      {/* Record Expense Modal */}
      {isAddModalOpen && (
        <div
          onClick={() => {
            const id = editingExpenseId;
            setIsAddModalOpen(false);
            restoreAfterOverlay(id);
          }}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-card rounded-2xl shadow-2xl border border-slate-200 dark:border-border w-full max-w-lg overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
                <Receipt className="w-5 h-5 text-rose-600" />
                {editingExpenseId ? 'Edit Expense Entry' : 'Record Business Expense'}
              </h3>
              <button
                onClick={() => {
                  const id = editingExpenseId;
                  setIsAddModalOpen(false);
                  restoreAfterOverlay(id);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateExpense} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Expense Category *
                  </label>
                  <ModernSelect
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                    required
                  >
                    {categories.map((c) => (
                      <option key={c.category_id} value={c.category_id}>
                        {c.category_name}
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Expense Date *
                  </label>
                  <CalendarDatePicker
                    value={formDate}
                    onChange={setFormDate}
                    variant="form"
                    title="Select Expense Date"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Total Amount ({getActiveCurrencySymbol()}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  placeholder="0.00"
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:border-primary outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Paid Via *
                  </label>
                  <ModernSelect
                    value={formPaymentMode}
                    onChange={(e) => setFormPaymentMode(e.target.value as 'CASH' | 'BANK')}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                  >
                    <option value="CASH">Cash in Hand</option>
                    <option value="BANK">Bank Account / Online</option>
                  </ModernSelect>
                </div>

                {formPaymentMode === 'BANK' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Bank Account
                    </label>
                    <ModernSelect
                      value={formBankAccountId}
                      onChange={(e) => setFormBankAccountId(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                    >
                      {accounts.map((b) => (
                        <option key={b.account_id} value={b.account_id}>
                          {b.account_name} ({b.bank_name})
                        </option>
                      ))}
                    </ModernSelect>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      GST Tax Slab
                    </label>
                    <ModernSelect
                      value={formTaxRate}
                      onChange={(e) => setFormTaxRate(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                    >
                      <option value={0}>0% (None)</option>
                      <option value={5}>GST @ 5%</option>
                      <option value={12}>GST @ 12%</option>
                      <option value={18}>GST @ 18%</option>
                      <option value={28}>GST @ 28%</option>
                    </ModernSelect>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payee / Vendor Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Reliance Energy"
                    value={formVendorName}
                    onChange={(e) => setFormVendorName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bill / Voucher Ref No
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. BILL-4912"
                    value={formRefNumber}
                    onChange={(e) => setFormRefNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 font-mono focus:border-primary outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Remarks / Description
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Notes about this expense..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 resize-none focus:border-primary outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const id = editingExpenseId;
                    setIsAddModalOpen(false);
                    restoreAfterOverlay(id);
                  }}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-semibold shadow-md shadow-rose-600/20 hover:bg-rose-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Recording...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Category Modal */}
      {isAddCatModalOpen && (
        <div
          onClick={() => {
            setIsAddCatModalOpen(false);
            restoreAfterOverlay();
          }}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-card rounded-2xl shadow-2xl border border-slate-200 dark:border-border w-full max-w-sm overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <Tag className="w-4 h-4 text-primary" />
                Add Expense Category
              </h3>
              <button
                onClick={() => {
                  setIsAddCatModalOpen(false);
                  restoreAfterOverlay();
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Office Stationery"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Pens, paper, printer toner"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-primary outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddCatModalOpen(false);
                    restoreAfterOverlay();
                  }}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-primary text-white rounded-lg text-xs font-semibold hover:bg-primary-hover shadow-sm"
                >
                  Create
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
