const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const { BankingRepository } = require('../dist-electron/electron/db/repositories/banking.repo');

function createBankTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_bank_accounts (
      account_id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_name TEXT DEFAULT '',
      account_display_name TEXT DEFAULT '',
      bank_name TEXT DEFAULT '',
      account_number TEXT DEFAULT '',
      ifsc_code TEXT DEFAULT '',
      upi_id TEXT DEFAULT '',
      opening_balance REAL DEFAULT 0,
      current_balance REAL DEFAULT 0,
      account_type INTEGER DEFAULT 1,
      is_default INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );
    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT DEFAULT ''
    );
    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_type INTEGER NOT NULL,
      txn_sub_type INTEGER DEFAULT 1,
      txn_status INTEGER DEFAULT 3,
      txn_date TEXT NOT NULL,
      txn_cash_amount REAL DEFAULT 0,
      txn_total_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_payment_type_id INTEGER DEFAULT 1,
      txn_ref_number_char TEXT DEFAULT '',
      txn_description TEXT DEFAULT '',
      txn_name_id INTEGER,
      bank_account_id INTEGER DEFAULT 1,
      from_bank_account_id INTEGER,
      cheque_number TEXT DEFAULT '',
      is_deleted INTEGER DEFAULT 0,
      is_reconciled INTEGER DEFAULT 0
    );
    CREATE TABLE kb_linked_transactions (
      link_id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_txn_id INTEGER,
      target_txn_id INTEGER,
      linked_amount REAL DEFAULT 0
    );
    CREATE TABLE kb_cash_adjustments (
      adj_id INTEGER PRIMARY KEY AUTOINCREMENT,
      adj_date TEXT,
      adj_type INTEGER,
      amount REAL,
      description TEXT
    );
    CREATE TABLE kb_cheque_register (
      cheque_id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_id INTEGER,
      party_id INTEGER,
      cheque_number TEXT,
      cheque_date TEXT,
      cleared_date TEXT,
      direction TEXT,
      amount REAL,
      status INTEGER,
      target_bank_id INTEGER
    );
    CREATE TABLE kb_loan_transactions (
      txn_id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER,
      bank_account_id INTEGER,
      payment_date TEXT,
      txn_kind TEXT,
      principal_paid REAL,
      interest_paid REAL,
      ref_no TEXT,
      notes TEXT
    );
    CREATE TABLE kb_loans (
      loan_id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_name TEXT,
      loan_type TEXT
    );
  `);

  db.prepare(`INSERT INTO kb_bank_accounts (account_id, account_name, account_display_name, opening_balance, current_balance, account_type, is_active) VALUES (1, 'Cash-in-Hand', 'Cash-in-Hand', 0, 0, 2, 1)`).run();
  db.prepare(`INSERT INTO kb_bank_accounts (account_id, account_name, account_display_name, opening_balance, current_balance, account_type, is_active) VALUES (4, 'YES BANK C A', 'YES BANK C A', 1000, 1000, 1, 1)`).run();
  db.prepare(`INSERT INTO kb_names (name_id, full_name) VALUES (10, 'Acme Corp')`).run();

  // Paid sale (+500), Payment-In (+250.50), Expense (-100.25)
  const ins = db.prepare(`
    INSERT INTO kb_transactions (txn_type, txn_status, txn_date, txn_cash_amount, txn_total_amount, txn_payment_type_id, txn_ref_number_char, txn_name_id, bank_account_id)
    VALUES (?, 3, ?, ?, ?, 3, ?, 10, 4)
  `);
  ins.run(1, '2026-04-01', 500, 500, 'INV-1');
  ins.run(3, '2026-04-02', 250.5, 250.5, 'PIN-1');
  ins.run(7, '2026-04-03', 100.25, 100.25, 'EXP-1');

  return db;
}

test('getAccountStatement reconciles Opening + Deposits - Withdrawals === Closing and supports pagination', () => {
  const db = createBankTestDb();
  const repo = new BankingRepository(db);

  const stmt = repo.getAccountStatement(4, { limit: 2, offset: 0 });
  assert.equal(stmt.openingBalance, 1000);
  assert.equal(stmt.totalDeposits, 750.5);
  assert.equal(stmt.totalWithdrawals, 100.25);
  assert.equal(stmt.closingBalance, 1650.25);
  assert.equal(stmt.account.current_balance, 1650.25);
  assert.equal(stmt.totalCount, 3);
  assert.equal(stmt.hasMore, true);
  assert.equal(stmt.entries.length, 2);
  assert.equal(stmt.entries[0].ref_number, 'EXP-1');
  assert.equal(stmt.entries[0].running_balance, 1650.25);

  const page2 = repo.getAccountStatement(4, { limit: 2, offset: 2 });
  assert.equal(page2.entries.length, 1);
  assert.equal(page2.hasMore, false);
  assert.equal(page2.entries[0].ref_number, 'INV-1');
  assert.equal(page2.entries[0].running_balance, 1500);

  const ranged = repo.getAccountStatement(4, { startDate: '2026-04-02', endDate: '2026-04-03' });
  assert.equal(ranged.openingBeforeRange, 1500);
  assert.equal(ranged.totalDeposits, 250.5);
  assert.equal(ranged.totalWithdrawals, 100.25);
  assert.equal(ranged.closingBalance, 1650.25);
  assert.equal(ranged.hasAnyEntries, true);

  db.close();
});
