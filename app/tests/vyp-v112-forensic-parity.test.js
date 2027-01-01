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
const { PurchaseRepository } = require('../dist-electron/electron/db/repositories/purchase.repo');
const { SalesRepository } = require('../dist-electron/electron/db/repositories/sales.repo');
const { BankingRepository } = require('../dist-electron/electron/db/repositories/banking.repo');
const { ReportsRepository } = require('../dist-electron/electron/db/repositories/reports.repo');
const { CompanyRepository } = require('../dist-electron/electron/db/repositories/company.repo');
const { isWorkspaceGuardedChannel } = require('../dist-electron/electron/ipc/workspace-guard');

/** Minimal pure-Node ZIP builder (STORE method, compatible with vyb-archive.ts) */
function createZipWithSingleEntry(entryName, dataBuf) {
  const nameBuf = Buffer.from(entryName, 'utf8');
  const crc = crc32(dataBuf);
  const size = dataBuf.length;

  // Local file header (30 bytes + name)
  const local = Buffer.alloc(30 + nameBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8
  local.writeUInt16LE(0, 8); // method: STORE
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(0, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(size, 18);
  local.writeUInt32LE(size, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  nameBuf.copy(local, 30);

  // Central directory header (46 bytes + name)
  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0x0800, 8);
  cd.writeUInt16LE(0, 10);
  cd.writeUInt16LE(0, 12);
  cd.writeUInt16LE(0, 14);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(size, 20);
  cd.writeUInt32LE(size, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt16LE(0, 30);
  cd.writeUInt16LE(0, 32);
  cd.writeUInt16LE(0, 34);
  cd.writeUInt16LE(0, 36);
  cd.writeUInt32LE(0, 38);
  cd.writeUInt32LE(0, 42); // local header offset
  nameBuf.copy(cd, 46);

  // End of central directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(local.length + dataBuf.length, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([local, dataBuf, cd, eocd]);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildMiniatureVyaparV112Db(sqlitePath, opts = {}) {
  const firmEmail = opts.firmEmail !== undefined ? opts.firmEmail : 'dhanubagidhanu@gmail.com';
  const vyaparEmailSetting = opts.vyaparEmailSetting !== undefined ? opts.vyaparEmailSetting : '';
  const db = new Database(sqlitePath);
  db.exec(`
    PRAGMA user_version = 112;

    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY,
      firm_name TEXT,
      firm_gstin_number TEXT,
      firm_state TEXT,
      firm_address TEXT,
      firm_email TEXT,
      firm_pincode TEXT
    );
    INSERT INTO kb_firms (firm_id, firm_name, firm_gstin_number, firm_state, firm_address, firm_email, firm_pincode)
    VALUES (1, 'BAGI GENERAL STORES', '29ABCDE1234F1Z5', '29-Karnataka', 'Main Road, Hubballi', '${firmEmail.replace(/'/g, "''")}', '591309');

    CREATE TABLE kb_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT
    );
    ${vyaparEmailSetting ? `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('VYAPAR.EMAILID', '${vyaparEmailSetting.replace(/'/g, "''")}');` : ''}

    CREATE TABLE kb_item_units (
      unit_id INTEGER PRIMARY KEY,
      unit_name TEXT,
      unit_short_name TEXT,
      unit_full_name_editable INTEGER DEFAULT 0,
      unit_deletable INTEGER DEFAULT 1
    );
    INSERT INTO kb_item_units (unit_id, unit_name, unit_short_name) VALUES
      (15, 'Pieces', 'Pcs'),
      (22, 'Pieces.', 'Pcs.'),
      (23, 'Kilograms.', 'Kgs.');

    CREATE TABLE kb_tax_code (
      tax_code_id INTEGER PRIMARY KEY,
      tax_code_name TEXT,
      tax_rate REAL,
      tax_rate_type INTEGER DEFAULT 1,
      tax_code_type INTEGER DEFAULT 1
    );
    INSERT INTO kb_tax_code (tax_code_id, tax_code_name, tax_rate) VALUES
      (1, 'GST@0%', 0),
      (2, 'GST@5%', 5),
      (3, 'GST@18%', 18),
      (30, 'GST@40%', 40);

    CREATE TABLE kb_paymentTypes (
      paymentType_id INTEGER PRIMARY KEY,
      paymentType_type TEXT,
      paymentType_name TEXT,
      paymentType_accountNumber TEXT,
      paymentType_opening_balance REAL DEFAULT 0
    );
    INSERT INTO kb_paymentTypes (paymentType_id, paymentType_type, paymentType_name, paymentType_accountNumber, paymentType_opening_balance) VALUES
      (1, 'CASH', 'Cash', '', 5000),
      (3, 'BANK', 'YES BANK C A', '1234567890', 25000);

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY,
      full_name TEXT,
      phone_number TEXT,
      email TEXT,
      amount REAL DEFAULT 0,
      name_gstin_number TEXT,
      name_state TEXT,
      address TEXT,
      pincode TEXT,
      name_type INTEGER DEFAULT 1,
      name_is_active INTEGER DEFAULT 1,
      name_business_identifier_json TEXT
    );
    INSERT INTO kb_names (name_id, full_name, phone_number, amount, name_type, address, name_business_identifier_json) VALUES
      (1, 'Ramesh Supplier', '9876543210', -37394, 2, NULL, ''),
      (2, 'Suresh Customer', '9123456780', 0, 1, '', NULL);

    CREATE TABLE kb_address (
      address_id INTEGER PRIMARY KEY,
      name_id INTEGER,
      address_type INTEGER DEFAULT 1,
      address TEXT,
      city TEXT,
      pincode TEXT,
      state_name TEXT,
      country TEXT
    );
    INSERT INTO kb_address (address_id, name_id, address_type, address, city, pincode, state_name, country) VALUES
      (1, 1, 1, 'APMC Yard Shop 12', 'Hubballi', '580020', 'Karnataka', 'India');

    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY,
      item_name TEXT,
      item_type INTEGER DEFAULT 1,
      item_is_active INTEGER DEFAULT 1,
      base_unit_id INTEGER,
      item_tax_id INTEGER,
      item_sale_unit_price REAL DEFAULT 0,
      item_purchase_unit_price REAL DEFAULT 0,
      item_stock_quantity REAL DEFAULT 0
    );
    INSERT INTO kb_items (item_id, item_name, base_unit_id, item_tax_id, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity) VALUES
      (1, 'Rice 5kg', 22, 2, 200, 150, 10),
      (2, 'Soap Pack', 23, 3, 100, 80, 20),
      (3, 'Luxury Aerated Drink', 15, 30, 140, 100, 5);

    -- Note: NO is_deleted column, txn_payment_type_id is NULL on ALL rows, txn_tax_amount is 0.00!
    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY,
      txn_date_created TEXT,
      txn_date_modified TEXT,
      txn_name_id INTEGER,
      txn_firm_id INTEGER DEFAULT 1,
      txn_cash_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_current_balance REAL DEFAULT 0,
      txn_total_amount REAL DEFAULT 0,
      txn_type INTEGER,
      txn_sub_type INTEGER DEFAULT 1,
      txn_date TEXT,
      txn_time INTEGER DEFAULT 0,
      txn_tax_amount REAL DEFAULT 0,
      txn_cgst_amount REAL DEFAULT 0,
      txn_sgst_amount REAL DEFAULT 0,
      txn_igst_amount REAL DEFAULT 0,
      txn_ref_number_char TEXT,
      txn_status INTEGER DEFAULT 1,
      txn_payment_status INTEGER DEFAULT 1,
      txn_payment_type_id INTEGER,
      txn_place_of_supply TEXT,
      additional_details_json TEXT
    );

    -- Txn 1: Bank Sale (txn_payment_type_id = NULL, txn_payment_mapping -> YES BANK C A id=3)
    -- Header txn_tax_amount = 0; line items carry 5% + 18% + 40% + NULL tax/unit FKs!
    INSERT INTO kb_transactions (
      txn_id, txn_date_created, txn_name_id, txn_cash_amount, txn_balance_amount, txn_current_balance,
      txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status, txn_payment_status,
      txn_payment_type_id, txn_place_of_supply, additional_details_json
    ) VALUES (
      1, '2026-12-30 08:00:00', 2, 1000, 0, 0,
      1000, 1, '2026-12-30', 0, 'INV-101', 1, 3,
      NULL, '29-Karnataka', '{}'
    );

    -- Txn 2: Settled Purchase Bill ₹14,399 (original txn_balance_amount=14399, txn_current_balance=0, paid=14399, status=3)
    INSERT INTO kb_transactions (
      txn_id, txn_date_created, txn_name_id, txn_cash_amount, txn_balance_amount, txn_current_balance,
      txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status, txn_payment_status,
      txn_payment_type_id, txn_place_of_supply, additional_details_json
    ) VALUES (
      2, '2026-12-25 10:00:00', 1, 0, 14399, 0,
      14399, 2, '2026-12-25', 0, 'PUR-201', 1, 3,
      NULL, '29-Karnataka', NULL
    );

    -- Txn 3: Payment-Out settling Purchase Bill #2 via YES BANK C A (id=3)
    INSERT INTO kb_transactions (
      txn_id, txn_date_created, txn_name_id, txn_cash_amount, txn_balance_amount, txn_current_balance,
      txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status, txn_payment_status,
      txn_payment_type_id, txn_place_of_supply
    ) VALUES (
      3, '2026-12-26 11:00:00', 1, 14399, 0, 0,
      14399, 4, '2026-12-26', 0, 'PO-301', 1, 3,
      NULL, '29-Karnataka'
    );

    -- Txn 4: Partial Purchase Bill ₹37,544 (cash=150, original bal=37394, current bal=37394, status=2)
    INSERT INTO kb_transactions (
      txn_id, txn_date_created, txn_name_id, txn_cash_amount, txn_balance_amount, txn_current_balance,
      txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status, txn_payment_status,
      txn_payment_type_id, txn_place_of_supply
    ) VALUES (
      4, '2026-12-28 09:30:00', 1, 150, 37394, 37394,
      37544, 2, '2026-12-28', 0, 'PUR-202', 1, 2,
      NULL, '29-Karnataka'
    );

    -- Txn 5: Settled Credit Sale ₹10,000 (origCash=0, origBal=10000, currentBal=0, status=3)
    INSERT INTO kb_transactions (
      txn_id, txn_date_created, txn_name_id, txn_cash_amount, txn_balance_amount, txn_current_balance,
      txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status, txn_payment_status,
      txn_payment_type_id, txn_place_of_supply
    ) VALUES (
      5, '2026-12-27 10:00:00', 2, 0, 10000, 0,
      10000, 1, '2026-12-27', 0, 'INV-102', 1, 3,
      NULL, '29-Karnataka'
    );

    -- Txn 6: Linked Payment-In ₹10,000 settling Sale #5 via YES BANK C A (id=3)
    INSERT INTO kb_transactions (
      txn_id, txn_date_created, txn_name_id, txn_cash_amount, txn_balance_amount, txn_current_balance,
      txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status, txn_payment_status,
      txn_payment_type_id, txn_place_of_supply
    ) VALUES (
      6, '2026-12-29 12:00:00', 2, 10000, 0, 0,
      10000, 3, '2026-12-29', 0, 'PI-401', 1, 3,
      NULL, '29-Karnataka'
    );

    CREATE TABLE txn_payment_mapping (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_id INTEGER,
      payment_id INTEGER,
      amount REAL,
      payment_reference TEXT
    );
    INSERT INTO txn_payment_mapping (txn_id, payment_id, amount, payment_reference) VALUES
      (1, 3, 1000, 'UTR-YES-101'),
      (3, 3, 14399, 'UTR-YES-301'),
      (4, 1, 150, ''),
      (6, 3, 10000, 'UTR-YES-401');

    CREATE TABLE kb_txn_links (
      txn_links_id INTEGER PRIMARY KEY,
      txn_links_txn_1_id INTEGER,
      txn_links_txn_2_id INTEGER,
      txn_links_amount REAL
    );
    INSERT INTO kb_txn_links (txn_links_id, txn_links_txn_1_id, txn_links_txn_2_id, txn_links_amount)
    VALUES
      (1, 3, 2, 14399),
      (2, 6, 5, 10000);

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY,
      lineitem_txn_id INTEGER,
      item_id INTEGER,
      item_name TEXT,
      quantity REAL,
      priceperunit REAL,
      total_amount REAL,
      lineitem_tax_amount REAL,
      lineitem_tax_type INTEGER DEFAULT 1,
      lineitem_cgst_amount REAL DEFAULT 0,
      lineitem_sgst_amount REAL DEFAULT 0,
      lineitem_igst_amount REAL DEFAULT 0,
      lineitem_taxable_amount REAL,
      lineitem_unit_id INTEGER,
      lineitem_tax_id INTEGER,
      lineitem_ist_id INTEGER
    );
    -- Mixed 5% + 18% + 40% + 39.1.0 NULL tax/unit/ist FKs on Txn 1
    INSERT INTO kb_lineitems VALUES
      (1, 1, 1, 'Rice 5kg', 1, 190.48, 200, 9.52, 1, 0, 0, 0, 190.48, 22, 2, 1),
      (2, 1, 2, 'Soap Pack', 1, 84.75, 100, 15.25, 1, 0, 0, 0, 84.75, 23, 3, 1),
      (3, 1, 3, 'Luxury Aerated Drink', 1, 100, 140, 40, 1, 0, 0, 0, 100, 15, 30, 1),
      (4, 1, 1, 'Rice 5kg', 1, 560, 560, 0, 1, 0, 0, 0, 560, NULL, NULL, NULL);

    -- Bloated Vyapar internal tables that importer MUST ignore
    CREATE TABLE change_log_seq (id INTEGER PRIMARY KEY, info TEXT);
    INSERT INTO change_log_seq VALUES (1, 'noisy-trigger-log');
    CREATE TABLE urp_activity (id INTEGER PRIMARY KEY, info TEXT);
    INSERT INTO urp_activity VALUES (1, 'noisy-activity-log');
    CREATE TABLE audit_trails (id INTEGER PRIMARY KEY, info TEXT);
    INSERT INTO audit_trails VALUES (1, 'noisy-audit-log');
  `);
  db.close();
}

test('Vyapar v112 forensic parity: txn_payment_mapping, txn_current_balance, txn_payment_status, item-wise GST, NULL FKs & .vyb (1).zip', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-vyp-v112-'));
  const srcSqlite = path.join(tmpDir, 'source.vyp');
  const zipPath = path.join(tmpDir, '30-12-2026_BAGI_GENERAL_STORES_VypBackup.vyb (1).zip');
  const targetDbPath = path.join(tmpDir, 'target.sqlite');

  let targetConn = null;
  try {
    buildMiniatureVyaparV112Db(srcSqlite);
    const zipBuf = createZipWithSingleEntry('BAGI_t_2026.vyp', fs.readFileSync(srcSqlite));
    fs.writeFileSync(zipPath, zipBuf);

    targetConn = await SQLiteConnection.open(targetDbPath);
    new MigrationRunner(targetConn).runMigrations();

    const res = await VypMigrationService.migrateVypDatabase(
      {
        vypFilePath: zipPath,
        targetCompanyName: 'BAGI GENERAL STORES',
        conflictMode: 'clean_company',
        historicalMode: 'full_history',
      },
      undefined,
      targetConn
    );
    assert.equal(res.success, true, `Import failed: ${res.error || 'unknown'}`);

    // 1. Payment Mode Parity: Txn #1 (NULL txn_payment_type_id) MUST map to YES BANK C A (not Cash id=1)
    const txn1 = targetConn.prepare('SELECT txn_payment_type_id, bank_account_id, txn_tax_amount, txn_cgst_amount, txn_sgst_amount FROM kb_transactions WHERE txn_id = 1').get();
    assert.ok(txn1.bank_account_id > 1, `Txn #1 must map to YES BANK C A (>1), got bank_account_id=${txn1.bank_account_id}`);
    assert.equal(txn1.txn_payment_type_id, 3, 'Txn #1 must have Bank Transfer payment mode (3)');

    // 2. Item-wise GST header rollup: 9.52 + 15.25 + 40.00 + 0 = 64.77 (even though source header was 0!)
    assert.equal(Number(txn1.txn_tax_amount.toFixed(2)), 64.77, `Expected rolled-up header GST 64.77, got ${txn1.txn_tax_amount}`);
    assert.ok(txn1.txn_cgst_amount > 0 && txn1.txn_sgst_amount > 0, 'Intra-state CGST/SGST rollup must be populated');

    // 3. 39.1.0 NULL line-item FKs: all 4 lines imported cleanly with zero dropped rows
    const liCount = targetConn.prepare('SELECT COUNT(*) AS c FROM kb_lineitems WHERE lineitem_txn_id = 1').get().c;
    assert.equal(liCount, 4, 'All 4 line items (including NULL tax/unit/ist FKs) must be imported');

    // 4. Settled Purchase Bill ₹14,399 (origCash=0, original txn_balance_amount=14399, txn_current_balance=0)
    // CRITICAL: txn_cash_amount MUST stay 0 so linked Payment-Out #3 never double-counts Cash/Bank!
    const purPaid = targetConn.prepare('SELECT txn_total_amount, txn_balance_amount, txn_cash_amount, txn_status FROM kb_transactions WHERE txn_id = 2').get();
    assert.equal(purPaid.txn_total_amount, 14399, 'Settled purchase total must stay 14399');
    assert.equal(purPaid.txn_balance_amount, 0, 'Settled purchase balance due must be 0 (from txn_current_balance)');
    assert.equal(purPaid.txn_cash_amount, 0, 'Settled credit purchase MUST keep orig txn_cash_amount = 0 (no double-counting)');
    assert.equal(purPaid.txn_status, 3, 'Settled purchase status must be Paid (3)');

    // Verify Purchase KPI derives paid = MAX(cash, total - balance) = 14399 + 150 = 14549
    const purStats = new PurchaseRepository(targetConn).getPurchaseSummaryStats();
    assert.equal(purStats.totalPaidAmount, 14549, `Purchase summary totalPaidAmount must be 14549, got ${purStats.totalPaidAmount}`);
    assert.equal(purStats.totalBalanceDue, 37394, `Purchase summary totalBalanceDue must be 37394, got ${purStats.totalBalanceDue}`);

    // Verify Sales KPI derives received = MAX(cash, total - balance) = 1000 (INV-101) + 10000 (INV-102) = 11000
    const saleSettled = targetConn.prepare('SELECT txn_total_amount, txn_balance_amount, txn_cash_amount, txn_status FROM kb_transactions WHERE txn_id = 5').get();
    assert.equal(saleSettled.txn_cash_amount, 0, 'Settled credit sale MUST keep orig txn_cash_amount = 0 (no double-counting)');
    assert.equal(saleSettled.txn_balance_amount, 0, 'Settled credit sale balance due must be 0');
    assert.equal(saleSettled.txn_status, 3, 'Settled credit sale status must be Paid (3)');
    const salesStats = new SalesRepository(targetConn).getSalesSummaryStats();
    assert.equal(salesStats.totalReceivedAmount, 11000, `Sales summary totalReceivedAmount must be 11000, got ${salesStats.totalReceivedAmount}`);
    assert.equal(salesStats.totalBalanceDue, 0, `Sales summary totalBalanceDue must be 0, got ${salesStats.totalBalanceDue}`);

    // Verify Bank statement for YES BANK C A deducts ONLY 14399 (NOT 28798) and deposits ONLY 11000 (NOT 21000)!
    const yesBankAcc = targetConn.prepare("SELECT account_id FROM kb_bank_accounts WHERE account_display_name = 'YES BANK C A'").get();
    const stmt = new BankingRepository(targetConn).getAccountStatement(yesBankAcc.account_id, {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      limit: 100,
      offset: 0,
    });
    assert.equal(stmt.totalWithdrawals, 14399, `Bank withdrawals must be EXACTLY 14399 (no double-count), got ${stmt.totalWithdrawals}`);
    assert.equal(stmt.totalDeposits, 11000, `Bank deposits must be EXACTLY 11000 (no double-count), got ${stmt.totalDeposits}`);

    // Verify Party #2 (Suresh Customer) closing balance is 0 (NOT -10000 overpaid!)
    const custStmt = new ReportsRepository(targetConn).getPartyStatement(2);
    assert.equal(custStmt.closing_balance, 0, `Customer closing_balance must be EXACTLY 0 (no double-credit), got ${custStmt.closing_balance}`);

    // 5. Partial Purchase Bill ₹37,544 (cash=150, current_balance=37394, status=2)
    const purPartial = targetConn.prepare('SELECT txn_total_amount, txn_balance_amount, txn_cash_amount, txn_status FROM kb_transactions WHERE txn_id = 4').get();
    assert.equal(purPartial.txn_total_amount, 37544, 'Partial purchase total must be 37544');
    assert.equal(purPartial.txn_balance_amount, 37394, 'Partial purchase remaining due must be 37394');
    assert.equal(purPartial.txn_cash_amount, 150, 'Partial purchase paid must be 150');
    assert.equal(purPartial.txn_status, 2, 'Partial purchase status must be Partial (2)');

    // 6. kb_address enrichment for blank kb_names.address
    const supplier = targetConn.prepare('SELECT address, pincode FROM kb_names WHERE name_id = 1').get();
    assert.ok(String(supplier.address || '').includes('APMC Yard Shop 12'), `Expected kb_address enrichment, got: ${supplier.address}`);
    assert.equal(supplier.pincode, '580020', 'Expected pincode enriched from kb_address');

    // 7. Fresh 0-company login-screen IPC guard check
    assert.equal(isWorkspaceGuardedChannel('migration:inspectVyp'), false, 'migration:inspectVyp must be allowed with 0 companies');
    assert.equal(isWorkspaceGuardedChannel('migration:openFileDialog'), false, 'migration:openFileDialog must be allowed with 0 companies');

    // 8. P0 #1: Vyapar Purchase txn_itc_applicable = 0 (or NULL) MUST import as Eligible ITC (1)
    const purItc = targetConn.prepare('SELECT txn_id, txn_itc_applicable FROM kb_transactions WHERE txn_type = 2 ORDER BY txn_id').all();
    assert.ok(purItc.length >= 2, 'Expected imported purchase bills');
    for (const p of purItc) {
      assert.equal(p.txn_itc_applicable, 1, `Purchase txn ${p.txn_id} must import with txn_itc_applicable=1 (Eligible), got ${p.txn_itc_applicable}`);
    }

    // 9. P0 #2: kb_item_units collision — source unit_id=22 'Pcs.' must NEVER resolve to BGS pre-seeded unit_id=22 'Hur'
    const li1Unit = targetConn
      .prepare('SELECT u.unit_id, u.unit_name, u.unit_short_name FROM kb_lineitems l JOIN kb_item_units u ON u.unit_id = l.lineitem_unit_id WHERE l.lineitem_id = 1')
      .get();
    assert.ok(li1Unit, 'Line item 1 unit must exist');
    assert.notEqual(String(li1Unit.unit_short_name).toLowerCase(), 'hur', `Line item 1 unit must NOT collide with Hur! Got ${JSON.stringify(li1Unit)}`);
    assert.ok(String(li1Unit.unit_short_name).toLowerCase().startsWith('pcs'), `Line item 1 unit must resolve to Pcs/Pcs., got ${JSON.stringify(li1Unit)}`);

    // 10. P1 #1: PRAGMA foreign_key_check MUST return 0 violations
    const fkViolations = targetConn.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fkViolations.length, 0, `Expected 0 foreign_key_check violations, got ${fkViolations.length}: ${JSON.stringify(fkViolations.slice(0, 3))}`);

    // 11. P1 #3: Vyapar CASH payment type must merge into canonical Cash-in-Hand (account_id=1) with opening balance 5000 (no duplicate Cash account)
    const cashAccs = targetConn.prepare('SELECT account_id, account_display_name, opening_balance FROM kb_bank_accounts WHERE account_type = 2').all();
    assert.equal(cashAccs.length, 1, `Expected single canonical Cash account, got ${JSON.stringify(cashAccs)}`);
    assert.equal(cashAccs[0].account_id, 1, 'Canonical Cash account must be account_id=1');
    assert.equal(cashAccs[0].opening_balance, 5000, `Canonical Cash opening_balance must be 5000, got ${cashAccs[0].opening_balance}`);

    // 12. Case A: kb_firms.firm_email persists into target kb_firms, kb_settings & CompanyRepository.getProfile()
    const profileA = new CompanyRepository(targetConn).getProfile();
    assert.equal(profileA.firm_email, 'dhanubagidhanu@gmail.com', 'Case A: imported kb_firms.firm_email must match source');
    const settingEmailA = targetConn.prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_email'").get();
    assert.equal(settingEmailA?.setting_value, 'dhanubagidhanu@gmail.com', 'Case A: company_email setting must sync on import');

    console.log('[VypV112Parity] ALL 12 forensic assertions PASSED (zero double-counting, ITC=1, unit Pcs!=Hur, FK=0, canonical Cash=5000, firm_email, GST rollup, NULL FKs, kb_address, 0-company guard)!');
  } finally {
    await closeActiveDatabaseAsync();
    if (targetConn) targetConn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(targetDbPath), false, 'Temp DB must delete cleanly with zero Windows EBUSY lock');
  }
});

test('Vyapar v112 firm_email fallback: blank kb_firms.firm_email falls back to kb_settings[VYAPAR.EMAILID]', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-vyp-email-fb-'));
  const srcSqlite = path.join(tmpDir, 'source.vyp');
  const targetDbPath = path.join(tmpDir, 'target.sqlite');
  let targetConn = null;
  try {
    buildMiniatureVyaparV112Db(srcSqlite, {
      firmEmail: '',
      vyaparEmailSetting: 'fallback@gmail.com',
    });
    targetConn = await SQLiteConnection.open(targetDbPath);
    new MigrationRunner(targetConn).runMigrations();
    const res = await VypMigrationService.migrateVypDatabase(
      {
        vypFilePath: srcSqlite,
        targetCompanyName: 'BAGI GENERAL STORES',
        conflictMode: 'clean_company',
        historicalMode: 'full_history',
      },
      undefined,
      targetConn
    );
    assert.equal(res.success, true, `Fallback migration failed: ${res.error}`);
    const profileB = new CompanyRepository(targetConn).getProfile();
    assert.equal(profileB.firm_email, 'fallback@gmail.com', 'Case B: blank firm_email must fall back to VYAPAR.EMAILID');
    const settingEmailB = targetConn.prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_email'").get();
    assert.equal(settingEmailB?.setting_value, 'fallback@gmail.com', 'Case B: company_email setting must sync VYAPAR.EMAILID fallback');
  } finally {
    await closeActiveDatabaseAsync();
    if (targetConn) targetConn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
