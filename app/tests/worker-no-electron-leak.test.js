'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('Packaged app.asar simulator: read-worker, device-identity, secure-vault & MCP boot with ZERO electron module', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-no-electron-'));
  const dbPath = path.join(tmpDir, 'packaged-sim.sqlite');
  const preloadPath = path.join(tmpDir, 'block-electron.js');
  const runnerPath = path.join(tmpDir, 'run-check.js');

  const appRoot = path.resolve(__dirname, '..');
  const distElectron = path.join(appRoot, 'dist-electron', 'electron');

  // Preload hook that strictly reproduces packaged Windows .exe (app.asar) where 'electron' is missing
  fs.writeFileSync(
    preloadPath,
    `
'use strict';
const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    const err = new Error("Cannot find module 'electron'");
    err.code = 'MODULE_NOT_FOUND';
    throw err;
  }
  return origLoad.apply(this, arguments);
};
`.trim(),
    'utf-8'
  );

  // Child script executed under strict no-electron sandbox
  fs.writeFileSync(
    runnerPath,
    `
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const distElectron = ${JSON.stringify(distElectron)};
const dbPath = ${JSON.stringify(dbPath)};
const preloadPath = ${JSON.stringify(preloadPath)};

async function main() {
  // 1. Seed a valid WAL SQLite database
  const { SQLiteConnection } = require(path.join(distElectron, 'db', 'connection'));
  const { MigrationRunner } = require(path.join(distElectron, 'db', 'migrations', 'runner'));
  const { ensurePerformanceIndexes } = require(path.join(distElectron, 'db', 'perf-indexes'));

  const conn = await SQLiteConnection.open(dbPath);
  new MigrationRunner(conn).runMigrations();
  ensurePerformanceIndexes(conn);
  conn.exec(\`
    INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number)
    VALUES (1, 'Packaged Sim Stores', '29-Karnataka', '29ABCDE1234F1Z5');
    INSERT INTO kb_names (name_id, full_name, name_type, is_deleted)
    VALUES (1, 'Test Customer', 1, 0);
    INSERT INTO kb_items (item_id, item_name, item_is_active, is_deleted, item_type, item_sale_unit_price)
    VALUES (1, 'Test Item', 1, 0, 1, 100);
    INSERT INTO kb_transactions (
      txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
      txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount,
      txn_status, txn_place_of_supply, is_deleted
    ) VALUES (1, 1, 1, '2026-12-15', 'INV-001', 100, 100, 0, 4.76, 3, '29-Karnataka', 0);
  \`);
  conn.checkpoint('PASSIVE');
  conn.close();

  // 2. Verify device-identity & secure-vault never crash outside Electron
  const { DeviceIdentityService } = require(path.join(distElectron, 'main', 'device-identity'));
  const identity = DeviceIdentityService.getOrCreateIdentity();
  assert.ok(identity && identity.deviceUuid, 'DeviceIdentityService must return a valid UUID without electron');

  const { SecureVaultService } = require(path.join(distElectron, 'services', 'secure-vault.service'));
  assert.ok(SecureVaultService.getVaultDirectoryPath(), 'SecureVaultService must resolve vault dir without electron');

  // 3. Spawn real worker_threads read-worker.js with the strict no-electron preload
  const workerScript = path.join(distElectron, 'db', 'read-worker.js');
  const worker = new Worker(workerScript, {
    workerData: { dbPath },
    execArgv: ['--require', preloadPath],
  });

  let nextId = 1;
  const runOp = (op, payload = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const onMsg = (msg) => {
        if (msg && msg.type === 'result' && msg.id === id) {
          worker.off('message', onMsg);
          if (msg.ok) resolve(msg.data);
          else reject(new Error(msg.error));
        }
      };
      worker.on('message', onMsg);
      worker.postMessage({ type: 'run', id, op, payload });
    });

  const ops = [
    ['reports:getDashboardMetrics', {}],
    ['reports:getContextAnalytics', { context: 'RECEIVABLES', startDate: '2026-12-01', endDate: '2026-12-31' }],
    ['reports:getSalesGraphData', { period: 'this_month' }],
    ['reports:getPartyStatement', { partyId: 1 }],
    ['gst:getGSTR1', { startDate: '2026-12-01', endDate: '2026-12-31' }],
    ['banking:get-cash-summary', {}],
    ['sales:list', { filter: { txn_type: 1, limit: 50 } }],
    ['purchase:list', { filter: { txn_type: 2, limit: 50 } }],
    ['party:list', { filter: { limit: 50 } }],
    ['item:list', { filter: { limit: 50 } }],
  ];

  for (const [op, payload] of ops) {
    const res = await runOp(op, payload);
    assert.ok(res !== undefined && res !== null, op + ' must return a non-null result');
  }

  // Close worker cleanly
  await new Promise((resolve) => {
    worker.once('message', (msg) => {
      if (msg && msg.type === 'closed') resolve();
    });
    worker.postMessage({ type: 'close' });
  });
  await worker.terminate();

  // 4. Verify MCP tools & resources modules load cleanly with zero electron
  const mcpTools = require(path.join(distElectron, 'mcp', 'tools'));
  assert.ok(mcpTools, 'MCP tools module must load without electron');

  console.log('[NoElectronSim] All 10 read-worker ops + device-identity + secure-vault + MCP tools PASSED with ZERO electron module!');
}

main().catch((err) => {
  console.error('[NoElectronSim] FAILED:', err);
  process.exit(1);
});
`.trim(),
    'utf-8'
  );

  try {
    const output = execFileSync(process.execPath, ['--require', preloadPath, runnerPath], {
      cwd: appRoot,
      encoding: 'utf-8',
      timeout: 30000,
    });
    assert.ok(
      output.includes('PASSED with ZERO electron module'),
      `Expected success banner from no-electron simulator, got:\n${output}`
    );
    console.log(output.trim());
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
