import { create } from 'zustand';
import { invalidateSeamlessSearchCache } from '../hooks/useSeamlessPagedQuery';
import { useUIStore } from './ui.store';
import {
  CreateSalesTransactionInput,
  SalesFilter,
  SalesSummaryStats,
  SalesTransaction,
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../types/transaction';

interface SalesState {
  transactions: SalesTransaction[];
  selectedTransaction: SalesTransaction | null;
  stats: SalesSummaryStats | null;
  filter: SalesFilter;
  activeDocType: number; // 1=Invoices, 27=Estimates, 24=Orders, 30=Challans, 21=Returns
  paymentTypes: { payment_type_id: number; payment_type_name: string }[];
  isEditorOpen: boolean;
  editorDocType: number;
  editingTransaction: SalesTransaction | null;
  isPrintModalOpen: boolean;
  printingTransaction: SalesTransaction | null;
  isLoading: boolean;
  lastSavedTransactionId: number | null;
  lastInteractedTransactionId: number | null;
  error: string | null;

  loadTransactions: () => Promise<void>;
  loadStats: (filterOverride?: SalesFilter) => Promise<void>;
  loadPaymentTypes: () => Promise<void>;
  selectTransaction: (txn: SalesTransaction | null) => void;
  setFilter: (newFilter: Partial<SalesFilter>) => void;
  setActiveDocType: (docType: number) => void;
  openCreateEditor: (docType?: number) => void;
  openEditEditor: (txn: SalesTransaction) => Promise<void>;
  closeEditor: () => void;
  openPrintModal: (txn: SalesTransaction) => void;
  closePrintModal: () => void;
  createTransaction: (data: CreateSalesTransactionInput) => Promise<SalesTransaction | null>;
  updateTransaction: (txnId: number, data: CreateSalesTransactionInput) => Promise<SalesTransaction | null>;
  convertTransaction: (sourceId: number, targetType: number) => Promise<SalesTransaction | null>;
  cancelTransaction: (id: number) => Promise<boolean>;
}

let salesTxnReqSeq = 0;
const getSalesWorkspaceEpoch = (): number => Number((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0);

export const useSalesStore = create<SalesState>((set, get) => ({
  transactions: [],
  selectedTransaction: null,
  stats: null,
  filter: { txn_type: TXN_TYPE_SALE_INVOICE, search: '' },
  activeDocType: TXN_TYPE_SALE_INVOICE,
  paymentTypes: [],
  isEditorOpen: false,
  editorDocType: TXN_TYPE_SALE_INVOICE,
  editingTransaction: null,
  isPrintModalOpen: false,
  printingTransaction: null,
  isLoading: false,
  lastSavedTransactionId: null,
  lastInteractedTransactionId: null,
  error: null,

  loadTransactions: async () => {
    const reqId = ++salesTxnReqSeq;
    const epochAtStart = getSalesWorkspaceEpoch();
    set({ isLoading: true, error: null });
    try {
      const filter = { ...get().filter, txn_type: get().activeDocType };
      const txns = await window.api.listSalesTransactions(filter);
      if (reqId !== salesTxnReqSeq || epochAtStart !== getSalesWorkspaceEpoch()) return; // drop stale out-of-order / pre-switch response
      set({ transactions: txns, isLoading: false });
    } catch (err: any) {
      if (reqId !== salesTxnReqSeq || epochAtStart !== getSalesWorkspaceEpoch()) return;
      console.error('[SalesStore] loadTransactions error:', err);
      set({ isLoading: false, error: err.message || 'Failed to load transactions' });
    }
  },

  loadStats: async (filterOverride?: SalesFilter) => {
    const epochAtStart = getSalesWorkspaceEpoch();
    try {
      const f = filterOverride ?? { ...get().filter, txn_type: get().activeDocType };
      const stats = await window.api.getSalesStats(f);
      if (epochAtStart !== getSalesWorkspaceEpoch()) return;
      set({ stats });
    } catch (err) {
      if (epochAtStart !== getSalesWorkspaceEpoch()) return;
      console.error('[SalesStore] loadStats error:', err);
    }
  },

  loadPaymentTypes: async () => {
    try {
      const pts = await window.api.listPaymentTypes();
      set({ paymentTypes: pts });
    } catch (err) {
      console.error('[SalesStore] loadPaymentTypes error:', err);
    }
  },

  selectTransaction: async (txn) => {
    if (!txn) {
      set({ selectedTransaction: null });
      return;
    }
    // Fetch full details including line items
    try {
      const full = await window.api.getSalesTransaction(txn.txn_id);
      set({ selectedTransaction: full || txn });
    } catch {
      set({ selectedTransaction: txn });
    }
  },

  setFilter: (newFilter) => {
    set((state) => ({ filter: { ...state.filter, ...newFilter } }));
    get().loadTransactions();
  },

  setActiveDocType: (docType) => {
    if (get().activeDocType === docType && get().filter.txn_type === docType) return;
    set({ activeDocType: docType, filter: { ...get().filter, txn_type: docType } });
  },

  openCreateEditor: (docType) => {
    useUIStore.getState().captureCurrentScrollSnapshot();
    const targetType = docType || get().activeDocType || TXN_TYPE_SALE_INVOICE;
    set({
      isEditorOpen: true,
      editorDocType: targetType,
      editingTransaction: null,
      lastSavedTransactionId: null,
      lastInteractedTransactionId: null,
      error: null,
    });
  },

  openEditEditor: async (txn) => {
    useUIStore.getState().captureCurrentScrollSnapshot({ lastInteractedId: txn.txn_id });
    let full = txn;
    if (!txn.line_items || txn.line_items.length === 0) {
      const loaded = await window.api.getSalesTransaction(txn.txn_id);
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
    set({ isEditorOpen: false, editingTransaction: null, error: null });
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

  openPrintModal: async (txn) => {
    let full = txn;
    if (!txn.line_items || txn.line_items.length === 0) {
      const loaded = await window.api.getSalesTransaction(txn.txn_id);
      if (loaded) full = loaded;
    }
    set({ isPrintModalOpen: true, printingTransaction: full });
  },

  closePrintModal: () => {
    set({ isPrintModalOpen: false, printingTransaction: null });
  },

  createTransaction: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.createSalesTransaction(data);
      if (res.success && res.transaction) {
        invalidateSeamlessSearchCache('transactions');
        await get().loadTransactions();
        await get().loadStats();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({
          isEditorOpen: false,
          editingTransaction: null,
          isLoading: false,
          lastSavedTransactionId: res.transaction.txn_id,
          lastInteractedTransactionId: res.transaction.txn_id,
        });
        return res.transaction;
      } else {
        set({ error: res.error || 'Failed to save transaction', isLoading: false });
        return null;
      }
    } catch (err: any) {
      console.error('[SalesStore] createTransaction error:', err);
      set({ error: err.message || 'Error creating transaction', isLoading: false });
      return null;
    }
  },

  updateTransaction: async (txnId, data) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.updateSalesTransaction(txnId, data);
      if (res.success && res.transaction) {
        invalidateSeamlessSearchCache('transactions');
        await get().loadTransactions();
        await get().loadStats();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({
          isEditorOpen: false,
          editingTransaction: null,
          isLoading: false,
          lastSavedTransactionId: res.transaction.txn_id,
          lastInteractedTransactionId: res.transaction.txn_id,
        });
        return res.transaction;
      } else {
        set({ error: res.error || 'Failed to update transaction', isLoading: false });
        return null;
      }
    } catch (err: any) {
      console.error('[SalesStore] updateTransaction error:', err);
      set({ error: err.message || 'Error updating transaction', isLoading: false });
      return null;
    }
  },

  convertTransaction: async (sourceId, targetType) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.convertSalesTransaction(sourceId, targetType);
      if (res.success && res.transaction) {
        set({ activeDocType: targetType });
        await get().loadTransactions();
        await get().loadStats();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ isLoading: false });
        return res.transaction;
      } else {
        set({ error: res.error || 'Conversion failed', isLoading: false });
        return null;
      }
    } catch (err: any) {
      console.error('[SalesStore] convertTransaction error:', err);
      set({ error: err.message || 'Error converting transaction', isLoading: false });
      return null;
    }
  },

  cancelTransaction: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.cancelSalesTransaction(id);
      if (res.success) {
        invalidateSeamlessSearchCache('transactions');
        await get().loadTransactions();
        await get().loadStats();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ isLoading: false });
        return true;
      } else {
        set({ error: res.error || 'Failed to cancel transaction', isLoading: false });
        return false;
      }
    } catch (err: any) {
      console.error('[SalesStore] cancelTransaction error:', err);
      set({ error: err.message || 'Error cancelling transaction', isLoading: false });
      return false;
    }
  },
}));
