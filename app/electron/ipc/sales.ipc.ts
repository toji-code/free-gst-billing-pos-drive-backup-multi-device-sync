import { dialog, ipcMain } from 'electron';
import fs from 'fs';
import { getActiveDatabasePath, getDatabaseConnection } from '../db/connection';
import { logVoucherAudit } from '../db/audit-log';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import { SalesRepository } from '../db/repositories/sales.repo';
import { CreateSalesTransactionInput, SalesFilter } from '../../src/types/transaction';
import {
  EWayBillDetailsInput,
  buildBulkNicEWayBillJson,
  buildNicEWayBillJson,
  normalizeVehicleNumber,
  validateForEWayBill,
} from '../services/eway-bill.service';
import { openSafeExternalUrl } from '../utils/safe-url';
import { writeFileAtomic } from '../services/governance-safety';

export function registerSalesIPC(): void {
  const repo = new SalesRepository();

  ipcMain.handle('sales:create', async (_, data: CreateSalesTransactionInput) => {
    try {
      const transaction = repo.createSalesTransaction(data);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] sales:create error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('sales:update', async (_, txnId: number, data: CreateSalesTransactionInput) => {
    try {
      const transaction = repo.updateSalesTransaction(txnId, data);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] sales:update error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('sales:list', async (_, filter?: SalesFilter) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (dbPath && readWorkerClient.isAvailable(dbPath)) {
        return await readWorkerClient.run(
          dbPath,
          'sales:list',
          { filter },
          { channel: 'sales:list' }
        );
      }
      return repo.listSalesTransactions(filter);
    } catch (err: any) {
      if (isSupersededTaskError(err)) {
        return repo.listSalesTransactions(filter);
      }
      console.error('[IPC] sales:list error:', err);
      return [];
    }
  });

  ipcMain.handle('sales:get', async (_, id: number) => {
    try {
      return repo.getSalesTransactionById(id);
    } catch (err: any) {
      console.error('[IPC] sales:get error:', err);
      return null;
    }
  });

  ipcMain.handle('sales:convert', async (_, sourceId: number, targetType: number) => {
    try {
      const transaction = repo.convertTransaction(sourceId, targetType);
      return { success: true, transaction };
    } catch (err: any) {
      console.error('[IPC] sales:convert error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('sales:cancel', async (_, id: number) => {
    try {
      const success = repo.cancelSalesTransaction(id);
      return { success };
    } catch (err: any) {
      console.error('[IPC] sales:cancel error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('sales:stats', async (_, filter?: SalesFilter) => {
    try {
      return repo.getSalesSummaryStats(filter);
    } catch (err: any) {
      console.error('[IPC] sales:stats error:', err);
      return {
        totalSalesAmount: 0,
        totalReceivedAmount: 0,
        totalBalanceDue: 0,
        totalInvoicesCount: 0,
        paidInvoicesCount: 0,
        unpaidInvoicesCount: 0,
        partialInvoicesCount: 0,
      };
    }
  });

  ipcMain.handle('sales:paymentTypes', async () => {
    try {
      return repo.listPaymentTypes();
    } catch (err: any) {
      console.error('[IPC] sales:paymentTypes error:', err);
      return [];
    }
  });

  ipcMain.handle('sales:nextNumber', async (_, txnType: number) => {
    try {
      return repo.getNextVoucherNumber(txnType);
    } catch (err: any) {
      console.error('[IPC] sales:nextNumber error:', err);
      return { refNumber: 'INV-0001', prefixVal: 'INV-' };
    }
  });

  ipcMain.handle(
    'sales:checkDuplicateInvoiceNumber',
    async (_, refNumber: string, txnType?: number, excludeTxnId?: number) => {
      try {
        return repo.checkDuplicateInvoiceNumber(refNumber, txnType, excludeTxnId);
      } catch (err: any) {
        console.error('[IPC] sales:checkDuplicateInvoiceNumber error:', err);
        return { isDuplicate: false };
      }
    }
  );

  ipcMain.handle('sales:updateEWayBillDetails', async (_, txnId: number, payload: EWayBillDetailsInput) => {
    try {
      const id = Number(txnId);
      if (!Number.isFinite(id) || id <= 0) {
        return { success: false, error: 'Invalid transaction ID.' };
      }
      const ewbNo = String(payload?.txn_eway_bill_number || '').replace(/\s+/g, '');
      if (ewbNo && !/^\d{12}$/.test(ewbNo)) {
        return { success: false, error: 'E-Way Bill number must be exactly 12 digits.' };
      }
      const dist = Number(payload?.transport_distance_km ?? 0);
      if (!Number.isFinite(dist) || dist < 0) {
        return { success: false, error: 'Transport distance (km) must be a non-negative number.' };
      }
      const vehicleNo = normalizeVehicleNumber(payload?.vehicle_number);
      const modeRaw = String(payload?.transport_mode || 'Road').trim() || 'Road';
      const ewbDate = String(payload?.txn_eway_bill_date || '').trim().slice(0, 10);
      const conn = getDatabaseConnection();
      const info = conn
        .prepare(
          `UPDATE kb_transactions
           SET txn_eway_bill_number = ?,
               txn_eway_bill_date = ?,
               transporter_name = ?,
               transporter_id = ?,
               vehicle_number = ?,
               transport_distance_km = ?,
               transport_mode = ?,
               txn_date_modified = CURRENT_TIMESTAMP
           WHERE txn_id = ?`
        )
        .run(
          ewbNo,
          ewbDate,
          String(payload?.transporter_name || '').trim().slice(0, 128),
          String(payload?.transporter_id || '').trim().toUpperCase().slice(0, 64),
          vehicleNo.slice(0, 32),
          Math.round(dist),
          modeRaw.slice(0, 32),
          id
        );
      if (!info.changes) {
        return { success: false, error: `Transaction #${id} not found.` };
      }
      const updated = repo.getSalesTransactionById(id);
      logVoucherAudit(conn, {
        entityType: 'SALE',
        entityId: id,
        refNumber: updated?.txn_ref_number_char || String(id),
        action: 'UPDATE',
        after: {
          ewb_update: true,
          txn_eway_bill_number: ewbNo,
          txn_eway_bill_date: ewbDate,
          vehicle_number: vehicleNo.slice(0, 32),
          transport_mode: modeRaw.slice(0, 32),
          transport_distance_km: Math.round(dist),
        },
      });
      return { success: true, transaction: updated };
    } catch (err: any) {
      console.error('[IPC] sales:updateEWayBillDetails error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('sales:validateEWayBill', async (_, txnId: number) => {
    try {
      const id = Number(txnId);
      const invoice = repo.getSalesTransactionById(id);
      if (!invoice) {
        return { valid: false, errors: [`Invoice #${id} not found.`], warnings: [] };
      }
      const conn = getDatabaseConnection();
      const company = conn.prepare('SELECT * FROM kb_firms WHERE firm_id = ? LIMIT 1').get(invoice.txn_firm_id || 1)
        || conn.prepare('SELECT * FROM kb_firms LIMIT 1').get();
      const party = invoice.txn_name_id
        ? conn.prepare('SELECT * FROM kb_names WHERE name_id = ? LIMIT 1').get(invoice.txn_name_id)
        : null;
      return validateForEWayBill(invoice, company, party);
    } catch (err: any) {
      console.error('[IPC] sales:validateEWayBill error:', err);
      return { valid: false, errors: [err.message || String(err)], warnings: [] };
    }
  });

  ipcMain.handle('sales:exportEWayBillJson', async (_, txnId: number) => {
    try {
      const id = Number(txnId);
      const invoice = repo.getSalesTransactionById(id);
      if (!invoice) {
        return { success: false, errors: [`Invoice #${id} not found.`], warnings: [] };
      }
      const conn = getDatabaseConnection();
      const company = conn.prepare('SELECT * FROM kb_firms WHERE firm_id = ? LIMIT 1').get(invoice.txn_firm_id || 1)
        || conn.prepare('SELECT * FROM kb_firms LIMIT 1').get();
      const party = invoice.txn_name_id
        ? conn.prepare('SELECT * FROM kb_names WHERE name_id = ? LIMIT 1').get(invoice.txn_name_id)
        : null;
      const validation = validateForEWayBill(invoice, company, party);
      if (!validation.valid) {
        return { success: false, errors: validation.errors, warnings: validation.warnings };
      }
      const payload = buildNicEWayBillJson(invoice, company, party);
      const safeInv = String(invoice.txn_ref_number_char || id).replace(/[^A-Za-z0-9_-]/g, '_');
      const safeDate = String(invoice.txn_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
      const saveRes = await dialog.showSaveDialog({
        title: 'Export NIC E-Way Bill Bulk JSON',
        defaultPath: `EWayBill_${safeInv}_${safeDate}.json`,
        filters: [{ name: 'NIC E-Way Bill JSON', extensions: ['json'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { success: false, canceled: true, errors: [], warnings: validation.warnings };
      }
      writeFileAtomic(saveRes.filePath, JSON.stringify(payload, null, 2));
      return { success: true, filePath: saveRes.filePath, errors: [], warnings: validation.warnings };
    } catch (err: any) {
      console.error('[IPC] sales:exportEWayBillJson error:', err);
      return { success: false, errors: [err.message || String(err)], warnings: [] };
    }
  });

  ipcMain.handle('sales:openEWayBillPortal', async () => {
    try {
      await openSafeExternalUrl('https://ewaybillgst.gov.in');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('sales:exportBulkEWayBillJson', async (_, txnIds: number[]) => {
    try {
      const ids = Array.isArray(txnIds) ? txnIds.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
      if (ids.length === 0) {
        return { success: false, exportedCount: 0, skipped: [], error: 'Select at least one invoice to export.' };
      }
      const conn = getDatabaseConnection();
      const entries: Array<{ invoice: any; company: any; party?: any }> = [];
      for (const id of ids) {
        const invoice = repo.getSalesTransactionById(id);
        if (!invoice) continue;
        const company = conn.prepare('SELECT * FROM kb_firms WHERE firm_id = ? LIMIT 1').get(invoice.txn_firm_id || 1)
          || conn.prepare('SELECT * FROM kb_firms LIMIT 1').get();
        const party = invoice.txn_name_id
          ? conn.prepare('SELECT * FROM kb_names WHERE name_id = ? LIMIT 1').get(invoice.txn_name_id)
          : null;
        entries.push({ invoice, company, party });
      }
      const bulk = buildBulkNicEWayBillJson(entries);
      if (bulk.exportedCount === 0) {
        return {
          success: false,
          exportedCount: 0,
          skipped: bulk.skipped,
          error: 'No selected invoices passed NIC E-Way Bill validation.',
        };
      }
      const today = new Date().toISOString().slice(0, 10);
      const saveRes = await dialog.showSaveDialog({
        title: `Export Bulk NIC E-Way Bill JSON (${bulk.exportedCount} Bills)`,
        defaultPath: `EWayBill_Bulk_${bulk.exportedCount}Bills_${today}.json`,
        filters: [{ name: 'NIC E-Way Bill JSON', extensions: ['json'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { success: false, canceled: true, exportedCount: 0, skipped: bulk.skipped };
      }
      writeFileAtomic(saveRes.filePath, JSON.stringify(bulk.json, null, 2));
      return {
        success: true,
        filePath: saveRes.filePath,
        exportedCount: bulk.exportedCount,
        skipped: bulk.skipped,
      };
    } catch (err: any) {
      console.error('[IPC] sales:exportBulkEWayBillJson error:', err);
      return { success: false, exportedCount: 0, skipped: [], error: err.message || String(err) };
    }
  });
}
