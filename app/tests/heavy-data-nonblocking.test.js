'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SQLiteConnection, openDatabase, closeActiveDatabaseAsync } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { ensurePerformanceIndexes, PERFORMANCE_INDEX_SQLS } = require('../dist-electron/electron/db/perf-indexes');
const { repairCanonicalInvoiceNumbers } = require('../dist-electron/electron/db/repositories/anomalies.repo');
const {
  readWorkerClient,
  closeReadWorker,
  isSupersededTaskError,
} = require('../dist-electron/electron/db/read-worker-client');

test('Read Worker handles 10,000+ rows non-blockingly, creates composite indexes, supersedes stale tasks & releases Windows DB locks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-heavy-worker-'));
  const dbPath = path.join(tmpDir, 'stress.sqlite');

  let conn = await SQLiteConnection.open(dbPath);
  try {
    new MigrationRunner(conn).runMigrations();
    const createdCount = ensurePerformanceIndexes(conn);
    assert.ok(createdCount >= 6, `Expected >= 6 composite indexes created, got ${createdCount}`);

    // Verify key composite indexes exist in sqlite_master
    const indexNames = new Set(
      conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
        .all()
        .map((r) => r.name)
    );
    for (const idx of PERFORMANCE_INDEX_SQLS) {
      assert.ok(indexNames.has(idx.name), `Missing composite index ${idx.name}`);
    }

    // Seed firm, party #1 (# COUNTER SALE), party #2, item #1, and 10,000 transactions
    conn.exec(`
      INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number)
      VALUES (1, 'Stress Test Stores', '29-Karnataka', '29ABCDE1234F1Z5');
      INSERT INTO kb_names (name_id, full_name, name_type, is_deleted)
      VALUES (100, '# COUNTER SALE', 1, 0), (101, 'Small Party', 1, 0);
      INSERT INTO kb_items (item_id, item_name, item_is_active, is_deleted, item_type, item_sale_unit_price)
      VALUES (1, 'Test Rice 5kg', 1, 0, 1, 100);
    `);

    const insertTxn = conn.prepare(`
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount,
        txn_status, txn_place_of_supply, is_deleted
      ) VALUES (?, 1, 1, ?, ?, 100, 100, 0, 4.76, 3, '29-Karnataka', 0)
    `);
    const insertLine = conn.prepare(`
      INSERT INTO kb_lineitems (
        lineitem_txn_id, item_id, item_name, quantity, priceperunit,
        total_amount, lineitem_tax_amount, lineitem_taxable_amount, is_deleted
      ) VALUES (?, 1, 'Test Rice 5kg', 1, 95.24, 100, 4.76, 95.24, 0)
    `);

    conn.transaction(() => {
      for (let i = 1; i <= 10000; i++) {
        const day = String(((i - 1) % 28) + 1).padStart(2, '0');
        const month = String(((i - 1) % 12) + 1).padStart(2, '0');
        const dateStr = `2026-${month}-${day}`;
        const partyId = i <= 9950 ? 100 : 101;
        const r = insertTxn.run(partyId, dateStr, `INV-${i}`);
        if (i <= 200) {
          insertLine.run(r.lastInsertRowid);
        }
      }
    });
    conn.checkpoint('PASSIVE');

    // Run heavy party statement & GSTR-1 in background worker while checking main event loop stays alive
    let ticks = 0;
    const heartbeat = setInterval(() => {
      ticks++;
    }, 5);

    const t0 = Date.now();
    const stmt = await readWorkerClient.run(
      dbPath,
      'reports:getPartyStatement',
      { partyId: 100 },
      { channel: 'party-statement' }
    );
    const partyMs = Date.now() - t0;

    const t1 = Date.now();
    const gstr1 = await readWorkerClient.run(
      dbPath,
      'gst:getGSTR1',
      { startDate: '2026-01-01', endDate: '2026-01-31' },
      { channel: 'gst-report' }
    );
    const gstrMs = Date.now() - t1;
    clearInterval(heartbeat);

    assert.equal(stmt.transactions.length, 9950, 'All 9,950 Party #1 transactions must be returned accurately');
    assert.ok(gstr1 && typeof gstr1 === 'object', 'GSTR-1 must return structured result');
    assert.ok(ticks >= 1, `Expected main event loop timer to keep firing during worker queries (ticks=${ticks})`);

    // Also verify Cash & Bank ledger queries execute cleanly inside the read worker
    const t2 = Date.now();
    const cashSummary = await readWorkerClient.run(
      dbPath,
      'banking:get-cash-summary',
      {},
      { channel: 'cash-summary' }
    );
    const cashStmt = await readWorkerClient.run(
      dbPath,
      'banking:get-account-statement',
      { accountId: 1, filter: { startDate: '2026-01-01', endDate: '2026-12-31', limit: 200, offset: 0 } },
      { channel: 'bank-ledger' }
    );
    const bankMs = Date.now() - t2;
    assert.ok(cashSummary && typeof cashSummary.cashInHandBalance === 'number', 'Cash summary must return numeric balance');
    assert.ok(cashStmt && Array.isArray(cashStmt.entries), 'Account statement must return entries array');

    // Also verify heavy transaction list queries execute cleanly inside the read worker
    const t3 = Date.now();
    const salesList = await readWorkerClient.run(
      dbPath,
      'sales:list',
      { filter: { txn_type: 1, limit: 200 } },
      { channel: 'txn-list' }
    );
    const purchaseList = await readWorkerClient.run(
      dbPath,
      'purchase:list',
      { filter: { txn_type: 2, limit: 200 } },
      { channel: 'txn-list' }
    );
    const paymentList = await readWorkerClient.run(
      dbPath,
      'payment:list',
      { filter: { limit: 200 } },
      { channel: 'txn-list' }
    );
    const expenseList = await readWorkerClient.run(
      dbPath,
      'payment:list-expenses',
      { filter: { limit: 200 } },
      { channel: 'txn-list' }
    );
    const listMs = Date.now() - t3;
    assert.ok(Array.isArray(salesList) && salesList.length > 0, 'sales:list must return rows');
    assert.ok(Array.isArray(purchaseList), 'purchase:list must return array');
    assert.ok(Array.isArray(paymentList), 'payment:list must return array');
    assert.ok(Array.isArray(expenseList), 'payment:list-expenses must return array');

    // Verify master lists (party:list, item:list) run cleanly off-thread in the Read Worker
    const tMasters = Date.now();
    const partyList = await readWorkerClient.run(dbPath, 'party:list', { filter: { limit: 200 } }, { channel: 'party:list' });
    const itemList = await readWorkerClient.run(dbPath, 'item:list', { filter: { limit: 200 } }, { channel: 'item:list' });
    const masterMs = Date.now() - tMasters;
    assert.ok(Array.isArray(partyList) && partyList.length >= 2, 'party:list must return seeded parties');
    assert.ok(Array.isArray(itemList) && itemList.length >= 1, 'item:list must return seeded items');

    // Verify fast-path timings on an already-indexed, clean DB
    const tIdx = Date.now();
    const recreatedIdx = ensurePerformanceIndexes(conn);
    const idxFastMs = Date.now() - tIdx;
    assert.equal(recreatedIdx, 0, 'ensurePerformanceIndexes must fast-path to 0 DDL on indexed DB');
    assert.ok(idxFastMs < 50, `Expected ensurePerformanceIndexes fast-path < 50ms, got ${idxFastMs}ms`);

    const tRep = Date.now();
    const repairedRows = repairCanonicalInvoiceNumbers(conn);
    const repFastMs = Date.now() - tRep;
    assert.equal(repairedRows, 0, 'repairCanonicalInvoiceNumbers must fast-path to 0 updates when clean');
    assert.ok(repFastMs < 50, `Expected repairCanonicalInvoiceNumbers fast-path < 50ms, got ${repFastMs}ms`);

    console.log(`[StressTest] 10k rows -> Party #1 statement: ${partyMs}ms | GSTR-1 Jan: ${gstrMs}ms | Cash/Bank: ${bankMs}ms | TxnLists: ${listMs}ms | Masters: ${masterMs}ms | idxFast: ${idxFastMs}ms | repFast: ${repFastMs}ms | loop ticks: ${ticks}`);

    // Verify stale queued tasks on the same channel are cleanly superseded
    const p1 = readWorkerClient.run(dbPath, 'reports:getPartyStatement', { partyId: 100 }, { channel: 'party-race' });
    const p2 = readWorkerClient.run(dbPath, 'reports:getPartyStatement', { partyId: 100 }, { channel: 'party-race' });
    const p3 = readWorkerClient.run(dbPath, 'reports:getPartyStatement', { partyId: 101 }, { channel: 'party-race' });
    const settled = await Promise.allSettled([p1, p2, p3]);
    assert.equal(settled[1].status, 'rejected', 'Middle queued task must be superseded');
    assert.equal(isSupersededTaskError(settled[1].reason), true, 'Rejected error must be SupersededTaskError');
    assert.equal(settled[2].status, 'fulfilled', 'Latest task must succeed');
    assert.equal(settled[2].value.transactions.length, 50, 'Latest task must return Party #2 rows');
  } finally {
    // Windows file-lock safety: closeActiveDatabaseAsync() awaits read-worker shutdown before closing handle
    await closeActiveDatabaseAsync();
    await closeReadWorker();
    conn.close();
    conn = null;

    // Verify fast openDatabase() on pre-indexed 10k-row DB (< 250ms)
    const tOpen = Date.now();
    const reopened = await openDatabase(dbPath);
    const openMs = Date.now() - tOpen;
    assert.ok(reopened && reopened.isOpen(), 'openDatabase must reopen pre-indexed DB cleanly');
    console.log(`[StressTest] openDatabase() on pre-indexed 10k-row DB: ${openMs}ms`);
    assert.ok(openMs < 500, `Expected fast openDatabase() < 500ms, got ${openMs}ms`);
    await closeActiveDatabaseAsync();

    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dbPath), false, 'Temp DB must delete cleanly with zero EBUSY lock after closeActiveDatabaseAsync()');
  }
});
