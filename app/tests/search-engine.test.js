'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const {
  sanitizeFtsQuery,
  ensureSearchIndexes,
  SearchService,
} = require('../dist-electron/electron/services/search.service.js');

function createTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_units (
      unit_id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_short_name TEXT
    );
    CREATE TABLE kb_tax_list (
      tax_id INTEGER PRIMARY KEY AUTOINCREMENT,
      tax_rate REAL DEFAULT 0
    );
    CREATE TABLE kb_categories (
      category_id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_name TEXT
    );
    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name TEXT NOT NULL,
      item_code TEXT,
      item_hsn_sac_code TEXT,
      item_sale_unit_price REAL DEFAULT 0,
      item_purchase_unit_price REAL DEFAULT 0,
      item_mrp REAL DEFAULT 0,
      item_stock_quantity REAL DEFAULT 0,
      base_unit_id INTEGER,
      item_tax_id INTEGER,
      item_category_id INTEGER,
      item_is_active INTEGER DEFAULT 1
    );

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      phone_number TEXT,
      email TEXT,
      name_gstin_number TEXT,
      address TEXT,
      name_state TEXT,
      pincode TEXT,
      amount REAL DEFAULT 0,
      name_type INTEGER DEFAULT 1,
      name_is_active INTEGER DEFAULT 1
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

test('searchItems returns Top 20 on empty query, joins unit/tax, ranks exact code, and catches typos', () => {
  const db = createTestDb();
  try {
    db.prepare(`INSERT INTO kb_units (unit_short_name) VALUES ('PCS')`).run();
    db.prepare(`INSERT INTO kb_tax_list (tax_rate) VALUES (18)`).run();
    db.prepare(`INSERT INTO kb_categories (category_name) VALUES ('Biscuits')`).run();

    const ins = db.prepare(`
      INSERT INTO kb_items (item_name, item_code, item_hsn_sac_code, item_sale_unit_price, item_mrp, item_stock_quantity, base_unit_id, item_tax_id, item_category_id)
      VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1)
    `);
    ins.run('Cadbury Dairy Milk Chocolate 100g', '8901234', '1806', 80, 90, 25);
    ins.run('Britannia Good Day Cookies', 'BRIT01', '1905', 30, 35, 40);
    ins.run('100g Dark Choc Bar', '890123456', '1806', 120, 140, 5);

    // Empty query returns Top items immediately with joined unit/tax
    const top = SearchService.searchItems(db, { query: '', limit: 20 });
    assert.equal(top.length, 3);
    assert.equal(top[0].unit, 'PCS');
    assert.equal(top[0].taxRate, 18);

    // Exact code match ranks #1
    const byCode = SearchService.searchItems(db, { query: '8901234', limit: 10 });
    assert.equal(byCode[0].code, '8901234');

    // Multi-word out-of-order FTS5 match
    const byMulti = SearchService.searchItems(db, { query: 'choc 100', limit: 10 });
    assert.ok(byMulti.some((r) => r.name.includes('Cadbury Dairy Milk Chocolate 100g')));

    // Typo tolerance ("britania" -> "Britannia")
    const byTypo = SearchService.searchItems(db, { query: 'britania', limit: 10 });
    assert.ok(byTypo.some((r) => r.name.includes('Britannia Good Day')));
  } finally {
    db.close();
  }
});

test('searchParties matches phone, phone-tail, GSTIN, address, and returns empty-query recents', () => {
  const db = createTestDb();
  try {
    const ins = db.prepare(`
      INSERT INTO kb_names (full_name, phone_number, email, name_gstin_number, address, name_state, pincode, amount, name_type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    ins.run('Apex Traders Pvt Ltd', '9876543210', 'apex@example.com', '29ABCDE1234F1Z5', 'MG Road Bangalore', 'Karnataka', '560001', 15000, 1);
    ins.run('Global Supplies', '9123456789', 'global@example.com', '27XYZAB9876K1Z2', 'Ring Road Mumbai', 'Maharashtra', '400001', -4500, 2);

    assert.equal(SearchService.searchParties(db, { query: '' }).length, 2);
    assert.equal(SearchService.searchParties(db, { query: '9876543210' })[0].name, 'Apex Traders Pvt Ltd');
    assert.equal(SearchService.searchParties(db, { query: '3210' })[0].name, 'Apex Traders Pvt Ltd');
    assert.equal(SearchService.searchParties(db, { query: '27XYZAB9876K1Z2' })[0].name, 'Global Supplies');
    assert.equal(SearchService.searchParties(db, { query: 'MG Road' })[0].name, 'Apex Traders Pvt Ltd');
  } finally {
    db.close();
  }
});

test('searchTransactions matches numeric invoice suffix and returns cash + balance totalAmount', () => {
  const db = createTestDb();
  try {
    const p = db.prepare(`INSERT INTO kb_names (full_name, phone_number) VALUES ('Ramesh Store', '9988776655')`).run();
    db.prepare(`
      INSERT INTO kb_transactions (txn_ref_number_char, txn_date, txn_type, txn_cash_amount, txn_balance_amount, txn_name_id, txn_description)
      VALUES ('INV-2026-0042', '2026-12-29', 1, 500, 750, ?, 'Urgent delivery')
    `).run(p.lastInsertRowid);

    const res = SearchService.searchTransactions(db, { query: '42' });
    assert.equal(res.length, 1);
    assert.equal(res[0].refNumber, 'INV-2026-0042');
    assert.equal(res[0].totalAmount, 1250);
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

test('ensureSearchIndexes is wired into DB lifecycle & GlobalSearchModal uses searchGlobal + HighlightMatch', () => {
  const conn = fs.readFileSync(path.join(__dirname, '..', 'electron', 'db', 'connection.ts'), 'utf8');
  const cm = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main', 'company-manager.ts'), 'utf8');
  const sync = fs.readFileSync(path.join(__dirname, '..', 'electron', 'services', 'sync-engine.service.ts'), 'utf8');
  const modal = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'layout', 'GlobalSearchModal.tsx'), 'utf8');

  assert.match(conn, /ensureSearchIndexes/);
  assert.match(cm, /ensureSearchIndexes/);
  assert.match(sync, /ensureSearchIndexes/);
  assert.match(modal, /searchGlobal/);
  assert.match(modal, /HighlightMatch/);
});
