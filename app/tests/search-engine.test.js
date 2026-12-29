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
  assert.equal(sanitizeFtsQuery('A&B C++'), '"a"* "b"* "c"*');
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

test('Retail tokenizer fixes "g l" vs "G & L", initials, unit spacing, barcode tail & avoids "Planter Hanging Link"', () => {
  const { normalizeTokens, scoreSearchMatch } = require('../dist-electron/electron/services/search-tokenizer.js');

  assert.deepEqual(normalizeTokens('G & L 15gm Rs 30'), ['g', 'l', '15gm', 'rs', '30']);
  assert.deepEqual(normalizeTokens('g &'), ['g']);
  assert.deepEqual(normalizeTokens('g l'), ['g', 'l']);

  const catalog = [
    { name: 'G & L 15gm Rs 30', code: '8909106102415', hsn: '33049910', category: 'Groceries' },
    { name: 'G & L 50g', code: '8909106049680', hsn: '3304', category: 'Groceries' },
    { name: 'G & L 80g', code: '8909106049697', hsn: '3304', category: 'Groceries' },
    { name: 'G & L Adv 200ml', code: '8909106049673', hsn: '3304', category: 'Groceries' },
    { name: 'Planter Hanging Link 7', code: 'PL7', hsn: '3924', category: 'Plastic Goods' },
    { name: 'P&G Ariel 1kg', code: 'ARIEL1', hsn: '3402', category: 'Detergent' },
    { name: 'Parle-G 100g', code: 'PARLE100', hsn: '1905', category: 'Biscuits' },
    { name: 'M.D.H. Garam Masala 50g', code: 'MDH50', hsn: '0910', category: 'Spices' },
    { name: 'Britannia Good Day 200g', code: 'BRIT200', hsn: '1905', category: 'Biscuits' },
  ];

  const rank = (q) =>
    catalog
      .map((c) => ({ name: c.name, score: scoreSearchMatch(c, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

  // "g l" MUST return all 4 G & L items FIRST (strictly above any secondary hit like Planter Hanging Link 7)
  const glRes = rank('g l');
  assert.ok(glRes.length >= 4);
  assert.ok(glRes.slice(0, 4).every((r) => r.name.startsWith('G & L')));
  const planter = glRes.find((r) => r.name === 'Planter Hanging Link 7');
  if (planter) {
    assert.ok(glRes[0].score > planter.score, 'G & L must strictly outrank Planter Hanging Link 7');
  }

  // Variations: "g &", "g&l", "g & l", "G.L.", "gl"
  for (const q of ['g &', 'g&l', 'g & l', 'G.L.', 'gl']) {
    const r = rank(q);
    assert.ok(r.some((x) => x.name === 'G & L 15gm Rs 30'), `Query "${q}" should match G & L 15gm Rs 30`);
  }

  // Word-order & unit normalization
  assert.equal(rank('gl 80')[0].name, 'G & L 80g');
  assert.equal(rank('30 g l')[0].name, 'G & L 15gm Rs 30');
  assert.ok(rank('15 g').some((x) => x.name === 'G & L 15gm Rs 30'));
  assert.ok(rank('1 kg').some((x) => x.name === 'P&G Ariel 1kg'));

  // Collapsed brand names & typos
  assert.equal(rank('parle g')[0].name, 'Parle-G 100g');
  assert.equal(rank('parleg')[0].name, 'Parle-G 100g');
  assert.equal(rank('mdh')[0].name, 'M.D.H. Garam Masala 50g');
  assert.equal(rank('britania')[0].name, 'Britannia Good Day 200g');

  // Barcode tail & party initials
  assert.equal(rank('2415')[0].name, 'G & L 15gm Rs 30');
  assert.ok(scoreSearchMatch({ name: 'A & B Traders', phone: '9876543210' }, 'a b') >= 400);
});

test('Unified tokenizer is wired into item.repo, party.repo, POSBillingView, ItemSearchDropdown & HighlightMatch', () => {
  const itemRepo = fs.readFileSync(path.join(__dirname, '..', 'electron', 'db', 'repositories', 'item.repo.ts'), 'utf8');
  const partyRepo = fs.readFileSync(path.join(__dirname, '..', 'electron', 'db', 'repositories', 'party.repo.ts'), 'utf8');
  const pos = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'pos', 'POSBillingView.tsx'), 'utf8');
  const dd = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'common', 'ItemSearchDropdown.tsx'), 'utf8');
  const hl = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'search', 'HighlightMatch.tsx'), 'utf8');

  assert.match(itemRepo, /scoreSearchMatch/);
  assert.match(partyRepo, /scoreSearchMatch/);
  assert.match(pos, /scoreSearchMatch/);
  assert.match(dd, /scoreSearchMatch/);
  assert.match(hl, /normalizeTokens/);
});

test('searchGlobal ranks G & L at the top for "g l" even after 150 filler items (rank-before-limit)', () => {
  const db = createTestDb();
  try {
    const ins = db.prepare(`
      INSERT INTO kb_items (item_name, item_code, item_hsn_sac_code, item_sale_unit_price)
      VALUES (?, ?, ?, ?)
    `);
    for (let i = 1; i <= 150; i++) {
      ins.run(`AAA Filler Product ${String(i).padStart(3, '0')}`, `F${i}`, '1001', 10);
    }
    ins.run('Planter Hanging Link 7', 'PL7', '3924', 65);
    ins.run('G & L 15gm Rs 30', '8909106102415', '33049910', 27.27);
    ins.run('G & L 50g', '8909106049680', '3304', 137.75);

    const res = SearchService.searchGlobal(db, { query: 'g l', limitPerGroup: 5 });
    assert.ok(res.items.length >= 2);
    assert.ok(res.items[0].name.startsWith('G & L'));
    assert.ok(res.items[1].name.startsWith('G & L'));
  } finally {
    db.close();
  }
});

test('ItemRepository.listItems ranks G & L first for "g l" even after 150 filler rows', () => {
  const { ItemRepository } = require('../dist-electron/electron/db/repositories/item.repo.js');
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE kb_item_units (unit_id INTEGER PRIMARY KEY AUTOINCREMENT, unit_name TEXT, unit_short_name TEXT);
      CREATE TABLE kb_item_categories (category_id INTEGER PRIMARY KEY AUTOINCREMENT, category_name TEXT);
      CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY AUTOINCREMENT, tax_code_name TEXT, tax_rate REAL DEFAULT 0);
      CREATE TABLE kb_item_units_mapping (item_id INTEGER, base_unit_id INTEGER, secondary_unit_id INTEGER, conversion_rate REAL);
      CREATE TABLE stores (store_id INTEGER PRIMARY KEY AUTOINCREMENT, store_name TEXT, store_code TEXT DEFAULT 'MAIN', is_active INTEGER DEFAULT 1, is_default INTEGER DEFAULT 1);
      CREATE TABLE store_stock (store_id INTEGER, item_id INTEGER, quantity REAL DEFAULT 0, rack_bin_location TEXT, min_stock_level REAL DEFAULT 0);
      CREATE TABLE kb_items (
        item_id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_name TEXT NOT NULL,
        item_type INTEGER DEFAULT 1,
        item_code TEXT,
        item_hsn_sac_code TEXT,
        item_sale_unit_price REAL DEFAULT 0,
        item_purchase_unit_price REAL DEFAULT 0,
        item_mrp REAL DEFAULT 0,
        item_stock_quantity REAL DEFAULT 0,
        item_min_stock_quantity REAL DEFAULT 0,
        base_unit_id INTEGER,
        secondary_unit_id INTEGER,
        category_id INTEGER,
        item_tax_id INTEGER,
        item_is_active INTEGER DEFAULT 1
      );
      INSERT INTO stores (store_name, is_active, is_default) VALUES ('Main Store', 1, 1);
    `);

    const ins = db.prepare(`INSERT INTO kb_items (item_name, item_code, item_hsn_sac_code, item_mrp) VALUES (?, ?, ?, ?)`);
    for (let i = 1; i <= 150; i++) {
      ins.run(`AAA Filler Item ${String(i).padStart(3, '0')}`, `FILL${i}`, '1001', 10);
    }
    ins.run('Planter Hanging Link 7', 'PL7', '3924', 80);
    ins.run('G & L 15gm Rs 30', '8909106102415', '33049910', 30);

    const repo = new ItemRepository();
    repo.getConn = () => db;
    const rows = repo.listItems({ search: 'g l' });
    assert.ok(rows.length >= 1);
    assert.equal(rows[0].item_name, 'G & L 15gm Rs 30');
  } finally {
    db.close();
  }
});
