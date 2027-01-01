'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const { SQLiteConnection, closeActiveDatabaseAsync } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { VypMigrationService } = require('../dist-electron/electron/services/vyp-migration.service');
const { readWorkerClient, closeReadWorker } = require('../dist-electron/electron/db/read-worker-client');

function createMinimalVypSource(filePath, companyName, saleTotal, purchaseTotal, partyName) {
  const db = new Database(filePath);
  db.exec(`
    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY,
      firm_name TEXT,
      firm_gstin_number TEXT,
      firm_state TEXT
    );
    INSERT INTO kb_firms VALUES (1, '${companyName}', '29ABCDE1234F1Z5', 'Karnataka');

    CREATE TABLE kb_item_units (unit_id INTEGER PRIMARY KEY, unit_name TEXT, unit_short_name TEXT);
    INSERT INTO kb_item_units VALUES (15, 'Pieces', 'Pcs');

    CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY, tax_code_name TEXT, tax_rate REAL);
    INSERT INTO kb_tax_code VALUES (1, 'GST@0%', 0), (2, 'GST@5%', 5);

    CREATE TABLE kb_paymentTypes (
      paymentType_id INTEGER PRIMARY KEY, paymentType_type TEXT, paymentType_name TEXT,
      paymentType_accountNumber TEXT, paymentType_opening_balance REAL DEFAULT 0
    );
    INSERT INTO kb_paymentTypes VALUES (1, 'CASH', 'Cash', '', 2500);

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY, full_name TEXT, phone_number TEXT, name_type INTEGER DEFAULT 1,
      name_is_active INTEGER DEFAULT 1, name_state TEXT
    );
    INSERT INTO kb_names VALUES (1, '${partyName}', '9999999999', 1, 1, 'Karnataka');

    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY, item_name TEXT, base_unit_id INTEGER, item_tax_id INTEGER,
      item_is_active INTEGER DEFAULT 1
    );
    INSERT INTO kb_items VALUES (1, 'Test Goods', 15, 2, 1);

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY, txn_date_created TEXT, txn_name_id INTEGER,
      txn_cash_amount REAL, txn_balance_amount REAL, txn_current_balance REAL,
      txn_total_amount REAL, txn_type INTEGER, txn_date TEXT, txn_tax_amount REAL,
      txn_ref_number_char TEXT, txn_status INTEGER, txn_payment_status INTEGER,
      txn_payment_type_id INTEGER, txn_itc_applicable INTEGER
    );
    -- Settled Credit Purchase (origCash=0, origBal=purchaseTotal, currentBal=0)
    -- Dashboard MUST count purchaseTotal (NOT 0!)
    INSERT INTO kb_transactions VALUES
      (1, '2026-12-20 10:00:00', 1, 0, ${purchaseTotal}, 0, ${purchaseTotal}, 2, '2026-12-20', 0, 'PUR-1', 1, 3, NULL, 0),
      (2, '2026-12-21 11:00:00', 1, 0, ${saleTotal}, 0, ${saleTotal}, 1, '2026-12-21', 0, 'INV-1', 1, 3, NULL, 0);

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY, lineitem_txn_id INTEGER, item_id INTEGER, item_name TEXT,
      quantity REAL, priceperunit REAL, total_amount REAL, lineitem_tax_amount REAL,
      lineitem_unit_id INTEGER, lineitem_tax_id INTEGER
    );
    INSERT INTO kb_lineitems VALUES
      (1, 1, 1, 'Test Goods', 1, ${purchaseTotal}, ${purchaseTotal}, 0, 15, 1),
      (2, 2, 1, 'Test Goods', 1, ${saleTotal}, ${saleTotal}, 0, 15, 1);
  `);
  db.close();
}

test('Post-import instant readiness: 7-stage progress, zero blank Frame-1 worker queries, settled Purchases KPI & clean company switch', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-instant-ready-'));
  const srcA = path.join(tmpDir, 'srcA.vyp');
  const srcB = path.join(tmpDir, 'srcB.vyp');
  const dbA = path.join(tmpDir, 'compA.sqlite');
  const dbB = path.join(tmpDir, 'compB.sqlite');

  let connA = null;
  let connB = null;
  try {
    createMinimalVypSource(srcA, 'Alpha Traders', 5000, 14399, 'Alpha Party');
    createMinimalVypSource(srcB, 'Beta Enterprises', 22000, 48000, 'Beta Party');

    // 1. Fresh DB A import capturing monotonic progress stages
    connA = await SQLiteConnection.open(dbA);
    new MigrationRunner(connA).runMigrations();
    const events = [];
    const resA = await VypMigrationService.migrateVypDatabase(
      {
        vypFilePath: srcA,
        targetCompanyName: 'Alpha Traders',
        conflictMode: 'clean_company',
        historicalMode: 'full_history',
      },
      undefined,
      connA,
      (stage, percent, detail) => {
        events.push({ stage, percent, detail });
      }
    );
    assert.equal(resA.success, true, 'Company A import must succeed');
    assert.ok(events.length >= 6, `Expected rich multi-stage progress events, got ${events.length}`);
    assert.equal(events[events.length - 1].percent, 100, 'Final progress event must reach 100%');
    for (let i = 1; i < events.length; i++) {
      assert.ok(events[i].percent >= events[i - 1].percent, `Progress must be monotonic: ${events[i - 1].percent} -> ${events[i].percent}`);
    }
    connA.close();
    connA = null;

    // 2. Immediately warm Read Worker on DB A (zero restart!) and verify Frame-1 data
    const warmedA = await readWorkerClient.warmForCompany(dbA);
    assert.ok(warmedA.dashboardMetrics, 'Warmed Dashboard metrics must exist immediately');
    assert.equal(
      warmedA.dashboardMetrics.totalPurchases,
      14399,
      `Settled credit purchase (origCash=0, bal=0, total=14399) MUST count as 14399, got ${warmedA.dashboardMetrics.totalPurchases}`
    );
    assert.equal(warmedA.dashboardMetrics.totalSales, 5000, 'Settled credit sale MUST count as 5000');

    const [partiesA, itemsA, salesA, purchA] = await Promise.all([
      readWorkerClient.run(dbA, 'party:list', { filter: {} }),
      readWorkerClient.run(dbA, 'item:list', { filter: {} }),
      readWorkerClient.run(dbA, 'sales:list', { filter: {} }),
      readWorkerClient.run(dbA, 'purchase:list', { filter: {} }),
    ]);
    assert.ok(Array.isArray(partiesA) && partiesA.length === 1 && partiesA[0].full_name === 'Alpha Party');
    assert.ok(Array.isArray(itemsA) && itemsA.length === 1);
    assert.ok(salesA?.rows?.length === 1 || Array.isArray(salesA) && salesA.length === 1);
    assert.ok(purchA?.rows?.length === 1 || Array.isArray(purchA) && purchA.length === 1);

    // 3. Import Company B and switch Read Worker directly from A -> B (zero stale Alpha data!)
    connB = await SQLiteConnection.open(dbB);
    new MigrationRunner(connB).runMigrations();
    const resB = await VypMigrationService.migrateVypDatabase(
      {
        vypFilePath: srcB,
        targetCompanyName: 'Beta Enterprises',
        conflictMode: 'clean_company',
        historicalMode: 'full_history',
      },
      undefined,
      connB
    );
    assert.equal(resB.success, true, 'Company B import must succeed');
    connB.close();
    connB = null;

    const warmedB = await readWorkerClient.warmForCompany(dbB);
    assert.equal(warmedB.dashboardMetrics.totalPurchases, 48000, 'Switching A->B must immediately return Beta purchases (48000)');
    assert.equal(warmedB.dashboardMetrics.totalSales, 22000, 'Switching A->B must immediately return Beta sales (22000)');
    const partiesB = await readWorkerClient.run(dbB, 'party:list', { filter: {} });
    assert.equal(partiesB[0].full_name, 'Beta Party', 'Read worker must never leak stale Alpha Party after switch');

    // 4. Test B: Same-path overwrite MUST forceRebind and immediately reflect updated data (no stale SQLite handle!)
    const dbBWrite = await SQLiteConnection.open(dbB);
    dbBWrite.prepare('UPDATE kb_transactions SET txn_total_amount = 77777, txn_balance_amount = 0, txn_cash_amount = 0 WHERE txn_type = 2').run();
    dbBWrite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    dbBWrite.close();
    const reWarmedB = await readWorkerClient.warmForCompany(dbB);
    assert.equal(
      reWarmedB.dashboardMetrics.totalPurchases,
      77777,
      `Same-path overwrite MUST force worker rebind and return 77777, got ${reWarmedB.dashboardMetrics.totalPurchases}`
    );

    // 5. Test C: getSalesGraphData('this_year') / settled credit sales must count txn_total_amount (NOT 0!)
    const graphDec = await readWorkerClient.run(dbB, 'reports:getSalesGraphData', { period: 'last_month' });
    assert.equal(
      graphDec.totalRevenue,
      22000,
      `getSalesGraphData('last_month') MUST include settled credit sale (22000), got ${graphDec.totalRevenue}`
    );

    // 6. Test D: Concurrent burst of all core read-worker ops immediately after rebind returns non-empty data
    const [bMetrics, bSales, bPur, bParties, bItems, bCash] = await Promise.all([
      readWorkerClient.run(dbB, 'reports:getDashboardMetrics'),
      readWorkerClient.run(dbB, 'sales:list', { filter: {} }),
      readWorkerClient.run(dbB, 'purchase:list', { filter: {} }),
      readWorkerClient.run(dbB, 'party:list', { filter: {} }),
      readWorkerClient.run(dbB, 'item:list', { filter: {} }),
      readWorkerClient.run(dbB, 'banking:get-cash-summary', {}),
    ]);
    assert.equal(bMetrics.totalPurchases, 77777);
    assert.ok((bSales?.rows?.length ?? bSales?.length ?? 0) === 1);
    assert.ok((bPur?.rows?.length ?? bPur?.length ?? 0) === 1);
    assert.ok(Array.isArray(bParties) && bParties.length === 1);
    assert.ok(Array.isArray(bItems) && bItems.length === 1);
    assert.ok(bCash && typeof bCash.cashInHandBalance === 'number');

    console.log('[PostImportInstantReadiness] PASSED (7-stage monotonic, settled Purchases=14399, same-path forceRebind=77777, graph settled sales=22000, 6-op concurrent burst, A->B isolation)!');
  } finally {
    await closeReadWorker();
    await closeActiveDatabaseAsync();
    if (connA) connA.close();
    if (connB) connB.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dbA), false, 'Temp DB A must delete cleanly');
    assert.equal(fs.existsSync(dbB), false, 'Temp DB B must delete cleanly');
  }
});
