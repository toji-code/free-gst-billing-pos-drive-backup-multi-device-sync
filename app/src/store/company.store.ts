import { create } from 'zustand';
import {
  CloseFiscalYearInput,
  CloseFiscalYearResult,
  CompanyDeletionStats,
  CompanyMeta,
  CompanyProfile,
} from '../types/company';

async function resetCompanyScopedCaches(dashboardSnapshot?: {
  metrics: any;
  salesGraphData: any;
}): Promise<void> {
  try {
    const [
      { usePartyStore },
      { useItemStore },
      { useTaxStore },
      { useInventoryStore },
      { useSalesStore },
      { usePurchaseStore },
      { useDashboardStore },
      { useBankingStore },
      { usePaymentStore },
      { useReportsStore },
      { useLedgerStore },
      { useManufacturingStore },
      { useMarketingSharedStore },
      { usePOSStore },
    ] = await Promise.all([
      import('./party.store'),
      import('./item.store'),
      import('./tax.store'),
      import('./inventory.store'),
      import('./sales.store'),
      import('./purchase.store'),
      import('./dashboard.store'),
      import('./banking.store'),
      import('./payment.store'),
      import('./reports.store'),
      import('./ledger.store'),
      import('./manufacturing.store'),
      import('./marketing.store'),
      import('./pos.store'),
    ]);
    usePartyStore.setState({ parties: [], selectedParty: null });
    useItemStore.setState({ items: [], selectedItem: null });
    useTaxStore.setState({ taxCodes: [] });
    useInventoryStore.setState({ stores: [] });
    useSalesStore.setState({ paymentTypes: [], transactions: [] });
    usePurchaseStore.setState({ paymentTypes: [], transactions: [] });
    useBankingStore.setState({ accounts: [], cashSummary: null });
    usePaymentStore.setState({ payments: [], expenses: [], summaryStatsByType: {} });
    useLedgerStore.setState({
      accounts: [],
      trialBalance: null,
      dayBook: [],
      financialStatements: null,
      bankReconciliation: null,
      auditLogs: [],
      currentLedger: null,
      editingVoucher: null,
      editingAccount: null,
      selectedAccountId: null,
      error: null,
    });
    useManufacturingStore.setState({
      boms: [],
      selectedBOM: null,
      orders: [],
      editingBOM: null,
      producingBOM: null,
      error: null,
    });
    useMarketingSharedStore.setState({
      newOrdersBadgeCount: 0,
      activePosterPngDataUrl: null,
      activePosterCaption: '',
      activePosterDesign: null,
    });
    usePOSStore.getState().clearCart?.();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bgs:search-cache-invalidate', { detail: { scope: 'all' } }));
    }
    useReportsStore.setState({
      activeResult: null,
      pnl: null,
      balanceSheet: null,
      cashFlow: null,
      gstr1: null,
      gstr2: null,
      gstr3b: null,
      error: undefined,
    });
    if (dashboardSnapshot?.metrics) {
      useDashboardStore.setState({
        metrics: dashboardSnapshot.metrics,
        salesGraphData: dashboardSnapshot.salesGraphData || null,
        loading: false,
        graphLoading: false,
        error: undefined,
      });
    } else {
      useDashboardStore.setState({
        metrics: null,
        salesGraphData: null,
        loading: false,
        graphLoading: false,
        error: undefined,
      });
    }
  } catch (err) {
    console.warn('[CompanyStore] Failed to reset company-scoped caches:', err);
  }
}

interface CompanyState {
  companies: CompanyMeta[];
  activeCompany: CompanyMeta | null;
  workspaceEpoch: number;
  isLoading: boolean;
  isCreateModalOpen: boolean;
  isFiscalYearModalOpen: boolean;
  error: string | null;

  fetchCompanies: () => Promise<void>;
  loadCompanies: () => Promise<void>;
  createCompany: (profile: CompanyProfile) => Promise<boolean>;
  switchCompany: (companyId: string) => Promise<boolean>;
  backupCompany: () => Promise<string | null>;
  closeFiscalYearAndRollover: (input: CloseFiscalYearInput) => Promise<CloseFiscalYearResult>;
  renameFiscalYear: (companyId: string, newLabel: string) => Promise<boolean>;
  setFiscalYearArchived: (companyId: string, archived: boolean) => Promise<boolean>;
  deleteFiscalYear: (companyId: string) => Promise<{ success: boolean; error?: string }>;
  getCompanyDeletionStats: () => Promise<Record<string, CompanyDeletionStats>>;
  deleteEmptyCompany: (companyId: string) => Promise<{
    success: boolean;
    zeroCompanies?: boolean;
    error?: string;
  }>;
  deleteCompanySafely: (input: {
    companyId: string;
    typedConfirm: string;
    consentAccepted: boolean;
    ownerPin?: string;
    deleteCloudData?: boolean;
  }) => Promise<{
    success: boolean;
    zeroCompanies?: boolean;
    error?: string;
  }>;
  setCreateModalOpen: (open: boolean) => void;
  setFiscalYearModalOpen: (open: boolean) => void;
}

export const useCompanyStore = create<CompanyState>((set, get) => ({
  companies: [],
  activeCompany: null,
  workspaceEpoch: 0,
  isLoading: false,
  isCreateModalOpen: false,
  isFiscalYearModalOpen: false,
  error: null,

  fetchCompanies: async () => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const [companies, active] = await Promise.all([
          window.api.listCompanies(),
          window.api.getActiveCompany(),
        ]);
        set({ companies, activeCompany: active, isLoading: false });
      } else {
        // Fallback for browser mock/preview
        const mock: CompanyMeta = {
          id: 'COMP_DEMO_01',
          name: 'Demo Enterprises Ltd',
          gstin: '29ABCDE1234F1Z5',
          state: '29-Karnataka',
          phone: '9876543210',
          dbFileName: 'demo.sqlite',
          dbPath: 'C:/AppData/BillingApp/companies/demo.sqlite',
          createdAt: new Date().toISOString(),
          lastOpenedAt: new Date().toISOString(),
        };
        set({ companies: [mock], activeCompany: mock, isLoading: false });
      }
    } catch (err: any) {
      set({ error: err.message || 'Failed to fetch companies', isLoading: false });
    }
  },

  loadCompanies: async () => {
    await get().fetchCompanies();
  },

  createCompany: async (profile: CompanyProfile) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.createCompany(profile);
        if (res.success && res.company) {
          await get().fetchCompanies();
          set({ isCreateModalOpen: false, isLoading: false });
          return true;
        } else {
          set({ error: res.error || 'Failed to create company', isLoading: false });
          return false;
        }
      }
      return false;
    } catch (err: any) {
      set({ error: err.message || 'Error creating company', isLoading: false });
      return false;
    }
  },

  switchCompany: async (companyId: string) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.switchCompany(companyId);
        if (res.success && res.company) {
          const nextEpoch = ((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0) + 1;
          (globalThis as any).__BGS_WORKSPACE_EPOCH__ = nextEpoch;
          await resetCompanyScopedCaches(res.dashboardSnapshot);
          await get().fetchCompanies();
          set({
            activeCompany: res.company,
            workspaceEpoch: nextEpoch,
            isLoading: false,
          });
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
          return true;
        } else {
          set({ error: res.error || 'Failed to switch company', isLoading: false });
          return false;
        }
      }
      return false;
    } catch (err: any) {
      set({ error: err.message || 'Error switching company', isLoading: false });
      return false;
    }
  },

  backupCompany: async () => {
    try {
      if (window.api) {
        const res = await window.api.backupCompany();
        if (res.success) {
          return res.backupPath;
        }
      }
      return null;
    } catch (err) {
      console.error('Backup failed:', err);
      return null;
    }
  },

  closeFiscalYearAndRollover: async (input: CloseFiscalYearInput) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.closeFiscalYearAndRollover(input);
        if (res.success) {
          await resetCompanyScopedCaches();
          await get().fetchCompanies();
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
          set({ isLoading: false });
          return res;
        } else {
          set({ error: res.error || 'Failed to close fiscal year', isLoading: false });
          return res;
        }
      }
      return { success: false, error: 'Desktop API unavailable' };
    } catch (err: any) {
      const msg = err.message || 'Failed to close fiscal year';
      set({ error: msg, isLoading: false });
      return { success: false, error: msg };
    }
  },

  renameFiscalYear: async (companyId: string, newLabel: string) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.renameFiscalYear(companyId, newLabel);
        if (res.success) {
          await get().fetchCompanies();
          set({ isLoading: false });
          return true;
        }
        set({ error: res.error || 'Failed to rename fiscal year', isLoading: false });
      }
      return false;
    } catch (err: any) {
      set({ error: err.message || 'Failed to rename fiscal year', isLoading: false });
      return false;
    }
  },

  setFiscalYearArchived: async (companyId: string, archived: boolean) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.setFiscalYearArchived(companyId, archived);
        if (res.success) {
          await get().fetchCompanies();
          set({ isLoading: false });
          return true;
        }
        set({ error: res.error || 'Failed to update archive status', isLoading: false });
      }
      return false;
    } catch (err: any) {
      set({ error: err.message || 'Failed to update archive status', isLoading: false });
      return false;
    }
  },

  deleteFiscalYear: async (companyId: string) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.deleteFiscalYear(companyId);
        if (res.success) {
          await get().fetchCompanies();
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
          set({ isLoading: false });
          return { success: true };
        }
        set({ error: res.error || 'Failed to delete fiscal year', isLoading: false });
        return { success: false, error: res.error };
      }
      return { success: false, error: 'Desktop API unavailable' };
    } catch (err: any) {
      const msg = err.message || 'Failed to delete fiscal year';
      set({ error: msg, isLoading: false });
      return { success: false, error: msg };
    }
  },

  getCompanyDeletionStats: async () => {
    try {
      if (window.api) {
        const res = await window.api.getCompanyDeletionStats();
        if (res.success && res.stats) return res.stats;
      }
    } catch {
      // ignore
    }
    return {};
  },

  deleteEmptyCompany: async (companyId: string) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.deleteEmptyCompany(companyId);
        if (res.success) {
          await get().fetchCompanies();
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
          set({ isLoading: false });
          return { success: true, zeroCompanies: res.zeroCompanies };
        }
        set({ error: res.error || 'Failed to delete company', isLoading: false });
        return { success: false, error: res.error };
      }
      return { success: false, error: 'Desktop API unavailable' };
    } catch (err: any) {
      const msg = err.message || 'Failed to delete company';
      set({ error: msg, isLoading: false });
      return { success: false, error: msg };
    }
  },

  deleteCompanySafely: async (input: {
    companyId: string;
    typedConfirm: string;
    consentAccepted: boolean;
    ownerPin?: string;
    deleteCloudData?: boolean;
  }) => {
    set({ isLoading: true, error: null });
    try {
      if (window.api) {
        const res = await window.api.deleteCompanySafely(input);
        if (res.success) {
          await get().fetchCompanies();
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
          set({ isLoading: false });
          return { success: true, zeroCompanies: res.zeroCompanies };
        }
        set({ error: res.error || 'Failed to delete company', isLoading: false });
        return { success: false, error: res.error };
      }
      return { success: false, error: 'Desktop API unavailable' };
    } catch (err: any) {
      const msg = err.message || 'Failed to delete company';
      set({ error: msg, isLoading: false });
      return { success: false, error: msg };
    }
  },

  setCreateModalOpen: (open: boolean) => set({ isCreateModalOpen: open }),
  setFiscalYearModalOpen: (open: boolean) => set({ isFiscalYearModalOpen: open }),
}));
