import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HighlightMatch } from '../../components/search/HighlightMatch';
import { scoreSearchMatch } from '../../utils/search-tokenizer';
import {
  ArrowLeft,
  Banknote,
  Barcode,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  History,
  LayoutGrid,
  Mail,
  MessageSquare,
  Minus,
  PauseCircle,
  Percent,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingCart,
  Smartphone,
  Split,
  Star,
  Table2,
  Trash2,
  UserPlus,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { usePOSStore, POSTenderMode } from '../../store/pos.store';
import { useItemStore } from '../../store/item.store';
import { usePartyStore } from '../../store/party.store';
import { useCompanyStore } from '../../store/company.store';
import { useInventoryStore } from '../../store/inventory.store';
import { useUIStore } from '../../store/ui.store';
import {
  DEFAULT_PARTY_RULES_KEY,
  getDefaultPartyForModule,
} from '../../utils/defaultParty';
import { useAuthStore } from '../../store/auth.store';
import { useBankingStore } from '../../store/banking.store';
import { usePrintStore } from '../../store/print.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { buildInvoiceAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { generateQrDataUrl, generateUpiUrl } from '../../utils/upi-qr';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { buildPrintableHtmlDocument, resolveEffectiveUpi } from '../../utils/print-calculations';
import { CurrencySelectorPill } from '../../components/common/CurrencySelectorPill';
import {
  formatAmountInMeta,
  getActiveCurrenciesList,
  getBaseCurrencyMeta,
  getActiveCurrencySymbol,
} from '../../utils/currency';
import { Item } from '../../types/item';
import { Party } from '../../types/party';
import { Modal } from '../../components/ui/modal';
import { Button, cn } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { InvoicePrintPreviewModal } from '../sales/InvoicePrintPreviewModal';
import { POSShiftModal } from './POSShiftModal';
import {
  CloseVoucherConfirmModal,
  shouldConfirmVoucherClose,
} from '../../components/common/CloseVoucherConfirmModal';
import { ModernSelect } from '../../components/common/ModernSelect';

const CATEGORY_PALETTE = [
  'border-t-blue-500',
  'border-t-emerald-500',
  'border-t-amber-500',
  'border-t-purple-500',
  'border-t-rose-500',
  'border-t-cyan-500',
];

export const POSBillingView: React.FC = () => {
  const { setCurrentRoute, goBack, previousRoute } = useUIStore();
  const { currentUser } = useAuthStore();
  const {
    carts,
    activeCartId,
    addNewCartTab,
    switchCartTab,
    closeCartTab,
    cartItems,
    selectedCustomerId,
    customerName,
    customerPhone,
    customerBalance,
    customerLoyaltyPoints,
    storeId,
    salesmanId,
    tenderMode,
    splitTenders,
    tenderedCash,
    billDiscountPercent,
    billDiscountAmount,
    extraChargeAmount,
    loyaltyPointsRedeemed,
    notes,
    customPaidAmount,
    heldBills,
    shift,
    isHeldBillsModalOpen,
    isCustomerModalOpen,
    lastCompletedTxn,
    lastReceiptSummary,
    isReceiptModalOpen,
    searchQuery,
    isProcessing,
    error,
    setSearchQuery,
    addItemByBarcodeOrItem,
    updateItemQty,
    updateItemPrice,
    updateItemDiscount,
    removeItem,
    clearCart,
    setCustomer,
    setStoreId,
    setSalesmanId,
    setTenderMode,
    setSplitTenders,
    setTenderedCash,
    setBillDiscount,
    setExtraCharge,
    setLoyaltyRedeem,
    setNotes,
    setCustomPaidAmount,
    setIsCreditSale,
    isCreditSale,
    holdCurrentBill,
    recallHeldBill,
    deleteHeldBill,
    toggleHeldBillsModal,
    toggleCustomerModal,
    toggleShiftModal,
    syncShiftFromDb,
    closeReceiptModal,
    dismissPostCheckoutBanner,
    completePOSCheckout,
    getTotals,
  } = usePOSStore();

  const { items, categories, loadItems, loadCategories } = useItemStore();
  const { parties, loadParties, saveParty } = usePartyStore();
  const { activeCompany } = useCompanyStore();
  const {
    stores,
    warehouseInventory,
    batches,
    loadStores,
    loadWarehouseInventory,
    loadBatches,
  } = useInventoryStore();
  const { accounts: bankAccounts, loadAccounts } = useBankingStore();
  const { config: printConfig, loadConfig: loadPrintConfig } = usePrintStore();
  const posSettings = useAppSettingsStore((s) => s.settings);

  const allowPosPriceEdit = posSettings.pos_allow_price_edit !== '0';
  const maxPosDiscountPct = Math.min(100, Math.max(0, Number(posSettings.pos_max_discount_pct ?? 100)));
  const showQuickTenders = posSettings.pos_show_quick_tenders !== '0';
  const autoPrintOnCheckout = posSettings.pos_auto_print_receipt === '1';
  const autoOpenWhatsAppOnCheckout = posSettings.pos_auto_open_whatsapp === '1';
  const loyaltyEnabled = posSettings.party_loyalty_points === '1';
  const loyaltyMinRedeem = Math.max(0, Number(posSettings.party_loyalty_min_redeem || 0));

  // Refs
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const tenderedInputRef = useRef<HTMLInputElement>(null);
  const itemDropdownRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const modalPartyRowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const heldBillRowRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Local UI state
  const [viewMode, setViewMode] = useState<'split' | 'table'>(() =>
    posSettings.pos_default_view_mode === 'table' ? 'table' : 'split'
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all' | 'frequent'>('all');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [showItemDropdown, setShowItemDropdown] = useState(false);
  const [itemHighlightIdx, setItemHighlightIdx] = useState(0);
  const [customerSearch, setCustomerSearch] = useState('');
  const [modalCustomerIdx, setModalCustomerIdx] = useState(0);
  const [heldBillIdx, setHeldBillIdx] = useState(0);
  const [discountMode, setDiscountMode] = useState<'pct' | 'amt'>('pct');
  const [showAdjustments, setShowAdjustments] = useState(false);
  const [showFullPrintModal, setShowFullPrintModal] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [quickAddCustomerOpen, setQuickAddCustomerOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [batchPickerItem, setBatchPickerItem] = useState<Item | null>(null);
  const [selectedCurrencyCode, setSelectedCurrencyCode] = useState<string>(
    () => String(useAppSettingsStore.getState().settings.currency_base_code || 'INR')
  );
  const [fxExchangeRate, setFxExchangeRate] = useState<number>(1);
  const handlePosCurrencyChange = (nextCode: string) => {
    setSelectedCurrencyCode(nextCode);
    const fx = getActiveCurrenciesList(posSettings).find(
      (c) => c.code.toUpperCase() === nextCode.toUpperCase()
    );
    setFxExchangeRate(fx && fx.rateToInr > 0 ? fx.rateToInr : 1);
  };
  const [salesmen, setSalesmen] = useState<Array<{ salesman_id: number; name: string }>>([]);
  const [liveUpiQrDataUrl, setLiveUpiQrDataUrl] = useState<string>('');

  // Load initial data
  useEffect(() => {
    void loadItems();
    void loadCategories();
    void loadParties();
    void loadStores();
    void loadBatches({});
    void loadAccounts();
    void loadPrintConfig();
    void syncShiftFromDb();
    window.api.listSalesmen?.().then((list) => {
      if (Array.isArray(list)) setSalesmen(list);
    });
    const defStore = Number(posSettings.app_default_warehouse_id || 0);
    if (defStore > 0) setStoreId(defStore);
    const t = setTimeout(() => barcodeInputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (storeId > 0) {
      void loadWarehouseInventory(storeId);
    }
  }, [storeId, loadWarehouseInventory]);

  const totals = getTotals();

  // Map item_id -> store stock quantity for the active POS store
  const storeStockByItem = useMemo(() => {
    const map = new Map<number, number>();
    for (const row of warehouseInventory) {
      map.set(Number(row.item_id), Number(row.quantity) || 0);
    }
    return map;
  }, [warehouseInventory]);

  const getEffectiveStock = (it: Item): number => {
    const id = Number(it.item_id || it.id);
    if (storeStockByItem.has(id)) return storeStockByItem.get(id)!;
    return Number(it.item_stock_quantity) || 0;
  };

  // Active cart qty map per item for instant card counter badges
  const cartQtyByItem = useMemo(() => {
    const map = new Map<number, number>();
    for (const ci of cartItems) {
      if (ci.item_id) {
        map.set(ci.item_id, (map.get(ci.item_id) || 0) + ci.quantity);
      }
    }
    return map;
  }, [cartItems]);

  // Expected shift drawer cash
  const expectedShiftDrawerCash = useMemo(() => {
    const drops = shift.movements
      .filter((m) => m.type === 'CASH_DROP')
      .reduce((s, m) => s + m.amount, 0);
    const ins = shift.movements
      .filter((m) => m.type === 'CASH_IN')
      .reduce((s, m) => s + m.amount, 0);
    return shift.openingFloat + shift.cashSalesTotal + ins - drops;
  }, [shift]);

  // UPI QR Generation for live dock display when UPI or Split UPI > 0
  const resolvedUpi = useMemo(
    () => resolveEffectiveUpi(printConfig, activeCompany, bankAccounts),
    [printConfig, activeCompany, bankAccounts]
  );

  const upiChargeAmount = useMemo(() => {
    if (tenderMode === 'upi') return totals.grandTotal;
    if (tenderMode === 'split' && (splitTenders.upi || 0) > 0) return splitTenders.upi;
    return 0;
  }, [tenderMode, totals.grandTotal, splitTenders.upi]);

  useEffect(() => {
    let active = true;
    if (upiChargeAmount <= 0 || !resolvedUpi.upiId) {
      setLiveUpiQrDataUrl('');
      return;
    }
    const url = generateUpiUrl({
      upiId: resolvedUpi.upiId,
      payeeName: resolvedUpi.payeeName,
      amount: upiChargeAmount,
      transactionNote: `POS Counter Sale`,
    });
    generateQrDataUrl(url, { width: 136, margin: 1 }).then((dataUrl) => {
      if (active) setLiveUpiQrDataUrl(dataUrl);
    });
    return () => {
      active = false;
    };
  }, [upiChargeAmount, resolvedUpi.upiId, resolvedUpi.payeeName]);

  // Search dropdown matches (punctuation-agnostic tokenized 6-tier ranking)
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim();
    const active = items.filter((i) => i.item_is_active !== 0);
    if (!q) return active.slice(0, 20);
    return active
      .map((i) => ({
        item: i,
        score: scoreSearchMatch(
          {
            name: i.item_name || '',
            code: i.item_code || '',
            hsn: i.item_hsn_sac_code || '',
            category: i.category_name || '',
          },
          q
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.item.item_name.localeCompare(b.item.item_name))
      .slice(0, 20)
      .map((x) => x.item);
  }, [items, searchQuery]);

  // Visual Catalog items
  const catalogItems = useMemo(() => {
    let list = items.filter((i) => i.item_is_active !== 0);
    if (selectedCategoryId === 'frequent') {
      list = [...list].sort((a, b) => (b.item_stock_quantity || 0) - (a.item_stock_quantity || 0));
    } else if (typeof selectedCategoryId === 'number') {
      list = list.filter((i) => i.category_id === selectedCategoryId);
    }
    if (inStockOnly) {
      list = list.filter((i) => i.item_type === 2 || getEffectiveStock(i) > 0);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return list
        .map((i) => ({
          item: i,
          score: scoreSearchMatch(
            {
              name: i.item_name || '',
              code: i.item_code || '',
              hsn: i.item_hsn_sac_code || '',
              category: i.category_name || '',
            },
            q
          ),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.item.item_name.localeCompare(b.item.item_name))
        .slice(0, 60)
        .map((x) => x.item);
    }
    return list.slice(0, 60);
  }, [items, selectedCategoryId, inStockOnly, searchQuery, storeStockByItem]);

  const modalFilteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return parties.slice(0, 40);
    return parties
      .filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          (p.phone_number && p.phone_number.includes(q))
      )
      .slice(0, 40);
  }, [parties, customerSearch]);

  useEffect(() => {
    setItemHighlightIdx(0);
  }, [searchQuery, filteredItems.length]);

  useEffect(() => {
    setModalCustomerIdx(0);
  }, [customerSearch, isCustomerModalOpen]);

  useEffect(() => {
    setHeldBillIdx(0);
  }, [isHeldBillsModalOpen]);

  useEffect(() => {
    if (showItemDropdown) {
      itemDropdownRefs.current[itemHighlightIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [itemHighlightIdx, showItemDropdown]);

  useEffect(() => {
    if (isCustomerModalOpen) {
      modalPartyRowRefs.current[modalCustomerIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [modalCustomerIdx, isCustomerModalOpen]);

  useEffect(() => {
    if (isHeldBillsModalOpen) {
      heldBillRowRefs.current[heldBillIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [heldBillIdx, isHeldBillsModalOpen]);

  // Smart add item (check for active batches -> open batch selector if multiple batches exist)
  const handlePickCatalogItem = (item: Item) => {
    const itemId = Number(item.item_id || item.id);
    const matchingBatches = batches.filter(
      (b) => Number(b.item_id) === itemId && (Number(b.available_qty) || 0) > 0 && (!storeId || Number(b.store_id) === storeId)
    );
    if (matchingBatches.length > 0 && posSettings.item_batch_tracking === '1') {
      setBatchPickerItem(item);
      return;
    }
    addItemByBarcodeOrItem(item, 1);
    setSearchQuery('');
    setShowItemDropdown(false);
    barcodeInputRef.current?.focus();
  };

  const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!showItemDropdown) setShowItemDropdown(true);
      if (filteredItems.length > 0) setItemHighlightIdx((p) => Math.min(filteredItems.length - 1, p + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!showItemDropdown) setShowItemDropdown(true);
      if (filteredItems.length > 0) {
        setItemHighlightIdx((p) => Math.max(0, p - 1));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = searchQuery.trim();
      if (!q) return;
      const exactCode = items.find(
        (i) => i.item_code && i.item_code.toLowerCase() === q.toLowerCase()
      );
      if (exactCode) {
        handlePickCatalogItem(exactCode);
        return;
      }
      const target = filteredItems[itemHighlightIdx] || filteredItems[0];
      if (target) handlePickCatalogItem(target);
    } else if (e.key === 'Escape') {
      setShowItemDropdown(false);
      setSearchQuery('');
    }
  };

  const triggerCheckout = async (andPrint: boolean) => {
    if (cartItems.length === 0 || isProcessing) return;
    if (tenderMode === 'split' && totals.splitSum + 0.01 < totals.grandTotal && !selectedCustomerId) {
      alert(
        `Split tender total ${getActiveCurrencySymbol()}${totals.splitSum.toFixed(2)} is less than Grand Total ${getActiveCurrencySymbol()}${totals.grandTotal.toFixed(2)}. Select a customer for balance credit or complete split amounts.`
      );
      return;
    }
    const effectivePrint =
      andPrint ||
      autoPrintOnCheckout ||
      Boolean(usePrintStore.getState().config.autoPrintOnSave);
    const baseMeta = getBaseCurrencyMeta(posSettings);
    const fxCfg = getActiveCurrenciesList(posSettings).find(
      (c) => c.code.toUpperCase() === selectedCurrencyCode.toUpperCase()
    );
    const isForeignFx =
      posSettings.currency_multi_enabled === '1' &&
      posSettings.currency_enable_pos !== '0' &&
      Boolean(fxCfg && fxCfg.code.toUpperCase() !== baseMeta.code.toUpperCase());
    const effectiveFxRate = fxExchangeRate > 0 ? fxExchangeRate : fxCfg?.rateToInr || 1;
    const txn = await completePOSCheckout({
      openReceipt: effectivePrint,
      currencyCode: isForeignFx ? fxCfg!.code : undefined,
      exchangeRate: isForeignFx ? effectiveFxRate : undefined,
    });
    if (txn) {
      const txnMsgMasterOn = localStorage.getItem('setting_txn_msg_master_enabled') === '1';
      const posTriggerOn = localStorage.getItem('setting_msg_trigger_pos_receipt') === '1';
      if (autoOpenWhatsAppOnCheckout && txnMsgMasterOn && posTriggerOn) {
        useWhatsAppShareStore.getState().openWhatsAppShare({
          documentType: 'POS_RECEIPT',
          title: `Share POS Receipt ${txn.txn_ref_number_char}`,
          refNumber: txn.txn_ref_number_char,
          defaultPartyId: txn.txn_name_id || null,
          defaultPartyName: txn.customer_name || 'Walk-in Customer',
          defaultPhone: txn.customer_phone || '',
          amount: txn.txn_total_amount,
          balanceDue: txn.txn_balance_amount,
          date: txn.txn_date,
          defaultMessage: `Thank you for shopping at ${activeCompany?.name || 'our store'}! POS Bill ${txn.txn_ref_number_char} | Total: ${getActiveCurrencySymbol()}${txn.txn_total_amount.toFixed(2)}`,
          pdfFileName: `${txn.txn_ref_number_char || 'POS-Receipt'}.pdf`,
          isThermal: false,
          paperSize: 'A4',
          includeUpiQrOption: true,
          upiAmount: Number(txn.txn_balance_amount) || 0,
          pdfHtmlBuilder: () =>
            buildInvoiceAttachmentHtml({
              transaction: txn,
              companyName: activeCompany?.name || 'Our Store',
              companyPhone: activeCompany?.phone,
              companyGstin: activeCompany?.gstin,
              companyAddress: (activeCompany as any)?.address,
              companyState: activeCompany?.state,
              upiId: resolvedUpi.upiId,
              logoDataUrl: printConfig.logoDataUrl,
            }),
        });
      }
      setTimeout(() => barcodeInputRef.current?.focus(), 80);
    }
  };

  // Apply configured Default Party for High-Speed POS (first A-Z customer by default; never forced 'Cash Sale')
  const posDefaultPartyAppliedRef = useRef(false);
  useEffect(() => {
    if (posDefaultPartyAppliedRef.current || parties.length === 0) return;
    posDefaultPartyAppliedRef.current = true;
    const st = usePOSStore.getState();
    if (st.selectedCustomerId !== null || st.customerName.trim() !== '') return;
    const rawRules = useAppSettingsStore.getState().settings[DEFAULT_PARTY_RULES_KEY];
    const defParty = getDefaultPartyForModule('pos', parties, rawRules);
    if (!defParty) return;
    setCustomer(
      defParty.name_id ?? (defParty as any).id ?? null,
      defParty.full_name,
      defParty.phone_number || '',
      defParty.amount || 0,
      0
    );
  }, [parties, setCustomer]);

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustName.trim()) return;
    const ok = await saveParty({
      full_name: quickCustName.trim(),
      phone_number: quickCustPhone.trim(),
      name_type: 1,
      name_state: activeCompany?.state || '29-Karnataka',
    });
    const created = usePartyStore.getState().lastCreatedParty;
    if (ok && created) {
      setCustomer(created.name_id ?? null, created.full_name, created.phone_number || '', created.amount || 0, 0);
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickAddCustomerOpen(false);
      toggleCustomerModal(false);
      barcodeInputRef.current?.focus();
    }
  };

  const handleDownloadLastReceiptPdf = async () => {
    if (!lastCompletedTxn) return;
    const html = await buildInvoiceAttachmentHtml({
      transaction: lastCompletedTxn,
      companyName: activeCompany?.name || 'Our Store',
      companyPhone: activeCompany?.phone,
      companyGstin: activeCompany?.gstin,
      companyAddress: (activeCompany as any)?.address,
      companyState: activeCompany?.state,
      upiId: resolvedUpi.upiId,
      logoDataUrl: printConfig.logoDataUrl,
    });
    await window.api.exportPdf(html, {
      defaultFileName: `POS_${lastCompletedTxn.txn_ref_number_char}`,
      isThermal: false,
      paperSize: 'A4',
    });
  };

  const handleOpenLastEmail = () => {
    if (!lastCompletedTxn) return;
    const compName = activeCompany?.name || 'Our Store';
    void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
      invoiceNumber: lastCompletedTxn.txn_ref_number_char || 'POS-Receipt',
      docLabel: 'POS Invoice',
      companyName: compName,
      invoiceDate: lastCompletedTxn.txn_date,
      totalAmount: Number(lastCompletedTxn.txn_total_amount || 0),
      balanceDue: Number(lastCompletedTxn.txn_balance_amount || 0),
      partyId: lastCompletedTxn.txn_name_id || null,
      customerName: lastCompletedTxn.customer_name || 'Walk-in Customer',
      defaultEmail: lastCompletedTxn.customer_email || '',
      pdfFileName: lastCompletedTxn.txn_ref_number_char || 'POS-Receipt',
      isThermal: false,
      paperSize: 'A4',
      pdfHtmlBuilder: () =>
        buildInvoiceAttachmentHtml({
          transaction: lastCompletedTxn,
          companyName: compName,
          companyPhone: activeCompany?.phone,
          companyGstin: activeCompany?.gstin,
          companyAddress: (activeCompany as any)?.address,
          companyState: activeCompany?.state,
          upiId: resolvedUpi.upiId,
          logoDataUrl: printConfig.logoDataUrl,
        }),
    });
  };

  const handleOpenLastWhatsApp = () => {
    if (!lastCompletedTxn) return;
    const compName = activeCompany?.name || 'Our Store';
    useWhatsAppShareStore.getState().openWhatsAppShare({
      documentType: 'POS_RECEIPT',
      title: `Share POS Receipt ${lastCompletedTxn.txn_ref_number_char}`,
      refNumber: lastCompletedTxn.txn_ref_number_char,
      date: lastCompletedTxn.txn_date,
      amount: lastCompletedTxn.txn_total_amount,
      balanceDue: lastCompletedTxn.txn_balance_amount,
      defaultPartyId: lastCompletedTxn.txn_name_id || null,
      defaultPartyName: lastCompletedTxn.customer_name || 'Walk-in Customer',
      defaultPhone: lastCompletedTxn.customer_phone || '',
      defaultMessage: `Hello ${lastCompletedTxn.customer_name || 'Customer'},\nThank you for shopping at ${compName}!\n• Bill #: ${lastCompletedTxn.txn_ref_number_char}\n• Total: ${getActiveCurrencySymbol()}${Number(lastCompletedTxn.txn_total_amount || 0).toFixed(2)}\n• Paid: ${getActiveCurrencySymbol()}${Number(lastCompletedTxn.txn_cash_amount || 0).toFixed(2)}`,
      pdfFileName: `${lastCompletedTxn.txn_ref_number_char || 'POS-Receipt'}.pdf`,
      isThermal: false,
      paperSize: 'A4',
      includeUpiQrOption: true,
      upiAmount: Number(lastCompletedTxn.txn_balance_amount) || 0,
      pdfHtmlBuilder: () =>
        buildInvoiceAttachmentHtml({
          transaction: lastCompletedTxn,
          companyName: compName,
          companyPhone: activeCompany?.phone,
          companyGstin: activeCompany?.gstin,
          companyAddress: (activeCompany as any)?.address,
          companyState: activeCompany?.state,
          upiId: resolvedUpi.upiId,
          logoDataUrl: printConfig.logoDataUrl,
        }),
    });
  };

  const leavePOS = () => {
    goBack('sales-pos');
  };

  const handleExitPOS = () => {
    if (shouldConfirmVoucherClose() && cartItems.length > 0) {
      setShowCloseConfirm(true);
    } else {
      leavePOS();
    }
  };

  // Double-Esc global exit handler
  const doubleEscHandlerRef = useRef<() => void>(() => undefined);
  doubleEscHandlerRef.current = () => {
    if (showCloseConfirm) {
      setShowCloseConfirm(false);
      leavePOS();
    } else {
      handleExitPOS();
    }
  };
  useEffect(() => {
    const onDoubleEsc = () => doubleEscHandlerRef.current();
    window.addEventListener('bgs:double-esc-exit', onDoubleEsc);
    return () => window.removeEventListener('bgs:double-esc-exit', onDoubleEsc);
  }, []);

  // F1-F12 + Ctrl+Enter Global POS Hotkeys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isHeldBillsModalOpen || isCustomerModalOpen || batchPickerItem) return;

      if (e.key === 'F1') {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
      } else if (e.key === 'F2') {
        e.preventDefault();
        toggleCustomerModal(true);
      } else if (e.key === 'F4') {
        e.preventDefault();
        addNewCartTab();
      } else if (e.key === 'F6') {
        e.preventDefault();
        if (cartItems.length > 0) holdCurrentBill();
      } else if (e.key === 'F7') {
        e.preventDefault();
        toggleHeldBillsModal(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        setTenderMode('cash');
        setTimeout(() => tenderedInputRef.current?.focus(), 40);
      } else if (e.key === 'F9') {
        e.preventDefault();
        setTenderMode('upi');
      } else if (e.key === 'F10') {
        e.preventDefault();
        setTenderMode('card');
      } else if (e.key === 'F11') {
        e.preventDefault();
        setTenderMode('credit');
      } else if (e.key === 'F12') {
        e.preventDefault();
        setTenderMode('split');
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void triggerCheckout(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void triggerCheckout(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cartItems.length,
    selectedCustomerId,
    isHeldBillsModalOpen,
    isCustomerModalOpen,
    batchPickerItem,
    tenderMode,
    splitTenders,
  ]);

  const denominationOptions = [100, 200, 500, 2000];

  return (
    <div className="fixed inset-0 z-50 h-screen w-screen flex flex-col overflow-hidden bg-background text-foreground select-none">
      {/* 1. TOP POS COMMAND HEADER */}
      <header className="px-3.5 py-2 border-b border-border bg-card flex flex-wrap items-center justify-between gap-2.5 shrink-0 z-30 shadow-xs">
        {/* Left: Exit + Active Store + User + Live Shift Status */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExitPOS}
            title="Exit POS Screen (or Press Esc Twice)"
            className="h-8 text-xs gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">POS Sales</span>
          </Button>

          <div className="flex items-center gap-1.5 bg-secondary/60 border border-border rounded-lg px-2 py-1">
            <Warehouse className="w-3.5 h-3.5 text-primary shrink-0" />
            <ModernSelect
              value={storeId || 1}
              onChange={(e) => setStoreId(Number(e.target.value) || 1)}
              className="bg-transparent text-xs font-bold text-foreground outline-none cursor-pointer"
              title="Active POS Stock Warehouse / Godown"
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

          <Badge variant="outline" className="hidden md:inline-flex text-[10px] font-mono h-7">
            {currentUser?.username || 'Biller'} [{currentUser?.role || 'POS'}]
          </Badge>

          <button
            type="button"
            onClick={() => toggleShiftModal(true)}
            className={cn(
              'h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors',
              shift.isOpen
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
            )}
          >
            <Clock className="w-3.5 h-3.5" />
            {shift.isOpen ? (
              <span>Shift Open • Drawer: {getActiveCurrencySymbol()}{expectedShiftDrawerCash.toFixed(0)}</span>
            ) : (
              <span>Open Shift / Float</span>
            )}
          </button>
        </div>

        {/* Center: Hero Barcode / Omni-Search Bar + View Switcher */}
        <div className="flex items-center gap-2 flex-1 min-w-[260px] max-w-xl">
          <div className="relative flex-1">
            <Barcode className="w-4 h-4 text-primary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={barcodeInputRef}
              type="text"
              value={searchQuery}
              onFocus={() => setShowItemDropdown(true)}
              onBlur={() => setTimeout(() => setShowItemDropdown(false), 180)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowItemDropdown(true);
              }}
              onKeyDown={handleBarcodeKeyDown}
              placeholder="[F1] Scan Barcode, SKU, HSN or Search Item Name..."
              className="w-full h-9 pl-9 pr-14 bg-background border-2 border-primary/50 focus:border-primary rounded-xl text-xs font-medium text-foreground outline-none shadow-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  barcodeInputRef.current?.focus();
                }}
                className="absolute right-8 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono bg-secondary px-1.5 py-0.5 rounded text-muted-foreground">
              F1
            </kbd>

            {/* Instant Search Dropdown (shows Top 20 on empty focus + HighlightMatch) */}
            {showItemDropdown && (
              <div className="absolute left-0 right-0 top-10 z-50 bg-card border border-border rounded-xl shadow-2xl max-h-80 overflow-y-auto py-1">
                {searchQuery.trim().length === 0 && filteredItems.length > 0 && (
                  <div className="sticky top-0 z-10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-secondary/70 border-b border-border/50">
                    Top / Recent Items
                  </div>
                )}
                {filteredItems.length === 0 ? (
                  <div className="py-5 text-center text-xs text-muted-foreground">
                    No matching items for "{searchQuery}"
                  </div>
                ) : (
                  filteredItems.slice(0, 20).map((it, idx) => {
                    const effStock = getEffectiveStock(it);
                    return (
                      <button
                        key={it.item_id || it.id}
                        ref={(el) => {
                          itemDropdownRefs.current[idx] = el;
                        }}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setItemHighlightIdx(idx)}
                        onClick={() => handlePickCatalogItem(it)}
                        className={cn(
                          'w-full px-3 py-2 text-left flex items-center justify-between gap-2 border-b border-border/40 text-xs transition-colors',
                          itemHighlightIdx === idx
                            ? 'bg-primary text-primary-foreground'
                            : 'hover:bg-secondary/50 text-foreground'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="font-bold truncate">
                            <HighlightMatch text={it.item_name || ''} query={searchQuery} />
                          </div>
                          <div className="text-[10px] opacity-80 flex items-center gap-2 font-mono">
                            {it.item_code && (
                              <span>
                                [<HighlightMatch text={it.item_code} query={searchQuery} />]
                              </span>
                            )}
                            {it.item_hsn_sac_code && (
                              <span>
                                HSN <HighlightMatch text={it.item_hsn_sac_code} query={searchQuery} />
                              </span>
                            )}
                            <span>Stock: {effStock}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono font-bold">
                          {getActiveCurrencySymbol()}{(it.item_sale_unit_price || 0).toFixed(2)}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-border overflow-hidden bg-secondary/40 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              title="Split Catalog + Cart"
              className={cn(
                'px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1',
                viewMode === 'split'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Split</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Full-Width Express Table"
              className={cn(
                'px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1',
                viewMode === 'table'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Express</span>
            </button>
          </div>
        </div>

        {/* Right: Multi-Cart Tabs + Hold / Recall */}
        <div className="flex items-center gap-1.5 shrink-0">
          {carts.map((cart, cIdx) => {
            const isActive = cart.id === activeCartId;
            return (
              <div
                key={cart.id}
                onClick={() => switchCartTab(cart.id)}
                className={cn(
                  'h-8 px-2.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all',
                  isActive
                    ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                    : 'border-border bg-secondary/40 text-muted-foreground hover:text-foreground'
                )}
              >
                <ShoppingCart className="w-3 h-3" />
                <span>#{cIdx + 1}</span>
                {cart.cartItems.length > 0 && (
                  <span
                    className={cn(
                      'px-1 rounded-full text-[10px] font-mono',
                      isActive ? 'bg-white/20 text-white' : 'bg-primary/15 text-primary'
                    )}
                  >
                    {cart.cartItems.length}
                  </span>
                )}
                {carts.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeCartTab(cart.id);
                    }}
                    className="opacity-70 hover:opacity-100 ml-0.5"
                    title="Close Cart Tab"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addNewCartTab}
            className="h-8 px-2 text-xs gap-1"
            title="Open New Parallel Customer Cart (F4)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Cart</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cartItems.length === 0}
            onClick={() => holdCurrentBill()}
            className="h-8 px-2.5 text-xs gap-1 text-amber-600 border-amber-500/30 hover:bg-amber-500/10"
            title="Hold Current Bill (F6)"
          >
            <PauseCircle className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Hold</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => toggleHeldBillsModal(true)}
            className="h-8 px-2.5 text-xs gap-1 relative"
            title="Recall Held Bills Queue (F7)"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Recall</span>
            {heldBills.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                {heldBills.length}
              </span>
            )}
          </Button>
        </div>
      </header>

      {/* Instant Post-Checkout Banner */}
      {lastCompletedTxn && lastReceiptSummary && (
        <div className="px-4 py-2 bg-emerald-500/15 border-b border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <div className="text-xs">
              <span className="font-extrabold text-emerald-800 dark:text-emerald-200">
                Bill {lastCompletedTxn.txn_ref_number_char} Completed!
              </span>{' '}
              <span className="text-muted-foreground font-mono">
                Total: {getActiveCurrencySymbol()}{lastCompletedTxn.txn_total_amount.toFixed(2)} • Paid: {getActiveCurrencySymbol()}
                {lastReceiptSummary.paidAmount.toFixed(2)}
                {lastReceiptSummary.changeReturned > 0
                  ? ` • Change: ${getActiveCurrencySymbol()}${lastReceiptSummary.changeReturned.toFixed(2)}`
                  : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setShowFullPrintModal(true);
              }}
              className="h-7 text-xs gap-1 bg-background"
            >
              <Printer className="w-3.5 h-3.5" /> Print Receipt
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleOpenLastWhatsApp}
              className="h-7 text-xs gap-1 bg-background text-emerald-700 border-emerald-500/40"
            >
              <MessageSquare className="w-3.5 h-3.5" /> Send WhatsApp
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleOpenLastEmail}
              className="h-7 text-xs gap-1 bg-background text-rose-600 border-rose-500/40"
              title="Send generated PDF directly by Email"
            >
              <Mail className="w-3.5 h-3.5" /> Email PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleDownloadLastReceiptPdf}
              className="h-7 text-xs gap-1 bg-background"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                dismissPostCheckoutBanner();
                barcodeInputRef.current?.focus();
              }}
              className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Next Customer →
            </Button>
          </div>
        </div>
      )}

      {/* 2. MAIN SPLIT TERMINAL WORKSPACE */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* LEFT PANE (~56%): SMART VISUAL ITEM CATALOG */}
        {viewMode === 'split' && (
          <section className="lg:w-[56%] flex flex-col border-b lg:border-b-0 lg:border-r border-border bg-secondary/10 min-h-0 overflow-hidden">
            {/* Horizontal Category Pills + Stock Filter */}
            <div className="px-3 py-2 border-b border-border bg-card/70 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 flex-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={cn(
                    'px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-colors',
                    selectedCategoryId === 'all'
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'bg-secondary text-muted-foreground hover:text-foreground'
                  )}
                >
                  All Items ({items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('frequent')}
                  className={cn(
                    'px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-1 transition-colors',
                    selectedCategoryId === 'frequent'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'bg-secondary text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Star className="w-3 h-3" /> Frequent
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.category_id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.category_id)}
                    className={cn(
                      'px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors',
                      selectedCategoryId === cat.category_id
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'bg-secondary text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {cat.category_name}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground cursor-pointer shrink-0 pl-2 border-l border-border">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="rounded border-border text-primary"
                />
                In Stock
              </label>
            </div>

            {/* Responsive Product Cards Grid */}
            <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 content-start">
              {catalogItems.map((it, idx) => {
                const effStock = getEffectiveStock(it);
                const itemId = Number(it.item_id || it.id);
                const inCartQty = cartQtyByItem.get(itemId) || 0;
                const accentTop = CATEGORY_PALETTE[(it.category_id || idx) % CATEGORY_PALETTE.length];

                return (
                  <button
                    key={itemId}
                    type="button"
                    onClick={() => handlePickCatalogItem(it)}
                    className={cn(
                      'relative text-left p-2.5 rounded-xl border border-border bg-card hover:border-primary hover:shadow-md transition-all flex flex-col justify-between gap-2 border-t-4 group',
                      accentTop,
                      inCartQty > 0 && 'ring-2 ring-primary/50 border-primary/60'
                    )}
                  >
                    {inCartQty > 0 && (
                      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-extrabold font-mono shadow-sm">
                        {inCartQty}×
                      </span>
                    )}

                    <div className="pr-7">
                      {it.item_code && (
                        <div className="text-[10px] font-mono text-muted-foreground truncate">
                          {it.item_code}
                        </div>
                      )}
                      <div className="text-xs font-bold text-foreground line-clamp-2 leading-snug mt-0.5 group-hover:text-primary transition-colors">
                        {it.item_name}
                      </div>
                    </div>

                    <div className="flex items-end justify-between gap-1 pt-1.5 border-t border-border/50">
                      <div>
                        <div className="text-sm font-extrabold font-mono text-primary leading-none">
                          {getActiveCurrencySymbol()}{(it.item_sale_unit_price || 0).toFixed(0)}
                        </div>
                        {it.item_mrp > (it.item_sale_unit_price || 0) && (
                          <div className="text-[10px] font-mono line-through text-muted-foreground mt-0.5">
                            {getActiveCurrencySymbol()}{it.item_mrp.toFixed(0)}
                          </div>
                        )}
                      </div>
                      <span
                        className={cn(
                          'text-[10px] font-mono font-bold px-1.5 py-0.5 rounded',
                          it.item_type === 2
                            ? 'bg-sky-500/10 text-sky-600'
                            : effStock > (it.item_min_stock_quantity || 5)
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : effStock > 0
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : 'bg-rose-500/15 text-rose-600'
                        )}
                      >
                        {it.item_type === 2
                          ? 'SVC'
                          : effStock <= 0
                            ? 'Out'
                            : `${effStock} ${it.base_unit_short_name || 'PCS'}`}
                      </span>
                    </div>
                  </button>
                );
              })}

              {catalogItems.length === 0 && (
                <div className="col-span-full py-16 text-center text-xs text-muted-foreground">
                  No matching products found. Adjust filters or search above.
                </div>
              )}
            </div>
          </section>
        )}

        {/* RIGHT PANE (~44% in split, 100% in express table): CART & CHECKOUT DOCK */}
        <section
          className={cn(
            'flex flex-col bg-card min-h-0 overflow-hidden',
            viewMode === 'split' ? 'lg:w-[44%]' : 'w-full'
          )}
        >
          {/* Compact Customer & Salesman Header Bar */}
          <div className="px-3 py-2 border-b border-border bg-secondary/20 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => toggleCustomerModal(true)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:border-primary text-left transition-colors min-w-0 max-w-[260px]"
              >
                <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground truncate">{customerName}</div>
                  {customerPhone && (
                    <div className="text-[10px] font-mono text-muted-foreground">{customerPhone}</div>
                  )}
                </div>
                <kbd className="text-[9px] font-mono bg-secondary px-1 rounded text-muted-foreground">F2</kbd>
              </button>

              {selectedCustomerId && (
                <div className="flex items-center gap-1.5">
                  <Badge
                    variant={customerBalance > 0 ? 'outline' : 'secondary'}
                    className="text-[10px] font-mono"
                  >
                    Bal: {getActiveCurrencySymbol()}{Math.abs(customerBalance).toFixed(0)}
                  </Badge>
                  {loyaltyEnabled && (
                    <Badge variant="success" className="text-[10px] font-mono">
                      Pts: {customerLoyaltyPoints}
                    </Badge>
                  )}
                  <button
                    type="button"
                    onClick={() => setCustomer(null, '', '')}
                    className="text-muted-foreground hover:text-foreground"
                    title="Reset to Walk-in Customer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {salesmen.length > 0 && (
                <ModernSelect
                  value={salesmanId || ''}
                  onChange={(e) => setSalesmanId(e.target.value ? Number(e.target.value) : null)}
                  className="h-7 px-2 rounded-md border border-border bg-background text-[11px] font-semibold outline-none"
                  title="Assign Salesman"
                >
                  <option value="">Biller Only</option>
                  {salesmen.map((sm) => (
                    <option key={sm.salesman_id} value={sm.salesman_id}>
                      {sm.name}
                    </option>
                  ))}
                </ModernSelect>
              )}
              {cartItems.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm('Clear items from active cart?')) clearCart();
                  }}
                  className="h-7 px-2 text-xs text-rose-500 hover:bg-rose-500/10"
                >
                  Clear
                </Button>
              )}
            </div>
          </div>

          {/* Scrollable Cart Line-Items Area */}
          <div className="flex-1 overflow-y-auto overflow-x-auto divide-y divide-border/50">
            {cartItems.length === 0 ? (
              <div className="h-full min-h-[160px] flex flex-col items-center justify-center p-6 text-center text-muted-foreground">
                <Barcode className="w-8 h-8 opacity-40 mb-2" />
                <p className="text-xs font-bold text-foreground">Cart is Ready</p>
                <p className="text-[11px] mt-0.5 max-w-xs">
                  Scan a barcode in <kbd className="px-1 bg-secondary rounded font-mono">F1</kbd> or tap any item card on the left.
                </p>
              </div>
            ) : viewMode === 'table' ? (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-secondary/80 text-[10px] uppercase tracking-wider text-muted-foreground font-bold border-b border-border z-10">
                  <tr>
                    <th className="py-2 pl-3 w-8">#</th>
                    <th className="py-2 px-2">Item &amp; Meta</th>
                    <th className="py-2 px-2 text-center w-28">Qty</th>
                    <th className="py-2 px-2 text-right w-24">Rate ({getActiveCurrencySymbol()})</th>
                    <th className="py-2 px-2 text-right w-20">Disc %</th>
                    <th className="py-2 px-2 text-right w-20">Tax</th>
                    <th className="py-2 px-3 text-right w-28">Line Total</th>
                    <th className="py-2 pr-3 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {cartItems.map((ci, idx) => (
                    <tr key={ci.id} className="hover:bg-secondary/20">
                      <td className="py-2 pl-3 font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="py-2 px-2">
                        <div className="font-bold text-foreground">{ci.item_name}</div>
                        <div className="text-[10px] font-mono text-muted-foreground flex flex-wrap gap-2">
                          {ci.item_code && <span>[{ci.item_code}]</span>}
                          <span>GST {ci.tax_rate}%</span>
                          {ci.batch_number && <span className="text-amber-600">Batch: {ci.batch_number}</span>}
                          {ci.mrp > ci.priceperunit && (
                            <span className="text-emerald-600 font-semibold">
                              Saved {getActiveCurrencySymbol()}{((ci.mrp - ci.priceperunit) * ci.quantity).toFixed(0)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => (ci.quantity > 1 ? updateItemQty(idx, ci.quantity - 1) : removeItem(idx))}
                            className="w-6 h-6 rounded border border-border bg-secondary/50 flex items-center justify-center"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={ci.quantity}
                            onChange={(e) => updateItemQty(idx, parseFloat(e.target.value) || 0.01)}
                            className="bgs-input-square w-11 h-6 text-center bg-background border border-border text-xs font-mono font-bold outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateItemQty(idx, ci.quantity + 1)}
                            className="w-6 h-6 rounded border border-border bg-secondary/50 flex items-center justify-center"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          readOnly={!allowPosPriceEdit}
                          value={ci.priceperunit}
                          onChange={(e) => allowPosPriceEdit && updateItemPrice(idx, parseFloat(e.target.value) || 0)}
                          className={cn(
                            'bgs-input-square w-20 h-7 text-right px-1.5 bg-background border border-border font-mono outline-none',
                            !allowPosPriceEdit && 'opacity-70 cursor-not-allowed bg-secondary/40'
                          )}
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={maxPosDiscountPct}
                          value={ci.discount_percent}
                          onChange={(e) => updateItemDiscount(idx, parseFloat(e.target.value) || 0)}
                          className="bgs-input-square w-14 h-7 text-right px-1.5 bg-background border border-border font-mono outline-none"
                        />
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-muted-foreground">
                        {getActiveCurrencySymbol()}{ci.taxAmount.toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-extrabold text-foreground">
                        {getActiveCurrencySymbol()}{ci.lineTotal.toFixed(2)}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          className="p-1 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              cartItems.map((ci, idx) => {
                const lineMrpSave =
                  ci.mrp > ci.priceperunit ? (ci.mrp - ci.priceperunit) * ci.quantity : 0;
                return (
                  <div key={ci.id} className="px-3 py-2 hover:bg-secondary/20 transition-colors space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono text-muted-foreground">{idx + 1}.</span>
                          <span className="text-xs font-bold text-foreground truncate">{ci.item_name}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground font-mono mt-0.5 pl-3.5">
                          {ci.hsn_sac_code && <span>HSN {ci.hsn_sac_code}</span>}
                          <span>GST {ci.tax_rate}%</span>
                          {ci.batch_number && <span className="text-amber-600">Batch: {ci.batch_number}</span>}
                          {lineMrpSave > 0 && (
                            <span className="px-1 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                              Saved {getActiveCurrencySymbol()}{lineMrpSave.toFixed(0)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-extrabold font-mono text-foreground">
                          {getActiveCurrencySymbol()}{ci.lineTotal.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          className="text-muted-foreground hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pl-3.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => (ci.quantity > 1 ? updateItemQty(idx, ci.quantity - 1) : removeItem(idx))}
                          className="w-6 h-6 rounded border border-border bg-secondary/50 hover:bg-secondary flex items-center justify-center"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={ci.quantity}
                          onChange={(e) => updateItemQty(idx, parseFloat(e.target.value) || 0.01)}
                          className="w-12 h-6 text-center bg-background border border-border rounded text-xs font-mono font-bold outline-none focus:border-primary"
                        />
                        <button
                          type="button"
                          onClick={() => updateItemQty(idx, ci.quantity + 1)}
                          className="w-6 h-6 rounded border border-border bg-secondary/50 hover:bg-secondary flex items-center justify-center"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        <label className="flex items-center gap-1 text-muted-foreground">
                          <span>{getActiveCurrencySymbol()}</span>
                          <input
                            type="number"
                            readOnly={!allowPosPriceEdit}
                            value={ci.priceperunit}
                            onChange={(e) => allowPosPriceEdit && updateItemPrice(idx, parseFloat(e.target.value) || 0)}
                            className={cn(
                              'w-16 h-6 px-1 text-right bg-background border border-border rounded font-mono text-foreground outline-none',
                              !allowPosPriceEdit && 'opacity-70 cursor-not-allowed'
                            )}
                          />
                        </label>
                        <label className="flex items-center gap-1 text-muted-foreground">
                          <span>Disc%</span>
                          <input
                            type="number"
                            min={0}
                            max={maxPosDiscountPct}
                            value={ci.discount_percent}
                            onChange={(e) => updateItemDiscount(idx, parseFloat(e.target.value) || 0)}
                            className="w-12 h-6 px-1 text-right bg-background border border-border rounded font-mono text-foreground outline-none"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* STICKY BOTTOM CHECKOUT & MULTI-TENDER DOCK */}
          <div className="border-t border-border bg-secondary/20 p-3 space-y-2.5 shrink-0">
            {error && (
              <div className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-[11px] font-semibold">
                {error}
              </div>
            )}

            {/* Quick Adjustments Strip */}
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowAdjustments((v) => !v)}
                  className="px-2 py-1 rounded-md border border-border bg-background hover:bg-secondary font-semibold flex items-center gap-1 text-foreground"
                >
                  <Percent className="w-3 h-3 text-primary" />
                  {showAdjustments ? 'Hide Extras' : 'Discount / Extra / Note'}
                </button>
                {totals.totalMrpSavings > 0 && (
                  <Badge variant="success" className="text-[10px] font-mono">
                    MRP Savings: {getActiveCurrencySymbol()}{totals.totalMrpSavings.toFixed(0)}
                  </Badge>
                )}
              </div>
              <span className="font-mono text-muted-foreground">
                {totals.itemCount} items • {totals.totalUnits} qty
              </span>
            </div>

            {showAdjustments && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-2.5 rounded-xl border border-border bg-background text-xs">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-muted-foreground">Bill Discount</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountMode((m) => (m === 'pct' ? 'amt' : 'pct'));
                        setBillDiscount(0, 0);
                      }}
                      className="text-[10px] text-primary font-bold"
                    >
                      {discountMode === 'pct' ? '% Mode' : `${getActiveCurrencySymbol()} Mode`}
                    </button>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={discountMode === 'pct' ? maxPosDiscountPct : undefined}
                    value={discountMode === 'pct' ? billDiscountPercent || '' : billDiscountAmount || ''}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      if (discountMode === 'pct') setBillDiscount(v, 0);
                      else setBillDiscount(0, v);
                    }}
                    placeholder={discountMode === 'pct' ? `Max ${maxPosDiscountPct}%` : `Flat ${getActiveCurrencySymbol()}`}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-muted-foreground block mb-1">
                    Packing / Extra ({getActiveCurrencySymbol()})
                  </span>
                  <Input
                    type="number"
                    min={0}
                    value={extraChargeAmount || ''}
                    onChange={(e) => setExtraCharge(parseFloat(e.target.value) || 0)}
                    placeholder={`${getActiveCurrencySymbol()}0`}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <span className="text-[10px] font-bold text-muted-foreground block mb-1">
                    {loyaltyEnabled && selectedCustomerId && customerLoyaltyPoints >= loyaltyMinRedeem
                      ? `Redeem Pts (Avail ${customerLoyaltyPoints})`
                      : 'Bill Note'}
                  </span>
                  {loyaltyEnabled && selectedCustomerId && customerLoyaltyPoints >= loyaltyMinRedeem ? (
                    <Input
                      type="number"
                      min={0}
                      max={customerLoyaltyPoints}
                      value={loyaltyPointsRedeemed || ''}
                      onChange={(e) => setLoyaltyRedeem(Math.min(customerLoyaltyPoints, parseInt(e.target.value || '0', 10) || 0))}
                      placeholder="Points"
                      className="h-7 text-xs font-mono"
                    />
                  ) : (
                    <Input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Remark..."
                      className="h-7 text-xs"
                    />
                  )}
                </div>
              </div>
            )}

            {/* Subtotals & Grand Total Row */}
            <div className="px-3 py-2 rounded-xl bg-background border border-border flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-muted-foreground space-y-0.5 font-mono">
                <div>
                  Sub: {getActiveCurrencySymbol()}{totals.subtotalTaxable.toFixed(2)} • GST: {getActiveCurrencySymbol()}{totals.totalTax.toFixed(2)}
                </div>
                {(totals.billDiscount > 0 || totals.extraCharges > 0 || totals.roundOffAmount !== 0) && (
                  <div>
                    {totals.billDiscount > 0 && <span>Disc: -{getActiveCurrencySymbol()}{totals.billDiscount.toFixed(2)} </span>}
                    {totals.extraCharges > 0 && <span>Extra: +{getActiveCurrencySymbol()}{totals.extraCharges.toFixed(2)} </span>}
                    {totals.roundOffAmount !== 0 && (
                      <span>
                        Rnd: {totals.roundOffAmount > 0 ? '+' : ''}
                        {totals.roundOffAmount.toFixed(2)}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase tracking-wider font-bold text-muted-foreground block">
                  GRAND TOTAL
                </span>
                <span className="text-2xl font-black font-mono text-primary leading-none">
                  {getActiveCurrencySymbol()}{totals.grandTotal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                {(() => {
                  if (posSettings.currency_multi_enabled !== '1' || posSettings.currency_enable_pos === '0') {
                    return null;
                  }
                  const baseMeta = getBaseCurrencyMeta(posSettings);
                  const fxCfg = getActiveCurrenciesList(posSettings).find(
                    (c) => c.code.toUpperCase() === selectedCurrencyCode.toUpperCase()
                  );
                  if (!fxCfg || fxCfg.code.toUpperCase() === baseMeta.code.toUpperCase()) return null;
                  const effectiveRate = fxExchangeRate > 0 ? fxExchangeRate : fxCfg.rateToInr;
                  const fxVal = effectiveRate > 0 ? totals.grandTotal / effectiveRate : totals.grandTotal;
                  return (
                    <span className="block text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums">
                      {formatAmountInMeta(fxVal, { symbol: fxCfg.symbol, decimals: fxCfg.decimals ?? baseMeta.decimals, locale: 'en-US' })} • Base {formatAmountInMeta(totals.grandTotal, baseMeta)}
                    </span>
                  );
                })()}
              </div>
            </div>

            {posSettings.currency_multi_enabled === '1' && posSettings.currency_enable_pos !== '0' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">FX Currency</span>
                <CurrencySelectorPill
                  scope="pos"
                  selectedCode={selectedCurrencyCode}
                  onChangeCode={handlePosCurrencyChange}
                  amountInBase={totals.grandTotal}
                  exchangeRate={fxExchangeRate}
                  onChangeExchangeRate={setFxExchangeRate}
                  compact
                />
              </div>
            )}

            {/* Payment Settlement Toggle (Default: Received / Paid in Full, optional Mark as Unpaid) */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-background border border-border">
              <span className="text-[11px] font-bold text-muted-foreground">Payment Status</span>
              <div className="inline-flex bg-secondary/70 p-0.5 rounded-md border border-border text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setIsCreditSale(false)}
                  className={cn(
                    'px-2.5 py-1 rounded transition-all',
                    !isCreditSale && tenderMode !== 'credit'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  Received (Paid)
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreditSale(true)}
                  className={cn(
                    'px-2.5 py-1 rounded transition-all',
                    isCreditSale || tenderMode === 'credit'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  Mark as Unpaid
                </button>
              </div>
            </div>

            {/* 5-Button Payment Tender Bar */}
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: 'cash', label: 'Cash', keyHint: 'F8', icon: Banknote, disabled: false },
                  { id: 'upi', label: 'UPI / QR', keyHint: 'F9', icon: Smartphone, disabled: false },
                  { id: 'card', label: 'Card', keyHint: 'F10', icon: CreditCard, disabled: false },
                  {
                    id: 'credit',
                    label: 'Unpaid',
                    keyHint: 'F11',
                    icon: Users,
                    disabled: false,
                  },
                  { id: 'split', label: 'Split', keyHint: 'F12', icon: Split, disabled: false },
                ] as Array<{ id: POSTenderMode; label: string; keyHint: string; icon: any; disabled: boolean }>
              ).map((m) => {
                const Icon = m.icon;
                const active = tenderMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={m.disabled}
                    onClick={() => setTenderMode(m.id)}
                    title={m.disabled ? 'Select a Customer (F2) to enable Credit sale' : `${m.label} (${m.keyHint})`}
                    className={cn(
                      'py-1.5 px-1 rounded-lg border flex flex-col items-center gap-0.5 text-[11px] font-bold transition-all disabled:opacity-40',
                      active
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <div className="flex items-center gap-1">
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </div>
                    <span className="text-[9px] font-mono opacity-75">{m.keyHint}</span>
                  </button>
                );
              })}
            </div>

            {/* Mode-Specific Tender Area */}
            {tenderMode === 'cash' && (
              <div className="p-2.5 rounded-xl border border-border bg-background space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-[11px] font-bold text-muted-foreground whitespace-nowrap">
                      Cash Tendered ({getActiveCurrencySymbol()})
                    </span>
                    <input
                      ref={tenderedInputRef}
                      type="number"
                      min={0}
                      step="any"
                      value={tenderedCash || ''}
                      onChange={(e) => setTenderedCash(parseFloat(e.target.value) || 0)}
                      placeholder={String(totals.grandTotal)}
                      className="w-full h-8 px-2.5 bg-secondary/30 border border-border focus:border-primary rounded-lg text-sm font-mono font-bold outline-none"
                    />
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[10px] text-muted-foreground block">Change Return</span>
                    <span className="text-sm font-extrabold font-mono text-emerald-600">
                      {getActiveCurrencySymbol()}{totals.changeDue.toFixed(2)}
                    </span>
                  </div>
                </div>
                {showQuickTenders && (
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setTenderedCash(totals.grandTotal)}
                      className="px-2 py-0.5 rounded bg-primary/10 text-primary text-[11px] font-bold font-mono"
                    >
                      Exact {getActiveCurrencySymbol()}{totals.grandTotal}
                    </button>
                    {denominationOptions.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTenderedCash(tenderedCash + amt)}
                        className="px-2 py-0.5 rounded border border-border bg-secondary/40 hover:bg-secondary text-[11px] font-mono font-semibold"
                      >
                        +{getActiveCurrencySymbol()}{amt}
                      </button>
                    ))}
                    {tenderedCash > 0 && (
                      <button
                        type="button"
                        onClick={() => setTenderedCash(0)}
                        className="px-2 py-0.5 rounded text-[11px] text-muted-foreground hover:text-foreground ml-auto"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {tenderMode === 'upi' && (
              <div className="p-2.5 rounded-xl border border-border bg-background flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-primary" />
                    Scan to Pay via UPI
                  </div>
                  <div className="text-[11px] font-mono text-muted-foreground">
                    {resolvedUpi.upiId || 'Configure Business UPI ID in Settings -> Print'}
                  </div>
                  <div className="text-sm font-extrabold font-mono text-primary">
                    {getActiveCurrencySymbol()}{totals.grandTotal.toFixed(2)}
                  </div>
                </div>
                {liveUpiQrDataUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      useQrLightboxStore.getState().openQrLightbox({
                        title: `POS UPI Payment QR — ${getActiveCurrencySymbol()}${totals.grandTotal.toFixed(2)}`,
                        subtitle: activeCompany?.name || 'Counter Checkout',
                        value: resolvedUpi.upiId
                          ? generateUpiUrl({
                              upiId: resolvedUpi.upiId,
                              payeeName: activeCompany?.name || 'Store',
                              amount: totals.grandTotal,
                            })
                          : undefined,
                        src: liveUpiQrDataUrl,
                        captionText: resolvedUpi.upiId || '',
                        shareMessage: `Please pay ${getActiveCurrencySymbol()}${totals.grandTotal.toFixed(2)} via UPI to ${resolvedUpi.upiId}`,
                        fileName: `pos-upi-${totals.grandTotal.toFixed(0)}`,
                      })
                    }
                    title="Click to enlarge QR for customer screen scan"
                    className="group relative rounded-lg border border-border bg-white p-0.5 shrink-0 hover:ring-2 hover:ring-primary/60 cursor-pointer"
                  >
                    <img
                      src={liveUpiQrDataUrl}
                      alt="POS UPI QR"
                      className="w-20 h-20 rounded-md object-contain"
                    />
                    <span className="absolute bottom-1 right-1 bg-slate-900/80 text-white text-[8px] font-bold px-1 rounded opacity-85 group-hover:opacity-100">
                      Zoom
                    </span>
                  </button>
                ) : (
                  <div className="w-20 h-20 rounded-lg border border-dashed border-border flex items-center justify-center text-[10px] text-muted-foreground text-center p-1">
                    Set UPI ID
                  </div>
                )}
              </div>
            )}

            {(tenderMode === 'credit' || isCreditSale) && (
              <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/5 space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1">
                    <span className="text-[10px] font-bold text-muted-foreground block">
                      Part-Payment Received Now ({getActiveCurrencySymbol()}) — Leave 0 for Full Unpaid
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={totals.grandTotal}
                      value={customPaidAmount ?? 0}
                      onChange={(e) => setCustomPaidAmount(parseFloat(e.target.value) || 0)}
                      className="h-8 font-mono font-bold mt-0.5 bg-background"
                    />
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-muted-foreground block">Unpaid Balance Due</span>
                    <span className="text-sm font-extrabold font-mono text-rose-500">
                      {getActiveCurrencySymbol()}{totals.balanceDue.toFixed(2)}
                    </span>
                  </div>
                </div>
                {!selectedCustomerId && (
                  <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                    Walk-in Unpaid Bill — press F2 if you want to link a customer ledger account.
                  </div>
                )}
              </div>
            )}

            {tenderMode === 'split' && (
              <div className="p-2.5 rounded-xl border border-border bg-background space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-muted-foreground block">Cash ({getActiveCurrencySymbol()})</span>
                    <Input
                      type="number"
                      min={0}
                      value={splitTenders.cash || ''}
                      onChange={(e) => setSplitTenders({ cash: parseFloat(e.target.value) || 0 })}
                      className="h-7 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-muted-foreground block">UPI / QR ({getActiveCurrencySymbol()})</span>
                    <Input
                      type="number"
                      min={0}
                      value={splitTenders.upi || ''}
                      onChange={(e) => setSplitTenders({ upi: parseFloat(e.target.value) || 0 })}
                      className="h-7 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-muted-foreground block">Card ({getActiveCurrencySymbol()})</span>
                    <Input
                      type="number"
                      min={0}
                      value={splitTenders.card || ''}
                      onChange={(e) => setSplitTenders({ card: parseFloat(e.target.value) || 0 })}
                      className="h-7 text-xs font-mono font-bold"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span>
                    Split Sum: <strong>{getActiveCurrencySymbol()}{totals.splitSum.toFixed(2)}</strong> / {getActiveCurrencySymbol()}{totals.grandTotal.toFixed(2)}
                  </span>
                  {totals.splitSum < totals.grandTotal ? (
                    <span className="text-rose-500 font-bold">
                      Short: {getActiveCurrencySymbol()}{(totals.grandTotal - totals.splitSum).toFixed(2)}
                    </span>
                  ) : (
                    <span className="text-emerald-600 font-bold">
                      Change: {getActiveCurrencySymbol()}{totals.changeDue.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Primary Checkout Buttons */}
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={cartItems.length === 0 || isProcessing}
                onClick={() => triggerCheckout(false)}
                className="h-10 text-xs font-bold"
              >
                {isProcessing ? 'Saving...' : 'Save'}
              </Button>
              <Button
                type="button"
                disabled={cartItems.length === 0 || isProcessing}
                onClick={() => triggerCheckout(true)}
                className="col-span-2 h-10 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold gap-1.5 shadow-sm"
              >
                <Printer className="w-4 h-4" />
                <span>{isProcessing ? 'Saving...' : 'Save & Print [Ctrl+Enter]'}</span>
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* 3. BOTTOM F1-F12 KEYBOARD SHORTCUT LEGEND */}
      <footer className="px-3 py-1.5 border-t border-border bg-card text-[10px] font-mono text-muted-foreground flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span>
            <strong className="text-foreground">F1</strong> Scan/Search
          </span>
          <span>
            <strong className="text-foreground">F2</strong> Customer
          </span>
          <span>
            <strong className="text-foreground">F4</strong> New Cart
          </span>
          <span>
            <strong className="text-foreground">F6</strong> Hold
          </span>
          <span>
            <strong className="text-foreground">F7</strong> Recall
          </span>
          <span>
            <strong className="text-foreground">F8</strong> Cash
          </span>
          <span>
            <strong className="text-foreground">F9</strong> UPI
          </span>
          <span>
            <strong className="text-foreground">F10</strong> Card
          </span>
          <span>
            <strong className="text-foreground">F11</strong> Unpaid
          </span>
          <span>
            <strong className="text-foreground">F12</strong> Split
          </span>
          <span>
            <strong className="text-foreground">Ctrl+Enter</strong> Save &amp; Print
          </span>
        </div>
        <span>{activeCompany?.name || 'BGS POS Terminal'}</span>
      </footer>

      {/* F2 Customer Directory & Quick Add Modal */}
      <Modal
        isOpen={isCustomerModalOpen}
        onClose={() => {
          toggleCustomerModal(false);
          setQuickAddCustomerOpen(false);
        }}
        title="Select POS Customer (F2)"
        size="md"
      >
        {quickAddCustomerOpen ? (
          <form onSubmit={handleQuickCreateCustomer} className="space-y-3">
            <div>
              <label className="text-xs font-bold block mb-1">Customer Name *</label>
              <Input
                autoFocus
                required
                value={quickCustName}
                onChange={(e) => setQuickCustName(e.target.value)}
                placeholder="e.g. Ramesh Kumar"
              />
            </div>
            <div>
              <label className="text-xs font-bold block mb-1">Mobile / WhatsApp Number</label>
              <Input
                value={quickCustPhone}
                onChange={(e) => setQuickCustPhone(e.target.value)}
                placeholder="10-digit mobile number"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setQuickAddCustomerOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save &amp; Select</Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  onKeyDown={(e) => {
                    const count = modalFilteredCustomers.length + 1;
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setModalCustomerIdx((p) => (p + 1) % count);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setModalCustomerIdx((p) => (p - 1 + count) % count);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (modalCustomerIdx === 0) {
                        setCustomer(null, '', '');
                      } else {
                        const p = modalFilteredCustomers[modalCustomerIdx - 1];
                        if (p) {
                          setCustomer(
                            p.name_id ?? null,
                            p.full_name,
                            p.phone_number || '',
                            p.amount || 0,
                            0
                          );
                        }
                      }
                      toggleCustomerModal(false);
                      setCustomerSearch('');
                      barcodeInputRef.current?.focus();
                    }
                  }}
                  placeholder="Search customer by name or phone..."
                  className="w-full h-9 pl-9 pr-3 bg-background border border-border rounded-lg text-xs outline-none focus:border-primary"
                />
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setQuickAddCustomerOpen(true)}
                className="h-9 gap-1 shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" /> Quick Add
              </Button>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-border/50 border border-border rounded-xl">
              <button
                ref={(el) => {
                  modalPartyRowRefs.current[0] = el;
                }}
                type="button"
                onClick={() => {
                  setCustomer(null, '', '');
                  toggleCustomerModal(false);
                  barcodeInputRef.current?.focus();
                }}
                className={cn(
                  'w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between',
                  modalCustomerIdx === 0 ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary/40'
                )}
              >
                <span className="font-bold">Walk-in / Cash Sale</span>
                <span className="text-[10px] opacity-80">Default</span>
              </button>
              {modalFilteredCustomers.map((p: Party, idx: number) => (
                <button
                  key={p.name_id}
                  ref={(el) => {
                    modalPartyRowRefs.current[idx + 1] = el;
                  }}
                  type="button"
                  onClick={() => {
                    setCustomer(p.name_id ?? null, p.full_name, p.phone_number || '', p.amount || 0, 0);
                    toggleCustomerModal(false);
                    barcodeInputRef.current?.focus();
                  }}
                  className={cn(
                    'w-full px-3.5 py-2 text-left text-xs flex items-center justify-between',
                    modalCustomerIdx === idx + 1 ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary/40'
                  )}
                >
                  <div>
                    <div className="font-bold">{p.full_name}</div>
                    <div className="text-[10px] opacity-75 font-mono">{p.phone_number || 'No phone'}</div>
                  </div>
                  <span className="font-mono font-bold">{getActiveCurrencySymbol()}{Math.abs(p.amount || 0).toFixed(0)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Held Bills Recall Modal (F7) */}
      <Modal
        isOpen={isHeldBillsModalOpen}
        onClose={() => toggleHeldBillsModal(false)}
        title={`Held Bills Queue (${heldBills.length})`}
        size="md"
      >
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {heldBills.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              No held bills in queue. Press <kbd className="px-1 bg-secondary rounded font-mono">F6</kbd> during billing to park a cart.
            </div>
          ) : (
            heldBills.map((hb, idx) => (
              <div
                key={hb.id}
                ref={(el) => {
                  heldBillRowRefs.current[idx] = el;
                }}
                className="p-3 rounded-xl border border-border bg-secondary/20 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-bold text-foreground">
                    {hb.customerName}{' '}
                    <span className="text-[10px] font-mono text-muted-foreground">({hb.heldAt})</span>
                  </div>
                  <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
                    {hb.items.length} items • {getActiveCurrencySymbol()}{hb.grandTotal.toFixed(2)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      recallHeldBill(hb.id);
                      barcodeInputRef.current?.focus();
                    }}
                  >
                    Recall
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => deleteHeldBill(hb.id)}
                    className="text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Batch / Expiry Selector Modal when billing batch-tracked items */}
      <Modal
        isOpen={Boolean(batchPickerItem)}
        onClose={() => setBatchPickerItem(null)}
        title={`Select Batch for ${batchPickerItem?.item_name || ''}`}
        size="sm"
      >
        {batchPickerItem && (
          <div className="space-y-2">
            {batches
              .filter(
                (b) =>
                  Number(b.item_id) === Number(batchPickerItem.item_id || batchPickerItem.id) &&
                  (Number(b.available_qty) || 0) > 0 &&
                  (!storeId || Number(b.store_id) === storeId)
              )
              .map((b) => (
                <button
                  key={b.batch_id}
                  type="button"
                  onClick={() => {
                    addItemByBarcodeOrItem(batchPickerItem, 1, {
                      batchNumber: b.batch_number,
                      expiryDate: b.expiry_date || undefined,
                    });
                    setBatchPickerItem(null);
                    barcodeInputRef.current?.focus();
                  }}
                  className="w-full p-2.5 rounded-lg border border-border hover:border-primary hover:bg-primary/5 text-left flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold font-mono">Batch: {b.batch_number}</div>
                    {b.expiry_date && (
                      <div className="text-[10px] text-muted-foreground">Exp: {b.expiry_date}</div>
                    )}
                  </div>
                  <Badge variant="success" className="font-mono">
                    Qty: {b.available_qty}
                  </Badge>
                </button>
              ))}
            <Button
              type="button"
              variant="outline"
              className="w-full text-xs"
              onClick={() => {
                addItemByBarcodeOrItem(batchPickerItem, 1);
                setBatchPickerItem(null);
                barcodeInputRef.current?.focus();
              }}
            >
              Bill Without Specific Batch
            </Button>
          </div>
        )}
      </Modal>

      {/* Shift & Cash Drawer Modal */}
      <POSShiftModal />

      {/* Receipt Print Preview / Direct Print Modal */}
      <InvoicePrintPreviewModal
        transaction={lastCompletedTxn}
        isOpen={isReceiptModalOpen || showFullPrintModal}
        forceMode={printConfig.posDefaultPrintMode || 'thermal'}
        onClose={() => {
          closeReceiptModal();
          setShowFullPrintModal(false);
          barcodeInputRef.current?.focus();
        }}
      />

      {/* Exit Confirmation Modal */}
      <CloseVoucherConfirmModal
        isOpen={showCloseConfirm}
        title="Exit POS Terminal?"
        message="You have active items in your cart. Exit without completing or holding this bill?"
        onCancel={() => setShowCloseConfirm(false)}
        onConfirm={() => {
          setShowCloseConfirm(false);
          leavePOS();
        }}
      />
    </div>
  );
};
