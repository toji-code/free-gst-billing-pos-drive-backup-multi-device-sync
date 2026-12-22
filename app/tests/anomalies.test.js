const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  getNegativeStockAnomalies,
  resolveNegativeStockAnomaly,
} = require('../dist-electron/electron/db/repositories/anomalies.repo');

function createAnomaliesTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_audit_log (
      audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      ref_number TEXT,
      action TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'Owner',
      before_json TEXT,
      after_json TEXT,
      created_at_utc TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      name_type INTEGER DEFAULT 1,
      phone_number TEXT,
      name_gstin_number TEXT,
      amount DOUBLE DEFAULT 0.0
    );
    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name TEXT NOT NULL,
      item_type INTEGER DEFAULT 1,
      item_stock_quantity DOUBLE DEFAULT 0.0,
      item_purchase_unit_price DOUBLE DEFAULT 0.0,
      item_stock_value DOUBLE DEFAULT 0.0,
      item_is_active INTEGER DEFAULT 1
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
      txn_discount_amount DOUBLE DEFAULT 0.0,
      txn_round_off_amount DOUBLE DEFAULT 0.0,
      is_deleted INTEGER DEFAULT 0
    );
    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY AUTOINCREMENT,
      lineitem_txn_id INTEGER NOT NULL,
      item_id INTEGER,
      quantity DOUBLE NOT NULL DEFAULT 1.0,
      priceperunit DOUBLE NOT NULL DEFAULT 0.0,
      total_amount DOUBLE NOT NULL DEFAULT 0.0,
      lineitem_tax_amount DOUBLE DEFAULT 0.0,
      lineitem_discount_amount DOUBLE DEFAULT 0.0
    );
  `);
  return db;
}

test('Negative stock anomaly flags exact delta (stock 4, sale 5 => anomalyQty 1) and trims cleanly', () => {
  const db = createAnomaliesTestDb();
  // Retail customer without GSTIN
  db.prepare(`INSERT INTO kb_names (name_id, full_name, name_type, name_gstin_number) VALUES (1, 'Walk-In Retail', 1, NULL)`).run();
  // Item ended up at -1 after opening/purchase 4 and sale 5
  db.prepare(`INSERT INTO kb_items (item_id, item_name, item_type, item_stock_quantity, item_purchase_unit_price) VALUES (1, 'Test Widget', 1, -1, 100)`).run();
  db.prepare(`INSERT INTO kb_transactions (txn_id, txn_date, txn_type, txn_status, txn_name_id, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount) VALUES (1, '2026-12-01', 2, 3, 1, 'PB-1', 400, 400, 0)`).run();
  db.prepare(`INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, quantity, priceperunit, total_amount) VALUES (1, 1, 1, 4, 100, 400)`).run();
  db.prepare(`INSERT INTO kb_transactions (txn_id, txn_date, txn_type, txn_status, txn_name_id, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount) VALUES (2, '2026-12-05', 1, 1, 1, 'INV-00061', 500, 0, 500)`).run();
  db.prepare(`INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, quantity, priceperunit, total_amount) VALUES (2, 2, 1, 5, 100, 500)`).run();

  const anomalies = getNegativeStockAnomalies(db);
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].lineQty, 5);
  assert.equal(anomalies[0].anomalyQty, 1);
  assert.equal(anomalies[0].txnRef, 'INV-00061');

  const res = resolveNegativeStockAnomaly(db, {
    txnId: 2,
    lineItemId: 2,
    trimQty: 1,
    allowGstin: false,
  });
  assert.equal(res.success, true);
  assert.equal(res.newLineQty, 4);
  assert.equal(res.newItemStock, 0);
  assert.equal(res.newInvoiceTotal, 400);

  const audits = db.prepare('SELECT * FROM kb_audit_log').all();
  assert.equal(audits.length, 1);
  assert.equal(getNegativeStockAnomalies(db).length, 0);
  db.close();
});

test('Negative stock trim requires confirmation when customer has GSTIN', () => {
  const db = createAnomaliesTestDb();
  db.prepare(`INSERT INTO kb_names (name_id, full_name, name_type, name_gstin_number) VALUES (1, 'Acme Corp', 1, '29ABCDE1234F1Z5')`).run();
  db.prepare(`INSERT INTO kb_items (item_id, item_name, item_type, item_stock_quantity, item_purchase_unit_price) VALUES (1, 'GST Widget', 1, -2, 100)`).run();
  db.prepare(`INSERT INTO kb_transactions (txn_id, txn_date, txn_type, txn_status, txn_name_id, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount) VALUES (1, '2026-12-05', 1, 1, 1, 'INV-GST-1', 200, 0, 200)`).run();
  db.prepare(`INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, quantity, priceperunit, total_amount) VALUES (1, 1, 1, 2, 100, 200)`).run();

  const blocked = resolveNegativeStockAnomaly(db, { txnId: 1, lineItemId: 1, trimQty: 2, allowGstin: false });
  assert.equal(blocked.success, false);
  assert.equal(blocked.requiresGstinConfirmation, true);
  assert.equal(blocked.gstin, '29ABCDE1234F1Z5');

  const allowed = resolveNegativeStockAnomaly(db, { txnId: 1, lineItemId: 1, trimQty: 2, allowGstin: true });
  assert.equal(allowed.success, true);
  assert.equal(allowed.newItemStock, 0);
  assert.equal(allowed.lineDeleted, true);
  db.close();
});
