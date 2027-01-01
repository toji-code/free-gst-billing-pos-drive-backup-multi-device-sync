import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { addMoney, roundMoney, subMoney } from '../../../src/utils/money';
import {
  AccountStatementEntry,
  AccountStatementResult,
  AdjustBankBalanceInput,
  AdjustBankBalanceSchema,
  BankAccount,
  CreateBankAccountInput,
  CreateBankAccountSchema,
  UpdateBankAccountInput,
  UpdateBankAccountSchema,
  CashAdjustment,
  AdjustCashInput,
  AdjustCashSchema,
  BankTransferInput,
  BankTransferSchema,
  BusinessUpiId,
  CreateBusinessUpiInput,
  CreateBusinessUpiSchema,
  UpdateBusinessUpiInput,
  UpdateBusinessUpiSchema,
  ChequeRecord,
  CreateChequeInput,
  CreateChequeSchema,
  UpdateChequeStatusInput,
  UpdateChequeStatusSchema,
  CashRegisterSummary,
  CHEQUE_STATUS_PENDING,
  CHEQUE_STATUS_DEPOSITED,
  CHEQUE_STATUS_CLEARED,
  CHEQUE_STATUS_BOUNCED,
} from '../../../src/types/banking';
import {
  TXN_TYPE_BANK_TO_BANK,
  TXN_TYPE_CASH_ADD,
  TXN_TYPE_CASH_REDUCE,
  TXN_TYPE_EXPENSE,
  TXN_TYPE_PAYMENT_IN,
  TXN_TYPE_PAYMENT_OUT,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_RETURN,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_RETURN,
  TXN_TYPE_POS_SALE,
  TXN_STATUS_PAID,
  TXN_STATUS_UNPAID,
  TXN_STATUS_PARTIAL,
} from '../../../src/types/transaction';
import { SettingsRepository } from './settings.repo';
import { isPaymentModeStubAccount } from '../accounting-metrics';
import {
  deleteJournalEntriesWhere,
  deleteJournalsByReference,
  deleteJournalsByTxnId,
  postBalancedJournal,
  repairCoaMetadata,
  resolveStandardCoaId,
  syncOpeningBalanceJournals,
  todayLocalYMD,
} from './ledger-posting';

export class BankingRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private getOrCreateCoaId(
    conn: SQLiteConnection,
    accountCode: string,
    accountName: string,
    accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE'
  ): number {
    repairCoaMetadata(conn);
    const existing = conn
      .prepare('SELECT account_id FROM chart_of_accounts WHERE account_code = ?')
      .get(accountCode) as { account_id?: number } | undefined;
    if (existing?.account_id) return Number(existing.account_id);

    const res = conn
      .prepare(
        `INSERT INTO chart_of_accounts (account_code, account_name, account_type, is_system, is_active)
         VALUES (?, ?, ?, 1, 1)`
      )
      .run(accountCode, accountName, accountType);
    return Number(res.lastInsertRowid);
  }

  private postDoubleEntry(
    conn: SQLiteConnection,
    params: {
      entryNumber: string;
      entryDate: string;
      referenceNumber: string;
      txnId?: number | null;
      voucherType?: string;
      notes: string;
      debitCoaId: number;
      creditCoaId: number;
      amount: number;
      debitNarration: string;
      creditNarration: string;
    }
  ): void {
    if (params.amount <= 0) return;
    postBalancedJournal(conn, {
      entryNumber: params.entryNumber,
      entryDate: params.entryDate,
      referenceNumber: params.referenceNumber,
      txnId: params.txnId ?? null,
      voucherType: params.voucherType || 'JV',
      notes: params.notes,
      lines: [
        { accountId: params.debitCoaId, debitAmount: params.amount, narration: params.debitNarration },
        { accountId: params.creditCoaId, creditAmount: params.amount, narration: params.creditNarration },
      ],
    });
  }

  private getTxnCashMeta(conn: SQLiteConnection): {
    hasFromCol: boolean;
    hasIsDeleted: boolean;
    hasIsReconciled: boolean;
    linkedSubquerySql: string;
  } {
    const cols = conn.prepare('PRAGMA table_info(kb_transactions)').all() as any[];
    const hasFromCol = cols.some((c) => c.name === 'from_bank_account_id');
    const hasIsDeleted = cols.some((c) => c.name === 'is_deleted');
    const hasIsReconciled = cols.some((c) => c.name === 'is_reconciled');

    const ltCols = conn.prepare('PRAGMA table_info(kb_linked_transactions)').all() as any[];
    const hasLinkedTable = ltCols.length > 0;
    const hasLinkedInvoice = ltCols.some((c) => c.name === 'invoice_txn_id');
    const hasLinkedAllocated = ltCols.some((c) => c.name === 'allocated_amount');

    const linkedSubquerySql = hasLinkedTable
      ? `
        LEFT JOIN (
          SELECT ${hasLinkedInvoice ? 'COALESCE(lt.invoice_txn_id, lt.target_txn_id)' : 'lt.target_txn_id'} AS invoice_txn_id,
                 COALESCE(SUM(${hasLinkedAllocated ? 'COALESCE(NULLIF(lt.allocated_amount, 0), lt.linked_amount, 0)' : 'COALESCE(lt.linked_amount, 0)'}), 0) AS linked_settled
          FROM kb_linked_transactions lt
          JOIN kb_transactions pt ON pt.txn_id = ${hasLinkedInvoice ? 'COALESCE(lt.payment_txn_id, lt.source_txn_id)' : 'lt.source_txn_id'}
          WHERE pt.txn_status != 4
            ${hasIsDeleted ? 'AND COALESCE(pt.is_deleted, 0) = 0' : ''}
          GROUP BY ${hasLinkedInvoice ? 'COALESCE(lt.invoice_txn_id, lt.target_txn_id)' : 'lt.target_txn_id'}
        ) lsum ON lsum.invoice_txn_id = t.txn_id
      `
      : 'LEFT JOIN (SELECT NULL AS invoice_txn_id, 0 AS linked_settled) lsum ON 1 = 0';

    return {
      hasFromCol,
      hasIsDeleted,
      hasIsReconciled,
      linkedSubquerySql,
    };
  }

  /**
   * Computes cash/bank delta for a kb_transactions row.
   * Includes bill-time Cash received/paid on Sales/POS/Purchases/Expenses/Returns
   * AND Cash Payment-In/Out settlements without ever double-counting unpaid credit bills
   * or leaking non-financial vouchers (Estimates, Orders, Challans, Proformas).
   */
  private resolveCashFlowDelta(
    t: any,
    accountId: number,
    isCash: boolean
  ): { deposit: number; withdrawal: number; typeLabel: string } | null {
    const rawCash = Number(t.txn_cash_amount || 0);
    const rawTotal = Number(t.txn_total_amount || 0);
    const rawBalance = Number(t.txn_balance_amount || 0);
    const payType = t.txn_payment_type_id !== null && t.txn_payment_type_id !== undefined
      ? Number(t.txn_payment_type_id)
      : 1;
    const status = Number(t.txn_status || 1);

    // Non-cash Sales / Purchases must never enter Physical Cash Drawer #1
    if (
      isCash &&
      payType !== 1 &&
      (t.txn_type === TXN_TYPE_SALE_INVOICE ||
        t.txn_type === TXN_TYPE_POS_SALE ||
        t.txn_type === TXN_TYPE_PURCHASE_BILL ||
        t.txn_type === TXN_TYPE_SALE_RETURN ||
        t.txn_type === TXN_TYPE_PURCHASE_RETURN)
    ) {
      return null;
    }

    const linkedSettled = Math.max(0, Number(t.linked_settled || 0));
    const isBillOrReturnType =
      t.txn_type === TXN_TYPE_SALE_INVOICE ||
      t.txn_type === TXN_TYPE_POS_SALE ||
      t.txn_type === TXN_TYPE_PURCHASE_BILL ||
      t.txn_type === TXN_TYPE_SALE_RETURN ||
      t.txn_type === TXN_TYPE_PURCHASE_RETURN;

    let amt = 0;
    if (isBillOrReturnType) {
      // STRICT SSOT: Cash/Bank drawer moves ONLY by actual billing-time txn_cash_amount > 0.
      // NEVER substitute txn_total_amount when txn_cash_amount = 0 and txn_status = 3,
      // because linked Payment-In / Payment-Out vouchers already carry that settlement flow!
      amt = Math.max(0, subMoney(rawCash, linkedSettled));
    } else if (rawCash > 0) {
      amt = rawCash;
    } else if (
      t.txn_type === TXN_TYPE_PAYMENT_IN ||
      t.txn_type === TXN_TYPE_PAYMENT_OUT ||
      t.txn_type === TXN_TYPE_EXPENSE ||
      t.txn_type === TXN_TYPE_CASH_ADD ||
      t.txn_type === TXN_TYPE_CASH_REDUCE ||
      t.txn_type === TXN_TYPE_BANK_TO_BANK
    ) {
      if ((isCash ? payType === 1 : true) && status !== 1 && rawTotal > 0) {
        amt = rawTotal;
      }
    } else {
      // Skip non-cash-posting document types (Estimates, Orders, Challans, Proforma, Journal)
      return null;
    }

    if (amt <= 0) return null;

    switch (t.txn_type) {
      case TXN_TYPE_SALE_INVOICE:
      case TXN_TYPE_POS_SALE:
        return {
          typeLabel:
            t.txn_type === TXN_TYPE_POS_SALE || Number(t.txn_sub_type) === 101 || Number(t.txn_sub_type) === 3
              ? 'POS Cash Sale'
              : 'Sale Invoice',
          deposit: amt,
          withdrawal: 0,
        };
      case TXN_TYPE_SALE_RETURN:
        return { typeLabel: 'Credit Note Refund', deposit: 0, withdrawal: amt };
      case TXN_TYPE_PURCHASE_BILL:
        return { typeLabel: 'Purchase Bill', deposit: 0, withdrawal: amt };
      case TXN_TYPE_PURCHASE_RETURN:
        return { typeLabel: 'Debit Note Refund', deposit: amt, withdrawal: 0 };
      case TXN_TYPE_PAYMENT_IN:
        return { typeLabel: 'Payment-In', deposit: amt, withdrawal: 0 };
      case TXN_TYPE_PAYMENT_OUT:
        return { typeLabel: 'Payment-Out', deposit: 0, withdrawal: amt };
      case TXN_TYPE_EXPENSE:
        return { typeLabel: 'Expense', deposit: 0, withdrawal: amt };
      case TXN_TYPE_CASH_ADD:
        return { typeLabel: 'Balance Add (+)', deposit: amt, withdrawal: 0 };
      case TXN_TYPE_CASH_REDUCE:
        return { typeLabel: 'Balance Reduce (-)', deposit: 0, withdrawal: amt };
      case TXN_TYPE_BANK_TO_BANK:
        if (t.from_bank_account_id === accountId) {
          return { typeLabel: 'Contra Transfer Out', deposit: 0, withdrawal: amt };
        }
        return { typeLabel: 'Contra Transfer In', deposit: amt, withdrawal: 0 };
      default:
        return null;
    }
  }

  /**
   * Computes true chronological balance for an account directly from all SQLite transactions,
   * cash adjustments, cleared cheques, and loan cash flows, and reconciles kb_bank_accounts.current_balance
   * if any historical drift exists.
   */
  public syncAccountBalanceFromLedger(accountId: number): number {
    const conn = this.getConn();
    const accRow = conn
      .prepare('SELECT account_id, opening_balance, current_balance, account_type FROM kb_bank_accounts WHERE account_id = ?')
      .get(accountId) as any;
    if (!accRow) return 0;

    const isCash = accountId === 1 || accRow.account_type === 2;
    const meta = this.getTxnCashMeta(conn);

    let computed = Number(accRow.opening_balance || 0);

    const txnSql = `
      SELECT t.txn_type, t.txn_sub_type, t.txn_status, t.txn_cash_amount, t.txn_total_amount, t.txn_balance_amount,
             t.txn_payment_type_id, t.bank_account_id,
             ${meta.hasFromCol ? 't.from_bank_account_id,' : 'NULL as from_bank_account_id,'}
             COALESCE(lsum.linked_settled, 0) as linked_settled
      FROM kb_transactions t
      ${meta.linkedSubquerySql}
      WHERE t.txn_status != 4
        ${meta.hasIsDeleted ? 'AND COALESCE(t.is_deleted, 0) = 0' : ''}
        AND COALESCE(t.cheque_number, '') = ''
        AND (
          t.bank_account_id = ?
          ${meta.hasFromCol ? 'OR t.from_bank_account_id = ?' : ''}
          ${isCash ? 'OR (t.bank_account_id IS NULL AND COALESCE(t.txn_payment_type_id, 1) = 1)' : ''}
        )
    `;
    const txns = conn.prepare(txnSql).all(...(meta.hasFromCol ? [accountId, accountId] : [accountId])) as any[];
    for (const t of txns) {
      const delta = this.resolveCashFlowDelta(t, accountId, isCash);
      if (!delta) continue;
      computed += delta.deposit - delta.withdrawal;
    }

    if (isCash) {
      const cashAdjs = conn
        .prepare('SELECT adj_type, amount FROM kb_cash_adjustments')
        .all() as any[];
      for (const a of cashAdjs) {
        const amt = Number(a.amount || 0);
        computed += a.adj_type === TXN_TYPE_CASH_ADD ? amt : -amt;
      }
    }

    const cheques = conn
      .prepare('SELECT direction, amount FROM kb_cheque_register WHERE target_bank_id = ? AND status = ?')
      .all(accountId, CHEQUE_STATUS_CLEARED) as any[];
    for (const c of cheques) {
      const amt = Number(c.amount || 0);
      computed += c.direction === 'INWARD' ? amt : -amt;
    }

    const loanCols = conn.prepare('PRAGMA table_info(kb_loan_transactions)').all() as any[];
    if (loanCols.some((c) => c.name === 'bank_account_id')) {
      const loanTxns = conn
        .prepare(`
          SELECT lt.txn_kind, lt.principal_paid, lt.interest_paid, l.loan_type
          FROM kb_loan_transactions lt
          JOIN kb_loans l ON lt.loan_id = l.loan_id
          WHERE lt.bank_account_id = ?
        `)
        .all(accountId) as any[];
      for (const lt of loanTxns) {
        const total = Number(lt.principal_paid || 0) + Number(lt.interest_paid || 0);
        if (total <= 0) continue;
        const isInflow =
          lt.txn_kind === 'DISBURSAL' || lt.txn_kind === 'TOP_UP'
            ? lt.loan_type === 'BORROWED'
            : lt.loan_type === 'LENT';
        computed += isInflow ? total : -total;
      }
    }

    const rounded = roundMoney(computed);
    const stored = roundMoney(accRow.current_balance);
    const isReadOnlyConn = typeof (conn as any).isReadOnly === 'function' ? Boolean((conn as any).isReadOnly()) : false;
    if (!isReadOnlyConn && Math.abs(rounded - stored) > 0.01) {
      conn
        .prepare('UPDATE kb_bank_accounts SET current_balance = ? WHERE account_id = ?')
        .run(rounded, accountId);
    }
    return rounded;
  }

  public listBankAccounts(): BankAccount[] {
    const conn = this.getConn();
    const activeIds = conn
      .prepare('SELECT account_id FROM kb_bank_accounts WHERE is_active = 1')
      .all() as Array<{ account_id: number }>;
    const syncedBalances = new Map<number, number>();
    for (const row of activeIds) {
      const id = Number(row.account_id);
      syncedBalances.set(id, this.syncAccountBalanceFromLedger(id));
    }
    const rows = (conn
      .prepare(`
        SELECT 
          account_id,
          COALESCE(NULLIF(account_name, ''), account_display_name) as account_name,
          account_display_name,
          bank_name,
          account_number,
          ifsc_code,
          upi_id,
          opening_balance,
          current_balance,
          account_type,
          is_default,
          is_active
        FROM kb_bank_accounts
        WHERE is_active = 1
        ORDER BY is_default DESC, account_id ASC
      `)
      .all() as any[]).filter((r) => Number(r.account_id) === 1 || Number(r.account_type) === 2 || !isPaymentModeStubAccount(r.account_name || r.account_display_name, r.account_type));

    return rows.map((r) => ({
      account_id: r.account_id,
      account_name: r.account_name,
      account_display_name: r.account_display_name || r.account_name,
      bank_name: r.bank_name || '',
      account_number: r.account_number || '',
      ifsc_code: r.ifsc_code || '',
      upi_id: r.upi_id || '',
      opening_balance: Number(r.opening_balance || 0),
      current_balance: syncedBalances.has(Number(r.account_id))
        ? syncedBalances.get(Number(r.account_id))!
        : Number(r.current_balance || 0),
      account_type: r.account_type === 2 ? 'CASH' : r.account_type === 3 ? 'OD_LOAN' : r.account_type || 'BANK',
      is_default: Number(r.is_default || 0),
      is_active: Number(r.is_active || 1),
    }));
  }

  public createBankAccount(rawInput: CreateBankAccountInput): BankAccount {
    const input = CreateBankAccountSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      if (input.is_default) {
        conn.prepare('UPDATE kb_bank_accounts SET is_default = 0').run();
      }

      const typeInt = input.account_type === 'CASH' ? 2 : input.account_type === 'OD_LOAN' ? 3 : 1;
      const res = conn
        .prepare(`
          INSERT INTO kb_bank_accounts (
            account_name, account_display_name, bank_name, account_number, 
            ifsc_code, upi_id, opening_balance, current_balance, 
            account_type, is_default, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `)
        .run(
          input.account_name,
          input.account_name,
          input.bank_name || '',
          input.account_number || '',
          input.ifsc_code || '',
          input.upi_id || '',
          input.opening_balance,
          input.opening_balance,
          typeInt,
          input.is_default ? 1 : 0
        );

      const newId = Number(res.lastInsertRowid);
      syncOpeningBalanceJournals(conn);
      const created = conn
        .prepare('SELECT * FROM kb_bank_accounts WHERE account_id = ?')
        .get(newId) as any;

      return {
        account_id: created.account_id,
        account_name: created.account_name || created.account_display_name,
        account_display_name: created.account_display_name || created.account_name,
        bank_name: created.bank_name || '',
        account_number: created.account_number || '',
        ifsc_code: created.ifsc_code || '',
        upi_id: created.upi_id || '',
        opening_balance: Number(created.opening_balance || 0),
        current_balance: Number(created.current_balance || 0),
        account_type: input.account_type,
        is_default: Number(created.is_default || 0),
        is_active: Number(created.is_active || 1),
      };
    });
  }

  public updateBankAccount(accountId: number, rawInput: UpdateBankAccountInput): BankAccount {
    const input = UpdateBankAccountSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const existing = conn
        .prepare('SELECT * FROM kb_bank_accounts WHERE account_id = ?')
        .get(accountId) as any;
      if (!existing) {
        throw new Error(`Bank account ${accountId} not found`);
      }

      if (input.is_default) {
        conn.prepare('UPDATE kb_bank_accounts SET is_default = 0').run();
      }

      const updatedName = input.account_name ?? existing.account_name;
      const updatedBank = input.bank_name ?? existing.bank_name;
      const updatedNumber = input.account_number ?? existing.account_number;
      const updatedIfsc = input.ifsc_code ?? existing.ifsc_code;
      const updatedUpi = input.upi_id ?? existing.upi_id;
      const updatedDefault = input.is_default !== undefined ? (input.is_default ? 1 : 0) : existing.is_default;

      conn
        .prepare(`
          UPDATE kb_bank_accounts SET
            account_name = ?,
            account_display_name = ?,
            bank_name = ?,
            account_number = ?,
            ifsc_code = ?,
            upi_id = ?,
            is_default = ?
          WHERE account_id = ?
        `)
        .run(
          updatedName,
          updatedName,
          updatedBank,
          updatedNumber,
          updatedIfsc,
          updatedUpi,
          updatedDefault,
          accountId
        );

      const row = conn.prepare('SELECT * FROM kb_bank_accounts WHERE account_id = ?').get(accountId) as any;
      syncOpeningBalanceJournals(conn);
      return {
        account_id: row.account_id,
        account_name: row.account_name || row.account_display_name,
        account_display_name: row.account_display_name || row.account_name,
        bank_name: row.bank_name || '',
        account_number: row.account_number || '',
        ifsc_code: row.ifsc_code || '',
        upi_id: row.upi_id || '',
        opening_balance: Number(row.opening_balance || 0),
        current_balance: Number(row.current_balance || 0),
        account_type: row.account_type === 2 ? 'CASH' : row.account_type === 3 ? 'OD_LOAN' : 'BANK',
        is_default: Number(row.is_default || 0),
        is_active: Number(row.is_active || 1),
      };
    });
  }

  public deleteBankAccount(
    accountId: number,
    reassignBankId?: number | null
  ): { success: boolean; affectedUpiCount: number } {
    const conn = this.getConn();
    if (accountId === 1) {
      throw new Error('Default Physical Cash Drawer account cannot be deleted.');
    }

    return conn.transaction(() => {
      const existing = conn
        .prepare('SELECT account_id, account_type, is_active FROM kb_bank_accounts WHERE account_id = ?')
        .get(accountId) as any;
      if (!existing || existing.account_type === 2) {
        throw new Error('Bank account not found or cannot be deleted.');
      }

      const targetReassignId =
        reassignBankId && reassignBankId > 1 && reassignBankId !== accountId
          ? Number(
              (
                conn
                  .prepare('SELECT account_id FROM kb_bank_accounts WHERE account_id = ? AND is_active = 1')
                  .get(reassignBankId) as any
              )?.account_id || 0
            ) || null
          : null;

      const linkedUpiRow = conn
        .prepare('SELECT COUNT(*) as c FROM business_upi_ids WHERE bank_account_id = ?')
        .get(accountId) as any;
      const affectedUpiCount = Number(linkedUpiRow?.c || 0);

      if (affectedUpiCount > 0) {
        conn
          .prepare(
            `UPDATE business_upi_ids
             SET bank_account_id = ?, updated_at = CURRENT_TIMESTAMP
             WHERE bank_account_id = ?`
          )
          .run(targetReassignId, accountId);
      }

      // Soft-archive so historical vouchers referencing accountId preserve referential integrity
      conn
        .prepare('UPDATE kb_bank_accounts SET is_active = 0, is_default = 0 WHERE account_id = ?')
        .run(accountId);

      return { success: true, affectedUpiCount };
    });
  }

  private mapUpiRow(r: any): BusinessUpiId {
    return {
      id: Number(r.id),
      upi_id: String(r.upi_id || ''),
      payee_name: String(r.payee_name || ''),
      label: String(r.label || ''),
      bank_account_id: r.bank_account_id !== null && r.bank_account_id !== undefined ? Number(r.bank_account_id) : null,
      bank_account_name: r.bank_account_name || null,
      bank_name: r.bank_name || null,
      bank_account_number: r.bank_account_number || null,
      notes: String(r.notes || ''),
      is_primary: Number(r.is_primary) === 1,
      is_active: Number(r.is_active) !== 0,
      created_at: String(r.created_at || ''),
      updated_at: String(r.updated_at || ''),
    };
  }

  private syncPrimaryUpiToSettings(conn: SQLiteConnection): void {
    const primary = conn
      .prepare(
        `SELECT upi_id, payee_name FROM business_upi_ids
         WHERE is_active = 1
         ORDER BY is_primary DESC, id ASC
         LIMIT 1`
      )
      .get() as any;

    const upsert = conn.prepare(`
      INSERT INTO kb_settings (setting_key, setting_value)
      VALUES (?, ?)
      ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
    `);
    upsert.run('business_upi_id', primary?.upi_id || '');
    upsert.run('business_upi_payee_name', primary?.payee_name || '');
  }

  private ensureBusinessUpiTable(conn: SQLiteConnection): void {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS business_upi_ids (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        upi_id TEXT NOT NULL,
        payee_name TEXT NOT NULL,
        label TEXT DEFAULT '',
        bank_account_id INTEGER NULL REFERENCES kb_bank_accounts(account_id) ON DELETE SET NULL,
        notes TEXT DEFAULT '',
        is_primary INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  public listBusinessUpiIds(): BusinessUpiId[] {
    const conn = this.getConn();
    this.ensureBusinessUpiTable(conn);

    // Clear any dangling links referencing archived/inactive banks cleanly
    conn
      .prepare(
        `UPDATE business_upi_ids
         SET bank_account_id = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE bank_account_id IS NOT NULL
           AND bank_account_id NOT IN (SELECT account_id FROM kb_bank_accounts WHERE is_active = 1)`
      )
      .run();

    const rows = conn
      .prepare(`
        SELECT
          u.*,
          COALESCE(NULLIF(b.account_name, ''), b.account_display_name) AS bank_account_name,
          b.bank_name AS bank_name,
          b.account_number AS bank_account_number
        FROM business_upi_ids u
        LEFT JOIN kb_bank_accounts b
          ON u.bank_account_id = b.account_id AND b.is_active = 1
        ORDER BY u.is_primary DESC, u.is_active DESC, u.id ASC
      `)
      .all() as any[];

    return rows.map((r) => this.mapUpiRow(r));
  }

  public createBusinessUpiId(rawInput: CreateBusinessUpiInput): BusinessUpiId {
    const input = CreateBusinessUpiSchema.parse(rawInput);
    const conn = this.getConn();
    this.ensureBusinessUpiTable(conn);

    return conn.transaction(() => {
      let validBankId: number | null = null;
      if (input.bank_account_id !== null && input.bank_account_id !== undefined) {
        const bankRow = conn
          .prepare('SELECT account_id FROM kb_bank_accounts WHERE account_id = ? AND is_active = 1')
          .get(input.bank_account_id) as any;
        if (!bankRow) {
          throw new Error('Selected bank account does not exist or is inactive.');
        }
        validBankId = Number(bankRow.account_id);
      }

      const activeCount = Number(
        (conn.prepare('SELECT COUNT(*) as c FROM business_upi_ids WHERE is_active = 1').get() as any)?.c || 0
      );
      const shouldBePrimary = (input.is_primary || activeCount === 0) && input.is_active !== false;
      if (shouldBePrimary) {
        conn.prepare('UPDATE business_upi_ids SET is_primary = 0').run();
      }

      const label = input.label?.trim() || input.upi_id;
      const res = conn
        .prepare(`
          INSERT INTO business_upi_ids (
            upi_id, payee_name, label, bank_account_id, notes, is_primary, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `)
        .run(
          input.upi_id,
          input.payee_name,
          label,
          validBankId,
          input.notes || '',
          shouldBePrimary ? 1 : 0,
          input.is_active === false ? 0 : 1
        );

      this.syncPrimaryUpiToSettings(conn);
      const newId = Number(res.lastInsertRowid);
      const row = conn
        .prepare(`
          SELECT
            u.*,
            COALESCE(NULLIF(b.account_name, ''), b.account_display_name) AS bank_account_name,
            b.bank_name AS bank_name,
            b.account_number AS bank_account_number
          FROM business_upi_ids u
          LEFT JOIN kb_bank_accounts b ON u.bank_account_id = b.account_id AND b.is_active = 1
          WHERE u.id = ?
        `)
        .get(newId) as any;
      return this.mapUpiRow(row);
    });
  }

  public updateBusinessUpiId(id: number, rawInput: UpdateBusinessUpiInput): BusinessUpiId {
    const input = UpdateBusinessUpiSchema.parse(rawInput);
    const conn = this.getConn();
    this.ensureBusinessUpiTable(conn);

    return conn.transaction(() => {
      const existing = conn.prepare('SELECT * FROM business_upi_ids WHERE id = ?').get(id) as any;
      if (!existing) {
        throw new Error(`Business UPI ID #${id} not found`);
      }

      let validBankId: number | null =
        input.bank_account_id === undefined
          ? existing.bank_account_id ?? null
          : input.bank_account_id;

      if (validBankId !== null && validBankId !== undefined) {
        const bankRow = conn
          .prepare('SELECT account_id FROM kb_bank_accounts WHERE account_id = ? AND is_active = 1')
          .get(validBankId) as any;
        if (!bankRow) {
          throw new Error('Selected bank account does not exist or is inactive.');
        }
        validBankId = Number(bankRow.account_id);
      }

      const nextActive = input.is_active !== undefined ? (input.is_active ? 1 : 0) : Number(existing.is_active);
      let nextPrimary =
        input.is_primary !== undefined ? (input.is_primary ? 1 : 0) : Number(existing.is_primary);
      if (nextActive === 0) {
        nextPrimary = 0;
      }

      if (nextPrimary === 1) {
        conn.prepare('UPDATE business_upi_ids SET is_primary = 0 WHERE id != ?').run(id);
      }

      conn
        .prepare(`
          UPDATE business_upi_ids SET
            upi_id = ?,
            payee_name = ?,
            label = ?,
            bank_account_id = ?,
            notes = ?,
            is_primary = ?,
            is_active = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `)
        .run(
          input.upi_id ?? existing.upi_id,
          input.payee_name ?? existing.payee_name,
          input.label !== undefined ? input.label || (input.upi_id ?? existing.upi_id) : existing.label,
          validBankId,
          input.notes ?? existing.notes,
          nextPrimary,
          nextActive,
          id
        );

      // If this was previously primary and was deactivated/unset, auto-promote another active one if available
      const primaryCount = Number(
        (conn.prepare('SELECT COUNT(*) as c FROM business_upi_ids WHERE is_primary = 1 AND is_active = 1').get() as any)?.c || 0
      );
      if (primaryCount === 0) {
        const fallback = conn
          .prepare('SELECT id FROM business_upi_ids WHERE is_active = 1 ORDER BY id ASC LIMIT 1')
          .get() as any;
        if (fallback?.id) {
          conn.prepare('UPDATE business_upi_ids SET is_primary = 1 WHERE id = ?').run(fallback.id);
        }
      }

      this.syncPrimaryUpiToSettings(conn);
      const row = conn
        .prepare(`
          SELECT
            u.*,
            COALESCE(NULLIF(b.account_name, ''), b.account_display_name) AS bank_account_name,
            b.bank_name AS bank_name,
            b.account_number AS bank_account_number
          FROM business_upi_ids u
          LEFT JOIN kb_bank_accounts b ON u.bank_account_id = b.account_id AND b.is_active = 1
          WHERE u.id = ?
        `)
        .get(id) as any;
      return this.mapUpiRow(row);
    });
  }

  public setPrimaryBusinessUpiId(id: number): BusinessUpiId {
    const conn = this.getConn();
    this.ensureBusinessUpiTable(conn);

    return conn.transaction(() => {
      const existing = conn.prepare('SELECT * FROM business_upi_ids WHERE id = ?').get(id) as any;
      if (!existing) {
        throw new Error(`Business UPI ID #${id} not found`);
      }

      conn.prepare('UPDATE business_upi_ids SET is_primary = 0').run();
      conn
        .prepare(
          'UPDATE business_upi_ids SET is_primary = 1, is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        )
        .run(id);

      this.syncPrimaryUpiToSettings(conn);
      const row = conn
        .prepare(`
          SELECT
            u.*,
            COALESCE(NULLIF(b.account_name, ''), b.account_display_name) AS bank_account_name,
            b.bank_name AS bank_name,
            b.account_number AS bank_account_number
          FROM business_upi_ids u
          LEFT JOIN kb_bank_accounts b ON u.bank_account_id = b.account_id AND b.is_active = 1
          WHERE u.id = ?
        `)
        .get(id) as any;
      return this.mapUpiRow(row);
    });
  }

  public deleteBusinessUpiId(id: number): boolean {
    const conn = this.getConn();
    this.ensureBusinessUpiTable(conn);

    return conn.transaction(() => {
      const existing = conn.prepare('SELECT id, is_primary FROM business_upi_ids WHERE id = ?').get(id) as any;
      if (!existing) return false;

      conn.prepare('DELETE FROM business_upi_ids WHERE id = ?').run(id);

      if (Number(existing.is_primary) === 1) {
        const nextActive = conn
          .prepare('SELECT id FROM business_upi_ids WHERE is_active = 1 ORDER BY id ASC LIMIT 1')
          .get() as any;
        if (nextActive?.id) {
          conn
            .prepare('UPDATE business_upi_ids SET is_primary = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(nextActive.id);
        }
      }

      this.syncPrimaryUpiToSettings(conn);
      return true;
    });
  }

  public getCashInHandSummary(): CashRegisterSummary {
    return this.getCashRegisterSummary();
  }

  public getCashRegisterSummary(filter?: { startDate?: string; endDate?: string }): CashRegisterSummary {
    const conn = this.getConn();

    const cashAcc = conn
      .prepare(`
        SELECT account_id FROM kb_bank_accounts 
        WHERE account_id = 1 OR account_type = 2 OR account_name LIKE '%Cash%'
        ORDER BY account_id ASC LIMIT 1
      `)
      .get() as any;
    const cashId = cashAcc?.account_id ? Number(cashAcc.account_id) : 1;
    // Pass high limit internally so Cash Register KPIs aggregate 100% of entries (never truncated to LIMIT 200!)
    const stmt = cashAcc?.account_id
      ? this.getAccountStatement(cashId, {
          startDate: filter?.startDate,
          endDate: filter?.endDate,
          limit: 100000,
          offset: 0,
        })
      : null;
    const cashInHandBalance = stmt ? stmt.closingBalance : 0;

    let totalCashSalesAndPos = 0;
    let totalCashPaymentIn = 0;
    let totalCashAdjustmentsIn = 0;
    let totalCashPurchasesAndExpenses = 0;
    let totalCashPaymentOut = 0;
    let totalCashAdjustmentsOut = 0;
    let inflowCount = 0;
    let outflowCount = 0;

    if (stmt) {
      for (const e of stmt.entries) {
        if (e.deposit_amount > 0) inflowCount++;
        if (e.withdrawal_amount > 0) outflowCount++;
        if (e.adj_id) {
          if (e.deposit_amount > 0) totalCashAdjustmentsIn += e.deposit_amount;
          else totalCashAdjustmentsOut += e.withdrawal_amount;
        } else if (e.txn_type === TXN_TYPE_SALE_INVOICE || e.txn_type === TXN_TYPE_POS_SALE) {
          totalCashSalesAndPos += e.deposit_amount;
        } else if (e.txn_type === TXN_TYPE_PAYMENT_IN) {
          totalCashPaymentIn += e.deposit_amount;
        } else if (e.txn_type === TXN_TYPE_PURCHASE_BILL || e.txn_type === TXN_TYPE_EXPENSE) {
          totalCashPurchasesAndExpenses += e.withdrawal_amount;
        } else if (e.txn_type === TXN_TYPE_PAYMENT_OUT) {
          totalCashPaymentOut += e.withdrawal_amount;
        } else {
          if (e.deposit_amount > 0) totalCashAdjustmentsIn += e.deposit_amount;
          if (e.withdrawal_amount > 0) totalCashAdjustmentsOut += e.withdrawal_amount;
        }
      }
    }

    const bankRow = conn
      .prepare(`
        SELECT SUM(current_balance) as total FROM kb_bank_accounts
        WHERE account_id != 1 AND account_type != 2 AND is_active = 1
      `)
      .get() as any;
    const totalBankBalance = Number(bankRow?.total || 0);

    const inCheques = conn
      .prepare(`
        SELECT COUNT(*) as count, SUM(amount) as total FROM kb_cheque_register
        WHERE direction = 'INWARD' AND status IN (1, 2)
      `)
      .get() as any;

    const outCheques = conn
      .prepare(`
        SELECT COUNT(*) as count, SUM(amount) as total FROM kb_cheque_register
        WHERE direction = 'OUTWARD' AND status IN (1, 2)
      `)
      .get() as any;

    const recentAdjustments = conn
      .prepare(`
        SELECT adj_id, adj_date, adj_type, amount, description, created_at
        FROM kb_cash_adjustments
        ORDER BY adj_date DESC, adj_id DESC LIMIT 25
      `)
      .all() as any[];

    return {
      cashInHandBalance,
      openingCash: stmt?.openingBalance ?? 0,
      periodOpeningBalance: stmt?.openingBeforeRange ?? stmt?.openingBalance ?? 0,
      inflowCount,
      outflowCount,
      totalEntryCount: stmt?.totalCount ?? stmt?.entries.length ?? 0,
      totalCashSalesAndPos: roundMoney(totalCashSalesAndPos),
      totalCashPaymentIn: roundMoney(totalCashPaymentIn),
      totalCashAdjustmentsIn: roundMoney(totalCashAdjustmentsIn),
      totalCashPurchasesAndExpenses: roundMoney(totalCashPurchasesAndExpenses),
      totalCashPaymentOut: roundMoney(totalCashPaymentOut),
      totalCashAdjustmentsOut: roundMoney(totalCashAdjustmentsOut),
      netCashInHand: cashInHandBalance,
      totalBankBalance,
      pendingChequesInwardCount: Number(inCheques?.count || 0),
      pendingChequesInwardAmount: Number(inCheques?.total || 0),
      pendingChequesOutwardCount: Number(outCheques?.count || 0),
      pendingChequesOutwardAmount: Number(outCheques?.total || 0),
      recentAdjustments: recentAdjustments.map((a) => ({
        adj_id: a.adj_id,
        adj_date: a.adj_date,
        adj_type: a.adj_type,
        amount: Number(a.amount || 0),
        description: a.description || '',
        created_at: a.created_at || '',
      })),
    };
  }

  public adjustCash(rawInput: AdjustCashInput): CashAdjustment {
    const input = AdjustCashSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.adj_date);
      const res = conn
        .prepare(`
          INSERT INTO kb_cash_adjustments (adj_date, adj_type, amount, description)
          VALUES (?, ?, ?, ?)
        `)
        .run(input.adj_date, input.adj_type, input.amount, input.description || '');

      const adjId = Number(res.lastInsertRowid);
      const isAdd = input.adj_type === TXN_TYPE_CASH_ADD;

      if (isAdd) {
        conn
          .prepare(`
            UPDATE kb_bank_accounts 
            SET current_balance = current_balance + ? 
            WHERE account_id = 1 OR account_type = 2
          `)
          .run(input.amount);
      } else {
        conn
          .prepare(`
            UPDATE kb_bank_accounts 
            SET current_balance = current_balance - ? 
            WHERE account_id = 1 OR account_type = 2
          `)
          .run(input.amount);
      }

      const cashCoaId = this.getOrCreateCoaId(conn, '1010', 'Cash-in-Hand', 'ASSET');
      const equityCoaId = this.getOrCreateCoaId(conn, '3010', "Owner's Capital / Equity", 'EQUITY');
      const refNum = `CADJ-${String(adjId).padStart(4, '0')}`;
      const desc =
        input.description || (isAdd ? 'Cash Drawer Addition / Capital In' : 'Cash Drawer Reduction / Drawings');

      this.postDoubleEntry(conn, {
        entryNumber: `JV-${refNum}`,
        entryDate: input.adj_date,
        referenceNumber: refNum,
        notes: desc,
        debitCoaId: isAdd ? cashCoaId : equityCoaId,
        creditCoaId: isAdd ? equityCoaId : cashCoaId,
        amount: input.amount,
        debitNarration: desc,
        creditNarration: desc,
      });

      const row = conn
        .prepare('SELECT * FROM kb_cash_adjustments WHERE adj_id = ?')
        .get(adjId) as any;

      return {
        adj_id: row.adj_id,
        adj_date: row.adj_date,
        adj_type: row.adj_type,
        amount: Number(row.amount || 0),
        description: row.description || '',
        created_at: row.created_at || '',
      };
    });
  }

  public updateCashAdjustment(adjId: number, rawInput: AdjustCashInput): CashAdjustment {
    const input = AdjustCashSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const settingsRepo = new SettingsRepository(conn);
      settingsRepo.assertDateNotLocked(input.adj_date);
      const existing = conn
        .prepare('SELECT * FROM kb_cash_adjustments WHERE adj_id = ?')
        .get(adjId) as any;
      if (!existing) throw new Error(`Cash adjustment #${adjId} not found`);
      settingsRepo.assertDateNotLocked(existing.adj_date);

      conn
        .prepare(
          `UPDATE kb_cash_adjustments
           SET adj_date = ?, adj_type = ?, amount = ?, description = ?
           WHERE adj_id = ?`
        )
        .run(input.adj_date, input.adj_type, input.amount, input.description || '', adjId);

      const isAdd = input.adj_type === TXN_TYPE_CASH_ADD;
      const refNum = `CADJ-${String(adjId).padStart(4, '0')}`;
      const desc =
        input.description || (isAdd ? 'Cash Drawer Addition / Capital In' : 'Cash Drawer Reduction / Drawings');

      // Update corresponding double-entry journal voucher & sync COA balances
      deleteJournalsByReference(conn, refNum);

      const cashCoaId = this.getOrCreateCoaId(conn, '1010', 'Cash-in-Hand', 'ASSET');
      const equityCoaId = this.getOrCreateCoaId(conn, '3010', "Owner's Capital / Equity", 'EQUITY');
      this.postDoubleEntry(conn, {
        entryNumber: `JV-${refNum}`,
        entryDate: input.adj_date,
        referenceNumber: refNum,
        notes: desc,
        debitCoaId: isAdd ? cashCoaId : equityCoaId,
        creditCoaId: isAdd ? equityCoaId : cashCoaId,
        amount: input.amount,
        debitNarration: desc,
        creditNarration: desc,
      });

      this.syncAccountBalanceFromLedger(1);

      const row = conn
        .prepare('SELECT * FROM kb_cash_adjustments WHERE adj_id = ?')
        .get(adjId) as any;
      return {
        adj_id: row.adj_id,
        adj_date: row.adj_date,
        adj_type: row.adj_type,
        amount: Number(row.amount || 0),
        description: row.description || '',
        created_at: row.created_at || '',
      };
    });
  }

  public deleteCashAdjustment(adjId: number): boolean {
    const conn = this.getConn();

    return conn.transaction(() => {
      const existing = conn
        .prepare('SELECT adj_id, adj_date FROM kb_cash_adjustments WHERE adj_id = ?')
        .get(adjId) as any;
      if (!existing) return false;
      new SettingsRepository(conn).assertDateNotLocked(existing.adj_date);

      conn.prepare('DELETE FROM kb_cash_adjustments WHERE adj_id = ?').run(adjId);

      const refNum = `CADJ-${String(adjId).padStart(4, '0')}`;
      deleteJournalsByReference(conn, refNum);

      this.syncAccountBalanceFromLedger(1);
      return true;
    });
  }

  public toggleBankEntryReconciled(txnId: number): boolean {
    const conn = this.getConn();
    const cols = conn.prepare('PRAGMA table_info(kb_transactions)').all() as any[];
    if (!cols.some((c) => c.name === 'is_reconciled')) {
      conn.exec('ALTER TABLE kb_transactions ADD COLUMN is_reconciled INTEGER DEFAULT 0;');
    }
    const row = conn
      .prepare('SELECT COALESCE(is_reconciled, 0) as rec FROM kb_transactions WHERE txn_id = ?')
      .get(txnId) as any;
    if (!row) return false;
    const nextVal = Number(row.rec) === 1 ? 0 : 1;
    conn.prepare('UPDATE kb_transactions SET is_reconciled = ? WHERE txn_id = ?').run(nextVal, txnId);
    return nextVal === 1;
  }

  public deleteBankTransactionEntry(txnId: number): boolean {
    const conn = this.getConn();
    return conn.transaction(() => {
      const existing = conn
        .prepare('SELECT txn_id, txn_date, bank_account_id FROM kb_transactions WHERE txn_id = ?')
        .get(txnId) as any;
      if (!existing) return false;
      new SettingsRepository(conn).assertDateNotLocked(existing.txn_date);

      conn.prepare('UPDATE kb_transactions SET txn_status = 4 WHERE txn_id = ?').run(txnId);
      deleteJournalsByTxnId(conn, txnId);

      const activeAccounts = conn
        .prepare('SELECT account_id FROM kb_bank_accounts WHERE is_active = 1')
        .all() as any[];
      for (const a of activeAccounts) {
        this.syncAccountBalanceFromLedger(Number(a.account_id));
      }
      return true;
    });
  }

  public adjustBankBalance(rawInput: AdjustBankBalanceInput): { success: boolean; txn_id: number; ref_number: string } {
    const input = AdjustBankBalanceSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.adj_date);
      const bankRow = conn
        .prepare('SELECT account_id, account_name FROM kb_bank_accounts WHERE account_id = ?')
        .get(input.account_id) as any;
      if (!bankRow) throw new Error(`Bank account ${input.account_id} not found`);

      const isAdd = input.direction === 'ADD';
      const refNumber = `BADJ-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const txnType = isAdd ? TXN_TYPE_CASH_ADD : TXN_TYPE_CASH_REDUCE;
      const desc =
        input.description ||
        `${bankRow.account_name} Balance ${isAdd ? 'Increase' : 'Decrease'} (${input.reason})`;

      const insTxn = conn
        .prepare(`
          INSERT INTO kb_transactions (
            txn_type, txn_date, txn_cash_amount, txn_total_amount, txn_balance_amount,
            txn_ref_number_char, txn_status, bank_account_id, txn_description, txn_firm_id
          ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 1)
        `)
        .run(txnType, input.adj_date, input.amount, input.amount, refNumber, TXN_STATUS_PAID, input.account_id, desc);

      const txnId = Number(insTxn.lastInsertRowid);

      conn
        .prepare(
          `UPDATE kb_bank_accounts SET current_balance = current_balance ${isAdd ? '+' : '-'} ? WHERE account_id = ?`
        )
        .run(input.amount, input.account_id);

      const bankCoaId = this.getOrCreateCoaId(conn, '1020', 'Bank Accounts', 'ASSET');
      const offsetCoaId =
        input.reason === 'INTEREST'
          ? this.getOrCreateCoaId(conn, '4030', 'Bank Interest & Other Income', 'INCOME')
          : input.reason === 'CHARGES'
            ? this.getOrCreateCoaId(conn, '5050', 'Bank Charges & Fee Expense', 'EXPENSE')
            : this.getOrCreateCoaId(conn, '3010', "Owner's Capital / Equity", 'EQUITY');

      this.postDoubleEntry(conn, {
        entryNumber: `JV-${refNumber}`,
        entryDate: input.adj_date,
        referenceNumber: refNumber,
        txnId,
        notes: desc,
        debitCoaId: isAdd ? bankCoaId : offsetCoaId,
        creditCoaId: isAdd ? offsetCoaId : bankCoaId,
        amount: input.amount,
        debitNarration: desc,
        creditNarration: desc,
      });

      return { success: true, txn_id: txnId, ref_number: refNumber };
    });
  }

  public transferBankToBank(rawInput: BankTransferInput): { success: boolean; txn_id: number; ref_number: string } {
    const input = BankTransferSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.transfer_date);
      if (input.from_account_id === input.to_account_id) {
        throw new Error('Source and destination accounts cannot be identical');
      }

      const fromRow = conn
        .prepare('SELECT current_balance, account_name FROM kb_bank_accounts WHERE account_id = ?')
        .get(input.from_account_id) as any;
      if (!fromRow) throw new Error(`Source account ${input.from_account_id} not found`);

      const toRow = conn
        .prepare('SELECT current_balance, account_name FROM kb_bank_accounts WHERE account_id = ?')
        .get(input.to_account_id) as any;
      if (!toRow) throw new Error(`Destination account ${input.to_account_id} not found`);

      let prefixRow = conn
        .prepare('SELECT prefix_val, sequence_num FROM kb_prefix WHERE voucher_type = 25')
        .get() as any;
      if (!prefixRow) {
        conn.prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (25, ?, 1)').run('CNT-');
        prefixRow = { prefix_val: 'CNT-', sequence_num: 1 };
      }
      const refNumber = input.reference_number?.trim()
        ? input.reference_number.trim()
        : `${prefixRow.prefix_val}${String(prefixRow.sequence_num || 1).padStart(4, '0')}`;
      conn.prepare('UPDATE kb_prefix SET sequence_num = sequence_num + 1 WHERE voucher_type = 25').run();

      const desc = input.description || `Contra Transfer: ${fromRow.account_name} -> ${toRow.account_name}`;

      // Check if from_bank_account_id column exists cleanly
      const cols = conn.prepare('PRAGMA table_info(kb_transactions)').all() as any[];
      const hasFromCol = cols.some((c) => c.name === 'from_bank_account_id');

      const insTxn = hasFromCol
        ? conn
            .prepare(`
              INSERT INTO kb_transactions (
                txn_type, txn_date, txn_cash_amount, txn_total_amount, txn_balance_amount,
                txn_ref_number_char, txn_status, bank_account_id, from_bank_account_id, txn_description, txn_firm_id
              ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1)
            `)
            .run(
              TXN_TYPE_BANK_TO_BANK,
              input.transfer_date,
              input.amount,
              input.amount,
              refNumber,
              TXN_STATUS_PAID,
              input.to_account_id,
              input.from_account_id,
              desc
            )
        : conn
            .prepare(`
              INSERT INTO kb_transactions (
                txn_type, txn_date, txn_cash_amount, txn_total_amount, txn_balance_amount,
                txn_ref_number_char, txn_status, bank_account_id, txn_description, txn_firm_id
              ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 1)
            `)
            .run(
              TXN_TYPE_BANK_TO_BANK,
              input.transfer_date,
              input.amount,
              input.amount,
              refNumber,
              TXN_STATUS_PAID,
              input.to_account_id,
              desc
            );

      const txnId = Number(insTxn.lastInsertRowid);

      conn
        .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
        .run(input.amount, input.from_account_id);
      conn
        .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
        .run(input.amount, input.to_account_id);

      const cashCoaId = this.getOrCreateCoaId(conn, '1010', 'Cash-in-Hand', 'ASSET');
      const bankCoaId = this.getOrCreateCoaId(conn, '1020', 'Bank Accounts', 'ASSET');

      this.postDoubleEntry(conn, {
        entryNumber: `JV-${refNumber}`,
        entryDate: input.transfer_date,
        referenceNumber: refNumber,
        txnId,
        voucherType: 'CNTR',
        notes: desc,
        debitCoaId: input.to_account_id === 1 ? cashCoaId : bankCoaId,
        creditCoaId: input.from_account_id === 1 ? cashCoaId : bankCoaId,
        amount: input.amount,
        debitNarration: `Debit to ${toRow.account_name}`,
        creditNarration: `Credit from ${fromRow.account_name}`,
      });

      return { success: true, txn_id: txnId, ref_number: refNumber };
    });
  }

  public getAccountStatement(
    accountId: number,
    filter?: { startDate?: string; endDate?: string; search?: string; limit?: number; offset?: number }
  ): AccountStatementResult {
    const conn = this.getConn();
    const accountRow = conn
      .prepare(`
        SELECT account_id, COALESCE(NULLIF(account_name, ''), account_display_name) as account_name,
               account_display_name, bank_name, account_number, ifsc_code, upi_id,
               opening_balance, current_balance, account_type, is_default, is_active
        FROM kb_bank_accounts WHERE account_id = ?
      `)
      .get(accountId) as any;
    if (!accountRow) throw new Error(`Account ${accountId} not found`);

    const account: BankAccount = {
      account_id: accountRow.account_id,
      account_name: accountRow.account_name || 'Account',
      account_display_name: accountRow.account_display_name || accountRow.account_name || 'Account',
      bank_name: accountRow.bank_name || '',
      account_number: accountRow.account_number || '',
      ifsc_code: accountRow.ifsc_code || '',
      upi_id: accountRow.upi_id || '',
      opening_balance: Number(accountRow.opening_balance || 0),
      current_balance: Number(accountRow.current_balance || 0),
      account_type: accountRow.account_type === 2 ? 'CASH' : accountRow.account_type === 3 ? 'OD_LOAN' : 'BANK',
      is_default: Number(accountRow.is_default || 0),
      is_active: Number(accountRow.is_active || 1),
    };

    const rawEvents: Array<Omit<AccountStatementEntry, 'running_balance'> & { sortOrder: number }> = [];

    const cols = conn.prepare('PRAGMA table_info(kb_transactions)').all() as any[];
    const hasFromCol = cols.some((c) => c.name === 'from_bank_account_id');
    const hasIsDeleted = cols.some((c) => c.name === 'is_deleted');
    const hasIsReconciled = cols.some((c) => c.name === 'is_reconciled');
    const isCash = accountId === 1 || account.account_type === 'CASH';

    // 1. Indexed lookup for all non-deleted transactions touching this account (no correlated subquery)
    const txnSql = `
      SELECT t.txn_id, t.txn_type, t.txn_sub_type, t.txn_status, t.txn_date,
             t.txn_cash_amount, t.txn_total_amount, t.txn_balance_amount,
             t.txn_payment_type_id, t.txn_ref_number_char, t.txn_description, t.bank_account_id,
             ${hasFromCol ? 't.from_bank_account_id,' : 'NULL as from_bank_account_id,'}
             ${hasIsReconciled ? 'COALESCE(t.is_reconciled, 0) as is_reconciled,' : '0 as is_reconciled,'}
             t.cheque_number, n.full_name as party_name
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      WHERE t.txn_status != 4
        ${hasIsDeleted ? 'AND COALESCE(t.is_deleted, 0) = 0' : ''}
        AND COALESCE(t.cheque_number, '') = ''
        AND (
          t.bank_account_id = ?
          ${hasFromCol ? 'OR t.from_bank_account_id = ?' : ''}
          ${isCash ? 'OR (t.bank_account_id IS NULL AND COALESCE(t.txn_payment_type_id, 1) = 1)' : ''}
        )
      ORDER BY t.txn_date ASC, t.txn_id ASC
    `;

    const txnParams = hasFromCol ? [accountId, accountId] : [accountId];
    const txns = conn.prepare(txnSql).all(...txnParams) as any[];

    // Single chunked IN(...) lookup for linked Payment-In/Out settlements on bill/return rows (zero N+1)
    const billTxnIds = txns
      .filter(
        (t) =>
          t.txn_type === TXN_TYPE_SALE_INVOICE ||
          t.txn_type === TXN_TYPE_POS_SALE ||
          t.txn_type === TXN_TYPE_PURCHASE_BILL ||
          t.txn_type === TXN_TYPE_SALE_RETURN ||
          t.txn_type === TXN_TYPE_PURCHASE_RETURN
      )
      .map((t) => Number(t.txn_id))
      .filter((id) => id > 0);

    const linkedMap = new Map<number, number>();
    if (billTxnIds.length > 0) {
      const ltCols = conn.prepare('PRAGMA table_info(kb_linked_transactions)').all() as any[];
      const hasAnyLinked = ltCols.length > 0 && Boolean(conn.prepare('SELECT 1 FROM kb_linked_transactions LIMIT 1').get());
      if (hasAnyLinked) {
        const hasInv = ltCols.some((c) => c.name === 'invoice_txn_id');
        const hasAlloc = ltCols.some((c) => c.name === 'allocated_amount');
        const invExpr = hasInv ? 'COALESCE(lt.invoice_txn_id, lt.target_txn_id)' : 'lt.target_txn_id';
        const payExpr = hasInv ? 'COALESCE(lt.payment_txn_id, lt.source_txn_id)' : 'lt.source_txn_id';
        const amtExpr = hasAlloc
          ? 'COALESCE(NULLIF(lt.allocated_amount, 0), lt.linked_amount, 0)'
          : 'COALESCE(lt.linked_amount, 0)';
        const CHUNK = 900;
        for (let i = 0; i < billTxnIds.length; i += CHUNK) {
          const slice = billTxnIds.slice(i, i + CHUNK);
          const placeholders = slice.map(() => '?').join(',');
          const rows = conn
            .prepare(`
              SELECT ${invExpr} AS invoice_txn_id, COALESCE(SUM(${amtExpr}), 0) AS linked_settled
              FROM kb_linked_transactions lt
              JOIN kb_transactions pt ON pt.txn_id = ${payExpr}
              WHERE pt.txn_status != 4
                ${hasIsDeleted ? 'AND COALESCE(pt.is_deleted, 0) = 0' : ''}
                AND ${invExpr} IN (${placeholders})
              GROUP BY ${invExpr}
            `)
            .all(...slice) as Array<{ invoice_txn_id: number; linked_settled: number }>;
          for (const r of rows) {
            linkedMap.set(Number(r.invoice_txn_id), Number(r.linked_settled || 0));
          }
        }
      }
    }

    for (const t of txns) {
      const enriched = { ...t, linked_settled: linkedMap.get(Number(t.txn_id)) || 0 };
      const delta = this.resolveCashFlowDelta(enriched, accountId, isCash);
      if (!delta) continue;

      rawEvents.push({
        id: `TXN-${t.txn_id}-${delta.withdrawal > 0 ? 'W' : 'D'}`,
        txn_id: t.txn_id,
        txn_type: t.txn_type,
        adj_id: null,
        adj_type: null,
        is_reconciled: Number(t.is_reconciled) === 1,
        type_label: delta.typeLabel,
        ref_number: t.txn_ref_number_char || `#${t.txn_id}`,
        party_or_desc: t.party_name || t.txn_description || delta.typeLabel,
        entry_date: String(t.txn_date || '').slice(0, 10),
        deposit_amount: delta.deposit,
        withdrawal_amount: delta.withdrawal,
        sortOrder: t.txn_id,
      });
    }

    // 2. Cash Adjustments table (for Cash Drawer)
    if (isCash) {
      const cashAdjs = conn
        .prepare('SELECT adj_id, adj_date, adj_type, amount, description FROM kb_cash_adjustments ORDER BY adj_date ASC, adj_id ASC')
        .all() as any[];
      for (const a of cashAdjs) {
        const isAdd = a.adj_type === TXN_TYPE_CASH_ADD;
        rawEvents.push({
          id: `CADJ-${a.adj_id}`,
          txn_id: null,
          txn_type: a.adj_type,
          adj_id: Number(a.adj_id),
          adj_type: Number(a.adj_type),
          is_reconciled: true,
          type_label: isAdd ? 'Cash Add (+)' : 'Cash Reduce (-)',
          ref_number: `CADJ-${String(a.adj_id).padStart(4, '0')}`,
          party_or_desc: a.description || (isAdd ? 'Cash Added' : 'Cash Reduced'),
          entry_date: String(a.adj_date || '').slice(0, 10),
          deposit_amount: isAdd ? Number(a.amount || 0) : 0,
          withdrawal_amount: !isAdd ? Number(a.amount || 0) : 0,
          sortOrder: 100000 + a.adj_id,
        });
      }
    }

    // 3. Cleared Cheques settled through this Bank Account
    const clearedCheques = conn
      .prepare(`
        SELECT c.cheque_id, c.txn_id, c.cheque_number, c.direction, c.amount,
               COALESCE(c.cleared_date, c.cheque_date) as eff_date,
               n.full_name as party_name
        FROM kb_cheque_register c
        LEFT JOIN kb_names n ON c.party_id = n.name_id
        WHERE c.target_bank_id = ? AND c.status = ?
        ORDER BY eff_date ASC, c.cheque_id ASC
      `)
      .all(accountId, CHEQUE_STATUS_CLEARED) as any[];

    for (const c of clearedCheques) {
      const isInward = c.direction === 'INWARD';
      rawEvents.push({
        id: `CHQ-${c.cheque_id}`,
        txn_id: c.txn_id || null,
        txn_type: isInward ? TXN_TYPE_PAYMENT_IN : TXN_TYPE_PAYMENT_OUT,
        type_label: isInward ? 'Cheque Cleared (+)' : 'Cheque Paid (-)',
        ref_number: `CHQ-${c.cheque_number}`,
        party_or_desc: c.party_name || `Cheque #${c.cheque_number}`,
        entry_date: String(c.eff_date || '').slice(0, 10),
        deposit_amount: isInward ? Number(c.amount || 0) : 0,
        withdrawal_amount: !isInward ? Number(c.amount || 0) : 0,
        sortOrder: 200000 + c.cheque_id,
      });
    }

    // 4. Loan Transactions touching this bank/cash account
    const loanCols = conn.prepare('PRAGMA table_info(kb_loan_transactions)').all() as any[];
    const hasLoanBankCol = loanCols.some((c) => c.name === 'bank_account_id');
    if (hasLoanBankCol) {
      const loanTxns = conn
        .prepare(`
          SELECT lt.txn_id, lt.payment_date, lt.txn_kind, lt.principal_paid, lt.interest_paid, lt.ref_no, lt.notes,
                 l.account_name, l.loan_type
          FROM kb_loan_transactions lt
          JOIN kb_loans l ON lt.loan_id = l.loan_id
          WHERE lt.bank_account_id = ?
          ORDER BY lt.payment_date ASC, lt.txn_id ASC
        `)
        .all(accountId) as any[];
      for (const lt of loanTxns) {
        const total = addMoney(Number(lt.principal_paid || 0), Number(lt.interest_paid || 0));
        if (total <= 0) continue;
        const isInflow =
          lt.txn_kind === 'DISBURSAL' || lt.txn_kind === 'TOP_UP'
            ? lt.loan_type === 'BORROWED'
            : lt.loan_type === 'LENT';
        rawEvents.push({
          id: `LOAN-${lt.txn_id}`,
          txn_id: null,
          txn_type: null,
          type_label: lt.txn_kind === 'EMI' ? 'Loan EMI' : lt.txn_kind === 'TOP_UP' ? 'Loan Top-Up' : 'Loan Disbursal',
          ref_number: lt.ref_no || `LN-${lt.txn_id}`,
          party_or_desc: `${lt.account_name}${lt.notes ? ` (${lt.notes})` : ''}`,
          entry_date: String(lt.payment_date || '').slice(0, 10),
          deposit_amount: isInflow ? total : 0,
          withdrawal_amount: !isInflow ? total : 0,
          sortOrder: 300000 + lt.txn_id,
        });
      }
    }

    // Sort chronologically & compute exact paise-safe running balance
    rawEvents.sort((a, b) => {
      const cmp = a.entry_date.localeCompare(b.entry_date);
      if (cmp !== 0) return cmp;
      return a.sortOrder - b.sortOrder;
    });

    let running = roundMoney(account.opening_balance);
    let openingBeforeRange = running;
    let totalDeposits = 0;
    let totalWithdrawals = 0;
    const allWithRunning: AccountStatementEntry[] = rawEvents.map((ev) => {
      running = subMoney(addMoney(running, ev.deposit_amount), ev.withdrawal_amount);
      return {
        id: ev.id,
        txn_id: ev.txn_id,
        txn_type: ev.txn_type,
        adj_id: ev.adj_id ?? null,
        adj_type: ev.adj_type ?? null,
        is_reconciled: ev.is_reconciled ?? false,
        type_label: ev.type_label,
        ref_number: ev.ref_number,
        party_or_desc: ev.party_or_desc,
        entry_date: ev.entry_date,
        deposit_amount: roundMoney(ev.deposit_amount),
        withdrawal_amount: roundMoney(ev.withdrawal_amount),
        running_balance: running,
      };
    });

    const startDate = filter?.startDate?.trim() || '';
    const endDate = filter?.endDate?.trim() || '';
    const searchQ = filter?.search?.trim().toLowerCase() || '';

    if (startDate) {
      for (const e of allWithRunning) {
        if (e.entry_date < startDate) {
          openingBeforeRange = e.running_balance;
        } else {
          break;
        }
      }
    }

    const filtered = allWithRunning.filter((e) => {
      if (startDate && e.entry_date < startDate) return false;
      if (endDate && e.entry_date > endDate) return false;
      if (searchQ) {
        const match =
          e.type_label.toLowerCase().includes(searchQ) ||
          e.ref_number.toLowerCase().includes(searchQ) ||
          e.party_or_desc.toLowerCase().includes(searchQ);
        if (!match) return false;
      }
      return true;
    });

    for (const e of filtered) {
      totalDeposits = addMoney(totalDeposits, e.deposit_amount);
      totalWithdrawals = addMoney(totalWithdrawals, e.withdrawal_amount);
    }

    const trueClosingBalance = roundMoney(running);
    const isReadOnlyConn = typeof (conn as any).isReadOnly === 'function' ? Boolean((conn as any).isReadOnly()) : false;
    if (!isReadOnlyConn && Math.abs(trueClosingBalance - Number(accountRow.current_balance || 0)) > 0.01) {
      conn
        .prepare('UPDATE kb_bank_accounts SET current_balance = ? WHERE account_id = ?')
        .run(trueClosingBalance, accountId);
    }

    // Newest first with strict LIMIT + OFFSET pagination
    const newestFirst = filtered.reverse();
    const totalCount = newestFirst.length;
    const rawLimit = filter?.limit != null && Number(filter.limit) > 0 ? Math.floor(Number(filter.limit)) : 200;
    const limit = Math.min(rawLimit, 100000);
    const offset = Math.max(0, Math.floor(Number(filter?.offset || 0)));
    const pagedEntries = newestFirst.slice(offset, offset + limit);

    return {
      account: { ...account, current_balance: trueClosingBalance },
      openingBalance: roundMoney(account.opening_balance),
      closingBalance: trueClosingBalance,
      totalDeposits: roundMoney(totalDeposits),
      totalWithdrawals: roundMoney(totalWithdrawals),
      entries: pagedEntries,
      totalCount,
      hasMore: offset + pagedEntries.length < totalCount,
      openingBeforeRange: roundMoney(openingBeforeRange),
      hasAnyEntries: allWithRunning.length > 0,
    };
  }

  public createChequeEntry(rawInput: CreateChequeInput): ChequeRecord {
    const input = CreateChequeSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const res = conn
        .prepare(`
          INSERT INTO kb_cheque_register (
            party_id, cheque_number, cheque_date, bank_name,
            direction, amount, status, target_bank_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          input.party_id ?? null,
          input.cheque_number.trim(),
          input.cheque_date,
          input.bank_name || '',
          input.direction,
          input.amount,
          CHEQUE_STATUS_PENDING,
          input.target_bank_id ?? null
        );

      const chequeId = Number(res.lastInsertRowid);
      const list = this.listCheques();
      const found = list.find((c) => c.cheque_id === chequeId);
      if (!found) throw new Error('Created cheque could not be loaded');
      return found;
    });
  }

  public listCheques(filter?: { status?: number; direction?: 'INWARD' | 'OUTWARD'; party_id?: number }): ChequeRecord[] {
    const conn = this.getConn();
    const where: string[] = ['1=1'];
    const params: any[] = [];

    if (filter?.status) {
      where.push('c.status = ?');
      params.push(filter.status);
    }
    if (filter?.direction) {
      where.push('c.direction = ?');
      params.push(filter.direction);
    }
    if (filter?.party_id) {
      where.push('c.party_id = ?');
      params.push(filter.party_id);
    }

    const query = `
      SELECT 
        c.cheque_id,
        c.txn_id,
        c.party_id,
        n.full_name as party_name,
        c.cheque_number,
        c.cheque_date,
        c.bank_name,
        c.direction,
        c.amount,
        c.status,
        c.target_bank_id,
        b.account_name as target_bank_name,
        c.cleared_date,
        c.bounce_reason,
        c.created_at
      FROM kb_cheque_register c
      LEFT JOIN kb_names n ON c.party_id = n.name_id
      LEFT JOIN kb_bank_accounts b ON c.target_bank_id = b.account_id
      WHERE ${where.join(' AND ')}
      ORDER BY c.cheque_date DESC, c.cheque_id DESC
    `;

    const rows = conn.prepare(query).all(...params) as any[];
    return rows.map((r) => ({
      cheque_id: r.cheque_id,
      txn_id: r.txn_id,
      party_id: r.party_id,
      party_name: r.party_name || 'Counter Party',
      cheque_number: r.cheque_number,
      cheque_date: r.cheque_date,
      bank_name: r.bank_name || '',
      direction: r.direction,
      amount: Number(r.amount || 0),
      status: r.status as 1 | 2 | 3 | 4,
      target_bank_id: r.target_bank_id,
      target_bank_name: r.target_bank_name || '',
      cleared_date: r.cleared_date,
      bounce_reason: r.bounce_reason,
      created_at: r.created_at || '',
    }));
  }

  public updateChequeStatus(rawInput: UpdateChequeStatusInput): boolean {
    const input = UpdateChequeStatusSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const cheque = conn
        .prepare('SELECT * FROM kb_cheque_register WHERE cheque_id = ?')
        .get(input.cheque_id) as any;
      if (!cheque) throw new Error(`Cheque ${input.cheque_id} not found`);

      const prevStatus = cheque.status;
      const newStatus = input.new_status;
      const targetBankId = input.target_bank_id || cheque.target_bank_id || 1;
      const clearedDate = input.cleared_date || todayLocalYMD();
      new SettingsRepository(conn).assertDateNotLocked(clearedDate);

      if (newStatus === CHEQUE_STATUS_CLEARED && prevStatus !== CHEQUE_STATUS_CLEARED) {
        if (cheque.direction === 'INWARD') {
          conn
            .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
            .run(cheque.amount, targetBankId);
        } else {
          conn
            .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
            .run(cheque.amount, targetBankId);
        }

        conn
          .prepare(`
            UPDATE kb_cheque_register 
            SET status = ?, target_bank_id = ?, cleared_date = ?, bounce_reason = NULL 
            WHERE cheque_id = ?
          `)
          .run(CHEQUE_STATUS_CLEARED, targetBankId, clearedDate, input.cheque_id);

        const bankCoaId =
          targetBankId === 1
            ? this.getOrCreateCoaId(conn, '1010', 'Cash-in-Hand', 'ASSET')
            : this.getOrCreateCoaId(conn, '1020', 'Bank Accounts', 'ASSET');
        const chqHandCoaId = this.getOrCreateCoaId(conn, '1015', 'Cheques in Hand', 'ASSET');
        const desc = `Cheque #${cheque.cheque_number} cleared (${cheque.direction})`;

        this.postDoubleEntry(conn, {
          entryNumber: `JV-CHQCLR-${cheque.cheque_id}`,
          entryDate: clearedDate,
          referenceNumber: `CHQ-${cheque.cheque_number}`,
          txnId: cheque.txn_id || null,
          notes: desc,
          debitCoaId: cheque.direction === 'INWARD' ? bankCoaId : chqHandCoaId,
          creditCoaId: cheque.direction === 'INWARD' ? chqHandCoaId : bankCoaId,
          amount: Number(cheque.amount || 0),
          debitNarration: desc,
          creditNarration: desc,
        });

        return true;
      }

      if (newStatus === CHEQUE_STATUS_BOUNCED) {
        if (prevStatus === CHEQUE_STATUS_CLEARED) {
          if (cheque.direction === 'INWARD') {
            conn
              .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
              .run(cheque.amount, targetBankId);
          } else {
            conn
              .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
              .run(cheque.amount, targetBankId);
          }
        }

        if (cheque.direction === 'INWARD' || cheque.direction === 'OUTWARD') {
          if (cheque.party_id) {
            if (cheque.direction === 'INWARD') {
              conn
                .prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?')
                .run(cheque.amount, cheque.party_id);
            } else {
              conn
                .prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?')
                .run(cheque.amount, cheque.party_id);
            }
          }

          if (cheque.txn_id) {
            const pId = Number(cheque.txn_id);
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
              .all(...(hasPayCol ? [pId, pId, pId] : [pId, pId])) as any[];

            const seenLinkIds = new Set<number>();
            for (const l of links) {
              const lid = Number(l.link_id || 0);
              if (lid > 0) {
                if (seenLinkIds.has(lid)) continue;
                seenLinkIds.add(lid);
              }
              const invId =
                hasPayCol && l.invoice_txn_id && Number(l.invoice_txn_id) !== pId
                  ? Number(l.invoice_txn_id)
                  : Number(l.source_txn_id) === pId
                    ? Number(l.target_txn_id)
                    : Number(l.source_txn_id);
              const allocAmt = Number(l.alloc_amt || 0);
              if (!invId || allocAmt <= 0) continue;

              const inv = conn
                .prepare('SELECT txn_balance_amount, txn_cash_amount, txn_total_amount FROM kb_transactions WHERE txn_id = ?')
                .get(invId) as any;

              if (inv) {
                // NEVER subtract allocated_amount from billing-time inv.txn_cash_amount!
                const total = Number(inv.txn_total_amount || 0);
                const restoredBalance = Math.max(0, Math.min(total, Number(inv.txn_balance_amount || 0) + allocAmt));
                const restoredStatus =
                  restoredBalance <= 0.001
                    ? TXN_STATUS_PAID
                    : restoredBalance >= total - 0.01
                      ? TXN_STATUS_UNPAID
                      : TXN_STATUS_PARTIAL;

                conn
                  .prepare('UPDATE kb_transactions SET txn_balance_amount = ?, txn_status = ? WHERE txn_id = ?')
                  .run(restoredBalance, restoredStatus, invId);
              }
            }

            conn
              .prepare("UPDATE kb_transactions SET txn_status = 4, txn_description = COALESCE(txn_description, '') || ' [CHEQUE BOUNCED]' WHERE txn_id = ?")
              .run(cheque.txn_id);
          }
        }

        conn
          .prepare(`
            UPDATE kb_cheque_register 
            SET status = ?, bounce_reason = ? 
            WHERE cheque_id = ?
          `)
          .run(CHEQUE_STATUS_BOUNCED, input.bounce_reason || 'Cheque dishonored / funds insufficient', input.cheque_id);

        // Reverse/delete both initial Payment cheque JV (1015) and any cleared-cheque JV
        deleteJournalEntriesWhere(conn, 'entry_number = ?', [`JV-CHQCLR-${cheque.cheque_id}`]);
        if (cheque.txn_id) {
          deleteJournalsByTxnId(conn, Number(cheque.txn_id));
        }

        return true;
      }

      conn
        .prepare('UPDATE kb_cheque_register SET status = ?, target_bank_id = ? WHERE cheque_id = ?')
        .run(newStatus, targetBankId, input.cheque_id);

      return true;
    });
  }

  public updateChequeEntry(
    chequeId: number,
    data: Partial<CreateChequeInput>
  ): ChequeRecord {
    const conn = this.getConn();
    return conn.transaction(() => {
      const existing = conn
        .prepare('SELECT * FROM kb_cheque_register WHERE cheque_id = ?')
        .get(chequeId) as any;
      if (!existing) throw new Error(`Cheque #${chequeId} not found`);

      conn
        .prepare(`
          UPDATE kb_cheque_register SET
            cheque_number = ?,
            cheque_date = ?,
            bank_name = ?,
            direction = ?,
            amount = ?,
            party_id = ?,
            target_bank_id = ?
          WHERE cheque_id = ?
        `)
        .run(
          data.cheque_number ?? existing.cheque_number,
          data.cheque_date ?? existing.cheque_date,
          data.bank_name ?? existing.bank_name,
          data.direction ?? existing.direction,
          data.amount ?? existing.amount,
          data.party_id !== undefined ? data.party_id : existing.party_id,
          data.target_bank_id !== undefined ? data.target_bank_id : existing.target_bank_id,
          chequeId
        );

      if (existing.target_bank_id && existing.status === CHEQUE_STATUS_CLEARED) {
        this.syncAccountBalanceFromLedger(Number(existing.target_bank_id));
      }
      if (data.target_bank_id && data.target_bank_id !== existing.target_bank_id) {
        this.syncAccountBalanceFromLedger(Number(data.target_bank_id));
      }

      const row = conn
        .prepare(`
          SELECT c.*, n.full_name as party_name, b.account_name as target_bank_name
          FROM kb_cheque_register c
          LEFT JOIN kb_names n ON c.party_id = n.name_id
          LEFT JOIN kb_bank_accounts b ON c.target_bank_id = b.account_id
          WHERE c.cheque_id = ?
        `)
        .get(chequeId) as any;
      return {
        cheque_id: row.cheque_id,
        txn_id: row.txn_id,
        party_id: row.party_id,
        party_name: row.party_name || '',
        cheque_number: row.cheque_number,
        cheque_date: row.cheque_date,
        bank_name: row.bank_name || '',
        direction: row.direction,
        amount: Number(row.amount || 0),
        status: row.status,
        target_bank_id: row.target_bank_id,
        target_bank_name: row.target_bank_name || '',
        cleared_date: row.cleared_date,
        bounce_reason: row.bounce_reason,
        created_at: row.created_at || '',
      };
    });
  }

  public deleteChequeEntry(chequeId: number): boolean {
    const conn = this.getConn();
    return conn.transaction(() => {
      const existing = conn
        .prepare('SELECT cheque_id, txn_id, cheque_date, status, target_bank_id FROM kb_cheque_register WHERE cheque_id = ?')
        .get(chequeId) as any;
      if (!existing) return false;
      new SettingsRepository(conn).assertDateNotLocked(existing.cheque_date);

      deleteJournalEntriesWhere(conn, 'entry_number = ?', [`JV-CHQCLR-${chequeId}`]);
      conn.prepare('DELETE FROM kb_cheque_register WHERE cheque_id = ?').run(chequeId);
      if (existing.status === CHEQUE_STATUS_CLEARED && existing.target_bank_id) {
        this.syncAccountBalanceFromLedger(Number(existing.target_bank_id));
      }
      return true;
    });
  }
}
