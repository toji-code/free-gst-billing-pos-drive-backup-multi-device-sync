const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SQLiteConnection } = require('../dist-electron/electron/db/connection.js');
const {
  runFinancialAndStockReconciliation,
  repairMissingOpeningStockMovements,
} = require('../dist-electron/electron/db/reconciliation.js');

test('reconciliation separates linkedReceivablesDrift from orphan sales and dry-run does not mutate', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-recon-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const conn = await SQLiteConnection.open(dbPath);
  try {
    conn.exec(`
      CREATE TABLE kb_names (name_id INTEGER PRIMARY KEY, full_name TEXT, amount REAL DEFAULT 0);
      CREATE TABLE kb_transactions (
        txn_id INTEGER PRIMARY KEY, txn_type INTEGER, txn_name_id INTEGER,
        txn_ref_number_char TEXT, txn_date TEXT, txn_balance_amount REAL DEFAULT 0, is_deleted INTEGER DEFAULT 0
      );
      CREATE TABLE kb_items (
        item_id INTEGER PRIMARY KEY, item_name TEXT, item_stock_quantity REAL DEFAULT 0, opening_stock_quantity REAL DEFAULT 0
      );
      CREATE TABLE kb_stock_movements (
        movement_id INTEGER PRIMARY KEY, item_id INTEGER, movement_type TEXT, quantity_delta REAL DEFAULT 0, is_deleted INTEGER DEFAULT 0
      );
      INSERT INTO kb_names VALUES (1, 'Party A', 5000);
      INSERT INTO kb_transactions VALUES (1, 1, 1, 'INV-1', '2026-12-01', 5000, 0);
      INSERT INTO kb_transactions VALUES (2, 1, NULL, 'INV-2', '2026-12-02', 2000, 0);
      INSERT INTO kb_items VALUES (1, 'Widget', 80, 0);
      INSERT INTO kb_stock_movements VALUES (1, 1, 'SALE', -20, 0);
    `);

    const report = runFinancialAndStockReconciliation(conn);
    assert.equal(report.receivables.linkedReceivablesDrift, 0);
    assert.equal(report.receivables.drift, 2000);
    assert.equal(report.receivables.unlinkedOrphanSales.length, 1);
    assert.equal(report.receivables.unlinkedOrphanSales[0].ref_number, 'INV-2');
    assert.equal(report.inventory.driftedCount, 1);
    assert.equal(report.inventory.driftedItems[0].delta, 100);

    const dry = repairMissingOpeningStockMovements(conn, { dryRun: true });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.repairedCount, 0);
    assert.equal(dry.candidates[0].implied_opening, 100);
    const unchanged = conn.prepare('SELECT opening_stock_quantity FROM kb_items WHERE item_id = 1').get();
    assert.equal(unchanged.opening_stock_quantity, 0);
  } finally {
    conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
