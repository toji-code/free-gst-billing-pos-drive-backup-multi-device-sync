const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { buildContextAnalytics } = require('../dist-electron/electron/db/repositories/context-analytics.repo');

function createTestAnalyticsDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT
    );
    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      name_type INTEGER DEFAULT 1,
      phone_number TEXT,
      amount DOUBLE DEFAULT 0.0
    );
    CREATE TABLE kb_paymentTypes (
      payment_type_id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_type_name VARCHAR(64) NOT NULL
    );
    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_date TEXT NOT NULL,
      txn_type INTEGER NOT NULL,
      txn_status INTEGER DEFAULT 1,
      txn_name_id INTEGER,
      txn_ref_number_char TEXT,
      txn_total_amount DOUBLE DEFAULT 0.0,
      txn_cash_amount DOUBLE DEFAULT 0.0,
      txn_balance_amount DOUBLE DEFAULT 0.0,
      txn_tax_amount DOUBLE DEFAULT 0.0,
      txn_payment_type_id INTEGER DEFAULT 1,
      is_deleted INTEGER DEFAULT 0
    );
    CREATE TABLE kb_item_categories (
      category_id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_name TEXT NOT NULL
    );
    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name TEXT NOT NULL,
      item_type INTEGER DEFAULT 1,
      category_id INTEGER,
      item_stock_quantity DOUBLE DEFAULT 0.0,
      item_min_stock_quantity DOUBLE DEFAULT 0.0,
      item_purchase_unit_price DOUBLE DEFAULT 0.0,
      item_sale_unit_price DOUBLE DEFAULT 0.0,
      item_is_active INTEGER DEFAULT 1
    );
    INSERT INTO kb_paymentTypes (payment_type_id, payment_type_name) VALUES (1, 'Cash'), (2, 'Bank');
    INSERT INTO kb_names (name_id, full_name, name_type, amount) VALUES (1, 'Sharma Traders', 2, -525000);
    INSERT INTO kb_item_categories (category_id, category_name) VALUES (1, 'Groceries');
  `);
  return db;
}

test('PURCHASES analytics returns exact totals for timestamped boundary bills and excludes cancelled', () => {
  const db = createTestAnalyticsDb();
  const insertTxn = db.prepare(`
    INSERT INTO kb_transactions (txn_date, txn_type, txn_status, txn_name_id, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_payment_type_id, is_deleted)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Start boundary bill
  insertTxn.run('2026-12-01 00:00:00', 2, 1, 1, 'PB-0007', 525000, 0, 525000, 2, 0);
  // End boundary timestamped bill
  insertTxn.run('2026-12-23 18:30:00', 2, 1, 1, 'PB-0008', 25000, 25000, 0, 1, 0);
  // Cancelled bill — must be excluded
  insertTxn.run('2026-12-10 12:00:00', 2, 4, 1, 'PB-0009', 99999, 0, 99999, 1, 0);

  const res = buildContextAnalytics(db, {
    module: 'PURCHASES',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-23',
  });

  assert.equal(res.module, 'PURCHASES');
  assert.equal(res.kpis[0].value, '₹5,50,000.00');
  assert.equal(res.kpis[1].value, '₹25,000.00');
  assert.equal(res.kpis[2].value, '₹5,25,000.00');
  assert.equal(res.kpis[3].value, '2');
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0].party, 'Sharma Traders');
  assert.deepEqual(res.rows[0]._drilldown, { kind: 'party', id: 1 });
  db.close();
});

test('LOW_STOCK analytics catches negative stock even when min_stock is 0 or NULL and keeps As-of-Now KPIs', () => {
  const db = createTestAnalyticsDb();
  const insertItem = db.prepare(`
    INSERT INTO kb_items (item_name, item_type, category_id, item_stock_quantity, item_min_stock_quantity, item_purchase_unit_price, item_sale_unit_price, item_is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  // Healthy item: 10 * 500 = 5,000
  insertItem.run('Basmati Rice 25kg', 1, 1, 10, 2, 500, 650);
  // Negative stock with min_stock = 0 — MUST trigger low stock alert!
  insertItem.run('Sugar Loose 1kg', 1, 1, -5, 0, 40, 48);
  // Negative stock with min_stock = NULL — MUST trigger low stock alert!
  insertItem.run('Mustard Oil 1L', 1, 1, -2, null, 150, 175);
  // Service item — MUST NOT trigger low stock alert
  insertItem.run('Home Delivery Charge', 2, 1, -1, 0, 0, 50);

  const res = buildContextAnalytics(db, {
    module: 'LOW_STOCK',
    dateFrom: '2026-12-23',
    dateTo: '2026-12-23',
  });

  // Snapshot KPIs across all 4 active items (3 goods + 1 service)
  assert.equal(res.kpis[0].value, '4');
  assert.equal(res.kpis[1].value, '₹5,000.00');
  assert.equal(res.kpis[2].value, '2');
  // Filtered table rows contain only the 2 negative-stock physical items
  assert.equal(res.rows.length, 2);
  const names = res.rows.map((r) => r.item).sort();
  assert.deepEqual(names, ['Mustard Oil 1L', 'Sugar Loose 1kg']);
  assert.equal(res.rows[0]._drilldown.kind, 'item');
  db.close();
});
