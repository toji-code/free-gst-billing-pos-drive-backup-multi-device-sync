import { ipcMain } from 'electron';
import { getActiveDatabasePath } from '../db/connection';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import { PaymentRepository } from '../db/repositories/payment.repo';
import { CreatePaymentInput, CreateExpenseInput } from '../../src/types/payment';

export function registerPaymentIPC(): void {
  const paymentRepo = new PaymentRepository();

  ipcMain.handle('payment:get-unpaid-invoices', async (_event, partyId: number, direction: 'SALE' | 'PURCHASE' | 'ALL') => {
    try {
      const invoices = paymentRepo.getUnpaidInvoicesForParty(partyId, direction);
      return { success: true, invoices };
    } catch (err: any) {
      console.error('[IPC] payment:get-unpaid-invoices error:', err);
      return { success: false, error: err.message || 'Failed to get unpaid invoices' };
    }
  });

  ipcMain.handle(
    'payment:link-to-bills',
    async (_event, paymentTxnId: number, allocations: Array<{ invoice_txn_id: number; allocated_amount: number }>) => {
      try {
        const transaction = paymentRepo.linkPaymentToBills(paymentTxnId, allocations);
        return { success: true, transaction };
      } catch (err: any) {
        console.error('[IPC] payment:link-to-bills error:', err);
        return { success: false, error: err.message || 'Failed to link payment to bills' };
      }
    }
  );

  ipcMain.handle('payment:record', async (_event, input: CreatePaymentInput) => {
    try {
      const transaction = paymentRepo.recordPayment(input);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] payment:record error:', err);
      return { success: false, error: err.message || 'Failed to record payment' };
    }
  });

  ipcMain.handle('payment:update', async (_event, txnId: number, input: CreatePaymentInput) => {
    try {
      const transaction = paymentRepo.updatePayment(txnId, input);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] payment:update error:', err);
      return { success: false, error: err.message || 'Failed to update payment' };
    }
  });

  ipcMain.handle('payment:delete', async (_event, txnId: number) => {
    try {
      const ok = paymentRepo.deletePayment(txnId);
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] payment:delete error:', err);
      return { success: false, error: err.message || 'Failed to delete payment' };
    }
  });

  ipcMain.handle('payment:list', async (_event, filter?: any) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (dbPath && readWorkerClient.isAvailable(dbPath)) {
        const payments = await readWorkerClient.run(
          dbPath,
          'payment:list',
          { filter },
          { channel: 'payment:list' }
        );
        return { success: true, payments };
      }
      const payments = paymentRepo.listPayments(filter);
      return { success: true, payments };
    } catch (err: any) {
      if (isSupersededTaskError(err)) {
        return { success: false, superseded: true, error: err.message };
      }
      console.error('[IPC] payment:list error:', err);
      return { success: false, error: err.message || 'Failed to list payments' };
    }
  });

  ipcMain.handle('payment:record-expense', async (_event, input: CreateExpenseInput) => {
    try {
      const expense = paymentRepo.recordExpense(input);
      return { success: true, expense };
    } catch (err: any) {
      console.error('[IPC] payment:record-expense error:', err);
      return { success: false, error: err.message || 'Failed to record expense' };
    }
  });

  ipcMain.handle('payment:update-expense', async (_event, txnId: number, input: CreateExpenseInput) => {
    try {
      const expense = paymentRepo.updateExpense(txnId, input);
      return { success: true, expense };
    } catch (err: any) {
      console.error('[IPC] payment:update-expense error:', err);
      return { success: false, error: err.message || 'Failed to update expense' };
    }
  });

  ipcMain.handle(
    'payment:getSummaryStats',
    async (
      _event,
      txnType: 3 | 4 | 7,
      filter?: {
        start_date?: string;
        end_date?: string;
        party_id?: number;
        search?: string;
        category_name?: string;
      }
    ) => {
      try {
        const dbPath = getActiveDatabasePath();
        if (dbPath && readWorkerClient.isAvailable(dbPath)) {
          const stats = await readWorkerClient.run(
            dbPath,
            'payment:getSummaryStats',
            { txnType, filter },
            { channel: `payment:summary-${txnType}` }
          );
          return { success: true, stats };
        }
        const stats = paymentRepo.getPaymentSummaryStats(txnType, filter);
        return { success: true, stats };
      } catch (err: any) {
        if (isSupersededTaskError(err)) {
          return { success: false, superseded: true, error: err.message };
        }
        console.error('[IPC] payment:getSummaryStats error:', err);
        return { success: false, error: err.message || 'Failed to get payment summary stats' };
      }
    }
  );

  ipcMain.handle('payment:list-expenses', async (_event, filter?: any) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (dbPath && readWorkerClient.isAvailable(dbPath)) {
        const expenses = await readWorkerClient.run(
          dbPath,
          'payment:list-expenses',
          { filter },
          { channel: 'payment:list-expenses' }
        );
        return { success: true, expenses };
      }
      const expenses = paymentRepo.listExpenses(filter);
      return { success: true, expenses };
    } catch (err: any) {
      if (isSupersededTaskError(err)) {
        return { success: false, superseded: true, error: err.message };
      }
      console.error('[IPC] payment:list-expenses error:', err);
      return { success: false, error: err.message || 'Failed to list expenses' };
    }
  });

  ipcMain.handle('payment:list-expense-categories', async () => {
    try {
      const categories = paymentRepo.listExpenseCategories();
      return { success: true, categories };
    } catch (err: any) {
      console.error('[IPC] payment:list-expense-categories error:', err);
      return { success: false, error: err.message || 'Failed to list expense categories' };
    }
  });

  ipcMain.handle('payment:create-expense-category', async (_event, name: string, description?: string) => {
    try {
      const category = paymentRepo.createExpenseCategory(name, description);
      return { success: true, category };
    } catch (err: any) {
      console.error('[IPC] payment:create-expense-category error:', err);
      return { success: false, error: err.message || 'Failed to create expense category' };
    }
  });
}
