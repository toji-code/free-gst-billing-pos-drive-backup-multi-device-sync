import { create } from 'zustand';
import { invalidateSeamlessSearchCache } from '../hooks/useSeamlessPagedQuery';
import { useUIStore } from './ui.store';
import {
  CreatePurchaseTransactionInput,
  PurchaseFilter,
  PurchaseSummaryStats,
  PurchaseTransaction,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../types/purchase';

interface PurchaseState {
  transactions: PurchaseTransaction[];
  selectedTransaction: PurchaseTransaction | null;
  stats: PurchaseSummaryStats | null;
  filter: PurchaseFilter;
  activeDocType: number; // 2=Bills, 28=Orders, 23=Debit Notes
  paymentTypes: { payment_type_id: number; payment_type_name: string }[];
  isEditorOpen: boolean;
  editorDocType: number;
  editingTransaction: PurchaseTransaction | null;
  isPrintModalOpen: boolean;
  printingTransaction: PurchaseTransaction | null;
  isLoading: boolean;
  lastSavedTransactionId: number | null;
  lastInteractedTransactionId: number | null;
  error: string | null;

  loadTransactions: () => Promise<void>;
  loadStats: (filterOverride?: PurchaseFilter) => Promise<void>;
  loadPaymentTypes: () => Promise<void>;
  selectTransaction: (txn: PurchaseTransaction | null) => void;
  setFilter: (newFilter: Partial<PurchaseFilter>) => void;
  setActiveDocType: (docType: number) => void;
  openCreateEditor: (docType?: number) => void;
  openEditEditor: (txn: PurchaseTransaction) => Promise<void>;
  closeEditor: () => void;
  openPrintModal: (txn: PurchaseTransaction) => void;
  closePrintModal: () => void;
  createTransaction: (data: CreatePurchaseTransactionInput) => Promise<PurchaseTransaction | null>;
  updateTransaction: (txnId: number, data: CreatePurchaseTransactionInput) => Promise<PurchaseTransaction | null>;
  convertOrder: (poTxnId: number) => Promise<PurchaseTransaction | null>;
  cancelTransaction: (id: number) => Promise<boolean>;
}

let purchaseTxnReqSeq = 0;
const getPurchaseWorkspaceEpoch = (): number => Number((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0);

export const usePurchaseStore = create<PurchaseState>((set, get) => ({
  transactions: [],
  selectedTransaction: null,
  stats: null,
  filter: { txn_type: TXN_TYPE_PURCHASE_BILL, search: '' },
  activeDocType: TXN_TYPE_PURCHASE_BILL,
  paymentTypes: [],
  isEditorOpen: false,
  editorDocType: TXN_TYPE_PURCHASE_BILL,
  editingTransaction: null,
  isPrintModalOpen: false,
  printingTransaction: null,
  isLoading: false,
  lastSavedTransactionId: null,
  lastInteractedTransactionId: null,
  error: null,

  loadTransactions: async () => {
    const reqId = ++purchaseTxnReqSeq;
    const epochAtStart = getPurchaseWorkspaceEpoch();
    set({ isLoading: true, error: null });
    try {
      const filter = { ...get().filter, txn_type: get().activeDocType };
      const txns = await window.api.listPurchaseTransactions(filter);
      if (reqId !== purchaseTxnReqSeq || epochAtStart !== getPurchaseWorkspaceEpoch()) return; // drop stale out-of-order / pre-switch response
      set({ transactions: txns, isLoading: false });
    } catch (err: any) {
      if (reqId !== purchaseTxnReqSeq || epochAtStart !== getPurchaseWorkspaceEpoch()) return;
      console.error('[PurchaseStore] loadTransactions error:', err);
      set({ isLoading: false, error: err.message || 'Failed to load purchase transactions' });
    }
  },

  loadStats: async (filterOverride?: PurchaseFilter) => {
    const epochAtStart = getPurchaseWorkspaceEpoch();
    try {
      const f = filterOverride ?? { ...get().filter, txn_type: get().activeDocType };
      const stats = await window.api.getPurchaseStats(f);
      if (epochAtStart !== getPurchaseWorkspaceEpoch()) return;
      set({ stats });
    } catch (err) {
      if (epochAtStart !== getPurchaseWorkspaceEpoch()) return;
      console.error('[PurchaseStore] loadStats error:', err);
    }
  },

  loadPaymentTypes: async () => {
    try {
      const pts = await window.api.listPaymentTypes();
      set({ paymentTypes: pts });
    } catch (err) {
      console.error('[PurchaseStore] loadPaymentTypes error:', err);
    }
  },

  selectTransaction: (txn: PurchaseTransaction | null) => {
    set({ selectedTransaction: txn });
  },

  setFilter: (newFilter: Partial<PurchaseFilter>) => {
    set({ filter: { ...get().filter, ...newFilter } });
    get().loadTransactions();
  },

  setActiveDocType: (docType: number) => {
    set({ activeDocType: docType, selectedTransaction: null });
    get().loadTransactions();
  },

  openCreateEditor: (docType?: number) => {
    useUIStore.getState().captureCurrentScrollSnapshot();
    set({
      isEditorOpen: true,
      editorDocType: docType !== undefined ? docType : get().activeDocType,
      editingTransaction: null,
      lastSavedTransactionId: null,
      lastInteractedTransactionId: null,
    });
  },

  openEditEditor: async (txn: PurchaseTransaction) => {
    useUIStore.getState().captureCurrentScrollSnapshot({ lastInteractedId: txn.txn_id });
    let full = txn;
    if (!txn.line_items || txn.line_items.length === 0) {
      const loaded = await window.api.getPurchaseTransaction(txn.txn_id);
      if (loaded) full = loaded;
    }
    set({
      isEditorOpen: true,
      editorDocType: full.txn_type,
      editingTransaction: full,
      lastSavedTransactionId: null,
      lastInteractedTransactionId: full.txn_id,
      error: null,
    });
  },

  closeEditor: () => {
    const interactedId = get().lastSavedTransactionId ?? get().lastInteractedTransactionId;
    set({ isEditorOpen: false, editingTransaction: null });
    const ui = useUIStore.getState();
    const top = ui.routeHistory[ui.routeHistory.length - 1];
    if (top && top.route === ui.currentRoute && (top.scrollTop > 0 || top.innerScrolls || interactedId)) {
      ui.setPendingScrollRestore({
        route: ui.currentRoute,
        scrollTop: top.scrollTop,
        innerScrolls: top.innerScrolls,
        subTab: top.subTab,
        filters: top.filters,
        lastInteractedId: interactedId ?? top.lastInteractedId,
        isOverlayRestore: true,
      });
    }
  },

  openPrintModal: async (txn: PurchaseTransaction) => {
    let full = txn;
    if (!txn.line_items || txn.line_items.length === 0) {
      const loaded = await window.api.getPurchaseTransaction(txn.txn_id);
      if (loaded) full = loaded;
    }
    set({ isPrintModalOpen: true, printingTransaction: full });
  },

  closePrintModal: () => {
    set({ isPrintModalOpen: false, printingTransaction: null });
  },

  createTransaction: async (data: CreatePurchaseTransactionInput) => {
    set({ isLoading: true, error: null });
    try {
      const result = await window.api.createPurchaseTransaction(data);
      if (!result.success || !result.transaction) {
        throw new Error(result.error || 'Failed to create purchase transaction');
      }
      invalidateSeamlessSearchCache('transactions');
      await get().loadTransactions();
      await get().loadStats();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      }
      set({
        isLoading: false,
        isEditorOpen: false,
        editingTransaction: null,
        lastSavedTransactionId: result.transaction.txn_id,
        lastInteractedTransactionId: result.transaction.txn_id,
      });
      return result.transaction;
    } catch (err: any) {
      console.error('[PurchaseStore] createTransaction error:', err);
      set({ isLoading: false, error: err.message || 'Failed to create transaction' });
      return null;
    }
  },

  updateTransaction: async (txnId: number, data: CreatePurchaseTransactionInput) => {
    set({ isLoading: true, error: null });
    try {
      const result = await window.api.updatePurchaseTransaction(txnId, data);
      if (!result.success || !result.transaction) {
        throw new Error(result.error || 'Failed to update purchase transaction');
      }
      invalidateSeamlessSearchCache('transactions');
      await get().loadTransactions();
      await get().loadStats();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      }
      set({
        isLoading: false,
        isEditorOpen: false,
        editingTransaction: null,
        lastSavedTransactionId: result.transaction.txn_id,
        lastInteractedTransactionId: result.transaction.txn_id,
      });
      return result.transaction;
    } catch (err: any) {
      console.error('[PurchaseStore] updateTransaction error:', err);
      set({ isLoading: false, error: err.message || 'Failed to update transaction' });
      return null;
    }
  },

  convertOrder: async (poTxnId: number) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.convertPurchaseOrder(poTxnId);
      if (!res.success || !res.transaction) {
        throw new Error(res.error || 'Conversion failed');
      }
      set({ activeDocType: TXN_TYPE_PURCHASE_BILL });
      await get().loadTransactions();
      await get().loadStats();
      set({ isLoading: false, selectedTransaction: res.transaction });
      return res.transaction;
    } catch (err: any) {
      console.error('[PurchaseStore] convertOrder error:', err);
      set({ isLoading: false, error: err.message || 'Conversion failed' });
      return null;
    }
  },

  cancelTransaction: async (id: number) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.cancelPurchaseTransaction(id);
      if (!res.success) {
        throw new Error(res.error || 'Cancellation failed');
      }
      invalidateSeamlessSearchCache('transactions');
      await get().loadTransactions();
      await get().loadStats();
      set({ isLoading: false, selectedTransaction: null });
      return true;
    } catch (err: any) {
      console.error('[PurchaseStore] cancelTransaction error:', err);
      set({ isLoading: false, error: err.message || 'Cancellation failed' });
      return false;
    }
  },
}));
