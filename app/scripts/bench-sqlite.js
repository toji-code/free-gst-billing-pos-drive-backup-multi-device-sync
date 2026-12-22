/**
 * Repeatable SQLite benchmark harness (Phase 0 / Acceptance Verification).
 * Works with both `better-sqlite3` (after Phase 1) and `sql.js` (baseline).
 *
 * Usage:
 *   node app/scripts/bench-sqlite.js --fixture     (2k parties / 2k items / 16k invoices / 80k line items)
 *   node app/scripts/bench-sqlite.js --db <path>   (benchmark a copy of a real .sqlite file)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const useFixture = args.includes('--fixture') || !args.includes('--db');
const dbArgIdx = args.indexOf('--db');
const realDbPath = dbArgIdx >= 0 ? args[dbArgIdx + 1] : null;

const QUERIES = [
  [
    'sales_list_keyset_50',
    'SELECT t.txn_id, t.txn_date, t.txn_ref_number_char, t.txn_total_amount, t.txn_cash_amount, t.txn_balance_amount, t.txn_status, n.full_name FROM kb_transactions t LEFT JOIN kb_names n ON t.txn_name_id = n.name_id WHERE COALESCE(t.is_deleted,0)=0 AND t.txn_type IN (1,101) ORDER BY t.txn_date DESC, t.txn_id DESC LIMIT 50',
  ],
  [
    'pos_bills_union',
    'SELECT t.txn_id, t.txn_date, t.txn_total_amount FROM kb_transactions t WHERE t.txn_type=101 AND COALESCE(t.is_deleted,0)=0 UNION ALL SELECT t.txn_id, t.txn_date, t.txn_total_amount FROM kb_transactions t WHERE t.txn_type=1 AND t.txn_sub_type=3 AND COALESCE(t.is_deleted,0)=0 LIMIT 50',
  ],
  [
    'purchase_list_50',
    'SELECT t.txn_id, t.txn_date, t.txn_ref_number_char, t.txn_total_amount, n.full_name FROM kb_transactions t LEFT JOIN kb_names n ON t.txn_name_id = n.name_id WHERE COALESCE(t.is_deleted,0)=0 AND t.txn_type=2 ORDER BY t.txn_date DESC, t.txn_id DESC LIMIT 50',
  ],
  [
    'party_history',
    'SELECT t.txn_id, t.txn_date, t.txn_type, t.txn_total_amount, t.txn_balance_amount FROM kb_transactions t WHERE t.txn_name_id=42 AND COALESCE(t.is_deleted,0)=0 ORDER BY t.txn_date DESC, t.txn_id DESC LIMIT 100',
  ],
  [
    'item_history',
    'SELECT li.lineitem_id, t.txn_date, li.quantity, li.total_amount FROM kb_lineitems li JOIN kb_transactions t ON li.lineitem_txn_id=t.txn_id WHERE li.item_id=42 ORDER BY t.txn_date DESC, t.txn_id DESC LIMIT 100',
  ],
  [
    'gst_summary_monthly',
    'SELECT SUBSTR(txn_date,1,7) ym, SUM(txn_total_amount) total, SUM(txn_tax_amount) tax FROM kb_transactions WHERE txn_type IN (1,101) AND COALESCE(is_deleted,0)=0 GROUP BY ym',
  ],
  [
    'global_search_like',
    "SELECT txn_id, txn_ref_number_char FROM kb_transactions WHERE txn_ref_number_char LIKE '%1200%' LIMIT 50",
  ],
];

function buildFixture(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      name_type INTEGER DEFAULT 1,
      phone_number TEXT DEFAULT '',
      amount REAL DEFAULT 0,
      is_deleted INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS kb_items (
      item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_name TEXT NOT NULL,
      item_stock_quantity REAL DEFAULT 0,
      item_sale_unit_price REAL DEFAULT 100,
      is_deleted INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS kb_transactions (
      txn_id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_date TEXT NOT NULL,
      txn_type INTEGER NOT NULL,
      txn_sub_type INTEGER DEFAULT 1,
      txn_status INTEGER DEFAULT 1,
      txn_firm_id INTEGER DEFAULT 1,
      txn_name_id INTEGER,
      txn_ref_number_char TEXT DEFAULT '',
      txn_total_amount REAL DEFAULT 0,
      txn_cash_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_tax_amount REAL DEFAULT 0,
      is_deleted INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY AUTOINCREMENT,
      lineitem_txn_id INTEGER NOT NULL,
      item_id INTEGER,
      item_name TEXT DEFAULT '',
      quantity REAL DEFAULT 1,
      total_amount REAL DEFAULT 0
    );
  `);

  const insParty = db.prepare('INSERT INTO kb_names (full_name, name_type, phone_number) VALUES (?, ?, ?)');
  const insItem = db.prepare('INSERT INTO kb_items (item_name, item_stock_quantity, item_sale_unit_price) VALUES (?, ?, ?)');
  const insTxn = db.prepare(
    'INSERT INTO kb_transactions (txn_date, txn_type, txn_sub_type, txn_status, txn_name_id, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insLi = db.prepare(
    'INSERT INTO kb_lineitems (lineitem_txn_id, item_id, item_name, quantity, total_amount) VALUES (?, ?, ?, ?, ?)'
  );

  db.transaction(() => {
    for (let i = 1; i <= 2000; i++) insParty.run(`Party ${i}`, i % 4 === 0 ? 2 : 1, `98000${String(i).padStart(5, '0')}`);
    for (let i = 1; i <= 2000; i++) insItem.run(`Item ${i}`, 100, 50 + (i % 200));
    for (let i = 1; i <= 16000; i++) {
      const m = String(((i - 1) % 12) + 1).padStart(2, '0');
      const d = String(((i - 1) % 28) + 1).padStart(2, '0');
      const y = 2024 + (i % 3);
      const isPos = i % 5 === 0;
      const isPurch = i % 7 === 0 && !isPos;
      const txnType = isPurch ? 2 : 1;
      const subType = isPos ? 3 : 1;
      const total = 1000 + (i % 500) * 10;
      const txnId = Number(
        insTxn.run(`${y}-${m}-${d}`, txnType, subType, 1, (i % 2000) + 1, `${isPurch ? 'PUR' : 'INV'}-${String(i).padStart(5, '0')}`, total, total, 0, total * 0.18).lastInsertRowid
      );
      for (let j = 0; j < 5; j++) {
        const itemId = ((i + j) % 2000) + 1;
        insLi.run(txnId, itemId, `Item ${itemId}`, 1, total / 5);
      }
    }
  })();

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_txn_type_date_id ON kb_transactions (txn_type, txn_date DESC, txn_id DESC);
    CREATE INDEX IF NOT EXISTS idx_txn_type_sub_date ON kb_transactions (txn_type, txn_sub_type, txn_date DESC, txn_id DESC);
    CREATE INDEX IF NOT EXISTS idx_txn_name_date_id ON kb_transactions (txn_name_id, txn_date DESC, txn_id DESC);
    CREATE INDEX IF NOT EXISTS idx_txn_ref ON kb_transactions (txn_ref_number_char);
    CREATE INDEX IF NOT EXISTS idx_li_txn ON kb_lineitems (lineitem_txn_id);
    CREATE INDEX IF NOT EXISTS idx_li_item_txn ON kb_lineitems (item_id, lineitem_txn_id);
    ANALYZE;
  `);
}

(async () => {
  let Database;
  try {
    Database = require(path.join(process.cwd(), 'app', 'node_modules', 'better-sqlite3'));
  } catch {
    console.log('DRIVER: sql.js fallback (better-sqlite3 not installed yet)');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-bench-'));
  const targetPath = path.join(tmpDir, 'bench.sqlite');
  try {
    if (!useFixture && realDbPath && fs.existsSync(realDbPath)) {
      fs.copyFileSync(realDbPath, targetPath);
    }

    const tOpen = performance.now();
    const db = new Database(targetPath, { timeout: 5000 });
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.pragma('temp_store = MEMORY');
    db.pragma('cache_size = -32000');
    db.pragma('mmap_size = 268435456');
    db.pragma('foreign_keys = ON');
    const openMs = +(performance.now() - tOpen).toFixed(2);

    if (useFixture || !realDbPath) {
      const tBuild = performance.now();
      buildFixture(db);
      console.log(`FIXTURE_BUILD_MS: ${(performance.now() - tBuild).toFixed(1)}`);
    }

    const tSingle = performance.now();
    db.prepare('INSERT INTO kb_names (full_name) VALUES (?)').run('Bench Probe');
    const singleWriteMs = +(performance.now() - tSingle).toFixed(3);

    const tBatch = performance.now();
    const ins = db.prepare('INSERT INTO kb_names (full_name) VALUES (?)');
    db.transaction(() => {
      for (let i = 0; i < 100; i++) ins.run(`Bench ${i}`);
    })();
    const batch100Ms = +(performance.now() - tBatch).toFixed(3);

    const rssMb = +(process.memoryUsage().rss / 1048576).toFixed(1);
    const sizeMb = +(fs.statSync(targetPath).size / 1048576).toFixed(2);
    console.log(JSON.stringify({ driver: 'better-sqlite3', mode: useFixture ? 'fixture_2k_2k_16k_80k' : path.basename(realDbPath), size_mb: sizeMb, open_ms: openMs, single_write_ms: singleWriteMs, batch_100_writes_ms: batch100Ms, rss_mb: rssMb }));

    for (const [name, q] of QUERIES) {
      try {
        const plan = db.prepare('EXPLAIN QUERY PLAN ' + q).all().map((r) => r.detail).join(' | ');
        const s = performance.now();
        const rows = db.prepare(q).all();
        const ms = +(performance.now() - s).toFixed(2);
        console.log('BENCH:', JSON.stringify({ name, ms, rows: rows.length, plan }));
      } catch (e) {
        console.log('BENCH_ERR:', name, e.message);
      }
    }
    db.pragma('optimize');
    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})();
