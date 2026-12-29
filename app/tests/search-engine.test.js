'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const {
  sanitizeFtsQuery,
  ensureSearchIndexes,
  SearchService,
} = require('../dist-electron/electron/services/search.service.js');

function createTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name TEXT NOT NULL,
      item_code TEXT,
      item_hsn_sac_code TEXT,
      item_sale_unit_price REAL DEFAULT 0,
      item_purchase_unit_price REAL DEFAULT 0,
      item_mrp REAL DEFAULT 0,
      item_stock_quantity REAL DEFAULT 0,
      item_base_unit_id INTEGER,
      item_tax_id INTEGER,
      item_is_active INTEGER DEFAULT 1
    );

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      phone_number TEXT,
      email TEXT,
      name_gstin_number TEXT,
      amount REAL DEFAULT 0,
      name_type INTEGER DEFAULT 1
    );

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_ref_number_char TEXT,
      txn_date TEXT,
      txn_type INTEGER DEFAULT 1,
      txn_cash_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_name_id INTEGER,
      txn_description TEXT
    );
  `);

  ensureSearchIndexes(db);
  return db;
}

test('sanitizeFtsQuery handles quotes, punctuation, and reserved keywords safely', () => {
  assert.equal(sanitizeFtsQuery('10" pipe'), '"10"* "pipe"*');
  assert.equal(sanitizeFtsQuery('A&B C++'), '"A"* "B"* "C"*');
  assert.equal(sanitizeFtsQuery('bread AND butter OR jam NOT honey'), '"bread"* "butter"* "jam"* "honey"*');
  assert.equal(sanitizeFtsQuery('   *** !!!  '), null);
  assert.equal(sanitizeFtsQuery('AND OR NOT NEAR'), null);
});

test('searchItems ranks exact code/barcode above prefix name above multi-word FTS5', () => {
  const db = createTestDb();
  try {
    const ins = db.prepare(`
      INSERT INTO kb_items (item_name, item_code, item_hsn_sac_code, item_sale_unit_price, item_mrp, item_stock_quantity)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    ins.run('Cadbury Dairy Milk Chocolate 100g', '8901234', '1806', 80, 90, 25);
    ins.run('Chocolate Syrup 500ml', 'CHOC500', '1806', 150, 175, 10);
    ins.run('100g Dark Choc Bar', '890123456', '1806', 120, 140, 5);

    // Exact code match ranks #1
    const byCode = SearchService.searchItems(db, { query: '8901234', limit: 10 });
    assert.ok(byCode.length >= 1);
    assert.equal(byCode[0].code, '8901234');

    // Multi-word out-of-order FTS5 match
    const byMulti = SearchService.searchItems(db, { query: 'choc 100', limit: 10 });
    assert.ok(byMulti.length >= 1);
    assert.ok(byMulti.some((r) => r.name.includes('Cadbury Dairy Milk Chocolate 100g')));
  } finally {
    db.close();
  }
});

test('searchParties matches phone, GSTIN (name_gstin_number), and partial name', () => {
  const db = createTestDb();
  try {
    const ins = db.prepare(`
      INSERT INTO kb_names (full_name, phone_number, email, name_gstin_number, amount, name_type)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    ins.run('Apex Traders Pvt Ltd', '9876543210', 'apex@example.com', '29ABCDE1234F1Z5', 15000, 1);
    ins.run('Global Supplies', '9123456789', 'global@example.com', '27XYZAB9876K1Z2', -4500, 2);

    const byPhone = SearchService.searchParties(db, { query: '9876543210' });
    assert.equal(byPhone.length, 1);
    assert.equal(byPhone[0].name, 'Apex Traders Pvt Ltd');

    const byGstin = SearchService.searchParties(db, { query: '27XYZAB9876K1Z2' });
    assert.equal(byGstin.length, 1);
    assert.equal(byGstin[0].name, 'Global Supplies');

    const byPartial = SearchService.searchParties(db, { query: 'apex trad' });
    assert.equal(byPartial.length, 1);
    assert.equal(byPartial[0].gstin, '29ABCDE1234F1Z5');
  } finally {
    db.close();
  }
});

test('FTS5 triggers auto-sync on INSERT, UPDATE, and DELETE', () => {
  const db = createTestDb();
  try {
    const info = db
      .prepare(`INSERT INTO kb_items (item_name, item_code, item_hsn_sac_code) VALUES (?, ?, ?)`)
      .run('Original Alpha Widget', 'AW-01', '8471');
    const id = Number(info.lastInsertRowid);

    assert.equal(SearchService.searchItems(db, { query: 'Alpha' }).length, 1);

    db.prepare(`UPDATE kb_items SET item_name = ? WHERE item_id = ?`).run('Renamed Omega Gadget', id);
    assert.equal(SearchService.searchItems(db, { query: 'Alpha' }).length, 0);
    assert.equal(SearchService.searchItems(db, { query: 'Omega' }).length, 1);

    db.prepare(`DELETE FROM kb_items WHERE item_id = ?`).run(id);
    assert.equal(SearchService.searchItems(db, { query: 'Omega' }).length, 0);
  } finally {
    db.close();
  }
});
