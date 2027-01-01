import { getDatabaseConnection, SQLiteConnection } from '../connection';
import {
  ACCOUNTING_VOUCHER_META,
  AccountingAuditLogItem,
  AccountingVoucherKind,
  AccountCategory,
  AccountLedgerLine,
  BankReconciliationResult,
  ChartOfAccount,
  CreateAccountInput,
  CreateAccountSchema,
  CreateJournalEntryInput,
  CreateJournalEntrySchema,
  DayBookItem,
  FinancialLineItem,
  FinancialStatementsResult,
  JournalEntry,
  TrialBalanceItem,
  TrialBalanceResult,
} from '../../../src/types/ledger';
import {
  TXN_TYPE_BANK_TO_BANK,
  TXN_TYPE_EXPENSE,
  TXN_TYPE_JOURNAL_ENTRY,
  TXN_TYPE_PAYMENT_IN,
  TXN_TYPE_PAYMENT_OUT,
  TXN_TYPE_POS_SALE,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_RETURN,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_RETURN,
} from '../../../src/types/transaction';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { recordJournalGraphLazy, recordSyncMutationLazy } from './sync-hook';
import { SettingsRepository } from './settings.repo';
import { BankingRepository } from './banking.repo';
import { isInterStateGstSupply } from '../../../src/utils/gst-calculator';
import {
  cleanYMD,
  recalculateCoaCurrentBalance,
  repairCoaMetadata,
  syncOpeningBalanceJournals,
  todayLocalYMD,
} from './ledger-posting';

const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

export class LedgerRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private logAudit(
    entityType: 'VOUCHER' | 'ACCOUNT' | 'BRS',
    entityId: number,
    voucherNumber: string,
    action: 'CREATED' | 'EDITED' | 'DELETED' | 'CANCELLED' | 'RECONCILED',
    beforeState: any,
    afterState: any,
    userName?: string
  ): void {
    const conn = this.getConn();
    const actor = ActivityLoggerService.getCurrentActor(conn);
    const resolvedName = userName || actor.userName;
    conn
      .prepare(`
        INSERT INTO accounting_audit_log (
          entity_type, entity_id, voucher_number, action, before_state_json, after_state_json, user_id, user_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        entityType,
        entityId,
        voucherNumber || '',
        action,
        beforeState ? JSON.stringify(beforeState) : '',
        afterState ? JSON.stringify(afterState) : '',
        actor.userId ?? 1,
        resolvedName
      );

    const mappedAction =
      action === 'CREATED'
        ? 'CREATE'
        : action === 'DELETED' || action === 'CANCELLED'
          ? 'DELETE'
          : 'UPDATE';
    ActivityLoggerService.log(
      {
        actionType: mappedAction,
        moduleName: 'Accounting',
        description: `${action} ${entityType} ${voucherNumber || `#${entityId}`}`,
        entityType: entityType.toLowerCase(),
        entityId: voucherNumber || entityId,
      },
      conn
    );
  }

  private applyLineBalanceDelta(
    accountId: number,
    debit: number,
    credit: number,
    reverse = false
  ): void {
    const conn = this.getConn();
    const acc = conn
      .prepare('SELECT account_type FROM chart_of_accounts WHERE account_id = ?')
      .get(accountId) as { account_type?: string } | undefined;
    if (!acc) return;

    const sign = reverse ? -1 : 1;
    const isDebitNormal = acc.account_type === 'ASSET' || acc.account_type === 'EXPENSE';
    const delta = isDebitNormal ? sign * (debit - credit) : sign * (credit - debit);

    conn
      .prepare('UPDATE chart_of_accounts SET current_balance = ROUND(current_balance + ?, 2) WHERE account_id = ?')
      .run(round2(delta), accountId);
  }

  private getNextVoucherNumber(kind: AccountingVoucherKind): string {
    const conn = this.getConn();
    const meta = ACCOUNTING_VOUCHER_META[kind] || ACCOUNTING_VOUCHER_META.JV;

    let prefixRow = conn
      .prepare('SELECT prefix_val, sequence_num FROM kb_prefix WHERE voucher_type = ?')
      .get(meta.prefixVoucherType) as any;

    if (!prefixRow) {
      conn
        .prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (?, ?, 1)')
        .run(meta.prefixVoucherType, meta.prefix);
      prefixRow = { prefix_val: meta.prefix, sequence_num: 1 };
    }

    let seq = prefixRow.sequence_num || 1;
    let candidate = `${prefixRow.prefix_val}${String(seq).padStart(4, '0')}`;
    while (conn.prepare('SELECT entry_id FROM journal_entries WHERE entry_number = ?').get(candidate)) {
      seq += 1;
      candidate = `${prefixRow.prefix_val}${String(seq).padStart(4, '0')}`;
    }

    conn
      .prepare('UPDATE kb_prefix SET sequence_num = ? WHERE voucher_type = ?')
      .run(seq + 1, meta.prefixVoucherType);

    return candidate;
  }

  public listChartOfAccounts(): ChartOfAccount[] {
    const conn = this.getConn();
    syncOpeningBalanceJournals(conn);

    const accIds = conn
      .prepare('SELECT account_id FROM chart_of_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0')
      .all() as Array<{ account_id: number }>;
    const liveCoaBalances = new Map<number, number>();
    for (const row of accIds) {
      const id = Number(row.account_id);
      const bal = recalculateCoaCurrentBalance(conn, id);
      if (bal !== null) liveCoaBalances.set(id, bal);
    }

    const rows = conn
      .prepare(`
        SELECT account_id, account_code, account_name, account_type,
               COALESCE(account_group, '') as account_group,
               COALESCE(sub_group, '') as sub_group,
               COALESCE(schedule_iii_head, '') as schedule_iii_head,
               parent_account_id,
               COALESCE(opening_balance, 0) as opening_balance,
               COALESCE(opening_balance_type, 'DEBIT') as opening_balance_type,
               current_balance,
               bank_account_id,
               COALESCE(description, '') as description,
               is_system, is_active
        FROM chart_of_accounts
        WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0
        ORDER BY account_code ASC
      `)
      .all() as any[];

    return rows.map((r) => ({
      account_id: r.account_id,
      account_code: r.account_code,
      account_name: r.account_name,
      account_type: r.account_type as AccountCategory,
      account_group: r.account_group || r.account_type,
      sub_group: r.sub_group || '',
      schedule_iii_head: r.schedule_iii_head || '',
      parent_account_id: r.parent_account_id,
      opening_balance: round2(r.opening_balance),
      opening_balance_type: r.opening_balance_type === 'CREDIT' ? 'CREDIT' : 'DEBIT',
      current_balance: liveCoaBalances.has(Number(r.account_id))
        ? liveCoaBalances.get(Number(r.account_id))!
        : round2(r.current_balance),
      bank_account_id: r.bank_account_id ?? null,
      description: r.description || '',
      is_system: Number(r.is_system || 0),
      is_active: Number(r.is_active || 1),
    }));
  }

  public createAccount(rawInput: CreateAccountInput): ChartOfAccount {
    const input = CreateAccountSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const opening = round2(input.opening_balance || 0);
      const res = conn
        .prepare(`
          INSERT INTO chart_of_accounts (
            account_code, account_name, account_type, account_group, sub_group,
            schedule_iii_head, parent_account_id, opening_balance, opening_balance_type,
            current_balance, description, is_system, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 1)
        `)
        .run(
          input.account_code.trim(),
          input.account_name.trim(),
          input.account_type,
          input.account_group || '',
          input.sub_group || '',
          input.schedule_iii_head || '',
          input.parent_account_id || null,
          opening,
          input.opening_balance_type || 'DEBIT',
          input.description || ''
        );

      const newId = Number(res.lastInsertRowid);

      // Keep double-entry Trial Balance strict equality if an opening balance is supplied
      if (opening > 0) {
        const isDebit =
          input.opening_balance_type
            ? input.opening_balance_type === 'DEBIT'
            : input.account_type === 'ASSET' || input.account_type === 'EXPENSE';
        const offsetAccountRow = conn
          .prepare("SELECT account_id FROM chart_of_accounts WHERE account_code IN ('3020', '3010') ORDER BY account_id DESC LIMIT 1")
          .get() as { account_id?: number } | undefined;
        const offsetId = offsetAccountRow?.account_id || 9;

        const jvNum = `OB-ACC-${newId}`;
        const jRes = conn
          .prepare(`
            INSERT INTO journal_entries (voucher_type, entry_number, entry_date, reference_number, notes)
            VALUES ('JV', ?, '1970-01-01', ?, ?)
          `)
          .run(jvNum, jvNum, `Opening Balance for ${input.account_name.trim()}`);
        const entryId = Number(jRes.lastInsertRowid);

        const insLine = conn.prepare(`
          INSERT INTO journal_entry_lines (entry_id, account_id, debit_amount, credit_amount, narration)
          VALUES (?, ?, ?, ?, ?)
        `);

        if (isDebit) {
          insLine.run(entryId, newId, opening, 0, 'Opening Balance');
          insLine.run(entryId, offsetId, 0, opening, `Opening Balance offset: ${input.account_name.trim()}`);
          this.applyLineBalanceDelta(newId, opening, 0);
          this.applyLineBalanceDelta(offsetId, 0, opening);
        } else {
          insLine.run(entryId, newId, 0, opening, 'Opening Balance');
          insLine.run(entryId, offsetId, opening, 0, `Opening Balance offset: ${input.account_name.trim()}`);
          this.applyLineBalanceDelta(newId, 0, opening);
          this.applyLineBalanceDelta(offsetId, opening, 0);
        }
      }

      const row = conn.prepare('SELECT * FROM chart_of_accounts WHERE account_id = ?').get(newId) as any;
      const created: ChartOfAccount = {
        account_id: row.account_id,
        account_code: row.account_code,
        account_name: row.account_name,
        account_type: row.account_type as AccountCategory,
        account_group: row.account_group || '',
        sub_group: row.sub_group || '',
        schedule_iii_head: row.schedule_iii_head || '',
        parent_account_id: row.parent_account_id,
        opening_balance: round2(row.opening_balance),
        opening_balance_type: row.opening_balance_type === 'CREDIT' ? 'CREDIT' : 'DEBIT',
        current_balance: round2(row.current_balance),
        description: row.description || '',
        is_system: 0,
        is_active: 1,
      };

      this.logAudit('ACCOUNT', newId, row.account_code, 'CREATED', null, created);
      recordSyncMutationLazy({ tableName: 'chart_of_accounts', pkValue: newId, operation: 'UPSERT' }, conn);
      return created;
    });
  }

  public updateAccount(accountId: number, updates: Partial<CreateAccountInput>): ChartOfAccount {
    const conn = this.getConn();
    return conn.transaction(() => {
      const before = conn.prepare('SELECT * FROM chart_of_accounts WHERE account_id = ?').get(accountId) as any;
      if (!before) throw new Error(`Account #${accountId} not found`);

      conn
        .prepare(`
          UPDATE chart_of_accounts SET
            account_name = COALESCE(?, account_name),
            account_group = COALESCE(?, account_group),
            sub_group = COALESCE(?, sub_group),
            schedule_iii_head = COALESCE(?, schedule_iii_head),
            description = COALESCE(?, description)
          WHERE account_id = ?
        `)
        .run(
          updates.account_name?.trim() || null,
          updates.account_group ?? null,
          updates.sub_group ?? null,
          updates.schedule_iii_head ?? null,
          updates.description ?? null,
          accountId
        );

      const after = conn.prepare('SELECT * FROM chart_of_accounts WHERE account_id = ?').get(accountId) as any;
      this.logAudit('ACCOUNT', accountId, after.account_code, 'EDITED', before, after);
      recordSyncMutationLazy({ tableName: 'chart_of_accounts', pkValue: accountId, operation: 'UPSERT' }, conn);
      return {
        account_id: after.account_id,
        account_code: after.account_code,
        account_name: after.account_name,
        account_type: after.account_type as AccountCategory,
        account_group: after.account_group || '',
        sub_group: after.sub_group || '',
        schedule_iii_head: after.schedule_iii_head || '',
        parent_account_id: after.parent_account_id,
        opening_balance: round2(after.opening_balance),
        opening_balance_type: after.opening_balance_type === 'CREDIT' ? 'CREDIT' : 'DEBIT',
        current_balance: round2(after.current_balance),
        description: after.description || '',
        is_system: Number(after.is_system || 0),
        is_active: Number(after.is_active || 1),
      };
    });
  }

  public getJournalEntryById(entryId: number): JournalEntry | null {
    const conn = this.getConn();
    const header = conn
      .prepare('SELECT * FROM journal_entries WHERE entry_id = ? AND COALESCE(is_deleted, 0) = 0')
      .get(entryId) as any;
    if (!header) return null;

    const lines = conn
      .prepare(`
        SELECT l.*, a.account_code, a.account_name, a.account_type
        FROM journal_entry_lines l
        LEFT JOIN chart_of_accounts a ON l.account_id = a.account_id
        WHERE l.entry_id = ?
        ORDER BY l.line_id ASC
      `)
      .all(entryId) as any[];

    const totalDebit = round2(lines.reduce((acc, l) => acc + Number(l.debit_amount || 0), 0));
    const totalCredit = round2(lines.reduce((acc, l) => acc + Number(l.credit_amount || 0), 0));

    return {
      entry_id: header.entry_id,
      entry_number: header.entry_number,
      voucher_type: (header.voucher_type || 'JV') as AccountingVoucherKind,
      entry_date: header.entry_date,
      reference_number: header.reference_number || '',
      txn_id: header.txn_id ?? null,
      party_id: header.party_id ?? null,
      party_name: header.party_name || '',
      notes: header.notes || '',
      is_cancelled: Number(header.is_cancelled || 0),
      total_debit: totalDebit,
      total_credit: totalCredit,
      lines: lines.map((sl) => ({
        line_id: sl.line_id,
        entry_id: sl.entry_id,
        account_id: sl.account_id,
        account_code: sl.account_code,
        account_name: sl.account_name,
        account_type: sl.account_type as AccountCategory,
        debit_amount: round2(sl.debit_amount),
        credit_amount: round2(sl.credit_amount),
        narration: sl.narration || '',
        cost_center: sl.cost_center || '',
        party_bill_ref: sl.party_bill_ref || '',
        reconciled_date: sl.reconciled_date || null,
        bank_ref_no: sl.bank_ref_no || '',
      })),
      created_at: header.created_at,
    };
  }

  public createManualJournalEntry(rawInput: CreateJournalEntryInput): JournalEntry {
    const input = CreateJournalEntrySchema.parse(rawInput);
    const conn = this.getConn();
    const voucherType = (input.voucher_type || 'JV') as AccountingVoucherKind;

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.entry_date);
      const entryNumber = this.getNextVoucherNumber(voucherType);

      const res = conn
        .prepare(`
          INSERT INTO journal_entries (
            voucher_type, entry_number, entry_date, reference_number, party_id, party_name, notes, is_cancelled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
        `)
        .run(
          voucherType,
          entryNumber,
          input.entry_date,
          input.reference_number || '',
          input.party_id || null,
          input.party_name || '',
          input.notes || ''
        );

      const entryId = Number(res.lastInsertRowid);

      const insertLineStmt = conn.prepare(`
        INSERT INTO journal_entry_lines (
          entry_id, account_id, debit_amount, credit_amount, narration, cost_center, party_bill_ref
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const line of input.lines) {
        const debit = round2(line.debit_amount || 0);
        const credit = round2(line.credit_amount || 0);
        insertLineStmt.run(
          entryId,
          line.account_id,
          debit,
          credit,
          line.narration || '',
          line.cost_center || '',
          line.party_bill_ref || ''
        );
        this.applyLineBalanceDelta(line.account_id, debit, credit, false);
      }

      const saved = this.getJournalEntryById(entryId)!;
      this.logAudit('VOUCHER', entryId, saved.entry_number, 'CREATED', null, saved);
      recordJournalGraphLazy(entryId, conn, 'UPSERT');
      return saved;
    });
  }

  public updateJournalEntry(entryId: number, rawInput: CreateJournalEntryInput): JournalEntry {
    const input = CreateJournalEntrySchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const settingsRepo = new SettingsRepository(conn);
      settingsRepo.assertDateNotLocked(input.entry_date);
      const before = this.getJournalEntryById(entryId);
      if (!before) throw new Error(`Voucher #${entryId} not found`);
      settingsRepo.assertDateNotLocked(before.entry_date);
      if (before.txn_id) throw new Error('System-linked bill vouchers cannot be edited here. Edit the source bill instead.');

      // Reverse existing line effects
      for (const oldLine of before.lines) {
        this.applyLineBalanceDelta(oldLine.account_id, oldLine.debit_amount, oldLine.credit_amount, true);
      }

      conn.prepare('DELETE FROM journal_entry_lines WHERE entry_id = ?').run(entryId);

      const nextType = (input.voucher_type || before.voucher_type || 'JV') as AccountingVoucherKind;
      conn
        .prepare(`
          UPDATE journal_entries SET
            voucher_type = ?,
            entry_date = ?,
            reference_number = ?,
            party_id = ?,
            party_name = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE entry_id = ?
        `)
        .run(
          nextType,
          input.entry_date,
          input.reference_number || '',
          input.party_id || null,
          input.party_name || '',
          input.notes || '',
          entryId
        );

      const insertLineStmt = conn.prepare(`
        INSERT INTO journal_entry_lines (
          entry_id, account_id, debit_amount, credit_amount, narration, cost_center, party_bill_ref
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const line of input.lines) {
        const debit = round2(line.debit_amount || 0);
        const credit = round2(line.credit_amount || 0);
        insertLineStmt.run(
          entryId,
          line.account_id,
          debit,
          credit,
          line.narration || '',
          line.cost_center || '',
          line.party_bill_ref || ''
        );
        this.applyLineBalanceDelta(line.account_id, debit, credit, false);
      }

      const after = this.getJournalEntryById(entryId)!;
      this.logAudit('VOUCHER', entryId, after.entry_number, 'EDITED', before, after);
      recordJournalGraphLazy(entryId, conn, 'UPSERT');
      return after;
    });
  }

  public deleteJournalEntry(entryId: number): boolean {
    const conn = this.getConn();
    return conn.transaction(() => {
      const before = this.getJournalEntryById(entryId);
      if (!before) return false;
      new SettingsRepository(conn).assertDateNotLocked(before.entry_date);
      if (before.txn_id) {
        throw new Error('Linked operational voucher cannot be deleted directly from General Ledger.');
      }

      for (const oldLine of before.lines) {
        this.applyLineBalanceDelta(oldLine.account_id, oldLine.debit_amount, oldLine.credit_amount, true);
      }

      this.logAudit('VOUCHER', entryId, before.entry_number, 'DELETED', before, null);
      const jvRow = conn.prepare('SELECT sync_uuid FROM journal_entries WHERE entry_id = ?').get(entryId) as any;
      conn.prepare('DELETE FROM journal_entry_lines WHERE entry_id = ?').run(entryId);
      conn.prepare('DELETE FROM journal_entries WHERE entry_id = ?').run(entryId);
      if (jvRow?.sync_uuid) {
        recordSyncMutationLazy(
          { tableName: 'journal_entries', recordUuid: jvRow.sync_uuid, operation: 'DELETE' },
          conn
        );
      }
      return true;
    });
  }

  public getTrialBalance(asOfDate?: string, startDate?: string): TrialBalanceResult {
    const conn = this.getConn();
    syncOpeningBalanceJournals(conn);
    const dateLimit = cleanYMD(asOfDate, todayLocalYMD());
    const sDateNorm = startDate ? cleanYMD(startDate) : undefined;

    const accounts = conn
      .prepare(`
        SELECT account_id, account_code, account_name, account_type,
               COALESCE(account_group, '') as account_group,
               COALESCE(schedule_iii_head, '') as schedule_iii_head
        FROM chart_of_accounts
        WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0
        ORDER BY account_code ASC
      `)
      .all() as any[];

    const opMap = new Map<number, { d: number; c: number }>();
    if (sDateNorm) {
      const opRows = conn
        .prepare(`
          SELECT l.account_id, COALESCE(SUM(l.debit_amount), 0) as d, COALESCE(SUM(l.credit_amount), 0) as c
          FROM journal_entry_lines l
          JOIN journal_entries e ON l.entry_id = e.entry_id
          WHERE COALESCE(e.is_cancelled, 0) = 0
            AND COALESCE(e.is_deleted, 0) = 0
            AND COALESCE(l.is_deleted, 0) = 0
            AND (DATE(SUBSTR(e.entry_date, 1, 10)) < DATE(?) OR COALESCE(e.entry_number, '') LIKE 'OB-%')
          GROUP BY l.account_id
        `)
        .all(sDateNorm) as any[];
      for (const r of opRows) {
        opMap.set(Number(r.account_id), { d: Number(r.d || 0), c: Number(r.c || 0) });
      }
    }

    const periodWhere = sDateNorm
      ? "COALESCE(e.is_cancelled, 0) = 0 AND COALESCE(e.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0 AND COALESCE(e.entry_number, '') NOT LIKE 'OB-%' AND DATE(SUBSTR(e.entry_date, 1, 10)) >= DATE(?) AND DATE(SUBSTR(e.entry_date, 1, 10)) <= DATE(?)"
      : 'COALESCE(e.is_cancelled, 0) = 0 AND COALESCE(e.is_deleted, 0) = 0 AND COALESCE(l.is_deleted, 0) = 0 AND DATE(SUBSTR(e.entry_date, 1, 10)) <= DATE(?)';
    const periodParams = sDateNorm ? [sDateNorm, dateLimit] : [dateLimit];

    const periodRows = conn
      .prepare(`
        SELECT l.account_id, COALESCE(SUM(l.debit_amount), 0) as d, COALESCE(SUM(l.credit_amount), 0) as c
        FROM journal_entry_lines l
        JOIN journal_entries e ON l.entry_id = e.entry_id
        WHERE ${periodWhere}
        GROUP BY l.account_id
      `)
      .all(...periodParams) as any[];

    const periodMap = new Map<number, { d: number; c: number }>();
    for (const r of periodRows) {
      periodMap.set(Number(r.account_id), { d: Number(r.d || 0), c: Number(r.c || 0) });
    }

    let grandDebit = 0;
    let grandCredit = 0;
    let totalPeriodDebits = 0;
    let totalPeriodCredits = 0;

    const items: TrialBalanceItem[] = accounts.map((a) => {
      const accId = Number(a.account_id);
      const op = opMap.get(accId) || { d: 0, c: 0 };
      const pr = periodMap.get(accId) || { d: 0, c: 0 };
      const opNet = op.d - op.c;
      const openingDebit = opNet > 0 ? round2(opNet) : 0;
      const openingCredit = opNet < 0 ? round2(-opNet) : 0;

      const totalD = op.d + pr.d;
      const totalC = op.c + pr.c;
      const net = totalD - totalC;
      const debitBal = net >= 0 ? round2(net) : 0;
      const creditBal = net < 0 ? round2(-net) : 0;

      grandDebit += debitBal;
      grandCredit += creditBal;
      totalPeriodDebits += pr.d;
      totalPeriodCredits += pr.c;

      return {
        account_id: accId,
        account_code: a.account_code,
        account_name: a.account_name,
        account_type: a.account_type as AccountCategory,
        account_group: a.account_group || a.account_type,
        schedule_iii_head: a.schedule_iii_head || '',
        opening_debit: openingDebit,
        opening_credit: openingCredit,
        period_debit: round2(pr.d),
        period_credit: round2(pr.c),
        debit_balance: debitBal,
        credit_balance: creditBal,
      };
    });

    const totalDebitsRounded = round2(grandDebit);
    const totalCreditsRounded = round2(grandCredit);
    const isBalanced = Math.abs(totalDebitsRounded - totalCreditsRounded) < 0.01;

    return {
      asOfDate: dateLimit,
      startDate,
      items,
      total_debits: totalDebitsRounded,
      total_credits: totalCreditsRounded,
      total_period_debits: round2(totalPeriodDebits),
      total_period_credits: round2(totalPeriodCredits),
      is_balanced: isBalanced,
    };
  }

  public getDayBook(dateRange?: { startDate?: string; endDate?: string; voucherType?: string; limit?: number }): DayBookItem[] {
    const conn = this.getConn();
    const limit = Math.min(Math.max(1, Number(dateRange?.limit || 500)), 50000);
    const where: string[] = [
      't.txn_status != 4',
      'COALESCE(t.is_deleted, 0) = 0',
      't.txn_type IN (1, 101, 2, 3, 4, 7, 19, 20, 21, 23, 25)',
    ];
    const params: any[] = [];

    if (dateRange?.startDate) {
      where.push('t.txn_date >= ?');
      params.push(cleanYMD(dateRange.startDate));
    }
    if (dateRange?.endDate) {
      where.push('t.txn_date <= ?');
      params.push(`${cleanYMD(dateRange.endDate)} 23:59:59`);
    }

    const txnRows = conn
      .prepare(`
        SELECT 
          t.txn_id,
          SUBSTR(t.txn_date, 1, 10) as txn_date,
          t.txn_type,
          t.txn_ref_number_char,
          n.full_name as party_name,
          b.account_name as bank_account_name,
          t.txn_total_amount as amount,
          t.txn_description as notes
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id
        WHERE ${where.join(' AND ')}
        ORDER BY t.txn_date DESC, t.txn_id DESC
        LIMIT ?
      `)
      .all(...params, limit) as any[];

    const voucherNames: Record<number, string> = {
      [TXN_TYPE_SALE_INVOICE]: 'Sale Invoice',
      [TXN_TYPE_PURCHASE_BILL]: 'Purchase Bill',
      [TXN_TYPE_PAYMENT_IN]: 'Payment-In',
      [TXN_TYPE_PAYMENT_OUT]: 'Payment-Out',
      [TXN_TYPE_EXPENSE]: 'Expense',
      19: 'Balance Add (+)',
      20: 'Balance Reduce (-)',
      [TXN_TYPE_SALE_RETURN]: 'Sale Return (Credit Note)',
      [TXN_TYPE_PURCHASE_RETURN]: 'Purchase Return (Debit Note)',
      [TXN_TYPE_BANK_TO_BANK]: 'Contra / Bank Transfer',
      [TXN_TYPE_POS_SALE]: 'POS Sale',
    };

    const txnKindMap: Record<number, string> = {
      [TXN_TYPE_SALE_INVOICE]: 'S-JV',
      [TXN_TYPE_POS_SALE]: 'S-JV',
      [TXN_TYPE_PURCHASE_BILL]: 'P-JV',
      [TXN_TYPE_PAYMENT_IN]: 'RCPT',
      [TXN_TYPE_PAYMENT_OUT]: 'PYMT',
      [TXN_TYPE_EXPENSE]: 'PYMT',
      19: 'JV',
      20: 'JV',
      [TXN_TYPE_SALE_RETURN]: 'CN',
      [TXN_TYPE_PURCHASE_RETURN]: 'DN',
      [TXN_TYPE_BANK_TO_BANK]: 'CNTR',
    };

    const items: DayBookItem[] = txnRows.map((r) => {
      const type = Number(r.txn_type);
      const isContra = type === TXN_TYPE_BANK_TO_BANK;
      const isCreditType =
        type === TXN_TYPE_SALE_INVOICE ||
        type === TXN_TYPE_POS_SALE ||
        type === TXN_TYPE_PAYMENT_IN ||
        type === TXN_TYPE_PURCHASE_RETURN ||
        type === 19;
      const amt = round2(r.amount);

      return {
        id: `TXN-${r.txn_id}`,
        entry_id: null,
        txn_id: r.txn_id,
        entry_date: r.txn_date,
        voucher_type: type,
        voucher_kind: txnKindMap[type] || 'TXN',
        voucher_type_name: voucherNames[type] || 'Transaction',
        voucher_number: r.txn_ref_number_char || `TXN-${r.txn_id}`,
        party_name: r.party_name || (isContra ? 'Contra Transfer' : 'Counter Party'),
        account_name: r.bank_account_name || 'Cash-in-Hand',
        particulars_summary: `${r.party_name || 'Party'} • ${r.bank_account_name || 'Cash'}`,
        debit_amount: isContra ? amt : isCreditType ? 0 : amt,
        credit_amount: isContra ? amt : isCreditType ? amt : 0,
        notes: r.notes || '',
        is_manual_voucher: false,
      };
    });

    // 2. All 8 Accounting Voucher Types in journal_entries (where txn_id IS NULL, excluding system OB-* entries)
    const jvWhere: string[] = [
      'e.txn_id IS NULL',
      'COALESCE(e.is_cancelled, 0) = 0',
      'COALESCE(e.is_deleted, 0) = 0',
      "COALESCE(e.entry_number, '') NOT LIKE 'OB-%'",
    ];
    const jvParams: any[] = [];
    if (dateRange?.startDate) {
      jvWhere.push('e.entry_date >= ?');
      jvParams.push(cleanYMD(dateRange.startDate));
    }
    if (dateRange?.endDate) {
      jvWhere.push('e.entry_date <= ?');
      jvParams.push(`${cleanYMD(dateRange.endDate)} 23:59:59`);
    }

    const jvQuery = `
      SELECT e.entry_id, e.entry_number, e.entry_date, COALESCE(e.voucher_type, 'JV') as voucher_type,
             e.party_name, e.notes,
             COALESCE(SUM(l.debit_amount), 0) as total_debit,
             COALESCE(SUM(l.credit_amount), 0) as total_credit,
             GROUP_CONCAT(DISTINCT a.account_name) as account_names
      FROM journal_entries e
      LEFT JOIN journal_entry_lines l ON e.entry_id = l.entry_id
      LEFT JOIN chart_of_accounts a ON l.account_id = a.account_id
      WHERE ${jvWhere.join(' AND ')}
      GROUP BY e.entry_id
      ORDER BY e.entry_date DESC, e.entry_id DESC
      LIMIT ?
    `;

    const jvRows = conn.prepare(jvQuery).all(...jvParams, limit) as any[];
    for (const j of jvRows) {
      const kind = (j.voucher_type || 'JV') as AccountingVoucherKind;
      const meta = ACCOUNTING_VOUCHER_META[kind] || ACCOUNTING_VOUCHER_META.JV;
      items.push({
        id: `JV-${j.entry_id}`,
        entry_id: j.entry_id,
        txn_id: null,
        entry_date: j.entry_date,
        voucher_type: meta.prefixVoucherType || TXN_TYPE_JOURNAL_ENTRY,
        voucher_kind: kind,
        voucher_type_name: meta.label,
        voucher_number: j.entry_number,
        party_name: j.party_name || 'General Ledger',
        account_name: j.account_names || 'Multiple Accounts',
        particulars_summary: j.account_names || 'Multiple Accounts',
        debit_amount: round2(j.total_debit),
        credit_amount: round2(j.total_credit),
        notes: j.notes || '',
        is_manual_voucher: true,
      });
    }

    const filtered =
      dateRange?.voucherType && dateRange.voucherType !== 'ALL'
        ? items.filter((it) => it.voucher_kind === dateRange.voucherType)
        : items;

    return filtered.sort((a, b) => b.entry_date.localeCompare(a.entry_date)).slice(0, limit);
  }

  public getAccountLedger(
    accountId: number,
    dateRange?: { startDate?: string; endDate?: string }
  ): { account: ChartOfAccount; openingBalance: number; lines: AccountLedgerLine[]; closingBalance: number } {
    const conn = this.getConn();
    syncOpeningBalanceJournals(conn);

    const accRow = conn
      .prepare('SELECT * FROM chart_of_accounts WHERE account_id = ? AND COALESCE(is_deleted, 0) = 0')
      .get(accountId) as any;
    if (!accRow) throw new Error(`Account ${accountId} not found`);

    const account: ChartOfAccount = {
      account_id: accRow.account_id,
      account_code: accRow.account_code,
      account_name: accRow.account_name,
      account_type: accRow.account_type as AccountCategory,
      account_group: accRow.account_group || '',
      sub_group: accRow.sub_group || '',
      schedule_iii_head: accRow.schedule_iii_head || '',
      parent_account_id: accRow.parent_account_id,
      current_balance: round2(accRow.current_balance),
      is_system: Number(accRow.is_system || 0),
      is_active: Number(accRow.is_active || 1),
    };

    const isDebitNormal = account.account_type === 'ASSET' || account.account_type === 'EXPENSE';
    const sDateNorm = dateRange?.startDate ? cleanYMD(dateRange.startDate) : undefined;
    const eDateNorm = dateRange?.endDate ? cleanYMD(dateRange.endDate) : undefined;

    let openingBalance = 0;
    if (sDateNorm) {
      const opRes = conn
        .prepare(`
          SELECT COALESCE(SUM(l.debit_amount), 0) as d, COALESCE(SUM(l.credit_amount), 0) as c
          FROM journal_entry_lines l
          JOIN journal_entries e ON l.entry_id = e.entry_id
          WHERE COALESCE(e.is_cancelled, 0) = 0
            AND COALESCE(e.is_deleted, 0) = 0
            AND COALESCE(l.is_deleted, 0) = 0
            AND l.account_id = ?
            AND (DATE(SUBSTR(e.entry_date, 1, 10)) < DATE(?) OR COALESCE(e.entry_number, '') LIKE 'OB-%')
        `)
        .get(accountId, sDateNorm) as any;
      const d = Number(opRes?.d || 0);
      const c = Number(opRes?.c || 0);
      openingBalance = round2(isDebitNormal ? d - c : c - d);
    }

    const where: string[] = [
      'COALESCE(e.is_cancelled, 0) = 0',
      'COALESCE(e.is_deleted, 0) = 0',
      'COALESCE(l.is_deleted, 0) = 0',
      'l.account_id = ?',
    ];
    const params: any[] = [accountId];
    if (sDateNorm) {
      where.push("COALESCE(e.entry_number, '') NOT LIKE 'OB-%'");
      where.push('DATE(SUBSTR(e.entry_date, 1, 10)) >= DATE(?)');
      params.push(sDateNorm);
    }
    if (eDateNorm) {
      where.push('DATE(SUBSTR(e.entry_date, 1, 10)) <= DATE(?)');
      params.push(eDateNorm);
    }

    const rows = conn
      .prepare(`
        SELECT 
          l.line_id,
          e.entry_id,
          e.entry_number,
          COALESCE(e.voucher_type, 'JV') as voucher_type,
          e.entry_date,
          e.reference_number,
          COALESCE(l.cost_center, '') as cost_center,
          l.reconciled_date,
          COALESCE(l.bank_ref_no, '') as bank_ref_no,
          l.debit_amount,
          l.credit_amount,
          COALESCE(NULLIF(l.narration, ''), e.notes, '') as narration,
          (
            SELECT GROUP_CONCAT(DISTINCT a2.account_name)
            FROM journal_entry_lines l2
            JOIN chart_of_accounts a2 ON l2.account_id = a2.account_id
            WHERE l2.entry_id = e.entry_id AND l2.account_id != l.account_id
          ) as contra_particulars
        FROM journal_entry_lines l
        JOIN journal_entries e ON l.entry_id = e.entry_id
        WHERE ${where.join(' AND ')}
        ORDER BY e.entry_date ASC, l.line_id ASC
      `)
      .all(...params) as any[];

    let runningBalance = openingBalance;
    const lines: AccountLedgerLine[] = rows.map((r) => {
      const d = round2(r.debit_amount);
      const c = round2(r.credit_amount);

      runningBalance += isDebitNormal ? d - c : c - d;
      runningBalance = round2(runningBalance);

      const effectiveSide: 'Dr' | 'Cr' = isDebitNormal
        ? runningBalance >= 0
          ? 'Dr'
          : 'Cr'
        : runningBalance >= 0
        ? 'Cr'
        : 'Dr';

      return {
        line_id: r.line_id,
        entry_id: r.entry_id,
        entry_number: r.entry_number,
        voucher_type: r.voucher_type || 'JV',
        entry_date: r.entry_date,
        reference_number: r.reference_number || '',
        contra_particulars: r.contra_particulars || 'System Contra',
        cost_center: r.cost_center || '',
        reconciled_date: r.reconciled_date || null,
        bank_ref_no: r.bank_ref_no || '',
        debit_amount: d,
        credit_amount: c,
        balance: Math.abs(runningBalance),
        balance_side: effectiveSide,
        narration: r.narration || '',
      };
    });

    return {
      account,
      openingBalance,
      lines,
      closingBalance: runningBalance,
    };
  }

  public getFinancialStatements(startDate?: string, endDate?: string): FinancialStatementsResult {
    const conn = this.getConn();
    repairCoaMetadata(conn);
    syncOpeningBalanceJournals(conn);

    const now = new Date();
    const today = todayLocalYMD(now);
    const fyStartMonthSetting = conn
      .prepare(
        "SELECT setting_value FROM kb_settings WHERE setting_key IN ('fy_start_month', 'acc_fiscal_year_start_month') ORDER BY CASE setting_key WHEN 'fy_start_month' THEN 0 ELSE 1 END LIMIT 1"
      )
      .get() as { setting_value?: string } | undefined;
    const fyMonth = Math.min(12, Math.max(1, Number(fyStartMonthSetting?.setting_value || 4) || 4));
    const fyYear = now.getMonth() + 1 >= fyMonth ? now.getFullYear() : now.getFullYear() - 1;
    const defaultStart = `${fyYear}-${String(fyMonth).padStart(2, '0')}-01`;
    const sDate = startDate ? cleanYMD(startDate) : defaultStart;
    const eDate = endDate ? cleanYMD(endDate) : today;

    // 1. Trading Income & Purchases from operational transactions
    const salesAgg = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN txn_type IN (1, 101) THEN (txn_total_amount - COALESCE(txn_tax_amount, 0)) ELSE 0 END), 0) as gross_sales,
          COALESCE(SUM(CASE WHEN txn_type = 21 THEN (txn_total_amount - COALESCE(txn_tax_amount, 0)) ELSE 0 END), 0) as sale_returns
        FROM kb_transactions
        WHERE txn_type IN (1, 101, 21)
          AND txn_status != 4
          AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) >= DATE(?)
          AND DATE(SUBSTR(txn_date, 1, 10)) <= DATE(?)
      `)
      .get(sDate, eDate) as any;

    const purAgg = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN txn_type = 2 THEN (txn_total_amount - CASE WHEN COALESCE(txn_itc_applicable, 1) = 1 THEN COALESCE(txn_tax_amount, 0) ELSE 0 END) ELSE 0 END), 0) as gross_purchases,
          COALESCE(SUM(CASE WHEN txn_type = 23 THEN (txn_total_amount - CASE WHEN COALESCE(txn_itc_applicable, 1) = 1 THEN COALESCE(txn_tax_amount, 0) ELSE 0 END) ELSE 0 END), 0) as pur_returns
        FROM kb_transactions
        WHERE txn_type IN (2, 23)
          AND txn_status != 4
          AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) >= DATE(?)
          AND DATE(SUBSTR(txn_date, 1, 10)) <= DATE(?)
      `)
      .get(sDate, eDate) as any;

    // Manual & non-billing journals grouped by chart_of_accounts (strictly excluding Sales/Purchase/Payment/Expense billing JVs & system OB/Close JVs)
    const coaPeriodRows = conn
      .prepare(`
        SELECT a.account_id, a.account_code, a.account_name, a.account_type,
               COALESCE(a.account_group, '') as account_group,
               COALESCE(a.schedule_iii_head, '') as schedule_iii_head,
               COALESCE(jl.d, 0) as d,
               COALESCE(jl.c, 0) as c
        FROM chart_of_accounts a
        LEFT JOIN (
          SELECT l.account_id,
                 COALESCE(SUM(l.debit_amount), 0) as d,
                 COALESCE(SUM(l.credit_amount), 0) as c
          FROM journal_entry_lines l
          JOIN journal_entries e ON l.entry_id = e.entry_id
          WHERE COALESCE(e.is_cancelled, 0) = 0
            AND COALESCE(e.is_deleted, 0) = 0
            AND COALESCE(l.is_deleted, 0) = 0
            AND COALESCE(e.entry_number, '') NOT LIKE 'OB-%'
            AND COALESCE(e.entry_number, '') NOT LIKE 'FY-CLOSE-%'
            AND (
              e.txn_id IS NULL
              OR EXISTS (
                SELECT 1 FROM kb_transactions tx
                WHERE tx.txn_id = e.txn_id
                  AND tx.txn_type IN (19, 20)
                  AND tx.txn_status != 4
                  AND COALESCE(tx.is_deleted, 0) = 0
              )
            )
            AND DATE(SUBSTR(e.entry_date, 1, 10)) >= DATE(?)
            AND DATE(SUBSTR(e.entry_date, 1, 10)) <= DATE(?)
          GROUP BY l.account_id
        ) jl ON jl.account_id = a.account_id
        WHERE a.is_active = 1 AND COALESCE(a.is_deleted, 0) = 0
      `)
      .all(sDate, eDate) as any[];

    const coaCumulativeRows = conn
      .prepare(`
        SELECT a.account_id, a.account_code, a.account_name, a.account_type,
               COALESCE(a.account_group, '') as account_group,
               COALESCE(a.schedule_iii_head, '') as schedule_iii_head,
               COALESCE(jl.d, 0) as d,
               COALESCE(jl.c, 0) as c
        FROM chart_of_accounts a
        LEFT JOIN (
          SELECT l.account_id,
                 COALESCE(SUM(l.debit_amount), 0) as d,
                 COALESCE(SUM(l.credit_amount), 0) as c
          FROM journal_entry_lines l
          JOIN journal_entries e ON l.entry_id = e.entry_id
          WHERE COALESCE(e.is_cancelled, 0) = 0
            AND COALESCE(e.is_deleted, 0) = 0
            AND COALESCE(l.is_deleted, 0) = 0
            AND (
              e.txn_id IS NULL
              OR EXISTS (
                SELECT 1 FROM kb_transactions tx
                WHERE tx.txn_id = e.txn_id
                  AND tx.txn_type IN (19, 20)
                  AND tx.txn_status != 4
                  AND COALESCE(tx.is_deleted, 0) = 0
              )
            )
            AND DATE(SUBSTR(e.entry_date, 1, 10)) <= DATE(?)
          GROUP BY l.account_id
        ) jl ON jl.account_id = a.account_id
        WHERE a.is_active = 1 AND COALESCE(a.is_deleted, 0) = 0
      `)
      .all(eDate) as any[];

    const manualSalesNet = coaPeriodRows
      .filter((r) => r.account_group === 'Sales Accounts')
      .reduce((acc, r) => acc + (Number(r.c || 0) - Number(r.d || 0)), 0);
    const manualPurNet = coaPeriodRows
      .filter((r) => r.account_group === 'Purchase Accounts')
      .reduce((acc, r) => acc + (Number(r.d || 0) - Number(r.c || 0)), 0);

    const directIncomes = round2(
      coaPeriodRows
        .filter((r) => r.account_group === 'Direct Incomes')
        .reduce((acc, r) => acc + (Number(r.c || 0) - Number(r.d || 0)), 0)
    );
    const directExpenses = round2(
      coaPeriodRows
        .filter((r) => r.account_group === 'Direct Expenses')
        .reduce((acc, r) => acc + (Number(r.d || 0) - Number(r.c || 0)), 0)
    );

    const salesNet = round2(Number(salesAgg?.gross_sales || 0) - Number(salesAgg?.sale_returns || 0) + manualSalesNet);
    const purchasesNet = round2(Number(purAgg?.gross_purchases || 0) - Number(purAgg?.pur_returns || 0) + manualPurNet);

    // Stock from Phase 19 Single Source of Truth (store_stock + kb_items)
    const opStockRow = conn
      .prepare(`
        SELECT COALESCE(SUM(
          COALESCE(opening_stock_quantity, 0) *
          COALESCE(NULLIF(opening_stock_price, 0), item_purchase_unit_price, 0)
        ), 0) as op
        FROM kb_items
        WHERE item_is_active = 1 AND item_type = 1 AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const clStockRow = conn
      .prepare(`
        SELECT COALESCE(SUM(ss.quantity * i.item_purchase_unit_price), 0) as cl
        FROM store_stock ss
        JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
        JOIN kb_items i ON ss.item_id = i.item_id AND i.item_is_active = 1 AND i.item_type = 1 AND COALESCE(i.is_deleted, 0) = 0
        WHERE COALESCE(ss.is_deleted, 0) = 0
      `)
      .get() as any;

    const openingStock = round2(opStockRow?.op || 0);
    const closingStock = round2(clStockRow?.cl || 0);
    const cogs = round2(openingStock + purchasesNet + directExpenses - closingStock);
    const grossProfit = round2(salesNet + directIncomes - cogs);
    const grossMarginPercent = salesNet > 0 ? round2((grossProfit / salesNet) * 100) : 0;

    // 2. Indirect Incomes & Expenses (merging operational Expense bills + non-billing journal lines)
    const indirectIncomes: FinancialLineItem[] = coaPeriodRows
      .filter((r) => r.account_group === 'Indirect Incomes')
      .map((r) => ({
        account_id: r.account_id,
        label: r.account_name,
        group: r.account_group,
        schedule_head: r.schedule_iii_head,
        amount: round2(Number(r.c || 0) - Number(r.d || 0)),
      }))
      .filter((x) => Math.abs(x.amount) > 0.001);

    const opExpenseRows = conn
      .prepare(`
        SELECT COALESCE(NULLIF(TRIM(c.category_name), ''), 'General / Operating Expenses') AS category_name,
               COALESCE(SUM(t.txn_total_amount - COALESCE(t.txn_tax_amount, 0)), 0) as amt
        FROM kb_transactions t
        LEFT JOIN kb_expense_categories c ON t.expense_category_id = c.category_id
        WHERE t.txn_type = 7
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) >= DATE(?)
          AND DATE(SUBSTR(t.txn_date, 1, 10)) <= DATE(?)
        GROUP BY COALESCE(NULLIF(TRIM(c.category_name), ''), 'General / Operating Expenses')
        HAVING amt > 0
      `)
      .all(sDate, eDate) as any[];

    const indirectExpenses: FinancialLineItem[] = [
      ...opExpenseRows.map((e) => ({
        label: `${e.category_name} (Op. Bills)`,
        group: 'Indirect Expenses',
        schedule_head: 'Operating Expenses',
        amount: round2(e.amt),
      })),
      ...coaPeriodRows
        .filter((r) => r.account_group === 'Indirect Expenses')
        .map((r) => ({
          account_id: r.account_id,
          label: r.account_name,
          group: r.account_group,
          schedule_head: r.schedule_iii_head,
          amount: round2(Number(r.d || 0) - Number(r.c || 0)),
        }))
        .filter((x) => Math.abs(x.amount) > 0.001),
    ];

    const totalIndirectIncome = round2(indirectIncomes.reduce((acc, x) => acc + x.amount, 0));
    const totalIndirectExpense = round2(indirectExpenses.reduce((acc, x) => acc + x.amount, 0));
    const netProfit = round2(grossProfit + totalIndirectIncome - totalIndirectExpense);
    const netMarginPercent = salesNet > 0 ? round2((netProfit / salesNet) * 100) : 0;

    // 3. Balance Sheet as of endDate (reconciled against BankingRepository & live subledgers)
    // Use the RETURN value of syncAccountBalanceFromLedger() rather than re-reading kb_bank_accounts.current_balance
    // so read-only Read Worker connections (PRAGMA query_only = ON) never read stale cached balances!
    const bankingRepo = new BankingRepository(conn);
    const activeBankRows = conn
      .prepare('SELECT account_id, account_type FROM kb_bank_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0')
      .all() as Array<{ account_id: number; account_type?: number | null }>;
    let liveCash = 0;
    let liveBank = 0;
    for (const ab of activeBankRows) {
      const bal = bankingRepo.syncAccountBalanceFromLedger(Number(ab.account_id));
      if (Number(ab.account_id) === 1 || Number(ab.account_type) === 2) {
        liveCash += bal;
      } else {
        liveBank += bal;
      }
    }
    liveCash = round2(liveCash);
    liveBank = round2(liveBank);

    const fixedAssetRows = conn
      .prepare(`
        SELECT COALESCE(SUM(COALESCE(current_value, purchase_cost)), 0) as net_fa
        FROM kb_fixed_assets
        WHERE COALESCE(status, 'ACTIVE') = 'ACTIVE' AND COALESCE(is_deleted, 0) = 0
      `)
      .get() as any;
    const coaFaVal = coaCumulativeRows
      .filter((r) => r.account_group === 'Fixed Assets' && r.account_code !== '1060')
      .reduce((acc, r) => acc + (Number(r.d || 0) - Number(r.c || 0)), 0);
    const totalFixedAssets = round2(Math.max(0, Number(fixedAssetRows?.net_fa || 0) + coaFaVal));

    const debtorsRow = conn
      .prepare('SELECT COALESCE(SUM(amount), 0) as debtors FROM kb_names WHERE amount > 0 AND name_is_active = 1 AND COALESCE(is_deleted, 0) = 0')
      .get() as any;
    const creditorsRow = conn
      .prepare('SELECT COALESCE(SUM(ABS(amount)), 0) as creditors FROM kb_names WHERE amount < 0 AND name_is_active = 1 AND COALESCE(is_deleted, 0) = 0')
      .get() as any;

    const borrowedLoansRow = conn
      .prepare("SELECT COALESCE(SUM(current_balance), 0) as loan_bal FROM kb_loans WHERE loan_type = 'BORROWED' AND COALESCE(is_deleted, 0) = 0")
      .get() as any;
    const lentLoansRow = conn
      .prepare("SELECT COALESCE(SUM(current_balance), 0) as loan_bal FROM kb_loans WHERE loan_type = 'LENT' AND COALESCE(is_deleted, 0) = 0")
      .get() as any;

    const cheqHandRow = coaCumulativeRows.find((r) => r.account_code === '1015');
    const chequesInHand = round2(Math.max(0, Number(cheqHandRow?.d || 0) - Number(cheqHandRow?.c || 0)));

    // GST & TDS Tax summary up to eDate
    const companyState =
      (conn.prepare('SELECT firm_state FROM kb_firms WHERE firm_id = 1').get() as any)?.firm_state || '29-Karnataka';

    const gstTxns = conn
      .prepare(`
        SELECT txn_type, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_igst_amount,
               txn_place_of_supply, COALESCE(txn_itc_applicable, 1) as itc_ok
        FROM kb_transactions
        WHERE txn_type IN (1, 101, 21, 2, 23, 7)
          AND txn_status != 4
          AND COALESCE(is_deleted, 0) = 0
          AND DATE(SUBSTR(txn_date, 1, 10)) <= DATE(?)
      `)
      .all(eDate) as any[];

    let outC = 0;
    let outS = 0;
    let outI = 0;
    let inC = 0;
    let inS = 0;
    let inI = 0;

    for (const gt of gstTxns) {
      const sign = gt.txn_type === 21 || gt.txn_type === 23 ? -1 : 1;
      const totTax = Number(gt.txn_tax_amount || 0);
      let c = Number(gt.txn_cgst_amount || 0);
      let s = Number(gt.txn_sgst_amount || 0);
      let ig = Number(gt.txn_igst_amount || 0);
      const compSum = c + s + ig;
      if (totTax > 0 && (compSum === 0 || Math.abs(compSum - totTax) > 0.001)) {
        // Reconcile CGST/SGST/IGST components to authoritative txn_tax_amount so P&L (total - txn_tax_amount)
        // and Balance Sheet Duties & Taxes / ITC agree to ₹0.00 with zero rounding drift!
        const pos = String(gt.txn_place_of_supply || '').trim();
        const isInter = ig > 0 && c === 0 && s === 0 ? true : compSum === 0 ? isInterStateGstSupply(companyState, pos) : false;
        if (isInter) {
          c = 0;
          s = 0;
          ig = totTax;
        } else {
          ig = 0;
          c = round2(totTax / 2);
          s = round2(totTax - c);
        }
      }
      if (gt.txn_type === 1 || gt.txn_type === 101 || gt.txn_type === 21) {
        outC += sign * c;
        outS += sign * s;
        outI += sign * ig;
      } else if (gt.itc_ok === 1) {
        inC += sign * c;
        inS += sign * s;
        inI += sign * ig;
      }
    }

    // Preserve signed net GST across Sale/Purchase Returns so negative balances are
    // reclassified instead of clamped to 0 (prevents Balance Sheet imbalance on net returns).
    const outNetC = round2(outC);
    const outNetS = round2(outS);
    const outNetI = round2(outI);
    const inNetC = round2(inC);
    const inNetS = round2(inS);
    const inNetI = round2(inI);

    const outputCgst = outNetC > 0.005 ? outNetC : 0;
    const outputSgst = outNetS > 0.005 ? outNetS : 0;
    const outputIgst = outNetI > 0.005 ? outNetI : 0;
    const totalOutputGst = round2(outputCgst + outputSgst + outputIgst);
    const outputGstRefundable = round2(
      (outNetC < -0.005 ? Math.abs(outNetC) : 0) +
        (outNetS < -0.005 ? Math.abs(outNetS) : 0) +
        (outNetI < -0.005 ? Math.abs(outNetI) : 0)
    );

    const inputCgst = inNetC > 0.005 ? inNetC : 0;
    const inputSgst = inNetS > 0.005 ? inNetS : 0;
    const inputIgst = inNetI > 0.005 ? inNetI : 0;
    const totalInputGst = round2(inputCgst + inputSgst + inputIgst);
    const inputGstReversalPayable = round2(
      (inNetC < -0.005 ? Math.abs(inNetC) : 0) +
        (inNetS < -0.005 ? Math.abs(inNetS) : 0) +
        (inNetI < -0.005 ? Math.abs(inNetI) : 0)
    );
    const netGstPayable = round2(
      totalOutputGst + inputGstReversalPayable - (totalInputGst + outputGstRefundable)
    );

    const tdsPayableRow = coaCumulativeRows.find((r) => r.account_code === '2040');
    const tdsReceivableRow = coaCumulativeRows.find((r) => r.account_code === '1080');
    const tdsPayable = round2(Math.max(0, Number(tdsPayableRow?.c || 0) - Number(tdsPayableRow?.d || 0)));
    const tdsReceivable = round2(Math.max(0, Number(tdsReceivableRow?.d || 0) - Number(tdsReceivableRow?.c || 0)));
    const lentLoans = round2(Math.max(0, lentLoansRow?.loan_bal || 0));

    const fixedAssetsList: FinancialLineItem[] = [
      { account_id: 14, label: 'Property, Plant & Equipment (Net Fixed Assets)', group: 'Fixed Assets', amount: totalFixedAssets },
    ];
    const currentAssetsList: FinancialLineItem[] = [
      { account_id: 4, label: 'Closing Stock-in-Hand', group: 'Stock-in-Hand', amount: closingStock },
      { account_id: 3, label: 'Sundry Debtors (Receivables)', group: 'Sundry Debtors', amount: round2(debtorsRow?.debtors || 0) },
      { account_id: 1, label: 'Cash-in-Hand', group: 'Cash-in-Hand', amount: liveCash },
      { account_id: 2, label: 'Bank Accounts', group: 'Bank Accounts', amount: liveBank },
      ...(chequesInHand > 0
        ? [{ account_id: Number(cheqHandRow?.account_id || 0) || undefined, label: 'Cheques in Hand', group: 'Cash & Bank Equivalents', amount: chequesInHand }]
        : []),
      ...(lentLoans > 0
        ? [{ label: 'Loans & Advances Given', group: 'Loans & Advances', amount: lentLoans }]
        : []),
      ...(totalInputGst > 0
        ? [{ account_id: 5, label: 'Input Tax Credit (GST ITC)', group: 'Input Tax Credit', amount: totalInputGst }]
        : []),
      ...(outputGstRefundable > 0
        ? [{ account_id: 7, label: 'Output GST Refundable / Credit Note Adj', group: 'Input Tax Credit', amount: outputGstRefundable }]
        : []),
      ...(tdsReceivable > 0
        ? [{ account_id: 18, label: 'TDS / TCS Receivable', group: 'TDS / TCS Receivable', amount: tdsReceivable }]
        : []),
    ];

    const totalAssets = round2(
      fixedAssetsList.reduce((a, b) => a + b.amount, 0) + currentAssetsList.reduce((a, b) => a + b.amount, 0)
    );

    const coaCapitalRows = coaCumulativeRows.filter((r) => r.account_group === 'Capital Account');
    const explicitCapital = round2(coaCapitalRows.reduce((a, r) => a + (Number(r.c || 0) - Number(r.d || 0)), 0));
    const coaReserveRows = coaCumulativeRows.filter((r) => r.account_group === 'Reserves & Surplus');
    const explicitReserves = round2(coaReserveRows.reduce((a, r) => a + (Number(r.c || 0) - Number(r.d || 0)), 0));

    const currentLiabilitiesList: FinancialLineItem[] = [
      { account_id: 6, label: 'Sundry Creditors (Payables)', group: 'Sundry Creditors', amount: round2(creditorsRow?.creditors || 0) },
      ...(totalOutputGst > 0
        ? [{ account_id: 7, label: 'Output GST Payable', group: 'Duties & Taxes', amount: totalOutputGst }]
        : []),
      ...(inputGstReversalPayable > 0
        ? [{ account_id: 5, label: 'Input GST Reversal Payable', group: 'Duties & Taxes', amount: inputGstReversalPayable }]
        : []),
      ...(tdsPayable > 0
        ? [{ account_id: 24, label: 'TDS / TCS Payable', group: 'TDS / TCS Payable', amount: tdsPayable }]
        : []),
    ];

    const nonCurrentLiabilitiesList: FinancialLineItem[] = [
      { label: 'Secured & Unsecured Loans', group: 'Loans', amount: round2(borrowedLoansRow?.loan_bal || 0) },
    ];

    const totalLiabilities = round2(
      currentLiabilitiesList.reduce((a, b) => a + b.amount, 0) +
        nonCurrentLiabilitiesList.reduce((a, b) => a + b.amount, 0)
    );

    const capitalAndReservesList: FinancialLineItem[] = [
      { account_id: 8, label: "Owner's Capital Account", group: 'Capital Account', amount: explicitCapital },
      { account_id: 9, label: 'Reserves & Surplus / Opening Equity', group: 'Reserves & Surplus', amount: explicitReserves },
      { label: 'Current Period Net Profit / (Loss)', group: 'Profit & Loss A/c', amount: netProfit },
    ];

    const totalLiabilitiesAndEquity = round2(
      totalLiabilities + capitalAndReservesList.reduce((a, b) => a + b.amount, 0)
    );

    return {
      startDate: sDate,
      endDate: eDate,
      tradingAccount: {
        openingStock,
        purchasesNet,
        directExpenses,
        salesNet,
        directIncomes,
        closingStock,
        cogs,
        grossProfit,
        grossMarginPercent,
      },
      profitAndLoss: {
        indirectIncomes,
        indirectExpenses,
        totalIndirectIncome,
        totalIndirectExpense,
        netProfit,
        netMarginPercent,
      },
      balanceSheet: {
        liabilitiesAndEquity: {
          capitalAndReserves: capitalAndReservesList,
          nonCurrentLiabilities: nonCurrentLiabilitiesList,
          currentLiabilities: currentLiabilitiesList,
          netProfitTransfer: netProfit,
          totalLiabilitiesAndEquity,
        },
        assets: {
          fixedAssets: fixedAssetsList,
          currentAssets: currentAssetsList,
          totalAssets,
        },
        difference: round2(totalAssets - totalLiabilitiesAndEquity),
        isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
      },
      taxSummary: {
        outputCgst,
        outputSgst,
        outputIgst,
        totalOutputGst,
        inputCgst,
        inputSgst,
        inputIgst,
        totalInputGst,
        netGstPayable,
        tdsPayable,
        tdsReceivable,
      },
    };
  }

  public getBankReconciliation(accountId: number, asOfDate?: string): BankReconciliationResult {
    const conn = this.getConn();
    const dateLimit = cleanYMD(asOfDate, todayLocalYMD());

    const accRow = conn.prepare('SELECT * FROM chart_of_accounts WHERE account_id = ? AND COALESCE(is_deleted, 0) = 0').get(accountId) as any;
    if (!accRow) throw new Error(`Account #${accountId} not found`);

    const rows = conn
      .prepare(`
        SELECT
          l.line_id, e.entry_id, e.entry_number, COALESCE(e.voucher_type, 'JV') as voucher_type,
          e.entry_date, e.reference_number,
          COALESCE(NULLIF(l.narration, ''), e.notes, '') as narration,
          l.debit_amount, l.credit_amount, l.reconciled_date, COALESCE(l.bank_ref_no, '') as bank_ref_no,
          (
            SELECT GROUP_CONCAT(DISTINCT a2.account_name)
            FROM journal_entry_lines l2
            JOIN chart_of_accounts a2 ON l2.account_id = a2.account_id
            WHERE l2.entry_id = e.entry_id AND l2.account_id != l.account_id
          ) as contra_particulars
        FROM journal_entry_lines l
        JOIN journal_entries e ON l.entry_id = e.entry_id
        WHERE COALESCE(e.is_cancelled, 0) = 0
          AND COALESCE(e.is_deleted, 0) = 0
          AND COALESCE(l.is_deleted, 0) = 0
          AND l.account_id = ?
          AND DATE(SUBSTR(e.entry_date, 1, 10)) <= DATE(?)
        ORDER BY e.entry_date DESC, l.line_id DESC
      `)
      .all(accountId, dateLimit) as any[];

    let totalDebit = 0;
    let totalCredit = 0;
    let unclearedDeposits = 0;
    let unclearedWithdrawals = 0;
    let reconciledCount = 0;
    let unreconciledCount = 0;

    const lines = rows.map((r) => {
      const d = round2(r.debit_amount);
      const c = round2(r.credit_amount);
      totalDebit += d;
      totalCredit += c;
      if (r.reconciled_date) {
        reconciledCount++;
      } else {
        unreconciledCount++;
        unclearedDeposits += d;
        unclearedWithdrawals += c;
      }
      return {
        line_id: r.line_id,
        entry_id: r.entry_id,
        entry_number: r.entry_number,
        voucher_type: r.voucher_type || 'JV',
        entry_date: r.entry_date,
        reference_number: r.reference_number || '',
        contra_particulars: r.contra_particulars || 'Bank Entry',
        narration: r.narration || '',
        debit_amount: d,
        credit_amount: c,
        reconciled_date: r.reconciled_date || null,
        bank_ref_no: r.bank_ref_no || '',
      };
    });

    const bookBalance = round2(totalDebit - totalCredit);
    const bankStatementBalance = round2(bookBalance - unclearedDeposits + unclearedWithdrawals);

    return {
      account: {
        account_id: accRow.account_id,
        account_code: accRow.account_code,
        account_name: accRow.account_name,
        account_type: accRow.account_type as AccountCategory,
        account_group: accRow.account_group || '',
        current_balance: round2(accRow.current_balance),
        is_system: Number(accRow.is_system || 0),
        is_active: Number(accRow.is_active || 1),
      },
      asOfDate: dateLimit,
      bookBalance,
      unclearedDeposits: round2(unclearedDeposits),
      unclearedWithdrawals: round2(unclearedWithdrawals),
      bankStatementBalance,
      reconciledCount,
      unreconciledCount,
      lines,
    };
  }

  public reconcileBankLines(
    updates: Array<{ line_id: number; reconciled_date: string | null; bank_ref_no?: string }>
  ): number {
    const conn = this.getConn();
    return conn.transaction(() => {
      const settingsRepo = new SettingsRepository(conn);
      const stmt = conn.prepare(`
        UPDATE journal_entry_lines SET reconciled_date = ?, bank_ref_no = ? WHERE line_id = ?
      `);
      let count = 0;
      for (const u of updates) {
        if (u.reconciled_date) {
          settingsRepo.assertDateNotLocked(u.reconciled_date);
        }
        stmt.run(u.reconciled_date || null, u.bank_ref_no || '', u.line_id);
        count++;
      }
      if (count > 0) {
        this.logAudit('BRS', updates[0].line_id, `BRS-${count}-LINES`, 'RECONCILED', null, {
          updatedLines: updates,
        });
      }
      return count;
    });
  }

  public listAuditLogs(filter?: { search?: string; action?: string; startDate?: string; endDate?: string }): AccountingAuditLogItem[] {
    const conn = this.getConn();
    const where: string[] = [];
    const params: any[] = [];

    if (filter?.action && filter.action !== 'ALL') {
      where.push('action = ?');
      params.push(filter.action);
    }
    if (filter?.startDate) {
      where.push('DATE(created_at) >= DATE(?)');
      params.push(filter.startDate);
    }
    if (filter?.endDate) {
      where.push('DATE(created_at) <= DATE(?)');
      params.push(filter.endDate);
    }
    if (filter?.search && filter.search.trim()) {
      where.push('(voucher_number LIKE ? OR entity_type LIKE ? OR user_name LIKE ?)');
      const s = `%${filter.search.trim()}%`;
      params.push(s, s, s);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return conn
      .prepare(`SELECT * FROM accounting_audit_log ${whereSql} ORDER BY audit_id DESC LIMIT 300`)
      .all(...params) as AccountingAuditLogItem[];
  }
}
