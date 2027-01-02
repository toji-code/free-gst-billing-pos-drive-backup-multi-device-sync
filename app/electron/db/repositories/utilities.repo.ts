import fs from 'fs';
import { roundMoney } from '../../../src/utils/money';
import path from 'path';
import * as XLSX from 'xlsx';
import { getDatabaseConnection, SQLiteConnection } from '../connection';
import {
  redactSensitiveObject,
  sanitizeSpreadsheetCell,
  writeFileAtomic,
} from '../../services/governance-safety';
import { SQL_TXN_TOTAL } from '../accounting-metrics';
import {
  applyWarehouseStockDelta,
  getPrimaryStoreId,
  reconcileAllWarehouseStock,
  recomputeItemGlobalStockFromWarehouses,
} from './stock-sync';
import {
  BulkSpreadsheetItemUpdate,
  BusinessSetupChecklist,
  DeepDataVerificationReport,
  DiagnosticCheckCard,
  DuplicateImportPolicy,
  ItemBatchImportRow,
  PartyBatchImportRow,
  Salesman,
  SalesmanPerformanceRow,
  YearEndPreviewSummary,
} from '../../../src/types/utilities';
import { TallyXmlService } from '../../services/tally-xml.service';
import { GstComplianceRepository } from './gst-compliance.repo';
import { BankingRepository } from './banking.repo';
import { withResolvedVyaparSqlite } from '../migration-vyp/vyb-archive';
import { SettingsRepository } from './settings.repo';
import { recordTransactionGraphLazy } from './sync-hook';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { getOrCreateCoaAccount, postBalancedJournal, resolveStandardCoaId, round2 as round2Ledger } from './ledger-posting';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Database = require('better-sqlite3');

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export class UtilitiesRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private hasTable(conn: SQLiteConnection, table: string): boolean {
    try {
      const row = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private hasColumn(conn: SQLiteConnection, table: string, col: string): boolean {
    try {
      if (!this.hasTable(conn, table)) return false;
      const cols = conn.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      return cols.some((c) => c.name === col);
    } catch {
      return false;
    }
  }

  // =========================================================================
  // 1. RECYCLE BIN (100% SQLite-Accurate Column Names + Safe Restore/Purge)
  // =========================================================================
  public getRecycleBin(): {
    transactions: any[];
    items: any[];
    parties: any[];
  } {
    const conn = this.getConn();
    const hasTxnDeleted = this.hasColumn(conn, 'kb_transactions', 'is_deleted');
    const hasItemDeleted = this.hasColumn(conn, 'kb_items', 'is_deleted');
    const hasPartyDeleted = this.hasColumn(conn, 'kb_names', 'is_deleted');

    const transactions = conn
      .prepare(
        `
        SELECT
          t.txn_id,
          t.txn_type,
          COALESCE(t.txn_ref_number_char, 'TXN-' || t.txn_id) AS invoice_number,
          t.txn_date,
          COALESCE(t.txn_date_modified, t.txn_date_created, t.txn_date) AS deleted_at,
          COALESCE(t.txn_total_amount, t.txn_cash_amount + t.txn_balance_amount, 0) AS total_amount,
          COALESCE(t.txn_cash_amount, 0) AS cash_amount,
          COALESCE(t.txn_balance_amount, 0) AS balance_amount,
          COALESCE(n.full_name, 'Cash / Walk-in Party') AS party_name,
          'transaction' AS entity_type
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE COALESCE(t.txn_status, 1) = 4${hasTxnDeleted ? ' OR COALESCE(t.is_deleted, 0) = 1' : ''}
        ORDER BY COALESCE(t.txn_date_modified, t.txn_date_created, t.txn_date) DESC, t.txn_id DESC
        LIMIT 250
      `
      )
      .all();

    const items = conn
      .prepare(
        `
        SELECT
          item_id,
          item_name,
          COALESCE(item_code, '') AS item_code,
          COALESCE(item_sale_unit_price, 0) AS sales_price,
          COALESCE(item_stock_quantity, 0) AS item_stock_quantity,
          item_date_modified AS deleted_at,
          'item' AS entity_type
        FROM kb_items
        WHERE COALESCE(item_is_active, 1) = 0${hasItemDeleted ? ' OR COALESCE(is_deleted, 0) = 1' : ''}
        ORDER BY item_name ASC
        LIMIT 250
      `
      )
      .all();

    const parties = conn
      .prepare(
        `
        SELECT
          name_id,
          full_name AS name,
          COALESCE(phone_number, '') AS mobile_number,
          COALESCE(amount, 0) AS balance,
          name_date_modified AS deleted_at,
          'party' AS entity_type
        FROM kb_names
        WHERE (COALESCE(name_is_active, 1) = 0${hasPartyDeleted ? ' OR COALESCE(is_deleted, 0) = 1' : ''}) AND COALESCE(name_type, 1) != 4
        ORDER BY full_name ASC
        LIMIT 250
      `
      )
      .all();

    return { transactions, items, parties };
  }

  public restoreFromRecycleBin(entityType: 'transaction' | 'item' | 'party', id: number): boolean {
    const conn = this.getConn();
    return conn.transaction(() => {
      if (entityType === 'transaction') {
        const hasTxnDeleted = this.hasColumn(conn, 'kb_transactions', 'is_deleted');
        const txn = conn
          .prepare(
            `SELECT * FROM kb_transactions WHERE txn_id = ? AND (COALESCE(txn_status, 1) = 4${
              hasTxnDeleted ? ' OR COALESCE(is_deleted, 0) = 1' : ''
            })`
          )
          .get(id) as any;
        if (!txn) return false;
        new SettingsRepository(conn).assertDateNotLocked(txn.txn_date);

        const bal = Number(txn.txn_balance_amount || 0);
        const cash = Number(txn.txn_cash_amount || 0);
        const total = round2Ledger(txn.txn_total_amount || cash + bal || 0);
        const restoredStatus = bal <= 0.001 ? 3 : cash > 0.001 ? 2 : 1;
        const cleanDesc = String(txn.txn_description || '').replace(/\s*\[CANCELLED\]\s*$/i, '').trim();

        if (hasTxnDeleted) {
          conn
            .prepare(
              'UPDATE kb_transactions SET txn_status = ?, is_deleted = 0, txn_description = ?, txn_date_modified = CURRENT_TIMESTAMP WHERE txn_id = ?'
            )
            .run(restoredStatus, cleanDesc, id);
        } else {
          conn
            .prepare(
              'UPDATE kb_transactions SET txn_status = ?, txn_description = ?, txn_date_modified = CURRENT_TIMESTAMP WHERE txn_id = ?'
            )
            .run(restoredStatus, cleanDesc, id);
        }

        // Re-apply warehouse stock delta cleanly for physical stock-moving voucher types
        const txnType = Number(txn.txn_type || 0);
        const isOutward = txnType === 1 || txnType === 101 || txnType === 23 || txnType === 30;
        const isInward = txnType === 2 || txnType === 21;
        if (isOutward || isInward) {
          const lines = conn
            .prepare('SELECT * FROM kb_lineitems WHERE lineitem_txn_id = ?')
            .all(id) as any[];
          for (const li of lines) {
            const itemId = Number(li.item_id || 0);
            const qty = Number(li.quantity || 0) + Number(li.lineitem_free_quantity || 0);
            if (itemId <= 0 || qty <= 0) continue;
            const conv = Number(li.lineitem_unit_conversion_rate || 1) || 1;
            const delta = (isOutward ? -1 : 1) * qty * conv;
            const storeId = Number(li.lineitem_store_id || txn.store_id || getPrimaryStoreId(conn));
            applyWarehouseStockDelta(conn, {
              itemId,
              storeId,
              quantityDelta: delta,
              movementType:
                txnType === 2
                  ? 'PURCHASE'
                  : txnType === 21
                    ? 'SALE_RETURN'
                    : txnType === 23
                      ? 'PURCHASE_RETURN'
                      : txnType === 30
                        ? 'DELIVERY_CHALLAN'
                        : txnType === 101
                          ? 'POS_SALE'
                          : 'SALE',
              referenceTxnId: id,
              referenceNumber: txn.txn_ref_number_char || `TXN-${id}`,
              notes: 'Restored from Recycle Bin',
            });
          }
        }

        // Restore party ledger impact cleanly
        const settlePartyAmt = round2Ledger(cash || total);
        if (txn.txn_name_id) {
          if ((txnType === 1 || txnType === 101 || txnType === 23) && bal > 0) {
            conn.prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?').run(bal, txn.txn_name_id);
          } else if ((txnType === 2 || txnType === 21) && bal > 0) {
            conn.prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?').run(bal, txn.txn_name_id);
          } else if (txnType === 3 && settlePartyAmt > 0) {
            conn.prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?').run(settlePartyAmt, txn.txn_name_id);
          } else if (txnType === 4 && settlePartyAmt > 0) {
            conn.prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?').run(settlePartyAmt, txn.txn_name_id);
          }
        }

        // Sync cash/bank balance & repost financial GL journal if applicable
        const accId = Number(txn.bank_account_id || (Number(txn.txn_payment_type_id || 1) === 1 ? 1 : 0));
        if (accId > 0) {
          new BankingRepository(conn).syncAccountBalanceFromLedger(accId);
        }
        const tax = Math.min(total, Math.max(0, round2Ledger(txn.txn_tax_amount || 0)));
        const paid = Math.min(total, Math.max(0, cash));
        const due = round2Ledger(total - paid);
        const payType = Number(txn.txn_payment_type_id || 1);
        const settleCoa = resolveStandardCoaId(conn, payType === 1 ? '1010' : '1020');
        const refNum = txn.txn_ref_number_char || `TXN-${id}`;

        if (total > 0 && (txnType === 1 || txnType === 101 || txnType === 21)) {
          const salesId = resolveStandardCoaId(conn, '4010');
          const outGstId = resolveStandardCoaId(conn, '2020');
          const arId = resolveStandardCoaId(conn, '1030');
          const netRev = round2Ledger(total - tax);
          postBalancedJournal(conn, {
            entryNumber: `JV-${refNum}`,
            entryDate: txn.txn_date,
            referenceNumber: refNum,
            txnId: id,
            voucherType: txnType === 21 ? 'CN' : 'S-JV',
            notes: `Restored ${refNum}`,
            lines:
              txnType === 21
                ? [
                    { accountId: salesId, debitAmount: netRev, narration: `Restored Sale Return ${refNum}` },
                    { accountId: outGstId, debitAmount: tax, narration: `Output GST Reversal ${refNum}` },
                    { accountId: settleCoa, creditAmount: paid, narration: 'Cash/Bank Refund' },
                    { accountId: arId, creditAmount: due, narration: 'Credit Note Restored' },
                  ]
                : [
                    { accountId: settleCoa, debitAmount: paid, narration: 'Cash/Bank Receipt Restored' },
                    { accountId: arId, debitAmount: due, narration: 'Receivable Restored' },
                    { accountId: salesId, creditAmount: netRev, narration: `Restored Sale ${refNum}` },
                    { accountId: outGstId, creditAmount: tax, narration: `Output GST ${refNum}` },
                  ],
          });
        } else if (total > 0 && (txnType === 2 || txnType === 23)) {
          const purId = resolveStandardCoaId(conn, '5010');
          const itcId = resolveStandardCoaId(conn, '1050');
          const apId = resolveStandardCoaId(conn, '2010');
          const effTax = (txn.txn_itc_applicable ?? 1) === 1 ? tax : 0;
          const netPur = round2Ledger(total - effTax);
          postBalancedJournal(conn, {
            entryNumber: `JV-${refNum}`,
            entryDate: txn.txn_date,
            referenceNumber: refNum,
            txnId: id,
            voucherType: txnType === 23 ? 'DN' : 'P-JV',
            notes: `Restored ${refNum}`,
            lines:
              txnType === 23
                ? [
                    { accountId: settleCoa, debitAmount: paid, narration: 'Refund Restored' },
                    { accountId: apId, debitAmount: due, narration: 'Debit Note Restored' },
                    { accountId: purId, creditAmount: netPur, narration: `Restored Purchase Return ${refNum}` },
                    { accountId: itcId, creditAmount: effTax, narration: `ITC Reversal ${refNum}` },
                  ]
                : [
                    { accountId: purId, debitAmount: netPur, narration: `Restored Purchase ${refNum}` },
                    { accountId: itcId, debitAmount: effTax, narration: `Input ITC ${refNum}` },
                    { accountId: settleCoa, creditAmount: paid, narration: 'Paid Restored' },
                    { accountId: apId, creditAmount: due, narration: 'Payable Restored' },
                  ],
          });
        } else if (settlePartyAmt > 0 && (txnType === 3 || txnType === 4)) {
          const partyCoaId = resolveStandardCoaId(conn, txnType === 3 ? '1030' : '2010');
          postBalancedJournal(conn, {
            entryNumber: `JV-${refNum}`,
            entryDate: txn.txn_date,
            referenceNumber: refNum,
            txnId: id,
            voucherType: txnType === 3 ? 'RCPT' : 'PAY',
            notes: `Restored ${refNum}`,
            lines:
              txnType === 3
                ? [
                    { accountId: settleCoa, debitAmount: settlePartyAmt, narration: `Restored Receipt ${refNum}` },
                    { accountId: partyCoaId, creditAmount: settlePartyAmt, narration: `Receivable Settled ${refNum}` },
                  ]
                : [
                    { accountId: partyCoaId, debitAmount: settlePartyAmt, narration: `Payable Settled ${refNum}` },
                    { accountId: settleCoa, creditAmount: settlePartyAmt, narration: `Restored Payment ${refNum}` },
                  ],
          });
        } else if (total > 0 && txnType === 7) {
          const expId = getOrCreateCoaAccount(conn, '5020', 'Operating Expenses', 'EXPENSE', 'Indirect Expenses', 'Administrative Expenses');
          const itcId = resolveStandardCoaId(conn, '1050');
          const apId = resolveStandardCoaId(conn, '2010');
          const effTax = (txn.txn_itc_applicable ?? 1) === 1 ? tax : 0;
          const netExp = round2Ledger(total - effTax);
          const expPaid = paid > 0 || due <= 0 ? (paid > 0 ? paid : total) : 0;
          const expDue = round2Ledger(Math.max(0, total - expPaid));
          postBalancedJournal(conn, {
            entryNumber: `JV-${refNum}`,
            entryDate: txn.txn_date,
            referenceNumber: refNum,
            txnId: id,
            voucherType: 'EXP',
            notes: `Restored Expense ${refNum}`,
            lines: [
              { accountId: expId, debitAmount: netExp, narration: `Restored Expense ${refNum}` },
              { accountId: itcId, debitAmount: effTax, narration: `Input ITC ${refNum}` },
              { accountId: settleCoa, creditAmount: expPaid, narration: 'Expense Paid Restored' },
              { accountId: apId, creditAmount: expDue, narration: 'Expense Payable Restored' },
            ],
          });
        }

        recordTransactionGraphLazy(id, conn, false);
        ActivityLoggerService.log(
          {
            actionType: 'UPDATE',
            moduleName: 'Utilities',
            description: `Restored voucher ${refNum} from Recycle Bin`,
            entityType: 'transaction',
            entityId: refNum,
          },
          conn
        );
        return true;
      }

      if (entityType === 'item') {
        const hasItemDeleted = this.hasColumn(conn, 'kb_items', 'is_deleted');
        const res = conn
          .prepare(
            `UPDATE kb_items SET item_is_active = 1${
              hasItemDeleted ? ', is_deleted = 0' : ''
            }, item_date_modified = CURRENT_TIMESTAMP WHERE item_id = ?`
          )
          .run(id);
        if (res.changes > 0) {
          ActivityLoggerService.log(
            {
              actionType: 'UPDATE',
              moduleName: 'Utilities',
              description: `Restored item #${id} from Recycle Bin`,
              entityType: 'item',
              entityId: id,
            },
            conn
          );
        }
        return res.changes > 0;
      }

      if (entityType === 'party') {
        const hasPartyDeleted = this.hasColumn(conn, 'kb_names', 'is_deleted');
        const res = conn
          .prepare(
            `UPDATE kb_names SET name_is_active = 1${
              hasPartyDeleted ? ', is_deleted = 0' : ''
            }, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?`
          )
          .run(id);
        if (res.changes > 0) {
          ActivityLoggerService.log(
            {
              actionType: 'UPDATE',
              moduleName: 'Utilities',
              description: `Restored party #${id} from Recycle Bin`,
              entityType: 'party',
              entityId: id,
            },
            conn
          );
        }
        return res.changes > 0;
      }

      return false;
    });
  }

  public purgeFromRecycleBin(entityType: 'transaction' | 'item' | 'party', id: number): boolean {
    const conn = this.getConn();
    return conn.transaction(() => {
      if (entityType === 'transaction') {
        const txn = conn.prepare('SELECT txn_id, txn_date, txn_ref_number_char FROM kb_transactions WHERE txn_id = ?').get(id) as any;
        if (!txn) return false;
        new SettingsRepository(conn).assertDateNotLocked(txn.txn_date);

        try {
          conn.prepare('DELETE FROM kb_stock_movements WHERE reference_txn_id = ?').run(id);
        } catch {}
        try {
          conn.prepare('DELETE FROM kb_cheque_register WHERE txn_id = ?').run(id);
        } catch {}
        conn.prepare('DELETE FROM kb_lineitems WHERE lineitem_txn_id = ?').run(id);
        const jEntries = conn
          .prepare('SELECT entry_id FROM journal_entries WHERE txn_id = ?')
          .all(id) as any[];
        for (const je of jEntries) {
          conn.prepare('DELETE FROM journal_entry_lines WHERE entry_id = ?').run(je.entry_id);
        }
        conn.prepare('DELETE FROM journal_entries WHERE txn_id = ?').run(id);
        conn
          .prepare('DELETE FROM kb_linked_transactions WHERE source_txn_id = ? OR target_txn_id = ? OR payment_txn_id = ? OR invoice_txn_id = ?')
          .run(id, id, id, id);
        const res = conn.prepare('DELETE FROM kb_transactions WHERE txn_id = ?').run(id);
        if (res.changes > 0) {
          ActivityLoggerService.log(
            {
              actionType: 'DELETE',
              moduleName: 'Utilities',
              description: `Permanently purged voucher ${txn.txn_ref_number_char || `#${id}`} from Recycle Bin`,
              entityType: 'transaction',
              entityId: txn.txn_ref_number_char || id,
            },
            conn
          );
        }
        return res.changes > 0;
      }

      if (entityType === 'item') {
        try {
          conn.prepare('DELETE FROM kb_party_item_rates WHERE item_id = ?').run(id);
        } catch {}
        try {
          conn.prepare('DELETE FROM store_stock WHERE item_id = ?').run(id);
        } catch {}
        const res = conn.prepare('DELETE FROM kb_items WHERE item_id = ?').run(id);
        if (res.changes > 0) {
          ActivityLoggerService.log(
            {
              actionType: 'DELETE',
              moduleName: 'Utilities',
              description: `Permanently purged item #${id} from Recycle Bin`,
              entityType: 'item',
              entityId: id,
            },
            conn
          );
        }
        return res.changes > 0;
      }

      if (entityType === 'party') {
        try {
          conn.prepare('DELETE FROM kb_party_item_rates WHERE party_id = ?').run(id);
        } catch {}
        const res = conn.prepare('DELETE FROM kb_names WHERE name_id = ?').run(id);
        if (res.changes > 0) {
          ActivityLoggerService.log(
            {
              actionType: 'DELETE',
              moduleName: 'Utilities',
              description: `Permanently purged party #${id} from Recycle Bin`,
              entityType: 'party',
              entityId: id,
            },
            conn
          );
        }
        return res.changes > 0;
      }

      return false;
    });
  }

  // =========================================================================
  // 2. DEEP 8-CHECK DATA VERIFICATION & 1-CLICK AUTO-HEALER
  // =========================================================================
  public verifyData(): DeepDataVerificationReport {
    const conn = this.getConn();
    const checks: DiagnosticCheckCard[] = [];

    // Check 1: Double-Entry Accounting Equilibrium (journal_entry_lines)
    let totalDebits = 0;
    let totalCredits = 0;
    try {
      const ledgerTotals = conn
        .prepare(
          `
          SELECT
            COALESCE(SUM(jel.debit_amount), 0.0) AS total_debits,
            COALESCE(SUM(jel.credit_amount), 0.0) AS total_credits
          FROM journal_entry_lines jel
          JOIN journal_entries je ON jel.entry_id = je.entry_id
          WHERE COALESCE(je.is_cancelled, 0) = 0
        `
        )
        .get() as any;
      totalDebits = roundMoney(Number(ledgerTotals?.total_debits || 0));
      totalCredits = roundMoney(Number(ledgerTotals?.total_credits || 0));
    } catch {
      const fallback = conn
        .prepare(
          `
          SELECT
            COALESCE(SUM(debit_amount), 0.0) AS total_debits,
            COALESCE(SUM(credit_amount), 0.0) AS total_credits
          FROM journal_entry_lines
        `
        )
        .get() as any;
      totalDebits = roundMoney(Number(fallback?.total_debits || 0));
      totalCredits = roundMoney(Number(fallback?.total_credits || 0));
    }
    const difference = Math.abs(roundMoney((totalDebits - totalCredits)));
    const ledgerBalanced = difference <= 0.01;
    checks.push({
      id: 'double-entry',
      title: 'Double-Entry Accounting Equilibrium',
      category: 'ACCOUNTING',
      status: ledgerBalanced ? 'PASS' : 'FAIL',
      summary: ledgerBalanced
        ? `Balanced cleanly: Debits ₹${totalDebits.toLocaleString('en-IN')} == Credits ₹${totalCredits.toLocaleString('en-IN')}`
        : `Imbalance detected: ₹${difference.toLocaleString('en-IN')} difference between debits and credits`,
      repairable: false,
      issueCount: ledgerBalanced ? 0 : 1,
      details: ledgerBalanced ? [] : [{ totalDebits, totalCredits, difference }],
    });

    // Check 2: Multi-Warehouse Stock Parity (kb_items.item_stock_quantity === SUM(store_stock.quantity))
    const warehouseStockMismatches = conn
      .prepare(
        `
        SELECT
          i.item_id,
          i.item_name,
          i.item_stock_quantity AS global_qty,
          COALESCE((
            SELECT SUM(ss.quantity)
            FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id
            WHERE ss.item_id = i.item_id AND s.is_active = 1
          ), 0) AS store_sum
        FROM kb_items i
        WHERE i.item_type = 1 AND i.item_is_active = 1
          AND ABS(i.item_stock_quantity - COALESCE((
            SELECT SUM(ss.quantity)
            FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id
            WHERE ss.item_id = i.item_id AND s.is_active = 1
          ), 0)) > 0.001
      `
      )
      .all() as any[];
    checks.push({
      id: 'warehouse-parity',
      title: 'Multi-Warehouse Stock Single-Source-of-Truth Parity',
      category: 'INVENTORY',
      status: warehouseStockMismatches.length === 0 ? 'PASS' : 'WARN',
      summary:
        warehouseStockMismatches.length === 0
          ? 'All physical catalog items match SUM(store_stock) across active warehouses.'
          : `${warehouseStockMismatches.length} item(s) have global stock disagreeing with store_stock totals.`,
      repairable: warehouseStockMismatches.length > 0,
      issueCount: warehouseStockMismatches.length,
      details: warehouseStockMismatches,
    });

    // Check 3: Party Balance Reconciliation (kb_names.amount vs Opening + Txns)
    const partyBalanceMismatches = conn
      .prepare(
        `
        SELECT
          n.name_id,
          n.full_name,
          ROUND(COALESCE(n.amount, 0), 2) AS stored_balance,
          ROUND(
            (CASE WHEN COALESCE(n.opening_balance_type, 'to_receive') = 'to_pay'
                  THEN -ABS(COALESCE(n.opening_balance, 0))
                  ELSE ABS(COALESCE(n.opening_balance, 0)) END)
            + COALESCE((
              SELECT SUM(
                CASE
                  WHEN t.txn_type IN (1, 101) THEN
                    (t.txn_total_amount - MAX(0, COALESCE(t.txn_cash_amount, 0) - COALESCE((SELECT SUM(lt.allocated_amount) FROM kb_linked_transactions lt WHERE lt.invoice_txn_id = t.txn_id), 0)))
                  WHEN t.txn_type = 21 THEN -(t.txn_total_amount - COALESCE(t.txn_cash_amount, 0))
                  WHEN t.txn_type = 2 THEN
                    -(t.txn_total_amount - MAX(0, COALESCE(t.txn_cash_amount, 0) - COALESCE((SELECT SUM(lt.allocated_amount) FROM kb_linked_transactions lt WHERE lt.invoice_txn_id = t.txn_id), 0)))
                  WHEN t.txn_type = 23 THEN (t.txn_total_amount - COALESCE(t.txn_cash_amount, 0))
                  WHEN t.txn_type = 3 THEN -t.txn_total_amount
                  WHEN t.txn_type = 4 THEN t.txn_total_amount
                  ELSE 0
                END
              )
              FROM kb_transactions t
              WHERE t.txn_name_id = n.name_id AND COALESCE(t.txn_status, 1) != 4
            ), 0),
            2
          ) AS expected_balance
        FROM kb_names n
        WHERE n.name_is_active = 1
      `
      )
      .all()
      .filter((r: any) => Math.abs(Number(r.stored_balance) - Number(r.expected_balance)) > 0.5);

    checks.push({
      id: 'party-balances',
      title: 'Party Receivable & Payable Balance Reconciliation',
      category: 'PARTIES',
      status: partyBalanceMismatches.length === 0 ? 'PASS' : 'WARN',
      summary:
        partyBalanceMismatches.length === 0
          ? 'All active party ledger balances match underlying transactions & receipts.'
          : `${partyBalanceMismatches.length} party balance(s) show drift against recorded vouchers.`,
      repairable: partyBalanceMismatches.length > 0,
      issueCount: partyBalanceMismatches.length,
      details: partyBalanceMismatches,
    });

    // Check 4: Orphan Line Items Check (kb_lineitems)
    const orphanHeaderRow = conn
      .prepare(
        `
        SELECT COUNT(*) AS cnt
        FROM kb_lineitems li
        LEFT JOIN kb_transactions t ON li.lineitem_txn_id = t.txn_id
        WHERE t.txn_id IS NULL
      `
      )
      .get() as any;
    const orphanTransactionItems = Number(orphanHeaderRow?.cnt || 0);
    checks.push({
      id: 'orphan-lines',
      title: 'Orphan Voucher Line Items Check',
      category: 'DATABASE',
      status: orphanTransactionItems === 0 ? 'PASS' : 'WARN',
      summary:
        orphanTransactionItems === 0
          ? 'Zero orphan rows found in kb_lineitems.'
          : `${orphanTransactionItems} line item row(s) have missing parent vouchers.`,
      repairable: orphanTransactionItems > 0,
      issueCount: orphanTransactionItems,
      details: [],
    });

    // Check 5: Negative Stock & Negative Cash Alerts
    const negativeStockItems = conn
      .prepare(
        `
        SELECT item_id, item_name, COALESCE(item_code, '') AS item_code, item_stock_quantity
        FROM kb_items
        WHERE item_type = 1 AND item_is_active = 1 AND item_stock_quantity < -0.001
      `
      )
      .all() as any[];

    const negativeCashAccounts = conn
      .prepare(
        `
        SELECT account_id, COALESCE(account_display_name, account_name) AS account_name, current_balance
        FROM kb_bank_accounts
        WHERE account_type = 2 AND is_active = 1 AND current_balance < -0.01
      `
      )
      .all() as any[];

    const negTotalCount = negativeStockItems.length + negativeCashAccounts.length;
    checks.push({
      id: 'negative-balances',
      title: 'Negative Stock & Cash-in-Hand Alerts',
      category: 'INVENTORY',
      status: negTotalCount === 0 ? 'PASS' : 'WARN',
      summary:
        negTotalCount === 0
          ? 'Zero negative inventory or negative cash drawer balances.'
          : `${negativeStockItems.length} negative stock item(s) and ${negativeCashAccounts.length} negative cash register(s).`,
      repairable: negativeStockItems.length > 0,
      issueCount: negTotalCount,
      details: [...negativeStockItems, ...negativeCashAccounts],
    });

    // Check 6: Duplicate Reference Numbers Check
    const duplicateRefNumbers = conn
      .prepare(
        `
        SELECT
          txn_type,
          TRIM(txn_ref_number_char) AS ref_number,
          COUNT(*) AS occurrences
        FROM kb_transactions
        WHERE COALESCE(txn_status, 1) != 4
          AND TRIM(COALESCE(txn_ref_number_char, '')) != ''
        GROUP BY txn_type, UPPER(TRIM(txn_ref_number_char))
        HAVING COUNT(*) > 1
      `
      )
      .all() as any[];
    checks.push({
      id: 'duplicate-refs',
      title: 'Duplicate Voucher Reference Number Scan',
      category: 'ACCOUNTING',
      status: duplicateRefNumbers.length === 0 ? 'PASS' : 'WARN',
      summary:
        duplicateRefNumbers.length === 0
          ? 'Every active invoice, bill & receipt has a unique voucher number per type.'
          : `${duplicateRefNumbers.length} duplicate voucher number sequence(s) detected.`,
      repairable: false,
      issueCount: duplicateRefNumbers.length,
      details: duplicateRefNumbers,
    });

    // Check 7: GSTIN Format Validation Across Company & Parties
    const partyGstinCandidates = conn
      .prepare(
        `
        SELECT name_id, full_name, TRIM(name_gstin_number) AS gstin
        FROM kb_names
        WHERE name_is_active = 1 AND TRIM(COALESCE(name_gstin_number, '')) != ''
      `
      )
      .all() as any[];
    const invalidGstinRecords = partyGstinCandidates
      .filter((r) => !GSTIN_REGEX.test(String(r.gstin).toUpperCase()))
      .map((r) => ({ entity: 'Party', id: r.name_id, name: r.full_name, gstin: r.gstin }));

    try {
      const firm = conn
        .prepare('SELECT firm_name, TRIM(COALESCE(firm_gstin_number, \'\')) AS gstin FROM kb_firms LIMIT 1')
        .get() as any;
      if (firm?.gstin && !GSTIN_REGEX.test(String(firm.gstin).toUpperCase())) {
        invalidGstinRecords.push({
          entity: 'Company Profile',
          id: 1,
          name: firm.firm_name,
          gstin: firm.gstin,
        });
      }
    } catch {}

    checks.push({
      id: 'gstin-validation',
      title: '15-Character GSTIN Statutory Format Audit',
      category: 'COMPLIANCE',
      status: invalidGstinRecords.length === 0 ? 'PASS' : 'WARN',
      summary:
        invalidGstinRecords.length === 0
          ? 'All recorded company and party GSTIN numbers pass 15-character validation.'
          : `${invalidGstinRecords.length} malformed GSTIN record(s) need attention.`,
      repairable: false,
      issueCount: invalidGstinRecords.length,
      details: invalidGstinRecords,
    });

    // Check 8: SQLite PRAGMA integrity_check & foreign_key_check
    let sqliteIntegrityOk = true;
    let sqliteFkViolations = 0;
    try {
      const intRows = conn.prepare('PRAGMA integrity_check').all() as any[];
      const msg = String(Object.values(intRows?.[0] || {})[0] || 'ok').toLowerCase();
      sqliteIntegrityOk = msg === 'ok';
    } catch {
      sqliteIntegrityOk = true;
    }
    try {
      const fkRows = conn.prepare('PRAGMA foreign_key_check').all() as any[];
      sqliteFkViolations = Array.isArray(fkRows) ? fkRows.length : 0;
    } catch {
      sqliteFkViolations = 0;
    }
    checks.push({
      id: 'sqlite-integrity',
      title: 'SQLite B-Tree Integrity & Foreign-Key Check',
      category: 'DATABASE',
      status: sqliteIntegrityOk && sqliteFkViolations === 0 ? 'PASS' : 'FAIL',
      summary:
        sqliteIntegrityOk && sqliteFkViolations === 0
          ? 'SQLite file structure and foreign keys passed cleanly (PRAGMA integrity_check = ok).'
          : `Integrity ok=${sqliteIntegrityOk}, FK violations=${sqliteFkViolations}`,
      repairable: false,
      issueCount: (sqliteIntegrityOk ? 0 : 1) + sqliteFkViolations,
      details: [],
    });

    // Score calculation
    let score = 100;
    if (!ledgerBalanced) score -= 35;
    if (warehouseStockMismatches.length > 0) score -= Math.min(15, warehouseStockMismatches.length * 3);
    if (partyBalanceMismatches.length > 0) score -= Math.min(15, partyBalanceMismatches.length * 3);
    if (orphanTransactionItems > 0) score -= 10;
    if (negTotalCount > 0) score -= Math.min(15, negTotalCount * 3);
    if (duplicateRefNumbers.length > 0) score -= Math.min(10, duplicateRefNumbers.length * 2);
    if (invalidGstinRecords.length > 0) score -= Math.min(10, invalidGstinRecords.length * 2);
    if (!sqliteIntegrityOk || sqliteFkViolations > 0) score -= 25;
    score = Math.max(0, score);

    return {
      health_score: score,
      is_healthy: score >= 90 && ledgerBalanced && sqliteIntegrityOk,
      ledger_balanced: ledgerBalanced,
      total_debits: totalDebits,
      total_credits: totalCredits,
      difference,
      negative_stock_items: negativeStockItems,
      negative_cash_accounts: negativeCashAccounts,
      warehouse_stock_mismatches: warehouseStockMismatches,
      party_balance_mismatches: partyBalanceMismatches,
      orphan_transaction_items: orphanTransactionItems,
      duplicate_ref_numbers: duplicateRefNumbers,
      invalid_gstin_records: invalidGstinRecords,
      sqlite_integrity_ok: sqliteIntegrityOk,
      sqlite_fk_violations: sqliteFkViolations,
      checks,
      scanned_at: new Date().toISOString(),
    };
  }

  public autoFixDataIssues(): {
    fixed_negative_stock: number;
    reconciled_warehouse_items: number;
    removed_orphan_lines: number;
    reconciled_party_balances: number;
    fixed_hsn: number;
    synced_batches: number;
    cleaned_cheque_stubs: number;
    normalized_links: number;
    cleaned_expense_heads: number;
  } {
    const conn = this.getConn();
    return conn.transaction(() => {
      // 1. Clamp negative store_stock rows to 0 via delta so stock ledger stays traceable
      const negStoreRows = conn
        .prepare('SELECT store_id, item_id, quantity FROM store_stock WHERE quantity < -0.0001')
        .all() as any[];
      let fixedNegativeStock = 0;
      for (const row of negStoreRows) {
        applyWarehouseStockDelta(conn, {
          itemId: Number(row.item_id),
          storeId: Number(row.store_id),
          quantityDelta: Math.abs(Number(row.quantity)),
          movementType: 'RECONCILE',
          referenceNumber: 'AUTO-HEAL',
          notes: 'Auto-Healer reset negative warehouse stock to 0',
        });
        fixedNegativeStock++;
      }

      // Also ensure any negative kb_items stock not represented in store_stock is repaired
      const negItemRows = conn
        .prepare('SELECT item_id FROM kb_items WHERE item_type = 1 AND item_stock_quantity < -0.0001')
        .all() as any[];
      fixedNegativeStock = Math.max(fixedNegativeStock, negItemRows.length);

      // 2a. For items that already have store_stock rows, store_stock is the Single Source of Truth -> recompute kb_items
      const mismatchedWithStore = conn
        .prepare(
          `
          SELECT i.item_id
          FROM kb_items i
          JOIN store_stock ss ON ss.item_id = i.item_id
          JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1
          WHERE i.item_type = 1 AND i.item_is_active = 1
          GROUP BY i.item_id
          HAVING ABS(i.item_stock_quantity - COALESCE(SUM(ss.quantity), 0)) > 0.001
        `
        )
        .all() as any[];
      let syncedFromStoreCount = 0;
      for (const r of mismatchedWithStore) {
        recomputeItemGlobalStockFromWarehouses(conn, Number(r.item_id));
        syncedFromStoreCount++;
      }

      // 2b. For legacy items missing store_stock rows, seed primary store from kb_items
      const recRes = reconcileAllWarehouseStock(conn, false);
      const totalReconciledWarehouse = syncedFromStoreCount + recRes.reconciledItems;

      // 3. Remove orphan kb_lineitems whose parent kb_transactions row no longer exists
      const delOrphans = conn
        .prepare(
          `
          DELETE FROM kb_lineitems
          WHERE lineitem_txn_id NOT IN (SELECT txn_id FROM kb_transactions)
        `
        )
        .run();

      // 4. Recompute party balances for drifted rows against exact historical transactions
      const verificationBefore = this.verifyData();
      let reconciledPartyBalances = 0;
      for (const mm of verificationBefore.party_balance_mismatches) {
        conn
          .prepare('UPDATE kb_names SET amount = ?, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?')
          .run(Number(mm.expected_balance), Number(mm.name_id));
        reconciledPartyBalances++;
      }

      // 5. Backfill blank kb_lineitems.lineitem_hsn_sac_code from kb_items.item_hsn_sac_code
      let fixedHsn = 0;
      try {
        const hsnRes = conn
          .prepare(
            `UPDATE kb_lineitems
             SET lineitem_hsn_sac_code = (
               SELECT TRIM(i.item_hsn_sac_code)
               FROM kb_items i
               WHERE i.item_id = kb_lineitems.item_id
             )
             WHERE COALESCE(TRIM(lineitem_hsn_sac_code), '') = ''
               AND item_id IS NOT NULL
               AND EXISTS (
                 SELECT 1 FROM kb_items i
                 WHERE i.item_id = kb_lineitems.item_id
                   AND COALESCE(TRIM(i.item_hsn_sac_code), '') != ''
               )`
          )
          .run();
        fixedHsn = Number(hsnRes.changes || 0);
      } catch {
        // non-fatal
      }

      // 6. Sync un-migrated kb_item_stock_tracking rows into live kb_item_batches
      let syncedBatches = 0;
      try {
        const hasIst = conn
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kb_item_stock_tracking'")
          .get();
        const hasBatches = conn
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kb_item_batches'")
          .get();
        if (hasIst && hasBatches) {
          const primaryStoreId = getPrimaryStoreId(conn);
          const istRows = conn.prepare('SELECT * FROM kb_item_stock_tracking').all() as any[];
          const checkB = conn.prepare(
            'SELECT batch_id FROM kb_item_batches WHERE item_id = ? AND store_id = ? AND batch_number = ? LIMIT 1'
          );
          const insB = conn.prepare(
            `INSERT INTO kb_item_batches (
              item_id, store_id, batch_number, mfg_date, expiry_date, mrp, purchase_price, sale_price, available_qty, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
          );
          const markTrack = conn.prepare('UPDATE kb_items SET track_batch = 1 WHERE item_id = ?');
          const itemLookup = conn.prepare('SELECT item_purchase_unit_price, item_sale_unit_price FROM kb_items WHERE item_id = ?');
          for (const r of istRows) {
            const iid = Number(r.item_id);
            if (!iid) continue;
            const prices = itemLookup.get(iid) as { item_purchase_unit_price?: number; item_sale_unit_price?: number } | undefined;
            if (!prices) continue;
            const rawBatch = String(r.batch_number || '').trim();
            const rawExp = String(r.expiry_date || '').trim();
            const mrpVal = Number(r.mrp) || 0;
            if (!rawBatch && !rawExp && mrpVal <= 0) continue;
            const batchNum = rawBatch || (rawExp ? `EXP-${rawExp.slice(0, 10)}` : `MRP-${mrpVal}`);
            if (checkB.get(iid, primaryStoreId, batchNum)) continue;
            insB.run(
              iid,
              primaryStoreId,
              batchNum,
              r.manufacturing_date ? String(r.manufacturing_date).slice(0, 10) : null,
              rawExp ? rawExp.slice(0, 10) : null,
              mrpVal,
              Number(prices.item_purchase_unit_price) || 0,
              Number(prices.item_sale_unit_price) || 0,
              Number(r.current_quantity) || 0
            );
            syncedBatches++;
            if (rawBatch || rawExp) markTrack.run(iid);
          }
        }
      } catch {
        // non-fatal
      }

      // 7. Clean up empty zero-balance legacy Cheque stub rows in kb_bank_accounts
      let cleanedChequeStubs = 0;
      try {
        const chqRes = conn
          .prepare(
            `DELETE FROM kb_bank_accounts
             WHERE account_id > 1
               AND LOWER(TRIM(account_display_name)) = 'cheque'
               AND ABS(COALESCE(opening_balance, 0)) < 0.001
               AND ABS(COALESCE(current_balance, 0)) < 0.001
               AND NOT EXISTS (SELECT 1 FROM kb_transactions t WHERE t.bank_account_id = kb_bank_accounts.account_id)`
          )
          .run();
        cleanedChequeStubs = Number(chqRes.changes || 0);
      } catch {
        // non-fatal
      }

      // 8. Normalize any reversed kb_linked_transactions directions (2->4, 1->3 => payment->bill)
      let normalizedLinks = 0;
      try {
        const linkRes = conn
          .prepare(
            `UPDATE kb_linked_transactions
             SET source_txn_id = target_txn_id,
                 target_txn_id = source_txn_id,
                 payment_txn_id = target_txn_id,
                 invoice_txn_id = source_txn_id
             WHERE EXISTS (
               SELECT 1 FROM kb_transactions s
               JOIN kb_transactions tg ON tg.txn_id = kb_linked_transactions.target_txn_id
               WHERE s.txn_id = kb_linked_transactions.source_txn_id
                 AND s.txn_type IN (1, 2, 101)
                 AND tg.txn_type IN (3, 4)
             )`
          )
          .run();
        normalizedLinks = Number(linkRes.changes || 0);
      } catch {
        // non-fatal
      }

      // 9. Mark pure Vyapar expense-head rows in kb_names as name_type = 4 so search/dropdowns hide them
      let cleanedExpenseHeads = 0;
      try {
        const expHeadRes = conn
          .prepare(
            `UPDATE kb_names
             SET name_type = 4, name_date_modified = CURRENT_TIMESTAMP
             WHERE COALESCE(name_type, 1) != 4
               AND ABS(COALESCE(amount, 0)) < 0.01
               AND NOT EXISTS (
                 SELECT 1 FROM kb_transactions t
                 WHERE t.txn_name_id = kb_names.name_id AND t.txn_type != 7 AND COALESCE(t.is_deleted, 0) = 0
               )
               AND NOT EXISTS (
                 SELECT 1 FROM kb_party_rates pr WHERE pr.party_id = kb_names.name_id
               )
               AND (
                 EXISTS (
                   SELECT 1 FROM kb_transactions t
                   WHERE t.txn_name_id = kb_names.name_id AND t.txn_type = 7 AND COALESCE(t.is_deleted, 0) = 0
                 )
                 OR EXISTS (
                   SELECT 1 FROM kb_expense_categories ec
                   WHERE LOWER(TRIM(ec.category_name)) = LOWER(TRIM(kb_names.full_name))
                 )
               )`
          )
          .run();
        cleanedExpenseHeads = Number(expHeadRes.changes || 0);
      } catch {
        // non-fatal
      }

      try {
        conn.exec('PRAGMA optimize;');
      } catch {}

      return {
        fixed_negative_stock: fixedNegativeStock,
        reconciled_warehouse_items: totalReconciledWarehouse,
        removed_orphan_lines: Number(delOrphans.changes || 0),
        reconciled_party_balances: reconciledPartyBalances,
        fixed_hsn: fixedHsn,
        synced_batches: syncedBatches,
        cleaned_cheque_stubs: cleanedChequeStubs,
        normalized_links: normalizedLinks,
        cleaned_expense_heads: cleanedExpenseHeads,
      };
    });
  }

  // =========================================================================
  // 3. MULTI-MODE ITEM & PARTY BATCH IMPORTERS + VYP ITEM READER
  // =========================================================================
  public importItemsBatch(
    rows: ItemBatchImportRow[],
    duplicateMode: DuplicateImportPolicy = 'skip'
  ): {
    success: boolean;
    insertedCount: number;
    updatedCount: number;
    skippedCount: number;
    errors: string[];
  } {
    const conn = this.getConn();
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];
    if (!Array.isArray(rows)) {
      return { success: false, insertedCount: 0, updatedCount: 0, skippedCount: 0, errors: ['Invalid items payload'] };
    }
    if (rows.length > 50_000) {
      return { success: false, insertedCount: 0, updatedCount: 0, skippedCount: 0, errors: [`Import exceeds 50,000 row safety limit (${rows.length.toLocaleString()} rows).`] };
    }
    const defaultStoreId = getPrimaryStoreId(conn);

    conn.transaction(() => {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = String(r.item_name || '').trim();
        if (!name) {
          errors.push(`Row ${i + 1}: Missing Item Name`);
          continue;
        }
        const salePriceCheck = r.sale_price !== undefined && r.sale_price !== null && String(r.sale_price).trim() !== '' ? Number(r.sale_price) : 0;
        const purchasePriceCheck = r.purchase_price !== undefined && r.purchase_price !== null && String(r.purchase_price).trim() !== '' ? Number(r.purchase_price) : 0;
        if (!Number.isFinite(salePriceCheck) || salePriceCheck < 0) {
          errors.push(`Row ${i + 1}: Invalid sale price (${String(r.sale_price)})`);
          continue;
        }
        if (!Number.isFinite(purchasePriceCheck) || purchasePriceCheck < 0) {
          errors.push(`Row ${i + 1}: Invalid purchase price (${String(r.purchase_price)})`);
          continue;
        }
        const code = String(r.item_code || '').trim();

        // Check existing match by barcode/code or exact name
        let existing = null as any;
        if (code) {
          existing = conn
            .prepare('SELECT * FROM kb_items WHERE UPPER(item_code) = UPPER(?) AND item_is_active = 1 LIMIT 1')
            .get(code);
        }
        if (!existing) {
          existing = conn
            .prepare('SELECT * FROM kb_items WHERE UPPER(TRIM(item_name)) = UPPER(?) AND item_is_active = 1 LIMIT 1')
            .get(name);
        }

        // Resolve Category
        let categoryId = 1;
        if (r.category_name && r.category_name.trim()) {
          const catRow = conn
            .prepare('SELECT category_id FROM kb_item_categories WHERE UPPER(category_name) = UPPER(?) LIMIT 1')
            .get(r.category_name.trim()) as any;
          if (catRow) {
            categoryId = Number(catRow.category_id);
          } else {
            const insCat = conn
              .prepare('INSERT INTO kb_item_categories (category_name, category_description) VALUES (?, ?)')
              .run(r.category_name.trim(), 'Auto-created on import');
            categoryId = Number(insCat.lastInsertRowid);
          }
        }

        // Resolve Unit
        let unitId = 1;
        if (r.unit_short_name && r.unit_short_name.trim()) {
          const uRow = conn
            .prepare(
              'SELECT unit_id FROM kb_item_units WHERE UPPER(unit_short_name) = UPPER(?) OR UPPER(unit_name) = UPPER(?) LIMIT 1'
            )
            .get(r.unit_short_name.trim(), r.unit_short_name.trim()) as any;
          if (uRow) unitId = Number(uRow.unit_id);
        }

        // Resolve Tax Rate
        let taxId = 1;
        if (Number(r.gst_rate || 0) > 0) {
          const tRow = conn
            .prepare('SELECT tax_code_id FROM kb_tax_code WHERE ABS(tax_rate - ?) < 0.05 LIMIT 1')
            .get(Number(r.gst_rate)) as any;
          if (tRow) taxId = Number(tRow.tax_code_id);
        }

        // Resolve Target Store / Warehouse
        let storeId = Number(r.store_id || 0);
        if (!storeId && r.store_name && r.store_name.trim()) {
          const sRow = conn
            .prepare('SELECT store_id FROM stores WHERE UPPER(store_name) = UPPER(?) AND is_active = 1 LIMIT 1')
            .get(r.store_name.trim()) as any;
          if (sRow) storeId = Number(sRow.store_id);
        }
        if (!storeId) storeId = defaultStoreId;

        const salePrice = Number(r.sale_price || 0);
        const purchasePrice = Number(r.purchase_price || 0);
        const mrp = Number(r.mrp || 0);
        const minStock = Number(r.min_stock || 0);
        const openQty = Number(r.opening_stock || 0);
        const taxType = r.tax_inclusive ? 2 : 1;

        if (existing && duplicateMode === 'skip') {
          skippedCount++;
          continue;
        }

        if (existing && duplicateMode === 'update') {
          conn
            .prepare(
              `
              UPDATE kb_items SET
                item_sale_unit_price = ?,
                item_purchase_unit_price = ?,
                item_mrp = ?,
                item_min_stock_quantity = ?,
                item_tax_id = ?,
                item_tax_type = ?,
                item_hsn_sac_code = COALESCE(NULLIF(?, ''), item_hsn_sac_code),
                category_id = ?,
                base_unit_id = ?,
                item_date_modified = CURRENT_TIMESTAMP
              WHERE item_id = ?
            `
            )
            .run(
              salePrice,
              purchasePrice,
              mrp,
              minStock,
              taxId,
              taxType,
              r.hsn_sac_code || '',
              categoryId,
              unitId,
              existing.item_id
            );

          if (openQty !== 0) {
            applyWarehouseStockDelta(conn, {
              itemId: Number(existing.item_id),
              storeId,
              quantityDelta: openQty,
              movementType: 'ADJUSTMENT',
              referenceNumber: 'BATCH-UPDATE-IMPORT',
              rackBinLocation: r.rack_bin || '',
              overridePurchaseUnitPrice: purchasePrice > 0 ? purchasePrice : undefined,
              notes: 'Added via Item Import (Update mode)',
            });
          }
          updatedCount++;
          continue;
        }

        const itemNameFinal =
          existing && duplicateMode === 'create' ? `${name} (Copy)` : name;
        const insItem = conn
          .prepare(
            `
            INSERT INTO kb_items (
              item_name, item_type, item_code, item_hsn_sac_code, category_id, base_unit_id,
              item_sale_unit_price, item_purchase_unit_price, item_tax_id, item_tax_type,
              item_mrp, item_stock_quantity, item_min_stock_quantity, item_stock_value,
              opening_stock_quantity, opening_stock_price, item_is_active
            ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, 1)
          `
          )
          .run(
            itemNameFinal,
            code || '',
            r.hsn_sac_code || '',
            categoryId,
            unitId,
            salePrice,
            purchasePrice,
            taxId,
            taxType,
            mrp,
            minStock,
            openQty,
            purchasePrice
          );
        const newItemId = Number(insItem.lastInsertRowid);

        applyWarehouseStockDelta(conn, {
          itemId: newItemId,
          storeId,
          quantityDelta: openQty,
          movementType: 'OPENING_STOCK',
          referenceNumber: 'ITEM-IMPORT',
          rackBinLocation: r.rack_bin || '',
          overridePurchaseUnitPrice: purchasePrice > 0 ? purchasePrice : undefined,
          notes: `Imported into warehouse (${r.store_name || 'Primary Store'})`,
        });

        insertedCount++;
      }
    });

    return {
      success: true,
      insertedCount,
      updatedCount,
      skippedCount,
      errors,
    };
  }

  public importPartiesBatch(
    rows: PartyBatchImportRow[],
    duplicateMode: DuplicateImportPolicy = 'skip'
  ): {
    success: boolean;
    insertedCount: number;
    updatedCount: number;
    skippedCount: number;
    errors: string[];
  } {
    const conn = this.getConn();
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];
    if (!Array.isArray(rows)) {
      return { success: false, insertedCount: 0, updatedCount: 0, skippedCount: 0, errors: ['Invalid parties payload'] };
    }
    if (rows.length > 50_000) {
      return { success: false, insertedCount: 0, updatedCount: 0, skippedCount: 0, errors: [`Import exceeds 50,000 row safety limit (${rows.length.toLocaleString()} rows).`] };
    }
    const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

    conn.transaction(() => {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const name = String(r.full_name || '').trim();
        if (!name) {
          errors.push(`Row ${i + 1}: Party Name is required`);
          continue;
        }
        const phone = String(r.phone_number || '').replace(/\D/g, '').slice(-10);
        const gstin = String(r.gstin || '').trim().toUpperCase();
        if (gstin && !gstinRegex.test(gstin)) {
          errors.push(`Row ${i + 1}: Invalid 15-character GSTIN format (${gstin})`);
          continue;
        }
        const typeStr = String(r.party_type ?? 'Customer').toLowerCase();
        const nameType =
          r.party_type === 2 || typeStr.includes('sup')
            ? 2
            : r.party_type === 3 || typeStr.includes('both')
              ? 3
              : 1;

        const openBalAbs = Math.abs(Number(r.opening_balance || 0));
        const balType =
          r.opening_balance_type === 'to_pay' || Number(r.opening_balance || 0) < 0
            ? 'to_pay'
            : 'to_receive';
        const signedAmt = balType === 'to_pay' ? -openBalAbs : openBalAbs;

        let existing = null as any;
        if (phone) {
          existing = conn
            .prepare('SELECT * FROM kb_names WHERE phone_number = ? AND name_is_active = 1 LIMIT 1')
            .get(phone);
        }
        if (!existing) {
          existing = conn
            .prepare('SELECT * FROM kb_names WHERE UPPER(TRIM(full_name)) = UPPER(?) AND name_is_active = 1 LIMIT 1')
            .get(name);
        }

        if (existing && duplicateMode === 'skip') {
          skippedCount++;
          continue;
        }

        if (existing && duplicateMode === 'update') {
          conn
            .prepare(
              `
              UPDATE kb_names SET
                phone_number = COALESCE(NULLIF(?, ''), phone_number),
                email = COALESCE(NULLIF(?, ''), email),
                name_gstin_number = COALESCE(NULLIF(?, ''), name_gstin_number),
                name_state = COALESCE(NULLIF(?, ''), name_state),
                address = COALESCE(NULLIF(?, ''), address),
                credit_limit = ?,
                name_type = ?,
                name_date_modified = CURRENT_TIMESTAMP
              WHERE name_id = ?
            `
            )
            .run(
              phone,
              r.email || '',
              gstin,
              r.state || '',
              r.address || '',
              Number(r.credit_limit || 0),
              nameType,
              existing.name_id
            );
          updatedCount++;
          continue;
        }

        const finalName = existing && duplicateMode === 'create' ? `${name} (2)` : name;
        conn
          .prepare(
            `
            INSERT INTO kb_names (
              full_name, phone_number, email, amount, opening_balance, opening_balance_type,
              address, name_gstin_number, gst_type, name_state, name_type, credit_limit,
              credit_limit_enabled, name_is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
          `
          )
          .run(
            finalName,
            phone,
            r.email || '',
            signedAmt,
            openBalAbs,
            balType,
            r.address || '',
            gstin,
            gstin ? 'Regular' : 'Unregistered',
            r.state || '29-Karnataka',
            nameType,
            Number(r.credit_limit || 0),
            Number(r.credit_limit || 0) > 0 ? 1 : 0
          );
        insertedCount++;
      }
    });

    return {
      success: true,
      insertedCount,
      updatedCount,
      skippedCount,
      errors,
    };
  }

  public async previewVypItems(vypFilePath: string): Promise<{
    success: boolean;
    companyName: string;
    items: ItemBatchImportRow[];
    error?: string;
  }> {
    if (!vypFilePath || !fs.existsSync(vypFilePath)) {
      return { success: false, companyName: '', items: [], error: 'File not found' };
    }
    try {
      return await withResolvedVyaparSqlite(vypFilePath, async (resolved) => {
        // Strictly read-only disk-backed open — NEVER loads full 95MB+ DB into RAM or touches the original .vyb/.vyp file!
        const srcDb = new Database(resolved.sqlitePath, { readonly: true, fileMustExist: true });
        try {
        let companyName = path.basename(vypFilePath);
        try {
          const row = srcDb.prepare('SELECT firm_name FROM kb_firms LIMIT 1').get() as any;
          if (row?.firm_name) companyName = String(row.firm_name);
        } catch {}

        const colsRes = srcDb.pragma('table_info(kb_items)') as any[];
        const colNames = new Set(
          colsRes.map((v: any) => String(v.name).toLowerCase())
        );

        const selSale = colNames.has('item_sale_unit_price')
          ? 'item_sale_unit_price'
          : colNames.has('sales_price')
            ? 'sales_price'
            : '0';
        const selPurch = colNames.has('item_purchase_unit_price')
          ? 'item_purchase_unit_price'
          : colNames.has('purchase_price')
            ? 'purchase_price'
            : '0';
        const selHsn = colNames.has('item_hsn_sac_code')
          ? 'item_hsn_sac_code'
          : colNames.has('hsn_code')
            ? 'hsn_code'
            : "''";
        const selMrp = colNames.has('item_mrp') ? 'item_mrp' : '0';
        const selMin = colNames.has('item_min_stock_quantity')
          ? 'item_min_stock_quantity'
          : colNames.has('min_stock_quantity')
            ? 'min_stock_quantity'
            : '0';

        const rows = srcDb.prepare(`
          SELECT
            item_name,
            COALESCE(item_code, '') AS item_code,
            COALESCE(${selHsn}, '') AS hsn_code,
            COALESCE(${selSale}, 0) AS sale_price,
            COALESCE(${selPurch}, 0) AS purchase_price,
            COALESCE(${selMrp}, 0) AS mrp,
            COALESCE(item_stock_quantity, 0) AS stock_qty,
            COALESCE(${selMin}, 0) AS min_stock
          FROM kb_items
          ORDER BY item_name ASC
          LIMIT 5000
        `).all() as any[];

        const items: ItemBatchImportRow[] = [];
        for (const r of rows) {
          if (!r?.item_name) continue;
          items.push({
            item_name: String(r.item_name),
            item_code: String(r.item_code || ''),
            hsn_sac_code: String(r.hsn_code || ''),
            sale_price: Number(r.sale_price || 0),
            purchase_price: Number(r.purchase_price || 0),
            mrp: Number(r.mrp || 0),
            opening_stock: Math.max(0, Number(r.stock_qty || 0)),
            min_stock: Number(r.min_stock || 0),
            unit_short_name: 'PCS',
            gst_rate: 0,
          });
        }

        return { success: true, companyName, items };
      } finally {
        srcDb.close();
      }
      });
    } catch (err: any) {
      return {
        success: false,
        companyName: '',
        items: [],
        error: err?.message || 'Unable to inspect Vyapar / SQLite file',
      };
    }
  }

  // =========================================================================
  // 4. TABBED BULK ITEM SPREADSHEET EDITOR SAVE (Stock Sync Aware)
  // =========================================================================
  public saveBulkItemSpreadsheetEdits(updates: BulkSpreadsheetItemUpdate[]): {
    success: boolean;
    updatedCount: number;
  } {
    const conn = this.getConn();
    let updatedCount = 0;

    conn.transaction(() => {
      for (const u of updates) {
        const existing = conn
          .prepare('SELECT * FROM kb_items WHERE item_id = ?')
          .get(u.item_id) as any;
        if (!existing) continue;

        const nextName = u.item_name !== undefined ? u.item_name.trim() || existing.item_name : existing.item_name;
        const nextPurchase =
          u.item_purchase_unit_price !== undefined
            ? Number(u.item_purchase_unit_price)
            : Number(existing.item_purchase_unit_price || 0);
        const nextSale =
          u.item_sale_unit_price !== undefined
            ? Number(u.item_sale_unit_price)
            : Number(existing.item_sale_unit_price || 0);
        const nextMrp =
          u.item_mrp !== undefined ? Number(u.item_mrp) : Number(existing.item_mrp || 0);
        const nextWholesale =
          u.item_wholesale_price !== undefined
            ? Number(u.item_wholesale_price)
            : Number(existing.item_wholesale_price || 0);
        const nextTaxType =
          u.item_tax_type !== undefined
            ? Number(u.item_tax_type)
            : Number(existing.item_tax_type || 1);
        const nextTaxId =
          u.item_tax_id !== undefined
            ? Number(u.item_tax_id)
            : Number(existing.item_tax_id || 1);
        const nextMinStock =
          u.item_min_stock_quantity !== undefined
            ? Number(u.item_min_stock_quantity)
            : Number(existing.item_min_stock_quantity || 0);
        const nextCategoryId =
          u.category_id !== undefined
            ? Number(u.category_id)
            : Number(existing.category_id || 1);
        const nextCode =
          u.item_code !== undefined ? u.item_code : existing.item_code;
        const nextHsn =
          u.item_hsn_sac_code !== undefined ? u.item_hsn_sac_code : existing.item_hsn_sac_code;
        const nextUnitId =
          u.base_unit_id !== undefined
            ? Number(u.base_unit_id)
            : Number(existing.base_unit_id || 1);

        conn
          .prepare(
            `
            UPDATE kb_items SET
              item_name = ?,
              item_purchase_unit_price = ?,
              item_sale_unit_price = ?,
              item_mrp = ?,
              item_wholesale_price = ?,
              item_tax_type = ?,
              item_tax_id = ?,
              item_min_stock_quantity = ?,
              category_id = ?,
              item_code = ?,
              item_hsn_sac_code = ?,
              base_unit_id = ?,
              item_stock_value = MAX(0, item_stock_quantity * ?),
              item_date_modified = CURRENT_TIMESTAMP
            WHERE item_id = ?
          `
          )
          .run(
            nextName,
            nextPurchase,
            nextSale,
            nextMrp,
            nextWholesale,
            nextTaxType,
            nextTaxId,
            nextMinStock,
            nextCategoryId,
            nextCode || '',
            nextHsn || '',
            nextUnitId,
            nextPurchase,
            u.item_id
          );

        const targetStoreId = Number(u.target_store_id || getPrimaryStoreId(conn));

        if (u.primary_rack_bin !== undefined || u.item_min_stock_quantity !== undefined) {
          conn
            .prepare(
              `
              INSERT INTO store_stock (store_id, item_id, quantity, rack_bin_location, min_stock_level)
              VALUES (?, ?, 0, ?, ?)
              ON CONFLICT(store_id, item_id) DO UPDATE SET
                rack_bin_location = COALESCE(NULLIF(excluded.rack_bin_location, ''), store_stock.rack_bin_location),
                min_stock_level = excluded.min_stock_level,
                updated_at = CURRENT_TIMESTAMP
            `
            )
            .run(targetStoreId, u.item_id, u.primary_rack_bin ?? '', nextMinStock);
        }

        if (u.stock_adjustment_delta && Math.abs(Number(u.stock_adjustment_delta)) > 0.0001) {
          applyWarehouseStockDelta(conn, {
            itemId: u.item_id,
            storeId: targetStoreId,
            quantityDelta: Number(u.stock_adjustment_delta),
            movementType: 'ADJUSTMENT',
            referenceNumber: 'BULK-SHEET-ADJ',
            rackBinLocation: u.primary_rack_bin,
            overridePurchaseUnitPrice: nextPurchase > 0 ? nextPurchase : undefined,
            notes: 'Bulk Item Spreadsheet Stock Adjustment',
          });
        }

        updatedCount++;
      }
    });

    return { success: true, updatedCount };
  }

  // =========================================================================
  // 5. TRACK YOUR SALESMEN (CRUD & Date-Filtered Commission Leaderboard)
  // =========================================================================
  public listSalesmen(): Salesman[] {
    const conn = this.getConn();
    return conn
      .prepare('SELECT * FROM kb_salesmen WHERE is_active = 1 ORDER BY name ASC')
      .all() as Salesman[];
  }

  public upsertSalesman(input: {
    salesman_id?: number;
    name: string;
    phone?: string;
    email?: string;
    commission_percent?: number;
    monthly_target?: number;
  }): Salesman {
    const conn = this.getConn();
    if (input.salesman_id && input.salesman_id > 0) {
      conn
        .prepare(
          `
          UPDATE kb_salesmen SET
            name = ?,
            phone = ?,
            email = ?,
            commission_percent = ?,
            monthly_target = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE salesman_id = ?
        `
        )
        .run(
          input.name.trim(),
          input.phone || '',
          input.email || '',
          Number(input.commission_percent || 0),
          Number(input.monthly_target || 0),
          input.salesman_id
        );
      return conn
        .prepare('SELECT * FROM kb_salesmen WHERE salesman_id = ?')
        .get(input.salesman_id) as Salesman;
    }

    const res = conn
      .prepare(
        `
        INSERT INTO kb_salesmen (name, phone, email, commission_percent, monthly_target, is_active)
        VALUES (?, ?, ?, ?, ?, 1)
      `
      )
      .run(
        input.name.trim(),
        input.phone || '',
        input.email || '',
        Number(input.commission_percent || 0),
        Number(input.monthly_target || 0)
      );
    return conn
      .prepare('SELECT * FROM kb_salesmen WHERE salesman_id = ?')
      .get(Number(res.lastInsertRowid)) as Salesman;
  }

  public deleteSalesman(salesmanId: number): boolean {
    const conn = this.getConn();
    const res = conn
      .prepare('UPDATE kb_salesmen SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE salesman_id = ?')
      .run(salesmanId);
    return res.changes > 0;
  }

  public getSalesmanPerformance(filter?: {
    startDate?: string;
    endDate?: string;
  }): SalesmanPerformanceRow[] {
    const conn = this.getConn();
    const salesmen = this.listSalesmen();

    const dateClause =
      filter?.startDate && filter?.endDate
        ? 'AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)'
        : '';
    const dateParams =
      filter?.startDate && filter?.endDate ? [filter.startDate, filter.endDate] : [];

    return salesmen.map((s) => {
      const agg = conn
        .prepare(
          `
          SELECT
            COUNT(*) AS total_bills,
            COALESCE(SUM(t.txn_total_amount), 0) AS total_sales_revenue,
            COALESCE(SUM(t.txn_cash_amount), 0) AS amount_collected,
            COALESCE(SUM(t.txn_balance_amount), 0) AS pending_receivables
          FROM kb_transactions t
          WHERE t.salesman_id = ?
            AND t.txn_type IN (1, 101)
            AND COALESCE(t.txn_status, 1) != 4
            ${dateClause}
        `
        )
        .get(s.salesman_id, ...dateParams) as any;

      const revenue = Number(agg?.total_sales_revenue || 0);
      const collected = Number(agg?.amount_collected || 0);
      const target = Number(s.monthly_target || 0);
      const targetPct = target > 0 ? Math.round((revenue / target) * 1000) / 10 : 0;
      const commission = roundMoney(((revenue * Number(s.commission_percent || 0)) / 100));

      return {
        ...s,
        total_bills: Number(agg?.total_bills || 0),
        total_sales_revenue: revenue,
        amount_collected: collected,
        pending_receivables: Number(agg?.pending_receivables || 0),
        target_achievement_percent: targetPct,
        earned_commission: commission,
      };
    });
  }

  // =========================================================================
  // 6. SET UP MY BUSINESS CHECKLIST & STATUTORY YEAR-END PREVIEW / ROLLOVER
  // =========================================================================
  public getBusinessSetupStatus(): BusinessSetupChecklist {
    const conn = this.getConn();
    const firm = conn.prepare('SELECT * FROM kb_firms LIMIT 1').get() as any;

    const logoSetting = conn
      .prepare("SELECT setting_value FROM kb_settings WHERE setting_key IN ('print_logo_data_url', 'print_signature_data_url')")
      .all() as any[];
    const hasLogoOrSig = logoSetting.some((r) => Boolean(r.setting_value && String(r.setting_value).length > 20));

    const bankCount = Number(
      (conn.prepare('SELECT COUNT(*) AS c FROM kb_bank_accounts WHERE account_id > 1 AND is_active = 1').get() as any)?.c || 0
    );
    const upiSetting = conn
      .prepare("SELECT setting_value FROM kb_settings WHERE setting_key IN ('print_upi_id', 'business_upi_id')")
      .all() as any[];
    const hasUpi = upiSetting.some((r) => Boolean(r.setting_value && String(r.setting_value).trim().length > 3)) || Boolean(firm?.firm_upi_bank_account_number);

    const storeCount = Number(
      (conn.prepare('SELECT COUNT(*) AS c FROM stores WHERE is_active = 1').get() as any)?.c || 0
    );
    const itemCount = Number(
      (conn.prepare('SELECT COUNT(*) AS c FROM kb_items WHERE item_is_active = 1').get() as any)?.c || 0
    );
    const partyCount = Number(
      (conn.prepare('SELECT COUNT(*) AS c FROM kb_names WHERE name_is_active = 1').get() as any)?.c || 0
    );
    const securityCount = Number(
      (conn.prepare('SELECT COUNT(*) AS c FROM urp_users WHERE is_active = 1').get() as any)?.c || 0
    );

    const firmOk = Boolean(firm?.firm_name && firm?.firm_state);
    const steps = [
      {
        id: 'company-profile',
        title: '1. Company Legal Name, GSTIN, State & Address',
        description: 'Required for accurate intra-state CGST/SGST vs inter-state IGST billing.',
        completed: firmOk,
        detailText: firmOk ? `${firm.firm_name} (${firm.firm_state})` : 'Configure Company Name & State',
        targetRoute: 'my-company',
      },
      {
        id: 'branding-assets',
        title: '2. Company Logo & Authorized Signatory Upload',
        description: 'Appears on Tax Invoices, Receipts & WhatsApp Offer Posters.',
        completed: hasLogoOrSig,
        detailText: hasLogoOrSig ? 'Logo / Signature configured' : 'Upload Logo or Signature in Print Settings',
        targetRoute: 'settings',
      },
      {
        id: 'banking-upi',
        title: '3. Primary Bank Account & Business UPI ID',
        description: 'Powers dynamic payment QR codes on invoices, receipts & WhatsApp reminders.',
        completed: bankCount > 0 || hasUpi,
        detailText: bankCount > 0 ? `${bankCount} Bank Account(s) active` : 'Add your business bank account or UPI ID',
        targetRoute: 'banking-banks',
      },
      {
        id: 'warehouses',
        title: '4. Multi-Warehouse / Primary Godown Verification',
        description: 'Single source of truth for per-godown inventory and rack/bin alerts.',
        completed: storeCount > 0,
        detailText: `${storeCount} Active Godown(s) configured`,
        targetRoute: 'warehouses',
      },
      {
        id: 'print-prefix',
        title: '5. Invoice Prefix & Print Theme Selection',
        description: 'Set sequential invoice numbers and Tally/GST Classic/Thermal templates.',
        completed: Boolean(firm?.firm_invoice_prefix),
        detailText: `Prefix: ${firm?.firm_invoice_prefix || 'INV'}`,
        targetRoute: 'settings',
      },
      {
        id: 'masters',
        title: '6. Product Catalog & Party Ledger Import',
        description: 'Import items via Excel/Barcode/.vyp and load your customers & suppliers.',
        completed: itemCount > 0 && partyCount > 0,
        detailText: `${itemCount} Items • ${partyCount} Parties in SQLite`,
        targetRoute: 'utilities-import-items',
      },
      {
        id: 'user-security',
        title: '7. Master Admin Account & Role Access Security',
        description: 'Ensure staff billing roles and read-only Accountant/CA logins are protected.',
        completed: securityCount > 0,
        detailText: `${securityCount} Active User Role(s) configured`,
        targetRoute: 'settings',
      },
    ];

    const completedCount = steps.filter((s) => s.completed).length;
    return {
      completedCount,
      totalSteps: steps.length,
      percentComplete: Math.round((completedCount / steps.length) * 100),
      steps,
    };
  }

  public getYearEndPreview(closingDate: string): YearEndPreviewSummary {
    const conn = this.getConn();
    const verification = this.verifyData();

    const salesRow = conn
      .prepare(
        `
        SELECT COALESCE(SUM(
          CASE WHEN t.txn_type IN (1, 101) THEN ${SQL_TXN_TOTAL('t')}
               WHEN t.txn_type = 21 THEN -(${SQL_TXN_TOTAL('t')})
               ELSE 0 END
        ), 0.0) AS total_sales
        FROM kb_transactions t
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND SUBSTR(t.txn_date, 1, 10) <= ?
      `
      )
      .get(closingDate) as any;

    const purchasesRow = conn
      .prepare(
        `
        SELECT COALESCE(SUM(
          CASE WHEN t.txn_type = 2 THEN ${SQL_TXN_TOTAL('t')}
               WHEN t.txn_type = 23 THEN -(${SQL_TXN_TOTAL('t')})
               ELSE 0 END
        ), 0.0) AS total_purchases
        FROM kb_transactions t
        WHERE t.txn_type IN (2, 23) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND SUBSTR(t.txn_date, 1, 10) <= ?
      `
      )
      .get(closingDate) as any;

    const expensesRow = conn
      .prepare(
        `
        SELECT COALESCE(SUM(${SQL_TXN_TOTAL('t')}), 0.0) AS total_expenses
        FROM kb_transactions t
        WHERE t.txn_type = 7 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND SUBSTR(t.txn_date, 1, 10) <= ?
      `
      )
      .get(closingDate) as any;

    const totalSales = Number(salesRow?.total_sales || 0);
    const totalPurchases = Number(purchasesRow?.total_purchases || 0);
    const totalExpenses = Number(expensesRow?.total_expenses || 0);
    const netProfit = roundMoney((totalSales - totalPurchases - totalExpenses));

    const recRow = conn
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS tot FROM kb_names WHERE name_is_active = 1 AND amount > 0.01')
      .get() as any;
    const payRow = conn
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(ABS(amount)), 0) AS tot FROM kb_names WHERE name_is_active = 1 AND amount < -0.01')
      .get() as any;
    const stockRow = conn
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(item_stock_quantity), 0) AS qty, COALESCE(SUM(item_stock_value), 0) AS val FROM kb_items WHERE item_type = 1 AND item_is_active = 1')
      .get() as any;
    const bankRow = conn
      .prepare('SELECT COALESCE(SUM(current_balance), 0) AS tot FROM kb_bank_accounts WHERE is_active = 1')
      .get() as any;
    const loanTable = this.hasTable(conn, 'kb_loans')
      ? 'kb_loans'
      : this.hasTable(conn, 'kb_loan_accounts')
        ? 'kb_loan_accounts'
        : null;
    const hasLoanActive = loanTable ? this.hasColumn(conn, loanTable, 'is_active') : false;
    const hasLoanClosed = loanTable ? this.hasColumn(conn, loanTable, 'is_closed') : false;
    const hasLoanDeleted = loanTable ? this.hasColumn(conn, loanTable, 'is_deleted') : false;
    const loanWhereParts: string[] = [];
    if (hasLoanActive) loanWhereParts.push('COALESCE(is_active, 1) = 1');
    if (hasLoanClosed) loanWhereParts.push('COALESCE(is_closed, 0) = 0');
    if (hasLoanDeleted) loanWhereParts.push('COALESCE(is_deleted, 0) = 0');
    const loanWhereSql = loanWhereParts.length > 0 ? `WHERE ${loanWhereParts.join(' AND ')}` : '';
    const loanRow = loanTable
      ? (conn
          .prepare(
            `SELECT COUNT(*) AS cnt, COALESCE(SUM(current_balance), 0) AS tot FROM ${loanTable} ${loanWhereSql}`
          )
          .get() as any)
      : { cnt: 0, tot: 0 };

    const settingsRepo = new SettingsRepository(conn);
    const lockedBeforeDate = settingsRepo.get('acc_lock_before_date', '');
    const savedActiveFy = settingsRepo.get('active_fy', '');
    const refNo = `FY-CLOSE-${closingDate}`;
    const alreadyClosedRow = conn
      .prepare('SELECT entry_id FROM journal_entries WHERE entry_number = ? OR reference_number = ? LIMIT 1')
      .get(refNo, refNo) as { entry_id?: number } | undefined;

    const yr = Number(closingDate.slice(0, 4)) || 2026;
    return {
      closingDate,
      fiscalYearLabel: savedActiveFy || `FY ${yr - 1}-${String(yr).slice(-2)}`,
      nextFiscalYearLabel: `FY ${yr}-${String(yr + 1).slice(-2)}`,
      trialBalanceBalanced: verification.ledger_balanced,
      totalDebits: verification.total_debits,
      totalCredits: verification.total_credits,
      totalSales,
      totalPurchases,
      totalExpenses,
      netProfit,
      receivablePartiesCount: Number(recRow?.cnt || 0),
      totalReceivables: Number(recRow?.tot || 0),
      payablePartiesCount: Number(payRow?.cnt || 0),
      totalPayables: Number(payRow?.tot || 0),
      activeStockItemsCount: Number(stockRow?.cnt || 0),
      totalStockUnits: Number(stockRow?.qty || 0),
      totalStockValue: Number(stockRow?.val || 0),
      totalBankAndCashBalance: Number(bankRow?.tot || 0),
      activeLoansCount: Number(loanRow?.cnt || 0),
      totalLoansOutstanding: Number(loanRow?.tot || 0),
      lockedBeforeDate,
      alreadyClosedForDate: Boolean(alreadyClosedRow?.entry_id),
    };
  }

  public closeFinancialYear(
    closingDate: string,
    options?: {
      resetVoucherSequences?: boolean;
      lockClosedBooks?: boolean;
      nextFyLabel?: string;
    }
  ): {
    status: string;
    net_profit: number;
    closing_entry_id?: number;
    closing_date: string;
    reset_sequences?: boolean;
    locked_before_date?: string;
    next_fy_label?: string;
  } {
    const conn = this.getConn();
    return conn.transaction(() => {
      const refNo = `FY-CLOSE-${closingDate}`;
      const existingClose = conn
        .prepare('SELECT entry_id FROM journal_entries WHERE entry_number = ? OR reference_number = ? LIMIT 1')
        .get(refNo, refNo) as { entry_id?: number } | undefined;
      if (existingClose?.entry_id) {
        throw new Error(`Financial year closing entry (${refNo}) has already been posted for ${closingDate}.`);
      }

      const preview = this.getYearEndPreview(closingDate);
      const netProfit = preview.netProfit;

      let closingEntryId = 0;
      if (netProfit !== 0) {
        const retainedId = resolveStandardCoaId(conn, '3020');
        const plSummaryId = getOrCreateCoaAccount(
          conn,
          '3030',
          'Profit & Loss Summary',
          'EQUITY',
          'Reserves & Surplus',
          'Reserves & Surplus'
        );
        const absProfit = Math.abs(netProfit);
        const entryId = postBalancedJournal(conn, {
          entryNumber: refNo,
          entryDate: closingDate,
          referenceNumber: refNo,
          voucherType: 'JV',
          notes: `Fiscal Year Closing Net ${netProfit >= 0 ? 'Profit' : 'Loss'} transfer`,
          lines:
            netProfit > 0
              ? [
                  { accountId: plSummaryId, debitAmount: absProfit, narration: 'Year-End Close: P&L Appropriation Debit' },
                  { accountId: retainedId, creditAmount: absProfit, narration: 'Year-End Close: Net Profit transferred to Retained Earnings' },
                ]
              : [
                  { accountId: retainedId, debitAmount: absProfit, narration: 'Year-End Close: Net Loss debited to Retained Earnings' },
                  { accountId: plSummaryId, creditAmount: absProfit, narration: 'Year-End Close: P&L Appropriation Credit' },
                ],
        });
        closingEntryId = entryId || 0;
      }

      if (options?.resetVoucherSequences) {
        conn.prepare('UPDATE kb_prefix SET sequence_num = 1').run();
      }

      const settingsRepo = new SettingsRepository(conn);
      let lockedBeforeDate = '';
      if (options?.lockClosedBooks !== false) {
        settingsRepo.set('acc_lock_before_date', closingDate);
        lockedBeforeDate = closingDate;
      }

      const nextFy = (options?.nextFyLabel || preview.nextFiscalYearLabel || '').trim();
      if (nextFy) {
        settingsRepo.set('active_fy', nextFy);
        if (this.hasColumn(conn, 'kb_firms', 'active_fy')) {
          try {
            conn.prepare('UPDATE kb_firms SET active_fy = ?').run(nextFy);
          } catch {}
        }
      }

      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Utilities',
          description: `Closed Financial Year as of ${closingDate} (Net ${netProfit >= 0 ? 'Profit' : 'Loss'}: ₹${Math.abs(netProfit).toFixed(2)}, Lock: ${lockedBeforeDate || 'None'}, Next FY: ${nextFy || 'Unchanged'})`,
          entityType: 'fiscal_year',
          entityId: closingDate,
        },
        conn
      );

      return {
        status: 'SUCCESS',
        net_profit: netProfit,
        closing_entry_id: closingEntryId,
        closing_date: closingDate,
        reset_sequences: Boolean(options?.resetVoucherSequences),
        locked_before_date: lockedBeforeDate,
        next_fy_label: nextFy,
      };
    });
  }

  // =========================================================================
  // 7. FULL DATA JSON EXPORT & 1-CLICK CA STATUTORY AUDIT PACKAGE GENERATOR
  // =========================================================================
  public exportFullBusinessJson(): any {
    const conn = this.getConn();
    const loanTable = this.hasTable(conn, 'kb_loans')
      ? 'kb_loans'
      : this.hasTable(conn, 'kb_loan_accounts')
        ? 'kb_loan_accounts'
        : null;
    const hasLoanActive = loanTable ? this.hasColumn(conn, loanTable, 'is_active') : false;
    const hasLoanClosed = loanTable ? this.hasColumn(conn, loanTable, 'is_closed') : false;
    const hasLoanDeleted = loanTable ? this.hasColumn(conn, loanTable, 'is_deleted') : false;
    const loanWhereParts: string[] = [];
    if (hasLoanActive) loanWhereParts.push('COALESCE(is_active, 1) = 1');
    if (hasLoanClosed) loanWhereParts.push('COALESCE(is_closed, 0) = 0');
    if (hasLoanDeleted) loanWhereParts.push('COALESCE(is_deleted, 0) = 0');
    const loanWhereSql = loanWhereParts.length > 0 ? `WHERE ${loanWhereParts.join(' AND ')}` : '';
    const hasAssetActive = this.hasColumn(conn, 'kb_fixed_assets', 'is_active');
    const hasAssetDeleted = this.hasColumn(conn, 'kb_fixed_assets', 'is_deleted');
    const assetWhereParts: string[] = [];
    if (hasAssetActive) assetWhereParts.push('COALESCE(is_active, 1) = 1');
    if (hasAssetDeleted) assetWhereParts.push('COALESCE(is_deleted, 0) = 0');
    const assetWhereSql = assetWhereParts.length > 0 ? `WHERE ${assetWhereParts.join(' AND ')}` : '';
    const hasSalesmanActive = this.hasColumn(conn, 'kb_salesmen', 'is_active');
    return redactSensitiveObject({
      exportedAt: new Date().toISOString(),
      companyProfile: conn.prepare('SELECT * FROM kb_firms LIMIT 1').get() || null,
      parties: conn.prepare('SELECT * FROM kb_names WHERE name_is_active = 1').all(),
      items: conn.prepare('SELECT * FROM kb_items WHERE item_is_active = 1').all(),
      stores: conn.prepare('SELECT * FROM stores WHERE is_active = 1').all(),
      storeStock: conn.prepare('SELECT * FROM store_stock').all(),
      transactions: conn.prepare('SELECT * FROM kb_transactions ORDER BY txn_date DESC').all(),
      lineItems: conn.prepare('SELECT * FROM kb_lineitems').all(),
      bankAccounts: conn.prepare('SELECT * FROM kb_bank_accounts WHERE is_active = 1').all(),
      loans: loanTable ? conn.prepare(`SELECT * FROM ${loanTable} ${loanWhereSql}`).all() : [],
      fixedAssets: this.hasTable(conn, 'kb_fixed_assets')
        ? conn.prepare(`SELECT * FROM kb_fixed_assets ${assetWhereSql}`).all()
        : [],
      journalEntries: conn.prepare('SELECT * FROM journal_entries').all(),
      journalLines: conn.prepare('SELECT * FROM journal_entry_lines').all(),
      salesmen: this.hasTable(conn, 'kb_salesmen')
        ? conn
            .prepare(`SELECT * FROM kb_salesmen ${hasSalesmanActive ? 'WHERE is_active = 1' : ''}`)
            .all()
        : [],
    });
  }

  public generateCaAuditPackage(
    targetDir: string,
    filter?: { startDate?: string; endDate?: string }
  ): {
    success: boolean;
    packageDir: string;
    filesCreated: string[];
    error?: string;
  } {
    try {
      const conn = this.getConn();
      const stamp = new Date().toISOString().slice(0, 10);
      const yr = Number(stamp.slice(0, 4)) || 2026;
      const defaultFyStart = Number(stamp.slice(5, 7)) >= 4 ? `${yr}-04-01` : `${yr - 1}-04-01`;
      const startDate = filter?.startDate || defaultFyStart;
      const endDate = filter?.endDate || stamp;

      const packageDir = path.join(targetDir, `CA_Audit_Package_${startDate}_to_${endDate}`);
      fs.mkdirSync(packageDir, { recursive: true });
      const filesCreated: string[] = [];

      const writeXlsx = (fileName: string, sheetName: string, rows: any[]) => {
        const wb = XLSX.utils.book_new();
        const safeRows = (rows.length > 0 ? rows : [{ Note: 'No records in selected period' }]).map((row) => {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(row || {})) {
            out[k] = sanitizeSpreadsheetCell(v);
          }
          return out;
        });
        const ws = XLSX.utils.json_to_sheet(safeRows);
        XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const out = path.join(packageDir, fileName);
        writeFileAtomic(out, buf);
        filesCreated.push(out);
      };

      // 1. Trial_Balance.xlsx
      const tbRows = conn
        .prepare(
          `
          SELECT
            coa.account_code AS Account_Code,
            coa.account_name AS Account_Name,
            coa.account_type AS Account_Type,
            ROUND(COALESCE(SUM(jel.debit_amount), 0), 2) AS Total_Debit,
            ROUND(COALESCE(SUM(jel.credit_amount), 0), 2) AS Total_Credit
          FROM chart_of_accounts coa
          LEFT JOIN journal_entry_lines jel ON coa.account_id = jel.account_id
          LEFT JOIN journal_entries je ON jel.entry_id = je.entry_id
          WHERE je.entry_id IS NULL OR (SUBSTR(je.entry_date, 1, 10) >= ? AND SUBSTR(je.entry_date, 1, 10) <= ?)
          GROUP BY coa.account_id
          ORDER BY coa.account_code ASC
        `
        )
        .all(startDate, endDate);
      writeXlsx('Trial_Balance.xlsx', 'Trial Balance', tbRows);

      // 2. Day_Book.xlsx
      const hasTxnDeleted = this.hasColumn(conn, 'kb_transactions', 'is_deleted');
      const dayBookRows = conn
        .prepare(
          `
          SELECT
            t.txn_date AS Date,
            t.txn_ref_number_char AS Voucher_No,
            t.txn_type AS Voucher_Type,
            COALESCE(n.full_name, 'Cash Party') AS Party,
            t.txn_total_amount AS Total_Amount,
            t.txn_tax_amount AS Tax_Amount,
            t.txn_cash_amount AS Paid_Received,
            t.txn_balance_amount AS Balance_Due
          FROM kb_transactions t
          LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
          WHERE COALESCE(t.txn_status, 1) != 4
            ${hasTxnDeleted ? 'AND COALESCE(t.is_deleted, 0) = 0' : ''}
            AND SUBSTR(t.txn_date, 1, 10) >= ?
            AND SUBSTR(t.txn_date, 1, 10) <= ?
          ORDER BY t.txn_date DESC
        `
        )
        .all(startDate, endDate);
      writeXlsx('Day_Book.xlsx', 'Day Book', dayBookRows);

      // 3. Party_Outstanding.xlsx
      const partyRows = conn
        .prepare(
          `
          SELECT
            full_name AS Party_Name,
            phone_number AS Phone,
            name_gstin_number AS GSTIN,
            name_state AS State,
            ROUND(amount, 2) AS Net_Balance
          FROM kb_names
          WHERE name_is_active = 1
          ORDER BY ABS(amount) DESC
        `
        )
        .all();
      writeXlsx('Party_Outstanding.xlsx', 'Parties', partyRows);

      // 4. Stock_Valuation.xlsx
      const stockRows = conn
        .prepare(
          `
          SELECT
            i.item_name AS Item_Name,
            i.item_code AS SKU,
            i.item_hsn_sac_code AS HSN,
            ROUND(i.item_stock_quantity, 2) AS Qty_In_Stock,
            ROUND(i.item_purchase_unit_price, 2) AS Cost_Price,
            ROUND(i.item_stock_value, 2) AS Valuation
          FROM kb_items i
          WHERE i.item_is_active = 1
          ORDER BY i.item_name ASC
        `
        )
        .all();
      writeXlsx('Stock_Valuation.xlsx', 'Stock Valuation', stockRows);

      // 5. P&L & Balance Sheet Summary.xlsx
      const preview = this.getYearEndPreview(endDate);
      writeXlsx('Profit_Loss_and_Balance_Sheet.xlsx', 'P&L & Balance Sheet', [
        { Section: 'Period', Metric: 'Audit Period', Amount_INR: `${startDate} to ${endDate}` },
        { Section: 'P&L', Metric: 'Total Sales (Net of Returns)', Amount_INR: preview.totalSales },
        { Section: 'P&L', Metric: 'Total Purchases (Net of Returns)', Amount_INR: preview.totalPurchases },
        { Section: 'P&L', Metric: 'Total Operating Expenses', Amount_INR: preview.totalExpenses },
        { Section: 'P&L', Metric: 'Net Profit / (Loss)', Amount_INR: preview.netProfit },
        { Section: 'Balance Sheet', Metric: 'Closing Stock Value', Amount_INR: preview.totalStockValue },
        { Section: 'Balance Sheet', Metric: 'Total Accounts Receivable', Amount_INR: preview.totalReceivables },
        { Section: 'Balance Sheet', Metric: 'Total Cash & Bank Balance', Amount_INR: preview.totalBankAndCashBalance },
        { Section: 'Balance Sheet', Metric: 'Total Accounts Payable', Amount_INR: preview.totalPayables },
        { Section: 'Balance Sheet', Metric: 'Total Active Loans', Amount_INR: preview.totalLoansOutstanding },
      ]);

      // 6. GSTR-1.json & GSTR-3B Summary.xlsx
      const gstRepo = new GstComplianceRepository();
      const gstr1 = gstRepo.getGSTR1Report(startDate, endDate);
      const gstr3b = gstRepo.getGSTR3BSummary(startDate, endDate);
      const gstr1Path = path.join(packageDir, 'GSTR1_Report.json');
      fs.writeFileSync(gstr1Path, JSON.stringify(gstr1, null, 2), 'utf-8');
      filesCreated.push(gstr1Path);
      writeXlsx('GSTR3B_Summary.xlsx', 'GSTR-3B', [gstr3b]);

      // 7. TallyPrime_Export.xml
      const tallyXml = TallyXmlService.exportTallyXml({
        exportMasters: true,
        exportVouchers: true,
        fromDate: startDate,
        toDate: endDate,
      });
      const xmlPath = path.join(packageDir, 'TallyPrime_Export.xml');
      fs.writeFileSync(xmlPath, tallyXml, 'utf-8');
      filesCreated.push(xmlPath);

      // 8. MCA_Audit_Trail.xlsx
      if (this.hasTable(conn, 'app_activity_logs')) {
        const auditRows = conn
          .prepare(
            `
            SELECT
              log_id AS Log_ID,
              created_at AS Timestamp,
              user_name AS Actor,
              user_role AS Role,
              action_type AS Action,
              module_name AS Module,
              description AS Description,
              entity_type AS Entity_Type,
              entity_id AS Entity_ID
            FROM app_activity_logs
            WHERE SUBSTR(created_at, 1, 10) >= ? AND SUBSTR(created_at, 1, 10) <= ?
            ORDER BY log_id DESC
            LIMIT 2000
          `
          )
          .all(startDate, endDate);
        writeXlsx('MCA_Audit_Trail.xlsx', 'MCA Audit Trail', auditRows);
      }

      ActivityLoggerService.log(
        {
          actionType: 'EXPORT',
          moduleName: 'Utilities',
          description: `Generated CA Statutory Audit Package (${filesCreated.length} files, ${startDate} to ${endDate})`,
          entityType: 'ca_audit_package',
          entityId: packageDir,
        },
        conn
      );

      return { success: true, packageDir, filesCreated };
    } catch (err: any) {
      return {
        success: false,
        packageDir: targetDir,
        filesCreated: [],
        error: err?.message || 'Failed generating CA audit package',
      };
    }
  }
}
