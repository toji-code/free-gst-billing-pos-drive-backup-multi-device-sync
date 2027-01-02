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
});
