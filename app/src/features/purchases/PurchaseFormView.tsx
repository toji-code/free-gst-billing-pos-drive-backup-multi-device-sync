import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { AlertCircle, Boxes, ChevronDown, Info, Plus, Trash2, Warehouse, X } from 'lucide-react';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import { usePurchaseStore } from '../../store/purchase.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { useInventoryStore } from '../../store/inventory.store';
import { useBankingStore } from '../../store/banking.store';
import { useTaxStore } from '../../store/tax.store';
import { useCompanyStore } from '../../store/company.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { CurrencySelectorPill } from '../../components/common/CurrencySelectorPill';
import {
  buildCurrencyNoteTag,
  extractCurrencyCodeFromNote,
  extractCurrencyTagMeta,
  formatQty,
  getActiveCurrenciesList,
  getBaseCurrencyMeta,
  stripCurrencyTag,
  getActiveCurrencySymbol,
} from '../../utils/currency';
import { buildInvoiceAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import {
  CreatePurchaseTransactionInput,
  PurchaseTransaction,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../../types/purchase';
import { CreateLineItemInput } from '../../types/transaction';
import { Party } from '../../types/party';
import {
  GST_STATES,
  normalizeGstState,
  resolveBillPlaceOfSupply,
} from '../../utils/gst-states';
import { isInterStateGstSupply, isUtgstSupply, round2 } from '../../utils/gst-calculator';
import {
  calculateBillingSummary,
  computeDueDateFromTerms,
  computeMrpDiffPercent,
  computePriceFromMrpDiscount,
  computeSettlementState,
  DiscountEditDriver,
  ensureTrailingBlankRow,
  inferSavedAutoRoundOff,
  isLineRowEmpty,
  isValidGstin,
  parseDecimalDraft,
  removeLineAndShiftDrivers,
  restoreUndoForTab,
  scalePriceAndMrpForUnit,
  shouldIgnoreEnterBleed,
  syncDiscountFromAmount,
  syncDiscountFromPercent,
  validateAttachmentFile,
} from '../../utils/billing-form-math';
import { Item } from '../../types/item';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import {
  ItemSearchDropdown,
  filterItemsForDropdown,
  findExactBarcodeMatch,
  resolveBarcodeEnter,
} from '../../components/common/ItemSearchDropdown';
import {
  CloseVoucherConfirmModal,
  shouldConfirmVoucherClose,
} from '../../components/common/CloseVoucherConfirmModal';
import { ModernSelect } from '../../components/common/ModernSelect';
import {
  BILLING_FONT_STYLE,
  BillingAttachmentItem,
  BillingAttachmentPreviewModal,
  BillingColumnVisibility,
  BillingModeBar,
  BillingPartyDropdown,
  BillingPaymentAttachmentsCard,
  BillingQuickCalculator,
  BillingStickyFooter,
  BillingSummaryCard,
  BillingTabBar,
  BillingUndoToast,
  TABULAR_NUMS_STYLE,
  useDiscountAxisSplit,
} from '../billing/BillingWorkspacePrimitives';

interface PurchaseFormViewProps {
  onClose: () => void;
  onSuccess?: (savedTxn?: PurchaseTransaction) => void;
  initialDocType?: number;
  editingTransaction?: PurchaseTransaction | null;
}

export type FormAttachment = BillingAttachmentItem;

interface DraftPurchaseInvoice {
  id: string;
  tabTitle: string;
  selectedPartyId: number | null;
  supplierName: string;
  supplierPhone: string;
  supplierAddress: string;
  supplierGstin: string;
  supplierState: string;
  supplierInvoiceNumber: string;
  supplierInvoiceDate: string;
  placeOfSupply: string;
  storeId: number;
  bankAccountId: number | null;
  txnDate: string;
  dueDate: string;
  paymentTerms: string;
  paymentTypeId: number;
  itcApplicable: number;
  reverseCharge: number;
  updatePurchasePrice: boolean;
  priceIncludesTax: boolean;
  lineItems: CreateLineItemInput[];
  discountDrivers: DiscountEditDriver[];
  additionalCharges: { name: string; baseAmount: number; taxRatePercent: number }[];
  billDiscountPercent: number;
  billDiscountAmount: number;
  autoRoundOff: boolean;
  amountPaidText: string;
  isMarkedAsPaid: boolean;
  notes: string;
  terms: string;
  hasDescription: boolean;
  attachments: BillingAttachmentItem[];
}

const STANDARD_GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28];
const BASE_UNITS = ['NONE', 'PCS', 'BOX', 'KGS', 'LTR', 'MTR', 'PKT', 'SET', 'NOS', 'BAG', 'DZN'];

const createDefaultLine = (defaultStoreId = 1, priceIncludesTax = true): CreateLineItemInput => ({
  item_name: '',
  quantity: 1,
  lineitem_free_quantity: 0,
  priceperunit: 0,
  discount_percent: 0,
  discount_amount: 0,
  tax_rate: 0,
  lineitem_tax_id: 1,
  lineitem_tax_type: priceIncludesTax ? 2 : 1,
  cess_percent: 0,
  cess_per_unit: 0,
  hsn_sac_code: '',
  unit_name: 'PCS',
  lineitem_unit_id: 1,
  lineitem_store_id: defaultStoreId,
  batch_number: '',
  mfg_date: '',
  expiry_date: '',
  mrp: 0,
  serial_numbers: [],
});

export const PurchaseFormView: React.FC<PurchaseFormViewProps> = ({
  onClose,
  onSuccess,
  initialDocType,
  editingTransaction: propEditingTxn,
}) => {
  const {
    createTransaction,
    updateTransaction,
    openPrintModal,
    paymentTypes,
    loadPaymentTypes,
    editorDocType,
    editingTransaction: storeEditingTxn,
  } = usePurchaseStore();

  const editingTxn = propEditingTxn ?? storeEditingTxn;

  const { parties, loadParties, openCreateModal: openPartyModal, lastCreatedParty } = usePartyStore();
  const { items, loadItems, openCreateModal: openItemModal, lastCreatedItem, isAddEditModalOpen: isItemModalOpen } = useItemStore();
  const { stores, loadStores, loadBatches } = useInventoryStore();
  const { accounts: bankAccounts, loadAccounts: loadBankAccounts } = useBankingStore();
  const { taxCodes, loadTaxCodes } = useTaxStore();
  const { activeCompany } = useCompanyStore();
  const appSettings = useAppSettingsStore((s) => s.settings);

  const defaultStoreId = useMemo(
    () => stores.find((s) => s.is_default === 1)?.store_id || stores[0]?.store_id || 1,
    [stores]
  );

  const docType = initialDocType || editorDocType || TXN_TYPE_PURCHASE_BILL;

  // Refs for keyboard navigation pipeline & auto-linking newly created items/parties
  const partyInputRef = useRef<HTMLInputElement>(null);
  const gstinInputRef = useRef<HTMLInputElement>(null);
  const billNumberInputRef = useRef<HTMLInputElement>(null);
  const billDateRef = useRef<HTMLElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const settlementInputRef = useRef<HTMLInputElement>(null);
  const itemInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const mrpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const qtyInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const freeQtyInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const priceInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const discPctInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [cellDrafts, setCellDrafts] = useState<Record<string, string>>({});
  const [mrpDiscPopoverIdx, setMrpDiscPopoverIdx] = useState<number | null>(null);
  const [mrpDiscDraft, setMrpDiscDraft] = useState<string>('');
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const tableCardRef = useRef<HTMLDivElement>(null);
  const priceColHeaderRef = useRef<HTMLTableCellElement>(null);
  const submittingRef = useRef<boolean>(false);
  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(null);

  const pendingItemRowRef = useRef<number | null>(null);
  const pendingPartySelectRef = useRef<boolean>(false);
  const handledCreatedItemRef = useRef<Item | null>(lastCreatedItem);
  const handledCreatedPartyRef = useRef<Party | null>(lastCreatedParty);
  const partyContainerRef = useRef<HTMLDivElement>(null);

  const [showShareMenu, setShowShareMenu] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<BillingColumnVisibility>({
    hsn: false,
    warehouse: false,
    batch: false,
    expiry: false,
    serial: false,
  });
  const splitLeftPx = useDiscountAxisSplit(tableCardRef, priceColHeaderRef, [
    columnVisibility.hsn,
    columnVisibility.warehouse,
    columnVisibility.batch,
    columnVisibility.expiry,
    columnVisibility.serial,
  ]);
  const splitGridStyle =
    splitLeftPx !== null
      ? { gridTemplateColumns: `${splitLeftPx}px minmax(0, 1fr)` }
      : undefined;
  const [showPricingTooltip, setShowPricingTooltip] = useState(false);
  const [showFreeQtyTooltip, setShowFreeQtyTooltip] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<BillingAttachmentItem | null>(null);
  const [batchModalRowIdx, setBatchModalRowIdx] = useState<number | null>(null);
  const [undoDeleteState, setUndoDeleteState] = useState<{
    tabId: string;
    lines: CreateLineItemInput[];
    drivers: DiscountEditDriver[];
    index: number;
    label: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const pendingBillNoTimerRef = useRef<number | null>(null);
  const pendingBillNoFocusInCleanupRef = useRef<(() => void) | null>(null);
  const lastSupplierEnterTsRef = useRef<number>(0);

  const cancelPendingBillNoFocus = useCallback(() => {
    if (pendingBillNoTimerRef.current !== null) {
      window.clearTimeout(pendingBillNoTimerRef.current);
      pendingBillNoTimerRef.current = null;
    }
    if (pendingBillNoFocusInCleanupRef.current) {
      pendingBillNoFocusInCleanupRef.current();
      pendingBillNoFocusInCleanupRef.current = null;
    }
  }, []);

  const clearUndoToast = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoDeleteState(null);
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingBillNoFocus();
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, [cancelPendingBillNoFocus]);

  const initialPlaceOfSupply = resolveBillPlaceOfSupply({
    defaultPlaceOfSupply: appSettings.default_place_of_supply,
    companyGstin: activeCompany?.gstin,
    companyState: activeCompany?.state,
    autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
  });

  // Multi-tab draft state (default pricing mode: Tax-Inclusive = true, Round Off = ON)
  const [drafts, setDrafts] = useState<DraftPurchaseInvoice[]>([
    {
      id: 'pur-1',
      tabTitle: 'New Purchase',
      selectedPartyId: null,
      supplierName: '',
      supplierPhone: '',
      supplierAddress: '',
      supplierGstin: '',
      supplierState: initialPlaceOfSupply,
      supplierInvoiceNumber: '',
      supplierInvoiceDate: new Date().toISOString().split('T')[0],
      placeOfSupply: initialPlaceOfSupply,
      storeId: defaultStoreId,
      bankAccountId: 1,
      txnDate: new Date().toISOString().split('T')[0],
      dueDate: new Date().toISOString().split('T')[0],
      paymentTerms: 'Due On Receipt',
      paymentTypeId: 1,
      itcApplicable: 1,
      reverseCharge: 0,
      updatePurchasePrice: true,
      priceIncludesTax: true,
      lineItems: [createDefaultLine(defaultStoreId, true)],
      discountDrivers: ['percent'],
      additionalCharges: [],
      billDiscountPercent: 0,
      billDiscountAmount: 0,
      autoRoundOff: true,
      amountPaidText: '0',
      isMarkedAsPaid: false,
      notes: '',
      terms: 'Goods received in good condition.',
      hasDescription: false,
      attachments: [],
    },
  ]);

  const [activeDraftId, setActiveDraftId] = useState<string>('pur-1');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Dropdown states
  const [isPartyDropdownOpen, setIsPartyDropdownOpen] = useState(false);
  const [partySearchQuery, setPartySearchQuery] = useState('');
  const [partyHighlightIdx, setPartyHighlightIdx] = useState(0);
  const [activeItemDropdownIdx, setActiveItemDropdownIdx] = useState<number | null>(null);
  const [itemHighlightIdx, setItemHighlightIdx] = useState(0);
  const hasItemArrowNavRef = useRef(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [calcInput, setCalcInput] = useState('');

  const [selectedCurrencyCode, setSelectedCurrencyCode] = useState<string>(() => {
    const initSettings = useAppSettingsStore.getState().settings;
    return (
      String(editingTxn?.txn_currency_code || '').trim().toUpperCase() ||
      extractCurrencyCodeFromNote(editingTxn?.txn_notes) ||
      getBaseCurrencyMeta(initSettings).code
    );
  });
  const [exchangeRate, setExchangeRate] = useState<number>(() => {
    const initSettings = useAppSettingsStore.getState().settings;
    const baseCode = getBaseCurrencyMeta(initSettings).code.toUpperCase();
    const code =
      String(editingTxn?.txn_currency_code || '').trim().toUpperCase() ||
      extractCurrencyCodeFromNote(editingTxn?.txn_notes) ||
      baseCode;
    if (!code || code === baseCode) return 1;
    if (editingTxn?.txn_exchange_rate && editingTxn.txn_exchange_rate > 0) {
      return editingTxn.txn_exchange_rate;
    }
    const tagRate = extractCurrencyTagMeta(editingTxn?.txn_notes).rate;
    if (tagRate && tagRate > 0) return tagRate;
    const cfg = getActiveCurrenciesList(initSettings).find((c) => c.code.toUpperCase() === code);
    return Number(cfg?.rateToInr || 1);
  });

  const baseCurrencyMeta = useMemo(() => getBaseCurrencyMeta(appSettings), [appSettings]);
  const activeFxCurrencies = useMemo(() => getActiveCurrenciesList(appSettings), [appSettings]);
  const selectedFxConfig = useMemo(
    () =>
      activeFxCurrencies.find((c) => c.code.toUpperCase() === selectedCurrencyCode.toUpperCase()),
    [activeFxCurrencies, selectedCurrencyCode]
  );
  const isForeignCurrency =
    appSettings.currency_multi_enabled === '1' &&
    appSettings.currency_enable_purchase !== '0' &&
    Boolean(selectedFxConfig) &&
    selectedCurrencyCode.toUpperCase() !== baseCurrencyMeta.code.toUpperCase();
  const activeExchangeRate = isForeignCurrency
    ? exchangeRate > 0
      ? exchangeRate
      : Number(selectedFxConfig?.rateToInr || 1)
    : 1;
  const activeCurrencySymbol = isForeignCurrency
    ? selectedFxConfig?.symbol || selectedCurrencyCode
    : baseCurrencyMeta.symbol;
  const activeDisplayMeta = useMemo(
    () => ({
      symbol: activeCurrencySymbol,
      decimals: isForeignCurrency
        ? selectedFxConfig?.decimals ?? baseCurrencyMeta.decimals
        : baseCurrencyMeta.decimals,
      locale: isForeignCurrency ? 'en-US' : baseCurrencyMeta.locale,
    }),
    [
      activeCurrencySymbol,
      baseCurrencyMeta.decimals,
      baseCurrencyMeta.locale,
      isForeignCurrency,
      selectedFxConfig?.decimals,
    ]
  );

  // Sync default store once loaded on new draft
  const defaultStoreSyncedRef = useRef(false);
  useEffect(() => {
    if (!editingTxn && stores.length > 0 && !defaultStoreSyncedRef.current) {
      defaultStoreSyncedRef.current = true;
      setDrafts((prev) =>
        prev.map((d) => ({
          ...d,
          storeId: defaultStoreId,
          lineItems: d.lineItems.map((li) => ({
            ...li,
            lineitem_store_id:
              li.lineitem_store_id && li.lineitem_store_id !== 1 ? li.lineitem_store_id : defaultStoreId,
          })),
        }))
      );
    }
  }, [stores, defaultStoreId, editingTxn]);

  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === activeDraftId) || drafts[0],
    [drafts, activeDraftId]
  );

  const updateActiveDraft = useCallback(
    (updater: (prev: DraftPurchaseInvoice) => DraftPurchaseInvoice) => {
      setDrafts((prev) => prev.map((d) => (d.id === activeDraftId ? updater(d) : d)));
    },
    [activeDraftId]
  );

  // Load saved purchase bill attachments when editing
  useEffect(() => {
    if (!editingTxn?.txn_id) return;
    let cancelled = false;
    void window.api
      ?.getSetting?.(`purchase_bill_attachments_${editingTxn.txn_id}`)
      .then((res) => {
        const raw = typeof res === 'string' ? res : (res as any)?.value;
        if (cancelled || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setDrafts((prev) =>
            prev.map((d) =>
              d.id === `edit-pur-${editingTxn.txn_id}`
                ? {
                    ...d,
                    attachments: parsed.map((att: BillingAttachmentItem) => ({
                      ...att,
                      persisted: true,
                    })),
                  }
                : d
            )
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editingTxn?.txn_id]);

  useEscapeKeyDismiss(batchModalRowIdx !== null, () => setBatchModalRowIdx(null));
  useEscapeKeyDismiss(showCalculator, () => setShowCalculator(false));

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const handleCurrencyCodeChange = (nextCodeRaw: string) => {
    const nextCode = (nextCodeRaw || baseCurrencyMeta.code).toUpperCase();
    const prevRate = isForeignCurrency ? activeExchangeRate : 1;
    const nextCfg = activeFxCurrencies.find((c) => c.code.toUpperCase() === nextCode);
    const nextIsForeign = Boolean(nextCfg && nextCode !== baseCurrencyMeta.code.toUpperCase());
    const nextRate = nextIsForeign ? Math.max(0.0001, Number(nextCfg?.rateToInr || 1)) : 1;

    if (prevRate > 0 && nextRate > 0 && Math.abs(prevRate - nextRate) > 1e-6) {
      const factor = prevRate / nextRate;
      updateActiveDraft((prev) => {
        const curPaid = parseFloat(prev.amountPaidText) || 0;
        return {
          ...prev,
          lineItems: prev.lineItems.map((li) => ({
            ...li,
            priceperunit: li.priceperunit ? round2(li.priceperunit * factor) : 0,
            discount_amount: li.discount_amount ? round2(li.discount_amount * factor) : 0,
          })),
          additionalCharges: (prev.additionalCharges || []).map((ac) => ({
            ...ac,
            baseAmount: ac.baseAmount ? round2(ac.baseAmount * factor) : 0,
          })),
          billDiscountAmount: prev.billDiscountAmount ? round2(prev.billDiscountAmount * factor) : 0,
          amountPaidText: curPaid > 0 ? String(round2(curPaid * factor)) : prev.amountPaidText,
        };
      });
    }

    setSelectedCurrencyCode(nextCode);
    setExchangeRate(nextRate);
  };

  // Initial load (reuse cached Zustand stores)
  useEffect(() => {
    if (usePartyStore.getState().parties.length === 0) loadParties();
    const itemState = useItemStore.getState();
    const hasItemFilter = Boolean(
      itemState.filter.search || itemState.filter.category_id || itemState.filter.low_stock
    );
    if (hasItemFilter) {
      itemState.setFilter({ search: '', category_id: 0, low_stock: false });
    } else if (itemState.items.length === 0) {
      loadItems();
    }
    if (useInventoryStore.getState().stores.length === 0) loadStores();
    if (useBankingStore.getState().accounts.length === 0) void loadBankAccounts();
    if (useTaxStore.getState().taxCodes.length === 0) loadTaxCodes();
    if (usePurchaseStore.getState().paymentTypes.length === 0) loadPaymentTypes();
  }, [editingTxn, loadParties, loadItems, loadStores, loadBankAccounts, loadTaxCodes, loadPaymentTypes]);

  // Dismiss supplier dropdown on outside click
  useEffect(() => {
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (partyContainerRef.current && !partyContainerRef.current.contains(e.target as Node)) {
        setIsPartyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, []);

  // Hydrate original purchase bill when editing (preserving saved tax inclusiveness!)
  useEffect(() => {
    if (!editingTxn) return;
    const settingsSnap = useAppSettingsStore.getState().settings;
    const baseCode = getBaseCurrencyMeta(settingsSnap).code.toUpperCase();
    const tagMeta = extractCurrencyTagMeta(editingTxn.txn_notes);
    const savedCode =
      String(editingTxn.txn_currency_code || '').trim().toUpperCase() || tagMeta.code || baseCode;
    const savedFxCfg = getActiveCurrenciesList(settingsSnap).find(
      (c) => c.code.toUpperCase() === savedCode
    );
    const savedIsForeign = Boolean(savedCode && savedCode !== baseCode && savedFxCfg);
    const savedRate = savedIsForeign
      ? Number(editingTxn.txn_exchange_rate) > 0
        ? Number(editingTxn.txn_exchange_rate)
        : tagMeta.rate && tagMeta.rate > 0
          ? tagMeta.rate
          : Number(savedFxCfg?.rateToInr || 1)
      : 1;
    setSelectedCurrencyCode(savedIsForeign ? savedCode : baseCode);
    setExchangeRate(savedRate);
    const divisor = savedIsForeign && savedRate > 0 ? savedRate : 1;

    const firstSavedTaxType = editingTxn.line_items?.[0]?.lineitem_tax_type;
    const savedPriceIncludesTax =
      editingTxn.line_items && editingTxn.line_items.length > 0
        ? firstSavedTaxType === 2
        : true;

    const mappedRawLines: CreateLineItemInput[] =
      editingTxn.line_items && editingTxn.line_items.length > 0
        ? editingTxn.line_items.map((li) => ({
            item_id: li.item_id || undefined,
            item_name: li.item_name || '',
            quantity: li.quantity || 1,
            lineitem_free_quantity: li.lineitem_free_quantity || 0,
            priceperunit: li.priceperunit ? round2(li.priceperunit / divisor) : 0,
            discount_percent: li.discount_percent || 0,
            discount_amount: li.discount_amount ? round2(li.discount_amount / divisor) : 0,
            tax_rate: li.tax_rate || 0,
            lineitem_tax_id: li.lineitem_tax_id || 1,
            lineitem_tax_type: (li.lineitem_tax_type === 2 ? 2 : 1) as 1 | 2,
            cess_percent: li.cess_percent || 0,
            cess_per_unit: li.cess_per_unit || 0,
            hsn_sac_code: li.hsn_sac_code || '',
            unit_name: li.unit_name || 'PCS',
            lineitem_unit_id: li.lineitem_unit_id || 1,
            conversion_rate: li.conversion_rate || 1,
            lineitem_store_id: li.lineitem_store_id || editingTxn.store_id || defaultStoreId,
            batch_number: li.batch_number || '',
            mfg_date: li.mfg_date || '',
            expiry_date: li.expiry_date || '',
            serial_numbers: li.serial_numbers || [],
            mrp: li.mrp || 0,
          }))
        : [];

    const mappedLines = ensureTrailingBlankRow(mappedRawLines, () =>
      createDefaultLine(editingTxn.store_id || defaultStoreId, savedPriceIncludesTax)
    );
    const mappedDrivers: DiscountEditDriver[] = mappedLines.map((li) =>
      (li.discount_percent || 0) <= 0 && (li.discount_amount || 0) > 0 ? 'amount' : 'percent'
    );

    const resolvedPos = resolveBillPlaceOfSupply({
      partyGstin: editingTxn.supplier_gstin,
      partyState: editingTxn.txn_place_of_supply,
      defaultPlaceOfSupply: appSettings.default_place_of_supply,
      companyGstin: activeCompany?.gstin,
      companyState: activeCompany?.state,
      autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
    });

    const cleanNotes = stripCurrencyTag(editingTxn.txn_notes || '');
    const isPaidFull = editingTxn.txn_balance_amount <= 0.009 && editingTxn.txn_cash_amount > 0;
    const editDraft: DraftPurchaseInvoice = {
      id: `edit-pur-${editingTxn.txn_id}`,
      tabTitle: editingTxn.supplier_name || editingTxn.txn_ref_number_char || 'Edit Purchase',
      selectedPartyId: editingTxn.txn_name_id || null,
      supplierName: editingTxn.supplier_name || '',
      supplierPhone: editingTxn.supplier_phone || '',
      supplierAddress: editingTxn.supplier_address || '',
      supplierGstin: editingTxn.supplier_gstin || '',
      supplierState: resolvedPos,
      supplierInvoiceNumber:
        editingTxn.supplier_invoice_number || editingTxn.txn_ref_number_char || '',
      supplierInvoiceDate:
        editingTxn.supplier_invoice_date || editingTxn.txn_date || new Date().toISOString().split('T')[0],
      placeOfSupply: resolvedPos,
      storeId: editingTxn.store_id || defaultStoreId,
      bankAccountId: editingTxn.bank_account_id ?? null,
      txnDate: editingTxn.txn_date || new Date().toISOString().split('T')[0],
      dueDate: editingTxn.txn_due_date || editingTxn.txn_date || new Date().toISOString().split('T')[0],
      paymentTerms: 'Due On Receipt',
      paymentTypeId: editingTxn.txn_payment_type_id || 1,
      itcApplicable: editingTxn.txn_itc_applicable !== undefined ? editingTxn.txn_itc_applicable : 1,
      reverseCharge: editingTxn.txn_reverse_charge || 0,
      updatePurchasePrice: false,
      priceIncludesTax: savedPriceIncludesTax,
      lineItems: mappedLines,
      discountDrivers: mappedDrivers,
      additionalCharges: (editingTxn.additional_charges || []).map((ac) => ({
        name: ac.name,
        baseAmount: ac.baseAmount ? round2(ac.baseAmount / divisor) : 0,
        taxRatePercent: ac.taxRatePercent,
      })),
      billDiscountPercent: editingTxn.txn_discount_percent || 0,
      billDiscountAmount: editingTxn.txn_discount_amount
        ? round2(editingTxn.txn_discount_amount / divisor)
        : 0,
      autoRoundOff: inferSavedAutoRoundOff(
        editingTxn.txn_round_off_amount,
        editingTxn.txn_total_amount
      ),
      amountPaidText: String(
        editingTxn.txn_cash_amount ? round2(editingTxn.txn_cash_amount / divisor) : 0
      ),
      isMarkedAsPaid: isPaidFull,
      notes: cleanNotes,
      terms: editingTxn.txn_terms || 'Goods received in good condition.',
      hasDescription: Boolean(cleanNotes),
      attachments: [],
    };
    setDrafts([editDraft]);
    setActiveDraftId(editDraft.id);
    setPartySearchQuery(editingTxn.supplier_name || '');
    setIsPartyDropdownOpen(false);
  }, [
    editingTxn,
    activeCompany?.state,
    activeCompany?.gstin,
    appSettings.default_place_of_supply,
    appSettings.auto_detect_state_from_gstin,
    defaultStoreId,
  ]);

  const shouldAutoFocusItems = useMemo(() => {
    if (appSettings.autoFocusItemsAfterParty !== undefined) {
      return appSettings.autoFocusItemsAfterParty !== '0' && appSettings.autoFocusItemsAfterParty !== 'false';
    }
    const val = localStorage.getItem('setting_autoFocusItemsAfterParty');
    return val !== '0' && val !== 'false';
  }, [appSettings.autoFocusItemsAfterParty]);

  const selectedPartyObj = useMemo(() => {
    if (!activeDraft.selectedPartyId) return null;
    return parties.find((p) => (p.name_id || (p as any).id) === activeDraft.selectedPartyId) || null;
  }, [parties, activeDraft.selectedPartyId]);

  const filteredPartiesLocal = useMemo(() => {
    const active = parties.filter((p) => (p.name_type ?? 1) !== 4);
    const q = partySearchQuery.trim().toLowerCase();
    if (!q) return active;
    return active.filter(
      (p) =>
        p.full_name.toLowerCase().includes(q) ||
        (p.phone_number && p.phone_number.includes(q)) ||
        (p.name_gstin_number && p.name_gstin_number.toLowerCase().includes(q)) ||
        (p.address && p.address.toLowerCase().includes(q))
    );
  }, [parties, partySearchQuery]);

  const handleAddDraftTab = () => {
    const nextIdx = drafts.length + 1;
    const newId = `pur-${Date.now()}`;
    const newDraft: DraftPurchaseInvoice = {
      id: newId,
      tabTitle: `Purchase #${nextIdx}`,
      selectedPartyId: null,
      supplierName: '',
      supplierPhone: '',
      supplierAddress: '',
      supplierGstin: '',
      supplierState: initialPlaceOfSupply,
      supplierInvoiceNumber: '',
      supplierInvoiceDate: new Date().toISOString().split('T')[0],
      placeOfSupply: initialPlaceOfSupply,
      storeId: defaultStoreId,
      bankAccountId: 1,
      txnDate: new Date().toISOString().split('T')[0],
      dueDate: new Date().toISOString().split('T')[0],
      paymentTerms: 'Due On Receipt',
      paymentTypeId: 1,
      itcApplicable: 1,
      reverseCharge: 0,
      updatePurchasePrice: true,
      priceIncludesTax: true,
      lineItems: [createDefaultLine(defaultStoreId, true)],
      discountDrivers: ['percent'],
      additionalCharges: [],
      billDiscountPercent: 0,
      billDiscountAmount: 0,
      autoRoundOff: true,
      amountPaidText: '0',
      isMarkedAsPaid: false,
      notes: '',
      terms: 'Goods received in good condition.',
      hasDescription: false,
      attachments: [],
    };
    setDrafts((prev) => [...prev, newDraft]);
    setActiveDraftId(newId);
    setPartySearchQuery('');
    clearUndoToast();
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setAttachmentError(null);
    Array.from(files).forEach((file) => {
      const validation = validateAttachmentFile({
        name: file.name,
        type: file.type,
        size: file.size,
      });
      if (!validation.ok) {
        setAttachmentError(validation.error);
        return;
      }
      const reader = new FileReader();
      reader.onload = (evt) => {
        const dataUrl = evt.target?.result as string;
        updateActiveDraft((prev) => ({
          ...prev,
          attachments: [
            ...prev.attachments,
            {
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file.name,
              type: file.type || 'application/octet-stream',
              size: file.size,
              dataUrl,
              persisted: false,
            },
          ],
        }));
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleRemoveAttachment = (attId: string) => {
    updateActiveDraft((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((a) => a.id !== attId),
    }));
  };

  // Auto-fill newly created item
  useEffect(() => {
    if (lastCreatedItem && lastCreatedItem !== handledCreatedItemRef.current) {
      handledCreatedItemRef.current = lastCreatedItem;
      if (pendingItemRowRef.current !== null) {
        const targetIdx = pendingItemRowRef.current;
        pendingItemRowRef.current = null;
        handleSelectInlineItem(targetIdx, lastCreatedItem);
      }
    }
  }, [lastCreatedItem]);

  // Auto-fill newly created party
  useEffect(() => {
    if (lastCreatedParty && lastCreatedParty !== handledCreatedPartyRef.current) {
      handledCreatedPartyRef.current = lastCreatedParty;
      if (pendingPartySelectRef.current) {
        pendingPartySelectRef.current = false;
        handleSelectParty(lastCreatedParty, { deferForModal: true });
      }
    }
  }, [lastCreatedParty]);

  const isDraftDirty = (draft: DraftPurchaseInvoice) =>
    draft.lineItems.some((li) => !isLineRowEmpty(li)) ||
    draft.attachments.length > 0 ||
    draft.notes.trim().length > 0 ||
    (parseFloat(draft.amountPaidText) || 0) > 0;

  const closeDraftTabImmediately = (idToClose: string) => {
    const idx = drafts.findIndex((d) => d.id === idToClose);
    const nextDrafts = drafts.filter((d) => d.id !== idToClose);
    setDrafts(nextDrafts);
    if (activeDraftId === idToClose && nextDrafts.length > 0) {
      const nextActive = nextDrafts[Math.max(0, idx - 1)] || nextDrafts[0];
      setActiveDraftId(nextActive.id);
      setPartySearchQuery(nextActive.supplierName);
    }
    if (undoDeleteState?.tabId === idToClose) {
      clearUndoToast();
    }
  };

  const requestCloseForm = () => {
    if (shouldConfirmVoucherClose()) {
      setPendingCloseTabId(null);
      setShowCloseConfirm(true);
    } else {
      onClose();
    }
  };

  const handleCloseDraftTab = (idToClose: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (drafts.length <= 1) {
      requestCloseForm();
      return;
    }
    const targetDraft = drafts.find((d) => d.id === idToClose);
    if (targetDraft && isDraftDirty(targetDraft) && shouldConfirmVoucherClose()) {
      setPendingCloseTabId(idToClose);
      setShowCloseConfirm(true);
      return;
    }
    closeDraftTabImmediately(idToClose);
  };

  const handleSelectParty = (
    party: Party | null,
    opts?: { triggeredByEnter?: boolean; deferForModal?: boolean }
  ) => {
    cancelPendingBillNoFocus();
    if (!party) {
      updateActiveDraft((prev) => ({
        ...prev,
        selectedPartyId: null,
        supplierName: '',
        supplierPhone: '',
        supplierAddress: '',
        supplierGstin: '',
        tabTitle: `Purchase #${drafts.findIndex((d) => d.id === activeDraftId) + 1 || 1}`,
      }));
      setPartySearchQuery('');
      setIsPartyDropdownOpen(false);
      return;
    }

    const partyId = party.name_id || (party as any).id;
    const pos = resolveBillPlaceOfSupply({
      partyGstin: party.name_gstin_number,
      partyState: party.name_state,
      defaultPlaceOfSupply: appSettings.default_place_of_supply,
      companyGstin: activeCompany?.gstin,
      companyState: activeCompany?.state,
      autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
    });
    updateActiveDraft((prev) => ({
      ...prev,
      selectedPartyId: partyId,
      supplierName: party.full_name,
      supplierPhone: party.phone_number || '',
      supplierAddress: party.address || '',
      supplierGstin: party.name_gstin_number || '',
      supplierState: normalizeGstState(party.name_state, party.name_gstin_number) || pos,
      placeOfSupply: pos,
      tabTitle: party.full_name.length > 22 ? `${party.full_name.slice(0, 20)}…` : party.full_name,
    }));
    setPartySearchQuery(party.full_name);
    setIsPartyDropdownOpen(false);

    if (opts?.triggeredByEnter) {
      lastSupplierEnterTsRef.current = performance.now();
    }

    const focusBillNo = () => {
      const inputEl = billNumberInputRef.current;
      if (!inputEl) return;
      inputEl.focus();
      if (inputEl.value) {
        inputEl.select();
      }
    };

    if (opts?.deferForModal) {
      // Wait one macrotask for + Add Party modal close/unmount cleanup. Only cancel on genuine
      // user interaction (pointerdown or Tab keydown) outside Bill No / Supplier so synthetic
      // focusin events fired during modal unmount never cancel the Bill No focus jump.
      const onUserPointerDown = (ev: PointerEvent) => {
        const target = ev.target as Node | null;
        if (
          target &&
          target !== billNumberInputRef.current &&
          target !== partyInputRef.current
        ) {
          cancelPendingBillNoFocus();
        }
      };
      const onUserTabKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Tab') {
          cancelPendingBillNoFocus();
        }
      };
      document.addEventListener('pointerdown', onUserPointerDown, true);
      document.addEventListener('keydown', onUserTabKeyDown, true);
      pendingBillNoFocusInCleanupRef.current = () => {
        document.removeEventListener('pointerdown', onUserPointerDown, true);
        document.removeEventListener('keydown', onUserTabKeyDown, true);
      };
      pendingBillNoTimerRef.current = window.setTimeout(() => {
        cancelPendingBillNoFocus();
        focusBillNo();
      }, 0);
    } else {
      // Focus synchronously on click / Enter selection so fast typists drop zero characters;
      // stray Enter bleed is blocked by shouldIgnoreEnterBleed() in Bill No's onKeyDown.
      focusBillNo();
    }
  };

  const handleSelectInlineItem = (idx: number, item: Item) => {
    const taxObj = taxCodes.find((t) => t.tax_code_id === (item.item_tax_id || 1));
    const rate = taxObj ? taxObj.tax_rate : item.tax_rate || 0;

    updateActiveDraft((prev) => {
      const updated = [...prev.lineItems];
      const drivers = [...prev.discountDrivers];
      const basePurchasePrice = item.item_purchase_unit_price || 0;
      const convertedPurchasePrice =
        isForeignCurrency && activeExchangeRate > 0
          ? round2(basePurchasePrice / activeExchangeRate)
          : basePurchasePrice;
      updated[idx] = {
        ...updated[idx],
        item_name: item.item_name,
        item_id: item.item_id || item.id,
        hsn_sac_code: item.item_hsn_sac_code || '',
        priceperunit: convertedPurchasePrice,
        tax_rate: rate,
        lineitem_tax_id: item.item_tax_id || 1,
        lineitem_tax_type: prev.priceIncludesTax ? 2 : 1,
        unit_name: item.base_unit_short_name || item.base_unit_name || 'PCS',
        lineitem_store_id: updated[idx].lineitem_store_id || prev.storeId || defaultStoreId,
        mrp: item.item_mrp || updated[idx].mrp || 0,
        conversion_rate: 1,
      };
      drivers[idx] = 'percent';

      const nextLines = ensureTrailingBlankRow(updated, () =>
        createDefaultLine(prev.storeId || defaultStoreId, prev.priceIncludesTax)
      );
      while (drivers.length < nextLines.length) drivers.push('percent');
      return { ...prev, lineItems: nextLines, discountDrivers: drivers };
    });

    setCellDrafts((prev) => {
      const next = { ...prev };
      for (const k of ['mrp', 'quantity', 'free', 'price', 'discPct', 'discAmt']) {
        delete next[`${idx}:${k}`];
      }
      return next;
    });
    setActiveItemDropdownIdx(null);
    setTimeout(() => {
      const qtyInput = qtyInputRefs.current[idx];
      if (qtyInput) {
        qtyInput.focus();
        qtyInput.select();
      }
    }, 40);
  };

  const handlePromptCreateNewItem = (idx: number, name: string) => {
    setActiveItemDropdownIdx(null);
    pendingItemRowRef.current = idx;
    openItemModal({ item_name: name });
  };

  const activeRowItemQuery =
    activeItemDropdownIdx !== null ? activeDraft.lineItems[activeItemDropdownIdx]?.item_name || '' : '';

  useEffect(() => {
    setItemHighlightIdx(0);
    hasItemArrowNavRef.current = false;
  }, [activeItemDropdownIdx, activeRowItemQuery]);

  useEffect(() => {
    setPartyHighlightIdx(0);
  }, [partySearchQuery, isPartyDropdownOpen, filteredPartiesLocal.length]);

  const companyState = resolveBillPlaceOfSupply({
    companyGstin: activeCompany?.gstin,
    companyState: activeCompany?.state,
    autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
  });
  const isInterState = isInterStateGstSupply(
    companyState,
    activeDraft.placeOfSupply,
    activeDraft.supplierGstin
  );
  const isUtgst = isUtgstSupply(companyState, activeDraft.placeOfSupply, activeDraft.supplierGstin);

  // Unified GST / Inclusive Tax / Free Qty / Discount / Settlement Calculation
  const calculationResult = useMemo(() => {
    return calculateBillingSummary({
      lines: activeDraft.lineItems.map((li, idx) => ({
        quantity: li.quantity,
        freeQuantity: li.lineitem_free_quantity || 0,
        pricePerUnit: li.priceperunit,
        discountPercent: li.discount_percent,
        discountAmount: li.discount_amount,
        discountDriver: activeDraft.discountDrivers[idx] || 'percent',
        taxRatePercent: li.tax_rate || 0,
        cessPercent: li.cess_percent,
        cessPerUnit: li.cess_per_unit,
      })),
      additionalCharges: activeDraft.additionalCharges,
      billDiscountPercent: activeDraft.billDiscountPercent,
      billDiscountAmount: activeDraft.billDiscountAmount,
      priceIncludesTax: activeDraft.priceIncludesTax,
      autoRoundOff: activeDraft.autoRoundOff,
      enteredPaidAmount: parseFloat(activeDraft.amountPaidText) || 0,
      isMarkedAsPaid: activeDraft.isMarkedAsPaid,
      isInterState,
      isUtgst,
    });
  }, [
    activeDraft.lineItems,
    activeDraft.discountDrivers,
    activeDraft.additionalCharges,
    activeDraft.billDiscountPercent,
    activeDraft.billDiscountAmount,
    activeDraft.autoRoundOff,
    activeDraft.amountPaidText,
    activeDraft.isMarkedAsPaid,
    activeDraft.priceIncludesTax,
    isInterState,
    isUtgst,
  ]);

  const uniformTaxRate = useMemo(() => {
    const activeRates = activeDraft.lineItems
      .filter((li) => !isLineRowEmpty(li) && (li.tax_rate || 0) > 0)
      .map((li) => Number(li.tax_rate || 0));
    if (activeRates.length === 0) return null;
    const first = activeRates[0];
    return activeRates.every((r) => Math.abs(r - first) < 0.001) ? first : null;
  }, [activeDraft.lineItems]);

  const taxSlabOptions = useMemo(() => {
    const rateSet = new Set<number>(STANDARD_GST_RATES);
    for (const tc of taxCodes) {
      if (Number.isFinite(tc.tax_rate)) rateSet.add(Number(tc.tax_rate));
    }
    for (const li of activeDraft.lineItems) {
      if (Number.isFinite(li.tax_rate)) rateSet.add(Number(li.tax_rate));
    }
    return Array.from(rateSet).sort((a, b) => a - b);
  }, [taxCodes, activeDraft.lineItems]);

  const gstinInvalidWarning =
    activeDraft.supplierGstin.trim().length > 0 && !isValidGstin(activeDraft.supplierGstin);

  // Sync top Credit / Paid toggle cleanly with settlement state
  const handleToggleCreditPaid = (toPaid: boolean) => {
    updateActiveDraft((prev) => ({
      ...prev,
      isMarkedAsPaid: toPaid,
      amountPaidText: toPaid ? calculationResult.finalTotal.toFixed(2) : '0',
    }));
  };

  // Keyboard shortcuts (F2 Party, F4 Item, F8 Paid, Ctrl+S Save, Ctrl+P Save & Print, Ctrl+W Close)
  useEffect(() => {
    const onFormKeyDown = (e: KeyboardEvent) => {
      if (isItemModalOpen || showCloseConfirm || batchModalRowIdx !== null || previewAttachment) {
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        partyInputRef.current?.focus();
        setIsPartyDropdownOpen(true);
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        const trailingIdx = Math.max(0, activeDraft.lineItems.length - 1);
        itemInputRefs.current[trailingIdx]?.focus();
        setActiveItemDropdownIdx(trailingIdx);
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        settlementInputRef.current?.focus();
        settlementInputRef.current?.select();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 's') {
          e.preventDefault();
          void handleSubmit(false);
        } else if (k === 'p') {
          e.preventDefault();
          void handleSubmit(true);
        } else if (k === 'w') {
          e.preventDefault();
          requestCloseForm();
        }
      }
    };
    window.addEventListener('keydown', onFormKeyDown);
    return () => window.removeEventListener('keydown', onFormKeyDown);
  });

  // Double-Esc global exit handler
  const doubleEscHandlerRef = useRef<() => void>(() => undefined);
  doubleEscHandlerRef.current = () => {
    if (showCloseConfirm) {
      setShowCloseConfirm(false);
      onClose();
    } else {
      requestCloseForm();
    }
  };
  useEffect(() => {
    const onDoubleEsc = () => doubleEscHandlerRef.current();
    window.addEventListener('bgs:double-esc-exit', onDoubleEsc);
    return () => window.removeEventListener('bgs:double-esc-exit', onDoubleEsc);
  }, []);

  const handlePartyKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isPartyDropdownOpen) setIsPartyDropdownOpen(true);
      if (filteredPartiesLocal.length > 0) {
        setPartyHighlightIdx((prev) => Math.min(filteredPartiesLocal.length - 1, prev + 1));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isPartyDropdownOpen) setIsPartyDropdownOpen(true);
      if (filteredPartiesLocal.length > 0) {
        setPartyHighlightIdx((prev) => Math.max(0, prev - 1));
      }
    } else if (e.key === 'Enter') {
      if (isPartyDropdownOpen && filteredPartiesLocal.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const picked = filteredPartiesLocal[partyHighlightIdx] || filteredPartiesLocal[0];
        if (picked) handleSelectParty(picked, { triggeredByEnter: true });
      }
    } else if (e.key === 'Escape') {
      setIsPartyDropdownOpen(false);
    }
  };

  const handleItemKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    const matching = filterItemsForDropdown(items, activeDraft.lineItems[idx]?.item_name || '');

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (activeItemDropdownIdx !== idx) {
        setActiveItemDropdownIdx(idx);
        setItemHighlightIdx(0);
      } else if (matching.length > 0) {
        setItemHighlightIdx((prev) => Math.min(matching.length - 1, prev + 1));
      }
      hasItemArrowNavRef.current = true;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (activeItemDropdownIdx !== idx) {
        setActiveItemDropdownIdx(idx);
        setItemHighlightIdx(Math.max(0, matching.length - 1));
      } else if (matching.length > 0) {
        setItemHighlightIdx((prev) => Math.max(0, prev - 1));
      }
      hasItemArrowNavRef.current = true;
      return;
    }
    if (e.key === 'PageDown' && matching.length > 0) {
      e.preventDefault();
      setActiveItemDropdownIdx(idx);
      setItemHighlightIdx((prev) => Math.min(matching.length - 1, Math.max(0, prev) + 10));
      hasItemArrowNavRef.current = true;
      return;
    }
    if (e.key === 'PageUp' && matching.length > 0) {
      e.preventDefault();
      setActiveItemDropdownIdx(idx);
      setItemHighlightIdx((prev) => Math.max(0, (prev < 0 ? 0 : prev) - 10));
      hasItemArrowNavRef.current = true;
      return;
    }
    if (e.key === 'Home' && activeItemDropdownIdx === idx && matching.length > 0) {
      e.preventDefault();
      setItemHighlightIdx(0);
      hasItemArrowNavRef.current = true;
      return;
    }
    if (e.key === 'End' && activeItemDropdownIdx === idx && matching.length > 0) {
      e.preventDefault();
      setItemHighlightIdx(matching.length - 1);
      hasItemArrowNavRef.current = true;
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const currentName = activeDraft.lineItems[idx]?.item_name?.trim() || '';

      if (hasItemArrowNavRef.current && matching[itemHighlightIdx]) {
        handleSelectInlineItem(idx, matching[itemHighlightIdx]);
        return;
      }
      if (!currentName) {
        qtyInputRefs.current[idx]?.focus();
        qtyInputRefs.current[idx]?.select();
        return;
      }
      // 0ms barcode-scanner exact item_code match bypass
      const exactBarcode = findExactBarcodeMatch(items, currentName);
      if (exactBarcode) {
        handleSelectInlineItem(idx, exactBarcode);
        return;
      }
      const exact = items.find((it) => it.item_name.toLowerCase() === currentName.toLowerCase());
      if (exact) {
        handleSelectInlineItem(idx, exact);
        return;
      }
      if (matching.length > 0) {
        handleSelectInlineItem(idx, matching[itemHighlightIdx] || matching[0]);
        return;
      }
      // Un-debounced off-thread Read-Worker barcode lookup fallback
      void resolveBarcodeEnter(items, currentName, (found) => handleSelectInlineItem(idx, found));
      handlePromptCreateNewItem(idx, currentName);
    } else if (e.key === 'Escape') {
      setActiveItemDropdownIdx(null);
    }
  };

  const focusNextField = (el: HTMLInputElement | null) => {
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleUpdateLine = (index: number, field: keyof CreateLineItemInput, value: any) => {
    updateActiveDraft((prev) => {
      const updated = [...prev.lineItems];
      const drivers = [...prev.discountDrivers];
      const cur = { ...updated[index], [field]: value };

      if (field === 'quantity' || field === 'priceperunit') {
        const driver = drivers[index] || 'percent';
        const synced =
          driver === 'amount'
            ? syncDiscountFromAmount(cur.quantity || 0, cur.priceperunit || 0, cur.discount_amount || 0)
            : syncDiscountFromPercent(cur.quantity || 0, cur.priceperunit || 0, cur.discount_percent || 0);
        cur.discount_percent = synced.discountPercent;
        cur.discount_amount = synced.discountAmount;
      } else if (field === 'mrp') {
        cur.mrp = Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
      } else if (field === 'unit_name' && cur.item_id) {
        const cat = items.find((it) => (it.item_id || it.id) === cur.item_id);
        const conv = Number(cat?.conversion_rate || 0);
        if (cat && conv > 1) {
          const baseLabel = (cat.base_unit_short_name || cat.base_unit_name || '').toLowerCase();
          const secLabel = (cat.secondary_unit_short_name || cat.secondary_unit_name || '').toLowerCase();
          const prevLabel = String(updated[index]?.unit_name || '').toLowerCase();
          const nextLabel = String(value || '').toLowerCase();
          const prevFactor = secLabel && prevLabel === secLabel ? conv : prevLabel === baseLabel ? 1 : Number(updated[index]?.conversion_rate || 1);
          const nextFactor = secLabel && nextLabel === secLabel ? conv : nextLabel === baseLabel ? 1 : prevFactor;
          if (prevFactor !== nextFactor) {
            const scaled = scalePriceAndMrpForUnit(
              cur.mrp || 0,
              cur.priceperunit || 0,
              prevFactor,
              nextFactor
            );
            cur.mrp = scaled.mrp;
            cur.priceperunit = scaled.pricePerUnit;
            cur.conversion_rate = nextFactor;
            cur.lineitem_unit_id = nextFactor === conv && cat.secondary_unit_id ? cat.secondary_unit_id : cat.base_unit_id || 1;
            const driver = drivers[index] || 'percent';
            const synced =
              driver === 'amount'
                ? syncDiscountFromAmount(cur.quantity || 0, cur.priceperunit || 0, cur.discount_amount || 0)
                : syncDiscountFromPercent(cur.quantity || 0, cur.priceperunit || 0, cur.discount_percent || 0);
            cur.discount_percent = synced.discountPercent;
            cur.discount_amount = synced.discountAmount;
          }
        }
      } else if (field === 'tax_rate') {
        const matchedTax = taxCodes.find((t) => Math.abs(t.tax_rate - Number(value)) < 0.001);
        if (matchedTax) cur.lineitem_tax_id = matchedTax.tax_code_id;
      }

      updated[index] = cur;
      const nextLines =
        field === 'item_name'
          ? ensureTrailingBlankRow(updated, () =>
              createDefaultLine(prev.storeId || defaultStoreId, prev.priceIncludesTax)
            )
          : updated;
      while (drivers.length < nextLines.length) drivers.push('percent');
      return { ...prev, lineItems: nextLines, discountDrivers: drivers };
    });
  };

  const handleUpdateDiscountPercent = (index: number, raw: string) => {
    const pct = parseFloat(raw);
    updateActiveDraft((prev) => {
      const updated = [...prev.lineItems];
      const drivers = [...prev.discountDrivers];
      const row = updated[index];
      const synced = syncDiscountFromPercent(
        row.quantity || 0,
        row.priceperunit || 0,
        Number.isFinite(pct) ? pct : 0
      );
      updated[index] = {
        ...row,
        discount_percent: synced.discountPercent,
        discount_amount: synced.discountAmount,
      };
      drivers[index] = 'percent';
      return { ...prev, lineItems: updated, discountDrivers: drivers };
    });
  };

  const handleUpdateDiscountAmount = (index: number, raw: string) => {
    const amt = parseFloat(raw);
    updateActiveDraft((prev) => {
      const updated = [...prev.lineItems];
      const drivers = [...prev.discountDrivers];
      const row = updated[index];
      const synced = syncDiscountFromAmount(
        row.quantity || 0,
        row.priceperunit || 0,
        Number.isFinite(amt) ? amt : 0
      );
      updated[index] = {
        ...row,
        discount_percent: synced.discountPercent,
        discount_amount: synced.discountAmount,
      };
      drivers[index] = 'amount';
      return { ...prev, lineItems: updated, discountDrivers: drivers };
    });
  };

  const handleAddLine = () => {
    updateActiveDraft((prev) => ({
      ...prev,
      lineItems: [
        ...prev.lineItems,
        createDefaultLine(prev.storeId || defaultStoreId, prev.priceIncludesTax),
      ],
      discountDrivers: [...prev.discountDrivers, 'percent'],
    }));
  };

  const handleRemoveLine = (index: number) => {
    const targetLine = activeDraft.lineItems[index];
    if (!targetLine) return;
    const targetDriver = activeDraft.discountDrivers[index] || 'percent';
    const wasNonEmpty = !isLineRowEmpty(targetLine);
    const originTabId = activeDraftId;
    const preview = removeLineAndShiftDrivers(
      activeDraft.lineItems,
      activeDraft.discountDrivers,
      index,
      activeItemDropdownIdx,
      () => createDefaultLine(activeDraft.storeId || defaultStoreId, activeDraft.priceIncludesTax)
    );

    updateActiveDraft((prev) => {
      const shifted = removeLineAndShiftDrivers(
        prev.lineItems,
        prev.discountDrivers,
        index,
        null,
        () => createDefaultLine(prev.storeId || defaultStoreId, prev.priceIncludesTax)
      );
      return { ...prev, lineItems: shifted.lineItems, discountDrivers: shifted.discountDrivers };
    });

    if (preview.nextActiveDropdownIdx !== activeItemDropdownIdx) {
      setActiveItemDropdownIdx(preview.nextActiveDropdownIdx);
    }
    setCellDrafts({});
    setMrpDiscPopoverIdx(null);

    if (wasNonEmpty) {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      setUndoDeleteState({
        tabId: originTabId,
        lines: [targetLine],
        drivers: [targetDriver],
        index,
        label: `Removed "${targetLine.item_name || 'item'}"`,
      });
      undoTimerRef.current = window.setTimeout(() => setUndoDeleteState(null), 5000);
    }
  };

  const handleClearAllLines = () => {
    const filledPairs = activeDraft.lineItems
      .map((line, i) => ({ line, driver: activeDraft.discountDrivers[i] || 'percent' }))
      .filter((pair) => !isLineRowEmpty(pair.line));
    if (filledPairs.length === 0) return;
    const originTabId = activeDraftId;

    updateActiveDraft((prev) => ({
      ...prev,
      lineItems: [createDefaultLine(prev.storeId || defaultStoreId, prev.priceIncludesTax)],
      discountDrivers: ['percent'],
    }));
    setActiveItemDropdownIdx(null);
    setCellDrafts({});
    setMrpDiscPopoverIdx(null);

    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoDeleteState({
      tabId: originTabId,
      lines: filledPairs.map((p) => p.line),
      drivers: filledPairs.map((p) => p.driver),
      index: 0,
      label: `Cleared ${filledPairs.length} item${filledPairs.length === 1 ? '' : 's'}`,
    });
    undoTimerRef.current = window.setTimeout(() => setUndoDeleteState(null), 5000);
  };

  const handleUndoRemoveLine = () => {
    if (!undoDeleteState) return;
    const { tabId, lines, drivers: savedDrivers, index } = undoDeleteState;
    clearUndoToast();
    setCellDrafts({});
    setMrpDiscPopoverIdx(null);
    if (tabId && tabId !== activeDraftId) return;
    setDrafts((prevDrafts) =>
      prevDrafts.map((d) => {
        if (d.id !== tabId) return d;
        const restored = restoreUndoForTab(
          tabId,
          d.id,
          d.lineItems,
          d.discountDrivers,
          { lines, drivers: savedDrivers, index },
          () => createDefaultLine(d.storeId || defaultStoreId, d.priceIncludesTax)
        );
        if (!restored) return d;
        return { ...d, lineItems: restored.lineItems, discountDrivers: restored.discountDrivers };
      })
    );
  };

  // Share builders and handlers
  const buildShareSummary = () => {
    const compName = activeCompany?.name || 'Our Company';
    const lines = activeDraft.lineItems
      .filter((l) => l.item_name)
      .map(
        (l) =>
          `• ${l.item_name} x ${formatQty(l.quantity, { settings: appSettings })} = ${getActiveCurrencySymbol()}${((l.priceperunit || 0) * (l.quantity || 1)).toFixed(2)}`
      )
      .join('\n');

    return `*PURCHASE BILL: ${activeDraft.supplierInvoiceNumber || 'Draft'}*
Receiver: ${compName}
Date: ${activeDraft.txnDate}
Supplier: ${activeDraft.supplierName}
${lines ? `\nItems:\n${lines}\n` : ''}
Total Amount: ${getActiveCurrencySymbol()}${calculationResult.finalTotal.toFixed(2)}
Balance Due: ${getActiveCurrencySymbol()}${calculationResult.balanceDue.toFixed(2)}`;
  };

  const handleShareWhatsApp = () => {
    setShowShareMenu(false);
    const refNum = activeDraft.supplierInvoiceNumber || 'Purchase-Draft';
    const shareDocType =
      docType === TXN_TYPE_PURCHASE_ORDER
        ? 'PURCHASE_ORDER'
        : docType === TXN_TYPE_PURCHASE_RETURN
          ? 'DEBIT_NOTE'
          : 'PURCHASE_BILL';

    useWhatsAppShareStore.getState().openWhatsAppShare({
      documentType: shareDocType,
      title: `Share Purchase ${refNum}`,
      refNumber: refNum,
      date: activeDraft.txnDate,
      amount: calculationResult.finalTotal,
      balanceDue: calculationResult.balanceDue,
      defaultPartyName: activeDraft.supplierName || 'Supplier',
      defaultPhone: activeDraft.supplierPhone || '',
      defaultMessage: buildShareSummary(),
      pdfHtmlBuilder: () =>
        buildInvoiceAttachmentHtml({
          kind: 'purchase',
          transaction: {
            txn_ref_number_char: refNum,
            txn_date: activeDraft.txnDate,
            party_name: activeDraft.supplierName || 'Supplier',
            party_phone: activeDraft.supplierPhone || '',
            party_gstin: activeDraft.supplierGstin || '',
            place_of_supply: activeDraft.placeOfSupply || '',
            txn_sub_total: calculationResult.subtotalTaxable,
            txn_tax_amount: calculationResult.totalTax,
            txn_total_amount: calculationResult.finalTotal,
            txn_cash_amount: calculationResult.amountReceived,
            txn_balance_amount: calculationResult.balanceDue,
            line_items: activeDraft.lineItems
              .filter((l) => l.item_name)
              .map((l, idx) => ({
                item_name: l.item_name,
                hsn_sac_code: l.hsn_sac_code,
                unit_name: l.unit_name,
                quantity: l.quantity,
                priceperunit: l.priceperunit,
                discount_amount: calculationResult.lines[idx]?.discountAmount || 0,
                lineitem_tax_amount: calculationResult.lines[idx]?.taxAmount || 0,
                total_amount: calculationResult.lines[idx]?.lineTotal || 0,
              })),
          },
          companyName: activeCompany?.name || 'Our Company',
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          companyAddress: (activeCompany as any)?.address || '',
          companyState: (activeCompany as any)?.state || '',
        }),
      pdfFileName: refNum,
    });
  };

  const handleShareEmail = () => {
    setShowShareMenu(false);
    const compName = activeCompany?.name || 'Our Company';
    const refNum = activeDraft.supplierInvoiceNumber || 'Purchase-Draft';
    const selectedParty = activeDraft.selectedPartyId
      ? parties.find((p) => p.name_id === activeDraft.selectedPartyId)
      : undefined;
    void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
      invoiceNumber: refNum,
      docLabel: 'Purchase Bill',
      companyName: compName,
      invoiceDate: activeDraft.txnDate,
      totalAmount: calculationResult.finalTotal,
      balanceDue: calculationResult.balanceDue,
      partyId: activeDraft.selectedPartyId || null,
      customerName: activeDraft.supplierName || selectedParty?.full_name || 'Supplier',
      defaultEmail: selectedParty?.email || '',
      pdfFileName: refNum,
      paperSize: 'A4',
      pdfHtmlBuilder: () =>
        buildInvoiceAttachmentHtml({
          kind: 'purchase',
          transaction: {
            txn_ref_number_char: refNum,
            txn_date: activeDraft.txnDate,
            party_name: activeDraft.supplierName || 'Supplier',
            party_phone: activeDraft.supplierPhone || '',
            party_gstin: activeDraft.supplierGstin || '',
            place_of_supply: activeDraft.placeOfSupply || '',
            txn_sub_total: calculationResult.subtotalTaxable,
            txn_tax_amount: calculationResult.totalTax,
            txn_total_amount: calculationResult.finalTotal,
            txn_cash_amount: calculationResult.amountReceived,
            txn_balance_amount: calculationResult.balanceDue,
            line_items: activeDraft.lineItems
              .filter((l) => l.item_name)
              .map((l, idx) => ({
                item_name: l.item_name,
                hsn_sac_code: l.hsn_sac_code,
                unit_name: l.unit_name,
                quantity: l.quantity,
                priceperunit: l.priceperunit,
                discount_amount: calculationResult.lines[idx]?.discountAmount || 0,
                lineitem_tax_amount: calculationResult.lines[idx]?.taxAmount || 0,
                total_amount: calculationResult.lines[idx]?.lineTotal || 0,
              })),
          },
          companyName: compName,
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          companyAddress: (activeCompany as any)?.address || '',
          companyState: (activeCompany as any)?.state || '',
        }),
    });
  };

  const handleShareSMS = () => {
    setShowShareMenu(false);
    const msg = buildShareSummary();
    const cleanPhone = (activeDraft.supplierPhone || '').replace(/[^0-9]/g, '');
    const url = cleanPhone
      ? `sms:${cleanPhone}?body=${encodeURIComponent(msg)}`
      : `sms:?body=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  const handleCopySummary = () => {
    navigator.clipboard.writeText(buildShareSummary());
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handlePrintPreview = () => {
    const validForPrint = activeDraft.lineItems.filter((l) => !isLineRowEmpty(l));
    const previewLines = (validForPrint.length > 0 ? validForPrint : activeDraft.lineItems).map(
      (li: any, idx: number) => {
        const origIdx = activeDraft.lineItems.indexOf(li);
        const computed = calculationResult.lines[origIdx >= 0 ? origIdx : idx];
        return {
          lineitem_id: idx + 1,
          item_name: li.item_name || 'Item',
          quantity: li.quantity || 1,
          lineitem_free_quantity: li.lineitem_free_quantity || 0,
          priceperunit: li.priceperunit || 0,
          lineitem_tax_rate: li.tax_rate || 0,
          tax_rate: li.tax_rate || 0,
          lineitem_tax_amount: computed?.taxAmount || 0,
          lineitem_taxable_amount: computed?.taxableAmount || 0,
          lineitem_cgst_amount: computed?.cgst || 0,
          lineitem_sgst_amount: computed?.sgst || 0,
          lineitem_igst_amount: computed?.igst || 0,
          lineitem_discount_amount: computed?.discountAmount || 0,
          total_amount: computed?.lineTotal || 0,
          unit_name: li.unit_name || 'PCS',
          hsn_sac_code: li.hsn_sac_code || '',
          mrp: li.mrp || 0,
        };
      }
    );

    const previewTxn = {
      txn_id: 0,
      txn_ref_number_char: activeDraft.supplierInvoiceNumber || 'BILL-DRAFT',
      txn_type: docType,
      customer_name: activeDraft.supplierName || 'Walk-in Supplier',
      customer_phone: activeDraft.supplierPhone,
      customer_address: activeDraft.supplierAddress,
      customer_gstin: activeDraft.supplierGstin,
      txn_date: activeDraft.txnDate,
      txn_due_date: activeDraft.dueDate,
      txn_place_of_supply: activeDraft.placeOfSupply,
      txn_total_amount: calculationResult.finalTotal,
      txn_cash_amount: calculationResult.amountReceived,
      txn_balance_amount: calculationResult.balanceDue,
      txn_round_off_amount: calculationResult.roundOffAmount,
      txn_tax_amount: calculationResult.totalTax,
      txn_cgst_amount: calculationResult.totalCgst,
      txn_sgst_amount: calculationResult.totalSgst,
      txn_igst_amount: calculationResult.totalIgst,
      txn_notes: activeDraft.notes,
      txn_terms: activeDraft.terms,
      party_balance: selectedPartyObj?.amount || 0,
      line_items: previewLines,
    };
    openPrintModal(previewTxn as any);
  };

  const handleSubmit = async (andPrint = false) => {
    if (submittingRef.current) return;
    setFormError(null);

    const validEntries = activeDraft.lineItems
      .map((li, idx) => ({ li, driver: activeDraft.discountDrivers[idx] || 'percent' }))
      .filter(({ li }) => li.item_name.trim().length > 0 && li.quantity > 0);

    if (validEntries.length === 0) {
      setFormError('Please enter at least one item with a valid quantity.');
      const focusIdx = Math.max(0, activeDraft.lineItems.length - 1);
      itemInputRefs.current[focusIdx]?.focus();
      setActiveItemDropdownIdx(focusIdx);
      return;
    }

    if (calculationResult.finalTotal < 0) {
      setFormError('Grand Total cannot be negative.');
      const focusIdx = Math.max(0, activeDraft.lineItems.length - 1);
      itemInputRefs.current[focusIdx]?.focus();
      return;
    }

    if (gstinInvalidWarning) {
      setFormError('Please enter a valid 15-character GSTIN (e.g. 27ABCDE1234F1Z5) or leave it blank.');
      gstinInputRef.current?.focus();
      gstinInputRef.current?.select();
      return;
    }

    if (
      !activeDraft.isMarkedAsPaid &&
      calculationResult.balanceDue > 0.009 &&
      !activeDraft.selectedPartyId &&
      !activeDraft.supplierName.trim()
    ) {
      setFormError('Please select a Supplier / Party for a Credit purchase.');
      partyInputRef.current?.focus();
      setIsPartyDropdownOpen(true);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      // Optional duplicate supplier bill check for new Purchase Bills
      if (
        !editingTxn &&
        docType === TXN_TYPE_PURCHASE_BILL &&
        activeDraft.selectedPartyId &&
        activeDraft.supplierInvoiceNumber.trim()
      ) {
        try {
          const dupRes = await window.api?.checkDuplicatePurchaseBillNumber?.(
            activeDraft.selectedPartyId,
            activeDraft.supplierInvoiceNumber.trim()
          );
          if (dupRes?.isDuplicate) {
            setFormError(
              `Duplicate Bill No: "${activeDraft.supplierInvoiceNumber.trim()}" already exists for this supplier.`
            );
            billNumberInputRef.current?.focus();
            billNumberInputRef.current?.select();
            return;
          }
        } catch {
          // Server repo enforces duplicate protection as well
        }
      }

      const fxFactor = isForeignCurrency ? activeExchangeRate : 1;
      const baseFinalTotal = isForeignCurrency
        ? round2(calculationResult.finalTotal * fxFactor)
        : calculationResult.finalTotal;
      const settlement = computeSettlementState(
        calculationResult.finalTotal,
        activeDraft.amountPaidText,
        activeDraft.isMarkedAsPaid
      );
      const basePaidAmount = activeDraft.isMarkedAsPaid
        ? baseFinalTotal
        : round2(settlement.ledgerSettledAmount * fxFactor);

      const convertedLines: CreateLineItemInput[] = validEntries.map(({ li, driver }) => ({
        ...li,
        lineitem_tax_type: activeDraft.priceIncludesTax ? 2 : 1,
        priceperunit: isForeignCurrency ? round2((li.priceperunit || 0) * fxFactor) : li.priceperunit,
        discount_percent: driver === 'amount' ? 0 : li.discount_percent || 0,
        discount_amount:
          driver === 'percent'
            ? 0
            : isForeignCurrency && li.discount_amount
              ? round2(li.discount_amount * fxFactor)
              : li.discount_amount || 0,
        lineitem_store_id: li.lineitem_store_id || activeDraft.storeId || defaultStoreId,
      }));
      const convertedCharges = (activeDraft.additionalCharges || []).map((ac) => ({
        ...ac,
        baseAmount: isForeignCurrency ? round2((ac.baseAmount || 0) * fxFactor) : ac.baseAmount,
      }));

      const payload: CreatePurchaseTransactionInput = {
        txn_type: ((editingTxn ? editingTxn.txn_type : docType) as 2 | 23 | 28) || TXN_TYPE_PURCHASE_BILL,
        txn_ref_number_char: editingTxn?.txn_ref_number_char || undefined,
        txn_name_id: activeDraft.selectedPartyId,
        supplier_name: activeDraft.supplierName || 'General Supplier',
        supplier_phone: activeDraft.supplierPhone,
        supplier_address: activeDraft.supplierAddress,
        supplier_gstin: activeDraft.supplierGstin.trim().toUpperCase(),
        supplier_invoice_number: activeDraft.supplierInvoiceNumber,
        supplier_invoice_date: activeDraft.supplierInvoiceDate,
        supplier_state: activeDraft.placeOfSupply,
        txn_date: activeDraft.txnDate,
        txn_due_date: activeDraft.dueDate,
        txn_place_of_supply: activeDraft.placeOfSupply,
        store_id: activeDraft.storeId,
        txn_itc_applicable: activeDraft.itcApplicable,
        txn_reverse_charge: activeDraft.reverseCharge,
        txn_payment_type_id: activeDraft.paymentTypeId,
        bank_account_id: activeDraft.bankAccountId || null,
        amount_paid: basePaidAmount,
        bill_discount_percent: activeDraft.billDiscountPercent,
        bill_discount_amount: round2((activeDraft.billDiscountAmount || 0) * fxFactor),
        auto_round_off: isForeignCurrency ? false : activeDraft.autoRoundOff,
        additional_charges: convertedCharges,
        txn_notes: (() => {
          const baseNotes = stripCurrencyTag(activeDraft.notes);
          const tag =
            isForeignCurrency && selectedFxConfig
              ? buildCurrencyNoteTag(
                  selectedFxConfig.code,
                  selectedFxConfig.symbol,
                  fxFactor,
                  baseFinalTotal,
                  baseCurrencyMeta.code,
                  round2(calculationResult.finalTotal)
                )
              : '';
          return [baseNotes, tag].filter(Boolean).join('\n');
        })(),
        txn_terms: activeDraft.terms,
        txn_currency_code: isForeignCurrency && selectedFxConfig ? selectedFxConfig.code : '',
        txn_exchange_rate: isForeignCurrency ? fxFactor : 1,
        txn_foreign_total: isForeignCurrency ? round2(calculationResult.finalTotal) : 0,
        line_items: convertedLines,
        update_purchase_price: activeDraft.updatePurchasePrice,
      };

      const saved = editingTxn
        ? await updateTransaction(editingTxn.txn_id, payload)
        : await createTransaction(payload);

      if (saved) {
        try {
          const atts = (activeDraft.attachments || []).slice(0, 8).map((att) => ({
            ...att,
            persisted: true,
          }));
          if (atts.length > 0) {
            await window.api?.setSetting?.(
              `purchase_bill_attachments_${saved.txn_id}`,
              JSON.stringify(atts)
            );
          } else if (editingTxn?.txn_id) {
            await window.api?.setSetting?.(`purchase_bill_attachments_${saved.txn_id}`, '');
          }
        } catch {
          // Non-fatal attachment persistence fallback
        }
        loadItems();
        loadBatches();
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        if (andPrint) openPrintModal(saved);
        if (onSuccess) onSuccess(saved);
        onClose();
      } else {
        setFormError(usePurchaseStore.getState().error || 'Failed to save purchase bill.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const formHeading =
    docType === TXN_TYPE_PURCHASE_ORDER
      ? 'Purchase Order'
      : docType === TXN_TYPE_PURCHASE_RETURN
        ? 'Debit Note'
        : 'Purchase';

  const summaryTitle =
    docType === TXN_TYPE_PURCHASE_ORDER ? 'Order Summary' : 'Bill Summary';

  const closeModalTitle = `Close ${formHeading}`;
  const partyBal = selectedPartyObj ? Number(selectedPartyObj.amount || 0) : null;
  const showBatchModalTrigger =
    columnVisibility.batch || columnVisibility.expiry || columnVisibility.serial;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F4F6FA] dark:bg-slate-950 flex flex-col overflow-y-auto"
      style={BILLING_FONT_STYLE}
    >
      {/* 1. Compact Window Tab Bar (h-42px) */}
      <BillingTabBar
        tabs={drafts.map((d) => ({ id: d.id, title: d.tabTitle || 'New Purchase' }))}
        activeTabId={activeDraftId}
        onSelectTab={(id) => {
          setActiveDraftId(id);
          const picked = drafts.find((d) => d.id === id);
          if (picked) setPartySearchQuery(picked.supplierName);
          if (undoDeleteState && undoDeleteState.tabId !== id) {
            clearUndoToast();
          }
        }}
        onCloseTab={handleCloseDraftTab}
        onAddTab={handleAddDraftTab}
        onToggleCalculator={() => setShowCalculator((p) => !p)}
        onCloseWindow={requestCloseForm}
      />

      {/* 2. Compact Mode Bar (h-48px) */}
      <BillingModeBar
        heading={formHeading}
        isRightModeActive={activeDraft.isMarkedAsPaid}
        leftModeLabel="Credit"
        rightModeLabel="Paid"
        onToggleMode={handleToggleCreditPaid}
        columnVisibility={columnVisibility}
        onChangeColumnVisibility={setColumnVisibility}
        showWarehouseOption
        extraLeftSlot={
          <CurrencySelectorPill
            scope="purchase"
            selectedCode={selectedCurrencyCode}
            onChangeCode={handleCurrencyCodeChange}
            amountInBase={round2(calculationResult.finalTotal * activeExchangeRate)}
            exchangeRate={activeExchangeRate}
            onChangeExchangeRate={setExchangeRate}
          />
        }
      />

      {/* 3. Scrollable Workspace (expands bottom scroll room while Item Search is open so dropdown stays BELOW row!) */}
      <div
        className="flex-1 w-full p-4 space-y-3 min-w-0"
        style={{ paddingBottom: activeItemDropdownIdx !== null ? '420px' : '96px' }}
      >
        {formError && (
          <div className="px-4 py-2.5 rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-[13px] font-medium flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
            <button type="button" onClick={() => setFormError(null)} className="text-[#DC2626]/70 hover:text-[#DC2626]">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Row 1: Supplier Details + Bill Details (locked to Price/Unit | DISCOUNT axis!) */}
        <div
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,60.5%)_minmax(0,1fr)] gap-3 items-stretch"
          style={splitGridStyle}
        >
          {/* Supplier Details Card */}
          <div className="min-w-0 h-full bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col gap-3">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
              Supplier Details
            </h2>

            {/* Row 1: Supplier | GSTIN | Phone | Balance */}
            <div className="grid grid-cols-12 gap-3 items-start">
              <div ref={partyContainerRef} className="col-span-12 sm:col-span-4 relative">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Supplier / Party
                </label>
                <div
                  data-open={isPartyDropdownOpen ? 'true' : undefined}
                  className={`bgs-input-curved flex items-center h-[34px] rounded-[7px] border px-2.5 bg-white dark:bg-slate-900 transition-colors ${
                    isPartyDropdownOpen
                      ? 'border-[#3B82F6]'
                      : 'border-[#CBD5E1] dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  <input
                    ref={partyInputRef}
                    type="text"
                    value={partySearchQuery}
                    onChange={(e) => {
                      setPartySearchQuery(e.target.value);
                      updateActiveDraft((prev) => ({
                        ...prev,
                        supplierName: e.target.value,
                        selectedPartyId: e.target.value.trim() ? prev.selectedPartyId : null,
                      }));
                      setIsPartyDropdownOpen(true);
                    }}
                    onFocus={() => setIsPartyDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setIsPartyDropdownOpen(false), 180)}
                    onKeyDown={handlePartyKeyDown}
                    placeholder="Search supplier..."
                    className="billing-bare-input w-full bg-transparent text-[13px] font-semibold text-[#0F172A] dark:text-white border-0 outline-none shadow-none ring-0 focus:border-0 focus:outline-none focus:ring-0 focus:shadow-none focus-visible:outline-none focus-visible:ring-0 placeholder:font-normal placeholder:text-[#94A3B8]"
                    style={{ outline: 'none', boxShadow: 'none' }}
                  />
                  {activeDraft.selectedPartyId ? (
                    <button
                      type="button"
                      onClick={() => handleSelectParty(null)}
                      aria-label="Clear supplier"
                      className="text-[#94A3B8] hover:text-[#DC2626] pl-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8] shrink-0 ml-1" />
                  )}
                </div>

                {isPartyDropdownOpen && (
                  <BillingPartyDropdown
                    anchorRef={partyContainerRef}
                    parties={parties}
                    query={partySearchQuery}
                    highlightedIndex={partyHighlightIdx}
                    selectedPartyId={activeDraft.selectedPartyId}
                    currencySymbol={activeCurrencySymbol}
                    currencyLocale={baseCurrencyMeta.locale}
                    onHoverIndex={setPartyHighlightIdx}
                    onSelectParty={handleSelectParty}
                    onAddParty={() => {
                      setIsPartyDropdownOpen(false);
                      pendingPartySelectRef.current = true;
                      openPartyModal();
                    }}
                  />
                )}
              </div>

              <div className="col-span-6 sm:col-span-3">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  GSTIN
                </label>
                <input
                  ref={gstinInputRef}
                  type="text"
                  maxLength={15}
                  value={activeDraft.supplierGstin}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      supplierGstin: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="Optional"
                  aria-invalid={gstinInvalidWarning ? true : undefined}
                  className={`bgs-input-curved w-full h-[34px] rounded-[7px] border px-2.5 text-[13px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900 outline-none uppercase placeholder:font-normal placeholder:normal-case placeholder:text-[#94A3B8] ${
                    gstinInvalidWarning
                      ? 'border-[#DC2626]'
                      : 'border-[#E2E8F0] dark:border-slate-700'
                  }`}
                />
                {gstinInvalidWarning && (
                  <p className="text-[10px] text-[#DC2626] font-medium mt-0.5">Invalid 15-char GSTIN</p>
                )}
              </div>

              <div className="col-span-6 sm:col-span-3">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Phone
                </label>
                <input
                  ref={phoneInputRef}
                  type="text"
                  value={activeDraft.supplierPhone}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, supplierPhone: e.target.value }))
                  }
                  placeholder="Phone number"
                  className="bgs-input-curved w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2.5 text-[13px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900 outline-none placeholder:font-normal placeholder:text-[#94A3B8] tabular-nums"
                  style={TABULAR_NUMS_STYLE}
                />
              </div>

              <div className="col-span-12 sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Balance
                </label>
                <div
                  className="h-[34px] flex items-center text-[13px] font-semibold tabular-nums whitespace-nowrap min-w-0"
                  style={TABULAR_NUMS_STYLE}
                >
                  {partyBal === null ? (
                    <span className="text-[#64748B] dark:text-slate-400">—</span>
                  ) : partyBal > 0.009 ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#E6F6EC] dark:bg-emerald-950/50 text-[#15803D] dark:text-emerald-300 text-[12.5px] leading-tight font-semibold tabular-nums whitespace-nowrap">
                      {`${activeCurrencySymbol}${Math.abs(partyBal).toLocaleString(baseCurrencyMeta.locale, {
                        minimumFractionDigits: 2,
                      })} (Adv.)`}
                    </span>
                  ) : partyBal < -0.009 ? (
                    <span className="text-[#DC2626] dark:text-rose-400 tabular-nums">
                      {`${activeCurrencySymbol}${Math.abs(partyBal).toLocaleString(baseCurrencyMeta.locale, {
                        minimumFractionDigits: 2,
                      })} (Pay.)`}
                    </span>
                  ) : (
                    <span className="text-[#64748B] dark:text-slate-400 font-medium tabular-nums">
                      {`${activeCurrencySymbol}0.00`}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: Billing Address | State */}
            <div className="grid grid-cols-12 gap-3 items-start">
              <div className="col-span-12 sm:col-span-8">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Billing Address
                </label>
                <input
                  type="text"
                  value={activeDraft.supplierAddress}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, supplierAddress: e.target.value }))
                  }
                  placeholder="Street, area, city, PIN..."
                  className="bgs-input-curved w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2.5 text-[13px] font-medium text-[#0F172A] dark:text-white bg-white dark:bg-slate-900 outline-none placeholder:font-normal placeholder:text-[#94A3B8]"
                />
              </div>

              <div className="col-span-12 sm:col-span-4">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  State
                </label>
                <ModernSelect
                  value={
                    normalizeGstState(
                      activeDraft.supplierState || activeDraft.placeOfSupply,
                      activeDraft.supplierGstin
                    ) || initialPlaceOfSupply
                  }
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      supplierState: e.target.value,
                    }))
                  }
                  className="w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2.5 text-[13px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900"
                >
                  {GST_STATES.map((st) => (
                    <option key={st.code} value={st.label}>
                      {st.label}
                    </option>
                  ))}
                </ModernSelect>
              </div>
            </div>
          </div>

          {/* Bill Details Card (starts at exact Price/Unit | DISCOUNT axis!) */}
          <div className="min-w-0 h-full bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col gap-3">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
              Bill Details
            </h2>

            {/* Row 1: Bill No | Date | Due Date */}
            <div className="grid grid-cols-3 gap-2.5 items-start">
              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Bill No
                </label>
                <input
                  ref={billNumberInputRef}
                  type="text"
                  placeholder="Supplier Bill #"
                  value={activeDraft.supplierInvoiceNumber}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      supplierInvoiceNumber: e.target.value,
                    }))
                  }
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.nativeEvent.isComposing &&
                      !e.shiftKey &&
                      !e.ctrlKey &&
                      !e.metaKey &&
                      !e.altKey
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      if (shouldIgnoreEnterBleed(lastSupplierEnterTsRef.current, performance.now(), 80)) {
                        return;
                      }
                      billDateRef.current?.focus();
                    }
                  }}
                  className="bgs-input-curved w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 xl:px-2.5 text-[13px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900 outline-none placeholder:font-normal placeholder:text-[#94A3B8] tabular-nums"
                  style={TABULAR_NUMS_STYLE}
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Date
                </label>
                <CalendarDatePicker
                  focusRef={billDateRef}
                  value={activeDraft.txnDate}
                  onChange={(d) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      txnDate: d,
                      dueDate: computeDueDateFromTerms(d, prev.paymentTerms),
                    }))
                  }
                  onEnterAdvance={() => {
                    const firstEmptyIdx = activeDraft.lineItems.findIndex((li) => isLineRowEmpty(li));
                    const targetIdx =
                      firstEmptyIdx >= 0
                        ? firstEmptyIdx
                        : Math.max(0, activeDraft.lineItems.length - 1);
                    const targetInput = itemInputRefs.current[targetIdx];
                    if (targetInput) {
                      const rect = targetInput.getBoundingClientRect();
                      if (rect.top < 110) {
                        const delta = Math.floor(rect.top - 120);
                        let scroller: HTMLElement | null = targetInput.parentElement;
                        while (scroller && scroller !== document.body && scroller !== document.documentElement) {
                          const oy = window.getComputedStyle(scroller).overflowY;
                          if ((oy === 'auto' || oy === 'scroll') && scroller.scrollHeight > scroller.clientHeight) {
                            break;
                          }
                          scroller = scroller.parentElement;
                        }
                        if (scroller && scroller !== document.body && scroller !== document.documentElement) {
                          scroller.scrollBy({ top: delta, behavior: 'auto' });
                        } else {
                          window.scrollBy({ top: delta, behavior: 'auto' });
                        }
                      }
                      targetInput.focus({ preventScroll: true });
                    }
                    setActiveItemDropdownIdx(targetIdx);
                  }}
                  variant="form"
                  className="h-[34px] rounded-[7px] border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] px-2 xl:px-2.5"
                  title="Select Bill Date"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Due Date
                </label>
                <CalendarDatePicker
                  value={activeDraft.dueDate}
                  onChange={(d) => updateActiveDraft((prev) => ({ ...prev, dueDate: d }))}
                  variant="form"
                  align="right"
                  className="h-[34px] rounded-[7px] border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] px-2 xl:px-2.5"
                  title="Select Due Date"
                />
              </div>
            </div>

            {/* Row 2: Payment Terms | Place of Supply | Godown / Store */}
            <div className="grid grid-cols-3 gap-2.5 items-start">
              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Payment Terms
                </label>
                <ModernSelect
                  value={activeDraft.paymentTerms}
                  onChange={(e) => {
                    const nextTerms = e.target.value;
                    updateActiveDraft((prev) => ({
                      ...prev,
                      paymentTerms: nextTerms,
                      dueDate: computeDueDateFromTerms(prev.txnDate, nextTerms),
                    }));
                  }}
                  className="w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 xl:px-2.5 text-[12.5px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900"
                >
                  <option value="Due On Receipt">Due On Receipt</option>
                  <option value="Net 7">Net 7</option>
                  <option value="Net 15">Net 15</option>
                  <option value="Net 30">Net 30</option>
                  <option value="Net 45">Net 45</option>
                  <option value="Net 60">Net 60</option>
                </ModernSelect>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Place of Supply
                </label>
                <ModernSelect
                  value={
                    normalizeGstState(activeDraft.placeOfSupply, activeDraft.supplierGstin) ||
                    initialPlaceOfSupply
                  }
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, placeOfSupply: e.target.value }))
                  }
                  className="w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 xl:px-2.5 text-[12.5px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900"
                >
                  {GST_STATES.map((st) => (
                    <option key={st.code} value={st.label}>
                      {st.label}
                    </option>
                  ))}
                </ModernSelect>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Godown / Store
                </label>
                <ModernSelect
                  value={activeDraft.storeId || defaultStoreId}
                  onChange={(e) => {
                    const nextStoreId = Number(e.target.value) || defaultStoreId;
                    updateActiveDraft((prev) => ({
                      ...prev,
                      storeId: nextStoreId,
                      lineItems: prev.lineItems.map((li) => ({
                        ...li,
                        lineitem_store_id:
                          !li.lineitem_store_id || li.lineitem_store_id === prev.storeId
                            ? nextStoreId
                            : li.lineitem_store_id,
                      })),
                    }));
                  }}
                  className="w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 xl:px-2.5 text-[12.5px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900"
                >
                  {stores.length > 0 ? (
                    stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name}
                      </option>
                    ))
                  ) : (
                    <option value={1}>Main Warehouse</option>
                  )}
                </ModernSelect>
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: 10-Column Item Entry Table Card (identical geometry to Sale!) */}
        <div
          ref={tableCardRef}
          className="bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 overflow-visible"
        >
          <div className="overflow-x-auto">
            <table
              className="w-full min-w-[1060px] border-collapse text-left text-[12.5px] tabular-nums"
              style={TABULAR_NUMS_STYLE}
            >
              <thead>
                <tr className="bg-[#EBF1F9] dark:bg-slate-800/80 border-b border-[#D5E0EE] dark:border-slate-700 text-[11px] font-semibold text-[#334155] dark:text-slate-300">
                  <th rowSpan={2} className="w-[36px] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700 rounded-tl-[9px]">#</th>
                  <th rowSpan={2} className="w-[26%] px-3 py-2 border-r border-[#D5E0EE] dark:border-slate-700">
                    Item / Product
                  </th>
                  {columnVisibility.hsn && (
                    <th rowSpan={2} className="w-[82px] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700">
                      HSN
                    </th>
                  )}
                  {columnVisibility.warehouse && (
                    <th rowSpan={2} className="w-[116px] px-2 py-2 border-r border-[#D5E0EE] dark:border-slate-700">
                      Godown
                    </th>
                  )}
                  {showBatchModalTrigger && (
                    <th rowSpan={2} className="w-[108px] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700">
                      Batch / Exp
                    </th>
                  )}
                  <th rowSpan={2} className="w-[8%] px-2 py-2 text-right border-r border-[#D5E0EE] dark:border-slate-700 whitespace-nowrap">
                    MRP ({activeCurrencySymbol})
                  </th>
                  <th
                    colSpan={2}
                    className="w-[10%] px-2 py-1 text-center border-r border-b border-[#D5E0EE] dark:border-slate-700 relative"
                    onMouseEnter={() => setShowFreeQtyTooltip(true)}
                    onMouseLeave={() => setShowFreeQtyTooltip(false)}
                  >
                    <span className="inline-flex items-center gap-1 uppercase tracking-[0.03em]">
                      QTY
                      <Info className="w-3 h-3 text-[#64748B]" />
                    </span>
                    {showFreeQtyTooltip && (
                      <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1 w-56 rounded-[8px] bg-[#0F172A] text-white text-[11px] font-normal px-2.5 py-2 shadow-lg z-50 text-left leading-snug pointer-events-none">
                        Free Qty adds bonus received stock to inventory (₹0 taxable value).
                      </div>
                    )}
                  </th>
                  <th rowSpan={2} className="w-[6%] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700">
                    Unit
                  </th>
                  <th
                    ref={priceColHeaderRef}
                    rowSpan={2}
                    className="w-[11%] px-2.5 py-1.5 text-right border-r border-[#D5E0EE] dark:border-slate-700 relative"
                  >
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="whitespace-nowrap inline-flex items-center gap-1">
                        Price/Unit ({activeCurrencySymbol})
                        <span
                          onMouseEnter={() => setShowPricingTooltip(true)}
                          onMouseLeave={() => setShowPricingTooltip(false)}
                          className="cursor-help text-[#64748B]"
                        >
                          <Info className="w-3 h-3" />
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveDraft((prev) => ({
                            ...prev,
                            priceIncludesTax: !prev.priceIncludesTax,
                            lineItems: prev.lineItems.map((li) => ({
                              ...li,
                              lineitem_tax_type: !prev.priceIncludesTax ? 2 : 1,
                            })),
                          }))
                        }
                        title="Toggle between Tax Inclusive and Tax Exclusive pricing"
                        className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold transition-colors ${
                          activeDraft.priceIncludesTax
                            ? 'bg-white dark:bg-slate-900 text-[#2563EB] dark:text-blue-400 border border-[#BFDBFE] dark:border-blue-800'
                            : 'bg-white dark:bg-slate-900 text-[#475569] dark:text-slate-300 border border-[#CBD5E1] dark:border-slate-600'
                        }`}
                      >
                        {activeDraft.priceIncludesTax ? '(Incl. Tax)' : '(Excl. Tax)'}
                      </button>
                    </div>
                    {showPricingTooltip && (
                      <div className="absolute right-1 top-full mt-1 w-64 rounded-[8px] bg-[#0F172A] text-white text-[11px] font-normal px-2.5 py-2 shadow-lg z-50 text-left leading-snug pointer-events-none">
                        Order of calculation: Line Gross → Line Discount (%/₹) → Tax Back-Calculation → Round Off.
                      </div>
                    )}
                  </th>
                  <th colSpan={2} className="w-[11%] px-2 py-1 text-center border-r border-b border-[#D5E0EE] dark:border-slate-700 uppercase tracking-[0.03em]">
                    DISCOUNT
                  </th>
                  <th colSpan={2} className="w-[13%] px-2 py-1 text-center border-r border-b border-[#D5E0EE] dark:border-slate-700 uppercase tracking-[0.03em]">
                    TAX
                  </th>
                  <th rowSpan={2} className="w-[11%] px-3 py-2 text-right border-r border-[#D5E0EE] dark:border-slate-700 whitespace-nowrap">
                    Amount ({activeCurrencySymbol})
                  </th>
                  <th rowSpan={2} className="w-[40px] px-1 py-2 text-center rounded-tr-[9px]">
                    Actions
                  </th>
                </tr>
                <tr className="bg-[#EBF1F9] dark:bg-slate-800/80 border-b border-[#D5E0EE] dark:border-slate-700 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#475569] dark:text-slate-400">
                  <th className="w-[5%] px-2 py-1 text-right border-r border-[#D5E0EE] dark:border-slate-700">QTY</th>
                  <th className="w-[5%] px-2 py-1 text-right border-r border-[#D5E0EE] dark:border-slate-700">FREE</th>
                  <th className="w-[4%] px-1.5 py-1 text-right border-r border-[#D5E0EE] dark:border-slate-700">%</th>
                  <th className="w-[7%] px-2 py-1 text-right border-r border-[#D5E0EE] dark:border-slate-700">AMOUNT</th>
                  <th className="w-[6.5%] px-1.5 py-1 text-left border-r border-[#D5E0EE] dark:border-slate-700">%</th>
                  <th className="w-[6.5%] px-2 py-1 text-right border-r border-[#D5E0EE] dark:border-slate-700">AMOUNT</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {activeDraft.lineItems.map((li, idx) => {
                  const computed = calculationResult.lines[idx];
                  const isBlank = isLineRowEmpty(li);
                  const rowDiscAmt =
                    activeDraft.discountDrivers[idx] === 'amount'
                      ? li.discount_amount || 0
                      : computed?.discountAmount || 0;
                  const catalogItem = li.item_id
                    ? items.find((it) => (it.item_id || it.id) === li.item_id)
                    : undefined;
                  const unitOptions = Array.from(
                    new Set(
                      [
                        catalogItem?.base_unit_short_name || catalogItem?.base_unit_name || '',
                        catalogItem?.secondary_unit_short_name || catalogItem?.secondary_unit_name || '',
                        ...BASE_UNITS,
                        li.unit_name || '',
                      ].filter(Boolean)
                    )
                  );
                  const mrpInfo = computeMrpDiffPercent(li.mrp || 0, li.priceperunit || 0);
                  const mrpDisplay =
                    cellDrafts[`${idx}:mrp`] !== undefined
                      ? cellDrafts[`${idx}:mrp`]
                      : li.mrp && li.mrp > 0
                        ? String(li.mrp)
                        : '';
                  const qtyDisplay =
                    cellDrafts[`${idx}:quantity`] !== undefined
                      ? cellDrafts[`${idx}:quantity`]
                      : String(li.quantity ?? 0);
                  const freeDisplay =
                    cellDrafts[`${idx}:free`] !== undefined
                      ? cellDrafts[`${idx}:free`]
                      : String(li.lineitem_free_quantity || 0);
                  const priceDisplay =
                    cellDrafts[`${idx}:price`] !== undefined
                      ? cellDrafts[`${idx}:price`]
                      : String(li.priceperunit ?? 0);
                  const discPctDisplay =
                    cellDrafts[`${idx}:discPct`] !== undefined
                      ? cellDrafts[`${idx}:discPct`]
                      : String(li.discount_percent || 0);
                  const discAmtDisplay =
                    cellDrafts[`${idx}:discAmt`] !== undefined
                      ? cellDrafts[`${idx}:discAmt`]
                      : String(rowDiscAmt || 0);

                  return (
                    <tr
                      key={idx}
                      className={`h-[42px] transition-colors ${
                        activeItemDropdownIdx === idx
                          ? 'bg-[#F8FAFC]/80 dark:bg-slate-800/50'
                          : 'hover:bg-[#F8FAFC]/60 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      {/* 1. # */}
                      <td className="px-2 text-center text-[#64748B] text-[12px] border-r border-[#E2E8F0] dark:border-slate-800">
                        {idx + 1}
                      </td>

                      {/* 2. Item / Product — Profile 1 squared cell */}
                      <td
                        data-focused={activeItemDropdownIdx === idx ? 'true' : undefined}
                        className="bgs-input-square px-2.5 border-r border-[#E2E8F0] dark:border-slate-800 relative"
                      >
                        <input
                          ref={(el) => {
                            itemInputRefs.current[idx] = el;
                          }}
                          type="text"
                          value={li.item_name}
                          onFocus={() => setActiveItemDropdownIdx(idx)}
                          onChange={(e) => {
                            handleUpdateLine(idx, 'item_name', e.target.value);
                            setActiveItemDropdownIdx(idx);
                          }}
                          onKeyDown={(e) => handleItemKeyDown(idx, e)}
                          onBlur={() => setTimeout(() => setActiveItemDropdownIdx(null), 220)}
                          placeholder="Type item name or scan barcode..."
                          className="billing-bare-input w-full h-[36px] bg-transparent text-[13px] font-medium text-[#0F172A] dark:text-white outline-none border-0 shadow-none placeholder:font-normal placeholder:text-[#94A3B8]"
                          style={{ outline: 'none', boxShadow: 'none' }}
                        />

                        {activeItemDropdownIdx === idx && (
                          <ItemSearchDropdown
                            items={items}
                            query={li.item_name}
                            mode="purchase"
                            highlightedIndex={itemHighlightIdx}
                            onHoverIndex={setItemHighlightIdx}
                            onSelectItem={(selected) => handleSelectInlineItem(idx, selected)}
                            onCreateNewItem={(prefillName) => handlePromptCreateNewItem(idx, prefillName)}
                            rightBoundaryRef={priceColHeaderRef}
                            allowFlipUp={false}
                          />
                        )}

                        {!isBlank && (li.mrp || 0) > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pb-1 text-[10px] leading-tight tabular-nums relative">
                            {mrpInfo.priceExceedsMrp ? (
                              <span
                                title={`Purchase price (${activeCurrencySymbol}${(li.priceperunit || 0).toFixed(2)}) exceeds printed MRP (${activeCurrencySymbol}${(li.mrp || 0).toFixed(2)})`}
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] font-semibold"
                              >
                                Price &gt; MRP
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (mrpDiscPopoverIdx === idx) {
                                    setMrpDiscPopoverIdx(null);
                                  } else {
                                    setMrpDiscPopoverIdx(idx);
                                    setMrpDiscDraft(
                                      mrpInfo.diffPercent !== null && mrpInfo.diffPercent > 0
                                        ? String(+mrpInfo.diffPercent.toFixed(2))
                                        : ''
                                    );
                                  }
                                }}
                                title="Click to set Purchase Rate from Discount % on MRP"
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-slate-800 text-[#475569] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:border-[#3B82F6] hover:text-[#2563EB] transition-colors font-medium"
                              >
                                {mrpInfo.diffPercent !== null && mrpInfo.diffPercent > 0
                                  ? `${+mrpInfo.diffPercent.toFixed(1)}% off MRP`
                                  : '% off MRP'}
                              </button>
                            )}

                            {mrpDiscPopoverIdx === idx && (
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 shadow-sm z-20">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  autoFocus
                                  value={mrpDiscDraft}
                                  placeholder="%"
                                  onChange={(e) => {
                                    const p = parseDecimalDraft(e.target.value);
                                    if (p.valid) setMrpDiscDraft(p.display);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const pct = parseFloat(mrpDiscDraft) || 0;
                                      const nextPrice = computePriceFromMrpDiscount(li.mrp || 0, pct);
                                      handleUpdateLine(idx, 'priceperunit', nextPrice);
                                      setCellDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[`${idx}:price`];
                                        return next;
                                      });
                                      setMrpDiscPopoverIdx(null);
                                    } else if (e.key === 'Escape') {
                                      setMrpDiscPopoverIdx(null);
                                    }
                                  }}
                                  className="bgs-input-curved w-12 h-5 px-1 text-right text-[10.5px] font-semibold border border-[#CBD5E1] rounded bg-white dark:bg-slate-800 outline-none tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const pct = parseFloat(mrpDiscDraft) || 0;
                                    const nextPrice = computePriceFromMrpDiscount(li.mrp || 0, pct);
                                    handleUpdateLine(idx, 'priceperunit', nextPrice);
                                    setCellDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[`${idx}:price`];
                                      return next;
                                    });
                                    setMrpDiscPopoverIdx(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-[#2563EB] text-white text-[10px] font-semibold"
                                >
                                  Apply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMrpDiscPopoverIdx(null)}
                                  aria-label="Close MRP discount"
                                  className="text-[#94A3B8] hover:text-[#475569]"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Optional HSN */}
                      {columnVisibility.hsn && (
                        <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                          <input
                            type="text"
                            value={li.hsn_sac_code || ''}
                            onChange={(e) => handleUpdateLine(idx, 'hsn_sac_code', e.target.value)}
                            placeholder="HSN"
                            className="billing-bare-input w-full h-[36px] bg-transparent text-[12px] text-center text-[#334155] dark:text-slate-200 outline-none"
                          />
                        </td>
                      )}

                      {/* Optional Per-Row Warehouse */}
                      {columnVisibility.warehouse && (
                        <td className="bgs-input-square px-1 border-r border-[#E2E8F0] dark:border-slate-800">
                          <ModernSelect
                            value={li.lineitem_store_id || activeDraft.storeId || defaultStoreId}
                            onChange={(e) =>
                              handleUpdateLine(idx, 'lineitem_store_id', Number(e.target.value) || defaultStoreId)
                            }
                            className="w-full h-[36px] bg-transparent text-[11.5px] font-medium text-[#334155] dark:text-slate-200"
                          >
                            {stores.length === 0 ? (
                              <option value={1}>Main</option>
                            ) : (
                              stores.map((s) => (
                                <option key={s.store_id} value={s.store_id}>
                                  {s.store_name}
                                </option>
                              ))
                            )}
                          </ModernSelect>
                        </td>
                      )}

                      {/* Optional Batch / Exp / Serial modal trigger */}
                      {showBatchModalTrigger && (
                        <td className="px-1.5 border-r border-[#E2E8F0] dark:border-slate-800 text-center">
                          <button
                            type="button"
                            onClick={() => setBatchModalRowIdx(idx)}
                            className={`w-full px-1.5 py-1 rounded-[5px] text-[11px] font-medium truncate ${
                              li.batch_number || li.expiry_date || (li.serial_numbers && li.serial_numbers.length > 0)
                                ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]'
                                : 'text-[#64748B] border border-dashed border-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]'
                            }`}
                          >
                            {li.batch_number || li.expiry_date || '+ Batch/Exp'}
                          </button>
                        </td>
                      )}

                      {/* 3. MRP (EDITABLE per bill line — never mutates catalog item_mrp!) */}
                      <td
                        data-warning={mrpInfo.priceExceedsMrp ? 'true' : undefined}
                        title={
                          mrpInfo.priceExceedsMrp
                            ? `Warning: Purchase Rate exceeds MRP (${activeCurrencySymbol}${(li.mrp || 0).toFixed(2)})`
                            : 'Printed MRP for this bill line'
                        }
                        className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800"
                      >
                        <input
                          ref={(el) => {
                            mrpInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          aria-label={`MRP row ${idx + 1}`}
                          value={mrpDisplay}
                          placeholder="—"
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const parsed = parseDecimalDraft(e.target.value);
                            if (!parsed.valid) return;
                            setCellDrafts((prev) => ({ ...prev, [`${idx}:mrp`]: parsed.display }));
                            if (parsed.numeric !== null) {
                              handleUpdateLine(idx, 'mrp', parsed.numeric);
                            }
                          }}
                          onBlur={() =>
                            setCellDrafts((prev) => {
                              const next = { ...prev };
                              delete next[`${idx}:mrp`];
                              return next;
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusNextField(qtyInputRefs.current[idx]);
                            }
                          }}
                          className={`billing-bare-input w-full h-[36px] bg-transparent px-1 text-right text-[12.5px] font-medium outline-none placeholder:text-[#94A3B8] tabular-nums ${
                            mrpInfo.priceExceedsMrp
                              ? 'text-[#B45309] dark:text-amber-400 font-semibold'
                              : 'text-[#475569] dark:text-slate-300'
                          }`}
                        />
                      </td>

                      {/* 4a. QTY */}
                      <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                        <input
                          ref={(el) => {
                            qtyInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          value={qtyDisplay}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const parsed = parseDecimalDraft(e.target.value);
                            if (!parsed.valid) return;
                            setCellDrafts((prev) => ({ ...prev, [`${idx}:quantity`]: parsed.display }));
                            if (parsed.numeric !== null) {
                              handleUpdateLine(idx, 'quantity', parsed.numeric);
                            }
                          }}
                          onBlur={() =>
                            setCellDrafts((prev) => {
                              const next = { ...prev };
                              delete next[`${idx}:quantity`];
                              return next;
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusNextField(freeQtyInputRefs.current[idx]);
                            }
                          }}
                          className="billing-bare-input w-full h-[36px] bg-transparent px-1 text-right text-[13px] font-semibold text-[#0F172A] dark:text-white outline-none tabular-nums"
                        />
                      </td>

                      {/* 4b. FREE QTY */}
                      <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                        <input
                          ref={(el) => {
                            freeQtyInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          value={freeDisplay}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const parsed = parseDecimalDraft(e.target.value);
                            if (!parsed.valid) return;
                            setCellDrafts((prev) => ({ ...prev, [`${idx}:free`]: parsed.display }));
                            if (parsed.numeric !== null) {
                              handleUpdateLine(idx, 'lineitem_free_quantity', parsed.numeric);
                            }
                          }}
                          onBlur={() =>
                            setCellDrafts((prev) => {
                              const next = { ...prev };
                              delete next[`${idx}:free`];
                              return next;
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusNextField(priceInputRefs.current[idx]);
                            }
                          }}
                          className="billing-bare-input w-full h-[36px] bg-transparent px-1 text-right text-[13px] font-medium text-[#0F172A] dark:text-emerald-300 outline-none tabular-nums"
                        />
                      </td>

                      {/* 5. Unit */}
                      <td className="bgs-input-square px-1 border-r border-[#E2E8F0] dark:border-slate-800 text-center">
                        <ModernSelect
                          value={li.unit_name || 'PCS'}
                          onChange={(e) => handleUpdateLine(idx, 'unit_name', e.target.value)}
                          className="w-full h-[36px] bg-transparent text-[12px] text-[#334155] dark:text-slate-200 font-medium justify-center"
                        >
                          {unitOptions.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </ModernSelect>
                      </td>

                      {/* 6. Price/Unit */}
                      <td
                        data-warning={mrpInfo.priceExceedsMrp ? 'true' : undefined}
                        className="bgs-input-square px-2 border-r border-[#E2E8F0] dark:border-slate-800 text-right"
                      >
                        <input
                          ref={(el) => {
                            priceInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          value={priceDisplay}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const parsed = parseDecimalDraft(e.target.value);
                            if (!parsed.valid) return;
                            setCellDrafts((prev) => ({ ...prev, [`${idx}:price`]: parsed.display }));
                            if (parsed.numeric !== null) {
                              handleUpdateLine(idx, 'priceperunit', parsed.numeric);
                            }
                          }}
                          onBlur={() =>
                            setCellDrafts((prev) => {
                              const next = { ...prev };
                              delete next[`${idx}:price`];
                              return next;
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusNextField(discPctInputRefs.current[idx]);
                            }
                          }}
                          className={`billing-bare-input w-full h-[36px] bg-transparent px-1 text-right text-[13px] font-medium outline-none tabular-nums ${
                            mrpInfo.priceExceedsMrp
                              ? 'text-[#B45309] dark:text-amber-400 font-semibold'
                              : 'text-[#0F172A] dark:text-white'
                          }`}
                        />
                      </td>

                      {/* 7a. DISCOUNT % */}
                      <td className="bgs-input-square px-1 border-r border-[#E2E8F0] dark:border-slate-800">
                        <input
                          ref={(el) => {
                            discPctInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          value={discPctDisplay}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const parsed = parseDecimalDraft(e.target.value);
                            if (!parsed.valid) return;
                            setCellDrafts((prev) => ({ ...prev, [`${idx}:discPct`]: parsed.display }));
                            if (parsed.numeric !== null) {
                              handleUpdateDiscountPercent(idx, parsed.display || '0');
                            }
                          }}
                          onBlur={() =>
                            setCellDrafts((prev) => {
                              const next = { ...prev };
                              delete next[`${idx}:discPct`];
                              return next;
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const nextIdx = idx + 1;
                              if (nextIdx >= activeDraft.lineItems.length) {
                                handleAddLine();
                              } else {
                                itemInputRefs.current[nextIdx]?.focus();
                                setActiveItemDropdownIdx(nextIdx);
                              }
                            }
                          }}
                          className="billing-bare-input w-full h-[36px] bg-transparent px-1 text-right text-[12.5px] text-[#334155] dark:text-slate-200 outline-none tabular-nums"
                        />
                      </td>

                      {/* 7b. DISCOUNT AMOUNT */}
                      <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={discAmtDisplay}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => {
                            const parsed = parseDecimalDraft(e.target.value);
                            if (!parsed.valid) return;
                            setCellDrafts((prev) => ({ ...prev, [`${idx}:discAmt`]: parsed.display }));
                            if (parsed.numeric !== null) {
                              handleUpdateDiscountAmount(idx, parsed.display || '0');
                            }
                          }}
                          onBlur={() =>
                            setCellDrafts((prev) => {
                              const next = { ...prev };
                              delete next[`${idx}:discAmt`];
                              return next;
                            })
                          }
                          className="billing-bare-input w-full h-[36px] bg-transparent px-1 text-right text-[12.5px] text-[#334155] dark:text-slate-200 outline-none tabular-nums"
                        />
                      </td>

                      {/* 8a. TAX % slab dropdown */}
                      <td className="bgs-input-square px-1 border-r border-[#E2E8F0] dark:border-slate-800">
                        <ModernSelect
                          value={li.tax_rate || 0}
                          onChange={(e) => handleUpdateLine(idx, 'tax_rate', parseFloat(e.target.value) || 0)}
                          className="w-full h-[36px] bg-transparent text-[12px] font-medium text-[#334155] dark:text-slate-200"
                        >
                          {taxSlabOptions.map((rate) => (
                            <option key={rate} value={rate}>
                              {rate === 0 ? '—' : `GST@${+rate.toFixed(2)}%`}
                            </option>
                          ))}
                        </ModernSelect>
                      </td>

                      {/* 8b. TAX AMOUNT (no CGST/SGST columns inside rows!) */}
                      <td className="px-2 border-r border-[#E2E8F0] dark:border-slate-800 text-right text-[#475569] dark:text-slate-300 tabular-nums">
                        {(computed?.taxAmount || 0).toLocaleString(activeDisplayMeta.locale, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>

                      {/* 9. Amount */}
                      <td className="px-3 border-r border-[#E2E8F0] dark:border-slate-800 text-right font-semibold text-[#0F172A] dark:text-white tabular-nums">
                        {isBlank && (computed?.lineTotal || 0) === 0
                          ? '0.00'
                          : `${activeCurrencySymbol}${(computed?.lineTotal || 0).toLocaleString(
                              activeDisplayMeta.locale,
                              { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                            )}`}
                      </td>

                      {/* 10. Actions */}
                      <td className="px-1 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          aria-label={`Delete row ${idx + 1}`}
                          title={isBlank && activeDraft.lineItems.length <= 1 ? 'Reset row' : `Delete row ${idx + 1}`}
                          className={`p-1.5 rounded-[6px] transition-colors hover:bg-[#FEF2F2] dark:hover:bg-rose-950/40 ${
                            isBlank && activeDraft.lineItems.length <= 1
                              ? 'text-[#CBD5E1] hover:text-[#64748B]'
                              : 'text-[#94A3B8] hover:text-[#DC2626]'
                          }`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Compact Table Footer (h-44px, + Add Row & Clear All aligned flush under Item / Product & hidden during search) */}
          <div className="h-[44px] px-4 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-4 bg-white dark:bg-slate-900">
            <div
              className={`ml-[40px] flex items-center gap-2 transition-opacity duration-75 ${
                activeItemDropdownIdx !== null ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <button
                type="button"
                onClick={handleAddLine}
                className="h-[30px] px-3 rounded-[7px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12.5px] font-medium text-[#334155] dark:text-slate-200 inline-flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Row</span>
              </button>

              {activeDraft.lineItems.some((l) => !isLineRowEmpty(l)) && (
                <button
                  type="button"
                  onClick={handleClearAllLines}
                  className="h-[30px] px-2.5 rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[12px] font-medium text-[#64748B] hover:text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]/60 dark:hover:bg-rose-950/30 transition-colors"
                >
                  Clear All
                </button>
              )}
            </div>

            <div
              className="flex items-center gap-4 text-[12.5px] text-[#475569] dark:text-slate-300 tabular-nums whitespace-nowrap"
              style={TABULAR_NUMS_STYLE}
            >
              <span className="font-semibold text-[#0F172A] dark:text-white">Total</span>
              <span className="h-3.5 w-px bg-[#E2E8F0] dark:bg-slate-700" />
              <span>
                Qty:{' '}
                <strong className="font-semibold text-[#0F172A] dark:text-white">
                  {formatQty(calculationResult.totalQty, { settings: appSettings })}
                </strong>
              </span>
              <span className="h-3.5 w-px bg-[#E2E8F0] dark:bg-slate-700" />
              <span>
                Free:{' '}
                <strong className="font-semibold text-[#0F172A] dark:text-white">
                  {formatQty(calculationResult.totalFreeQty, { settings: appSettings })}
                </strong>
              </span>
              <span className="h-3.5 w-px bg-[#E2E8F0] dark:bg-slate-700" />
              <span>
                Disc:{' '}
                <strong className="font-semibold text-[#0F172A] dark:text-white">
                  {activeCurrencySymbol}
                  {calculationResult.totalDiscount.toLocaleString(activeDisplayMeta.locale, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </strong>
              </span>
              <span className="h-3.5 w-px bg-[#E2E8F0] dark:bg-slate-700" />
              <span>
                Total:{' '}
                <strong className="font-bold text-[#0F172A] dark:text-white">
                  {activeCurrencySymbol}
                  {calculationResult.finalTotal.toLocaleString(activeDisplayMeta.locale, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Row 3: Payments & Attachments + Bill Summary (locked to Price/Unit | DISCOUNT axis!) */}
        <div
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,60.5%)_minmax(0,1fr)] gap-3 items-stretch"
          style={splitGridStyle}
        >
          <div className="min-w-0 h-full">
            <BillingPaymentAttachmentsCard
              paymentTypeId={activeDraft.paymentTypeId}
              paymentTypes={paymentTypes}
              onSelectPaymentType={(id) =>
                updateActiveDraft((prev) => ({ ...prev, paymentTypeId: id }))
              }
              bankAccountId={activeDraft.bankAccountId}
              bankAccounts={bankAccounts}
              onSelectBankAccount={(id) =>
                updateActiveDraft((prev) => ({ ...prev, bankAccountId: id }))
              }
              attachments={activeDraft.attachments}
              onAddAttachmentClick={() => attachmentInputRef.current?.click()}
              onRemoveAttachment={handleRemoveAttachment}
              onPreviewAttachment={setPreviewAttachment}
              terms={activeDraft.terms}
              onChangeTerms={(v) => updateActiveDraft((prev) => ({ ...prev, terms: v }))}
              notes={activeDraft.notes}
              onChangeNotes={(v) => updateActiveDraft((prev) => ({ ...prev, notes: v }))}
              showNotesEditor={activeDraft.hasDescription}
              onToggleNotesEditor={() =>
                updateActiveDraft((prev) => ({ ...prev, hasDescription: !prev.hasDescription }))
              }
              attachmentInputRef={attachmentInputRef}
              onFilesSelected={handleFilesSelected}
              attachmentError={attachmentError}
            />
          </div>

          <div className="min-w-0 h-full">
            <BillingSummaryCard
              title={summaryTitle}
              subtotalTaxable={calculationResult.subtotalTaxable}
              isInterState={isInterState}
              isUtgst={isUtgst}
              totalCgst={calculationResult.totalCgst}
              totalSgst={calculationResult.totalSgst}
              totalIgst={calculationResult.totalIgst}
              totalCess={calculationResult.totalCess}
              totalTax={calculationResult.totalTax}
              uniformTaxRate={uniformTaxRate}
              additionalChargesTotal={calculationResult.additionalChargesTotal}
              billDiscountAmount={calculationResult.billDiscountAmount}
              autoRoundOff={activeDraft.autoRoundOff}
              roundOffAmount={calculationResult.roundOffAmount}
              onToggleRoundOff={(enabled) =>
                updateActiveDraft((prev) => ({ ...prev, autoRoundOff: enabled }))
              }
              grandTotal={calculationResult.finalTotal}
              settlementLabel="Paid"
              isMarkedAsPaid={activeDraft.isMarkedAsPaid}
              onToggleMarkedAsPaid={(checked) => {
                updateActiveDraft((prev) => ({
                  ...prev,
                  isMarkedAsPaid: checked,
                  amountPaidText: checked ? calculationResult.finalTotal.toFixed(2) : '0',
                }));
              }}
              enteredAmountText={activeDraft.amountPaidText}
              settlementInputRef={settlementInputRef}
              onChangeEnteredAmount={(val) => {
                const parsed = parseFloat(val) || 0;
                const total = calculationResult.finalTotal;
                const isExactFull = total > 0 && Math.abs(parsed - total) <= 0.009;
                updateActiveDraft((prev) => ({
                  ...prev,
                  amountPaidText: val,
                  isMarkedAsPaid: isExactFull,
                }));
              }}
              changeToReturn={calculationResult.changeToReturn}
              balanceDue={calculationResult.balanceDue}
              settlementStatus={calculationResult.settlementStatus}
              displayMeta={activeDisplayMeta}
              isForeignCurrency={isForeignCurrency}
              baseMeta={baseCurrencyMeta}
              exchangeRate={activeExchangeRate}
            />
          </div>
        </div>
      </div>

      {/* Quick Calculator Popover */}
      {showCalculator && (
        <BillingQuickCalculator
          value={calcInput}
          onChange={setCalcInput}
          onClose={() => setShowCalculator(false)}
        />
      )}

      {/* Undo Toast on Deleting / Clearing Rows */}
      {undoDeleteState && (
        <BillingUndoToast
          message={undoDeleteState.label}
          onUndo={handleUndoRemoveLine}
          onDismiss={() => setUndoDeleteState(null)}
        />
      )}

      {/* Attachment Preview Lightbox */}
      <BillingAttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />

      {/* Sticky 60px Bottom Action Bar */}
      <BillingStickyFooter
        onPrintPreview={handlePrintPreview}
        showShareMenu={showShareMenu}
        onToggleShareMenu={() => setShowShareMenu((v) => !v)}
        onShareWhatsApp={handleShareWhatsApp}
        onShareEmail={handleShareEmail}
        onShareSMS={handleShareSMS}
        onCopySummary={handleCopySummary}
        copiedSummary={copiedSummary}
        onSave={() => void handleSubmit(false)}
        onSaveAndPrint={() => void handleSubmit(true)}
        isSubmitting={isSubmitting}
        isEditing={Boolean(editingTxn)}
      />

      <CloseVoucherConfirmModal
        isOpen={showCloseConfirm}
        title={pendingCloseTabId ? 'Close Tab' : closeModalTitle}
        onCancel={() => {
          setPendingCloseTabId(null);
          setShowCloseConfirm(false);
        }}
        onConfirm={() => {
          const tabId = pendingCloseTabId;
          setPendingCloseTabId(null);
          setShowCloseConfirm(false);
          if (tabId) closeDraftTabImmediately(tabId);
          else onClose();
        }}
      />

      {/* OPTIONAL BATCH, EXPIRY & SERIAL ENTRY MODAL */}
      {batchModalRowIdx !== null && activeDraft.lineItems[batchModalRowIdx] && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBatchModalRowIdx(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[12px] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between bg-[#F8FAFC] dark:bg-slate-800/60">
              <div className="flex items-center gap-2 min-w-0">
                <Boxes className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
                    Batch, Expiry &amp; Warehouse Details
                  </h3>
                  <p className="text-[11px] text-[#64748B] truncate max-w-[280px]">
                    {activeDraft.lineItems[batchModalRowIdx].item_name || `Row #${batchModalRowIdx + 1}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalRowIdx(null)}
                className="p-1 text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-[12.5px]">
              <div>
                <label className="block font-medium text-[#64748B] mb-1 flex items-center gap-1">
                  <Warehouse className="w-3.5 h-3.5" /> Receiving Warehouse
                </label>
                <ModernSelect
                  value={
                    activeDraft.lineItems[batchModalRowIdx].lineitem_store_id ||
                    activeDraft.storeId ||
                    defaultStoreId
                  }
                  onChange={(e) =>
                    handleUpdateLine(
                      batchModalRowIdx,
                      'lineitem_store_id',
                      Number(e.target.value) || defaultStoreId
                    )
                  }
                  className="w-full h-[36px] px-3 rounded-[7px] bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white"
                >
                  {stores.map((s) => (
                    <option key={s.store_id} value={s.store_id}>
                      {s.store_name} {s.is_default ? '(Primary)' : ''}
                    </option>
                  ))}
                </ModernSelect>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#64748B] mb-1">Batch Number</label>
                  <input
                    type="text"
                    placeholder="Auto if Expiry set"
                    value={activeDraft.lineItems[batchModalRowIdx].batch_number || ''}
                    onChange={(e) =>
                      handleUpdateLine(batchModalRowIdx, 'batch_number', e.target.value)
                    }
                    className="w-full h-[36px] px-3 rounded-[7px] bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#64748B] mb-1">
                    MRP ({getActiveCurrencySymbol()})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={activeDraft.lineItems[batchModalRowIdx].mrp || ''}
                    onChange={(e) =>
                      handleUpdateLine(
                        batchModalRowIdx,
                        'mrp',
                        parseFloat(e.target.value) || 0
                      )
                    }
                    className="w-full h-[36px] px-3 rounded-[7px] bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6] tabular-nums"
                    style={TABULAR_NUMS_STYLE}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#64748B] mb-1">Manufacturing Date</label>
                  <input
                    type="date"
                    value={activeDraft.lineItems[batchModalRowIdx].mfg_date || ''}
                    onChange={(e) =>
                      handleUpdateLine(batchModalRowIdx, 'mfg_date', e.target.value)
                    }
                    className="w-full h-[36px] px-3 rounded-[7px] bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#64748B] mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={activeDraft.lineItems[batchModalRowIdx].expiry_date || ''}
                    onChange={(e) =>
                      handleUpdateLine(batchModalRowIdx, 'expiry_date', e.target.value)
                    }
                    className="w-full h-[36px] px-3 rounded-[7px] bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#64748B] mb-1">
                  Serial / IMEI Numbers (comma or newline separated)
                </label>
                <textarea
                  rows={2}
                  placeholder="Optional: SN001, SN002..."
                  value={(activeDraft.lineItems[batchModalRowIdx].serial_numbers || []).join(', ')}
                  onChange={(e) => {
                    const list = e.target.value
                      .split(/[\n,]+/)
                      .map((s) => s.trim())
                      .filter(Boolean);
                    handleUpdateLine(batchModalRowIdx, 'serial_numbers', list);
                  }}
                  className="w-full px-3 py-2 rounded-[7px] bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6] resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    handleUpdateLine(batchModalRowIdx, 'batch_number', '');
                    handleUpdateLine(batchModalRowIdx, 'mfg_date', '');
                    handleUpdateLine(batchModalRowIdx, 'expiry_date', '');
                    handleUpdateLine(batchModalRowIdx, 'serial_numbers', []);
                    setBatchModalRowIdx(null);
                  }}
                  className="px-3 py-1.5 rounded-[7px] border border-[#CBD5E1] text-[#334155] dark:text-slate-200 font-medium"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setBatchModalRowIdx(null)}
                  className="px-4 py-1.5 rounded-[7px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
