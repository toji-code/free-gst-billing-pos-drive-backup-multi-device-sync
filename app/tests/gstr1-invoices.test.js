const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { GstComplianceRepository } = require('../dist-electron/electron/db/repositories/gst-compliance.repo.js');

function createGstTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm_name TEXT,
      firm_gstin TEXT,
      firm_state TEXT
    );
    INSERT INTO kb_firms (firm_name, firm_gstin, firm_state)
    VALUES ('Test Store', '29AAACB0000A1Z5', '29-Karnataka');

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT,
      name_gstin_number TEXT,
      name_state TEXT
    );
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES
      (1, 'Unregistered Customer', '', '29-Karnataka'),
      (2, 'GST Buyer Pvt Ltd', '29ABCDE1234F1Z5', '29-Karnataka');

    CREATE TABLE kb_tax_code (
      tax_code_id INTEGER PRIMARY KEY,
      tax_rate REAL
    );
    INSERT INTO kb_tax_code (tax_code_id, tax_rate) VALUES (1, 18);

    CREATE TABLE kb_item_units (
      unit_id INTEGER PRIMARY KEY,
      unit_name TEXT,
      unit_short_name TEXT
    );
    INSERT INTO kb_item_units (unit_id, unit_name, unit_short_name) VALUES (1, 'Pieces', 'PCS');

    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY,
      item_name TEXT,
      item_hsn_sac_code TEXT,
      base_unit_id INTEGER
    );
    INSERT INTO kb_items (item_id, item_name, item_hsn_sac_code, base_unit_id) VALUES (1, 'Widget', '8471', 1);

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY,
      txn_type INTEGER,
      txn_ref_number_char TEXT,
      txn_date TEXT,
      txn_name_id INTEGER,
      txn_total_amount REAL,
      txn_cash_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_place_of_supply TEXT,
      txn_reverse_charge INTEGER DEFAULT 0,
      txn_tax_amount REAL DEFAULT 0,
      txn_cgst_amount REAL DEFAULT 0,
      txn_sgst_amount REAL DEFAULT 0,
      txn_igst_amount REAL DEFAULT 0,
      txn_cess_amount REAL DEFAULT 0,
      txn_round_off_amount REAL DEFAULT 0,
      txn_itc_applicable INTEGER DEFAULT 1,
      txn_status INTEGER DEFAULT 1,
      is_deleted INTEGER DEFAULT 0
    );

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY AUTOINCREMENT,
      lineitem_txn_id INTEGER,
      item_id INTEGER,
      item_name TEXT DEFAULT 'Widget',
      lineitem_hsn_sac_code TEXT DEFAULT '8471',
      lineitem_unit_id INTEGER DEFAULT 1,
      quantity REAL,
      priceperunit REAL,
      total_amount REAL DEFAULT 0,
      lineitem_tax_id INTEGER,
      lineitem_taxable_amount REAL,
      lineitem_tax_amount REAL,
      lineitem_igst_amount REAL DEFAULT 0,
      lineitem_cgst_amount REAL DEFAULT 0,
      lineitem_sgst_amount REAL DEFAULT 0,
      lineitem_cess_amount REAL DEFAULT 0,
      is_deleted INTEGER DEFAULT 0
    );

    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount)
    VALUES
      (10, 1, 'INV-00001', '2026-12-05 10:00:00', 1, 1180, 180, 90, 90),
      (11, 1, 'INV-00002', '2026-12-06 11:00:00', 2, 2360, 360, 180, 180),
      (12, 1, 'INV-CANCEL', '2026-12-07 12:00:00', 1, 500, 0, 0, 0);
    UPDATE kb_transactions SET txn_status = 4 WHERE txn_id = 12;

    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES
      (10, 1, 1, 1000, 1, 1000, 180, 90, 90),
      (11, 1, 2, 1000, 1, 2000, 360, 180, 180);

    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_itc_applicable)
    VALUES (20, 2, 'PB-0001', '2026-12-04 09:00:00', 2, 590, 90, 45, 45, 1);

    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES (20, 1, 1, 500, 1, 500, 90, 45, 45);
  `);
  return db;
}

test('GSTR-1 returns individual invoices matching KPI count & total and excludes cancelled', () => {
  const db = createGstTestDb();
  try {
    const repo = new GstComplianceRepository(db);
    const g1 = repo.getGSTR1Report('2026-12-01', '2026-12-31');
    assert.equal(g1.summary.totalInvoices, 2);
    assert.equal(g1.invoices.length, 2);
    assert.equal(g1.summary.totalInvoiceValue, 3540);
    const sumInv = g1.invoices.reduce((acc, r) => acc + r.invoiceValue, 0);
    assert.equal(sumInv, 3540);
    assert.equal(g1.invoices[0].category, 'B2CS');
    assert.equal(g1.invoices[1].category, 'B2B');
    assert.equal(g1.invoices[0].txnId, 10);
    assert.equal(g1.invoices[1].txnId, 11);

    const g2 = repo.getGSTR2Report('2026-12-01', '2026-12-31');
    assert.equal(g2.b2bPurchases.length, 1);
    assert.equal(g2.b2bPurchases[0].txnId, 20);
  } finally {
    db.close();
  }
});
