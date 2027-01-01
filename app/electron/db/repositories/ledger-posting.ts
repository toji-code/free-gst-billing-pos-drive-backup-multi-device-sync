import { SQLiteConnection } from '../connection';
import { recordJournalGraphLazy } from './sync-hook';

export function round2(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export function todayLocalYMD(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function cleanYMD(val?: string | null, fallback?: string): string {
  const s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }
  return fallback || todayLocalYMD();
}

export interface BalancedJournalLineInput {
  accountId: number;
  debitAmount?: number;
  creditAmount?: number;
  narration?: string;
}

export interface PostBalancedJournalInput {
  entryNumber: string;
  entryDate: string;
  referenceNumber?: string;
  txnId?: number | null;
  voucherType?: string;
  partyName?: string;
  notes?: string;
  lines: BalancedJournalLineInput[];
}

/**
 * Ensures standard COA accounts seeded by Phase 18 (`011_phase18_treasury.sql`)
 * have proper Schedule III account_group and schedule_iii_head metadata so they
 * never get dropped from P&L or Balance Sheet queries.
 */
export function repairCoaMetadata(conn: SQLiteConnection): void {
  if (typeof (conn as any).isReadOnly === 'function' && (conn as any).isReadOnly()) return;
  const updates: Array<[string, string, string]> = [
    ['1015', 'Cash & Bank Equivalents', 'Cash & Cash Equivalents'],
    ['1060', 'Deposits & Advances', 'Short-Term Loans & Advances'],
    ['1070', 'Loans & Advances', 'Short-Term Loans & Advances'],
    ['2030', 'Loans', 'Borrowings'],
    ['4030', 'Indirect Incomes', 'Other Income'],
    ['5030', 'Indirect Expenses', 'Finance Costs'],
    ['5040', 'Indirect Expenses', 'Depreciation & Amortization'],
    ['5050', 'Indirect Expenses', 'Finance Costs'],
  ];
  const stmt = conn.prepare(`
    UPDATE chart_of_accounts
    SET
      account_group = CASE WHEN COALESCE(account_group, '') = '' THEN ? ELSE account_group END,
      schedule_iii_head = CASE WHEN COALESCE(schedule_iii_head, '') = '' THEN ? ELSE schedule_iii_head END
    WHERE account_code = ?
  `);
  for (const [code, grp, head] of updates) {
    stmt.run(grp, head, code);
  }
}

export function getOrCreateCoaAccount(
  conn: SQLiteConnection,
  code: string,
  name: string,
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE',
  accountGroup = '',
  scheduleHead = ''
): number {
  const cols = conn.prepare('PRAGMA table_info(chart_of_accounts)').all() as any[];
  const hasDeleted = cols.some((c) => c.name === 'is_deleted');
  const existing = conn
    .prepare(
      `SELECT account_id FROM chart_of_accounts WHERE account_code = ? ${
        hasDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''
      }`
    )
    .get(code) as { account_id?: number } | undefined;

  if (existing?.account_id) {
    return Number(existing.account_id);
  }

  const hasGroup = cols.some((c) => c.name === 'account_group');
  const res = hasGroup
    ? conn
        .prepare(
          `INSERT INTO chart_of_accounts (
             account_code, account_name, account_type, account_group, schedule_iii_head, is_system, is_active
           ) VALUES (?, ?, ?, ?, ?, 1, 1)`
        )
        .run(code, name, accountType, accountGroup || accountType, scheduleHead)
    : conn
        .prepare(
          `INSERT INTO chart_of_accounts (account_code, account_name, account_type, is_system, is_active)
           VALUES (?, ?, ?, 1, 1)`
        )
        .run(code, name, accountType);

  return Number(res.lastInsertRowid);
}

/**
 * Resolves account_id strictly by account_code first, falling back to fallbackId only if missing.
 */
export function resolveStandardCoaId(conn: SQLiteConnection, code: string): number {
  switch (code) {
    case '1010':
      return getOrCreateCoaAccount(conn, '1010', 'Cash-in-Hand', 'ASSET', 'Cash-in-Hand', 'Cash & Cash Equivalents');
    case '1015':
      return getOrCreateCoaAccount(conn, '1015', 'Cheques in Hand', 'ASSET', 'Cash & Bank Equivalents', 'Cash & Cash Equivalents');
    case '1020':
      return getOrCreateCoaAccount(conn, '1020', 'Bank Accounts', 'ASSET', 'Bank Accounts', 'Cash & Cash Equivalents');
    case '1030':
      return getOrCreateCoaAccount(conn, '1030', 'Accounts Receivable (Customers)', 'ASSET', 'Sundry Debtors (Receivables)', 'Trade Receivables');
    case '1040':
      return getOrCreateCoaAccount(conn, '1040', 'Inventory Asset', 'ASSET', 'Stock-in-Hand', 'Inventories');
    case '1050':
      return getOrCreateCoaAccount(conn, '1050', 'Input GST Credit (ITC)', 'ASSET', 'Input Tax Credit', 'Other Current Assets');
    case '2010':
      return getOrCreateCoaAccount(conn, '2010', 'Accounts Payable (Suppliers)', 'LIABILITY', 'Sundry Creditors (Payables)', 'Trade Payables');
    case '2020':
      return getOrCreateCoaAccount(conn, '2020', 'Output GST Payable', 'LIABILITY', 'Duties & Taxes', 'Other Current Liabilities');
    case '3010':
      return getOrCreateCoaAccount(conn, '3010', "Owner's Capital / Equity", 'EQUITY', 'Capital Account', 'Share Capital / Owner Capital');
    case '3020':
      return getOrCreateCoaAccount(conn, '3020', 'Retained Earnings', 'EQUITY', 'Reserves & Surplus', 'Reserves & Surplus');
    case '4010':
      return getOrCreateCoaAccount(conn, '4010', 'Sales Revenue', 'INCOME', 'Sales Accounts', 'Revenue from Operations');
    case '4020':
      return getOrCreateCoaAccount(conn, '4020', 'Other Income', 'INCOME', 'Indirect Incomes', 'Other Income');
    case '5010':
      return getOrCreateCoaAccount(conn, '5010', 'Cost of Goods Sold (COGS)', 'EXPENSE', 'Purchase Accounts', 'Cost of Materials & Purchases');
    case '5020':
      return getOrCreateCoaAccount(conn, '5020', 'Operating Expenses', 'EXPENSE', 'Indirect Expenses', 'Other Expenses');
    default:
      throw new Error(`Unknown standard COA code: ${code}`);
  }
}

export function recalculateCoaCurrentBalance(conn: SQLiteConnection, accountId: number): number | null {
  const acc = conn
    .prepare('SELECT account_id, account_type FROM chart_of_accounts WHERE account_id = ?')
    .get(accountId) as { account_id: number; account_type: string } | undefined;
  if (!acc) return null;

  const jeCols = conn.prepare('PRAGMA table_info(journal_entries)').all() as any[];
  const jlCols = conn.prepare('PRAGMA table_info(journal_entry_lines)').all() as any[];
  const hasJeDeleted = jeCols.some((c) => c.name === 'is_deleted');
  const hasJlDeleted = jlCols.some((c) => c.name === 'is_deleted');

  const agg = conn
    .prepare(`
      SELECT
        COALESCE(SUM(l.debit_amount), 0) AS d,
        COALESCE(SUM(l.credit_amount), 0) AS c
      FROM journal_entry_lines l
      JOIN journal_entries e ON l.entry_id = e.entry_id
      WHERE l.account_id = ?
        AND COALESCE(e.is_cancelled, 0) = 0
        ${hasJeDeleted ? 'AND COALESCE(e.is_deleted, 0) = 0' : ''}
        ${hasJlDeleted ? 'AND COALESCE(l.is_deleted, 0) = 0' : ''}
    `)
    .get(accountId) as { d: number; c: number };

  const d = Number(agg?.d || 0);
  const c = Number(agg?.c || 0);
  const bal =
    acc.account_type === 'ASSET' || acc.account_type === 'EXPENSE' ? round2(d - c) : round2(c - d);

  const isRo = typeof (conn as any).isReadOnly === 'function' ? Boolean((conn as any).isReadOnly()) : false;
  if (!isRo) {
    conn
      .prepare('UPDATE chart_of_accounts SET current_balance = ? WHERE account_id = ?')
      .run(bal, accountId);
  }
  return bal;
}

export function postBalancedJournal(conn: SQLiteConnection, input: PostBalancedJournalInput): number | null {
  const validLines = input.lines
    .map((l) => ({
      accountId: Number(l.accountId),
      debitAmount: round2(l.debitAmount || 0),
      creditAmount: round2(l.creditAmount || 0),
      narration: l.narration || '',
    }))
    .filter((l) => l.accountId > 0 && (l.debitAmount > 0.001 || l.creditAmount > 0.001));

  if (validLines.length === 0) return null;

  const totalDebit = round2(validLines.reduce((sum, l) => sum + l.debitAmount, 0));
  const totalCredit = round2(validLines.reduce((sum, l) => sum + l.creditAmount, 0));
  if (Math.abs(totalDebit - totalCredit) >= 0.01) {
    throw new Error(
      `Unbalanced double-entry journal "${input.entryNumber}": Debit ₹${totalDebit.toFixed(2)} != Credit ₹${totalCredit.toFixed(2)}`
    );
  }

  const jeCols = conn.prepare('PRAGMA table_info(journal_entries)').all() as any[];
  const hasVoucherType = jeCols.some((c) => c.name === 'voucher_type');
  const hasPartyName = jeCols.some((c) => c.name === 'party_name');
  const entryDate = cleanYMD(input.entryDate);
  const voucherType = input.voucherType || 'JV';

  // Ensure unique entry_number cleanly if a previous cancelled/stale row somehow used it
  let finalEntryNum = input.entryNumber;
  const conflict = conn
    .prepare('SELECT entry_id FROM journal_entries WHERE entry_number = ?')
    .get(finalEntryNum) as any;
  if (conflict) {
    finalEntryNum = `${input.entryNumber}-${Date.now().toString(36).slice(-4)}`;
  }

  const res = hasVoucherType
    ? conn
        .prepare(`
          INSERT INTO journal_entries (
            entry_number, entry_date, reference_number, txn_id, voucher_type${hasPartyName ? ', party_name' : ''}, notes
          ) VALUES (?, ?, ?, ?, ?${hasPartyName ? ', ?' : ''}, ?)
        `)
        .run(
          ...(hasPartyName
            ? [
                finalEntryNum,
                entryDate,
                input.referenceNumber || finalEntryNum,
                input.txnId ?? null,
                voucherType,
                input.partyName || '',
                input.notes || '',
              ]
            : [
                finalEntryNum,
                entryDate,
                input.referenceNumber || finalEntryNum,
                input.txnId ?? null,
                voucherType,
                input.notes || '',
              ])
        )
    : conn
        .prepare(`
          INSERT INTO journal_entries (entry_number, entry_date, reference_number, txn_id, notes)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(finalEntryNum, entryDate, input.referenceNumber || finalEntryNum, input.txnId ?? null, input.notes || '');

  const entryId = Number(res.lastInsertRowid);
  const lineStmt = conn.prepare(`
    INSERT INTO journal_entry_lines (entry_id, account_id, debit_amount, credit_amount, narration)
    VALUES (?, ?, ?, ?, ?)
  `);

  const touchedAccounts = new Set<number>();
  for (const l of validLines) {
    lineStmt.run(entryId, l.accountId, l.debitAmount, l.creditAmount, l.narration);
    touchedAccounts.add(l.accountId);
  }

  for (const accId of touchedAccounts) {
    recalculateCoaCurrentBalance(conn, accId);
  }

  recordJournalGraphLazy(entryId, conn, 'UPSERT');
  return entryId;
}

export function deleteJournalEntriesWhere(
  conn: SQLiteConnection,
  whereSql: string,
  params: any[]
): number {
  const entries = conn
    .prepare(`SELECT entry_id FROM journal_entries WHERE ${whereSql}`)
    .all(...params) as Array<{ entry_id: number }>;

  if (entries.length === 0) return 0;

  const touchedAccounts = new Set<number>();
  for (const e of entries) {
    const lineAccs = conn
      .prepare('SELECT DISTINCT account_id FROM journal_entry_lines WHERE entry_id = ?')
      .all(e.entry_id) as Array<{ account_id: number }>;
    for (const la of lineAccs) {
      touchedAccounts.add(Number(la.account_id));
    }
    recordJournalGraphLazy(e.entry_id, conn, 'DELETE');
    conn.prepare('DELETE FROM journal_entry_lines WHERE entry_id = ?').run(e.entry_id);
    conn.prepare('DELETE FROM journal_entries WHERE entry_id = ?').run(e.entry_id);
  }

  for (const accId of touchedAccounts) {
    recalculateCoaCurrentBalance(conn, accId);
  }

  return entries.length;
}

export function deleteJournalsByTxnId(conn: SQLiteConnection, txnId: number): number {
  return deleteJournalEntriesWhere(conn, 'txn_id = ?', [txnId]);
}

export function deleteJournalsByReference(conn: SQLiteConnection, referenceNumber: string): number {
  return deleteJournalEntriesWhere(conn, 'reference_number = ?', [referenceNumber]);
}

/**
 * Replaces or removes an entity Opening Balance journal (entry_number = 'OB-...').
 * Placed at '1970-01-01' so it populates Opening columns in Trial Balance & Account Ledger
 * without inflating period Trading/P&L flows.
 */
export function upsertOpeningBalanceJournal(
  conn: SQLiteConnection,
  entryNumber: string,
  notes: string,
  lines: BalancedJournalLineInput[]
): void {
  const existing = conn
    .prepare('SELECT entry_id FROM journal_entries WHERE entry_number = ?')
    .all(entryNumber) as Array<{ entry_id: number }>;

  const touched = new Set<number>();
  for (const e of existing) {
    const accRows = conn
      .prepare('SELECT DISTINCT account_id FROM journal_entry_lines WHERE entry_id = ?')
      .all(e.entry_id) as Array<{ account_id: number }>;
    for (const r of accRows) touched.add(Number(r.account_id));
    recordJournalGraphLazy(e.entry_id, conn, 'DELETE');
    conn.prepare('DELETE FROM journal_entry_lines WHERE entry_id = ?').run(e.entry_id);
    conn.prepare('DELETE FROM journal_entries WHERE entry_id = ?').run(e.entry_id);
  }

  const validLines = lines
    .map((l) => ({
      accountId: Number(l.accountId),
      debitAmount: round2(l.debitAmount || 0),
      creditAmount: round2(l.creditAmount || 0),
      narration: l.narration || notes,
    }))
    .filter((l) => l.accountId > 0 && (l.debitAmount > 0.001 || l.creditAmount > 0.001));

  if (validLines.length >= 2) {
    postBalancedJournal(conn, {
      entryNumber,
      entryDate: '1970-01-01',
      referenceNumber: entryNumber,
      txnId: null,
      voucherType: 'JV',
      notes,
      lines: validLines,
    });
  } else {
    for (const accId of touched) {
      recalculateCoaCurrentBalance(conn, accId);
    }
  }
}

/**
 * Reconciles Opening Balance JVs (`OB-BANK-*`, `OB-PTY-*`, `OB-ITEM-ALL`) from operational
 * masters so Trial Balance, Cash/Bank GL ledgers, and Balance Sheet remain exact even when
 * opening balances were imported or edited directly.
 */
export function syncOpeningBalanceJournals(conn: SQLiteConnection): void {
  if (typeof (conn as any).isReadOnly === 'function' && (conn as any).isReadOnly()) return;
  repairCoaMetadata(conn);

  const equityId = resolveStandardCoaId(conn, '3020');
  const cashCoaId = resolveStandardCoaId(conn, '1010');
  const bankCoaId = resolveStandardCoaId(conn, '1020');
  const arId = resolveStandardCoaId(conn, '1030');
  const apId = resolveStandardCoaId(conn, '2010');
  const stockCoaId = resolveStandardCoaId(conn, '1040');

  const bankCols = conn.prepare('PRAGMA table_info(kb_bank_accounts)').all() as any[];
  const hasBankDeleted = bankCols.some((c) => c.name === 'is_deleted');

  // 1. Opening Cash (account_id = 1 or account_type = 2)
  const cashRow = conn
    .prepare(
      `SELECT COALESCE(SUM(opening_balance), 0) AS op FROM kb_bank_accounts WHERE (account_id = 1 OR account_type = 2) AND is_active = 1 ${
        hasBankDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''
      }`
    )
    .get() as any;
  const cashOp = round2(cashRow?.op || 0);
  syncSingleOpeningEntry(conn, 'OB-OPENING-CASH', cashCoaId, equityId, cashOp, 'Opening Cash Balance');

  // 2. Opening Bank (account_id > 1 and account_type != 2)
  const bankRow = conn
    .prepare(
      `SELECT COALESCE(SUM(opening_balance), 0) AS op FROM kb_bank_accounts WHERE account_id != 1 AND COALESCE(account_type, 1) != 2 AND is_active = 1 ${
        hasBankDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''
      }`
    )
    .get() as any;
  const bankOp = round2(bankRow?.op || 0);
  syncSingleOpeningEntry(conn, 'OB-OPENING-BANK', bankCoaId, equityId, bankOp, 'Opening Bank Balances');

  // 3. Party Opening Receivable / Payable
  // When explicit opening balance transactions (txn_type = 5 Receivable / 6 Payable) exist
  // (e.g. imported Vyapar companies), use those TRUE opening amounts — NEVER closing kb_names.amount!
  const txnObCols = conn.prepare('PRAGMA table_info(kb_transactions)').all() as any[];
  const hasTxnDeleted = txnObCols.some((c) => c.name === 'is_deleted');
  const obTxnRow = conn
    .prepare(`
      SELECT
        COUNT(*) AS ob_cnt,
        COALESCE(SUM(CASE WHEN txn_type = 5 THEN COALESCE(NULLIF(txn_total_amount, 0), txn_cash_amount + txn_balance_amount) ELSE 0 END), 0) AS ob_ar,
        COALESCE(SUM(CASE WHEN txn_type = 6 THEN COALESCE(NULLIF(txn_total_amount, 0), txn_cash_amount + txn_balance_amount) ELSE 0 END), 0) AS ob_ap
      FROM kb_transactions
      WHERE txn_type IN (5, 6)
        AND COALESCE(txn_status, 1) != 4
        ${hasTxnDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''}
    `)
    .get() as any;

  let opAr = 0;
  let opAp = 0;
  if (Number(obTxnRow?.ob_cnt || 0) > 0) {
    opAr = round2(obTxnRow?.ob_ar || 0);
    opAp = round2(obTxnRow?.ob_ap || 0);
  } else {
    const nameCols = conn.prepare('PRAGMA table_info(kb_names)').all() as any[];
    const hasNameDeleted = nameCols.some((c) => c.name === 'is_deleted');
    const partyRow = conn
      .prepare(`
        SELECT
          COALESCE(SUM(CASE
            WHEN COALESCE(opening_balance, 0) != 0 AND COALESCE(opening_balance_type, 'to_receive') != 'to_pay'
              THEN ABS(opening_balance)
            ELSE 0
          END), 0) AS op_ar,
          COALESCE(SUM(CASE
            WHEN COALESCE(opening_balance, 0) != 0 AND opening_balance_type = 'to_pay'
              THEN ABS(opening_balance)
            ELSE 0
          END), 0) AS op_ap
        FROM kb_names
        WHERE name_is_active = 1 ${hasNameDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''}
      `)
      .get() as any;
    opAr = round2(partyRow?.op_ar || 0);
    opAp = round2(partyRow?.op_ap || 0);
  }
  syncSingleOpeningEntry(conn, 'OB-OPENING-AR', arId, equityId, opAr, 'Opening Customer Receivables');
  syncSingleOpeningEntry(conn, 'OB-OPENING-AP', equityId, apId, opAp, 'Opening Supplier Payables');

  // 4. Opening Stock Valuation
  const itemCols = conn.prepare('PRAGMA table_info(kb_items)').all() as any[];
  const hasItemDeleted = itemCols.some((c) => c.name === 'is_deleted');
  const hasOpPrice = itemCols.some((c) => c.name === 'opening_stock_price');
  const stockRow = conn
    .prepare(`
      SELECT COALESCE(SUM(
        COALESCE(opening_stock_quantity, 0) *
        COALESCE(${hasOpPrice ? 'NULLIF(opening_stock_price, 0),' : ''} item_purchase_unit_price, 0)
      ), 0) AS op_stk
      FROM kb_items
      WHERE item_is_active = 1 AND item_type = 1 ${hasItemDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''}
    `)
    .get() as any;
  syncSingleOpeningEntry(conn, 'OB-OPENING-STOCK', stockCoaId, equityId, round2(stockRow?.op_stk || 0), 'Opening Inventory Stock');
}

function syncSingleOpeningEntry(
  conn: SQLiteConnection,
  entryNumber: string,
  debitAccId: number,
  creditAccId: number,
  amount: number,
  label: string
): void {
  const existing = conn
    .prepare(`
      SELECT e.entry_id, l.account_id, l.debit_amount, l.credit_amount
      FROM journal_entries e
      JOIN journal_entry_lines l ON e.entry_id = l.entry_id
      WHERE e.entry_number = ?
    `)
    .all(entryNumber) as Array<{ entry_id: number; account_id: number; debit_amount: number; credit_amount: number }>;

  if (amount <= 0.001) {
    if (existing.length > 0) {
      upsertOpeningBalanceJournal(conn, entryNumber, label, []);
    }
    return;
  }

  const matches =
    existing.length === 2 &&
    existing.some((r) => r.account_id === debitAccId && Math.abs(r.debit_amount - amount) < 0.01) &&
    existing.some((r) => r.account_id === creditAccId && Math.abs(r.credit_amount - amount) < 0.01);

  if (!matches) {
    upsertOpeningBalanceJournal(conn, entryNumber, label, [
      { accountId: debitAccId, debitAmount: amount, narration: label },
      { accountId: creditAccId, creditAmount: amount, narration: label },
    ]);
  }
}
