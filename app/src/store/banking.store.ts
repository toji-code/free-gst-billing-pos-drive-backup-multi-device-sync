import { create } from 'zustand';
import {
  AccountStatementResult,
  AdjustBankBalanceInput,
  BankAccount,
  CreateBankAccountInput,
  UpdateBankAccountInput,
  AdjustCashInput,
  BankTransferInput,
  ChequeRecord,
  CreateChequeInput,
  UpdateChequeStatusInput,
  CashRegisterSummary,
  LoanAccount,
  FixedAsset,
  BusinessUpiId,
  CreateBusinessUpiInput,
  UpdateBusinessUpiInput,
} from '../types/banking';

let latestStatementRequestId = 0;
let latestAccountsRequestId = 0;
let latestCashSummaryRequestId = 0;

function getBankingWorkspaceEpoch(): number {
  const raw = (globalThis as any).__BGS_WORKSPACE_EPOCH__;
  return typeof raw === 'number' ? raw : 0;
}

function emitDataChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bgs:data-changed'));
  }
}

const STALE_ELECTRON_BRIDGE_MSG =
  'Desktop backend bridge needs a restart to load new Business UPI APIs. Close the Electron window and restart npm run dev (or relaunch the app).';

function hasBridgeMethod(methodName: keyof Window['api']): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as any).api) &&
    typeof (window as any).api[methodName] === 'function'
  );
}

interface BankingState {
  accounts: BankAccount[];
  cashSummary: CashRegisterSummary | null;
  cheques: ChequeRecord[];
  loans: LoanAccount[];
  fixedAssets: FixedAsset[];
  upiIds: BusinessUpiId[];
  accountStatement: AccountStatementResult | null;
  statementLoading: boolean;
  loading: boolean;
  error: string | null;

  // Modals
  isAddAccountOpen: boolean;
  editingAccount: BankAccount | null;
  isAdjustCashOpen: boolean;
  isTransferOpen: boolean;

  // Actions
  setIsAddAccountOpen: (open: boolean) => void;
  setEditingAccount: (account: BankAccount | null) => void;
  setIsAdjustCashOpen: (open: boolean) => void;
  setIsTransferOpen: (open: boolean) => void;

  loadAccounts: () => Promise<void>;
  loadCashSummary: (filter?: { startDate?: string; endDate?: string }) => Promise<void>;
  loadCheques: (filter?: any) => Promise<void>;
  loadLoans: () => Promise<void>;
  loadFixedAssets: () => Promise<void>;
  loadUpiIds: () => Promise<void>;
  loadAccountStatement: (
    accountId: number,
    filter?: { startDate?: string; endDate?: string; search?: string; limit?: number; offset?: number; append?: boolean }
  ) => Promise<AccountStatementResult | null>;

  createAccount: (data: CreateBankAccountInput) => Promise<boolean>;
  updateAccount: (id: number, data: UpdateBankAccountInput) => Promise<boolean>;
  deleteAccount: (accountId: number, reassignBankId?: number | null) => Promise<boolean>;
  createUpiId: (data: CreateBusinessUpiInput) => Promise<BusinessUpiId | null>;
  updateUpiId: (id: number, data: UpdateBusinessUpiInput) => Promise<BusinessUpiId | null>;
  setPrimaryUpiId: (id: number) => Promise<boolean>;
  deleteUpiId: (id: number) => Promise<boolean>;
  adjustCash: (data: AdjustCashInput) => Promise<boolean>;
  updateCashAdjustment: (adjId: number, data: AdjustCashInput) => Promise<boolean>;
  deleteCashAdjustment: (adjId: number) => Promise<boolean>;
  adjustBankBalance: (data: AdjustBankBalanceInput) => Promise<boolean>;
  toggleBankEntryReconciled: (txnId: number) => Promise<boolean>;
  deleteBankTransactionEntry: (txnId: number) => Promise<boolean>;
  transferBankToBank: (data: BankTransferInput) => Promise<boolean>;
  createCheque: (data: CreateChequeInput) => Promise<boolean>;
  updateChequeEntry: (chequeId: number, data: Partial<CreateChequeInput>) => Promise<boolean>;
  deleteChequeEntry: (chequeId: number) => Promise<boolean>;
  updateChequeStatus: (data: UpdateChequeStatusInput) => Promise<boolean>;

  createLoan: (data: any) => Promise<LoanAccount | null>;
  updateLoan: (loanId: number, data: any) => Promise<LoanAccount | null>;
  topUpLoan: (data: any) => Promise<LoanAccount | null>;
  recordLoanPayment: (data: any) => Promise<LoanAccount | null>;
  deleteLoan: (loanId: number) => Promise<boolean>;
  deleteLoanTransaction: (txnId: number) => Promise<LoanAccount | null>;

  createFixedAsset: (data: any) => Promise<boolean>;
  updateFixedAsset: (assetId: number, data: any) => Promise<boolean>;
  recordAssetDepreciation: (data: any) => Promise<boolean>;
  runAnnualDepreciation: (depDate?: string) => Promise<{ updatedCount: number; totalDepreciation: number } | null>;
  disposeFixedAsset: (data: any) => Promise<boolean>;
  deleteFixedAsset: (assetId: number) => Promise<boolean>;
}

export const useBankingStore = create<BankingState>((set, get) => ({
  accounts: [],
  cashSummary: null,
  cheques: [],
  loans: [],
  fixedAssets: [],
  upiIds: [],
  accountStatement: null,
  statementLoading: false,
  loading: false,
  error: null,

  isAddAccountOpen: false,
  editingAccount: null,
  isAdjustCashOpen: false,
  isTransferOpen: false,

  setIsAddAccountOpen: (open) => set({ isAddAccountOpen: open, editingAccount: null }),
  setEditingAccount: (account) => set({ editingAccount: account, isAddAccountOpen: true }),
  setIsAdjustCashOpen: (open) => set({ isAdjustCashOpen: open }),
  setIsTransferOpen: (open) => set({ isTransferOpen: open }),

  loadAccounts: async () => {
    const reqId = ++latestAccountsRequestId;
    const epochAtStart = getBankingWorkspaceEpoch();
    set({ loading: true, error: null });
    try {
      const res = await window.api.listBankAccounts();
      if (reqId !== latestAccountsRequestId || epochAtStart !== getBankingWorkspaceEpoch()) return;
      if ((res as any)?.superseded) return;
      if (res.success && res.accounts) {
        set({ accounts: res.accounts, loading: false });
      } else {
        set({ error: res.error || 'Failed to load accounts', loading: false });
      }
    } catch (err: any) {
      if (reqId !== latestAccountsRequestId || epochAtStart !== getBankingWorkspaceEpoch()) return;
      if (err?.superseded || err?.name === 'SupersededTaskError') return;
      set({ error: err.message, loading: false });
    }
  },

  loadCashSummary: async (filter?: { startDate?: string; endDate?: string }) => {
    const reqId = ++latestCashSummaryRequestId;
    const epochAtStart = getBankingWorkspaceEpoch();
    try {
      const res = await window.api.getCashRegisterSummary(filter);
      if (reqId !== latestCashSummaryRequestId || epochAtStart !== getBankingWorkspaceEpoch()) return;
      if ((res as any)?.superseded) return;
      if (res.success && res.summary) {
        set({ cashSummary: res.summary });
      }
    } catch (err: any) {
      if (reqId !== latestCashSummaryRequestId || epochAtStart !== getBankingWorkspaceEpoch()) return;
      if (err?.superseded || err?.name === 'SupersededTaskError') return;
      console.error('[BankingStore] loadCashSummary error:', err);
    }
  },

  loadCheques: async (filter?: any) => {
    try {
      const res = await window.api.listCheques(filter);
      if (res.success && res.cheques) {
        set({ cheques: res.cheques });
      }
    } catch (err: any) {
      console.error('[BankingStore] loadCheques error:', err);
    }
  },

  loadLoans: async () => {
    try {
      const res = await window.api.listLoans();
      if (res.success && res.loans) {
        set({ loans: res.loans });
      }
    } catch (err: any) {
      console.error('[BankingStore] loadLoans error:', err);
    }
  },

  loadFixedAssets: async () => {
    try {
      const res = await window.api.listFixedAssets();
      if (res.success && res.assets) {
        set({ fixedAssets: res.assets });
      }
    } catch (err: any) {
      console.error('[BankingStore] loadFixedAssets error:', err);
    }
  },

  loadAccountStatement: async (accountId, filter) => {
    const reqId = ++latestStatementRequestId;
    const epochAtStart = getBankingWorkspaceEpoch();
    const { append, ...ipcFilter } = filter || {};
    if (!append) {
      set({ statementLoading: true });
    }
    try {
      const res = await window.api.getAccountStatement(accountId, ipcFilter);
      if (
        reqId !== latestStatementRequestId ||
        epochAtStart !== getBankingWorkspaceEpoch() ||
        (res as any)?.superseded
      ) {
        return null;
      }
      if (res.success && res.statement) {
        const prev = get().accountStatement;
        if (append && prev && prev.account.account_id === accountId) {
          const seen = new Set(prev.entries.map((e) => e.id));
          const merged = [...prev.entries, ...res.statement.entries.filter((e) => !seen.has(e.id))];
          const nextStmt = { ...res.statement, entries: merged };
          set({ accountStatement: nextStmt, statementLoading: false });
          return nextStmt;
        }
        set({ accountStatement: res.statement, statementLoading: false });
        return res.statement;
      }
      set({ statementLoading: false });
      return null;
    } catch (err: any) {
      if (reqId === latestStatementRequestId && !err?.superseded && err?.name !== 'SupersededTaskError') {
        console.error('[BankingStore] loadAccountStatement error:', err);
        set({ statementLoading: false });
      }
      return null;
    }
  },

  createAccount: async (data: CreateBankAccountInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.createBankAccount(data);
      if (res.success) {
        await Promise.all([get().loadAccounts(), get().loadCashSummary()]);
        set({ isAddAccountOpen: false, loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  updateAccount: async (id: number, data: UpdateBankAccountInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.updateBankAccount(id, data);
      if (res.success) {
        await Promise.all([get().loadAccounts(), get().loadCashSummary()]);
        set({ isAddAccountOpen: false, editingAccount: null, loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  adjustCash: async (data: AdjustCashInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.adjustCash(data);
      if (res.success) {
        await Promise.all([
          get().loadAccounts(),
          get().loadCashSummary(),
          get().loadAccountStatement(1),
        ]);
        set({ isAdjustCashOpen: false, loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  adjustBankBalance: async (data: AdjustBankBalanceInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.adjustBankBalance(data);
      if (res.success) {
        await Promise.all([
          get().loadAccounts(),
          get().loadCashSummary(),
          get().loadAccountStatement(data.account_id),
        ]);
        set({ loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  transferBankToBank: async (data: BankTransferInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.transferBankToBank(data);
      if (res.success) {
        await Promise.all([
          get().loadAccounts(),
          get().loadCashSummary(),
        ]);
        set({ isTransferOpen: false, loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  createCheque: async (data: CreateChequeInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.createCheque(data);
      if (res.success) {
        await Promise.all([get().loadCheques(), get().loadCashSummary()]);
        set({ loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error, loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  updateChequeStatus: async (data: UpdateChequeStatusInput) => {
    try {
      const res = await window.api.updateChequeStatus(data);
      if (res.success) {
        await Promise.all([
          get().loadCheques(),
          get().loadAccounts(),
          get().loadCashSummary(),
        ]);
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] updateChequeStatus error:', err);
      return false;
    }
  },

  createLoan: async (data: any) => {
    try {
      const res = await window.api.createLoan(data);
      if (res.success && res.loan) {
        await Promise.all([get().loadLoans(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return res.loan;
      }
      return null;
    } catch (err: any) {
      console.error('[BankingStore] createLoan error:', err);
      return null;
    }
  },

  updateLoan: async (loanId: number, data: any) => {
    try {
      const res = await window.api.updateLoan(loanId, data);
      if (res.success && res.loan) {
        await get().loadLoans();
        emitDataChanged();
        return res.loan;
      }
      return null;
    } catch (err: any) {
      console.error('[BankingStore] updateLoan error:', err);
      return null;
    }
  },

  topUpLoan: async (data: any) => {
    try {
      const res = await window.api.topUpLoan(data);
      if (res.success && res.loan) {
        await Promise.all([get().loadLoans(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return res.loan;
      }
      return null;
    } catch (err: any) {
      console.error('[BankingStore] topUpLoan error:', err);
      return null;
    }
  },

  recordLoanPayment: async (data: any) => {
    try {
      const res = await window.api.recordLoanPayment(data);
      if (res.success && res.loan) {
        await Promise.all([get().loadLoans(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return res.loan;
      }
      return null;
    } catch (err: any) {
      console.error('[BankingStore] recordLoanPayment error:', err);
      return null;
    }
  },

  deleteLoan: async (loanId: number) => {
    try {
      const res = await window.api.deleteLoan(loanId);
      if (res.success) {
        await get().loadLoans();
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] deleteLoan error:', err);
      return false;
    }
  },

  createFixedAsset: async (data: any) => {
    try {
      const res = await window.api.createFixedAsset(data);
      if (res.success) {
        await get().loadFixedAssets();
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] createFixedAsset error:', err);
      return false;
    }
  },

  updateFixedAsset: async (assetId: number, data: any) => {
    try {
      const res = await window.api.updateFixedAsset(assetId, data);
      if (res.success) {
        await get().loadFixedAssets();
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] updateFixedAsset error:', err);
      return false;
    }
  },

  recordAssetDepreciation: async (data: any) => {
    try {
      const res = await window.api.recordAssetDepreciation(data);
      if (res.success) {
        await get().loadFixedAssets();
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] recordAssetDepreciation error:', err);
      return false;
    }
  },

  runAnnualDepreciation: async (depDate?: string) => {
    try {
      const res = await window.api.runAnnualDepreciation(depDate);
      if (res.success && res.summary) {
        await get().loadFixedAssets();
        emitDataChanged();
        return res.summary;
      }
      return null;
    } catch (err: any) {
      console.error('[BankingStore] runAnnualDepreciation error:', err);
      return null;
    }
  },

  disposeFixedAsset: async (data: any) => {
    try {
      const res = await window.api.disposeFixedAsset(data);
      if (res.success) {
        await Promise.all([get().loadFixedAssets(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] disposeFixedAsset error:', err);
      return false;
    }
  },

  deleteFixedAsset: async (assetId: number) => {
    try {
      const res = await window.api.deleteFixedAsset(assetId);
      if (res.success) {
        await get().loadFixedAssets();
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] deleteFixedAsset error:', err);
      return false;
    }
  },

  loadUpiIds: async () => {
    if (!hasBridgeMethod('listBusinessUpiIds')) {
      set({ error: STALE_ELECTRON_BRIDGE_MSG });
      return;
    }
    try {
      const res = await window.api.listBusinessUpiIds();
      if (res.success && res.upiIds) {
        set({ upiIds: res.upiIds, error: null });
      }
    } catch (err: any) {
      console.error('[BankingStore] loadUpiIds error:', err);
    }
  },

  deleteAccount: async (accountId: number, reassignBankId?: number | null) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.deleteBankAccount(accountId, reassignBankId);
      if (res.success) {
        await Promise.all([
          get().loadAccounts(),
          get().loadCashSummary(),
          get().loadUpiIds(),
        ]);
        set({ loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error || 'Failed to delete bank account', loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  createUpiId: async (data: CreateBusinessUpiInput) => {
    if (!hasBridgeMethod('createBusinessUpiId')) {
      set({ error: STALE_ELECTRON_BRIDGE_MSG });
      return null;
    }
    try {
      const res = await window.api.createBusinessUpiId(data);
      if (res.success && res.upi) {
        await get().loadUpiIds();
        emitDataChanged();
        return res.upi;
      }
      set({ error: res.error || 'Failed to create UPI ID' });
      return null;
    } catch (err: any) {
      set({ error: err.message });
      return null;
    }
  },

  updateUpiId: async (id: number, data: UpdateBusinessUpiInput) => {
    if (!hasBridgeMethod('updateBusinessUpiId')) {
      set({ error: STALE_ELECTRON_BRIDGE_MSG });
      return null;
    }
    try {
      const res = await window.api.updateBusinessUpiId(id, data);
      if (res.success && res.upi) {
        await get().loadUpiIds();
        emitDataChanged();
        return res.upi;
      }
      set({ error: res.error || 'Failed to update UPI ID' });
      return null;
    } catch (err: any) {
      set({ error: err.message });
      return null;
    }
  },

  setPrimaryUpiId: async (id: number) => {
    if (!hasBridgeMethod('setPrimaryBusinessUpiId')) {
      set({ error: STALE_ELECTRON_BRIDGE_MSG });
      return false;
    }
    try {
      const res = await window.api.setPrimaryBusinessUpiId(id);
      if (res.success) {
        await get().loadUpiIds();
        emitDataChanged();
        return true;
      }
      set({ error: res.error || 'Failed to set primary UPI ID' });
      return false;
    } catch (err: any) {
      set({ error: err.message });
      return false;
    }
  },

  deleteUpiId: async (id: number) => {
    if (!hasBridgeMethod('deleteBusinessUpiId')) {
      set({ error: STALE_ELECTRON_BRIDGE_MSG });
      return false;
    }
    try {
      const res = await window.api.deleteBusinessUpiId(id);
      if (res.success) {
        await get().loadUpiIds();
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] deleteUpiId error:', err);
      return false;
    }
  },

  updateCashAdjustment: async (adjId: number, data: AdjustCashInput) => {
    set({ loading: true, error: null });
    try {
      const res = await window.api.updateCashAdjustment(adjId, data);
      if (res.success) {
        await Promise.all([
          get().loadAccounts(),
          get().loadCashSummary(),
          get().loadAccountStatement(1),
        ]);
        set({ loading: false });
        emitDataChanged();
        return true;
      }
      set({ error: res.error || 'Failed to update cash adjustment', loading: false });
      return false;
    } catch (err: any) {
      set({ error: err.message, loading: false });
      return false;
    }
  },

  deleteCashAdjustment: async (adjId: number) => {
    try {
      const res = await window.api.deleteCashAdjustment(adjId);
      if (res.success) {
        await Promise.all([
          get().loadAccounts(),
          get().loadCashSummary(),
          get().loadAccountStatement(1),
        ]);
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] deleteCashAdjustment error:', err);
      return false;
    }
  },

  toggleBankEntryReconciled: async (txnId: number) => {
    try {
      const res = await window.api.toggleBankEntryReconciled(txnId);
      if (res.success) {
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] toggleBankEntryReconciled error:', err);
      return false;
    }
  },

  deleteBankTransactionEntry: async (txnId: number) => {
    try {
      const res = await window.api.deleteBankTransactionEntry(txnId);
      if (res.success) {
        await Promise.all([get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] deleteBankTransactionEntry error:', err);
      return false;
    }
  },

  updateChequeEntry: async (chequeId: number, data: Partial<CreateChequeInput>) => {
    try {
      const res = await window.api.updateChequeEntry(chequeId, data);
      if (res.success) {
        await Promise.all([get().loadCheques(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] updateChequeEntry error:', err);
      return false;
    }
  },

  deleteChequeEntry: async (chequeId: number) => {
    try {
      const res = await window.api.deleteChequeEntry(chequeId);
      if (res.success) {
        await Promise.all([get().loadCheques(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return true;
      }
      return false;
    } catch (err: any) {
      console.error('[BankingStore] deleteChequeEntry error:', err);
      return false;
    }
  },

  deleteLoanTransaction: async (txnId: number) => {
    try {
      const res = await window.api.deleteLoanTransaction(txnId);
      if (res.success && res.loan) {
        await Promise.all([get().loadLoans(), get().loadAccounts(), get().loadCashSummary()]);
        emitDataChanged();
        return res.loan;
      }
      return null;
    } catch (err: any) {
      console.error('[BankingStore] deleteLoanTransaction error:', err);
      return null;
    }
  },
}));
