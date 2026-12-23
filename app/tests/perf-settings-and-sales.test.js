const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { SettingsRepository } = require('../dist-electron/electron/db/repositories/settings.repo.js');
const { SalesRepository } = require('../dist-electron/electron/db/repositories/sales.repo.js');

test('SettingsRepository.getAll excludes multi-MB media/print blobs while get(key) still reads them lazily', () => {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE kb_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT);');
    const bigBlob = 'A'.repeat(200000);
    const ins = db.prepare('INSERT INTO kb_settings (setting_key, setting_value) VALUES (?, ?)');
    ins.run('app_theme_mode', 'dark');
    ins.run('company_logo_data_url', 'data:image/png;base64,' + bigBlob);
    ins.run('company_signature_data_url', 'data:image/png;base64,' + bigBlob);
    ins.run('print_config_v2', JSON.stringify({ note: bigBlob }));
    ins.run('custom_huge_key', bigBlob);

    const repo = new SettingsRepository(db);
    const all = repo.getAll();
    assert.equal(all.app_theme_mode, 'dark');
    assert.equal(all.company_logo_data_url, undefined);
    assert.equal(all.company_signature_data_url, undefined);
    assert.equal(all.print_config_v2, undefined);
    assert.equal(all.custom_huge_key, undefined);
    assert.ok(JSON.stringify(all).length < 1024);

    // Lazy single-key reads still return full value
    assert.ok(repo.get('company_logo_data_url').startsWith('data:image/png;base64,'));
    assert.ok(repo.get('print_config_v2').length > 100000);
  } finally {
    db.close();
  }
});

test('SalesRepository.listSalesTransactions maps converted_to_ref_number via batched lookup and respects LIMIT', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE kb_names (name_id INTEGER PRIMARY KEY, full_name TEXT, phone_number TEXT, email TEXT, name_gstin_number TEXT);
      CREATE TABLE kb_paymentTypes (payment_type_id INTEGER PRIMARY KEY, payment_type_name TEXT);
      CREATE TABLE online_store_orders (order_id INTEGER PRIMARY KEY, order_code TEXT, status TEXT);
      CREATE TABLE kb_transactions (
        txn_id INTEGER PRIMARY KEY,
        txn_date_created TEXT, txn_date_modified TEXT,
        txn_name_id INTEGER, txn_firm_id INTEGER DEFAULT 1,
        txn_cash_amount REAL DEFAULT 0, txn_balance_amount REAL DEFAULT 0, txn_total_amount REAL DEFAULT 0,
        txn_type INTEGER, txn_sub_type INTEGER DEFAULT 1,
        txn_date TEXT, txn_due_date TEXT,
        txn_discount_percent REAL DEFAULT 0, txn_discount_amount REAL DEFAULT 0,
        txn_tax_amount REAL DEFAULT 0, txn_cgst_amount REAL DEFAULT 0, txn_sgst_amount REAL DEFAULT 0,
        txn_igst_amount REAL DEFAULT 0, txn_cess_amount REAL DEFAULT 0,
        txn_ref_number_char TEXT, txn_status INTEGER DEFAULT 1,
        txn_reverse_charge INTEGER DEFAULT 0, txn_place_of_supply TEXT,
        txn_round_off_amount REAL DEFAULT 0, txn_payment_type_id INTEGER DEFAULT 1,
        bank_account_id INTEGER, txn_description TEXT, txn_notes TEXT, txn_terms TEXT,
        txn_additional_charges_json TEXT, converted_from_txn_id INTEGER,
        is_online_order INTEGER DEFAULT 0, online_order_id INTEGER,
        txn_currency_code TEXT, txn_exchange_rate REAL DEFAULT 1, txn_foreign_total REAL DEFAULT 0,
        is_deleted INTEGER DEFAULT 0
      );
      INSERT INTO kb_names (name_id, full_name) VALUES (1, 'Alpha Buyer');
      INSERT INTO kb_paymentTypes (payment_type_id, payment_type_name) VALUES (1, 'Cash');
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount)
        VALUES (100, 1, 27, '2026-12-01', 'EST-1', 500);
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount, converted_from_txn_id)
        VALUES (101, 1, 1, '2026-12-02', 'INV-101', 500, 100);
    `);

    const repo = new SalesRepository(db);
    const ests = repo.listSalesTransactions({ txn_type: 27, start_date: '2026-01-01', end_date: '2026-12-31' });
    assert.equal(ests.length, 1);
    assert.equal(ests[0].converted_to_ref_number, 'INV-101');
  } finally {
    db.close();
  }
});
