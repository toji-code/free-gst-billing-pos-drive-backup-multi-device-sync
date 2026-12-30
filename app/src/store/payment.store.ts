import { create } from 'zustand';
import {
  PaymentTransaction,
  CreatePaymentInput,
  ExpenseTransaction,
  CreateExpenseInput,
  ExpenseCategory,
  UnpaidInvoice,
} from '../types/payment';

interface PaymentState {
  payments: PaymentTransaction[];
  expenses: ExpenseTransaction[];
  expenseCategories: ExpenseCategory[];
  unpaidInvoices: UnpaidInvoice[];
  loading: boolean;
  error: string | null;

  // Modals
  isPaymentModalOpen: boolean;
  paymentModalType: 'IN' | 'OUT';
  isExpenseModalOpen: boolean;

  // Actions
  setIsPaymentModalOpen: (open: boolean, type?: 'IN' | 'OUT') => void;
  setIsExpenseModalOpen: (open: boolean) => void;

  loadPayments: (filter?: any) => Promise<void>;
  loadExpenses: (filter?: any) => Promise<void>;
  loadExpenseCategories: () => Promise<void>;
  loadUnpaidInvoices: (partyId: number, direction: 'SALE' | 'PURCHASE' | 'ALL') => Promise<void>;
  linkPaymentToBills: (
    paymentTxnId: number,
    allocations: Array<{ invoice_txn_id: number; allocated_amount: number }>
  ) => Promise<{ success: boolean; error?: string }>;
  recordPayment: (data: CreatePaymentInput) => Promise<boolean>;
  updatePayment: (txnId: number, data: CreatePaymentInput) => Promise<boolean>;
  deletePayment: (txnId: number) => Promise<boolean>;
  recordExpense: (data: CreateExpenseInput) => Promise<boolean>;
  updateExpense: (txnId: number, data: CreateExpenseInput) => Promise<boolean>;
  createExpenseCategory: (name: string, description?: string) => Promise<boolean>;
}

export const usePaymentStore = create<PaymentState>((set, get) => ({
  payments: [],
  expenses: [],
  expenseCategories: [],
  unpaidInvoices: [],
  loading: false,
  error: null,

  isPaymentModalOpen: false,
  paymentModalType: 'IN',
  isExpenseModalOpen: false,

  setIsPaymentModalOpen: (open, type = 'IN') =>
    set({ isPaymentModalOpen: open, paymentModalType: type, unpaidInvoices: [] }),
  setIsExpenseModalOpen: (open) => set({ isExpenseModalOpen: open }),

  loadPayments: async (filter?: any) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.listPayments(filter);
      if ((res as any)?.superseded) return;
      if (res.success && res.payments) {
        set({ payments: res.payments, loading: false });
      } else {
        set({ error: res.error, loading: false });
      }
    } catch (err: any) {
      if (err?.superseded || err?.name === 'SupersededTaskError') return;
      set({ error: err.message, loading: false });
    }
  },

  loadExpenses: async (filter?: any) => {
    try {
      const res = await window.api.listExpenses(filter);
      if ((res as any)?.superseded) return;
      if (res.success && res.expenses) {
        set({ expenses: res.expenses });
      }
    } catch (err: any) {
      if (err?.superseded || err?.name === 'SupersededTaskError') return;
      console.error('[PaymentStore] loadExpenses error:', err);
    }
  },

  loadExpenseCategories: async () => {
    try {
      const res = await window.api.listExpenseCategories();
      if (res.success && res.categories) {
        set({ expenseCategories: res.categories });
      }
    } catch (err: any) {
      console.error('[PaymentStore] loadExpenseCategories error:', err);
    }
  },

  loadUnpaidInvoices: async (partyId: number, direction: 'SALE' | 'PURCHASE' | 'ALL') => {
    try {
      const res = await window.api.getUnpaidInvoicesForParty(partyId, direction);
      if (res.success && res.invoices) {
        set({ unpaidInvoices: res.invoices });
      } else {
        set({ unpaidInvoices: [] });
      }
    } catch (err: any) {
      console.error('[PaymentStore] loadUnpaidInvoices error:', err);
      set({ unpaidInvoices: [] });
    }
  },

  linkPaymentToBills: async (
    paymentTxnId: number,
    allocations: Array<{ invoice_txn_id: number; allocated_amount: number }>
  ) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.linkPaymentToBills(paymentTxnId, allocations);
      if (res.success) {
        await get().loadPayments();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ loading: false });
        return { success: true };
      }
      set({ error: res.error, loading: false });
      return { success: false, error: res.error || 'Failed to link payment' };
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return { success: false, error: err.message || 'Failed to link payment' };
    }
  },

  recordPayment: async (data: CreatePaymentInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.recordPayment(data);
      if (res.success) {
        await get().loadPayments();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ isPaymentModalOpen: false, loading: false });
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  updatePayment: async (txnId: number, data: CreatePaymentInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.updatePayment(txnId, data);
      if (res.success) {
        await get().loadPayments();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ isPaymentModalOpen: false, loading: false });
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  deletePayment: async (txnId: number) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.deletePayment(txnId);
      if (res.success) {
        await get().loadPayments();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ loading: false });
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  recordExpense: async (data: CreateExpenseInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.recordExpense(data);
      if (res.success) {
        await get().loadExpenses();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ isExpenseModalOpen: false, loading: false });
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  updateExpense: async (txnId: number, data: CreateExpenseInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.updateExpense(txnId, data);
      if (res.success) {
        await get().loadExpenses();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }
        set({ isExpenseModalOpen: false, loading: false });
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  createExpenseCategory: async (name: string, description?: string) => {
    try {
      const res = await window.api.createExpenseCategory(name, description);
      if (res.success) {
        await get().loadExpenseCategories();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[PaymentStore] createExpenseCategory error:', err);
      return false;
    }
  },
}));
