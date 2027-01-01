import { ipcMain } from 'electron';
import { getActiveDatabasePath } from '../db/connection';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import { PurchaseRepository } from '../db/repositories/purchase.repo';
import { CreatePurchaseTransactionInput, PurchaseFilter } from '../../src/types/purchase';

export function registerPurchaseIPC(): void {
  const purchaseRepo = new PurchaseRepository();

  ipcMain.handle('purchase:create', async (_event, input: CreatePurchaseTransactionInput) => {
    try {
      const transaction = purchaseRepo.createPurchaseTransaction(input);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] purchase:create error:', err);
      return { success: false, error: err.message || 'Failed to create purchase transaction' };
    }
  });

  ipcMain.handle('purchase:update', async (_event, txnId: number, input: CreatePurchaseTransactionInput) => {
    try {
      const transaction = purchaseRepo.updatePurchaseTransaction(txnId, input);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] purchase:update error:', err);
      return { success: false, error: err.message || 'Failed to update purchase transaction' };
    }
  });

  ipcMain.handle('purchase:list', async (_event, filter?: PurchaseFilter) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (dbPath && readWorkerClient.isAvailable(dbPath)) {
        return await readWorkerClient.run(
          dbPath,
          'purchase:list',
          { filter },
          { channel: 'purchase:list' }
        );
      }
      return purchaseRepo.listPurchaseTransactions(filter);
    } catch (err: any) {
      if (isSupersededTaskError(err)) {
        return purchaseRepo.listPurchaseTransactions(filter);
      }
      console.error('[IPC] purchase:list error:', err);
      throw err;
    }
  });

  ipcMain.handle('purchase:get', async (_event, txnId: number) => {
    try {
      return purchaseRepo.getPurchaseTransactionById(txnId);
    } catch (err: any) {
      console.error('[IPC] purchase:get error:', err);
      throw err;
    }
  });

  ipcMain.handle('purchase:convert', async (_event, poTxnId: number) => {
    try {
      const transaction = purchaseRepo.convertPurchaseOrderToBill(poTxnId);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] purchase:convert error:', err);
      return { success: false, error: err.message || 'Failed to convert purchase order' };
    }
  });

  ipcMain.handle('purchase:cancel', async (_event, txnId: number) => {
    try {
      const success = purchaseRepo.cancelPurchaseTransaction(txnId);
      return { success };
    } catch (err: any) {
      console.error('[IPC] purchase:cancel error:', err);
      return { success: false, error: err.message || 'Failed to cancel purchase transaction' };
    }
  });

  ipcMain.handle('purchase:stats', async (_event, filter?: PurchaseFilter) => {
    try {
      return purchaseRepo.getPurchaseSummaryStats(filter);
    } catch (err: any) {
      console.error('[IPC] purchase:stats error:', err);
      throw err;
    }
  });

  ipcMain.handle('purchase:nextNumber', async (_event, txnType: number) => {
    try {
      return purchaseRepo.getNextVoucherNumber(txnType);
    } catch (err: any) {
      console.error('[IPC] purchase:nextNumber error:', err);
      throw err;
    }
  });

  ipcMain.handle('purchase:checkDuplicateBillNumber', async (_event, supplierId: number, billNumber: string) => {
    try {
      return purchaseRepo.checkDuplicateBillNumber(supplierId, billNumber);
    } catch (err: any) {
      console.error('[IPC] purchase:checkDuplicateBillNumber error:', err);
      throw err;
    }
  });
}
