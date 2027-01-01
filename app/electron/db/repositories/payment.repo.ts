import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { addMoney, pctOf, roundMoney, subMoney } from '../../../src/utils/money';
import { SQL_ACTIVE_TXN, SQL_TXN_TOTAL } from '../accounting-metrics';
import {
  CreatePaymentInput,
  CreatePaymentSchema,
  CreateExpenseInput,
  CreateExpenseSchema,
  PaymentTransaction,
  ExpenseTransaction,
  ExpenseCategory,
  UnpaidInvoice,
} from '../../../src/types/payment';
import {
  TXN_TYPE_PAYMENT_IN,
  TXN_TYPE_PAYMENT_OUT,
  TXN_TYPE_EXPENSE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_POS_SALE,
  TXN_TYPE_PURCHASE_BILL,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_STATUS_CANCELLED,
} from '../../../src/types/transaction';
import { CHEQUE_STATUS_PENDING } from '../../../src/types/banking';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { logVoucherAudit } from '../audit-log';
import { assertPeriodNotLocked } from '../period-lock';
import { recordTransactionGraphLazy } from './sync-hook';
import { ensureVoucherSequenceCurrent, resolveUniqueVoucherNumber } from './voucher-number';
import { SettingsRepository } from './settings.repo';
import {
  deleteJournalsByTxnId,
  postBalancedJournal,
  resolveStandardCoaId,
} from './ledger-posting';

export class PaymentRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  public getUnpaidInvoicesForParty(partyId: number, direction: 'SALE' | 'PURCHASE' | 'ALL'): UnpaidInvoice[] {
    const conn = this.getConn();
    const typeFilter =
      direction === 'ALL'
        ? `t.txn_type IN (${TXN_TYPE_SALE_INVOICE}, ${TXN_TYPE_POS_SALE}, ${TXN_TYPE_PURCHASE_BILL})`
        : direction === 'SALE'
          ? `t.txn_type IN (${TXN_TYPE_SALE_INVOICE}, ${TXN_TYPE_POS_SALE})`
          : `t.txn_type = ${TXN_TYPE_PURCHASE_BILL}`;

    const query = `
      SELECT 
        t.txn_id,
        t.txn_ref_number_char,
        t.txn_date,
        t.txn_due_date,
        t.txn_type,
        t.txn_total_amount,
        t.txn_balance_amount,
        t.txn_status
      FROM kb_transactions t
      WHERE t.txn_name_id = ?
        AND ${typeFilter}
        AND t.txn_balance_amount > 0.001
        AND t.txn_status IN (${TXN_STATUS_UNPAID}, ${TXN_STATUS_PARTIAL})
        AND COALESCE(t.is_deleted, 0) = 0
      ORDER BY t.txn_date ASC, t.txn_id ASC
    `;

    const rows = conn.prepare(query).all(partyId) as any[];
    return rows.map((r) => ({
      txn_id: r.txn_id,
      txn_ref_number_char: r.txn_ref_number_char || `TXN-${r.txn_id}`,
      txn_date: r.txn_date,
      txn_due_date: r.txn_due_date,
      txn_type: r.txn_type,
      txn_total_amount: Number(r.txn_total_amount || 0),
      txn_balance_amount: Number(r.txn_balance_amount || 0),
      txn_status: Number(r.txn_status || 1),
    }));
  }

  public recordPayment(rawInput: CreatePaymentInput): PaymentTransaction {
    const input = CreatePaymentSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.payment_date);
      assertPeriodNotLocked(conn, input.payment_date, 'record payment');
      // 1. Voucher sequence (self-heals stale kb_prefix after Vyapar import)
      const prefixType = input.txn_type;
      const defaultPrefix = input.txn_type === TXN_TYPE_PAYMENT_IN ? 'RCPT-' : 'PAY-';
      const prefixRow = ensureVoucherSequenceCurrent(conn, prefixType, 1, defaultPrefix);

      const padLen = prefixRow.padLen > 0 ? prefixRow.padLen : 4;
      const candidateRef = `${prefixRow.prefix_val}${String(prefixRow.sequence_num || 1).padStart(padLen, '0')}`;
      const uniquePay = resolveUniqueVoucherNumber(conn, {
        firmId: 1,
        txnType: prefixType,
        candidateRef,
        prefixVal: prefixRow.prefix_val,
        padLength: padLen,
      });
      const refNumber = uniquePay.refNumber;
      if (!uniquePay.collided) {
        conn
          .prepare('UPDATE kb_prefix SET sequence_num = sequence_num + 1 WHERE voucher_type = ?')
          .run(prefixType);
      }

      // 2. Insert payment into kb_transactions
      const desc =
        input.notes ||
        (input.txn_type === TXN_TYPE_PAYMENT_IN
          ? `Receipt ${refNumber} via ${input.payment_mode}`
          : `Payment ${refNumber} via ${input.payment_mode}`);

      const bankAccountId = input.bank_account_id || 1;
      const insTxn = conn
        .prepare(`
          INSERT INTO kb_transactions (
            txn_type, txn_name_id, txn_date, txn_cash_amount, txn_total_amount,
            txn_balance_amount, txn_ref_number_char, txn_status, bank_account_id,
            cheque_number, cheque_date, txn_description, txn_firm_id
          ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 1)
        `)
        .run(
          input.txn_type,
          input.party_id,
          input.payment_date,
          input.total_amount,
          input.total_amount,
          refNumber,
          TXN_STATUS_PAID,
          bankAccountId,
          input.cheque_number || '',
          input.cheque_date || '',
          desc
        );

      const paymentTxnId = Number(insTxn.lastInsertRowid);

      // 3. Bill-by-Bill Allocation
      let allocationsToProcess: Array<{ invoice_txn_id: number; allocated_amount: number }> = [];

      if (input.allocations && input.allocations.length > 0 && !input.auto_allocate_fifo) {
        allocationsToProcess = input.allocations;
      } else if (input.auto_allocate_fifo) {
        const direction = input.txn_type === TXN_TYPE_PAYMENT_IN ? 'SALE' : 'PURCHASE';
        const openInvoices = this.getUnpaidInvoicesForParty(input.party_id, direction);

        let remaining = input.total_amount;
        for (const inv of openInvoices) {
          if (remaining <= 0.001) break;
          const alloc = Math.min(remaining, inv.txn_balance_amount);
          allocationsToProcess.push({
            invoice_txn_id: inv.txn_id,
            allocated_amount: alloc,
          });
          remaining -= alloc;
        }
      }

      // Execute allocations
      const allocatedSummary: Array<{ invoice_txn_id: number; invoice_ref: string; allocated_amount: number }> = [];
      for (const alloc of allocationsToProcess) {
        if (alloc.allocated_amount <= 0) continue;

        const inv = conn
          .prepare(`
            SELECT txn_id, txn_ref_number_char, txn_balance_amount, txn_cash_amount, txn_total_amount
            FROM kb_transactions WHERE txn_id = ?
          `)
          .get(alloc.invoice_txn_id) as any;

        if (inv) {
          const currentBal = Number(inv.txn_balance_amount || 0);
          const newBal = Math.max(0, currentBal - alloc.allocated_amount);
          const newStatus = newBal <= 0.001 ? TXN_STATUS_PAID : TXN_STATUS_PARTIAL;

          // Keep inv.txn_cash_amount strictly equal to billing-time cash/bank paid!
          // The Payment-In/Out voucher itself posts the settlement cash/bank flow once.
          conn
            .prepare(`
              UPDATE kb_transactions 
              SET txn_balance_amount = ?, txn_status = ? 
              WHERE txn_id = ?
            `)
            .run(newBal, newStatus, inv.txn_id);

          conn
            .prepare(`
              INSERT INTO kb_linked_transactions (
                source_txn_id, target_txn_id, linked_amount, 
                payment_txn_id, invoice_txn_id, allocated_amount
              ) VALUES (?, ?, ?, ?, ?, ?)
            `)
            .run(paymentTxnId, inv.txn_id, alloc.allocated_amount, paymentTxnId, inv.txn_id, alloc.allocated_amount);

          allocatedSummary.push({
            invoice_txn_id: inv.txn_id,
            invoice_ref: inv.txn_ref_number_char || `INV-${inv.txn_id}`,
            allocated_amount: alloc.allocated_amount,
          });
        }
      }

      // 4. Update Party Balance (kb_names.amount)
      // Convention: + = Customer Receivable, - = Supplier Payable
      if (input.txn_type === TXN_TYPE_PAYMENT_IN) {
        // Customer paid -> reduces receivable
        conn.prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?').run(input.total_amount, input.party_id);
      } else {
        // We paid supplier -> reduces payable (amount moves closer to 0)
        conn.prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?').run(input.total_amount, input.party_id);
      }

      // 5. Account or Cheque Register Update
      if (input.payment_mode === 'CHEQUE') {
        conn
          .prepare(`
            INSERT INTO kb_cheque_register (
              txn_id, party_id, cheque_number, cheque_date, bank_name,
              direction, amount, status, target_bank_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            paymentTxnId,
            input.party_id,
            input.cheque_number || 'CHQ-UNKNOWN',
            input.cheque_date || input.payment_date,
            input.cheque_bank_name || '',
            input.txn_type === TXN_TYPE_PAYMENT_IN ? 'INWARD' : 'OUTWARD',
            input.total_amount,
            CHEQUE_STATUS_PENDING,
            bankAccountId
          );
      } else {
        // Cash, Bank Transfer, or UPI -> Adjust bank account balance immediately
        if (input.txn_type === TXN_TYPE_PAYMENT_IN) {
          conn
            .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
            .run(input.total_amount, bankAccountId);
        } else {
          conn
            .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
            .run(input.total_amount, bankAccountId);
        }
      }

      // 6. Double-Entry Posting (Cheques post to 1015 Cheques in Hand until cleared)
      const settleCoaId =
        input.payment_mode === 'CHEQUE'
          ? resolveStandardCoaId(conn, '1015')
          : resolveStandardCoaId(conn, bankAccountId === 1 ? '1010' : '1020');
      const arId = resolveStandardCoaId(conn, '1030');
      const apId = resolveStandardCoaId(conn, '2010');

      const lines =
        input.txn_type === TXN_TYPE_PAYMENT_IN
          ? [
              { accountId: settleCoaId, debitAmount: input.total_amount, narration: `Received via ${input.payment_mode}` },
              { accountId: arId, creditAmount: input.total_amount, narration: 'Settled Accounts Receivable' },
            ]
          : [
              { accountId: apId, debitAmount: input.total_amount, narration: 'Settled Accounts Payable' },
              { accountId: settleCoaId, creditAmount: input.total_amount, narration: `Paid via ${input.payment_mode}` },
            ];

      postBalancedJournal(conn, {
        entryNumber: `JV-${refNumber}`,
        entryDate: input.payment_date,
        referenceNumber: refNumber,
        txnId: paymentTxnId,
        voucherType: input.txn_type === TXN_TYPE_PAYMENT_IN ? 'RCPT' : 'PYMT',
        notes: desc,
        lines,
      });

      // Fetch party info for return
      const party = conn.prepare('SELECT full_name, phone_number FROM kb_names WHERE name_id = ?').get(input.party_id) as any;
      const bank = conn.prepare('SELECT account_name FROM kb_bank_accounts WHERE account_id = ?').get(bankAccountId) as any;

      recordTransactionGraphLazy(paymentTxnId, conn, false);
      ActivityLoggerService.log(
        {
          actionType: 'CREATE',
          moduleName: input.txn_type === TXN_TYPE_PAYMENT_IN ? 'Sale' : 'Purchase',
          description: `Recorded ${input.txn_type === TXN_TYPE_PAYMENT_IN ? 'Payment-In' : 'Payment-Out'} ${refNumber} (Party: ${party?.full_name || 'Party'}, Amount: ₹${Number(input.total_amount || 0).toFixed(2)})`,
          entityType: 'payment',
          entityId: refNumber,
        },
        conn
      );

      logVoucherAudit(conn, {
        entityType: 'PAYMENT',
        entityId: paymentTxnId,
        refNumber,
        action: 'CREATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        after: { txn_type: input.txn_type, txn_date: input.payment_date, amount: input.total_amount, party: party?.full_name },
      });

      return {
        txn_id: paymentTxnId,
        txn_ref_number_char: refNumber,
        txn_type: input.txn_type,
        txn_date: input.payment_date,
        party_id: input.party_id,
        party_name: party?.full_name || 'Party',
        party_phone: party?.phone_number || '',
        total_amount: input.total_amount,
        payment_mode: input.payment_mode,
        bank_account_id: bankAccountId,
        bank_account_name: bank?.account_name || 'Cash-in-Hand',
        cheque_number: input.cheque_number,
        cheque_date: input.cheque_date,
        reference_number: input.reference_number,
        notes: input.notes,
        allocated_invoices: allocatedSummary,
      };
    });
  }

  public linkPaymentToBills(
    paymentTxnId: number,
    allocations: Array<{ invoice_txn_id: number; allocated_amount: number }>
  ): PaymentTransaction {
    const conn = this.getConn();

    return conn.transaction(() => {
      const payment = conn
        .prepare('SELECT * FROM kb_transactions WHERE txn_id = ? AND txn_type IN (?, ?) AND txn_status != ?')
        .get(paymentTxnId, TXN_TYPE_PAYMENT_IN, TXN_TYPE_PAYMENT_OUT, TXN_STATUS_CANCELLED) as any;

      if (!payment) {
        throw new Error('Payment voucher not found or cancelled');
      }

      const existingRow = conn
        .prepare('SELECT COALESCE(SUM(allocated_amount), 0) as linked_sum FROM kb_linked_transactions WHERE payment_txn_id = ?')
        .get(paymentTxnId) as any;

      const totalPayment = Number(payment.txn_total_amount || payment.txn_cash_amount || 0);
      const alreadyLinked = Number(existingRow?.linked_sum || 0);
      const remainingOnPayment = Math.max(0, totalPayment - alreadyLinked);

      const requestedTotal = allocations.reduce((s, a) => s + Math.max(0, Number(a.allocated_amount || 0)), 0);
      if (requestedTotal <= 0.001) {
        throw new Error('Please select at least one bill with an amount greater than zero.');
      }
      if (requestedTotal > remainingOnPayment + 0.01) {
        throw new Error(
          `Allocated amount (₹${requestedTotal.toFixed(2)}) exceeds remaining unlinked payment balance (₹${remainingOnPayment.toFixed(2)}).`
        );
      }

      for (const alloc of allocations) {
        const allocAmt = Math.max(0, Number(alloc.allocated_amount || 0));
        if (allocAmt <= 0.001) continue;

        const inv = conn
          .prepare('SELECT txn_id, txn_balance_amount, txn_cash_amount, txn_total_amount FROM kb_transactions WHERE txn_id = ?')
          .get(alloc.invoice_txn_id) as any;

        if (!inv) continue;

        const currentBal = Number(inv.txn_balance_amount || 0);
        const appliedAmt = Math.min(allocAmt, currentBal > 0 ? currentBal : allocAmt);

        const newBal = Math.max(0, currentBal - appliedAmt);
        const newStatus = newBal <= 0.001 ? TXN_STATUS_PAID : TXN_STATUS_PARTIAL;

        // Keep inv.txn_cash_amount strictly equal to billing-time cash/bank paid!
        conn
          .prepare('UPDATE kb_transactions SET txn_balance_amount = ?, txn_status = ? WHERE txn_id = ?')
          .run(newBal, newStatus, inv.txn_id);

        const existingLink = conn
          .prepare('SELECT link_id, allocated_amount FROM kb_linked_transactions WHERE payment_txn_id = ? AND invoice_txn_id = ?')
          .get(paymentTxnId, inv.txn_id) as any;

        if (existingLink) {
          const nextAlloc = Number(existingLink.allocated_amount || 0) + appliedAmt;
          conn
            .prepare('UPDATE kb_linked_transactions SET allocated_amount = ?, linked_amount = ? WHERE link_id = ?')
            .run(nextAlloc, nextAlloc, existingLink.link_id);
        } else {
          conn
            .prepare(`
              INSERT INTO kb_linked_transactions (
                source_txn_id, target_txn_id, linked_amount,
                payment_txn_id, invoice_txn_id, allocated_amount
              ) VALUES (?, ?, ?, ?, ?, ?)
            `)
            .run(paymentTxnId, inv.txn_id, appliedAmt, paymentTxnId, inv.txn_id, appliedAmt);
        }
      }

      const updated = this.listPayments({ txn_type: payment.txn_type, party_id: payment.txn_name_id }).find(
        (p) => p.txn_id === paymentTxnId
      );
      if (!updated) {
        throw new Error('Failed to reload linked payment voucher');
      }
      return updated;
    });
  }

  private rollbackPaymentEffects(txnId: number): any {
    const conn = this.getConn();
    const p = conn
      .prepare('SELECT * FROM kb_transactions WHERE txn_id = ? AND txn_type IN (?, ?, ?)')
      .get(txnId, TXN_TYPE_PAYMENT_IN, TXN_TYPE_PAYMENT_OUT, TXN_TYPE_EXPENSE) as any;
    if (!p || p.txn_status === TXN_STATUS_CANCELLED) {
      return null;
    }

    new SettingsRepository(conn).assertDateNotLocked(p.txn_date);

    const totalAmt = Number(p.txn_total_amount || p.txn_cash_amount || 0);
    const partyId = p.txn_name_id;
    const bankAccountId = p.bank_account_id || 1;

    if (p.txn_type === TXN_TYPE_EXPENSE) {
      conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?').run(totalAmt, bankAccountId);
      deleteJournalsByTxnId(conn, txnId);
      return p;
    }

    // 1. Rollback linked invoices (bidirectional lookup, deduplicated by link_id).
    // NEVER subtract allocated_amount from inv.txn_cash_amount (billing-time cash paid is separate!).
    const ltCols = conn.prepare('PRAGMA table_info(kb_linked_transactions)').all() as any[];
    const hasPayCol = ltCols.some((c) => c.name === 'payment_txn_id');
    const links = conn
      .prepare(
        hasPayCol
          ? `SELECT link_id, source_txn_id, target_txn_id, payment_txn_id, invoice_txn_id,
                    COALESCE(NULLIF(allocated_amount, 0), linked_amount, 0) AS alloc_amt
             FROM kb_linked_transactions
             WHERE payment_txn_id = ? OR source_txn_id = ? OR target_txn_id = ?`
          : `SELECT link_id, source_txn_id, target_txn_id, linked_amount AS alloc_amt
             FROM kb_linked_transactions
             WHERE source_txn_id = ? OR target_txn_id = ?`
      )
      .all(...(hasPayCol ? [txnId, txnId, txnId] : [txnId, txnId])) as any[];

    const seenLinkIds = new Set<number>();
    const linkIdsToDelete: number[] = [];
    for (const l of links) {
      const lid = Number(l.link_id || 0);
      if (lid > 0) {
        if (seenLinkIds.has(lid)) continue;
        seenLinkIds.add(lid);
        linkIdsToDelete.push(lid);
      }
      const invId =
        hasPayCol && l.invoice_txn_id && Number(l.invoice_txn_id) !== txnId
          ? Number(l.invoice_txn_id)
          : Number(l.source_txn_id) === txnId
            ? Number(l.target_txn_id)
            : Number(l.source_txn_id);
      const allocAmt = Number(l.alloc_amt || 0);
      if (!invId || allocAmt <= 0) continue;

      const inv = conn
        .prepare('SELECT txn_balance_amount, txn_cash_amount, txn_total_amount FROM kb_transactions WHERE txn_id = ?')
        .get(invId) as any;

      if (inv) {
        const total = Number(inv.txn_total_amount || 0);
        const restoredBal = Math.max(0, Math.min(total, Number(inv.txn_balance_amount || 0) + allocAmt));
        const restoredStatus =
          restoredBal <= 0.001
            ? TXN_STATUS_PAID
            : restoredBal >= total - 0.01
              ? TXN_STATUS_UNPAID
              : TXN_STATUS_PARTIAL;

        conn
          .prepare('UPDATE kb_transactions SET txn_balance_amount = ?, txn_status = ? WHERE txn_id = ?')
          .run(restoredBal, restoredStatus, invId);
      }
    }

    if (linkIdsToDelete.length > 0) {
      const placeholders = linkIdsToDelete.map(() => '?').join(',');
      conn.prepare(`DELETE FROM kb_linked_transactions WHERE link_id IN (${placeholders})`).run(...linkIdsToDelete);
    } else if (hasPayCol) {
      conn.prepare('DELETE FROM kb_linked_transactions WHERE payment_txn_id = ? OR source_txn_id = ? OR target_txn_id = ?').run(txnId, txnId, txnId);
    } else {
      conn.prepare('DELETE FROM kb_linked_transactions WHERE source_txn_id = ? OR target_txn_id = ?').run(txnId, txnId);
    }

    // 2. Rollback party balance
    if (partyId) {
      if (p.txn_type === TXN_TYPE_PAYMENT_IN) {
        conn.prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?').run(totalAmt, partyId);
      } else {
        conn.prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?').run(totalAmt, partyId);
      }
    }

    // 3. Rollback bank / cash balance (if not an uncleared cheque)
    const cheque = conn.prepare('SELECT status FROM kb_cheque_register WHERE txn_id = ?').get(txnId) as any;
    if (!cheque || cheque.status === 3) {
      if (p.txn_type === TXN_TYPE_PAYMENT_IN) {
        conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?').run(totalAmt, bankAccountId);
      } else {
        conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?').run(totalAmt, bankAccountId);
      }
    }

    conn.prepare('DELETE FROM kb_cheque_register WHERE txn_id = ?').run(txnId);

    deleteJournalsByTxnId(conn, txnId);

    return p;
  }

  public updatePayment(txnId: number, rawInput: CreatePaymentInput): PaymentTransaction {
    const input = CreatePaymentSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.payment_date);
      assertPeriodNotLocked(conn, input.payment_date, 'update payment');
      const existing = this.rollbackPaymentEffects(txnId);
      if (!existing) {
        throw new Error('Payment voucher not found or cancelled');
      }
      assertPeriodNotLocked(conn, existing.txn_date, 'edit payment');

      const refNumber = existing.txn_ref_number_char || `PAY-${txnId}`;
      const desc =
        input.notes ||
        (input.txn_type === TXN_TYPE_PAYMENT_IN
          ? `Receipt ${refNumber} via ${input.payment_mode}`
          : `Payment ${refNumber} via ${input.payment_mode}`);
      const bankAccountId = input.bank_account_id || 1;

      conn
        .prepare(`
          UPDATE kb_transactions SET
            txn_name_id = ?, txn_date = ?, txn_cash_amount = ?, txn_total_amount = ?,
            bank_account_id = ?, cheque_number = ?, cheque_date = ?, txn_description = ?,
            txn_date_modified = CURRENT_TIMESTAMP
          WHERE txn_id = ?
        `)
        .run(
          input.party_id,
          input.payment_date,
          input.total_amount,
          input.total_amount,
          bankAccountId,
          input.cheque_number || '',
          input.cheque_date || '',
          desc,
          txnId
        );

      let allocationsToProcess: Array<{ invoice_txn_id: number; allocated_amount: number }> = [];
      if (input.allocations && input.allocations.length > 0 && !input.auto_allocate_fifo) {
        allocationsToProcess = input.allocations;
      } else if (input.auto_allocate_fifo) {
        const direction = input.txn_type === TXN_TYPE_PAYMENT_IN ? 'SALE' : 'PURCHASE';
        const openInvoices = this.getUnpaidInvoicesForParty(input.party_id, direction);
        let remaining = input.total_amount;
        for (const inv of openInvoices) {
          if (remaining <= 0.001) break;
          const alloc = Math.min(remaining, inv.txn_balance_amount);
          allocationsToProcess.push({ invoice_txn_id: inv.txn_id, allocated_amount: alloc });
          remaining -= alloc;
        }
      }

      for (const alloc of allocationsToProcess) {
        if (alloc.allocated_amount <= 0) continue;
        const inv = conn
          .prepare('SELECT txn_id, txn_balance_amount, txn_cash_amount FROM kb_transactions WHERE txn_id = ?')
          .get(alloc.invoice_txn_id) as any;
        if (inv) {
          const newBal = Math.max(0, Number(inv.txn_balance_amount || 0) - alloc.allocated_amount);
          const newStatus = newBal <= 0.001 ? TXN_STATUS_PAID : TXN_STATUS_PARTIAL;
          // Keep inv.txn_cash_amount strictly equal to billing-time cash/bank paid!
          conn
            .prepare('UPDATE kb_transactions SET txn_balance_amount = ?, txn_status = ? WHERE txn_id = ?')
            .run(newBal, newStatus, inv.txn_id);
          conn
            .prepare(`
              INSERT INTO kb_linked_transactions (
                source_txn_id, target_txn_id, linked_amount,
                payment_txn_id, invoice_txn_id, allocated_amount
              ) VALUES (?, ?, ?, ?, ?, ?)
            `)
            .run(txnId, inv.txn_id, alloc.allocated_amount, txnId, inv.txn_id, alloc.allocated_amount);
        }
      }

      if (input.txn_type === TXN_TYPE_PAYMENT_IN) {
        conn.prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?').run(input.total_amount, input.party_id);
      } else {
        conn.prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?').run(input.total_amount, input.party_id);
      }

      if (input.payment_mode === 'CHEQUE') {
        conn
          .prepare(`
            INSERT INTO kb_cheque_register (
              txn_id, party_id, cheque_number, cheque_date, bank_name,
              direction, amount, status, target_bank_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            txnId,
            input.party_id,
            input.cheque_number || 'CHQ-UNKNOWN',
            input.cheque_date || input.payment_date,
            input.cheque_bank_name || '',
            input.txn_type === TXN_TYPE_PAYMENT_IN ? 'INWARD' : 'OUTWARD',
            input.total_amount,
            CHEQUE_STATUS_PENDING,
            bankAccountId
          );
      } else if (input.txn_type === TXN_TYPE_PAYMENT_IN) {
        conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?').run(input.total_amount, bankAccountId);
      } else {
        conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?').run(input.total_amount, bankAccountId);
      }

      const jvRes = conn
        .prepare('INSERT INTO journal_entries (entry_number, entry_date, reference_number, txn_id, notes) VALUES (?, ?, ?, ?, ?)')
        .run(`JV-${refNumber}`, input.payment_date, refNumber, txnId, desc);
      const jvId = Number(jvRes.lastInsertRowid);
      const bankOrCashAccountId = bankAccountId === 1 ? 1 : 2;
      if (input.txn_type === TXN_TYPE_PAYMENT_IN) {
        conn.prepare('INSERT INTO journal_entry_lines (entry_id, account_id, debit_amount, credit_amount, narration) VALUES (?, ?, ?, 0, ?)').run(jvId, bankOrCashAccountId, input.total_amount, `Received in ${input.payment_mode}`);
        conn.prepare('INSERT INTO journal_entry_lines (entry_id, account_id, debit_amount, credit_amount, narration) VALUES (?, ?, 0, ?, ?)').run(jvId, 3, input.total_amount, 'Settled Accounts Receivable');
      } else {
        conn.prepare('INSERT INTO journal_entry_lines (entry_id, account_id, debit_amount, credit_amount, narration) VALUES (?, ?, ?, 0, ?)').run(jvId, 6, input.total_amount, 'Settled Accounts Payable');
        conn.prepare('INSERT INTO journal_entry_lines (entry_id, account_id, debit_amount, credit_amount, narration) VALUES (?, ?, 0, ?, ?)').run(jvId, bankOrCashAccountId, input.total_amount, `Paid via ${input.payment_mode}`);
      }

      const updated = this.listPayments({ txn_type: input.txn_type, party_id: input.party_id }).find((x) => x.txn_id === txnId);
      if (!updated) throw new Error('Failed to reload updated payment voucher');
      recordTransactionGraphLazy(txnId, conn, false);
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: input.txn_type === TXN_TYPE_PAYMENT_IN ? 'Sale' : 'Purchase',
          description: `Updated payment voucher ${updated.txn_ref_number_char} (Party: ${updated.party_name}, Amount: ₹${Number(updated.total_amount || 0).toFixed(2)})`,
          entityType: 'payment',
          entityId: updated.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'PAYMENT',
        entityId: txnId,
        refNumber: updated.txn_ref_number_char,
        action: 'UPDATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: existing.txn_date, amount: existing.txn_total_amount },
        after: { txn_date: updated.txn_date, amount: updated.total_amount, party: updated.party_name },
      });
      return updated;
    });
  }

  public deletePayment(txnId: number): boolean {
    const conn = this.getConn();

    return conn.transaction(() => {
      const p = this.rollbackPaymentEffects(txnId);
      if (!p) {
        return false;
      }
      assertPeriodNotLocked(conn, p.txn_date, 'delete payment');

      // 5. Mark payment transaction as cancelled
      conn
        .prepare("UPDATE kb_transactions SET txn_status = ?, txn_description = COALESCE(txn_description, '') || ' [CANCELLED]' WHERE txn_id = ?")
        .run(TXN_STATUS_CANCELLED, txnId);

      recordTransactionGraphLazy(txnId, conn, true);
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: p.txn_type === TXN_TYPE_PAYMENT_IN ? 'Sale' : 'Purchase',
          description: `Deleted payment/expense voucher ${p.txn_ref_number_char || `#${txnId}`} (Amount: ₹${Number(p.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'payment',
          entityId: p.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'PAYMENT',
        entityId: txnId,
        refNumber: p.txn_ref_number_char,
        action: 'DELETE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: p.txn_date, amount: p.txn_total_amount },
      });
      return true;
    });
  }

  public recordExpense(rawInput: CreateExpenseInput): ExpenseTransaction {
    const input = CreateExpenseSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.expense_date);
      assertPeriodNotLocked(conn, input.expense_date, 'record expense');
      // 1. Voucher sequence for EXP-
      let prefixRow = conn
        .prepare('SELECT prefix_val, sequence_num FROM kb_prefix WHERE voucher_type = 7')
        .get() as any;

      if (!prefixRow) {
        conn.prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (7, ?, 1)').run('EXP-');
        prefixRow = { prefix_val: 'EXP-', sequence_num: 1 };
      }

      const candidateExpRef = `${prefixRow.prefix_val}${String(prefixRow.sequence_num || 1).padStart(4, '0')}`;
      const uniqueExp = resolveUniqueVoucherNumber(conn, {
        firmId: 1,
        txnType: 7,
        candidateRef: candidateExpRef,
        prefixVal: prefixRow.prefix_val,
        padLength: 4,
      });
      const refNumber = uniqueExp.refNumber;
      if (!uniqueExp.collided) {
        conn.prepare('UPDATE kb_prefix SET sequence_num = sequence_num + 1 WHERE voucher_type = 7').run();
      }

      // 2. Tax calculations if applicable
      const taxRate = input.tax_rate || 0;
      let taxableAmount = input.amount;
      let taxAmount = 0;

      if (taxRate > 0) {
        if (input.is_tax_inclusive) {
          taxableAmount = roundMoney(input.amount / (1 + taxRate / 100));
          taxAmount = subMoney(input.amount, taxableAmount);
        } else {
          taxableAmount = roundMoney(input.amount);
          taxAmount = pctOf(input.amount, taxRate);
        }
      }

      const totalExpenseAmount = addMoney(taxableAmount, taxAmount);
      const bankAccountId = input.bank_account_id || 1;

      // 3. Insert into kb_transactions
      const desc = input.notes || `Expense ${refNumber} - ${input.vendor_name || 'Direct'}`;
      const insTxn = conn
        .prepare(`
          INSERT INTO kb_transactions (
            txn_type, txn_date, txn_cash_amount, txn_total_amount, txn_tax_amount, txn_balance_amount,
            txn_ref_number_char, txn_status, bank_account_id, expense_category_id,
            txn_description, txn_firm_id
          ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1)
        `)
        .run(
          TXN_TYPE_EXPENSE,
          input.expense_date,
          totalExpenseAmount,
          totalExpenseAmount,
          taxAmount,
          refNumber,
          TXN_STATUS_PAID,
          bankAccountId,
          input.category_id,
          desc
        );

      const txnId = Number(insTxn.lastInsertRowid);

      // 4. Deduct from Cash / Bank
      conn
        .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
        .run(totalExpenseAmount, bankAccountId);

      // 5. Double-Entry Posting
      const expCoaId = resolveStandardCoaId(conn, '5020');
      const itcCoaId = resolveStandardCoaId(conn, '1050');
      const bankOrCashAccId = resolveStandardCoaId(conn, bankAccountId === 1 ? '1010' : '1020');

      postBalancedJournal(conn, {
        entryNumber: `JV-${refNumber}`,
        entryDate: input.expense_date,
        referenceNumber: refNumber,
        txnId,
        voucherType: 'PYMT',
        notes: desc,
        lines: [
          { accountId: expCoaId, debitAmount: taxableAmount, narration: 'Operating Expense' },
          ...(taxAmount > 0 ? [{ accountId: itcCoaId, debitAmount: taxAmount, narration: 'Input GST on Expense' }] : []),
          { accountId: bankOrCashAccId, creditAmount: totalExpenseAmount, narration: `Payment via ${input.payment_mode}` },
        ],
      });

      const cat = conn.prepare('SELECT category_name FROM kb_expense_categories WHERE category_id = ?').get(input.category_id) as any;
      const bank = conn.prepare('SELECT account_name FROM kb_bank_accounts WHERE account_id = ?').get(bankAccountId) as any;

      recordTransactionGraphLazy(txnId, conn, false);
      ActivityLoggerService.log(
        {
          actionType: 'CREATE',
          moduleName: 'Purchase',
          description: `Recorded Expense ${refNumber} (${cat?.category_name || 'General'}, Amount: ₹${Number(totalExpenseAmount || 0).toFixed(2)})`,
          entityType: 'expense',
          entityId: refNumber,
        },
        conn
      );

      logVoucherAudit(conn, {
        entityType: 'EXPENSE',
        entityId: txnId,
        refNumber,
        action: 'CREATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        after: { txn_date: input.expense_date, amount: totalExpenseAmount, category: cat?.category_name },
      });

      return {
        txn_id: txnId,
        txn_ref_number_char: refNumber,
        txn_date: input.expense_date,
        category_id: input.category_id,
        category_name: cat?.category_name || 'General Expense',
        amount: totalExpenseAmount,
        taxable_amount: taxableAmount,
        tax_amount: taxAmount,
        tax_rate: taxRate,
        payment_mode: input.payment_mode,
        bank_account_id: bankAccountId,
        bank_account_name: bank?.account_name || 'Cash-in-Hand',
        vendor_name: input.vendor_name,
        vendor_gstin: input.vendor_gstin,
        reference_number: input.reference_number,
        notes: input.notes,
      };
    });
  }

  public updateExpense(txnId: number, rawInput: CreateExpenseInput): ExpenseTransaction {
    const input = CreateExpenseSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const settingsRepo = new SettingsRepository(conn);
      settingsRepo.assertDateNotLocked(input.expense_date);
      assertPeriodNotLocked(conn, input.expense_date, 'update expense');
      const existing = conn
        .prepare('SELECT * FROM kb_transactions WHERE txn_id = ? AND txn_type = ? AND txn_status != ?')
        .get(txnId, TXN_TYPE_EXPENSE, TXN_STATUS_CANCELLED) as any;
      if (existing?.txn_date) {
        assertPeriodNotLocked(conn, existing.txn_date, 'edit expense');
      }
      if (!existing) {
        throw new Error('Expense transaction not found or cancelled.');
      }
      settingsRepo.assertDateNotLocked(existing.txn_date);

      const oldAmount = Number(existing.txn_total_amount || existing.txn_cash_amount || 0);
      const oldBankId = existing.bank_account_id || 1;
      conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?').run(oldAmount, oldBankId);

      deleteJournalsByTxnId(conn, txnId);

      const taxRate = input.tax_rate || 0;
      let taxableAmount = input.amount;
      let taxAmount = 0;
      if (taxRate > 0) {
        if (input.is_tax_inclusive) {
          taxableAmount = roundMoney(input.amount / (1 + taxRate / 100));
          taxAmount = subMoney(input.amount, taxableAmount);
        } else {
          taxAmount = pctOf(input.amount, taxRate);
        }
      }

      const totalExpenseAmount = addMoney(taxableAmount, taxAmount);
      const bankAccountId = input.bank_account_id || 1;
      const refNumber = existing.txn_ref_number_char || `EXP-${txnId}`;
      const desc = input.notes || `Expense ${refNumber} - ${input.vendor_name || 'Direct'}`;

      conn
        .prepare(`
          UPDATE kb_transactions SET
            txn_date = ?, txn_cash_amount = ?, txn_total_amount = ?, txn_tax_amount = ?,
            bank_account_id = ?, expense_category_id = ?, txn_description = ?,
            txn_date_modified = CURRENT_TIMESTAMP
          WHERE txn_id = ?
        `)
        .run(
          input.expense_date,
          totalExpenseAmount,
          totalExpenseAmount,
          taxAmount,
          bankAccountId,
          input.category_id,
          desc,
          txnId
        );

      conn.prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?').run(totalExpenseAmount, bankAccountId);

      const expCoaId = resolveStandardCoaId(conn, '5020');
      const itcCoaId = resolveStandardCoaId(conn, '1050');
      const bankOrCashAccId = resolveStandardCoaId(conn, bankAccountId === 1 ? '1010' : '1020');

      postBalancedJournal(conn, {
        entryNumber: `JV-${refNumber}`,
        entryDate: input.expense_date,
        referenceNumber: refNumber,
        txnId,
        voucherType: 'PYMT',
        notes: desc,
        lines: [
          { accountId: expCoaId, debitAmount: taxableAmount, narration: 'Operating Expense' },
          ...(taxAmount > 0 ? [{ accountId: itcCoaId, debitAmount: taxAmount, narration: 'Input GST on Expense' }] : []),
          { accountId: bankOrCashAccId, creditAmount: totalExpenseAmount, narration: `Payment via ${input.payment_mode}` },
        ],
      });

      const cat = conn.prepare('SELECT category_name FROM kb_expense_categories WHERE category_id = ?').get(input.category_id) as any;
      const bank = conn.prepare('SELECT account_name FROM kb_bank_accounts WHERE account_id = ?').get(bankAccountId) as any;

      recordTransactionGraphLazy(txnId, conn, false);
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Purchase',
          description: `Updated Expense ${refNumber} (${cat?.category_name || 'General'}, Amount: ₹${Number(totalExpenseAmount || 0).toFixed(2)})`,
          entityType: 'expense',
          entityId: refNumber,
        },
        conn
      );

      logVoucherAudit(conn, {
        entityType: 'EXPENSE',
        entityId: txnId,
        refNumber,
        action: 'UPDATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: existing.txn_date, amount: existing.txn_total_amount },
        after: { txn_date: input.expense_date, amount: totalExpenseAmount, category: cat?.category_name },
      });

      return {
        txn_id: txnId,
        txn_ref_number_char: refNumber,
        txn_date: input.expense_date,
        category_id: input.category_id,
        category_name: cat?.category_name || 'General Expense',
        amount: totalExpenseAmount,
        taxable_amount: taxableAmount,
        tax_amount: taxAmount,
        tax_rate: taxRate,
        payment_mode: input.payment_mode,
        bank_account_id: bankAccountId,
        bank_account_name: bank?.account_name || 'Cash-in-Hand',
        vendor_name: input.vendor_name,
        vendor_gstin: input.vendor_gstin,
        reference_number: input.reference_number,
        notes: input.notes,
      };
    });
  }

  /**
   * Full-period SQL summary KPIs for Payment-In (3), Payment-Out (4), or Expenses (7).
   * ZERO LIMIT cap — always computes across 100% of matching rows plus bidirectional kb_linked_transactions.
   */
  public getPaymentSummaryStats(
    txnType: 3 | 4 | 7,
    filter?: {
      start_date?: string;
      end_date?: string;
      party_id?: number;
      search?: string;
      category_name?: string;
    }
  ): {
    totalCount: number;
    totalAmount: number;
    todayAmount: number;
    linkedToBillsAmount: number;
    unlinkedAmount: number;
    directAmount?: number;
    indirectAmount?: number;
  } {
    const conn = this.getConn();
    const where: string[] = [`t.txn_type = ?`, SQL_ACTIVE_TXN('t')];
    const params: any[] = [txnType];
    if (filter?.start_date) {
      where.push('SUBSTR(t.txn_date, 1, 10) >= ?');
      params.push(filter.start_date);
    }
    if (filter?.end_date) {
      where.push('SUBSTR(t.txn_date, 1, 10) <= ?');
      params.push(filter.end_date);
    }
    if (filter?.party_id) {
      where.push('t.txn_name_id = ?');
      params.push(filter.party_id);
    }
    if (txnType === 7 && filter?.category_name && filter.category_name !== 'ALL') {
      where.push('c.category_name = ?');
      params.push(filter.category_name);
    }
    if (filter?.search && filter.search.trim()) {
      const s = `%${filter.search.trim()}%`;
      if (txnType === 7) {
        where.push(
          `(t.txn_ref_number_char LIKE ? OR COALESCE(c.category_name, '') LIKE ? OR COALESCE(t.txn_description, '') LIKE ?)`
        );
        params.push(s, s, s);
      } else {
        where.push(
          `(t.txn_ref_number_char LIKE ? OR EXISTS (SELECT 1 FROM kb_names n WHERE n.name_id = t.txn_name_id AND n.full_name LIKE ?))`
        );
        params.push(s, s);
      }
    }

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const totalExpr = SQL_TXN_TOTAL('t');

    if (txnType === 7) {
      const isDirectExpr = `((LOWER(COALESCE(c.category_name, '')) LIKE '%freight%' OR LOWER(COALESCE(c.category_name, '')) LIKE '%packing%' OR LOWER(COALESCE(c.category_name, '')) LIKE '%wages%' OR LOWER(COALESCE(c.category_name, '')) LIKE '%factory%' OR LOWER(COALESCE(c.category_name, '')) LIKE '%manufacturing%' OR LOWER(COALESCE(c.category_name, '')) LIKE '%direct%') AND LOWER(COALESCE(c.category_name, '')) NOT LIKE '%indirect%')`;
      const expRow = conn
        .prepare(`
          SELECT COUNT(t.txn_id) AS total_count,
                 COALESCE(SUM(${totalExpr}), 0) AS total_amount,
                 COALESCE(SUM(CASE WHEN SUBSTR(t.txn_date, 1, 10) = ? THEN ${totalExpr} ELSE 0 END), 0) AS today_amount,
                 COALESCE(SUM(CASE WHEN ${isDirectExpr} THEN ${totalExpr} ELSE 0 END), 0) AS direct_amount,
                 COALESCE(SUM(CASE WHEN NOT ${isDirectExpr} THEN ${totalExpr} ELSE 0 END), 0) AS indirect_amount
          FROM kb_transactions t
          LEFT JOIN kb_expense_categories c ON t.expense_category_id = c.category_id
          WHERE ${where.join(' AND ')}
        `)
        .get(todayStr, ...params) as any;
      const totalAmount = roundMoney(expRow?.total_amount || 0);
      return {
        totalCount: Number(expRow?.total_count || 0),
        totalAmount,
        todayAmount: roundMoney(expRow?.today_amount || 0),
        linkedToBillsAmount: 0,
        unlinkedAmount: totalAmount,
        directAmount: roundMoney(expRow?.direct_amount || 0),
        indirectAmount: roundMoney(expRow?.indirect_amount || 0),
      };
    }

    const totalsRow = conn
      .prepare(`
        SELECT COUNT(t.txn_id) AS total_count,
               COALESCE(SUM(${totalExpr}), 0) AS total_amount,
               COALESCE(SUM(CASE WHEN SUBSTR(t.txn_date, 1, 10) = ? THEN ${totalExpr} ELSE 0 END), 0) AS today_amount
        FROM kb_transactions t
        WHERE ${where.join(' AND ')}
      `)
      .get(todayStr, ...params) as any;

    const linkRow = conn
      .prepare(`
        SELECT COALESCE(SUM(l.linked_amount), 0) AS linked_total
        FROM kb_linked_transactions l
        WHERE EXISTS (
          SELECT 1 FROM kb_transactions t
          WHERE ${where.join(' AND ')}
            AND (l.source_txn_id = t.txn_id OR l.target_txn_id = t.txn_id)
        )
      `)
      .get(...params) as any;
    const linkedToBillsAmount = roundMoney(linkRow?.linked_total || 0);

    const totalAmount = roundMoney(totalsRow?.total_amount || 0);
    return {
      totalCount: Number(totalsRow?.total_count || 0),
      totalAmount,
      todayAmount: roundMoney(totalsRow?.today_amount || 0),
      linkedToBillsAmount,
      unlinkedAmount: Math.max(0, roundMoney(subMoney(totalAmount, linkedToBillsAmount))),
    };
  }

  public listPayments(filter?: { txn_type?: number; party_id?: number; start_date?: string; end_date?: string }): PaymentTransaction[] {
    const conn = this.getConn();
    const where: string[] = [
      `t.txn_type IN (${TXN_TYPE_PAYMENT_IN}, ${TXN_TYPE_PAYMENT_OUT})`,
      't.txn_status != 4',
      'COALESCE(t.is_deleted, 0) = 0',
    ];
    const params: any[] = [];

    if (filter?.txn_type) {
      where.push('t.txn_type = ?');
      params.push(filter.txn_type);
    }
    if (filter?.party_id) {
      where.push('t.txn_name_id = ?');
      params.push(filter.party_id);
    }
    if (filter?.start_date) {
      where.push('SUBSTR(t.txn_date, 1, 10) >= ?');
      params.push(filter.start_date);
    }
    if (filter?.end_date) {
      where.push('SUBSTR(t.txn_date, 1, 10) <= ?');
      params.push(filter.end_date);
    }

    const rawLimit = Number((filter as any)?.limit);
    const rawOffset = Number((filter as any)?.offset);
    let limitSql = '';
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      limitSql = ' LIMIT ? OFFSET ?';
      params.push(Math.min(5000, Math.floor(rawLimit)), Math.max(0, Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0));
    } else if (filter?.txn_type) {
      // Filtered single-direction Payment-In / Payment-Out list loads full active set (up to 5,000)
      // so KPIs and voucher counts never truncate at 500 across combined In+Out!
      limitSql = ' LIMIT 5000';
    } else if (!filter?.start_date && !filter?.end_date && !filter?.party_id) {
      limitSql = ' LIMIT 500';
    }

    const query = `
      SELECT 
        t.txn_id,
        t.txn_ref_number_char,
        t.txn_type,
        t.txn_date,
        t.txn_date_created,
        t.txn_name_id as party_id,
        n.full_name as party_name,
        n.phone_number as party_phone,
        t.txn_total_amount as total_amount,
        t.bank_account_id,
        b.account_name as bank_account_name,
        t.cheque_number,
        t.cheque_date,
        t.txn_description as notes
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.txn_date DESC, t.txn_id DESC${limitSql}
    `;

    const rows = conn.prepare(query).all(...params) as any[];
    if (rows.length === 0) return [];

    // Single batch query for allocated invoices — checks BOTH directions (source_txn_id & target_txn_id)
    // so reversed Vyapar kb_txn_links (2->4 or 1->3) are ALWAYS resolved without dropping any link!
    const linksByPayment = new Map<number, Array<{ invoice_txn_id: number; invoice_ref: string; allocated_amount: number }>>();
    const seenLinkIds = new Set<number>();
    try {
      const ids = rows.map((r) => Number(r.txn_id)).filter((id) => Number.isFinite(id) && id > 0);
      const idSet = new Set<number>(ids);
      const chunkSize = 400;
      for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(',');
        const linkRows = conn
          .prepare(`
            SELECT l.link_id,
                   l.source_txn_id,
                   l.target_txn_id,
                   l.linked_amount as allocated_amount,
                   s.txn_type as src_type,
                   t.txn_type as tgt_type,
                   s.txn_ref_number_char as src_ref,
                   t.txn_ref_number_char as tgt_ref
            FROM kb_linked_transactions l
            LEFT JOIN kb_transactions s ON l.source_txn_id = s.txn_id
            LEFT JOIN kb_transactions t ON l.target_txn_id = t.txn_id
            WHERE l.source_txn_id IN (${placeholders})
               OR l.target_txn_id IN (${placeholders})
          `)
          .all(...chunk, ...chunk) as any[];
        for (const lr of linkRows) {
          const linkId = Number(lr.link_id || 0);
          if (linkId > 0) {
            if (seenLinkIds.has(linkId)) continue;
            seenLinkIds.add(linkId);
          }
          const srcId = Number(lr.source_txn_id);
          const tgtId = Number(lr.target_txn_id);
          const srcIsPay = idSet.has(srcId) && (Number(lr.src_type) === 3 || Number(lr.src_type) === 4);
          const pId = srcIsPay ? srcId : tgtId;
          const invId = srcIsPay ? tgtId : srcId;
          const invRef = (srcIsPay ? lr.tgt_ref : lr.src_ref) || `INV-${invId}`;
          const list = linksByPayment.get(pId) || [];
          list.push({
            invoice_txn_id: invId,
            invoice_ref: invRef,
            allocated_amount: Number(lr.allocated_amount || 0),
          });
          linksByPayment.set(pId, list);
        }
      }
    } catch {
      // Fallback safely if schema differs
    }

    return rows.map((r) => ({
      txn_id: r.txn_id,
      txn_ref_number_char: r.txn_ref_number_char || `TXN-${r.txn_id}`,
      txn_type: r.txn_type,
      txn_date: r.txn_date,
      txn_date_created: r.txn_date_created || undefined,
      party_id: r.party_id,
      party_name: r.party_name || 'Party',
      party_phone: r.party_phone || '',
      total_amount: Number(r.total_amount || 0),
      payment_mode: r.cheque_number ? 'CHEQUE' : r.bank_account_id === 1 ? 'CASH' : 'BANK',
      bank_account_id: r.bank_account_id || 1,
      bank_account_name: r.bank_account_name || 'Cash-in-Hand',
      cheque_number: r.cheque_number,
      cheque_date: r.cheque_date,
      notes: r.notes || '',
      allocated_invoices: linksByPayment.get(Number(r.txn_id)) || [],
    }));
  }

  public listExpenses(filter?: { category_id?: number; start_date?: string; end_date?: string }): ExpenseTransaction[] {
    const conn = this.getConn();
    const where: string[] = [
      `t.txn_type = ${TXN_TYPE_EXPENSE}`,
      't.txn_status != 4',
      'COALESCE(t.is_deleted, 0) = 0',
    ];
    const params: any[] = [];

    if (filter?.category_id) {
      where.push('t.expense_category_id = ?');
      params.push(filter.category_id);
    }
    if (filter?.start_date) {
      where.push('SUBSTR(t.txn_date, 1, 10) >= ?');
      params.push(filter.start_date);
    }
    if (filter?.end_date) {
      where.push('SUBSTR(t.txn_date, 1, 10) <= ?');
      params.push(filter.end_date);
    }

    const query = `
      SELECT 
        t.txn_id,
        t.txn_ref_number_char,
        t.txn_date,
        t.txn_date_created,
        t.expense_category_id as category_id,
        c.category_name,
        t.txn_total_amount as amount,
        t.bank_account_id,
        b.account_name as bank_account_name,
        t.txn_description as notes
      FROM kb_transactions t
      LEFT JOIN kb_expense_categories c ON t.expense_category_id = c.category_id
      LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.txn_date DESC, t.txn_id DESC
    `;

    const rows = conn.prepare(query).all(...params) as any[];
    return rows.map((r) => ({
      txn_id: r.txn_id,
      txn_ref_number_char: r.txn_ref_number_char || `EXP-${r.txn_id}`,
      txn_date: r.txn_date,
      txn_date_created: r.txn_date_created || undefined,
      category_id: r.category_id || 1,
      category_name: r.category_name || 'General Expense',
      amount: Number(r.amount || 0),
      taxable_amount: Number(r.amount || 0),
      tax_amount: 0,
      tax_rate: 0,
      payment_mode: r.bank_account_id === 1 ? 'CASH' : 'BANK',
      bank_account_id: r.bank_account_id || 1,
      bank_account_name: r.bank_account_name || 'Cash-in-Hand',
      notes: r.notes || '',
    }));
  }

  public listExpenseCategories(): ExpenseCategory[] {
    const conn = this.getConn();
    const rows = conn
      .prepare('SELECT category_id, category_name, description, is_active FROM kb_expense_categories WHERE is_active = 1 ORDER BY category_name ASC')
      .all() as any[];

    return rows.map((r) => ({
      category_id: r.category_id,
      category_name: r.category_name,
      description: r.description || '',
      is_active: Number(r.is_active || 1),
    }));
  }

  public createExpenseCategory(categoryName: string, description?: string): ExpenseCategory {
    const conn = this.getConn();
    const res = conn
      .prepare('INSERT INTO kb_expense_categories (category_name, description, is_active) VALUES (?, ?, 1)')
      .run(categoryName.trim(), description || '');

    const id = Number(res.lastInsertRowid);
    return {
      category_id: id,
      category_name: categoryName.trim(),
      description: description || '',
      is_active: 1,
    };
  }
}
