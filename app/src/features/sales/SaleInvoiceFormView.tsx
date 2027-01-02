import React, { useState, useEffect, useMemo, useRef } from 'react';
import { HighlightMatch } from '../../components/search/HighlightMatch';
import { InvoiceCopyPickerModal } from '../../components/print/InvoiceCopyPickerModal';
import { EWayBillModal } from '../../components/print/EWayBillModal';
import { usePrintStore } from '../../store/print.store';
import { dispatchPrint } from '../../services/print-dispatcher';
import {
  Plus,
  Trash2,
  Calendar,
  AlertCircle,
  X,
  CreditCard,
  Printer,
  Save,
  Truck,
  Share2,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Calculator,
  ChevronDown,
  ArrowUpRight,
  ArrowDownLeft,
  Check,
  MessageSquare,
  Mail,
  Smartphone,
  Copy,
} from 'lucide-react';
import { useSalesStore } from '../../store/sales.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { useTaxStore } from '../../store/tax.store';
import { useCompanyStore } from '../../store/company.store';
import { useInventoryStore } from '../../store/inventory.store';
import { useUIStore } from '../../store/ui.store';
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
  formatAmountInMeta,
  formatQty,
  getActiveCurrenciesList,
  getBaseCurrencyMeta,
  stripCurrencyTag,
  getActiveCurrencySymbol,
} from '../../utils/currency';
import { getPreferredMsgChannel, renderTxnMessageTemplate, shouldAutoTriggerTxnMessage, type MessageTriggerKey } from '../../utils/messaging';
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
import {
  calculateInvoice,
  isInterStateGstSupply,
  LineItemInput,
  round2,
} from '../../utils/gst-calculator';
import { Item } from '../../types/item';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { ItemSearchDropdown, filterItemsForDropdown, findExactBarcodeMatch, resolveBarcodeEnter } from '../../components/common/ItemSearchDropdown';
import {
  CloseVoucherConfirmModal,
  shouldConfirmVoucherClose,
} from '../../components/common/CloseVoucherConfirmModal';
import { ModernSelect } from '../../components/common/ModernSelect';

interface SaleInvoiceFormViewProps {
  onClose: () => void;
  onSuccess?: (savedTxn?: SalesTransaction) => void;
  initialDocType?: number;
  editingTransaction?: SalesTransaction | null;
}

export interface FormAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl?: string;
}

interface DraftSaleInvoice {
  id: string;
  tabTitle: string;
  selectedPartyId: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerGstin: string;
  placeOfSupply: string;
  storeId: number;
  salesmanId: number | null;
  voucherNumber: string;
  txnDate: string;
  dueDate: string;
  paymentTerms: string;
  paymentTypeId: number;
  reverseCharge: number;
  isCashSale: boolean;
  priceIncludesTax: boolean;
  lineItems: CreateLineItemInput[];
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
  hasTerms: boolean;
  attachments?: FormAttachment[];
}

const createDefaultLine = (): CreateLineItemInput => ({
  item_name: '',
  quantity: 1,
  lineitem_free_quantity: 0,
  priceperunit: 0,
  discount_percent: 0,
  discount_amount: 0,
  tax_rate: 0,
  lineitem_tax_id: 1,
  lineitem_tax_type: 1, // 1 = Exclusive (Without Tax), 2 = Inclusive (With Tax)
  cess_percent: 0,
  cess_per_unit: 0,
  hsn_sac_code: '',
  unit_name: 'NONE',
  lineitem_unit_id: 1,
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
  const { items, loadItems, openCreateModal: openItemModal, lastCreatedItem } = useItemStore();
  const { taxCodes, loadTaxCodes } = useTaxStore();
  const { activeCompany } = useCompanyStore();
  const { stores, loadStores } = useInventoryStore();
  const { setCurrentRoute } = useUIStore();

  const docType = initialDocType || editorDocType || TXN_TYPE_SALE_INVOICE;

  // Refs for keyboard navigation pipeline & auto-linking newly created items/parties
  const partyInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const itemInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const qtyInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const priceInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const pendingItemRowRef = useRef<number | null>(null);
  const pendingPartySelectRef = useRef<boolean>(false);
  const handledCreatedItemRef = useRef<Item | null>(lastCreatedItem);
  const handledCreatedPartyRef = useRef<Party | null>(lastCreatedParty);

  const [showShareMenu, setShowShareMenu] = useState(false);
  const [showCopyPicker, setShowCopyPicker] = useState(false);
  const [showEwbModal, setShowEwbModal] = useState(false);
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
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [salesmen, setSalesmen] = useState<Array<{ salesman_id: number; name: string }>>([]);
  const appSettings = useAppSettingsStore((s) => s.settings);
  const currentUserRole = useAuthStore((s) => s.currentUser?.role);
  const maskCounterCostProfit =
    normalizeRole(currentUserRole) === 'COUNTER_BILLER' &&
    appSettings.hide_cost_for_counter_staff !== '0';

  const showFreeQty = appSettings.txn_item_free_qty !== '0';
  const showDiscountCols = appSettings.txn_show_discount_column !== '0';
  const showMrpHint = appSettings.txn_show_mrp_column === '1';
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
    const paymentTypeId = mode === 'UPI' ? 4 : mode === 'BANK' ? 3 : 1;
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
      hasTerms: false,
    };
  };

  const initialSettingDefaults = getSettingDefaults();

  // Multi-tab draft state
  const [drafts, setDrafts] = useState<DraftSaleInvoice[]>([
    {
      id: 'draft-1',
      tabTitle: 'Sale #1',
      selectedPartyId: null,
      customerName: '',
      customerPhone: '',
      customerAddress: '',
      customerGstin: '',
      placeOfSupply: resolveBillPlaceOfSupply({
        defaultPlaceOfSupply: appSettings.default_place_of_supply,
        companyGstin: activeCompany?.gstin,
        companyState: activeCompany?.state,
        autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
      }),
      storeId: initialSettingDefaults.storeId,
      salesmanId: null,
      voucherNumber: '',
      txnDate: new Date().toISOString().split('T')[0],
      dueDate: initialSettingDefaults.dueDate,
      paymentTerms: 'Due On Receipt',
      paymentTypeId: initialSettingDefaults.paymentTypeId,
      reverseCharge: 0,
      isCashSale: initialSettingDefaults.isCashSale,
      priceIncludesTax: false,
      lineItems: [createDefaultLine(), createDefaultLine(), createDefaultLine(), createDefaultLine()],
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
      hasTerms: initialSettingDefaults.hasTerms,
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
  const partyDropdownRefs = useRef<(HTMLDivElement | null)[]>([]);
  const partyContainerRef = useRef<HTMLDivElement>(null);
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
    const code = (
      String(editingTxn?.txn_currency_code || '').trim().toUpperCase() ||
      extractCurrencyCodeFromNote(editingTxn?.txn_notes) ||
      baseCode
    );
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
      activeFxCurrencies.find(
        (c) => c.code.toUpperCase() === selectedCurrencyCode.toUpperCase()
      ),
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
    [activeCurrencySymbol, baseCurrencyMeta.decimals, baseCurrencyMeta.locale, isForeignCurrency, selectedFxConfig?.decimals]
  );

  // Active Draft Reference
  const activeDraft = useMemo(() => {
    return drafts.find((d) => d.id === activeDraftId) || drafts[0];
  }, [drafts, activeDraftId]);

  // Update active draft helper
  const updateActiveDraft = (updater: (prev: DraftSaleInvoice) => DraftSaleInvoice) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === activeDraftId ? updater(d) : d))
    );
  };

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

  // Initial load (reuse already-cached Zustand reference lists; always fetch next voucher number fresh)
  useEffect(() => {
    if (usePartyStore.getState().parties.length === 0) {
      loadParties();
    }
    const itemState = useItemStore.getState();
    const hasItemFilter = Boolean(
      itemState.filter.search || itemState.filter.category_id || itemState.filter.low_stock
    );
    if (hasItemFilter) {
      itemState.setFilter({ search: '', category_id: 0, low_stock: false });
    } else if (itemState.items.length === 0) {
      loadItems();
    }
    if (useTaxStore.getState().taxCodes.length === 0) {
      loadTaxCodes();
    }
    if (useSalesStore.getState().paymentTypes.length === 0) {
      loadPaymentTypes();
    }
    if (useInventoryStore.getState().stores.length === 0) {
      loadStores();
    }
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
  }, [docType, editingTxn, loadParties, loadItems, loadTaxCodes, loadPaymentTypes, loadStores]);

  // Dismiss party dropdown cleanly when clicking outside so customer never blocks free form navigation
  useEffect(() => {
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (partyContainerRef.current && !partyContainerRef.current.contains(e.target as Node)) {
        setIsPartyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, []);

  // Hydrate original transaction values when editing an existing sale bill/order/estimate
  useEffect(() => {
    if (!editingTxn) return;
    const settingsSnap = useAppSettingsStore.getState().settings;
    const baseCode = getBaseCurrencyMeta(settingsSnap).code.toUpperCase();
    const tagMeta = extractCurrencyTagMeta(editingTxn.txn_notes);
    const savedCode = (
      String(editingTxn.txn_currency_code || '').trim().toUpperCase() ||
      tagMeta.code ||
      baseCode
    );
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

    const mappedLines: CreateLineItemInput[] =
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
            unit_name: li.unit_name || 'NONE',
            lineitem_unit_id: li.lineitem_unit_id || 1,
            conversion_rate: li.conversion_rate || 1,
            mrp: li.mrp || 0,
          }))
        : [createDefaultLine()];

    const cleanNotes = stripCurrencyTag(editingTxn.txn_notes || '');
    const isPaidFull = editingTxn.txn_balance_amount <= 0.001 && editingTxn.txn_cash_amount > 0;
    const editDraft: DraftSaleInvoice = {
      id: `edit-${editingTxn.txn_id}`,
      tabTitle: editingTxn.txn_ref_number_char || 'Edit Bill',
      selectedPartyId: editingTxn.txn_name_id || null,
      customerName: editingTxn.customer_name || '',
      customerPhone: editingTxn.customer_phone || '',
      customerAddress: editingTxn.customer_address || '',
      customerGstin: editingTxn.customer_gstin || '',
      placeOfSupply: resolveBillPlaceOfSupply({
        partyGstin: editingTxn.customer_gstin,
        partyState: editingTxn.txn_place_of_supply,
        defaultPlaceOfSupply: appSettings.default_place_of_supply,
        companyGstin: activeCompany?.gstin,
        companyState: activeCompany?.state,
        autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
      }),
      storeId: editingTxn.store_id || 1,
      salesmanId: editingTxn.salesman_id ?? null,
      voucherNumber: editingTxn.txn_ref_number_char || '',
      txnDate: editingTxn.txn_date || new Date().toISOString().split('T')[0],
      dueDate: editingTxn.txn_due_date || editingTxn.txn_date || new Date().toISOString().split('T')[0],
      paymentTerms: 'Due On Receipt',
      paymentTypeId: editingTxn.txn_payment_type_id || 1,
      reverseCharge: editingTxn.txn_reverse_charge || 0,
      isCashSale: isPaidFull,
      priceIncludesTax: false,
      lineItems: mappedLines,
      shippingCharge: '0',
      packagingCharge: '0',
      billDiscountPercent: String(editingTxn.txn_discount_percent || 0),
      billDiscountAmount: String(
        editingTxn.txn_discount_amount ? round2(editingTxn.txn_discount_amount / divisor) : 0
      ),
      autoRoundOff: true,
      amountReceived: String(
        editingTxn.txn_cash_amount ? round2(editingTxn.txn_cash_amount / divisor) : 0
      ),
      isMarkedAsPaid: isPaidFull,
      notes: cleanNotes,
      terms: editingTxn.txn_terms || 'Thank you for your business!',
      hasDescription: Boolean(cleanNotes),
      hasTerms: Boolean(editingTxn.txn_terms),
      attachments: [],
    };
    setDrafts([editDraft]);
    setActiveDraftId(editDraft.id);
    setIsPartyDropdownOpen(false);
  }, [editingTxn, activeCompany?.state]);

  // Read autoFocusItemsAfterParty setting (default true)
  const shouldAutoFocusItems = useMemo(() => {
    if (appSettings.autoFocusItemsAfterParty !== undefined) {
      return appSettings.autoFocusItemsAfterParty !== '0' && appSettings.autoFocusItemsAfterParty !== 'false';
    }
    const val = localStorage.getItem('setting_autoFocusItemsAfterParty');
    return val !== '0' && val !== 'false';
  }, [appSettings.autoFocusItemsAfterParty]);

  // Selected party object for balance display
  const selectedPartyObj = useMemo(() => {
    if (!activeDraft.selectedPartyId) return null;
    return parties.find((p) => (p.name_id || (p as any).id) === activeDraft.selectedPartyId) || null;
  }, [parties, activeDraft.selectedPartyId]);

  // FTS5-backed party ranking (supports phone-tail, address, GSTIN & Top 20 recents on empty focus)
  const [ftsPartyIds, setFtsPartyIds] = useState<number[] | null>(null);
  const partySearchReqRef = useRef(0);
  useEffect(() => {
    if (!isPartyDropdownOpen && !partySearchQuery.trim()) return;
    const reqId = ++partySearchReqRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await window.api.searchParties({ query: partySearchQuery.trim(), limit: 30 });
        if (reqId !== partySearchReqRef.current) return;
        if (res?.success) {
          setFtsPartyIds((res.results || []).map((r) => r.id));
        }
      } catch {
        // non-fatal fallback to local filter below
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [partySearchQuery, isPartyDropdownOpen]);

  // Filtered parties list (FTS5 ranked when available, smart fallback otherwise)
  const filteredParties = useMemo(() => {
    const q = partySearchQuery.trim().toLowerCase();
    if (ftsPartyIds && ftsPartyIds.length > 0 && q) {
      const byId = new Map(parties.map((p) => [p.name_id || (p as any).id, p]));
      const ranked = ftsPartyIds.map((id) => byId.get(id)).filter(Boolean) as typeof parties;
      if (ranked.length > 0) return ranked;
    }
    if (!q) return parties.slice(0, 20);
    return parties
      .filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          (p.phone_number && p.phone_number.includes(q)) ||
          (p.name_gstin_number && p.name_gstin_number.toLowerCase().includes(q)) ||
          (p.address && p.address.toLowerCase().includes(q))
      )
      .slice(0, 30);
  }, [parties, partySearchQuery, ftsPartyIds]);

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
              placeOfSupply: resolveBillPlaceOfSupply({
                partyGstin: defParty.name_gstin_number,
                partyState: defParty.name_state,
                defaultPlaceOfSupply: appSettings.default_place_of_supply,
                companyGstin: activeCompany?.gstin,
                companyState: activeCompany?.state,
                autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
              }),
              tabTitle: defParty.full_name,
            }
          : d
      )
    );
  }, [editingTxn, parties, docType, appSettings]);

  // Add new draft tab
  const handleAddDraftTab = () => {
    const nextIdx = drafts.length + 1;
    const newId = `draft-${Date.now()}`;
    const d = getSettingDefaults();
    const defParty = getDefaultPartyForModule(
      getDefaultPartyModuleForDocType(docType),
      parties,
      appSettings[DEFAULT_PARTY_RULES_KEY]
    );
    const defPartyId = defParty ? (defParty.name_id || (defParty as any).id) : null;
    window.api.getNextVoucherNumber(docType).then((res) => {
      const newDraft: DraftSaleInvoice = {
        id: newId,
        tabTitle: defParty?.full_name || `Sale #${nextIdx}`,
        selectedPartyId: defPartyId,
        customerName: defParty?.full_name || '',
        customerPhone: defParty?.phone_number || '',
        customerAddress: defParty?.address || '',
        customerGstin: defParty?.name_gstin_number || '',
        placeOfSupply: resolveBillPlaceOfSupply({
          partyGstin: defParty?.name_gstin_number,
          partyState: defParty?.name_state,
          defaultPlaceOfSupply: appSettings.default_place_of_supply,
          companyGstin: activeCompany?.gstin,
          companyState: activeCompany?.state,
          autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
        }),
        storeId: d.storeId || stores.find((s) => s.is_default)?.store_id || stores[0]?.store_id || 1,
        salesmanId: null,
        voucherNumber: res.refNumber,
        txnDate: new Date().toISOString().split('T')[0],
        dueDate: d.dueDate,
        paymentTerms: 'Due On Receipt',
        paymentTypeId: d.paymentTypeId,
        reverseCharge: 0,
        isCashSale: d.isCashSale,
        priceIncludesTax: false,
        lineItems: [createDefaultLine(), createDefaultLine(), createDefaultLine(), createDefaultLine()],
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
        hasTerms: d.hasTerms,
        attachments: [],
      };
      setDrafts((prev) => [...prev, newDraft]);
      setActiveDraftId(newId);
    });
  };

  // Auto-fill newly created item into the pending line item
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

  // Auto-fill newly created party immediately after saving
  useEffect(() => {
    if (lastCreatedParty && lastCreatedParty !== handledCreatedPartyRef.current) {
      handledCreatedPartyRef.current = lastCreatedParty;
      if (pendingPartySelectRef.current) {
        pendingPartySelectRef.current = false;
        handleSelectParty(lastCreatedParty);
      }
    }
  }, [lastCreatedParty]);

  const requestCloseForm = () => {
    if (shouldConfirmVoucherClose()) {
      setShowCloseConfirm(true);
    } else {
      onClose();
    }
  };

  // Close draft tab (if last tab, prompt or close page and return to previous route)
  const handleCloseDraftTab = (idToClose: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (drafts.length <= 1) {
      requestCloseForm();
      return;
    }

    const idx = drafts.findIndex((d) => d.id === idToClose);
    const nextDrafts = drafts.filter((d) => d.id !== idToClose);
    setDrafts(nextDrafts);
    if (activeDraftId === idToClose) {
      const nextActive = nextDrafts[Math.max(0, idx - 1)] || nextDrafts[0];
      setActiveDraftId(nextActive.id);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const dataUrl = evt.target?.result as string;
        updateActiveDraft((prev) => ({
          ...prev,
          attachments: [
            ...(prev.attachments || []),
            {
              id: `img-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              name: file.name,
              type: file.type || 'image',
              size: file.size,
              dataUrl,
            },
          ],
        }));
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleDocUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const dataUrl = evt.target?.result as string;
        updateActiveDraft((prev) => ({
          ...prev,
          attachments: [
            ...(prev.attachments || []),
            {
              id: `doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              name: file.name,
              type: file.type || 'document',
              size: file.size,
              dataUrl,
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
      attachments: (prev.attachments || []).filter((a) => a.id !== attId),
    }));
  };

  // Party selection handler with auto-focus pipeline (Step 4 / Point B)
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
    updateActiveDraft((prev) => ({
      ...prev,
      selectedPartyId: partyId,
      customerName: party.full_name,
      customerPhone: party.phone_number || '',
      customerAddress: party.address || '',
      customerGstin: party.name_gstin_number || '',
      placeOfSupply: resolveBillPlaceOfSupply({
        partyGstin: party.name_gstin_number,
        partyState: party.name_state,
        defaultPlaceOfSupply: appSettings.default_place_of_supply,
        companyGstin: activeCompany?.gstin,
        companyState: activeCompany?.state,
        autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
      }),
      tabTitle: party.full_name.length > 14 ? `${party.full_name.slice(0, 12)}...` : party.full_name,
    }));
    setPartySearchQuery(party.full_name);
    setIsPartyDropdownOpen(false);

    // Auto-focus flow based on setting
    setTimeout(() => {
      if (shouldAutoFocusItems) {
        // Jump directly to Item 0
        itemInputRefs.current[0]?.focus();
        setActiveItemDropdownIdx(0);
      } else {
        // Fallback to phone number
        phoneInputRef.current?.focus();
      }
    }, 50);
  };

  // Inline item selection with auto-focus pipeline (Step 4 / Point C)
  const handleSelectInlineItem = (idx: number, item: Item) => {
    const taxObj = taxCodes.find((t) => t.tax_code_id === (item.item_tax_id || 1));
    const rate = taxObj ? taxObj.tax_rate : 0;
    const itemId = item.item_id || item.id;

    let mergedRowIdx: number | null = null;
    updateActiveDraft((prev) => {
      const updated = [...prev.lineItems];
      if (mergeDuplicateItems) {
        const dupIdx = updated.findIndex(
          (row, rIdx) => rIdx !== idx && row.item_id && row.item_id === itemId,
        );
        if (dupIdx >= 0) {
          mergedRowIdx = dupIdx;
          updated[dupIdx] = {
            ...updated[dupIdx],
            quantity: (updated[dupIdx].quantity || 0) + (updated[idx].quantity || 1),
          };
          updated[idx] = createDefaultLine();
          return { ...prev, lineItems: updated };
        }
      }
      const baseUnitPrice = item.item_sale_unit_price || item.item_mrp || 0;
      const convertedUnitPrice =
        isForeignCurrency && activeExchangeRate > 0
          ? round2(baseUnitPrice / activeExchangeRate)
          : baseUnitPrice;
      updated[idx] = {
        ...updated[idx],
        item_name: item.item_name,
        item_id: itemId,
        hsn_sac_code: item.item_hsn_sac_code || '',
        priceperunit: convertedUnitPrice,
        mrp: item.item_mrp || 0,
        tax_rate: rate,
        lineitem_tax_id: item.item_tax_id || 1,
        lineitem_tax_type: prev.priceIncludesTax ? 2 : 1,
        unit_name: item.base_unit_name || 'NONE',
      };

      // Auto ensure blank row below if selecting into last row
      if (idx === updated.length - 1) {
        updated.push(createDefaultLine());
      }

      return { ...prev, lineItems: updated };
    });

    setActiveItemDropdownIdx(null);

    // Auto-focus QTY input and select text
    setTimeout(() => {
      const targetFocusIdx = mergedRowIdx !== null ? mergedRowIdx : idx;
      const qtyInput = qtyInputRefs.current[targetFocusIdx];
      if (qtyInput) {
        qtyInput.focus();
        qtyInput.select();
      }
    }, 50);
  };

  // Open create new item modal pre-filled with typed name
  const handlePromptCreateNewItem = (idx: number, name: string) => {
    setActiveItemDropdownIdx(null);
    if (blockAdhocItems) {
      setFormError(
        `Item "${name || 'new'}" is not in catalog and ad-hoc item creation during billing is disabled in Settings.`,
      );
      return;
    }
    pendingItemRowRef.current = idx;
    openItemModal({ item_name: name });
  };

  // Keyboard navigation on ITEM (ArrowUp / ArrowDown / Enter / Escape)
  const activeRowItemQuery =
    activeItemDropdownIdx !== null ? activeDraft.lineItems[activeItemDropdownIdx]?.item_name || '' : '';

  useEffect(() => {
    setItemHighlightIdx(0);
    hasItemArrowNavRef.current = false;
  }, [activeItemDropdownIdx, activeRowItemQuery]);

  useEffect(() => {
    setPartyHighlightIdx(partySearchQuery.trim() && filteredParties.length > 0 ? 1 : 0);
  }, [partySearchQuery, isPartyDropdownOpen, filteredParties.length]);

  useEffect(() => {
    if (isPartyDropdownOpen) {
      partyDropdownRefs.current[partyHighlightIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [partyHighlightIdx, isPartyDropdownOpen]);

  // Form-level keyboard shortcuts (Ctrl+S, Ctrl+P, Ctrl+W)
  useEffect(() => {
    const onFormKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 's') {
          e.preventDefault();
          handleSubmit(false);
        } else if (k === 'p') {
          e.preventDefault();
          handleSubmit(true);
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
    const totalOptions = filteredParties.length;
    if (totalOptions === 0) {
      if (e.key === 'Escape') setIsPartyDropdownOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isPartyDropdownOpen) setIsPartyDropdownOpen(true);
      setPartyHighlightIdx((prev) => (prev + 1) % totalOptions);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isPartyDropdownOpen) setIsPartyDropdownOpen(true);
      setPartyHighlightIdx((prev) => (prev - 1 + totalOptions) % totalOptions);
    } else if (e.key === 'Enter') {
      if (isPartyDropdownOpen) {
        e.preventDefault();
        const picked = filteredParties[partyHighlightIdx];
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
        setItemHighlightIdx((prev) => (prev + 1) % matching.length);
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
        setItemHighlightIdx((prev) => (prev - 1 + matching.length) % matching.length);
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

      // 0ms barcode-scanner exact item_code match bypass (never waits for debounce)
      const exactBarcode = findExactBarcodeMatch(items, currentName);
      if (exactBarcode) {
        handleSelectInlineItem(idx, exactBarcode);
        return;
      }

      // Check for exact item match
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

      // Item not in catalog -> Prompt to create new item
      handlePromptCreateNewItem(idx, currentName);
    } else if (e.key === 'Escape') {
      setActiveItemDropdownIdx(null);
    }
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
      .map((l) => `• ${l.item_name} x ${formatQty(l.quantity, { settings: appSettings })} = ${getActiveCurrencySymbol()}${((l.priceperunit || 0) * (l.quantity || 1)).toFixed(2)}`)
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
    const docTxnType = docType;
    const shareDocType =
      docTxnType === TXN_TYPE_ESTIMATE
        ? 'ESTIMATE'
        : docTxnType === TXN_TYPE_PROFORMA_INVOICE
          ? 'PROFORMA'
          : docTxnType === TXN_TYPE_SALE_ORDER
            ? 'SALE_ORDER'
            : docTxnType === TXN_TYPE_DELIVERY_CHALLAN
              ? 'DELIVERY_CHALLAN'
              : docTxnType === TXN_TYPE_SALE_RETURN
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
    const url = cleanPhone ? `sms:${cleanPhone}?body=${encodeURIComponent(msg)}` : `sms:?body=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  const handleCopySummary = () => {
    const msg = buildShareSummary();
    navigator.clipboard.writeText(msg);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  // Keyboard navigation on QTY (Enter -> Price)
  const handleQtyKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const priceInput = priceInputRefs.current[idx];
      if (priceInput) {
        priceInput.focus();
        priceInput.select();
      }
    }
  };

  // Keyboard navigation on Price (Enter -> Next Row Item)
  const handlePriceKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const nextIdx = idx + 1;
      updateActiveDraft((prev) => {
        if (nextIdx >= prev.lineItems.length) {
          return { ...prev, lineItems: [...prev.lineItems, createDefaultLine()] };
        }
        return prev;
      });

      setTimeout(() => {
        const nextItemInput = itemInputRefs.current[nextIdx];
        if (nextItemInput) {
          nextItemInput.focus();
          setActiveItemDropdownIdx(nextIdx);
        }
      }, 50);
    }
  };

  const companyState = resolveBillPlaceOfSupply({
    companyGstin: activeCompany?.gstin,
    companyState: activeCompany?.state,
    autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
  });
  const isInterState = isInterStateGstSupply(companyState, activeDraft.placeOfSupply, activeDraft.customerGstin);

  // Dynamic GST calculations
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

    const calcLines: LineItemInput[] = activeDraft.lineItems.map((li) => ({
      quantity: li.quantity,
      pricePerUnit: li.priceperunit,
      discountPercent: li.discount_percent,
      discountAmount: li.discount_amount,
      taxRatePercent: li.tax_rate || 0,
      taxType: activeDraft.priceIncludesTax ? 2 : 1,
      cessPercent: li.cess_percent,
      cessPerUnit: li.cess_per_unit,
      isInterState,
    }));

    const result = calculateInvoice({
      lineItems: calcLines,
      additionalCharges,
      billDiscountPercent: parseFloat(activeDraft.billDiscountPercent) || 0,
      billDiscountAmount: parseFloat(activeDraft.billDiscountAmount) || 0,
      autoRoundOff: activeDraft.autoRoundOff,
      amountReceived: activeDraft.isMarkedAsPaid ? 0 : parseFloat(activeDraft.amountReceived) || 0,
      isInterState,
    });

    if (activeDraft.isMarkedAsPaid) {
      result.amountReceived = result.finalTotal;
      result.balanceDue = 0;
    }

    return result;
  }, [
    activeDraft.lineItems,
    activeDraft.shippingCharge,
    activeDraft.packagingCharge,
    activeDraft.billDiscountPercent,
    activeDraft.billDiscountAmount,
    activeDraft.autoRoundOff,
    activeDraft.amountReceived,
    activeDraft.isMarkedAsPaid,
    activeDraft.priceIncludesTax,
    isInterState,
  ]);

  const handleUpdateLine = (index: number, field: keyof CreateLineItemInput, value: any) => {
    const updated = [...activeDraft.lineItems];
    updated[index] = { ...updated[index], [field]: value };
    updateActiveDraft((prev) => ({ ...prev, lineItems: updated }));
  };

  const handleAddLine = () => {
    updateActiveDraft((prev) => ({
      ...prev,
      lineItems: [...prev.lineItems, createDefaultLine()],
    }));
  };

  const handleRemoveLine = (index: number) => {
    if (activeDraft.lineItems.length <= 1) return;
    const updated = activeDraft.lineItems.filter((_, i) => i !== index);
    updateActiveDraft((prev) => ({ ...prev, lineItems: updated }));
  };

  const handleSubmit = async (andPrint = false) => {
    setFormError(null);

    const validLines = activeDraft.lineItems.filter(
      (li) => li.item_name.trim().length > 0 && li.quantity > 0
    );
    if (validLines.length === 0) {
      setFormError('Please enter at least one line item with valid description.');
      return;
    }

    if (!allowZeroValue && calculationResult.finalTotal <= 0) {
      setFormError('Zero-value invoices are blocked in Settings -> Transaction.');
      return;
    }

    const effectiveDocType = editingTxn ? editingTxn.txn_type : docType;
    if (
      (effectiveDocType === TXN_TYPE_SALE_INVOICE || effectiveDocType === TXN_TYPE_DELIVERY_CHALLAN) &&
      negativeStockBehavior !== 'allow'
    ) {
      const requestedByItem = new Map<number, number>();
      for (const li of validLines) {
        if (li.item_id) {
          requestedByItem.set(
            li.item_id,
            (requestedByItem.get(li.item_id) || 0) + (li.quantity || 0) + (li.lineitem_free_quantity || 0),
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
          `Negative stock warning for:\n${shortages.join('\n')}\n\nProceed with saving anyway?`,
        );
        if (!proceed) return;
      }
    }

    setIsSubmitting(true);

    const fxFactor = isForeignCurrency ? activeExchangeRate : 1;
    const baseFinalTotal = isForeignCurrency
      ? round2(calculationResult.finalTotal * fxFactor)
      : calculationResult.finalTotal;
    const baseReceivedAmount = activeDraft.isMarkedAsPaid
      ? baseFinalTotal
      : round2((parseFloat(activeDraft.amountReceived) || 0) * fxFactor);
    const convertedLines = validLines.map((li) => ({
      ...li,
      priceperunit: isForeignCurrency ? round2((li.priceperunit || 0) * fxFactor) : li.priceperunit,
      discount_amount: isForeignCurrency && li.discount_amount ? round2(li.discount_amount * fxFactor) : li.discount_amount,
    }));

    const payload: CreateSalesTransactionInput = {
      txn_type: editingTxn ? editingTxn.txn_type : docType,
      txn_sub_type: 1,
      txn_ref_number_char: activeDraft.voucherNumber || undefined,
      txn_name_id: activeDraft.selectedPartyId,
      customer_name: activeDraft.customerName || 'Walk-in',
      customer_phone: activeDraft.customerPhone,
      customer_address: activeDraft.customerAddress,
      customer_gstin: activeDraft.customerGstin,
      customer_state: activeDraft.placeOfSupply,
      txn_date: activeDraft.txnDate,
      txn_due_date: activeDraft.dueDate,
      txn_place_of_supply: activeDraft.placeOfSupply,
      txn_reverse_charge: activeDraft.reverseCharge,
      txn_payment_type_id: activeDraft.paymentTypeId,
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
    setIsSubmitting(false);

    if (savedTxn) {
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
          if (getPreferredMsgChannel(appSettings) === 'email') {
            handleShareEmail(savedRef);
          } else {
            handleShareWhatsApp(savedRef);
          }
        }
      }
      if (onSuccess) onSuccess(savedTxn);
      onClose();
    } else {
      setFormError(useSalesStore.getState().error || 'Failed to save transaction.');
    }
  };

  // Quantities and amounts for Total row
  const totalQty = useMemo(() => {
    return activeDraft.lineItems.reduce((acc, li) => acc + (Number(li.quantity) || 0), 0);
  }, [activeDraft.lineItems]);

  const totalFreeQty = useMemo(() => {
    return activeDraft.lineItems.reduce((acc, li) => acc + (Number(li.lineitem_free_quantity) || 0), 0);
  }, [activeDraft.lineItems]);

  const totalDiscount = useMemo(() => {
    return calculationResult.lines.reduce((acc, l) => acc + (l.discountAmount || 0), 0);
  }, [calculationResult.lines]);

  const totalTax = useMemo(() => {
    return calculationResult.totalTax;
  }, [calculationResult.totalTax]);

  const formHeading =
    docType === TXN_TYPE_ESTIMATE
      ? 'Estimate / Quotation'
      : docType === TXN_TYPE_PROFORMA_INVOICE
        ? 'Proforma Invoice'
        : docType === TXN_TYPE_SALE_ORDER
          ? 'Sale Order'
          : docType === TXN_TYPE_DELIVERY_CHALLAN
            ? 'Delivery Challan'
            : docType === TXN_TYPE_SALE_RETURN
              ? 'Sale Return / Credit Note'
              : 'Sale';

  const closeModalTitle = `Close ${formHeading.split(' /')[0]}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 flex flex-col overflow-y-auto select-none">
      {/* Top Draft Tab Bar */}
      <div className="h-12 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-5 shrink-0 sticky top-0 z-40 shadow-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {drafts.map((draft) => {
            const isActive = draft.id === activeDraftId;
            return (
              <div
                key={draft.id}
                onClick={() => setActiveDraftId(draft.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2 rounded-t-md border-t-2 text-sm font-semibold cursor-pointer transition-all ${
                  isActive
                    ? 'border-blue-600 bg-slate-50 dark:bg-slate-800 text-blue-600 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                <span>{draft.tabTitle || 'Sale Draft'}</span>
                <button
                  type="button"
                  onClick={(e) => handleCloseDraftTab(draft.id, e)}
                  className="p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded text-slate-400 hover:text-rose-500"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleAddDraftTab}
            title="Add Draft Tab"
            className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700 ml-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        {/* Right tools: Calculator, Close */}
        <div className="flex items-center gap-2.5 text-slate-500">
          <button
            type="button"
            onClick={() => setShowCalculator((prev) => !prev)}
            title="Quick Calculator"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-white transition-colors"
          >
            <Calculator className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={requestCloseForm}
            title="Close Form (Ctrl+W or Press Esc Twice)"
            className="p-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-500 hover:text-rose-600 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Workspace Canvas */}
      <div className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4 pb-24 min-w-0">
        {formError && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-xl flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Header Row: Title & Credit/Cash Toggle */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">{formHeading}</h1>

            {/* Segmented Credit / Cash Toggle */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 text-sm font-semibold shadow-2xs">
              <button
                type="button"
                onClick={() =>
                  updateActiveDraft((prev) => ({
                    ...prev,
                    isCashSale: false,
                    isMarkedAsPaid: false,
                    amountReceived: '0',
                  }))
                }
                className={`px-4 py-1 rounded-md transition-colors ${
                  !activeDraft.isCashSale
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Credit
              </button>
              <button
                type="button"
                onClick={() =>
                  updateActiveDraft((prev) => ({
                    ...prev,
                    isCashSale: true,
                    isMarkedAsPaid: true,
                    amountReceived: String(calculationResult.finalTotal),
                  }))
                }
                className={`px-4 py-1 rounded-md transition-colors ${
                  activeDraft.isCashSale
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Cash
              </button>
            </div>

            <CurrencySelectorPill
              scope="sales"
              selectedCode={selectedCurrencyCode}
              onChangeCode={handleCurrencyCodeChange}
              amountInBase={round2(calculationResult.finalTotal * activeExchangeRate)}
              exchangeRate={activeExchangeRate}
              onChangeExchangeRate={setExchangeRate}
            />
          </div>
        </div>

        {/* Symmetric Two-Column Metadata Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Left Card: Equal-Height Customer & Phone Inputs */}
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col justify-center gap-2.5">
            <div className="grid grid-cols-12 gap-3.5 items-stretch">
              {/* Customer Box (7 cols, uniform h-[66px]) */}
              <div ref={partyContainerRef} className="col-span-12 sm:col-span-7 relative">
                <div
                  onClick={() => {
                    setIsPartyDropdownOpen(true);
                    partyInputRef.current?.focus();
                  }}
                  className="h-[66px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-3.5 flex flex-col justify-center focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 transition-all cursor-text"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                      Customer
                    </label>
                    {activeDraft.selectedPartyId && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectParty(null);
                        }}
                        title="Clear customer"
                        className="text-xs text-slate-400 hover:text-rose-500 font-semibold"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <input
                      ref={partyInputRef}
                      type="text"
                      value={partySearchQuery || activeDraft.customerName}
                      onChange={(e) => {
                        setPartySearchQuery(e.target.value);
                        updateActiveDraft((prev) => ({ ...prev, customerName: e.target.value }));
                        setIsPartyDropdownOpen(true);
                      }}
                      onFocus={() => setIsPartyDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setIsPartyDropdownOpen(false), 180)}
                      onKeyDown={handlePartyKeyDown}
                      placeholder="Search customer..."
                      className="w-full bg-transparent text-sm text-slate-900 dark:text-white font-semibold outline-none placeholder:font-normal placeholder:text-slate-400"
                    />
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
                  </div>
                </div>

                {/* Floating Party Dropdown */}
                {isPartyDropdownOpen && (
                  <div
                    className="absolute left-0 top-full mt-1.5 w-full min-w-[340px] max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden text-sm divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in duration-100"
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    {/* Header: + Add Party link & Party Balance */}
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between font-semibold">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPartyDropdownOpen(false);
                          pendingPartySelectRef.current = true;
                          openPartyModal();
                        }}
                        className="text-blue-600 hover:text-blue-700 font-bold flex items-center gap-1.5 text-sm"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                        <span>Add Party</span>
                      </button>
                      <span className="text-slate-500 text-xs">Party Balance</span>
                    </div>

                    {/* Party Items List */}
                    <div className="max-h-60 overflow-y-auto">
                      {filteredParties.map((party, pIdx) => {
                        const bal = party.amount || 0;
                        const isPayable = bal < 0;
                        const highlighted = partyHighlightIdx === pIdx;
                        return (
                          <div
                            key={party.name_id || (party as any).id}
                            ref={(el) => {
                              partyDropdownRefs.current[pIdx] = el;
                            }}
                            onMouseEnter={() => setPartyHighlightIdx(pIdx)}
                            onClick={() => handleSelectParty(party)}
                            className={`px-3.5 py-2.5 cursor-pointer flex items-center justify-between transition-colors border-b border-slate-100 dark:border-slate-800/60 ${
                              highlighted
                                ? 'bg-blue-50 dark:bg-blue-900/40 text-slate-900 dark:text-white'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div>
                              <div className="font-semibold text-slate-800 dark:text-white">
                                <HighlightMatch text={party.full_name} query={partySearchQuery} />
                              </div>
                              {party.phone_number && (
                                <div className="text-xs text-slate-400 font-mono">
                                  <HighlightMatch text={party.phone_number} query={partySearchQuery} />
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 font-mono font-semibold">
                              <span
                                className={
                                  bal === 0
                                    ? 'text-slate-500'
                                    : isPayable
                                      ? 'text-rose-500'
                                      : 'text-emerald-600'
                                }
                              >
                                {Math.abs(bal)}
                              </span>
                              {bal !== 0 &&
                                (isPayable ? (
                                  <ArrowUpRight className="w-3.5 h-3.5 text-rose-500" />
                                ) : (
                                  <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
                                ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Phone No Box (5 cols, exact same height h-[66px]) */}
              <div className="col-span-12 sm:col-span-5">
                <div className="h-[66px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-3.5 flex flex-col justify-center focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 transition-all">
                  <label className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                    Phone No.
                  </label>
                  <input
                    ref={phoneInputRef}
                    type="text"
                    value={activeDraft.customerPhone}
                    onChange={(e) => updateActiveDraft((prev) => ({ ...prev, customerPhone: e.target.value }))}
                    placeholder="Phone No."
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-white font-mono outline-none mt-1 placeholder:text-slate-400"
                  />
                </div>
              </div>
            </div>

            {/* Balance & Address Row when party selected */}
            {(selectedPartyObj || activeDraft.customerAddress) && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                {selectedPartyObj && (
                  <div className="font-mono flex items-center gap-1.5">
                    <span className="font-sans font-semibold text-slate-500">Party Balance:</span>
                    <span
                      className={
                        (selectedPartyObj.amount || 0) < 0
                          ? 'text-rose-600 font-bold flex items-center gap-0.5'
                          : (selectedPartyObj.amount || 0) > 0
                            ? 'text-emerald-600 font-bold flex items-center gap-0.5'
                            : 'text-slate-500 font-bold'
                      }
                    >
                      {(selectedPartyObj.amount || 0) > 0 && <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 inline" />}
                      {(selectedPartyObj.amount || 0) < 0 && <ArrowUpRight className="w-3.5 h-3.5 text-rose-600 inline" />}
                      {getActiveCurrencySymbol()}{Math.abs(selectedPartyObj.amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      {(selectedPartyObj.amount || 0) < 0 ? ' (Payable)' : (selectedPartyObj.amount || 0) > 0 ? ' (Receivable)' : ''}
                    </span>
                  </div>
                )}

                {activeDraft.customerAddress && (
                  <span className="text-slate-500 truncate max-w-[280px]" title={activeDraft.customerAddress}>
                    {activeDraft.customerAddress}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right Card: Balanced Two-Column Invoice Metadata */}
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col justify-center">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 text-xs font-semibold shrink-0">Invoice No.</span>
                <input
                  type="text"
                  value={activeDraft.voucherNumber}
                  onChange={(e) => updateActiveDraft((prev) => ({ ...prev, voucherNumber: e.target.value }))}
                  className="w-40 h-9 border-b border-slate-300 dark:border-slate-700 bg-transparent px-2 font-mono font-bold text-sm text-slate-900 dark:text-white text-right outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 text-xs font-semibold shrink-0">Invoice Date</span>
                <CalendarDatePicker
                  value={activeDraft.txnDate}
                  onChange={(d) => updateActiveDraft((prev) => ({ ...prev, txnDate: d }))}
                  variant="underline"
                  align="right"
                  title="Select Invoice Date"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 text-xs font-semibold shrink-0">Payment Terms</span>
                <ModernSelect
                  value={activeDraft.paymentTerms}
                  onChange={(e) => updateActiveDraft((prev) => ({ ...prev, paymentTerms: e.target.value }))}
                  className="w-40 h-9 border-b border-slate-300 dark:border-slate-700 bg-transparent px-2 text-sm text-slate-800 dark:text-white text-right outline-none focus:border-blue-600"
                >
                  <option value="Due On Receipt">Due On Receipt</option>
                  <option value="Net 7">Net 7</option>
                  <option value="Net 15">Net 15</option>
                  <option value="Net 30">Net 30</option>
                </ModernSelect>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 text-xs font-semibold shrink-0">Due Date</span>
                <CalendarDatePicker
                  value={activeDraft.dueDate}
                  onChange={(d) => updateActiveDraft((prev) => ({ ...prev, dueDate: d }))}
                  variant="underline"
                  align="right"
                  title="Select Due Date"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 text-xs font-semibold shrink-0">State of Supply</span>
                <ModernSelect
                  value={
                    normalizeGstState(activeDraft.placeOfSupply, activeDraft.customerGstin) ||
                    resolveBillPlaceOfSupply({
                      defaultPlaceOfSupply: appSettings.default_place_of_supply,
                      companyGstin: activeCompany?.gstin,
                      companyState: activeCompany?.state,
                      autoDetectFromGstin: appSettings.auto_detect_state_from_gstin !== '0',
                    })
                  }
                  onChange={(e) => updateActiveDraft((prev) => ({ ...prev, placeOfSupply: e.target.value }))}
                  className="w-40 h-9 border-b border-slate-300 dark:border-slate-700 bg-transparent px-2 text-sm text-slate-800 dark:text-white text-right outline-none focus:border-blue-600"
                >
                  {GST_STATES.map((st) => (
                    <option key={st.code} value={st.label}>
                      {st.label}
                    </option>
                  ))}
                </ModernSelect>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 text-xs font-semibold shrink-0">Godown / Store</span>
                <ModernSelect
                  value={activeDraft.storeId || 1}
                  onChange={(e) => updateActiveDraft((prev) => ({ ...prev, storeId: Number(e.target.value) || 1 }))}
                  className="w-40 h-9 border-b border-slate-300 dark:border-slate-700 bg-transparent px-2 text-sm text-slate-800 dark:text-white text-right outline-none focus:border-blue-600"
                >
                  {stores.length === 0 ? (
                    <option value={1}>Main Warehouse / Store</option>
                  ) : (
                    stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name}
                      </option>
                    ))
                  )}
                </ModernSelect>
              </div>

              {showSalesmanSelector && salesmen.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 text-xs font-semibold shrink-0">Salesman / Billed By</span>
                  <ModernSelect
                    value={activeDraft.salesmanId || ''}
                    onChange={(e) =>
                      updateActiveDraft((prev) => ({
                        ...prev,
                        salesmanId: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    className="w-40 h-9 border-b border-slate-300 dark:border-slate-700 bg-transparent px-2 text-sm text-slate-800 dark:text-white text-right outline-none focus:border-blue-600"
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
        </div>

        {/* Minimal Spreadsheet Line Items Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-visible min-h-[360px] flex flex-col justify-between">
          <div className="overflow-visible">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-700 text-xs">
                <tr>
                  <th className="py-3 px-2 w-10 text-center border-r border-slate-200 dark:border-slate-700">#</th>
                  <th className="py-3 px-3 min-w-[220px] border-r border-slate-200 dark:border-slate-700">ITEM</th>
                  <th className="py-3 px-2 w-24 text-center border-r border-slate-200 dark:border-slate-700">QTY</th>
                  {showFreeQty && (
                    <th className="py-3 px-2 w-20 text-center border-r border-slate-200 dark:border-slate-700">FREE QTY</th>
                  )}
                  <th className="py-3 px-2 w-28 text-center border-r border-slate-200 dark:border-slate-700">UNIT</th>
                  <th className="py-2 px-2.5 min-w-[148px] text-right border-r border-slate-200 dark:border-slate-700">
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="whitespace-nowrap">PRICE/UNIT ({activeCurrencySymbol})</span>
                      <ModernSelect
                        value={activeDraft.priceIncludesTax ? 'with' : 'without'}
                        onChange={(e) =>
                          updateActiveDraft((prev) => ({
                            ...prev,
                            priceIncludesTax: e.target.value === 'with',
                          }))
                        }
                        className="h-5 px-1.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300 outline-none cursor-pointer whitespace-nowrap min-w-[58px]"
                      >
                        <option value="without">Excl.</option>
                        <option value="with">Incl.</option>
                      </ModernSelect>
                    </div>
                  </th>
                  {showDiscountCols && (
                    <th className="py-2.5 px-2 w-36 text-center border-r border-slate-200 dark:border-slate-700" colSpan={2}>
                      <div>DISCOUNT</div>
                      <div className="flex justify-around text-[10px] text-slate-400 border-t border-slate-200 dark:border-slate-700 pt-0.5 mt-0.5">
                        <span>%</span>
                        <span>AMOUNT</span>
                      </div>
                    </th>
                  )}
                  <th className="py-2.5 px-2 w-40 text-center border-r border-slate-200 dark:border-slate-700" colSpan={2}>
                    <div>TAX</div>
                    <div className="flex justify-around text-[10px] text-slate-400 border-t border-slate-200 dark:border-slate-700 pt-0.5 mt-0.5">
                      <span>%</span>
                      <span>AMOUNT</span>
                    </div>
                  </th>
                  <th className="py-3 px-3 w-32 text-right">AMOUNT ({activeCurrencySymbol})</th>
                  <th className="py-3 px-1 w-9 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeDraft.lineItems.map((li, idx) => {
                  const computed = calculationResult.lines[idx];

                  return (
                    <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {/* Row # */}
                      <td className="py-2.5 px-2 text-center text-slate-400 font-mono text-xs border-r border-slate-200 dark:border-slate-800">
                        {idx + 1}
                      </td>

                      {/* ITEM Input with Floating Auto-Complete */}
                      <td className="py-2 px-2.5 border-r border-slate-200 dark:border-slate-800 relative">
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
                          onBlur={() => setTimeout(() => setActiveItemDropdownIdx(null), 250)}
                          placeholder="Type item..."
                          className="w-full bg-transparent px-1.5 py-1 text-sm text-slate-900 dark:text-white outline-none focus:bg-blue-50/40 dark:focus:bg-blue-950/30 rounded"
                        />

                        {/* Expanded Multi-Column Item Search Dropdown */}
                        {activeItemDropdownIdx === idx && (
                          <ItemSearchDropdown
                            items={items}
                            query={li.item_name}
                            mode="sale"
                            highlightedIndex={itemHighlightIdx}
                            onHoverIndex={setItemHighlightIdx}
                            onSelectItem={(selected) => handleSelectInlineItem(idx, selected)}
                            onCreateNewItem={(prefillName) => handlePromptCreateNewItem(idx, prefillName)}
                          />
                        )}
                        {(showMrpHint || showProfitHint) && li.item_id && (
                          <div className="flex items-center gap-2 px-1.5 pt-0.5 text-[10px] text-slate-500 font-mono">
                            {showMrpHint && (li.mrp || 0) > 0 && <span>MRP {getActiveCurrencySymbol()}{(li.mrp || 0).toFixed(2)}</span>}
                            {showProfitHint && (() => {
                              const cat = items.find((it) => (it.item_id || it.id) === li.item_id);
                              if (!cat) return null;
                              const margin = (li.priceperunit || 0) - (cat.item_purchase_unit_price || 0);
                              return (
                                <span className={margin >= 0 ? 'text-emerald-600' : 'text-rose-500'}>
                                  Margin: {margin >= 0 ? '+' : ''}{getActiveCurrencySymbol()}{margin.toFixed(2)}/unit
                                </span>
                              );
                            })()}
                          </div>
                        )}
                      </td>

                      {/* QTY */}
                      <td className="py-2 px-2 border-r border-slate-200 dark:border-slate-800">
                        <input
                          ref={(el) => {
                            qtyInputRefs.current[idx] = el;
                          }}
                          type="number"
                          step="any"
                          min="0"
                          value={li.quantity}
                          onChange={(e) =>
                            handleUpdateLine(idx, 'quantity', parseFloat(e.target.value) || 0)
                          }
                          onKeyDown={(e) => handleQtyKeyDown(idx, e)}
                          className="w-full bg-transparent px-1 py-1 text-sm text-right font-mono font-bold text-slate-900 dark:text-white outline-none focus:bg-blue-50/40 rounded"
                        />
                      </td>

                      {/* FREE QTY */}
                      {showFreeQty && (
                        <td className="py-2 px-2 border-r border-slate-200 dark:border-slate-800">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={li.lineitem_free_quantity || 0}
                            onChange={(e) =>
                              handleUpdateLine(idx, 'lineitem_free_quantity', parseFloat(e.target.value) || 0)
                            }
                            className="w-full bg-transparent px-1 py-1 text-sm text-right font-mono text-emerald-600 dark:text-emerald-400 outline-none focus:bg-blue-50/40 rounded"
                          />
                        </td>
                      )}

                      {/* UNIT */}
                      <td className="py-2 px-1.5 border-r border-slate-200 dark:border-slate-800">
                        <ModernSelect
                          value={li.unit_name || 'NONE'}
                          onChange={(e) => handleUpdateLine(idx, 'unit_name', e.target.value)}
                          className="w-full bg-transparent px-1 py-1 text-sm text-slate-800 dark:text-slate-200 outline-none"
                        >
                          <option value="NONE">NONE</option>
                          <option value="PCS">PCS</option>
                          <option value="BOX">BOX</option>
                          <option value="KGS">KGS</option>
                          <option value="LTR">LTR</option>
                          <option value="MTR">MTR</option>
                        </ModernSelect>
                      </td>

                      {/* PRICE/UNIT */}
                      <td className="py-2 px-2 border-r border-slate-200 dark:border-slate-800 text-right">
                        <input
                          ref={(el) => {
                            priceInputRefs.current[idx] = el;
                          }}
                          type="number"
                          step="any"
                          min="0"
                          value={li.priceperunit}
                          onChange={(e) =>
                            handleUpdateLine(idx, 'priceperunit', parseFloat(e.target.value) || 0)
                          }
                          onKeyDown={(e) => handlePriceKeyDown(idx, e)}
                          className="w-full bg-transparent px-1 py-1 text-sm text-right font-mono text-slate-900 dark:text-white outline-none focus:bg-blue-50/40 rounded"
                        />
                      </td>

                      {/* DISCOUNT % & AMOUNT */}
                      {showDiscountCols && (
                        <>
                          <td className="py-2 px-1.5 border-r border-slate-200 dark:border-slate-800 w-16">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max="100"
                              value={li.discount_percent || 0}
                              onChange={(e) =>
                                handleUpdateLine(idx, 'discount_percent', parseFloat(e.target.value) || 0)
                              }
                              className="w-full bg-transparent px-1 py-1 text-sm text-right font-mono text-slate-800 dark:text-slate-200 outline-none"
                            />
                          </td>
                          <td className="py-2 px-2 border-r border-slate-200 dark:border-slate-800 w-20 text-right font-mono text-sm text-slate-600 dark:text-slate-400">
                            {(computed?.discountAmount || 0).toFixed(2)}
                          </td>
                        </>
                      )}

                      {/* TAX % (Dropdown) */}
                      <td className="py-2 px-1.5 border-r border-slate-200 dark:border-slate-800 w-28">
                        <ModernSelect
                          value={li.tax_rate || 0}
                          onChange={(e) =>
                            handleUpdateLine(idx, 'tax_rate', parseFloat(e.target.value) || 0)
                          }
                          className="w-full bg-transparent px-1 py-1 text-xs text-slate-800 dark:text-slate-200 outline-none font-medium"
                        >
                          <option value={0}>NONE</option>
                          <option value={0.1}>GST@0.1%</option>
                          <option value={0.25}>GST@0.25%</option>
                          <option value={1.5}>GST@1.5%</option>
                          <option value={3}>GST@3%</option>
                          <option value={5}>GST@5%</option>
                          <option value={12}>GST@12%</option>
                          <option value={18}>GST@18%</option>
                          <option value={28}>GST@28%</option>
                        </ModernSelect>
                      </td>

                      {/* TAX AMOUNT */}
                      <td className="py-2 px-2 border-r border-slate-200 dark:border-slate-800 w-20 text-right font-mono text-sm text-slate-600 dark:text-slate-400">
                        {(computed?.taxAmount || 0).toFixed(2)}
                      </td>

                      {/* AMOUNT */}
                      <td className="py-2 px-3 text-right font-mono text-sm font-bold text-slate-900 dark:text-white">
                        {(computed?.lineTotal || 0).toFixed(2)}
                      </td>

                      {/* Action */}
                      <td className="py-2 px-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          disabled={activeDraft.lineItems.length <= 1}
                          className="text-slate-400 hover:text-rose-500 disabled:opacity-20"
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

          {/* Under Table: ADD ROW Button & TOTAL Summary Row */}
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
            <button
              type="button"
              onClick={handleAddLine}
              className="px-4 py-1.5 border border-blue-600 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 font-bold rounded-lg text-sm transition-colors shadow-xs"
            >
              + ADD ROW
            </button>

            {/* TOTAL Row summary */}
            <div className="flex items-center gap-6 font-mono text-sm">
              <span className="font-bold text-slate-700 dark:text-slate-200 uppercase">TOTAL</span>
              <span className="text-slate-800 dark:text-slate-200 font-bold">Qty: {formatQty(totalQty, { settings: appSettings })}</span>
              {totalFreeQty > 0 && (
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">Free: {formatQty(totalFreeQty, { settings: appSettings })}</span>
              )}
              <span className="text-slate-600 dark:text-slate-400">Disc: {activeCurrencySymbol}{totalDiscount.toFixed(2)}</span>
              <span className="text-slate-600 dark:text-slate-400">Tax: {activeCurrencySymbol}{totalTax.toFixed(2)}</span>
              <span className="font-bold text-base text-blue-600 dark:text-blue-400">
                {activeCurrencySymbol}{calculationResult.finalTotal.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Section: Symmetrical Payment, Notes & Settlement Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch pt-1">
          {/* Left Card: Payment Mode, Notes, Terms & Attachments */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4">
            {/* Hidden File Inputs for Image & Document Attachments */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleImageUpload}
              className="hidden"
            />
            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,image/*"
              multiple
              onChange={handleDocUpload}
              className="hidden"
            />

            {/* Row 1: Payment Mode Selector + Quick Toggle Action Chips */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Payment Mode
                </span>
                <ModernSelect
                  value={activeDraft.paymentTypeId}
                  onChange={(e) =>
                    updateActiveDraft((prev) => ({ ...prev, paymentTypeId: Number(e.target.value) }))
                  }
                  className="h-9 min-w-[140px] rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card px-3 text-[13px] font-medium text-slate-900 dark:text-foreground shadow-2xs hover:border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                >
                  {paymentTypes.map((pt) => (
                    <option key={pt.payment_type_id} value={pt.payment_type_id}>
                      {pt.payment_type_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateActiveDraft((prev) => ({ ...prev, hasTerms: !prev.hasTerms }))}
                  className={`h-9 flex items-center gap-1.5 px-3 rounded-lg border text-sm font-semibold transition-colors ${
                    activeDraft.hasTerms
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Terms</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateActiveDraft((prev) => ({ ...prev, hasDescription: !prev.hasDescription }))
                  }
                  className={`h-9 flex items-center gap-1.5 px-3 rounded-lg border text-sm font-semibold transition-colors ${
                    activeDraft.hasDescription
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>Description</span>
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="h-9 flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 transition-colors"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Image</span>
                </button>

                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  className="h-9 flex items-center gap-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 transition-colors"
                >
                  <Paperclip className="w-4 h-4" />
                  <span>Document</span>
                </button>
              </div>
            </div>

            {/* Expandable Terms & Description Boxes */}
            {(activeDraft.hasTerms || activeDraft.hasDescription) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeDraft.hasTerms && (
                  <div className={activeDraft.hasDescription ? '' : 'sm:col-span-2'}>
                    <div className="flex justify-between items-center text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                      <span>Terms & Conditions</span>
                      <button
                        type="button"
                        onClick={() => updateActiveDraft((prev) => ({ ...prev, hasTerms: false }))}
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={activeDraft.terms}
                      onChange={(e) => updateActiveDraft((prev) => ({ ...prev, terms: e.target.value }))}
                      placeholder="Enter invoice terms & conditions..."
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-800 dark:text-white outline-none focus:border-blue-600"
                    />
                  </div>
                )}

                {activeDraft.hasDescription && (
                  <div className={activeDraft.hasTerms ? '' : 'sm:col-span-2'}>
                    <div className="flex justify-between items-center text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                      <span>Invoice Description / Notes</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveDraft((prev) => ({ ...prev, hasDescription: false }))
                        }
                        className="text-slate-400 hover:text-rose-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={activeDraft.notes}
                      onChange={(e) => updateActiveDraft((prev) => ({ ...prev, notes: e.target.value }))}
                      placeholder="Add invoice description or remarks..."
                      className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-800 dark:text-white outline-none focus:border-blue-600"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Attachment Chips Display */}
            {activeDraft.attachments && activeDraft.attachments.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {activeDraft.attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
                  >
                    {att.type.startsWith('image') ? (
                      <ImageIcon className="w-4 h-4 text-blue-500 shrink-0" />
                    ) : (
                      <Paperclip className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                    <span
                      className="font-semibold text-slate-800 dark:text-slate-200 max-w-[160px] truncate"
                      title={att.name}
                    >
                      {att.name}
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono">
                      ({(att.size / 1024).toFixed(0)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      className="p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded text-slate-400 hover:text-rose-500 transition-colors"
                      title="Remove attachment"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              !activeDraft.hasTerms &&
              !activeDraft.hasDescription && (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 px-4 py-3 text-xs text-slate-500 flex items-center justify-between">
                  <span>Use the buttons above to add Terms, Notes, Images, or Documents to this bill.</span>
                  <span className="font-mono text-slate-400">{activeDraft.attachments?.length || 0} files</span>
                </div>
              )
            )}
          </div>

          {/* Right Card: Round Off, Grand Total, Received Toggle & Balance */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-3.5">
            {/* Row 1: Round Off Switch & Grand Total */}
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() =>
                  updateActiveDraft((prev) => ({ ...prev, autoRoundOff: !prev.autoRoundOff }))
                }
                className="flex items-center gap-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors inline-flex items-center ${
                    activeDraft.autoRoundOff ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      activeDraft.autoRoundOff ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </span>
                <span>Round Off</span>
                <span className="text-xs font-mono text-slate-400">
                  ({calculationResult.roundOffAmount >= 0 ? '+' : ''}
                  {calculationResult.roundOffAmount.toFixed(2)})
                </span>
              </button>

              <div className="flex flex-col items-end gap-1">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-slate-600 dark:text-slate-300">Total</span>
                  <div className="min-w-[148px] h-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 flex items-center justify-end font-mono text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {formatAmountInMeta(calculationResult.finalTotal, activeDisplayMeta)}
                  </div>
                </div>
                {isForeignCurrency && (
                  <div className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-300 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 px-2.5 py-0.5 rounded-md tabular-nums">
                    Base Ledger: {formatAmountInMeta(round2(calculationResult.finalTotal * activeExchangeRate), baseCurrencyMeta)} (@ {activeExchangeRate.toFixed(2)})
                  </div>
                )}
              </div>
            </div>

            {/* Row 2: Received Toggle Pill & Amount Input */}
            <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const checked = !activeDraft.isMarkedAsPaid;
                  updateActiveDraft((prev) => ({
                    ...prev,
                    isMarkedAsPaid: checked,
                    isCashSale: checked,
                    amountReceived: checked ? String(calculationResult.finalTotal) : '0',
                  }));
                }}
                className={`h-9 inline-flex items-center gap-2.5 px-3 rounded-lg border text-sm font-semibold transition-colors ${
                  activeDraft.isMarkedAsPaid
                    ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border ${
                    activeDraft.isMarkedAsPaid
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-400 bg-white dark:bg-slate-900'
                  }`}
                >
                  {activeDraft.isMarkedAsPaid && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span>Received</span>
              </button>

              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400">
                  {activeCurrencySymbol}
                </span>
                <input
                  type="number"
                  min="0"
                  disabled={activeDraft.isMarkedAsPaid}
                  value={activeDraft.isMarkedAsPaid ? calculationResult.finalTotal : activeDraft.amountReceived}
                  onChange={(e) => {
                    const val = e.target.value;
                    const parsed = parseFloat(val) || 0;
                    const isFull =
                      calculationResult.finalTotal > 0 &&
                      parsed >= calculationResult.finalTotal - 0.009;
                    updateActiveDraft((prev) => ({
                      ...prev,
                      amountReceived: val,
                      isCashSale: isFull,
                      isMarkedAsPaid: isFull,
                    }));
                  }}
                  className="w-[148px] h-9 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg pl-7 pr-3 text-right font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums outline-none focus:border-blue-600 disabled:bg-slate-50 dark:disabled:bg-slate-800/70 disabled:opacity-80"
                />
              </div>
            </div>

            {/* Row 3: Highlighted Balance Due Bar */}
            <div
              className={`rounded-lg px-4 py-2.5 border flex items-center justify-between ${
                calculationResult.balanceDue > 0
                  ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-900/40'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/40'
              }`}
            >
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200">Balance Due</span>
              <div className="text-right">
                <span
                  className={`font-mono text-lg font-extrabold block leading-tight tabular-nums ${
                    calculationResult.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-600'
                  }`}
                >
                  {formatAmountInMeta(calculationResult.balanceDue, activeDisplayMeta)}
                </span>
                {isForeignCurrency && (
                  <span className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                    Base Equivalent: {formatAmountInMeta(round2(calculationResult.balanceDue * activeExchangeRate), baseCurrencyMeta)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Floating Mini Calculator */}
      {showCalculator && (
        <div className="fixed bottom-16 right-8 w-60 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl p-3 z-50 text-xs font-mono space-y-2">
          <div className="flex justify-between items-center pb-1 border-b border-slate-200 dark:border-slate-800 font-sans font-semibold">
            <span>Quick Calculator</span>
            <button onClick={() => setShowCalculator(false)} className="text-slate-400 hover:text-rose-500">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={calcInput}
            onChange={(e) => setCalcInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                try {
                  // Safe simple math evaluation
                  const sanitized = calcInput.replace(/[^0-9+\-*/.]/g, '');
                  // eslint-disable-next-line no-eval
                  const res = Function(`"use strict"; return (${sanitized})`)();
                  setCalcInput(String(res));
                } catch {
                  // invalid expression
                }
              }
            }}
            placeholder="e.g. 1500 * 1.18"
            className="w-full bg-slate-100 dark:bg-slate-800 p-1.5 rounded text-right text-sm font-bold outline-none"
          />
          <div className="grid grid-cols-4 gap-1 text-center font-bold font-sans">
            {['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', 'C', '0', '=', '+'].map((btn) => (
              <button
                key={btn}
                onClick={() => {
                  if (btn === 'C') setCalcInput('');
                  else if (btn === '=') {
                    try {
                      const sanitized = calcInput.replace(/[^0-9+\-*/.]/g, '');
                      const res = Function(`"use strict"; return (${sanitized})`)();
                      setCalcInput(String(res));
                    } catch { }
                  } else {
                    setCalcInput((prev) => prev + btn);
                  }
                }}
                className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 rounded text-xs"
              >
                {btn}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Fixed Bottom Footer Bar */}
      <div className="fixed bottom-0 left-0 right-0 h-14 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 flex items-center justify-end z-40 shadow-lg">
        {/* Right: Share & Save buttons */}
        <div className="flex items-center gap-2.5 relative">
          {/* Share Dropdown Menu */}
          {showShareMenu && (
            <div
              className="absolute right-24 bottom-full mb-2 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 p-1 text-xs divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in zoom-in-95 duration-100"
              onMouseDown={(e) => e.preventDefault()}
            >
              <div className="p-1 space-y-0.5">
                <button
                  type="button"
                  onClick={() => handleShareWhatsApp()}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-lg transition-colors font-medium text-left"
                >
                  <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Share via WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleShareEmail()}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-700 dark:hover:text-rose-400 rounded-lg transition-colors font-medium text-left"
                >
                  <Mail className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Send Email (PDF Attached)</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareSMS}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 rounded-lg transition-colors font-medium text-left"
                >
                  <Smartphone className="w-4 h-4 text-blue-500 shrink-0" />
                  <span>Share via SMS</span>
                </button>
              </div>
              <div className="p-1 space-y-0.5">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg transition-colors font-medium text-left"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-emerald-600 font-bold">Copied to Clipboard!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>Copy Invoice Summary</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowShareMenu(false);
                    handleSubmit(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg transition-colors font-medium text-left"
                >
                  <Printer className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span>Print / Save as PDF</span>
                </button>
              </div>
            </div>
          )}

          {/* Direct Print Button */}
          <button
            type="button"
            onClick={() => {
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
                txn_total_amount: calculationResult.finalTotal,
                txn_cash_amount: activeDraft.isMarkedAsPaid ? calculationResult.finalTotal : Number(activeDraft.amountReceived) || 0,
                txn_balance_amount: calculationResult.balanceDue,
                txn_round_off_amount: calculationResult.roundOffAmount,
                txn_tax_amount: calculationResult.totalTax,
                txn_cgst_amount: calculationResult.totalCgst,
                txn_sgst_amount: calculationResult.totalSgst,
                txn_igst_amount: calculationResult.totalIgst,
                txn_notes: activeDraft.notes,
                txn_terms: activeDraft.terms,
                party_balance: selectedPartyObj?.amount || 0,
                line_items: activeDraft.lineItems.map((li: any, idx: number) => {
                  const computed = calculationResult.lines[idx];
                  return {
                    lineitem_id: idx + 1,
                    item_name: li.item_name || 'Item',
                    quantity: li.quantity || 1,
                    priceperunit: li.priceperunit || 0,
                    lineitem_tax_rate: li.tax_rate || 0,
                    tax_rate: li.tax_rate || 0,
                    lineitem_tax_amount: computed?.taxAmount || 0,
                    lineitem_taxable_amount: computed?.taxableAmount || 0,
                    lineitem_cgst_amount: computed?.cgst || 0,
                    lineitem_sgst_amount: computed?.sgst || 0,
                    lineitem_igst_amount: computed?.igst || 0,
                    total_amount: computed?.lineTotal || 0,
                    unit_name: li.unit_name || 'NONE',
                    hsn_sac_code: li.hsn_sac_code || '',
                  };
                }),
              };
              openPrintModal(previewTxn as any);
            }}
            className="h-9 px-4 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors"
            title="Print Current Draft"
          >
            <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            <span>Print</span>
          </button>

          {editingTxn && Number(editingTxn.txn_type) === 1 && (
            <>
              <button
                type="button"
                onClick={() => setShowCopyPicker(true)}
                className="h-9 px-3 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
                title="Print Original / Duplicate / Triplicate GST Copies"
              >
                <Printer className="w-3.5 h-3.5 text-primary" />
                <span className="hidden md:inline">Copies</span>
              </button>
              {ewayBillFeatureEnabled && (
                <button
                  type="button"
                  onClick={() => setShowEwbModal(true)}
                  className="h-9 px-3 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 transition-colors"
                  title="Prepare / Export / Print Government E-Way Bill (Form EWB-01)"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">E-Way Bill</span>
                </button>
              )}
            </>
          )}
          <div className="flex items-center h-9 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold overflow-hidden">
            <button
              type="button"
              onClick={() => setShowShareMenu(!showShareMenu)}
              className="h-full px-3.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center gap-2"
            >
              <Share2 className="w-4 h-4 text-blue-600" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={() => setShowShareMenu(!showShareMenu)}
              className="h-full px-2 border-l border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Prominent Save & Print Button */}
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit(true)}
            className="h-9 px-5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-xs disabled:opacity-50 flex items-center gap-2"
            title="Save Invoice & Open Print Preview"
          >
            <Printer className="w-4 h-4" />
            <span>{editingTxn ? 'Update & Print' : 'Save & Print'}</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit(false)}
            className="h-9 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-xs disabled:opacity-50"
          >
            {isSubmitting ? 'Saving...' : editingTxn ? 'Update' : 'Save'}
          </button>
        </div>
      </div>

      <CloseVoucherConfirmModal
        isOpen={showCloseConfirm}
        title={closeModalTitle}
        onCancel={() => setShowCloseConfirm(false)}
        onConfirm={() => {
          setShowCloseConfirm(false);
          onClose();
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
