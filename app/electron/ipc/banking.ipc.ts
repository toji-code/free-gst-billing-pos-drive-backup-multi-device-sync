import { ipcMain } from 'electron';
import { getActiveDatabasePath } from '../db/connection';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import { BankingRepository } from '../db/repositories/banking.repo';
import { LoanRepository } from '../db/repositories/loan.repo';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { SyncEngineService } from '../services/sync-engine.service';
import {
  CreateBankAccountInput,
  UpdateBankAccountInput,
  AdjustCashInput,
  AdjustBankBalanceInput,
  BankTransferInput,
  CreateChequeInput,
  UpdateChequeStatusInput,
  CreateBusinessUpiInput,
  UpdateBusinessUpiInput,
} from '../../src/types/banking';

export function registerBankingIPC(): void {
  const bankingRepo = new BankingRepository();
  const loanRepo = new LoanRepository();

  ipcMain.handle('banking:list-accounts', async () => {
    try {
      const accounts = bankingRepo.listBankAccounts();
      return { success: true, accounts };
    } catch (err: any) {
      console.error('[IPC] banking:list-accounts error:', err);
      return { success: false, error: err.message || 'Failed to list bank accounts' };
    }
  });

  ipcMain.handle('banking:create-account', async (_event, input: CreateBankAccountInput) => {
    try {
      const account = bankingRepo.createBankAccount(input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_bank_accounts', pkValue: account.account_id, operation: 'UPSERT' });
      ActivityLoggerService.log({
        actionType: 'CREATE',
        moduleName: 'Cash & Bank',
        description: `Created bank/UPI account "${account.account_name}"`,
        entityType: 'bank_account',
        entityId: account.account_id,
      });
      return { success: true, account };
    } catch (err: any) {
      console.error('[IPC] banking:create-account error:', err);
      return { success: false, error: err.message || 'Failed to create bank account' };
    }
  });

  ipcMain.handle('banking:update-account', async (_event, id: number, input: UpdateBankAccountInput) => {
    try {
      const account = bankingRepo.updateBankAccount(id, input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_bank_accounts', pkValue: id, operation: 'UPSERT' });
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Cash & Bank',
        description: `Updated bank/UPI account "${account.account_name}"`,
        entityType: 'bank_account',
        entityId: id,
      });
      return { success: true, account };
    } catch (err: any) {
      console.error('[IPC] banking:update-account error:', err);
      return { success: false, error: err.message || 'Failed to update bank account' };
    }
  });

  ipcMain.handle('banking:get-cash-summary', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (dbPath && readWorkerClient.isAvailable(dbPath)) {
        const summary = await readWorkerClient.run(
          dbPath,
          'banking:get-cash-summary',
          { filter },
          { channel: 'cash-summary' }
        );
        return { success: true, summary };
      }
      const summary = bankingRepo.getCashRegisterSummary(filter);
      return { success: true, summary };
    } catch (err: any) {
      if (isSupersededTaskError(err)) {
        return { success: false, superseded: true, error: err.message };
      }
      console.error('[IPC] banking:get-cash-summary error:', err);
      return { success: false, error: err.message || 'Failed to get cash summary' };
    }
  });

  ipcMain.handle('banking:adjust-cash', async (_event, input: AdjustCashInput) => {
    try {
      const adjustment = bankingRepo.adjustCash(input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_bank_accounts', pkValue: 1, operation: 'UPSERT' });
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Cash & Bank',
        description: `Adjusted Cash-in-Hand (${input.adj_type === 19 ? 'Add' : 'Reduce'} ₹${Number(input.amount || 0).toFixed(2)})`,
        entityType: 'cash',
      });
      return { success: true, adjustment };
    } catch (err: any) {
      console.error('[IPC] banking:adjust-cash error:', err);
      return { success: false, error: err.message || 'Failed to adjust cash' };
    }
  });

  ipcMain.handle('banking:transfer', async (_event, input: BankTransferInput) => {
    try {
      const result = bankingRepo.transferBankToBank(input);
      SyncEngineService.recordTransactionGraph(result.txn_id);
      ActivityLoggerService.log({
        actionType: 'CREATE',
        moduleName: 'Cash & Bank',
        description: `Recorded Contra transfer ${result.ref_number} (₹${Number(input.amount || 0).toFixed(2)})`,
        entityType: 'contra',
        entityId: result.ref_number,
      });
      return { success: true, result };
    } catch (err: any) {
      console.error('[IPC] banking:transfer error:', err);
      return { success: false, error: err.message || 'Failed to transfer funds' };
    }
  });

  ipcMain.handle('banking:adjust-bank-balance', async (_event, input: AdjustBankBalanceInput) => {
    try {
      const result = bankingRepo.adjustBankBalance(input);
      return { success: true, result };
    } catch (err: any) {
      console.error('[IPC] banking:adjust-bank-balance error:', err);
      return { success: false, error: err.message || 'Failed to adjust bank balance' };
    }
  });

  ipcMain.handle(
    'banking:get-account-statement',
    async (
      _event,
      accountId: number,
      filter?: { startDate?: string; endDate?: string; search?: string; limit?: number; offset?: number }
    ) => {
      try {
        const dbPath = getActiveDatabasePath();
        if (dbPath && readWorkerClient.isAvailable(dbPath)) {
          const statement = await readWorkerClient.run(
            dbPath,
            'banking:get-account-statement',
            { accountId, filter },
            { channel: 'bank-ledger' }
          );
          return { success: true, statement };
        }
        const statement = bankingRepo.getAccountStatement(accountId, filter);
        return { success: true, statement };
      } catch (err: any) {
        if (isSupersededTaskError(err)) {
          return { success: false, superseded: true, error: err.message };
        }
        console.error('[IPC] banking:get-account-statement error:', err);
        return { success: false, error: err.message || 'Failed to load account statement' };
      }
    }
  );

  ipcMain.handle('banking:create-cheque', async (_event, input: CreateChequeInput) => {
    try {
      const cheque = bankingRepo.createChequeEntry(input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_cheque_register', pkValue: cheque.cheque_id, operation: 'UPSERT' });
      return { success: true, cheque };
    } catch (err: any) {
      console.error('[IPC] banking:create-cheque error:', err);
      return { success: false, error: err.message || 'Failed to create cheque entry' };
    }
  });

  ipcMain.handle('banking:list-cheques', async (_event, filter?: any) => {
    try {
      const cheques = bankingRepo.listCheques(filter);
      return { success: true, cheques };
    } catch (err: any) {
      console.error('[IPC] banking:list-cheques error:', err);
      return { success: false, error: err.message || 'Failed to list cheques' };
    }
  });

  ipcMain.handle('banking:update-cheque-status', async (_event, input: UpdateChequeStatusInput) => {
    try {
      const ok = bankingRepo.updateChequeStatus(input);
      if (ok) {
        SyncEngineService.recordSyncMutation({ tableName: 'kb_cheque_register', pkValue: input.cheque_id, operation: 'UPSERT' });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:update-cheque-status error:', err);
      return { success: false, error: err.message || 'Failed to update cheque status' };
    }
  });

  // --- LOAN ACCOUNTS ---
  ipcMain.handle('banking:list-loans', async () => {
    try {
      const loans = loanRepo.listLoans();
      return { success: true, loans };
    } catch (err: any) {
      console.error('[IPC] banking:list-loans error:', err);
      return { success: false, error: err.message || 'Failed to list loans' };
    }
  });

  ipcMain.handle('banking:get-loan', async (_event, loanId: number) => {
    try {
      const loan = loanRepo.getLoan(loanId);
      return { success: true, loan };
    } catch (err: any) {
      console.error('[IPC] banking:get-loan error:', err);
      return { success: false, error: err.message || 'Failed to get loan' };
    }
  });

  ipcMain.handle('banking:create-loan', async (_event, input: any) => {
    try {
      const loan = loanRepo.createLoan(input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_loans', pkValue: loan.loan_id, operation: 'UPSERT' });
      return { success: true, loan };
    } catch (err: any) {
      console.error('[IPC] banking:create-loan error:', err);
      return { success: false, error: err.message || 'Failed to create loan' };
    }
  });

  ipcMain.handle('banking:record-loan-payment', async (_event, input: any) => {
    try {
      const loan = loanRepo.recordPayment(input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_loans', pkValue: input.loan_id, operation: 'UPSERT' });
      return { success: true, loan };
    } catch (err: any) {
      console.error('[IPC] banking:record-loan-payment error:', err);
      return { success: false, error: err.message || 'Failed to record loan payment' };
    }
  });

  ipcMain.handle('banking:delete-loan', async (_event, loanId: number) => {
    try {
      const ok = loanRepo.deleteLoan(loanId);
      if (ok) {
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Deleted Loan account #${loanId}`,
          entityType: 'loan',
          entityId: loanId,
        });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:delete-loan error:', err);
      return { success: false, error: err.message || 'Failed to delete loan' };
    }
  });

  ipcMain.handle('banking:update-loan', async (_event, loanId: number, data: any) => {
    try {
      const loan = loanRepo.updateLoan(loanId, data);
      return { success: true, loan };
    } catch (err: any) {
      console.error('[IPC] banking:update-loan error:', err);
      return { success: false, error: err.message || 'Failed to update loan' };
    }
  });

  ipcMain.handle('banking:topup-loan', async (_event, data: any) => {
    try {
      const loan = loanRepo.topUpLoan(data);
      return { success: true, loan };
    } catch (err: any) {
      console.error('[IPC] banking:topup-loan error:', err);
      return { success: false, error: err.message || 'Failed to record loan top-up' };
    }
  });

  // --- FIXED ASSETS ---
  ipcMain.handle('banking:list-fixed-assets', async () => {
    try {
      const assets = loanRepo.listFixedAssets();
      return { success: true, assets };
    } catch (err: any) {
      console.error('[IPC] banking:list-fixed-assets error:', err);
      return { success: false, error: err.message || 'Failed to list fixed assets' };
    }
  });

  ipcMain.handle('banking:create-fixed-asset', async (_event, input: any) => {
    try {
      const asset = loanRepo.createFixedAsset(input);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_fixed_assets', pkValue: asset.asset_id, operation: 'UPSERT' });
      return { success: true, asset };
    } catch (err: any) {
      console.error('[IPC] banking:create-fixed-asset error:', err);
      return { success: false, error: err.message || 'Failed to create fixed asset' };
    }
  });

  ipcMain.handle('banking:update-fixed-asset', async (_event, assetId: number, data: any) => {
    try {
      const asset = loanRepo.updateFixedAsset(assetId, data);
      SyncEngineService.recordSyncMutation({ tableName: 'kb_fixed_assets', pkValue: assetId, operation: 'UPSERT' });
      return { success: true, asset };
    } catch (err: any) {
      console.error('[IPC] banking:update-fixed-asset error:', err);
      return { success: false, error: err.message || 'Failed to update fixed asset' };
    }
  });

  ipcMain.handle('banking:record-asset-depreciation', async (_event, data: any) => {
    try {
      const asset = loanRepo.recordAssetDepreciation(data);
      return { success: true, asset };
    } catch (err: any) {
      console.error('[IPC] banking:record-asset-depreciation error:', err);
      return { success: false, error: err.message || 'Failed to record asset depreciation' };
    }
  });

  ipcMain.handle('banking:run-annual-depreciation', async (_event, depDate?: string) => {
    try {
      const summary = loanRepo.runAnnualDepreciation(depDate);
      return { success: true, summary };
    } catch (err: any) {
      console.error('[IPC] banking:run-annual-depreciation error:', err);
      return { success: false, error: err.message || 'Failed to run annual depreciation' };
    }
  });

  ipcMain.handle('banking:dispose-fixed-asset', async (_event, data: any) => {
    try {
      const asset = loanRepo.disposeFixedAsset(data);
      return { success: true, asset };
    } catch (err: any) {
      console.error('[IPC] banking:dispose-fixed-asset error:', err);
      return { success: false, error: err.message || 'Failed to dispose fixed asset' };
    }
  });

  ipcMain.handle('banking:delete-fixed-asset', async (_event, assetId: number) => {
    try {
      const ok = loanRepo.deleteFixedAsset(assetId);
      if (ok) {
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Deleted Fixed Asset #${assetId}`,
          entityType: 'fixed_asset',
          entityId: assetId,
        });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:delete-fixed-asset error:', err);
      return { success: false, error: err.message || 'Failed to delete fixed asset' };
    }
  });

  ipcMain.handle(
    'banking:delete-account',
    async (_event, accountId: number, reassignBankId?: number | null) => {
      try {
        const res = bankingRepo.deleteBankAccount(accountId, reassignBankId);
        SyncEngineService.recordSyncMutation({
          tableName: 'kb_bank_accounts',
          pkValue: accountId,
          operation: 'UPSERT',
        });
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Archived bank account #${accountId} (${res.affectedUpiCount} UPI link(s) updated)`,
          entityType: 'bank_account',
          entityId: accountId,
        });
        return res;
      } catch (err: any) {
        console.error('[IPC] banking:delete-account error:', err);
        return { success: false, error: err.message || 'Failed to delete bank account' };
      }
    }
  );

  // Business UPI IDs
  ipcMain.handle('banking:list-upi-ids', async () => {
    try {
      const upiIds = bankingRepo.listBusinessUpiIds();
      return { success: true, upiIds };
    } catch (err: any) {
      console.error('[IPC] banking:list-upi-ids error:', err);
      return { success: false, error: err.message || 'Failed to load UPI IDs' };
    }
  });

  ipcMain.handle('banking:create-upi-id', async (_event, input: CreateBusinessUpiInput) => {
    try {
      const upi = bankingRepo.createBusinessUpiId(input);
      ActivityLoggerService.log({
        actionType: 'CREATE',
        moduleName: 'Cash & Bank',
        description: `Created Business UPI ID "${upi.upi_id}" (${upi.label})`,
        entityType: 'business_upi_id',
        entityId: upi.id,
      });
      return { success: true, upi };
    } catch (err: any) {
      console.error('[IPC] banking:create-upi-id error:', err);
      return { success: false, error: err.message || 'Failed to create Business UPI ID' };
    }
  });

  ipcMain.handle('banking:update-upi-id', async (_event, id: number, input: UpdateBusinessUpiInput) => {
    try {
      const upi = bankingRepo.updateBusinessUpiId(id, input);
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Cash & Bank',
        description: `Updated Business UPI ID "${upi.upi_id}" (${upi.label})`,
        entityType: 'business_upi_id',
        entityId: upi.id,
      });
      return { success: true, upi };
    } catch (err: any) {
      console.error('[IPC] banking:update-upi-id error:', err);
      return { success: false, error: err.message || 'Failed to update Business UPI ID' };
    }
  });

  ipcMain.handle('banking:set-primary-upi-id', async (_event, id: number) => {
    try {
      const upi = bankingRepo.setPrimaryBusinessUpiId(id);
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Cash & Bank',
        description: `Set Primary Business UPI ID to "${upi.upi_id}"`,
        entityType: 'business_upi_id',
        entityId: upi.id,
      });
      return { success: true, upi };
    } catch (err: any) {
      console.error('[IPC] banking:set-primary-upi-id error:', err);
      return { success: false, error: err.message || 'Failed to set primary Business UPI ID' };
    }
  });

  ipcMain.handle('banking:delete-upi-id', async (_event, id: number) => {
    try {
      const ok = bankingRepo.deleteBusinessUpiId(id);
      if (ok) {
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Deleted Business UPI ID #${id}`,
          entityType: 'business_upi_id',
          entityId: id,
        });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:delete-upi-id error:', err);
      return { success: false, error: err.message || 'Failed to delete Business UPI ID' };
    }
  });

  ipcMain.handle(
    'banking:update-cash-adjustment',
    async (_event, adjId: number, input: AdjustCashInput) => {
      try {
        const adjustment = bankingRepo.updateCashAdjustment(adjId, input);
        ActivityLoggerService.log({
          actionType: 'UPDATE',
          moduleName: 'Cash & Bank',
          description: `Updated Cash Adjustment CADJ-${String(adjId).padStart(4, '0')} (₹${adjustment.amount})`,
          entityType: 'cash_adjustment',
          entityId: adjId,
        });
        return { success: true, adjustment };
      } catch (err: any) {
        console.error('[IPC] banking:update-cash-adjustment error:', err);
        return { success: false, error: err.message || 'Failed to update cash adjustment' };
      }
    }
  );

  ipcMain.handle('banking:delete-cash-adjustment', async (_event, adjId: number) => {
    try {
      const ok = bankingRepo.deleteCashAdjustment(adjId);
      if (ok) {
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Deleted Cash Adjustment CADJ-${String(adjId).padStart(4, '0')}`,
          entityType: 'cash_adjustment',
          entityId: adjId,
        });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:delete-cash-adjustment error:', err);
      return { success: false, error: err.message || 'Failed to delete cash adjustment' };
    }
  });

  ipcMain.handle('banking:toggle-bank-reconciled', async (_event, txnId: number) => {
    try {
      const reconciled = bankingRepo.toggleBankEntryReconciled(txnId);
      return { success: true, reconciled };
    } catch (err: any) {
      console.error('[IPC] banking:toggle-bank-reconciled error:', err);
      return { success: false, error: err.message || 'Failed to toggle reconciliation' };
    }
  });

  ipcMain.handle('banking:delete-bank-entry', async (_event, txnId: number) => {
    try {
      const ok = bankingRepo.deleteBankTransactionEntry(txnId);
      if (ok) {
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Cancelled/removed bank ledger entry #${txnId}`,
          entityType: 'transaction',
          entityId: txnId,
        });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:delete-bank-entry error:', err);
      return { success: false, error: err.message || 'Failed to delete bank entry' };
    }
  });

  ipcMain.handle('banking:update-cheque', async (_event, chequeId: number, data: Partial<CreateChequeInput>) => {
    try {
      const cheque = bankingRepo.updateChequeEntry(chequeId, data);
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Cash & Bank',
        description: `Updated Cheque ${cheque.cheque_number}`,
        entityType: 'cheque',
        entityId: chequeId,
      });
      return { success: true, cheque };
    } catch (err: any) {
      console.error('[IPC] banking:update-cheque error:', err);
      return { success: false, error: err.message || 'Failed to update cheque' };
    }
  });

  ipcMain.handle('banking:delete-cheque', async (_event, chequeId: number) => {
    try {
      const ok = bankingRepo.deleteChequeEntry(chequeId);
      if (ok) {
        ActivityLoggerService.log({
          actionType: 'DELETE',
          moduleName: 'Cash & Bank',
          description: `Deleted Cheque #${chequeId}`,
          entityType: 'cheque',
          entityId: chequeId,
        });
      }
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] banking:delete-cheque error:', err);
      return { success: false, error: err.message || 'Failed to delete cheque' };
    }
  });

  ipcMain.handle('banking:delete-loan-transaction', async (_event, txnId: number) => {
    try {
      const loan = loanRepo.deleteLoanTransaction(txnId);
      ActivityLoggerService.log({
        actionType: 'DELETE',
        moduleName: 'Cash & Bank',
        description: `Deleted Loan transaction #${txnId}`,
        entityType: 'loan_transaction',
        entityId: txnId,
      });
      return { success: true, loan };
    } catch (err: any) {
      console.error('[IPC] banking:delete-loan-transaction error:', err);
      return { success: false, error: err.message || 'Failed to delete loan transaction' };
    }
  });
}
