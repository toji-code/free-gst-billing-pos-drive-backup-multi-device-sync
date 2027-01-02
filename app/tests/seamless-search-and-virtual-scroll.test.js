const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { openDatabase, closeActiveDatabase } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const {
  SearchService,
  sanitizeFts5Query,
  ensureSearchIndexes,
} = require('../dist-electron/electron/services/search.service');

function mkTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('sanitizeFts5Query handles all real-shop special characters without FTS5 syntax errors', () => {
  const cases = [
    '55*70MM',
    '15*12*1(60',
    '# COUNTER SALE',
    'M/S S S KESTI',
    '2,4,5,6B, HB',
    'A&B',
    '100%',
    '""quoted""',
    'a-b+c:d^e',
    'AND OR NOT NEAR',
    '###',
  ];
  for (const input of cases) {
    const out = sanitizeFts5Query(input);
    assert.ok(out === null || typeof out === 'string');
    if (out) {
      assert.equal(out.includes('('), false);
      assert.equal(out.includes(')'), false);
    }
  }
});

test('Paginated search: 2,500 items + 1,200 parties + 2,000 txns benchmark, PK dedup, exclusions & SQL_TXN_TOTAL', async () => {
  const dir = mkTempDir('bgs-search-bench-');
  try {
    const dbPath = path.join(dir, 'bench.sqlite');
    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.prepare(`
      INSERT OR REPLACE INTO kb_firms (firm_id, firm_name, firm_state)
      VALUES (1, 'TEST STORE', 'Karnataka')
    `).run();

    conn.transaction(() => {
      const insItem = conn.prepare(`
        INSERT INTO kb_items (item_name, item_code, item_hsn_sac_code, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity, item_mrp, item_is_active)
        VALUES (?, ?, ?, 50, 40, 10, 55, 1)
      `);
      insItem.run('ADDING PAPER ROOL BLUE STAR 55*70MM', 'SKU-5570', '4802');
      insItem.run('COLGATE SPECIAL 15*12*1(60', '8901314010520', '3306');
      for (let i = 0; i < 9998; i++) {
        insItem.run(`GENERAL PRODUCT ${String(i).padStart(5, '0')}`, `SKU-${i}`, '3402');
      }

      const insParty = conn.prepare(`
        INSERT INTO kb_names (full_name, phone_number, name_type, name_is_active, amount)
        VALUES (?, ?, ?, 1, ?)
      `);
      const counterPartyId = Number(insParty.run('# COUNTER SALE', '9999999999', 1, 0).lastInsertRowid);
      insParty.run('M/S S S KESTI', '9888888888', 2, -500);
      insParty.run('ELECTRIC BILL', '0000000000', 4, 0); // Expense head — MUST be excluded
      for (let i = 0; i < 4997; i++) {
        insParty.run(`CUSTOMER PARTY ${String(i).padStart(5, '0')}`, `98000${String(i).padStart(5, '0')}`, 1, i % 2 === 0 ? 100 : 0);
      }

      const insTxn = conn.prepare(`
        INSERT INTO kb_transactions (txn_firm_id, txn_name_id, txn_type, txn_ref_number_char, txn_date, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_status, is_deleted)
        VALUES (1, ?, 1, ?, '2026-12-30', ?, 0, 0, 3, 0)
      `);
      // Settled credit bill: cash=0, balance=0, total=14399 (MUST return 14399 via SQL_TXN_TOTAL!)
      insTxn.run(counterPartyId, 'SETTLED-9001', 14399);
      for (let i = 0; i < 14999; i++) {
        insTxn.run(counterPartyId, `INV-${i + 1}`, 100 + (i % 50));
      }
    });

    ensureSearchIndexes(conn);

    // Zero-query page 0 & page 500 timing + PK dedup (10,000 items / 5,000 parties / 15,000 txns)
    const t0 = Date.now();
    const p1 = SearchService.searchItemsPaged(conn, { query: '', offset: 0, limit: 80 });
    const dt1 = Date.now() - t0;
    const t1 = Date.now();
    const p2 = SearchService.searchItemsPaged(conn, { query: '', offset: 80, limit: 80 });
    const dt2 = Date.now() - t1;
    const t2 = Date.now();
    const p500 = SearchService.searchItemsPaged(conn, { query: '', offset: 500, limit: 80 });
    const dt500 = Date.now() - t2;
    assert.equal(p1.totalCount, 10000);
    assert.equal(p1.items.length, 80);
    assert.equal(p500.items.length, 80);
    assert.equal(p1.hasMore, true);
    assert.equal(p1.nextOffset, 80);
    console.log(`[Bench 10k/5k/15k] items offset=0: ${dt1}ms, offset=80: ${dt2}ms, offset=500: ${dt500}ms`);
    assert.ok(dt1 < 100, `Expected fast zero-query page, got ${dt1}ms`);

    const p1Ids = new Set(p1.items.map((x) => x.id));
    for (const row of p2.items) {
      assert.equal(p1Ids.has(row.id), false, 'Duplicate item_id across adjacent pages!');
    }

    // Exact barcode ranks #1
    const barcodeRes = SearchService.searchItemsPaged(conn, { query: '8901314010520', offset: 0, limit: 20 });
    assert.equal(barcodeRes.items[0].code, '8901314010520');
    assert.equal(barcodeRes.items[0].matchRank, 1);

    // Special-character queries execute cleanly and hit exact items/parties
    assert.ok(SearchService.searchItemsPaged(conn, { query: '55*70MM' }).items.some((x) => x.code === 'SKU-5570'));
    assert.ok(SearchService.searchItemsPaged(conn, { query: '15*12*1(60' }).items.some((x) => x.code === '8901314010520'));
    assert.ok(SearchService.searchPartiesPaged(conn, { query: '# COUNTER SALE' }).items.some((x) => x.name === '# COUNTER SALE'));
    assert.ok(SearchService.searchPartiesPaged(conn, { query: 'M/S S S KESTI' }).items.some((x) => x.name === 'M/S S S KESTI'));

    // Expense head (name_type = 4) STRICTLY excluded from searchPartiesPaged
    const allParties = SearchService.searchPartiesPaged(conn, { query: 'ELECTRIC BILL', offset: 0, limit: 50 });
    assert.equal(allParties.items.length, 0);
    const browseParties = SearchService.searchPartiesPaged(conn, { query: '', offset: 0, limit: 50 });
    assert.equal(browseParties.totalCount, 4999);

    // Settled credit bill returns SQL_TXN_TOTAL (14399), never 0
    const tTxn = Date.now();
    const settledRes = SearchService.searchTransactionsPaged(conn, { query: 'SETTLED-9001', offset: 0, limit: 10 });
    const dtTxn = Date.now() - tTxn;
    console.log(`[Bench 10k/5k/15k] txns SETTLED-9001: ${dtTxn}ms (total=15000)`);
    assert.equal(settledRes.items.length, 1);
    assert.equal(settledRes.items[0].totalAmount, 14399);
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Static UI hygiene: zero Show More buttons in directories, no 40-item cap & high-contrast active row', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

  const itemsView = read('src/features/items/ItemsView.tsx');
  const partiesView = read('src/features/parties/PartiesView.tsx');
  const bankView = read('src/features/banking/BankAccountsView.tsx');
  const itemDrop = read('src/components/common/ItemSearchDropdown.tsx');
  const partyDrop = read('src/components/common/PartySearchSelect.tsx');

  assert.equal(/Show more \(/.test(itemsView), false);
  assert.equal(/Show more \(/.test(partiesView), false);
  assert.equal(/Load 100 More/.test(partiesView), false);
  assert.equal(/Load .* hidden\)/.test(bankView), false);

  assert.equal(itemDrop.includes('.slice(0, 40)'), false);
  assert.equal(itemDrop.includes('useVirtualInfiniteList'), true);
  assert.equal(itemDrop.includes('bg-[#E5E7EB]'), true);
  assert.equal(itemDrop.includes('Add Item'), true);
  assert.equal(itemDrop.includes('z-[9999]'), true);
  assert.equal(itemDrop.includes('createPortal('), true);
  assert.equal(itemDrop.includes('bg-white'), true);

  assert.equal(partyDrop.includes('.slice(0, 30)'), false);
  assert.equal(partyDrop.includes('useVirtualInfiniteList'), true);
  assert.equal(partyDrop.includes('bg-[#E5E7EB]'), true);

  // Read-Worker & IPC wiring assertions
  const readWorkerSrc = read('electron/db/read-worker.ts');
  const searchIpcSrc = read('electron/ipc/search.ipc.ts');
  const preloadSrc = read('electron/preload/index.ts');
  for (const ch of ['search:itemsPaged', 'search:partiesPaged', 'search:transactionsPaged']) {
    assert.equal(readWorkerSrc.includes(`'${ch}'`), true, `read-worker missing ${ch}`);
    assert.equal(searchIpcSrc.includes(`'${ch}'`), true, `search.ipc missing ${ch}`);
    assert.equal(preloadSrc.includes(`'${ch}'`), true, `preload missing ${ch}`);
  }

  // Zero manual "Load 150 More" / "Load 100 More" / "Load More (200)" buttons across core views
  for (const f of [
    'src/features/sales/SalesListView.tsx',
    'src/features/purchases/PurchasesListView.tsx',
    'src/features/banking/CashInHandView.tsx',
    'src/features/banking/BankAccountsView.tsx',
    'src/features/sales/PaymentInView.tsx',
    'src/features/purchases/PaymentOutView.tsx',
    'src/features/expenses/ExpensesView.tsx',
  ]) {
    const src = read(f);
    assert.equal(/Load \{Math\.min|Load More \(200\)/.test(src), false, `Manual Load More button left in ${f}`);
    assert.equal(src.includes('onScroll='), true, `Missing active onScroll loader in ${f}`);
  }

  // Zero-dead-end pos.store reset on company switch
  assert.equal(read('src/store/company.store.ts').includes('usePOSStore'), true);

  // Barcode Enter bypass & keyboard navigation keys (actively CALLED, not just exported!)
  assert.equal(itemDrop.includes('findExactBarcodeMatch('), true);
  assert.equal(itemDrop.includes('resolveBarcodeEnter'), true);
  assert.equal(itemDrop.includes('useSeamlessPagedQuery'), true);
  assert.equal(partyDrop.includes('useSeamlessPagedQuery'), true);
  const saleFormSrc = read('src/features/sales/SaleInvoiceFormView.tsx');
  const purchaseFormSrc = read('src/features/purchases/PurchaseFormView.tsx');
  assert.equal(saleFormSrc.includes('findExactBarcodeMatch('), true);
  assert.equal(saleFormSrc.includes('resolveBarcodeEnter('), true);
  assert.equal(purchaseFormSrc.includes('findExactBarcodeMatch('), true);
  assert.equal(purchaseFormSrc.includes('resolveBarcodeEnter('), true);

  // Per-file VirtualTableBody wiring assertions across ALL 10 heavy tables/statements
  for (const vf of [
    'src/features/sales/SalesListView.tsx',
    'src/features/purchases/PurchasesListView.tsx',
    'src/features/banking/CashInHandView.tsx',
    'src/features/banking/BankAccountsView.tsx',
    'src/features/sales/PaymentInView.tsx',
    'src/features/purchases/PaymentOutView.tsx',
    'src/features/expenses/ExpensesView.tsx',
    'src/features/parties/PartiesView.tsx',
    'src/features/pos/POSSalesListView.tsx',
    'src/features/activity-logs/ActivityLogsView.tsx',
  ]) {
    assert.equal(read(vf).includes('<VirtualTableBody'), true, `${vf} missing <VirtualTableBody`);
  }

  // Per-file useSeamlessPagedQuery + useVirtualInfiniteList + IPC live callers (ZERO dead search IPC!)
  const itemsViewSrc = read('src/features/items/ItemsView.tsx');
  const partiesViewSrc = read('src/features/parties/PartiesView.tsx');
  assert.equal(itemsViewSrc.includes('useSeamlessPagedQuery'), true);
  assert.equal(itemsViewSrc.includes('searchItemsPaged'), true);
  assert.equal(itemsViewSrc.includes('useVirtualInfiniteList'), true);
  assert.equal(partiesViewSrc.includes('useSeamlessPagedQuery'), true);
  assert.equal(partiesViewSrc.includes('searchPartiesPaged'), true);
  assert.equal(partiesViewSrc.includes('useVirtualInfiniteList'), true);
  assert.equal(read('src/features/sales/SalesListView.tsx').includes('searchTransactionsPaged'), true);
  assert.equal(read('src/features/purchases/PurchasesListView.tsx').includes('searchTransactionsPaged'), true);

  // Per-file mutation LRU cache invalidation across ALL stores & quick-add picker
  for (const sf of [
    'src/store/party.store.ts',
    'src/components/common/PartySearchSelect.tsx',
    'src/store/item.store.ts',
    'src/store/sales.store.ts',
    'src/store/purchase.store.ts',
    'src/store/payment.store.ts',
    'src/store/company.store.ts',
  ]) {
    assert.equal(read(sf).includes('invalidateSeamlessSearchCache('), true, `${sf} missing invalidateSeamlessSearchCache`);
  }

  // Ctrl+K Global Search monotonic cancellation & debounce check
  const globalSearchSrc = read('src/components/layout/GlobalSearchModal.tsx');
  assert.equal(globalSearchSrc.includes('reqIdRef'), true);
  assert.equal(globalSearchSrc.includes('searchGlobal'), true);

  // Edge-case guards: scrollTop resetKey clamp + scoped LRU cache invalidation
  const virtHookSrc = read('src/hooks/useVirtualInfiniteList.ts');
  const pagedHookSrc = read('src/hooks/useSeamlessPagedQuery.ts');
  assert.equal(virtHookSrc.includes('resetKey'), true);
  assert.equal(virtHookSrc.includes('maxScroll'), true);
  assert.equal(pagedHookSrc.includes('invalidateSeamlessSearchCache'), true);
  assert.equal(pagedHookSrc.includes('bgs:search-cache-invalidate'), true);
  assert.equal(pagedHookSrc.includes('scopedCacheRegistry'), true);
  assert.equal(read('src/components/common/RowActionMenu.tsx').includes('createPortal'), true);
  assert.equal(read('src/components/common/FloatingRowMenu.tsx').includes('RowActionMenu'), true);

  const kbNavSrc = read('src/hooks/useKeyboardListNav.ts');
  for (const k of ['PageDown', 'PageUp', 'Home', 'End']) {
    assert.equal(kbNavSrc.includes(k), true, `Missing keyboard key ${k}`);
  }

  // P0 Scroll & Infinite-Load Wiring Integrity Across ALL Views & Pickers
  const billingPrimSrc = read('src/features/billing/BillingWorkspacePrimitives.tsx');
  const cashViewSrc = read('src/features/banking/CashInHandView.tsx');
  const allTxnSrc = read('src/features/dashboard/AllTransactionsView.tsx');
  const bankViewSrc = read('src/features/banking/BankAccountsView.tsx');
  const whViewSrc = read('src/features/inventory/WarehousesView.tsx');

  assert.equal(pagedHookSrc.includes('fetcherRef.current = fetcher'), true);
  assert.equal(pagedHookSrc.includes('hasMoreRef.current'), true);
  assert.equal(pagedHookSrc.includes('nextOffsetRef.current'), true);
  assert.equal(pagedHookSrc.includes('callerIdRef.current'), true);
  assert.equal(virtHookSrc.includes('boundEl'), true);
  assert.equal(virtHookSrc.includes('latestRef'), true);
  assert.equal(virtHookSrc.includes('shouldTriggerPrefetch'), true);
  assert.equal(virtHookSrc.includes('handleScroll'), true);

  assert.equal(billingPrimSrc.includes('useSeamlessPagedQuery'), true);
  assert.equal(billingPrimSrc.includes('onLoadMore: pagedParties.loadNextPage'), true);
  assert.equal(billingPrimSrc.includes('onScroll={onScroll}'), true);
  assert.equal(billingPrimSrc.includes('pageSize: 50000'), true);
  assert.equal(billingPrimSrc.includes('portalElRef.current.contains(ev.target)'), true);
  assert.equal(itemDrop.includes('pageSize: 50000'), true);
  assert.equal(itemDrop.includes('portalElRef.current.contains(ev.target)'), true);
  assert.equal(partyDrop.includes('pageSize: 50000'), true);
  assert.equal(partyDrop.includes('menuRef.current.contains(ev.target)'), true);

  assert.equal(itemsViewSrc.includes('flex-1 min-h-0'), true);
  assert.equal(itemsViewSrc.includes('onScroll={onItemsVirtualScroll}'), true);
  assert.equal(itemsViewSrc.includes('pageSize: 50000'), true);
  assert.equal(itemsViewSrc.includes('Scroll for more'), false);
  assert.equal(partiesViewSrc.includes('flex-1 min-h-0'), true);
  assert.equal(partiesViewSrc.includes('onScroll={onPartiesVirtualScroll}'), true);
  assert.equal(partiesViewSrc.includes('pageSize: 50000'), true);
  assert.equal(partiesViewSrc.includes('Scroll for more'), false);
  assert.equal(cashViewSrc.includes('limit: 50000'), true);
  assert.equal(bankViewSrc.includes('limit: 50000'), true);
  assert.equal(cashViewSrc.includes('hasMore={Boolean(isCashStatementLoaded && accountStatement.hasMore)}'), true);
  assert.equal(cashViewSrc.includes('append: true'), true);
  assert.equal(allTxnSrc.includes('filteredRows.slice(0, 500)'), false);
  assert.equal(allTxnSrc.includes('<VirtualTableBody'), true);
  assert.equal(bankViewSrc.includes('flex-1 min-h-0 overflow-y-auto'), true);
  assert.equal(whViewSrc.includes('flex-1 min-h-0 overflow-y-auto'), true);
  assert.equal(searchIpcSrc.includes('params?.callerId'), true);

  // Loop-to-top clamp + non-wrapping keyboard nav regressions
  assert.equal(virtHookSrc.includes('scrollTop > maxScroll + 1'), true);
  assert.equal(/if\s*\(\s*scrollTop\s*>\s*maxScroll[\s\S]{0,120}\.scrollTop\s*=\s*0/.test(virtHookSrc), false);
  assert.equal(kbNavSrc.includes('loop = false'), true);
  assert.equal(/%\s*displayItems\.length/.test(itemsViewSrc), false);
  assert.equal(/%\s*displayParties\.length/.test(partiesViewSrc), false);
  assert.equal(/%\s*matching\.length/.test(saleFormSrc), false);
  assert.equal(/%\s*matching\.length/.test(purchaseFormSrc), false);
  assert.equal(/%\s*totalOptions/.test(saleFormSrc), false);
  assert.equal(/%\s*filteredPartiesLocal\.length/.test(purchaseFormSrc), false);
});

test('Behavioral Test C: single-call full compact load benchmark (10k items, 5k parties incl. Cash Sale & Expense exclusion)', () => {
  const Database = require('better-sqlite3');
  const os = require('os');
  const { SearchService } = require('../dist-electron/electron/services/search.service');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-single-load-'));
  const dbPath = path.join(dir, 'single.db');
  const db = new Database(dbPath);
  try {
    db.exec(`
      CREATE TABLE kb_items (
        item_id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_name TEXT NOT NULL,
        item_code TEXT,
        item_hsn_sac_code TEXT,
        item_mrp REAL DEFAULT 0,
        item_sale_unit_price REAL DEFAULT 0,
        item_purchase_unit_price REAL DEFAULT 0,
        item_stock_quantity REAL DEFAULT 0,
        item_is_active INTEGER DEFAULT 1
      );
      CREATE TABLE kb_names (
        name_id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        phone_number TEXT,
        email TEXT,
        name_gstin_number TEXT,
        amount REAL DEFAULT 0,
        name_type INTEGER DEFAULT 1,
        name_is_active INTEGER DEFAULT 1
      );
      CREATE INDEX idx_items_name ON kb_items(LOWER(item_name), item_id);
      CREATE INDEX idx_names_name ON kb_names(LOWER(full_name), name_id);
    `);

    const insItem = db.prepare('INSERT INTO kb_items (item_name, item_code) VALUES (?, ?)');
    const insParty = db.prepare('INSERT INTO kb_names (full_name, phone_number, name_type, name_is_active) VALUES (?, ?, ?, ?)');
    const seed = db.transaction(() => {
      for (let i = 1; i <= 10000; i++) {
        const pad = String(i).padStart(5, '0');
        insItem.run(`Product ${pad}`, `BAR${pad}`);
      }
      for (let i = 1; i <= 4999; i++) {
        const pad = String(i).padStart(4, '0');
        insParty.run(`Customer ${pad}`, `980000${pad}`, 1, 1);
      }
      insParty.run('Expense Head Fuel', '', 4, 1); // excluded (name_type = 4)
      insParty.run('Cash Sale', '', 1, 1); // excluded (exact match parity with party.repo.ts)
    });
    seed();

    const t0 = performance.now();
    const itemsRes = SearchService.searchItemsPaged(db, { query: '', limit: 50000, offset: 0 });
    const itemsMs = performance.now() - t0;
    assert.equal(itemsRes.items.length, 10000);
    assert.equal(itemsRes.totalCount, 10000);
    assert.equal(itemsRes.hasMore, false);
    assert.equal(new Set(itemsRes.items.map((x) => x.id)).size, 10000);

    const t1 = performance.now();
    const partiesRes = SearchService.searchPartiesPaged(db, { query: '', limit: 50000, offset: 0 });
    const partiesMs = performance.now() - t1;
    assert.equal(partiesRes.items.length, 4999);
    assert.equal(partiesRes.totalCount, 4999);
    assert.equal(partiesRes.hasMore, false);
    assert.equal(partiesRes.items.some((p) => p.type === 4), false);
    assert.equal(partiesRes.items.some((p) => p.name.toLowerCase() === 'cash sale'), false);

    console.log(
      `[SingleCompactLoad] 10,000 items in ${itemsMs.toFixed(1)}ms | 4,999 parties (excl. Cash Sale & type=4) in ${partiesMs.toFixed(1)}ms | hasMore=false`
    );
    assert.equal(itemsMs < 500, true, `Items single load too slow: ${itemsMs}ms`);
    assert.equal(partiesMs < 500, true, `Parties single load too slow: ${partiesMs}ms`);
  } finally {
    try { db.close(); } catch { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Behavioral Test A: real multi-page SQLite loop (offset 0 -> 80 -> 160 -> 240 -> end) for items & parties', () => {
  const Database = require('better-sqlite3');
  const os = require('os');
  const { SearchService } = require('../dist-electron/electron/services/search.service');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-multipage-'));
  const dbPath = path.join(dir, 'multipage.db');
  const db = new Database(dbPath);
  try {
    db.exec(`
      CREATE TABLE kb_items (
        item_id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_name TEXT NOT NULL,
        item_code TEXT,
        item_hsn_sac_code TEXT,
        item_mrp REAL DEFAULT 0,
        item_sale_unit_price REAL DEFAULT 0,
        item_purchase_unit_price REAL DEFAULT 0,
        item_stock_quantity REAL DEFAULT 0,
        item_is_active INTEGER DEFAULT 1
      );
      CREATE TABLE kb_names (
        name_id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        phone_number TEXT,
        email TEXT,
        name_gstin_number TEXT,
        amount REAL DEFAULT 0,
        name_type INTEGER DEFAULT 1,
        name_is_active INTEGER DEFAULT 1
      );
    `);

    const TOTAL = 265;
    const insItem = db.prepare('INSERT INTO kb_items (item_name, item_code) VALUES (?, ?)');
    const insParty = db.prepare('INSERT INTO kb_names (full_name, phone_number, name_type) VALUES (?, ?, 1)');
    const seed = db.transaction(() => {
      for (let i = 1; i <= TOTAL; i++) {
        const pad = String(i).padStart(4, '0');
        insItem.run(`Item ${pad}`, `SKU-${pad}`);
        insParty.run(`Party ${pad}`, `98000${pad}`);
      }
    });
    seed();

    // Items: 0 -> 80 -> 160 -> 240 -> 265
    let offset = 0;
    let hasMore = true;
    const itemPages = [];
    const seenItems = new Set();
    while (hasMore) {
      const page = SearchService.searchItemsPaged(db, { query: '', limit: 80, offset });
      itemPages.push({ offset, len: page.items.length, nextOffset: page.nextOffset, hasMore: page.hasMore, totalCount: page.totalCount });
      for (const row of page.items) {
        assert.equal(seenItems.has(row.id), false, `Duplicate item id ${row.id} at offset ${offset}`);
        seenItems.add(row.id);
      }
      hasMore = page.hasMore;
      offset = page.nextOffset;
      assert.equal(itemPages.length <= 10, true, 'Pagination loop runaway');
    }
    assert.deepEqual(itemPages.map((p) => [p.offset, p.len, p.nextOffset, p.hasMore]), [
      [0, 80, 80, true],
      [80, 80, 160, true],
      [160, 80, 240, true],
      [240, 25, 265, false],
    ]);
    assert.equal(seenItems.size, TOTAL);

    // Parties: 0 -> 80 -> 160 -> 240 -> 265
    offset = 0;
    hasMore = true;
    const partyPages = [];
    const seenParties = new Set();
    while (hasMore) {
      const page = SearchService.searchPartiesPaged(db, { query: '', limit: 80, offset });
      partyPages.push({ offset, len: page.items.length, nextOffset: page.nextOffset, hasMore: page.hasMore, totalCount: page.totalCount });
      for (const row of page.items) {
        assert.equal(seenParties.has(row.id), false, `Duplicate party id ${row.id} at offset ${offset}`);
        seenParties.add(row.id);
      }
      hasMore = page.hasMore;
      offset = page.nextOffset;
      assert.equal(partyPages.length <= 10, true, 'Party pagination loop runaway');
    }
    assert.deepEqual(partyPages.map((p) => [p.offset, p.len, p.nextOffset, p.hasMore]), [
      [0, 80, 80, true],
      [80, 80, 160, true],
      [160, 80, 240, true],
      [240, 25, 265, false],
    ]);
    assert.equal(seenParties.size, TOTAL);
    console.log(`[MultiPageLoop] Items & Parties verified: 0->80->160->240->265 (0 duplicates)`);
  } finally {
    try { db.close(); } catch { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Behavioral Test B: pure shouldTriggerPrefetch() & mergePagedBatch() state machine', () => {
  const vm = require('vm');
  const ts = require('typescript');
  const loadPureExports = (rel) => {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    const res = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    });
    const mod = { exports: {} };
    vm.runInNewContext(
      res.outputText,
      {
        module: mod,
        exports: mod.exports,
        require: (id) => (id === 'react' ? {} : require(id)),
        console,
        window: undefined,
        CustomEvent: undefined,
      },
      { filename: rel }
    );
    return mod.exports;
  };

  {
    const { shouldTriggerPrefetch } = loadPureExports('src/hooks/useVirtualInfiniteList.ts');
    const { mergePagedBatch } = loadPureExports('src/hooks/useSeamlessPagedQuery.ts');

    // Near item 60 of 80 -> triggers Page 2
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 80, endIndex: 62, scrollTop: 2200, clientHeight: 300, scrollHeight: 4160,
        hasMore: true, isLoadingMore: false, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600,
      }),
      true
    );
    // At exact bottom of 80 items -> triggers Page 2
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 80, endIndex: 80, scrollTop: 3860, clientHeight: 300, scrollHeight: 4160,
        hasMore: true, isLoadingMore: false, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600,
      }),
      true
    );
    // Underfilled viewport -> auto-fills Page 2 immediately
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 5, endIndex: 5, scrollTop: 0, clientHeight: 300, scrollHeight: 200,
        hasMore: true, isLoadingMore: false, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600,
      }),
      true
    );
    // Keyboard arrow near bottom -> triggers Page 2
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 80, endIndex: 50, scrollTop: 0, clientHeight: 300, scrollHeight: 4160,
        hasMore: true, isLoadingMore: false, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600, activeIndex: 70,
      }),
      true
    );
    // Top of tall list -> does NOT spam
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 80, endIndex: 15, scrollTop: 0, clientHeight: 300, scrollHeight: 4160,
        hasMore: true, isLoadingMore: false, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600,
      }),
      false
    );
    // In-flight / loading / !hasMore -> MUST return false
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 80, endIndex: 80, scrollTop: 3860, clientHeight: 300, scrollHeight: 4160,
        hasMore: true, isLoadingMore: true, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600,
      }),
      false
    );
    assert.equal(
      shouldTriggerPrefetch({
        itemCount: 80, endIndex: 80, scrollTop: 3860, clientHeight: 300, scrollHeight: 4160,
        hasMore: false, isLoadingMore: false, inFlight: false, prefetchThresholdRows: 25, prefetchThresholdPx: 600,
      }),
      false
    );

    // mergePagedBatch: Page 1 (80) + Page 2 (80 unique, with 2 overlapping keys) -> 158 unique? Test exact 80 + 80 unique -> 160!
    const page1 = Array.from({ length: 80 }, (_, i) => ({ id: i + 1 }));
    const page2 = Array.from({ length: 80 }, (_, i) => ({ id: i + 81 }));
    const merged = mergePagedBatch(page1, { items: page2, totalCount: 265, hasMore: true, nextOffset: 160 }, 80, (x) => x.id);
    assert.equal(merged.items.length, 160);
    assert.equal(merged.nextOffset, 160);
    assert.equal(merged.hasMore, true);
    assert.equal(merged.totalCount, 265);

    // Duplicate protection + zero-row termination (prevents infinite loop!)
    const dupMerged = mergePagedBatch(page1, { items: [{ id: 1 }, { id: 2 }], totalCount: 80, hasMore: false, nextOffset: 82 }, 80, (x) => x.id);
    assert.equal(dupMerged.items.length, 80);
    assert.equal(dupMerged.hasMore, false);

    const emptyStop = mergePagedBatch(page1, { items: [], totalCount: 200, hasMore: true, nextOffset: 80 }, 80, (x) => x.id);
    assert.equal(emptyStop.items.length, 80);
    assert.equal(emptyStop.hasMore, false);
  }
});
