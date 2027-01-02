import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { InvoiceCopyPickerModal } from '../../components/print/InvoiceCopyPickerModal';
import { EWayBillModal } from '../../components/print/EWayBillModal';
import { usePrintStore } from '../../store/print.store';
import { dispatchPrint } from '../../services/print-dispatcher';
import { AlertCircle, ChevronDown, Info, Plus, Trash2, X } from 'lucide-react';
import { useSalesStore } from '../../store/sales.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { useTaxStore } from '../../store/tax.store';
import { useCompanyStore } from '../../store/company.store';
import { useInventoryStore } from '../../store/inventory.store';
import { useBankingStore } from '../../store/banking.store';
import { useAuthStore } from '../../store/auth.store';
import {
  DEFAULT_PARTY_RULES_KEY,
  getDefaultPartyForModule,
  getDefaultPartyModuleForDocType,
} from '../../utils/defaultParty';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { normalizeRole } from '../../utils/role-permissions';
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
import {
  getPreferredMsgChannel,
  renderTxnMessageTemplate,
  shouldAutoTriggerTxnMessage,
  type MessageTriggerKey,
} from '../../utils/messaging';
import { buildInvoiceAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import {
  CreateLineItemInput,
  CreateSalesTransactionInput,
  SalesTransaction,
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../types/transaction';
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
  resolvePaymentModePillId,
  scalePriceAndMrpForUnit,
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
  SaleEditFooterExtras,
  TABULAR_NUMS_STYLE,
  useDiscountAxisSplit,
} from '../billing/BillingWorkspacePrimitives';

interface SaleInvoiceFormViewProps {
  onClose: () => void;
  onSuccess?: (savedTxn?: SalesTransaction) => void;
  initialDocType?: number;
  editingTransaction?: SalesTransaction | null;
}

export type FormAttachment = BillingAttachmentItem;

interface DraftSaleInvoice {
  id: string;
  tabTitle: string;
  selectedPartyId: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerGstin: string;
  customerState: string;
  placeOfSupply: string;
  storeId: number;
  salesmanId: number | null;
  bankAccountId: number | null;
  voucherNumber: string;
  txnDate: string;
  dueDate: string;
  paymentTerms: string;
  paymentTypeId: number;
  reverseCharge: number;
  isCashSale: boolean;
  priceIncludesTax: boolean;
  lineItems: CreateLineItemInput[];
  discountDrivers: DiscountEditDriver[];
  shippingCharge: string;
  packagingCharge: string;
  billDiscountPercent: string;
  billDiscountAmount: string;
  autoRoundOff: boolean;
  amountReceived: string;
  isMarkedAsPaid: boolean;
  notes: string;
  terms: string;
  hasDescription: boolean;
  attachments: BillingAttachmentItem[];
}

const STANDARD_GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28];
const BASE_UNITS = ['NONE', 'PCS', 'BOX', 'KGS', 'LTR', 'MTR', 'PKT', 'SET', 'NOS', 'BAG', 'DZN'];

const createDefaultLine = (priceIncludesTax = true): CreateLineItemInput => ({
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
  mrp: 0,
});

export const SaleInvoiceFormView: React.FC<SaleInvoiceFormViewProps> = ({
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
  } = useSalesStore();

  const editingTxn = propEditingTxn ?? storeEditingTxn;

  const { parties, loadParties, openCreateModal: openPartyModal, lastCreatedParty } = usePartyStore();
  const { items, loadItems, openCreateModal: openItemModal, lastCreatedItem, isAddEditModalOpen: isItemModalOpen } = useItemStore();
  const { taxCodes, loadTaxCodes } = useTaxStore();
  const { activeCompany } = useCompanyStore();
  const { stores, loadStores } = useInventoryStore();
  const { accounts: bankAccounts, loadAccounts: loadBankAccounts } = useBankingStore();

  const docType = initialDocType || editorDocType || TXN_TYPE_SALE_INVOICE;

  // Refs for keyboard navigation pipeline & auto-linking newly created items/parties
  const partyInputRef = useRef<HTMLInputElement>(null);
  const gstinInputRef = useRef<HTMLInputElement>(null);
  const voucherNumberInputRef = useRef<HTMLInputElement>(null);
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
  const [showCopyPicker, setShowCopyPicker] = useState(false);
  const [showEwbModal, setShowEwbModal] = useState(false);
  const [ewayBillFeatureEnabled, setEwayBillFeatureEnabled] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [salesmen, setSalesmen] = useState<Array<{ salesman_id: number; name: string }>>([]);
  const [columnVisibility, setColumnVisibility] = useState<BillingColumnVisibility>({
    hsn: false,
    batch: false,
    expiry: false,
    serial: false,
  });
  const splitLeftPx = useDiscountAxisSplit(tableCardRef, priceColHeaderRef, [
    columnVisibility.hsn,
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
  const [undoDeleteState, setUndoDeleteState] = useState<{
    tabId: string;
    lines: CreateLineItemInput[];
    drivers: DiscountEditDriver[];
    index: number;
    label: string;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const clearUndoToast = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoDeleteState(null);
  }, []);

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

  const appSettings = useAppSettingsStore((s) => s.settings);
  const currentUserRole = useAuthStore((s) => s.currentUser?.role);
  const maskCounterCostProfit =
    normalizeRole(currentUserRole) === 'COUNTER_BILLER' &&
    appSettings.hide_cost_for_counter_staff !== '0';

  const showProfitHint = appSettings.txn_item_show_profit === '1' && !maskCounterCostProfit;
  const showSalesmanSelector = appSettings.txn_show_salesman !== '0';
  const mergeDuplicateItems = appSettings.txn_merge_duplicate_items === '1';
  const blockAdhocItems = appSettings.item_block_adhoc_creation === '1';
  const allowZeroValue = appSettings.txn_allow_zero_value !== '0';
  const negativeStockBehavior = (
    appSettings.item_negative_stock_behavior ||
    (appSettings.app_stop_negative_stock === '1' ? 'block' : 'warn')
  ) as 'allow' | 'warn' | 'block';

  const getSettingDefaults = () => {
    const s = useAppSettingsStore.getState().settings;
    const dueDays = Math.max(0, Number(s.txn_default_due_days || 0));
    const dueDt = new Date(Date.now() + dueDays * 86400000).toISOString().split('T')[0];
    const mode = s.txn_default_payment_mode || 'CREDIT';
    const paymentTypesSnap = useSalesStore.getState().paymentTypes;
    const paymentTypeId =
      mode === 'UPI'
        ? resolvePaymentModePillId('upi', paymentTypesSnap)
        : mode === 'BANK'
          ? resolvePaymentModePillId('bank', paymentTypesSnap)
          : resolvePaymentModePillId('cash', paymentTypesSnap);
    const defaultTerms =
      docType === TXN_TYPE_ESTIMATE
        ? s.txn_default_estimate_terms || s.txn_default_sale_terms || 'Thank you for your business!'
        : s.txn_default_sale_terms || 'Thank you for your business!';
    return {
      dueDate: dueDt,
      storeId: Number(s.app_default_warehouse_id || 1) || 1,
      paymentTypeId,
      isCashSale: false,
      autoRoundOff: s.txn_round_off !== '0',
      isMarkedAsPaid: false,
      terms: defaultTerms,
    };
  };

  const initialSettingDefaults = getSettingDefaults();
  const initialPlaceOfSupply = resolveBillPlaceOfSupply({
    defaultPlaceOfSupply: appSettings.default_place_of_supply,
    companyGstin: activeCompany?.gstin,
    companyState: activeCompany?.state,
    autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
  });

  // Multi-tab draft state (default pricing mode: Tax-Inclusive = true, Round Off = ON)
  const [drafts, setDrafts] = useState<DraftSaleInvoice[]>([
    {
      id: 'draft-1',
      tabTitle: 'New Sale',
      selectedPartyId: null,
      customerName: '',
      customerPhone: '',
      customerAddress: '',
      customerGstin: '',
      customerState: initialPlaceOfSupply,
      placeOfSupply: initialPlaceOfSupply,
      storeId: initialSettingDefaults.storeId,
      salesmanId: null,
      bankAccountId: 1,
      voucherNumber: '',
      txnDate: new Date().toISOString().split('T')[0],
      dueDate: initialSettingDefaults.dueDate,
      paymentTerms: 'Due On Receipt',
      paymentTypeId: initialSettingDefaults.paymentTypeId,
      reverseCharge: 0,
      isCashSale: initialSettingDefaults.isCashSale,
      priceIncludesTax: true,
      lineItems: [createDefaultLine(true)],
      discountDrivers: ['percent'],
      shippingCharge: '0',
      packagingCharge: '0',
      billDiscountPercent: '0',
      billDiscountAmount: '0',
      autoRoundOff: initialSettingDefaults.autoRoundOff,
      amountReceived: '0',
      isMarkedAsPaid: initialSettingDefaults.isMarkedAsPaid,
      notes: '',
      terms: initialSettingDefaults.terms,
      hasDescription: false,
      attachments: [],
    },
  ]);

  const [activeDraftId, setActiveDraftId] = useState<string>('draft-1');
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
    appSettings.currency_enable_sales !== '0' &&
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

  // Active Draft Reference
  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === activeDraftId) || drafts[0],
    [drafts, activeDraftId]
  );

  const updateActiveDraft = useCallback(
    (updater: (prev: DraftSaleInvoice) => DraftSaleInvoice) => {
      setDrafts((prev) => prev.map((d) => (d.id === activeDraftId ? updater(d) : d)));
    },
    [activeDraftId]
  );

  const handleCurrencyCodeChange = (nextCodeRaw: string) => {
    const nextCode = (nextCodeRaw || baseCurrencyMeta.code).toUpperCase();
    const prevRate = isForeignCurrency ? activeExchangeRate : 1;
    const nextCfg = activeFxCurrencies.find((c) => c.code.toUpperCase() === nextCode);
    const nextIsForeign = Boolean(nextCfg && nextCode !== baseCurrencyMeta.code.toUpperCase());
    const nextRate = nextIsForeign ? Math.max(0.0001, Number(nextCfg?.rateToInr || 1)) : 1;

    if (prevRate > 0 && nextRate > 0 && Math.abs(prevRate - nextRate) > 1e-6) {
      const factor = prevRate / nextRate;
      updateActiveDraft((prev) => {
        const nextReceivedNum = parseFloat(prev.amountReceived) || 0;
        const nextShipNum = parseFloat(prev.shippingCharge) || 0;
        const nextPackNum = parseFloat(prev.packagingCharge) || 0;
        const nextDiscNum = parseFloat(prev.billDiscountAmount) || 0;
        return {
          ...prev,
          lineItems: prev.lineItems.map((li) => ({
            ...li,
            priceperunit: li.priceperunit ? round2(li.priceperunit * factor) : 0,
            discount_amount: li.discount_amount ? round2(li.discount_amount * factor) : 0,
          })),
          shippingCharge: nextShipNum > 0 ? String(round2(nextShipNum * factor)) : prev.shippingCharge,
          packagingCharge: nextPackNum > 0 ? String(round2(nextPackNum * factor)) : prev.packagingCharge,
          billDiscountAmount: nextDiscNum > 0 ? String(round2(nextDiscNum * factor)) : prev.billDiscountAmount,
          amountReceived: nextReceivedNum > 0 ? String(round2(nextReceivedNum * factor)) : prev.amountReceived,
        };
      });
    }

    setSelectedCurrencyCode(nextCode);
    setExchangeRate(nextRate);
  };

  // Initial load (reuse cached Zustand stores; always fetch fresh voucher number on create)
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
    if (useTaxStore.getState().taxCodes.length === 0) loadTaxCodes();
    if (useSalesStore.getState().paymentTypes.length === 0) loadPaymentTypes();
    if (useInventoryStore.getState().stores.length === 0) loadStores();
    if (useBankingStore.getState().accounts.length === 0) void loadBankAccounts();
    window.api.listSalesmen?.().then((list) => {
      if (Array.isArray(list)) setSalesmen(list);
    });

    if (!editingTxn) {
      window.api.getNextVoucherNumber(docType).then((res) => {
        setDrafts((prev) =>
          prev.map((d, i) => (i === 0 && !d.voucherNumber ? { ...d, voucherNumber: res.refNumber } : d))
        );
      });
    }
  }, [docType, editingTxn, loadParties, loadItems, loadTaxCodes, loadPaymentTypes, loadStores, loadBankAccounts]);

  // Dismiss party dropdown cleanly on outside click
  useEffect(() => {
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (partyContainerRef.current && !partyContainerRef.current.contains(e.target as Node)) {
        setIsPartyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, []);

  // Hydrate original transaction values when editing (preserving saved tax inclusiveness!)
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
            mrp: li.mrp || 0,
            batch_number: li.batch_number || '',
            expiry_date: li.expiry_date || '',
          }))
        : [];

    const mappedLines = ensureTrailingBlankRow(mappedRawLines, () =>
      createDefaultLine(savedPriceIncludesTax)
    );
    const mappedDrivers: DiscountEditDriver[] = mappedLines.map((li) =>
      (li.discount_percent || 0) <= 0 && (li.discount_amount || 0) > 0 ? 'amount' : 'percent'
    );

    const resolvedPos = resolveBillPlaceOfSupply({
      partyGstin: editingTxn.customer_gstin,
      partyState: editingTxn.txn_place_of_supply,
      defaultPlaceOfSupply: appSettings.default_place_of_supply,
      companyGstin: activeCompany?.gstin,
      companyState: activeCompany?.state,
      autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
    });

    const cleanNotes = stripCurrencyTag(editingTxn.txn_notes || '');
    const isPaidFull = editingTxn.txn_balance_amount <= 0.009 && editingTxn.txn_cash_amount > 0;
    const editDraft: DraftSaleInvoice = {
      id: `edit-${editingTxn.txn_id}`,
      tabTitle: editingTxn.customer_name || editingTxn.txn_ref_number_char || 'Edit Sale',
      selectedPartyId: editingTxn.txn_name_id || null,
      customerName: editingTxn.customer_name || '',
      customerPhone: editingTxn.customer_phone || '',
      customerAddress: editingTxn.customer_address || '',
      customerGstin: editingTxn.customer_gstin || '',
      customerState: editingTxn.customer_state || resolvedPos,
      placeOfSupply: resolvedPos,
      storeId: editingTxn.store_id || 1,
      salesmanId: editingTxn.salesman_id ?? null,
      bankAccountId: editingTxn.bank_account_id ?? null,
      voucherNumber: editingTxn.txn_ref_number_char || '',
      txnDate: editingTxn.txn_date || new Date().toISOString().split('T')[0],
      dueDate: editingTxn.txn_due_date || editingTxn.txn_date || new Date().toISOString().split('T')[0],
      paymentTerms: 'Due On Receipt',
      paymentTypeId: editingTxn.txn_payment_type_id || 1,
      reverseCharge: editingTxn.txn_reverse_charge || 0,
      isCashSale: isPaidFull,
      priceIncludesTax: savedPriceIncludesTax,
      lineItems: mappedLines,
      discountDrivers: mappedDrivers,
      shippingCharge: '0',
      packagingCharge: '0',
      billDiscountPercent: String(editingTxn.txn_discount_percent || 0),
      billDiscountAmount: String(
        editingTxn.txn_discount_amount ? round2(editingTxn.txn_discount_amount / divisor) : 0
      ),
      autoRoundOff: inferSavedAutoRoundOff(
        editingTxn.txn_round_off_amount,
        editingTxn.txn_total_amount
      ),
      amountReceived: String(
        editingTxn.txn_cash_amount ? round2(editingTxn.txn_cash_amount / divisor) : 0
      ),
      isMarkedAsPaid: isPaidFull,
      notes: cleanNotes,
      terms: editingTxn.txn_terms || 'Thank you for your business!',
      hasDescription: Boolean(cleanNotes),
      attachments: [],
    };
    setDrafts([editDraft]);
    setActiveDraftId(editDraft.id);
    setPartySearchQuery(editingTxn.customer_name || '');
    setIsPartyDropdownOpen(false);
  }, [editingTxn, activeCompany?.state, activeCompany?.gstin, appSettings.default_place_of_supply, appSettings.auto_detect_state_from_gstin]);

  // Load saved sale invoice attachments when editing
  useEffect(() => {
    if (!editingTxn?.txn_id) return;
    let cancelled = false;
    void window.api
      ?.getSetting?.(`sale_invoice_attachments_${editingTxn.txn_id}`)
      .then((res) => {
        const raw = typeof res === 'string' ? res : (res as any)?.value;
        if (cancelled || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setDrafts((prev) =>
            prev.map((d) =>
              d.id === `edit-${editingTxn.txn_id}`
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

  // Clear undo toast timer on unmount
  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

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

  // Local filtered parties for keyboard Enter/arrow synchronization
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

  // Apply configured per-module Default Party (A-Z first party by default — never forced 'Cash Sale')
  const defaultPartyAppliedRef = useRef<boolean>(false);
  useEffect(() => {
    if (editingTxn || defaultPartyAppliedRef.current || parties.length === 0) return;
    defaultPartyAppliedRef.current = true;
    const defParty = getDefaultPartyForModule(
      getDefaultPartyModuleForDocType(docType),
      parties,
      appSettings[DEFAULT_PARTY_RULES_KEY]
    );
    if (!defParty) return;
    const pid = defParty.name_id || (defParty as any).id;
    const pos = resolveBillPlaceOfSupply({
      partyGstin: defParty.name_gstin_number,
      partyState: defParty.name_state,
      defaultPlaceOfSupply: appSettings.default_place_of_supply,
      companyGstin: activeCompany?.gstin,
      companyState: activeCompany?.state,
      autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
    });
    setPartySearchQuery(defParty.full_name);
    setDrafts((prev) =>
      prev.map((d, idx) =>
        idx === 0 && !d.selectedPartyId && !d.customerName
          ? {
              ...d,
              selectedPartyId: pid,
              customerName: defParty.full_name,
              customerPhone: defParty.phone_number || '',
              customerAddress: defParty.address || '',
              customerGstin: defParty.name_gstin_number || '',
              customerState: normalizeGstState(defParty.name_state, defParty.name_gstin_number) || pos,
              placeOfSupply: pos,
              tabTitle: defParty.full_name,
            }
          : d
      )
    );
  }, [editingTxn, parties, docType, appSettings, activeCompany?.gstin, activeCompany?.state]);

  const handleAddDraftTab = () => {
    const nextIdx = drafts.length + 1;
    const newId = `draft-${Date.now()}`;
    const d = getSettingDefaults();
    const defParty = getDefaultPartyForModule(
      getDefaultPartyModuleForDocType(docType),
      parties,
      appSettings[DEFAULT_PARTY_RULES_KEY]
    );
    const defPartyId = defParty ? defParty.name_id || (defParty as any).id : null;
    const pos = resolveBillPlaceOfSupply({
      partyGstin: defParty?.name_gstin_number,
      partyState: defParty?.name_state,
      defaultPlaceOfSupply: appSettings.default_place_of_supply,
      companyGstin: activeCompany?.gstin,
      companyState: activeCompany?.state,
      autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
    });
    window.api.getNextVoucherNumber(docType).then((res) => {
      const newDraft: DraftSaleInvoice = {
        id: newId,
        tabTitle: defParty?.full_name || `Sale #${nextIdx}`,
        selectedPartyId: defPartyId,
        customerName: defParty?.full_name || '',
        customerPhone: defParty?.phone_number || '',
        customerAddress: defParty?.address || '',
        customerGstin: defParty?.name_gstin_number || '',
        customerState: normalizeGstState(defParty?.name_state, defParty?.name_gstin_number) || pos,
        placeOfSupply: pos,
        storeId: d.storeId || stores.find((s) => s.is_default)?.store_id || stores[0]?.store_id || 1,
        salesmanId: null,
        bankAccountId: 1,
        voucherNumber: res.refNumber,
        txnDate: new Date().toISOString().split('T')[0],
        dueDate: d.dueDate,
        paymentTerms: 'Due On Receipt',
        paymentTypeId: d.paymentTypeId,
        reverseCharge: 0,
        isCashSale: d.isCashSale,
        priceIncludesTax: true,
        lineItems: [createDefaultLine(true)],
        discountDrivers: ['percent'],
        shippingCharge: '0',
        packagingCharge: '0',
        billDiscountPercent: '0',
        billDiscountAmount: '0',
        autoRoundOff: d.autoRoundOff,
        amountReceived: '0',
        isMarkedAsPaid: d.isMarkedAsPaid,
        notes: '',
        terms: d.terms,
        hasDescription: false,
        attachments: [],
      };
      setDrafts((prev) => [...prev, newDraft]);
      setActiveDraftId(newId);
      setPartySearchQuery(defParty?.full_name || '');
      clearUndoToast();
    });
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
        handleSelectParty(lastCreatedParty);
      }
    }
  }, [lastCreatedParty]);

  const isDraftDirty = (draft: DraftSaleInvoice) =>
    draft.lineItems.some((li) => !isLineRowEmpty(li)) ||
    draft.attachments.length > 0 ||
    draft.notes.trim().length > 0 ||
    (parseFloat(draft.amountReceived) || 0) > 0;

  const closeDraftTabImmediately = (idToClose: string) => {
    const idx = drafts.findIndex((d) => d.id === idToClose);
    const nextDrafts = drafts.filter((d) => d.id !== idToClose);
    setDrafts(nextDrafts);
    if (activeDraftId === idToClose && nextDrafts.length > 0) {
      const nextActive = nextDrafts[Math.max(0, idx - 1)] || nextDrafts[0];
      setActiveDraftId(nextActive.id);
      setPartySearchQuery(nextActive.customerName);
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

  const handleSelectParty = (party: Party | null) => {
    if (!party) {
      updateActiveDraft((prev) => ({
        ...prev,
        selectedPartyId: null,
        customerName: '',
        customerPhone: '',
        customerAddress: '',
        customerGstin: '',
        tabTitle: `Sale #${drafts.findIndex((d) => d.id === activeDraftId) + 1 || 1}`,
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
      customerName: party.full_name,
      customerPhone: party.phone_number || '',
      customerAddress: party.address || '',
      customerGstin: party.name_gstin_number || '',
      customerState: normalizeGstState(party.name_state, party.name_gstin_number) || pos,
      placeOfSupply: pos,
      tabTitle: party.full_name.length > 22 ? `${party.full_name.slice(0, 20)}…` : party.full_name,
    }));
    setPartySearchQuery(party.full_name);
    setIsPartyDropdownOpen(false);

    setTimeout(() => {
      if (shouldAutoFocusItems) {
        itemInputRefs.current[0]?.focus();
        setActiveItemDropdownIdx(0);
      } else {
        phoneInputRef.current?.focus();
      }
    }, 50);
  };

  const handleSelectInlineItem = (idx: number, item: Item) => {
    const taxObj = taxCodes.find((t) => t.tax_code_id === (item.item_tax_id || 1));
    const rate = taxObj ? taxObj.tax_rate : item.tax_rate || 0;
    const itemId = item.item_id || item.id;

    let mergedRowIdx: number | null = null;
    updateActiveDraft((prev) => {
      const updated = [...prev.lineItems];
      const drivers = [...prev.discountDrivers];
      const baseUnitPrice = item.item_sale_unit_price || item.item_mrp || 0;
      const convertedUnitPrice =
        isForeignCurrency && activeExchangeRate > 0
          ? round2(baseUnitPrice / activeExchangeRate)
          : baseUnitPrice;
      const incomingMrp = item.item_mrp || 0;
      if (mergeDuplicateItems && itemId) {
        // Keep separate lines when MRP or unit price differs (multi-MRP / batch support)
        const dupIdx = updated.findIndex(
          (row, rIdx) =>
            rIdx !== idx &&
            row.item_id &&
            row.item_id === itemId &&
            Math.abs((row.mrp || 0) - incomingMrp) < 0.001 &&
            Math.abs((row.priceperunit || 0) - convertedUnitPrice) < 0.001
        );
        if (dupIdx >= 0) {
          mergedRowIdx = dupIdx;
          const nextQty = (updated[dupIdx].quantity || 0) + (updated[idx].quantity || 1);
          const dDriver = drivers[dupIdx] || 'percent';
          const synced =
            dDriver === 'amount'
              ? syncDiscountFromAmount(nextQty, updated[dupIdx].priceperunit || 0, updated[dupIdx].discount_amount || 0)
              : syncDiscountFromPercent(nextQty, updated[dupIdx].priceperunit || 0, updated[dupIdx].discount_percent || 0);
          updated[dupIdx] = {
            ...updated[dupIdx],
            quantity: nextQty,
            discount_percent: synced.discountPercent,
            discount_amount: synced.discountAmount,
          };
          updated[idx] = createDefaultLine(prev.priceIncludesTax);
          drivers[idx] = 'percent';
          return {
            ...prev,
            lineItems: ensureTrailingBlankRow(updated, () => createDefaultLine(prev.priceIncludesTax)),
            discountDrivers: drivers,
          };
        }
      }
      const existingQty = updated[idx]?.quantity || 1;
      updated[idx] = {
        ...updated[idx],
        item_name: item.item_name,
        item_id: itemId,
        hsn_sac_code: item.item_hsn_sac_code || '',
        priceperunit: convertedUnitPrice,
        mrp: incomingMrp,
        quantity: existingQty > 0 ? existingQty : 1,
        tax_rate: rate,
        lineitem_tax_id: item.item_tax_id || 1,
        lineitem_tax_type: prev.priceIncludesTax ? 2 : 1,
        unit_name: item.base_unit_short_name || item.base_unit_name || 'PCS',
        conversion_rate: 1,
      };
      drivers[idx] = 'percent';

      const nextLines = ensureTrailingBlankRow(updated, () => createDefaultLine(prev.priceIncludesTax));
      while (drivers.length < nextLines.length) drivers.push('percent');
      return {
        ...prev,
        lineItems: nextLines,
        discountDrivers: drivers,
      };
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
      const targetFocusIdx = mergedRowIdx !== null ? mergedRowIdx : idx;
      const qtyInput = qtyInputRefs.current[targetFocusIdx];
      if (qtyInput) {
        qtyInput.focus();
        qtyInput.select();
      }
    }, 40);
  };

  const handlePromptCreateNewItem = (idx: number, name: string) => {
    setActiveItemDropdownIdx(null);
    if (blockAdhocItems) {
      setFormError(
        `Item "${name || 'new'}" is not in catalog and ad-hoc item creation during billing is disabled in Settings.`
      );
      return;
    }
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
    activeDraft.customerGstin
  );
  const isUtgst = isUtgstSupply(companyState, activeDraft.placeOfSupply, activeDraft.customerGstin);

  // Unified GST / Inclusive Tax / Free Qty / Discount / Settlement Calculation
  const calculationResult = useMemo(() => {
    const additionalCharges = [];
    const numShipping = parseFloat(activeDraft.shippingCharge) || 0;
    const numPackaging = parseFloat(activeDraft.packagingCharge) || 0;
    if (numShipping > 0) {
      additionalCharges.push({ name: 'Shipping / Freight', baseAmount: numShipping, taxRatePercent: 0 });
    }
    if (numPackaging > 0) {
      additionalCharges.push({ name: 'Packaging & Handling', baseAmount: numPackaging, taxRatePercent: 0 });
    }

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
      additionalCharges,
      billDiscountPercent: parseFloat(activeDraft.billDiscountPercent) || 0,
      billDiscountAmount: parseFloat(activeDraft.billDiscountAmount) || 0,
      priceIncludesTax: activeDraft.priceIncludesTax,
      autoRoundOff: activeDraft.autoRoundOff,
      enteredPaidAmount: parseFloat(activeDraft.amountReceived) || 0,
      isMarkedAsPaid: activeDraft.isMarkedAsPaid,
      isInterState,
      isUtgst,
    });
  }, [
    activeDraft.lineItems,
    activeDraft.discountDrivers,
    activeDraft.shippingCharge,
    activeDraft.packagingCharge,
    activeDraft.billDiscountPercent,
    activeDraft.billDiscountAmount,
    activeDraft.autoRoundOff,
    activeDraft.amountReceived,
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

  // Credit Limit warning if selected party exceeds configured limit
  const creditLimitWarning = useMemo(() => {
    if (!selectedPartyObj || !selectedPartyObj.credit_limit_enabled) return null;
    const limit = Number(selectedPartyObj.credit_limit || 0);
    if (limit <= 0) return null;
    const projected = (selectedPartyObj.amount || 0) + calculationResult.balanceDue;
    if (projected > limit + 0.01) {
      return `Credit limit ${activeCurrencySymbol}${limit.toLocaleString(baseCurrencyMeta.locale)} exceeded (Projected: ${activeCurrencySymbol}${projected.toLocaleString(baseCurrencyMeta.locale, { minimumFractionDigits: 2 })})`;
    }
    return null;
  }, [selectedPartyObj, calculationResult.balanceDue, activeCurrencySymbol, baseCurrencyMeta.locale]);

  const gstinInvalidWarning =
    activeDraft.customerGstin.trim().length > 0 && !isValidGstin(activeDraft.customerGstin);

  // Sync top Credit / Cash toggle cleanly with settlement state
  const handleToggleCreditCash = (toCash: boolean) => {
    updateActiveDraft((prev) => ({
      ...prev,
      isCashSale: toCash,
      isMarkedAsPaid: toCash,
      amountReceived: toCash ? calculationResult.finalTotal.toFixed(2) : '0',
    }));
  };

  // Keyboard shortcuts (F2 Party, F4 Item, F8 Received, Ctrl+S Save, Ctrl+P Save & Print, Ctrl+W Close)
  useEffect(() => {
    const onFormKeyDown = (e: KeyboardEvent) => {
      if (isItemModalOpen || showCloseConfirm || showCopyPicker || showEwbModal || previewAttachment) {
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
    const totalOptions = filteredPartiesLocal.length;
    if (totalOptions === 0) {
      if (e.key === 'Escape') setIsPartyDropdownOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isPartyDropdownOpen) setIsPartyDropdownOpen(true);
      setPartyHighlightIdx((prev) => Math.min(totalOptions - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isPartyDropdownOpen) setIsPartyDropdownOpen(true);
      setPartyHighlightIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      if (isPartyDropdownOpen) {
        e.preventDefault();
        const picked = filteredPartiesLocal[partyHighlightIdx];
        if (picked) handleSelectParty(picked);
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

  // Smooth cashier keyboard pipeline: Qty -> Free -> Price -> Disc % -> Next Row Item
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
          ? ensureTrailingBlankRow(updated, () => createDefaultLine(prev.priceIncludesTax))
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
      lineItems: [...prev.lineItems, createDefaultLine(prev.priceIncludesTax)],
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
      () => createDefaultLine(activeDraft.priceIncludesTax)
    );

    updateActiveDraft((prev) => {
      const shifted = removeLineAndShiftDrivers(
        prev.lineItems,
        prev.discountDrivers,
        index,
        null,
        () => createDefaultLine(prev.priceIncludesTax)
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
      lineItems: [createDefaultLine(prev.priceIncludesTax)],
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
          () => createDefaultLine(d.priceIncludesTax)
        );
        if (!restored) return d;
        return { ...d, lineItems: restored.lineItems, discountDrivers: restored.discountDrivers };
      })
    );
  };

  // Share builders and handlers
  const buildShareSummary = (overrideRefNum?: string) => {
    const compName = activeCompany?.name || 'Our Company';
    const refNum = overrideRefNum || activeDraft.voucherNumber || 'Draft';
    const tplKey = docType === TXN_TYPE_ESTIMATE ? 'msg_tpl_estimate' : 'msg_tpl_sale';
    if (appSettings[tplKey] && appSettings[tplKey].trim()) {
      return renderTxnMessageTemplate(
        tplKey,
        {
          partyName: activeDraft.customerName || 'Customer',
          invoiceNo: refNum,
          date: activeDraft.txnDate,
          amount: calculationResult.finalTotal,
          balanceDue: calculationResult.balanceDue,
          companyName: compName,
        },
        appSettings
      );
    }
    const lines = activeDraft.lineItems
      .filter((l) => l.item_name)
      .map(
        (l) =>
          `• ${l.item_name} x ${formatQty(l.quantity, { settings: appSettings })} = ${getActiveCurrencySymbol()}${((l.priceperunit || 0) * (l.quantity || 1)).toFixed(2)}`
      )
      .join('\n');

    return `*INVOICE: ${refNum}*
From: ${compName}
Date: ${activeDraft.txnDate}
Customer: ${activeDraft.customerName}
${lines ? `\nItems:\n${lines}\n` : ''}
Total Amount: ${getActiveCurrencySymbol()}${calculationResult.finalTotal.toFixed(2)}
Balance Due: ${getActiveCurrencySymbol()}${calculationResult.balanceDue.toFixed(2)}

Thank you for your business!`;
  };

  const handleShareWhatsApp = (overrideRefNum?: string) => {
    setShowShareMenu(false);
    const refNum = overrideRefNum || activeDraft.voucherNumber || 'Draft';
    const msg = buildShareSummary(refNum);
    const shareDocType =
      docType === TXN_TYPE_ESTIMATE
        ? 'ESTIMATE'
        : docType === TXN_TYPE_PROFORMA_INVOICE
          ? 'PROFORMA'
          : docType === TXN_TYPE_SALE_ORDER
            ? 'SALE_ORDER'
            : docType === TXN_TYPE_DELIVERY_CHALLAN
              ? 'DELIVERY_CHALLAN'
              : docType === TXN_TYPE_SALE_RETURN
                ? 'CREDIT_NOTE'
                : 'SALE_INVOICE';

    useWhatsAppShareStore.getState().openWhatsAppShare({
      documentType: shareDocType,
      title: `Share Invoice ${refNum}`,
      refNumber: refNum,
      date: activeDraft.txnDate,
      amount: calculationResult.finalTotal,
      balanceDue: calculationResult.balanceDue,
      defaultPartyName: activeDraft.customerName || 'Customer',
      defaultPhone: activeDraft.customerPhone || '',
      defaultMessage: msg,
      pdfHtmlBuilder: () =>
        buildInvoiceAttachmentHtml({
          transaction: {
            txn_ref_number_char: refNum,
            txn_date: activeDraft.txnDate,
            party_name: activeDraft.customerName || 'Customer',
            party_phone: activeDraft.customerPhone || '',
            party_gstin: activeDraft.customerGstin || '',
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
      includeUpiQrOption: true,
      upiAmount: calculationResult.balanceDue > 0 ? calculationResult.balanceDue : calculationResult.finalTotal,
    });
  };

  const handleShareEmail = (overrideRefNum?: string) => {
    setShowShareMenu(false);
    const compName = activeCompany?.name || 'Our Company';
    const refNum = overrideRefNum || activeDraft.voucherNumber || 'Draft-Invoice';
    const selectedParty = activeDraft.selectedPartyId
      ? parties.find((p) => p.name_id === activeDraft.selectedPartyId)
      : undefined;
    const label =
      docType === TXN_TYPE_ESTIMATE
        ? 'Estimate / Quotation'
        : docType === TXN_TYPE_PROFORMA_INVOICE
          ? 'Proforma Invoice'
          : docType === TXN_TYPE_SALE_ORDER
            ? 'Sale Order'
            : docType === TXN_TYPE_DELIVERY_CHALLAN
              ? 'Delivery Challan'
              : docType === TXN_TYPE_SALE_RETURN
                ? 'Credit Note'
                : 'Tax Invoice';

    void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
      invoiceNumber: refNum,
      docLabel: label,
      companyName: compName,
      invoiceDate: activeDraft.txnDate,
      totalAmount: calculationResult.finalTotal,
      balanceDue: calculationResult.balanceDue,
      partyId: activeDraft.selectedPartyId,
      customerName: activeDraft.customerName || selectedParty?.full_name || 'Customer',
      defaultEmail: selectedParty?.email || '',
      pdfFileName: refNum,
      paperSize: 'A4',
      pdfHtmlBuilder: () =>
        buildInvoiceAttachmentHtml({
          transaction: {
            txn_ref_number_char: refNum,
            txn_date: activeDraft.txnDate,
            party_name: activeDraft.customerName || 'Walk-in Customer',
            party_phone: activeDraft.customerPhone,
            party_gstin: activeDraft.customerGstin,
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
    const cleanPhone = (activeDraft.customerPhone || '').replace(/[^0-9]/g, '');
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
      txn_ref_number_char: activeDraft.voucherNumber || 'DRAFT',
      txn_type: docType,
      customer_name: activeDraft.customerName || 'Walk-in',
      customer_phone: activeDraft.customerPhone,
      customer_address: activeDraft.customerAddress,
      customer_gstin: activeDraft.customerGstin,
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
      !activeDraft.isCashSale &&
      calculationResult.balanceDue > 0.009 &&
      !activeDraft.selectedPartyId &&
      !activeDraft.customerName.trim()
    ) {
      setFormError('Please select a Customer for a Credit bill.');
      partyInputRef.current?.focus();
      setIsPartyDropdownOpen(true);
      return;
    }

    if (!allowZeroValue && calculationResult.finalTotal <= 0) {
      setFormError('Zero-value invoices are blocked in Settings -> Transaction.');
      return;
    }

    const effectiveDocType = editingTxn ? editingTxn.txn_type : docType;

    // Duplicate active Invoice No. pre-commit guard
    if (activeDraft.voucherNumber.trim()) {
      try {
        const dupRes = await window.api?.checkDuplicateSalesInvoiceNumber?.(
          activeDraft.voucherNumber.trim(),
          effectiveDocType,
          editingTxn?.txn_id
        );
        if (dupRes?.isDuplicate) {
          setFormError(
            `Duplicate Invoice No: "${activeDraft.voucherNumber.trim()}" already exists. Please use a unique number.`
          );
          voucherNumberInputRef.current?.focus();
          voucherNumberInputRef.current?.select();
          return;
        }
      } catch {
        // Non-fatal fallback; repo enforces uniqueness
      }
    }
    if (
      (effectiveDocType === TXN_TYPE_SALE_INVOICE || effectiveDocType === TXN_TYPE_DELIVERY_CHALLAN) &&
      negativeStockBehavior !== 'allow'
    ) {
      const requestedByItem = new Map<number, number>();
      for (const { li } of validEntries) {
        if (li.item_id) {
          requestedByItem.set(
            li.item_id,
            (requestedByItem.get(li.item_id) || 0) + (li.quantity || 0) + (li.lineitem_free_quantity || 0)
          );
        }
      }
      const shortages: string[] = [];
      for (const [itemId, reqQty] of requestedByItem.entries()) {
        const catalogItem = items.find((it) => (it.item_id || it.id) === itemId);
        if (catalogItem && catalogItem.item_type !== 2 && reqQty > (catalogItem.item_stock_quantity || 0)) {
          shortages.push(`${catalogItem.item_name} (Stock: ${catalogItem.item_stock_quantity}, Req: ${reqQty})`);
        }
      }
      if (shortages.length > 0) {
        if (negativeStockBehavior === 'block') {
          setFormError(`Insufficient stock (blocked by Settings): ${shortages.join(', ')}`);
          return;
        }
        const proceed = window.confirm(
          `Negative stock warning for:\n${shortages.join('\n')}\n\nProceed with saving anyway?`
        );
        if (!proceed) return;
      }
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const fxFactor = isForeignCurrency ? activeExchangeRate : 1;
      const baseFinalTotal = isForeignCurrency
        ? round2(calculationResult.finalTotal * fxFactor)
        : calculationResult.finalTotal;
      const settlement = computeSettlementState(
        calculationResult.finalTotal,
        activeDraft.amountReceived,
        activeDraft.isMarkedAsPaid
      );
      const baseReceivedAmount = activeDraft.isMarkedAsPaid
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
      }));

      const payload: CreateSalesTransactionInput = {
        txn_type: editingTxn ? editingTxn.txn_type : docType,
        txn_sub_type: 1,
        txn_ref_number_char: activeDraft.voucherNumber || undefined,
        txn_name_id: activeDraft.selectedPartyId,
        customer_name: activeDraft.customerName || 'Walk-in',
        customer_phone: activeDraft.customerPhone,
        customer_address: activeDraft.customerAddress,
        customer_gstin: activeDraft.customerGstin.trim().toUpperCase(),
        customer_state: activeDraft.placeOfSupply,
        txn_date: activeDraft.txnDate,
        txn_due_date: activeDraft.dueDate,
        txn_place_of_supply: activeDraft.placeOfSupply,
        txn_reverse_charge: activeDraft.reverseCharge,
        txn_payment_type_id: activeDraft.paymentTypeId,
        bank_account_id: activeDraft.bankAccountId || null,
        amount_received: baseReceivedAmount,
        bill_discount_percent: parseFloat(activeDraft.billDiscountPercent) || 0,
        bill_discount_amount: round2((parseFloat(activeDraft.billDiscountAmount) || 0) * fxFactor),
        auto_round_off: isForeignCurrency ? false : activeDraft.autoRoundOff,
        additional_charges: [],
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
        store_id: activeDraft.storeId || 1,
        salesman_id: activeDraft.salesmanId || null,
        txn_currency_code: isForeignCurrency && selectedFxConfig ? selectedFxConfig.code : '',
        txn_exchange_rate: isForeignCurrency ? fxFactor : 1,
        txn_foreign_total: isForeignCurrency ? round2(calculationResult.finalTotal) : 0,
        line_items: convertedLines,
      };

      const savedTxn = editingTxn
        ? await updateTransaction(editingTxn.txn_id, payload)
        : await createTransaction(payload);

      if (savedTxn) {
        try {
          const atts = (activeDraft.attachments || []).slice(0, 8).map((att) => ({
            ...att,
            persisted: true,
          }));
          if (atts.length > 0) {
            await window.api?.setSetting?.(
              `sale_invoice_attachments_${savedTxn.txn_id}`,
              JSON.stringify(atts)
            );
          } else if (editingTxn?.txn_id) {
            await window.api?.setSetting?.(`sale_invoice_attachments_${savedTxn.txn_id}`, '');
          }
        } catch {
          // Non-fatal attachment persistence fallback
        }
        const savedRef = savedTxn.txn_ref_number_char || activeDraft.voucherNumber || 'Voucher';
        const autoPrint = !editingTxn && Boolean(usePrintStore.getState().config.autoPrintOnSave);
        if (andPrint || autoPrint) {
          if (andPrint) {
            openPrintModal(savedTxn);
          } else {
            void dispatchPrint({
              module: 'sale',
              kind: 'sale',
              title: savedRef,
              data: { transaction: savedTxn },
            });
          }
        } else if (!editingTxn) {
          const triggerKey: MessageTriggerKey | null =
            docType === TXN_TYPE_SALE_INVOICE
              ? 'msg_trigger_sale_invoice'
              : docType === TXN_TYPE_SALE_ORDER || docType === TXN_TYPE_ESTIMATE
                ? 'msg_trigger_sale_order'
                : docType === TXN_TYPE_DELIVERY_CHALLAN
                  ? 'msg_trigger_challan'
                  : null;
          if (triggerKey && shouldAutoTriggerTxnMessage(triggerKey, appSettings)) {
            if (getPreferredMsgChannel(appSettings) === 'email') handleShareEmail(savedRef);
            else handleShareWhatsApp(savedRef);
          }
        }
        if (onSuccess) onSuccess(savedTxn);
        onClose();
      } else {
        setFormError(useSalesStore.getState().error || 'Failed to save transaction.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const formHeading =
    docType === TXN_TYPE_ESTIMATE
      ? 'Estimate'
      : docType === TXN_TYPE_PROFORMA_INVOICE
        ? 'Proforma Invoice'
        : docType === TXN_TYPE_SALE_ORDER
          ? 'Sale Order'
          : docType === TXN_TYPE_DELIVERY_CHALLAN
            ? 'Delivery Challan'
            : docType === TXN_TYPE_SALE_RETURN
              ? 'Credit Note'
              : 'Sale';

  const summaryTitle =
    docType === TXN_TYPE_ESTIMATE ? 'Estimate Summary' : 'Invoice Summary';

  const closeModalTitle = `Close ${formHeading}`;
  const partyBal = selectedPartyObj ? Number(selectedPartyObj.amount || 0) : null;
  const showOptionalMetaCols =
    columnVisibility.hsn || columnVisibility.batch || columnVisibility.expiry || columnVisibility.serial;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F4F6FA] dark:bg-slate-950 flex flex-col overflow-y-auto"
      style={BILLING_FONT_STYLE}
    >
      {/* 1. Compact Window Tab Bar (h-42px) */}
      <BillingTabBar
        tabs={drafts.map((d) => ({ id: d.id, title: d.tabTitle || 'New Sale' }))}
        activeTabId={activeDraftId}
        onSelectTab={(id) => {
          setActiveDraftId(id);
          const picked = drafts.find((d) => d.id === id);
          if (picked) setPartySearchQuery(picked.customerName);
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
        isRightModeActive={activeDraft.isCashSale}
        leftModeLabel="Credit"
        rightModeLabel="Cash"
        onToggleMode={handleToggleCreditCash}
        columnVisibility={columnVisibility}
        onChangeColumnVisibility={setColumnVisibility}
        extraLeftSlot={
          <CurrencySelectorPill
            scope="sales"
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

        {/* Row 1: Customer Details + Invoice Details (locked to Price/Unit | DISCOUNT axis!) */}
        <div
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,60.5%)_minmax(0,1fr)] gap-3 items-stretch"
          style={splitGridStyle}
        >
          {/* Customer Details Card */}
          <div className="min-w-0 h-full bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
                Customer Details
              </h2>
              {creditLimitWarning && (
                <span className="px-2 py-0.5 rounded-[6px] bg-[#FFFBEB] border border-[#FDE68A] text-[11px] font-semibold text-[#D97706]">
                  {creditLimitWarning}
                </span>
              )}
            </div>

            {/* Row 1: Customer | GSTIN | Phone | Balance */}
            <div className="grid grid-cols-12 gap-3 items-start">
              <div ref={partyContainerRef} className="col-span-12 sm:col-span-4 relative">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Customer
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
                        customerName: e.target.value,
                        selectedPartyId: e.target.value.trim() ? prev.selectedPartyId : null,
                      }));
                      setIsPartyDropdownOpen(true);
                    }}
                    onFocus={() => setIsPartyDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setIsPartyDropdownOpen(false), 180)}
                    onKeyDown={handlePartyKeyDown}
                    placeholder="Search customer..."
                    className="billing-bare-input w-full bg-transparent text-[13px] font-semibold text-[#0F172A] dark:text-white border-0 outline-none shadow-none ring-0 focus:border-0 focus:outline-none focus:ring-0 focus:shadow-none focus-visible:outline-none focus-visible:ring-0 placeholder:font-normal placeholder:text-[#94A3B8]"
                    style={{ outline: 'none', boxShadow: 'none' }}
                  />
                  {activeDraft.selectedPartyId ? (
                    <button
                      type="button"
                      onClick={() => handleSelectParty(null)}
                      aria-label="Clear customer"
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
                  value={activeDraft.customerGstin}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      customerGstin: e.target.value.toUpperCase(),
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
                  value={activeDraft.customerPhone}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, customerPhone: e.target.value }))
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
                      })} (Rec.)`}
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
                  value={activeDraft.customerAddress}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, customerAddress: e.target.value }))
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
                    normalizeGstState(activeDraft.customerState || activeDraft.placeOfSupply, activeDraft.customerGstin) ||
                    initialPlaceOfSupply
                  }
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      customerState: e.target.value,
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

          {/* Invoice Details Card (starts at exact Price/Unit | DISCOUNT axis!) */}
          <div className="min-w-0 h-full bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col gap-3">
            <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
              Invoice Details
            </h2>

            {/* Row 1: Inv No | Date | Due Date */}
            <div className="grid grid-cols-3 gap-2.5 items-start">
              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Inv No
                </label>
                <input
                  ref={voucherNumberInputRef}
                  type="text"
                  value={activeDraft.voucherNumber}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, voucherNumber: e.target.value }))
                  }
                  className="bgs-input-curved w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 xl:px-2.5 text-[13px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900 outline-none tabular-nums"
                  style={TABULAR_NUMS_STYLE}
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Date
                </label>
                <CalendarDatePicker
                  value={activeDraft.txnDate}
                  onChange={(d) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      txnDate: d,
                      dueDate: computeDueDateFromTerms(d, prev.paymentTerms),
                    }))
                  }
                  variant="form"
                  className="h-[34px] rounded-[7px] border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[12.5px] px-2 xl:px-2.5"
                  title="Select Invoice Date"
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
                    normalizeGstState(activeDraft.placeOfSupply, activeDraft.customerGstin) ||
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
                  value={activeDraft.storeId || 1}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      storeId: Number(e.target.value) || 1,
                    }))
                  }
                  className="w-full h-[34px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 xl:px-2.5 text-[12.5px] font-semibold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900"
                >
                  {stores.length === 0 ? (
                    <option value={1}>Main Warehouse</option>
                  ) : (
                    stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name}
                      </option>
                    ))
                  )}
                </ModernSelect>
              </div>
            </div>

            {showSalesmanSelector && salesmen.length > 0 && (
              <div className="flex items-center justify-end gap-2 pt-0.5">
                <span className="text-[11px] font-medium text-[#64748B]">Salesman</span>
                <ModernSelect
                  value={activeDraft.salesmanId || ''}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({
                      ...prev,
                      salesmanId: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-40 h-[30px] rounded-[7px] border border-[#E2E8F0] dark:border-slate-700 px-2 text-[12px] font-medium text-[#0F172A] dark:text-white bg-white dark:bg-slate-900"
                >
                  <option value="">None / Direct</option>
                  {salesmen.map((sm) => (
                    <option key={sm.salesman_id} value={sm.salesman_id}>
                      {sm.name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: 10-Column Item Entry Table Card (overflow-visible MANDATORY so dropdown never clips!) */}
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
                {/* Grouped Header Row */}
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
                  {columnVisibility.batch && (
                    <th rowSpan={2} className="w-[88px] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700">
                      Batch
                    </th>
                  )}
                  {columnVisibility.expiry && (
                    <th rowSpan={2} className="w-[96px] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700">
                      Expiry
                    </th>
                  )}
                  {columnVisibility.serial && (
                    <th rowSpan={2} className="w-[100px] px-2 py-2 text-center border-r border-[#D5E0EE] dark:border-slate-700">
                      Serial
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
                        Free Qty tracks promotional stock deducted from inventory (₹0 taxable value).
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
                {/* Sub-Headers Row */}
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
                            mode="sale"
                            highlightedIndex={itemHighlightIdx}
                            onHoverIndex={setItemHighlightIdx}
                            onSelectItem={(selected) => handleSelectInlineItem(idx, selected)}
                            onCreateNewItem={(prefillName) => handlePromptCreateNewItem(idx, prefillName)}
                            rightBoundaryRef={priceColHeaderRef}
                            allowFlipUp={false}
                          />
                        )}

                        {!isBlank && ((li.mrp || 0) > 0 || (showProfitHint && li.item_id)) && (
                          <div className="flex flex-wrap items-center gap-1.5 pb-1 text-[10px] leading-tight tabular-nums relative">
                            {(li.mrp || 0) > 0 && mrpInfo.priceExceedsMrp ? (
                              <span
                                title={`Unit price (${activeCurrencySymbol}${(li.priceperunit || 0).toFixed(2)}) exceeds printed MRP (${activeCurrencySymbol}${(li.mrp || 0).toFixed(2)})`}
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] font-semibold"
                              >
                                Price &gt; MRP
                              </span>
                            ) : (li.mrp || 0) > 0 ? (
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
                                title="Click to set Unit Price from Discount % on MRP"
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-slate-800 text-[#475569] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:border-[#3B82F6] hover:text-[#2563EB] transition-colors font-medium"
                              >
                                {mrpInfo.diffPercent !== null && mrpInfo.diffPercent > 0
                                  ? `${+mrpInfo.diffPercent.toFixed(1)}% off MRP`
                                  : '% off MRP'}
                              </button>
                            ) : null}

                            {mrpDiscPopoverIdx === idx && (li.mrp || 0) > 0 && (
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

                            {showProfitHint && catalogItem && (() => {
                              const margin = (li.priceperunit || 0) - (catalogItem.item_purchase_unit_price || 0);
                              return (
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-semibold tabular-nums ${
                                    margin > 0.0001
                                      ? 'bg-[#E6F6EC] dark:bg-emerald-950/50 text-[#15803D] dark:text-emerald-300'
                                      : margin < -0.0001
                                        ? 'bg-[#FEF2F2] dark:bg-rose-950/50 text-[#DC2626] dark:text-rose-300'
                                        : 'bg-[#F1F5F9] dark:bg-slate-800 text-[#475569] dark:text-slate-300 font-medium'
                                  }`}
                                >
                                  Margin: {margin > 0 ? '+' : ''}
                                  {activeCurrencySymbol}
                                  {margin.toFixed(2)}/unit
                                </span>
                              );
                            })()}
                          </div>
                        )}
                      </td>

                      {/* Optional Columns */}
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
                      {columnVisibility.batch && (
                        <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                          <input
                            type="text"
                            value={li.batch_number || ''}
                            onChange={(e) => handleUpdateLine(idx, 'batch_number', e.target.value)}
                            placeholder="Batch"
                            className="billing-bare-input w-full h-[36px] bg-transparent text-[12px] text-center text-[#334155] dark:text-slate-200 outline-none"
                          />
                        </td>
                      )}
                      {columnVisibility.expiry && (
                        <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                          <input
                            type="date"
                            value={li.expiry_date || ''}
                            onChange={(e) => handleUpdateLine(idx, 'expiry_date', e.target.value)}
                            className="billing-bare-input w-full h-[36px] bg-transparent text-[11px] text-center text-[#334155] dark:text-slate-200 outline-none"
                          />
                        </td>
                      )}
                      {columnVisibility.serial && (
                        <td className="bgs-input-square px-1.5 border-r border-[#E2E8F0] dark:border-slate-800">
                          <input
                            type="text"
                            value={(li.serial_numbers || []).join(', ')}
                            onChange={(e) =>
                              handleUpdateLine(
                                idx,
                                'serial_numbers',
                                e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean)
                              )
                            }
                            placeholder="SN..."
                            className="billing-bare-input w-full h-[36px] bg-transparent text-[11.5px] text-center text-[#334155] dark:text-slate-200 outline-none"
                          />
                        </td>
                      )}

                      {/* 3. MRP (EDITABLE per bill line — never mutates catalog item_mrp!) */}
                      <td
                        data-warning={mrpInfo.priceExceedsMrp ? 'true' : undefined}
                        title={
                          mrpInfo.priceExceedsMrp
                            ? `Warning: Unit Price exceeds MRP (${activeCurrencySymbol}${(li.mrp || 0).toFixed(2)})`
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

                      {/* 7a. DISCOUNT % (bi-directional) */}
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

                      {/* 7b. DISCOUNT AMOUNT (bi-directional) */}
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

          {showOptionalMetaCols && (
            <div className="px-4 py-1.5 bg-[#F8FAFC] dark:bg-slate-800/40 border-t border-[#E2E8F0] dark:border-slate-800 text-[11px] text-[#64748B]">
              Optional columns active. Toggle them anytime via the column gear in the header bar.
            </div>
          )}
        </div>

        {/* Row 3: Payments & Attachments + Invoice Summary (locked to Price/Unit | DISCOUNT axis!) */}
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
              settlementLabel="Received"
              isMarkedAsPaid={activeDraft.isMarkedAsPaid}
              onToggleMarkedAsPaid={(checked) => {
                updateActiveDraft((prev) => ({
                  ...prev,
                  isMarkedAsPaid: checked,
                  isCashSale: checked,
                  amountReceived: checked ? calculationResult.finalTotal.toFixed(2) : '0',
                }));
              }}
              enteredAmountText={activeDraft.amountReceived}
              settlementInputRef={settlementInputRef}
              onChangeEnteredAmount={(val) => {
                const parsed = parseFloat(val) || 0;
                const total = calculationResult.finalTotal;
                const isExactFull = total > 0 && Math.abs(parsed - total) <= 0.009;
                const isCovered = total > 0 && parsed >= total - 0.009;
                updateActiveDraft((prev) => ({
                  ...prev,
                  amountReceived: val,
                  isMarkedAsPaid: isExactFull,
                  isCashSale: isCovered,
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
        onShareWhatsApp={() => handleShareWhatsApp()}
        onShareEmail={() => handleShareEmail()}
        onShareSMS={handleShareSMS}
        onCopySummary={handleCopySummary}
        copiedSummary={copiedSummary}
        onSave={() => void handleSubmit(false)}
        onSaveAndPrint={() => void handleSubmit(true)}
        isSubmitting={isSubmitting}
        isEditing={Boolean(editingTxn)}
        extraButtons={
          editingTxn && Number(editingTxn.txn_type) === 1 ? (
            <SaleEditFooterExtras
              onOpenCopies={() => setShowCopyPicker(true)}
              showEwb={ewayBillFeatureEnabled}
              onOpenEwb={() => setShowEwbModal(true)}
            />
          ) : undefined
        }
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

      {editingTxn && Number(editingTxn.txn_type) === 1 && (
        <>
          <InvoiceCopyPickerModal
            isOpen={showCopyPicker}
            transaction={editingTxn}
            onClose={() => setShowCopyPicker(false)}
          />
          <EWayBillModal
            isOpen={showEwbModal}
            transaction={editingTxn}
            onClose={() => setShowEwbModal(false)}
          />
        </>
      )}
    </div>
  );
};
