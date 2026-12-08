import { create } from 'zustand';
import { Item } from '../types/item';
import {
  CreateSalesTransactionInput,
  SalesTransaction,
  TXN_SUB_TYPE_POS,
  TXN_TYPE_SALE_INVOICE,
} from '../types/transaction';
import { calculateInvoice, calculateLineItem, round2 } from '../utils/gst-calculator';
import { useAppSettingsStore } from './settings.store';
import {
  buildCurrencyNoteTag,
  getActiveCurrenciesList,
  getActiveCurrencySymbol,
  getBaseCurrencyMeta,
} from '../utils/currency';

export type POSTenderMode = 'cash' | 'upi' | 'card' | 'credit' | 'split';

export interface SplitTenders {
  cash: number;
  upi: number;
  card: number;
}

export interface POSCartItem {
  id: string; // unique client key
  item_id?: number;
  item_name: string;
  item_code?: string;
  quantity: number;
  priceperunit: number;
  mrp: number;
  discount_percent: number;
  tax_rate: number;
  lineitem_tax_id?: number;
  lineitem_tax_type: 1 | 2;
  cess_percent: number;
  cess_per_unit: number;
  unit_name?: string;
  lineitem_unit_id?: number;
  hsn_sac_code?: string;
  batch_number?: string;
  expiry_date?: string;
  serial_number?: string;
  // Computed live line totals
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface POSCartTab {
  id: string;
  label: string;
  cartItems: POSCartItem[];
  selectedCustomerId: number | null;
  customerName: string;
  customerPhone: string;
  customerBalance: number;
  customerLoyaltyPoints: number;
  salesmanId: number | null;
  tenderMode: POSTenderMode;
  paymentModeId: number; // 1=Cash, 4=UPI, 5=Card
  splitTenders: SplitTenders;
  tenderedCash: number;
  billDiscountPercent: number;
  billDiscountAmount: number;
  extraChargeAmount: number;
  extraChargeLabel: string;
  loyaltyPointsRedeemed: number;
  notes: string;
  isCreditSale: boolean;
  customPaidAmount: number | null;
}

export interface HeldBill {
  id: string;
  heldAt: string;
  customerName: string;
  customerPhone?: string;
  customerId: number | null;
  customerBalance?: number;
  items: POSCartItem[];
  billDiscountPercent?: number;
  billDiscountAmount?: number;
  extraChargeAmount?: number;
  notes?: string;
  grandTotal: number;
}

export interface POSShiftCashMovement {
  id: string;
  type: 'CASH_IN' | 'CASH_DROP';
  amount: number;
  reason: string;
  timestamp: string;
}

export interface POSShiftState {
  isOpen: boolean;
  openedAt: string | null;
  openedBy: string;
  openingFloat: number;
  cashSalesTotal: number;
  upiSalesTotal: number;
  cardSalesTotal: number;
  creditSalesTotal: number;
  totalBillsCount: number;
  movements: POSShiftCashMovement[];
  lastClosedZReport?: {
    closedAt: string;
    openedAt: string;
    openingFloat: number;
    expectedCash: number;
    countedCash: number;
    variance: number;
    cashSalesTotal: number;
    upiSalesTotal: number;
    cardSalesTotal: number;
    creditSalesTotal: number;
    totalBillsCount: number;
  } | null;
}

export interface POSReceiptSummary {
  txn: SalesTransaction;
  tenderMode: POSTenderMode;
  paidAmount: number;
  changeReturned: number;
  totalMrpSavings: number;
  splitBreakdown?: SplitTenders | null;
}

const HELD_BILLS_STORAGE_KEY = 'bgs_pos_held_bills_v1';
const SHIFT_STORAGE_KEY = 'bgs_pos_shift_state_v1';

function loadInitialHeldBills(): HeldBill[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(HELD_BILLS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHeldBills(list: HeldBill[]) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(HELD_BILLS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

function loadInitialShift(): POSShiftState {
  const defaultShift: POSShiftState = {
    isOpen: false,
    openedAt: null,
    openedBy: 'Counter',
    openingFloat: 0,
    cashSalesTotal: 0,
    upiSalesTotal: 0,
    cardSalesTotal: 0,
    creditSalesTotal: 0,
    totalBillsCount: 0,
    movements: [],
    lastClosedZReport: null,
  };
  if (typeof localStorage === 'undefined') return defaultShift;
  try {
    const raw = localStorage.getItem(SHIFT_STORAGE_KEY);
    if (!raw) return defaultShift;
    return { ...defaultShift, ...JSON.parse(raw) };
  } catch {
    return defaultShift;
  }
}

function persistShift(shift: POSShiftState) {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SHIFT_STORAGE_KEY, JSON.stringify(shift));
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined' && window.api?.setSetting) {
    void window.api.setSetting('pos_active_shift_json', JSON.stringify(shift)).catch(() => undefined);
  }
}

function createEmptyCartTab(index: number): POSCartTab {
  return {
    id: `cart-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: `Cart #${index}`,
    cartItems: [],
    selectedCustomerId: null,
    customerName: 'Walk-in / Cash Sale',
    customerPhone: '',
    customerBalance: 0,
    customerLoyaltyPoints: 0,
    salesmanId: null,
    tenderMode: 'cash',
    paymentModeId: 1,
    splitTenders: { cash: 0, upi: 0, card: 0 },
    tenderedCash: 0,
    billDiscountPercent: 0,
    billDiscountAmount: 0,
    extraChargeAmount: 0,
    extraChargeLabel: 'Packing / Delivery',
    loyaltyPointsRedeemed: 0,
    notes: '',
    isCreditSale: false,
    customPaidAmount: null,
  };
}

function playBarcodeBeep() {
  const appSettings = useAppSettingsStore.getState().settings;
  if (appSettings.pos_beep_on_scan === '0' || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
      setTimeout(() => {
        void ctx.close().catch(() => undefined);
      }, 120);
    }
  } catch {
    // ignore audio errors
  }
}

export interface POSState {
  carts: POSCartTab[];
  activeCartId: string;

  // Root-mirrored active cart fields for clean reactivity & backward compatibility
  cartItems: POSCartItem[];
  selectedCustomerId: number | null;
  customerName: string;
  customerPhone: string;
  customerBalance: number;
  customerLoyaltyPoints: number;
  storeId: number;
  salesmanId: number | null;
  tenderMode: POSTenderMode;
  paymentModeId: number;
  splitTenders: SplitTenders;
  tenderedCash: number;
  billDiscountPercent: number;
  billDiscountAmount: number;
  extraChargeAmount: number;
  extraChargeLabel: string;
  loyaltyPointsRedeemed: number;
  notes: string;
  isCreditSale: boolean;
  customPaidAmount: number | null;

  heldBills: HeldBill[];
  shift: POSShiftState;
  isHeldBillsModalOpen: boolean;
  isCustomerModalOpen: boolean;
  isShiftModalOpen: boolean;
  lastCompletedTxn: SalesTransaction | null;
  lastReceiptSummary: POSReceiptSummary | null;
  isReceiptModalOpen: boolean;
  searchQuery: string;
  isProcessing: boolean;
  error: string | null;

  // Cart tab actions
  addNewCartTab: () => void;
  startFreshPOSBill: () => void;
  switchCartTab: (cartId: string) => void;
  closeCartTab: (cartId: string) => void;

  // Active cart item & payment actions
  setSearchQuery: (query: string) => void;
  addItemByBarcodeOrItem: (
    item: Item,
    qty?: number,
    meta?: { batchNumber?: string; expiryDate?: string; serialNumber?: string }
  ) => void;
  updateItemQty: (index: number, qty: number) => void;
  updateItemPrice: (index: number, price: number) => void;
  updateItemDiscount: (index: number, discountPercent: number) => void;
  removeItem: (index: number) => void;
  clearCart: () => void;
  setCustomer: (
    id: number | null,
    name: string,
    phone?: string,
    balance?: number,
    loyaltyPoints?: number
  ) => void;
  setStoreId: (storeId: number) => void;
  setSalesmanId: (salesmanId: number | null) => void;
  setPaymentMode: (modeId: number) => void;
  setTenderMode: (mode: POSTenderMode) => void;
  setSplitTenders: (partial: Partial<SplitTenders>) => void;
  setTenderedCash: (amount: number) => void;
  setBillDiscount: (percent: number, amount?: number) => void;
  setExtraCharge: (amount: number, label?: string) => void;
  setLoyaltyRedeem: (points: number) => void;
  setNotes: (notes: string) => void;
  setIsCreditSale: (val: boolean) => void;
  setCustomPaidAmount: (val: number | null) => void;

  // Hold & recall
  holdCurrentBill: () => boolean;
  recallHeldBill: (heldBillId: string) => void;
  deleteHeldBill: (heldBillId: string) => void;

  // Modals & Shift Cash Register
  toggleHeldBillsModal: (open?: boolean) => void;
  toggleCustomerModal: (open?: boolean) => void;
  toggleShiftModal: (open?: boolean) => void;
  openShift: (openingFloat: number, openedBy?: string) => void;
  recordShiftMovement: (type: 'CASH_IN' | 'CASH_DROP', amount: number, reason: string) => void;
  closeShift: (countedCash: number) => void;
  syncShiftFromDb: () => Promise<void>;

  // Checkout
  closeReceiptModal: () => void;
  dismissPostCheckoutBanner: () => void;
  completePOSCheckout: (options?: {
    openReceipt?: boolean;
    currencyCode?: string;
    exchangeRate?: number;
  }) => Promise<SalesTransaction | null>;

  // Derived totals
  getTotals: () => {
    subtotalTaxable: number;
    totalTax: number;
    totalCgst: number;
    totalSgst: number;
    billDiscount: number;
    extraCharges: number;
    loyaltyDiscount: number;
    roundOffAmount: number;
    totalMrpSavings: number;
    grandTotal: number;
    amountReceived: number;
    balanceDue: number;
    changeDue: number;
    splitSum: number;
    itemCount: number;
    totalUnits: number;
  };
}

const initialCart = createEmptyCartTab(1);

function mirrorCart(cart: POSCartTab) {
  return {
    cartItems: cart.cartItems,
    selectedCustomerId: cart.selectedCustomerId,
    customerName: cart.customerName,
    customerPhone: cart.customerPhone,
    customerBalance: cart.customerBalance,
    customerLoyaltyPoints: cart.customerLoyaltyPoints,
    salesmanId: cart.salesmanId,
    tenderMode: cart.tenderMode,
    paymentModeId: cart.paymentModeId,
    splitTenders: cart.splitTenders,
    tenderedCash: cart.tenderedCash,
    billDiscountPercent: cart.billDiscountPercent,
    billDiscountAmount: cart.billDiscountAmount,
    extraChargeAmount: cart.extraChargeAmount,
    extraChargeLabel: cart.extraChargeLabel,
    loyaltyPointsRedeemed: cart.loyaltyPointsRedeemed,
    notes: cart.notes,
    isCreditSale: cart.isCreditSale,
    customPaidAmount: cart.customPaidAmount,
  };
}

function updateActiveCart(
  state: POSState,
  updater: (cart: POSCartTab) => POSCartTab
): Partial<POSState> {
  const nextCarts = state.carts.map((c) => (c.id === state.activeCartId ? updater(c) : c));
  const active = nextCarts.find((c) => c.id === state.activeCartId) || nextCarts[0];
  return {
    carts: nextCarts,
    ...mirrorCart(active),
  };
}

export const usePOSStore = create<POSState>((set, get) => ({
  carts: [initialCart],
  activeCartId: initialCart.id,
  ...mirrorCart(initialCart),
  storeId: 1,
  heldBills: loadInitialHeldBills(),
  shift: loadInitialShift(),
  isHeldBillsModalOpen: false,
  isCustomerModalOpen: false,
  isShiftModalOpen: false,
  lastCompletedTxn: null,
  lastReceiptSummary: null,
  isReceiptModalOpen: false,
  searchQuery: '',
  isProcessing: false,
  error: null,

  setSearchQuery: (query) => set({ searchQuery: query }),

  addNewCartTab: () => {
    set((state) => {
      const nextNum = state.carts.length + 1;
      const newTab = createEmptyCartTab(nextNum);
      return {
        carts: [...state.carts, newTab],
        activeCartId: newTab.id,
        ...mirrorCart(newTab),
        error: null,
      };
    });
  },

  startFreshPOSBill: () => {
    set((state) => {
      const current = state.carts.find((c) => c.id === state.activeCartId) || state.carts[0];
      if (!current || current.cartItems.length === 0) {
        const freshTab = {
          ...createEmptyCartTab(1),
          id: current?.id || `cart-${Date.now()}`,
          label: current?.label || 'Cart #1',
        };
        const updatedCarts = state.carts.length
          ? state.carts.map((t) => (t.id === freshTab.id ? freshTab : t))
          : [freshTab];
        return {
          carts: updatedCarts,
          activeCartId: freshTab.id,
          ...mirrorCart(freshTab),
          lastCompletedTxn: null,
          lastReceiptSummary: null,
          isReceiptModalOpen: false,
          error: null,
        };
      }
      const nextNum = state.carts.length + 1;
      const newTab = createEmptyCartTab(nextNum);
      return {
        carts: [...state.carts, newTab],
        activeCartId: newTab.id,
        ...mirrorCart(newTab),
        lastCompletedTxn: null,
        lastReceiptSummary: null,
        isReceiptModalOpen: false,
        error: null,
      };
    });
  },

  switchCartTab: (cartId) => {
    set((state) => {
      const target = state.carts.find((c) => c.id === cartId);
      if (!target) return state;
      return {
        activeCartId: target.id,
        ...mirrorCart(target),
        error: null,
      };
    });
  },

  closeCartTab: (cartId) => {
    set((state) => {
      if (state.carts.length <= 1) {
        const fresh = createEmptyCartTab(1);
        return {
          carts: [fresh],
          activeCartId: fresh.id,
          ...mirrorCart(fresh),
          error: null,
        };
      }
      const remaining = state.carts.filter((c) => c.id !== cartId);
      const nextActive =
        state.activeCartId === cartId
          ? remaining[remaining.length - 1]
          : remaining.find((c) => c.id === state.activeCartId) || remaining[0];
      return {
        carts: remaining,
        activeCartId: nextActive.id,
        ...mirrorCart(nextActive),
        error: null,
      };
    });
  },

  addItemByBarcodeOrItem: (item: Item, qty = 1, meta) => {
    const appSettings = useAppSettingsStore.getState().settings;
    const negBehavior =
      appSettings.item_negative_stock_behavior ||
      (appSettings.app_stop_negative_stock === '1' ||
      localStorage.getItem('setting_app_stop_negative_stock') === '1' ||
      localStorage.getItem('setting_app_stop_negative_stock') === 'true'
        ? 'block'
        : 'allow');

    const cart = [...get().cartItems];
    const existingIndex = cart.findIndex(
      (c) =>
        c.item_id === (item.item_id || item.id) &&
        (c.batch_number || '') === (meta?.batchNumber || '') &&
        (c.serial_number || '') === (meta?.serialNumber || '')
    );

    if (negBehavior !== 'allow' && item.item_type !== 2) {
      const totalCartQtyForItem = cart
        .filter((c) => c.item_id === (item.item_id || item.id))
        .reduce((s, c) => s + c.quantity, 0);
      if (totalCartQtyForItem + qty > item.item_stock_quantity) {
        if (negBehavior === 'block') {
          set({
            error: `Blocked: "${item.item_name}" has only ${item.item_stock_quantity} in stock (Settings -> Negative Stock = Block).`,
          });
          return;
        }
        if (negBehavior === 'warn') {
          set({
            error: `Low stock warning: "${item.item_name}" has ${item.item_stock_quantity} left in stock.`,
          });
        }
      } else {
        set({ error: null });
      }
    } else {
      set({ error: null });
    }

    playBarcodeBeep();

    if (existingIndex >= 0) {
      const existing = cart[existingIndex];
      const newQty = existing.quantity + qty;
      const calc = calculateLineItem({
        quantity: newQty,
        pricePerUnit: existing.priceperunit,
        discountPercent: existing.discount_percent,
        taxRatePercent: existing.tax_rate,
        taxType: existing.lineitem_tax_type,
        cessPercent: existing.cess_percent,
        cessPerUnit: existing.cess_per_unit,
      });

      cart[existingIndex] = {
        ...existing,
        quantity: newQty,
        taxableAmount: calc.taxableAmount,
        taxAmount: calc.taxAmount,
        lineTotal: calc.lineTotal,
      };
    } else {
      const taxType = (item.item_tax_type === 2 ? 2 : 1) as 1 | 2;
      const rate = item.item_sale_unit_price || 0;
      const taxRate = item.tax_rate || 0;

      const calc = calculateLineItem({
        quantity: qty,
        pricePerUnit: rate,
        discountPercent: 0,
        taxRatePercent: taxRate,
        taxType,
      });

      cart.push({
        id: `${item.item_id || item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        item_id: item.item_id || item.id,
        item_name: item.item_name,
        item_code: item.item_code,
        quantity: qty,
        priceperunit: rate,
        mrp: item.item_mrp || 0,
        discount_percent: 0,
        tax_rate: taxRate,
        lineitem_tax_id: item.item_tax_id || 1,
        lineitem_tax_type: taxType,
        cess_percent: 0,
        cess_per_unit: 0,
        unit_name: item.base_unit_name || 'PCS',
        lineitem_unit_id: item.base_unit_id || 1,
        hsn_sac_code: item.item_hsn_sac_code || '',
        batch_number: meta?.batchNumber,
        expiry_date: meta?.expiryDate,
        serial_number: meta?.serialNumber,
        taxableAmount: calc.taxableAmount,
        taxAmount: calc.taxAmount,
        lineTotal: calc.lineTotal,
      });
    }

    set((state) => updateActiveCart(state, (c) => ({ ...c, cartItems: cart })));
  },

  updateItemQty: (index, qty) => {
    const cart = [...get().cartItems];
    if (!cart[index]) return;
    const safeQty = Math.max(0.001, qty);
    const item = cart[index];
    const calc = calculateLineItem({
      quantity: safeQty,
      pricePerUnit: item.priceperunit,
      discountPercent: item.discount_percent,
      taxRatePercent: item.tax_rate,
      taxType: item.lineitem_tax_type,
      cessPercent: item.cess_percent,
      cessPerUnit: item.cess_per_unit,
    });
    cart[index] = {
      ...item,
      quantity: safeQty,
      taxableAmount: calc.taxableAmount,
      taxAmount: calc.taxAmount,
      lineTotal: calc.lineTotal,
    };
    set((state) => updateActiveCart(state, (c) => ({ ...c, cartItems: cart })));
  },

  updateItemPrice: (index, price) => {
    const appSettings = useAppSettingsStore.getState().settings;
    if (appSettings.pos_allow_price_edit === '0') {
      set({ error: 'Price override is locked in Settings -> POS & Hardware.' });
      return;
    }
    const cart = [...get().cartItems];
    if (!cart[index]) return;
    const safePrice = Math.max(0, price);
    const item = cart[index];
    const calc = calculateLineItem({
      quantity: item.quantity,
      pricePerUnit: safePrice,
      discountPercent: item.discount_percent,
      taxRatePercent: item.tax_rate,
      taxType: item.lineitem_tax_type,
      cessPercent: item.cess_percent,
      cessPerUnit: item.cess_per_unit,
    });
    cart[index] = {
      ...item,
      priceperunit: safePrice,
      taxableAmount: calc.taxableAmount,
      taxAmount: calc.taxAmount,
      lineTotal: calc.lineTotal,
    };
    set((state) => updateActiveCart(state, (c) => ({ ...c, cartItems: cart })));
  },

  updateItemDiscount: (index, discountPercent) => {
    const appSettings = useAppSettingsStore.getState().settings;
    const maxPct = Math.min(100, Math.max(0, Number(appSettings.pos_max_discount_pct ?? 100)));
    const cart = [...get().cartItems];
    if (!cart[index]) return;
    const safeDisc = Math.min(maxPct, Math.max(0, discountPercent));
    if (discountPercent > maxPct) {
      set({ error: `Discount capped at ${maxPct}% by Settings -> POS & Hardware.` });
    }
    const item = cart[index];
    const calc = calculateLineItem({
      quantity: item.quantity,
      pricePerUnit: item.priceperunit,
      discountPercent: safeDisc,
      taxRatePercent: item.tax_rate,
      taxType: item.lineitem_tax_type,
      cessPercent: item.cess_percent,
      cessPerUnit: item.cess_per_unit,
    });
    cart[index] = {
      ...item,
      discount_percent: safeDisc,
      taxableAmount: calc.taxableAmount,
      taxAmount: calc.taxAmount,
      lineTotal: calc.lineTotal,
    };
    set((state) => updateActiveCart(state, (c) => ({ ...c, cartItems: cart })));
  },

  removeItem: (index) => {
    const cart = [...get().cartItems];
    cart.splice(index, 1);
    set((state) => updateActiveCart(state, (c) => ({ ...c, cartItems: cart })));
  },

  clearCart: () => {
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...createEmptyCartTab(1),
        id: c.id,
        label: c.label,
      }))
    );
    set({ error: null });
  },

  setCustomer: (id, name, phone = '', balance = 0, loyaltyPoints = 0) => {
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        selectedCustomerId: id,
        customerName: name || 'Walk-in / Cash Sale',
        customerPhone: phone || '',
        customerBalance: balance || 0,
        customerLoyaltyPoints: loyaltyPoints || 0,
        isCreditSale: id ? c.isCreditSale : false,
        customPaidAmount: id ? c.customPaidAmount : null,
        tenderMode: !id && c.tenderMode === 'credit' ? 'cash' : c.tenderMode,
        loyaltyPointsRedeemed: id ? c.loyaltyPointsRedeemed : 0,
      }))
    );
  },

  setStoreId: (storeId) => set({ storeId }),

  setSalesmanId: (salesmanId) =>
    set((state) => updateActiveCart(state, (c) => ({ ...c, salesmanId }))),

  setPaymentMode: (modeId) => {
    const mode: POSTenderMode = modeId === 4 ? 'upi' : modeId === 5 ? 'card' : 'cash';
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        paymentModeId: modeId,
        tenderMode: mode,
        isCreditSale: false,
      }))
    );
  },

  setTenderMode: (mode) => {
    set((state) =>
      updateActiveCart(state, (c) => {
        if (mode === 'credit') {
          return {
            ...c,
            tenderMode: 'credit',
            paymentModeId: 1,
            isCreditSale: true,
            customPaidAmount: c.customPaidAmount ?? 0,
          };
        }
        if (mode === 'split') {
          const grand = get().getTotals().grandTotal;
          const hasAny =
            (c.splitTenders.cash || 0) + (c.splitTenders.upi || 0) + (c.splitTenders.card || 0) > 0;
          return {
            ...c,
            tenderMode: 'split',
            isCreditSale: false,
            paymentModeId: 1,
            splitTenders: hasAny ? c.splitTenders : { cash: round2(grand / 2), upi: round2(grand - round2(grand / 2)), card: 0 },
          };
        }
        const paymentModeId = mode === 'upi' ? 4 : mode === 'card' ? 5 : 1;
        return {
          ...c,
          tenderMode: mode,
          paymentModeId,
          isCreditSale: false,
          customPaidAmount: null,
        };
      })
    );
  },

  setSplitTenders: (partial) => {
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        splitTenders: {
          cash: Math.max(0, partial.cash ?? c.splitTenders.cash),
          upi: Math.max(0, partial.upi ?? c.splitTenders.upi),
          card: Math.max(0, partial.card ?? c.splitTenders.card),
        },
      }))
    );
  },

  setTenderedCash: (amount) =>
    set((state) => updateActiveCart(state, (c) => ({ ...c, tenderedCash: Math.max(0, amount) }))),

  setBillDiscount: (percent, amount) => {
    const appSettings = useAppSettingsStore.getState().settings;
    const maxPct = Math.min(100, Math.max(0, Number(appSettings.pos_max_discount_pct ?? 100)));
    const safePct = Math.min(maxPct, Math.max(0, percent || 0));
    if (percent > maxPct) {
      set({ error: `Bill discount capped at ${maxPct}% by Settings -> POS & Hardware.` });
    }
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        billDiscountPercent: safePct,
        billDiscountAmount: amount !== undefined ? Math.max(0, amount) : 0,
      }))
    );
  },

  setExtraCharge: (amount, label) =>
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        extraChargeAmount: Math.max(0, amount || 0),
        extraChargeLabel: label ?? c.extraChargeLabel,
      }))
    ),

  setLoyaltyRedeem: (points) =>
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        loyaltyPointsRedeemed: Math.max(0, Math.floor(points || 0)),
      }))
    ),

  setNotes: (notes) => set((state) => updateActiveCart(state, (c) => ({ ...c, notes }))),

  setIsCreditSale: (val) => {
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        isCreditSale: val,
        tenderMode: val ? 'credit' : c.tenderMode === 'credit' ? 'cash' : c.tenderMode,
        customPaidAmount: val ? (c.customPaidAmount ?? 0) : null,
      }))
    );
  },

  setCustomPaidAmount: (val) =>
    set((state) =>
      updateActiveCart(state, (c) => ({
        ...c,
        customPaidAmount: val === null ? null : Math.max(0, val),
      }))
    ),

  holdCurrentBill: () => {
    const {
      cartItems,
      customerName,
      customerPhone,
      selectedCustomerId,
      customerBalance,
      billDiscountPercent,
      billDiscountAmount,
      extraChargeAmount,
      notes,
      getTotals,
      clearCart,
    } = get();
    if (cartItems.length === 0) return false;

    const totals = getTotals();
    const newHeld: HeldBill = {
      id: `hold-${Date.now()}`,
      heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      customerName,
      customerPhone,
      customerId: selectedCustomerId,
      customerBalance,
      items: [...cartItems],
      billDiscountPercent,
      billDiscountAmount,
      extraChargeAmount,
      notes,
      grandTotal: totals.grandTotal,
    };

    const nextHeld = [newHeld, ...get().heldBills];
    saveHeldBills(nextHeld);
    set({ heldBills: nextHeld });
    clearCart();
    return true;
  },

  recallHeldBill: (heldBillId) => {
    const held = get().heldBills.find((b) => b.id === heldBillId);
    if (!held) return;

    const nextHeld = get().heldBills.filter((b) => b.id !== heldBillId);
    saveHeldBills(nextHeld);

    set((state) => ({
      heldBills: nextHeld,
      isHeldBillsModalOpen: false,
      ...updateActiveCart(state, (c) => ({
        ...c,
        cartItems: [...held.items],
        selectedCustomerId: held.customerId,
        customerName: held.customerName,
        customerPhone: held.customerPhone || '',
        customerBalance: held.customerBalance || 0,
        billDiscountPercent: held.billDiscountPercent || 0,
        billDiscountAmount: held.billDiscountAmount || 0,
        extraChargeAmount: held.extraChargeAmount || 0,
        notes: held.notes || '',
        tenderedCash: 0,
        isCreditSale: false,
        tenderMode: 'cash',
        paymentModeId: 1,
      })),
    }));
  },

  deleteHeldBill: (heldBillId) => {
    const nextHeld = get().heldBills.filter((b) => b.id !== heldBillId);
    saveHeldBills(nextHeld);
    set({ heldBills: nextHeld });
  },

  toggleHeldBillsModal: (open) => {
    set((state) => ({
      isHeldBillsModalOpen: open !== undefined ? open : !state.isHeldBillsModalOpen,
    }));
  },

  toggleCustomerModal: (open) => {
    set((state) => ({
      isCustomerModalOpen: open !== undefined ? open : !state.isCustomerModalOpen,
    }));
  },

  toggleShiftModal: (open) => {
    set((state) => ({
      isShiftModalOpen: open !== undefined ? open : !state.isShiftModalOpen,
    }));
  },

  openShift: (openingFloat, openedBy = 'Counter Biller') => {
    const next: POSShiftState = {
      isOpen: true,
      openedAt: new Date().toISOString(),
      openedBy,
      openingFloat: Math.max(0, openingFloat || 0),
      cashSalesTotal: 0,
      upiSalesTotal: 0,
      cardSalesTotal: 0,
      creditSalesTotal: 0,
      totalBillsCount: 0,
      movements: [],
      lastClosedZReport: get().shift.lastClosedZReport || null,
    };
    persistShift(next);
    set({ shift: next });
  },

  recordShiftMovement: (type, amount, reason) => {
    if (!get().shift.isOpen || amount <= 0) return;
    const movement: POSShiftCashMovement = {
      id: `mv-${Date.now()}`,
      type,
      amount: round2(amount),
      reason: reason.trim() || (type === 'CASH_IN' ? 'Cash Float Top-up' : 'Petty Cash Drop'),
      timestamp: new Date().toISOString(),
    };
    const next: POSShiftState = {
      ...get().shift,
      movements: [movement, ...get().shift.movements],
    };
    persistShift(next);
    set({ shift: next });
  },

  closeShift: (countedCash) => {
    const s = get().shift;
    if (!s.isOpen) return;
    const cashDrops = s.movements
      .filter((m) => m.type === 'CASH_DROP')
      .reduce((sum, m) => sum + m.amount, 0);
    const cashIns = s.movements
      .filter((m) => m.type === 'CASH_IN')
      .reduce((sum, m) => sum + m.amount, 0);
    const expectedCash = round2(s.openingFloat + s.cashSalesTotal + cashIns - cashDrops);
    const next: POSShiftState = {
      ...s,
      isOpen: false,
      lastClosedZReport: {
        closedAt: new Date().toISOString(),
        openedAt: s.openedAt || new Date().toISOString(),
        openingFloat: s.openingFloat,
        expectedCash,
        countedCash: round2(countedCash),
        variance: round2(countedCash - expectedCash),
        cashSalesTotal: s.cashSalesTotal,
        upiSalesTotal: s.upiSalesTotal,
        cardSalesTotal: s.cardSalesTotal,
        creditSalesTotal: s.creditSalesTotal,
        totalBillsCount: s.totalBillsCount,
      },
    };
    persistShift(next);
    set({ shift: next });
  },

  syncShiftFromDb: async () => {
    try {
      const raw = await window.api?.getSetting?.('pos_active_shift_json');
      if (raw) {
        const parsed = JSON.parse(raw);
        set({ shift: { ...loadInitialShift(), ...parsed } });
      }
    } catch {
      // ignore
    }
  },

  closeReceiptModal: () => {
    set({ isReceiptModalOpen: false });
  },

  dismissPostCheckoutBanner: () => {
    set({ lastCompletedTxn: null, lastReceiptSummary: null, isReceiptModalOpen: false });
  },

  getTotals: () => {
    const {
      cartItems,
      tenderedCash,
      billDiscountPercent,
      billDiscountAmount,
      extraChargeAmount,
      extraChargeLabel,
      loyaltyPointsRedeemed,
      isCreditSale,
      tenderMode,
      splitTenders,
      customPaidAmount,
      selectedCustomerId,
    } = get();

    const appSettings = useAppSettingsStore.getState().settings;
    const rupeesPerPoint = Math.max(0.01, Number(appSettings.party_loyalty_rupees_per_point || 1));
    const loyaltyDiscount =
      loyaltyPointsRedeemed > 0 && selectedCustomerId
        ? round2(loyaltyPointsRedeemed * rupeesPerPoint)
        : 0;

    let totalUnits = 0;
    let totalMrpSavings = 0;
    for (const item of cartItems) {
      totalUnits += item.quantity;
      if ((item.mrp || 0) > item.priceperunit) {
        totalMrpSavings += (item.mrp - item.priceperunit) * item.quantity;
      }
      if (item.discount_percent > 0) {
        totalMrpSavings += (item.priceperunit * item.quantity * item.discount_percent) / 100;
      }
    }

    const combinedFlatDiscount = round2((billDiscountAmount || 0) + loyaltyDiscount);

    const calc = calculateInvoice({
      lineItems: cartItems.map((item) => ({
        quantity: item.quantity,
        pricePerUnit: item.priceperunit,
        discountPercent: item.discount_percent,
        taxRatePercent: item.tax_rate,
        taxType: item.lineitem_tax_type,
        cessPercent: item.cess_percent,
        cessPerUnit: item.cess_per_unit,
      })),
      additionalCharges:
        extraChargeAmount > 0
          ? [{ name: extraChargeLabel || 'Extra Charge', baseAmount: extraChargeAmount, taxRatePercent: 0 }]
          : [],
      billDiscountPercent,
      billDiscountAmount: combinedFlatDiscount,
      autoRoundOff: true,
    });

    totalMrpSavings = round2(totalMrpSavings + calc.billDiscountAmount);

    const grandTotal = calc.finalTotal;
    const splitSum = round2((splitTenders.cash || 0) + (splitTenders.upi || 0) + (splitTenders.card || 0));

    let effectiveReceived = grandTotal;
    if (tenderMode === 'credit' || isCreditSale) {
      effectiveReceived = Math.min(grandTotal, Math.max(0, customPaidAmount ?? 0));
    } else if (tenderMode === 'split') {
      effectiveReceived = Math.min(grandTotal, splitSum);
    }

    const balanceDue = Math.max(0, round2(grandTotal - effectiveReceived));
    const changeDue =
      tenderMode === 'split'
        ? Math.max(0, round2(splitSum - grandTotal))
        : Math.max(0, round2(tenderedCash - effectiveReceived));

    return {
      subtotalTaxable: calc.subtotalTaxable,
      totalTax: calc.totalTax,
      totalCgst: calc.totalCgst,
      totalSgst: calc.totalSgst,
      billDiscount: calc.billDiscountAmount,
      extraCharges: round2(extraChargeAmount || 0),
      loyaltyDiscount,
      roundOffAmount: calc.roundOffAmount,
      totalMrpSavings,
      grandTotal,
      amountReceived: effectiveReceived,
      balanceDue,
      changeDue,
      splitSum,
      itemCount: cartItems.length,
      totalUnits,
    };
  },

  completePOSCheckout: async (options) => {
    const {
      cartItems,
      selectedCustomerId,
      customerName,
      customerPhone,
      storeId,
      salesmanId,
      tenderMode,
      paymentModeId,
      splitTenders,
      billDiscountPercent,
      extraChargeAmount,
      extraChargeLabel,
      notes,
      getTotals,
      shift,
    } = get();
    if (cartItems.length === 0) return null;

    set({ isProcessing: true, error: null });
    const totals = getTotals();

    let effectivePaymentTypeId = paymentModeId || 1;
    let finalNotes = notes.trim();
    if (tenderMode === 'split') {
      effectivePaymentTypeId =
        splitTenders.cash > 0 ? 1 : splitTenders.upi > 0 ? 4 : 5;
      const splitNote = `[Split Payment: Cash ${getActiveCurrencySymbol()}${round2(splitTenders.cash)}, UPI ${getActiveCurrencySymbol()}${round2(splitTenders.upi)}, Card ${getActiveCurrencySymbol()}${round2(splitTenders.card)}]`;
      finalNotes = finalNotes ? `${finalNotes} | ${splitNote}` : splitNote;
    }

    const appSettings = useAppSettingsStore.getState().settings;
    const baseMeta = getBaseCurrencyMeta(appSettings);
    const reqCurrencyCode = String(options?.currencyCode || '').trim().toUpperCase();
    const activeFx =
      reqCurrencyCode && reqCurrencyCode !== baseMeta.code.toUpperCase()
        ? getActiveCurrenciesList(appSettings).find((c) => c.code.toUpperCase() === reqCurrencyCode)
        : undefined;
    const isForeignPos = Boolean(activeFx && appSettings.currency_multi_enabled === '1' && appSettings.currency_enable_pos === '1');
    const fxRate =
      isForeignPos && options?.exchangeRate && options.exchangeRate > 0
        ? options.exchangeRate
        : Number(activeFx?.rateToInr || 1);
    const fxTotal = isForeignPos && fxRate > 0 ? round2(totals.grandTotal / fxRate) : 0;
    if (isForeignPos && activeFx) {
      const fxTag = buildCurrencyNoteTag(activeFx.code, activeFx.symbol, fxRate, totals.grandTotal, baseMeta.code, fxTotal);
      finalNotes = [finalNotes, fxTag].filter(Boolean).join('\n');
    }

    const payload: CreateSalesTransactionInput = {
      txn_type: TXN_TYPE_SALE_INVOICE,
      txn_sub_type: TXN_SUB_TYPE_POS,
      store_id: storeId || 1,
      salesman_id: salesmanId || null,
      txn_name_id: selectedCustomerId,
      customer_name: customerName,
      customer_phone: customerPhone,
      txn_date: new Date().toISOString().split('T')[0],
      txn_due_date: new Date().toISOString().split('T')[0],
      txn_payment_type_id: effectivePaymentTypeId,
      amount_received: totals.amountReceived,
      bill_discount_percent: billDiscountPercent,
      bill_discount_amount: round2(totals.billDiscount > 0 && billDiscountPercent === 0 ? totals.billDiscount : get().billDiscountAmount + totals.loyaltyDiscount),
      additional_charges:
        extraChargeAmount > 0
          ? [{ name: extraChargeLabel || 'Extra Charge', baseAmount: extraChargeAmount, taxRatePercent: 0 }]
          : [],
      txn_notes: finalNotes,
      auto_round_off: true,
      txn_currency_code: isForeignPos && activeFx ? activeFx.code : '',
      txn_exchange_rate: isForeignPos ? fxRate : 1,
      txn_foreign_total: isForeignPos ? fxTotal : 0,
      line_items: cartItems.map((ci) => ({
        item_id: ci.item_id,
        item_name: ci.item_name,
        quantity: ci.quantity,
        priceperunit: ci.priceperunit,
        mrp: ci.mrp || 0,
        discount_percent: ci.discount_percent,
        lineitem_tax_id: ci.lineitem_tax_id || 1,
        tax_rate: ci.tax_rate,
        lineitem_tax_type: ci.lineitem_tax_type,
        cess_percent: ci.cess_percent,
        cess_per_unit: ci.cess_per_unit,
        unit_name: ci.unit_name,
        lineitem_unit_id: ci.lineitem_unit_id || 1,
        hsn_sac_code: ci.hsn_sac_code,
        batch_number: ci.batch_number,
        expiry_date: ci.expiry_date,
        serial_number: ci.serial_number,
        lineitem_store_id: storeId || 1,
      })),
    };

    try {
      const res = await window.api.createSalesTransaction(payload);
      if (res.success && res.transaction) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }

        // Update shift totals if shift open
        let nextShift = shift;
        if (shift.isOpen) {
          let cashInc = 0;
          let upiInc = 0;
          let cardInc = 0;
          const creditInc = totals.balanceDue;
          if (tenderMode === 'split') {
            cashInc = Math.min(totals.amountReceived, splitTenders.cash || 0);
            upiInc = Math.min(Math.max(0, totals.amountReceived - cashInc), splitTenders.upi || 0);
            cardInc = Math.max(0, totals.amountReceived - cashInc - upiInc);
          } else if (tenderMode === 'upi' || effectivePaymentTypeId === 4) {
            upiInc = totals.amountReceived;
          } else if (tenderMode === 'card' || effectivePaymentTypeId === 5) {
            cardInc = totals.amountReceived;
          } else {
            cashInc = totals.amountReceived;
          }
          nextShift = {
            ...shift,
            cashSalesTotal: round2(shift.cashSalesTotal + cashInc),
            upiSalesTotal: round2(shift.upiSalesTotal + upiInc),
            cardSalesTotal: round2(shift.cardSalesTotal + cardInc),
            creditSalesTotal: round2(shift.creditSalesTotal + creditInc),
            totalBillsCount: shift.totalBillsCount + 1,
          };
          persistShift(nextShift);
        }

        const receiptSummary: POSReceiptSummary = {
          txn: res.transaction,
          tenderMode,
          paidAmount: totals.amountReceived,
          changeReturned: totals.changeDue,
          totalMrpSavings: totals.totalMrpSavings,
          splitBreakdown: tenderMode === 'split' ? { ...splitTenders } : null,
        };

        set((state) => {
          // Reset current cart tab, close extra empty tab automatically if >1 tab existed
          const nextState = updateActiveCart(state, (c) => ({
            ...createEmptyCartTab(1),
            id: c.id,
            label: c.label,
          }));
          return {
            ...nextState,
            shift: nextShift,
            lastCompletedTxn: res.transaction!,
            lastReceiptSummary: receiptSummary,
            isReceiptModalOpen: Boolean(options?.openReceipt),
            isProcessing: false,
            error: null,
          };
        });
        return res.transaction;
      } else {
        set({ error: res.error || 'Checkout failed', isProcessing: false });
        return null;
      }
    } catch (err: any) {
      console.error('[POSStore] completePOSCheckout error:', err);
      set({ error: err.message || 'Error processing POS transaction', isProcessing: false });
      return null;
    }
  },
}));
