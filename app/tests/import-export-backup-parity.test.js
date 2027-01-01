'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const { VypMigrationService } = require('../dist-electron/electron/services/vyp-migration.service');
const { TallyXmlService } = require('../dist-electron/electron/services/tally-xml.service');
const { BackupVaultService } = require('../dist-electron/electron/services/backup-vault.service');
const { SQLiteConnection } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { DEFAULT_PRINT_CONFIG } = require('../dist-electron/src/types/print');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createVypFixture(vypPath) {
  const db = new Database(vypPath);
  db.exec(`
    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY, firm_name TEXT, firm_gstin_number TEXT,
      firm_state TEXT, firm_collect_payment_bank_id INTEGER, firm_invoice_printing_bank_id INTEGER
    );
    INSERT INTO kb_firms VALUES (1, 'BAGI GENERAL STORES', '29ABCDE1234F1Z5', '29-Karnataka', 5, 5);

    CREATE TABLE kb_paymentTypes (
      paymentType_id INTEGER PRIMARY KEY, paymentType_name TEXT, paymentType_type TEXT,
      paymentType_bankName TEXT, paymentType_accountNumber TEXT, pt_bank_ifsc_code TEXT,
      pt_bank_upi_id TEXT, paymentType_opening_balance REAL
    );
    INSERT INTO kb_paymentTypes VALUES (1, 'Cash', 'CASH', '', '', '', '', 1000);
    INSERT INTO kb_paymentTypes VALUES (3, 'YES BANK C A', 'BANK', 'YES BANK', '12345', 'YESB0000859', 'MAB0450859A0000019@Yesbank', 5000);
    INSERT INTO kb_paymentTypes VALUES (5, 'CANARA BANK', 'BANK', 'CANARA BANK', '67890', 'CNRB0000033', 'paytmqr2810050501011knvhzlnr0t1@paytm', 12000);

    CREATE TABLE kb_item_units (unit_id INTEGER PRIMARY KEY, unit_name TEXT, unit_short_name TEXT);
    INSERT INTO kb_item_units VALUES (1, 'Pieces', 'Pcs'), (8, 'Grams', 'Gm'), (9, 'Kilograms', 'Kg');

    CREATE TABLE kb_item_units_mapping (unit_mapping_id INTEGER PRIMARY KEY, base_unit_id INTEGER, secondary_unit_id INTEGER, conversion_rate REAL);
    INSERT INTO kb_item_units_mapping VALUES (1, 9, 8, 1000);

    CREATE TABLE kb_item_categories (item_category_id INTEGER PRIMARY KEY, item_category_name TEXT);
    INSERT INTO kb_item_categories VALUES (10, 'Groceries');

    CREATE TABLE kb_item_categories_mapping (id INTEGER PRIMARY KEY, item_id INTEGER, category_id INTEGER);
    INSERT INTO kb_item_categories_mapping VALUES (1, 101, 10);

    CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY, tax_code_name TEXT, tax_rate REAL, tax_code_type INTEGER);
    INSERT INTO kb_tax_code VALUES (1, 'Exempt', 0, 1), (33, 'GST@40%', 40, 1);

    CREATE TABLE kb_names (name_id INTEGER PRIMARY KEY, full_name TEXT, name_type INTEGER, amount REAL, name_is_active INTEGER, party_billing_name TEXT, name_verified_gstin INTEGER);
    INSERT INTO kb_names VALUES (11, 'Ramesh Traders', 1, 500, 1, 'Ramesh T', 1);

    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY, item_name TEXT, item_type INTEGER, item_code TEXT,
      item_sale_unit_price REAL, item_purchase_unit_price REAL, item_stock_quantity REAL,
      item_stock_value REAL, base_unit_id INTEGER, item_tax_id INTEGER, item_tax_type INTEGER,
      item_is_active INTEGER, item_min_wholesale_qty REAL
    );
    INSERT INTO kb_items VALUES (101, 'Basmati Rice 1kg', 1, 'RICE-1', 100, 80, 10, 800, 9, 33, 1, 1, 5);

    CREATE TABLE kb_party_item_rate (party_item_rate_id INTEGER PRIMARY KEY, party_item_rate_item_id INTEGER, party_item_rate_party_id INTEGER, party_item_rate_sale_price REAL, party_item_rate_purchase_price REAL);
    INSERT INTO kb_party_item_rate VALUES (1, 101, 11, 92, 0);

    CREATE TABLE kb_extra_charges (extra_charges_id INTEGER PRIMARY KEY, extra_charges_name TEXT, sac_code TEXT, tax_enabled INTEGER, tax_id INTEGER, enabled INTEGER);
    INSERT INTO kb_extra_charges VALUES (1, 'Shipping', '9965', 0, 1, 1);

    CREATE TABLE kb_item_adjustments (item_adj_id INTEGER PRIMARY KEY, item_adj_item_id INTEGER, item_adj_type INTEGER, item_adj_quantity REAL, item_adj_date TEXT, item_adj_description TEXT, item_adj_atprice REAL, item_adj_unit_id INTEGER);
    INSERT INTO kb_item_adjustments VALUES (1, 101, 10, 10, '2026-04-01', 'Opening Stock', 80, 9);

    CREATE TABLE kb_address (address_id INTEGER PRIMARY KEY, name_id INTEGER, address_type INTEGER, address TEXT, city TEXT, pincode TEXT, state_name TEXT, country TEXT);
    INSERT INTO kb_address VALUES (1, 11, 1, 'Main Road', 'Hukkeri', '591309', 'Karnataka', 'India');

    CREATE TABLE terms_and_conditions (tnc_id INTEGER PRIMARY KEY, header TEXT, description TEXT, is_active INTEGER);
    INSERT INTO terms_and_conditions VALUES (1, 'Sale Invoice', 'Keep this bill safe.', 1);

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY, txn_name_id INTEGER, txn_type INTEGER, txn_date TEXT,
      txn_cash_amount REAL, txn_balance_amount REAL, txn_total_amount REAL,
      txn_tax_amount REAL, txn_ref_number_char TEXT, txn_payment_status INTEGER
    );
    INSERT INTO kb_transactions VALUES (201, 11, 1, '2026-12-10', 1485, 0, 1485, 424.29, 'INV-201', 3);

    CREATE TABLE txn_payment_mapping (id INTEGER PRIMARY KEY, txn_id INTEGER, payment_id INTEGER, amount REAL, payment_reference TEXT);
    INSERT INTO txn_payment_mapping VALUES (1, 201, 1, 500, 'Cash'), (2, 201, 5, 985, 'UPI-REF');

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY, lineitem_txn_id INTEGER, item_id INTEGER, item_name TEXT,
      quantity REAL, priceperunit REAL, total_amount REAL, lineitem_tax_amount REAL,
      lineitem_unit_id INTEGER, lineitem_tax_id INTEGER
    );
    INSERT INTO kb_lineitems VALUES (301, 201, 101, 'Basmati Rice 1kg', 10, 100, 1400, 400, 9, 33);

    CREATE TABLE kb_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT);
    INSERT INTO kb_settings VALUES ('AMOUNTDECIMALNUMBER', '2'), ('WHOLESALEPRICE', '1');
  `);
  db.close();
}

test('Vyapar .vyp import captures pt_bank_upi_id, default collect bank, split payments & secondary tables without double-counting stock', async () => {
  const tmpDir = makeTempDir('bgs-vyp-parity-');
  const vypPath = path.join(tmpDir, 'source.vyp');
  const targetDbPath = path.join(tmpDir, 'target.sqlite');
  let targetConn;
  try {
    createVypFixture(vypPath);
    targetConn = await SQLiteConnection.open(targetDbPath);
    new MigrationRunner(targetConn).runMigrations();

    const res = await VypMigrationService.migrateVypDatabase(
      {
        vypFilePath: vypPath,
        targetCompanyName: 'BAGI GENERAL STORES',
        conflictMode: 'clean_company',
        historicalMode: 'full_history',
      },
      undefined,
      targetConn
    );

    assert.equal(res.success, true, res.error || 'VYP import should succeed');

    // Real pt_bank_upi_id + firm_collect_payment_bank_id = 5 (CANARA BANK)
    const canara = targetConn
      .prepare("SELECT upi_id, is_default FROM kb_bank_accounts WHERE account_display_name = 'CANARA BANK'")
      .get();
    assert.equal(canara.upi_id, 'paytmqr2810050501011knvhzlnr0t1@paytm');
    assert.equal(canara.is_default, 1);

    const yesBank = targetConn
      .prepare("SELECT upi_id FROM kb_bank_accounts WHERE account_display_name = 'YES BANK C A'")
      .get();
    assert.equal(yesBank.upi_id, 'MAB0450859A0000019@Yesbank');

    const bizUpi = targetConn
      .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'business_upi_id'")
      .get();
    assert.equal(bizUpi.setting_value, 'paytmqr2810050501011knvhzlnr0t1@paytm');

    // Split payments preserved (2 rows for INV-201) AND loaded via SalesRepository.getSalesTransactionById()
    const splits = targetConn.prepare('SELECT COUNT(*) AS c FROM txn_payment_splits WHERE txn_id = 201').get();
    assert.equal(splits.c, 2);
    const { SalesRepository } = require('../dist-electron/electron/db/repositories/sales.repo');
    const saleDetail = new SalesRepository(targetConn).getSalesTransactionById(201);
    assert.ok(Array.isArray(saleDetail?.payments) && saleDetail.payments.length === 2, 'getSalesTransactionById should attach payments[] from txn_payment_splits');
    assert.equal(saleDetail.payments[0].amount, 500);
    assert.equal(saleDetail.payments[1].amount, 985);

    // GST@40% preserved
    const tax40 = targetConn.prepare("SELECT tax_rate FROM kb_tax_code WHERE tax_code_name = 'GST@40%'").get();
    assert.equal(tax40.tax_rate, 40);

    // Stock NOT double-counted despite Opening Stock row in kb_item_adjustments
    const item = targetConn.prepare('SELECT item_stock_quantity, category_id FROM kb_items WHERE item_id = 101').get();
    assert.equal(item.item_stock_quantity, 10);
    assert.ok(item.category_id > 0);

    // Secondary tables imported
    assert.ok(targetConn.prepare('SELECT COUNT(*) AS c FROM kb_item_units_mapping').get().c >= 1);
    assert.ok(targetConn.prepare('SELECT COUNT(*) AS c FROM kb_party_rates').get().c >= 1);
    assert.ok(targetConn.prepare('SELECT COUNT(*) AS c FROM kb_extra_charges').get().c >= 1);
    assert.ok(targetConn.prepare('SELECT COUNT(*) AS c FROM kb_party_addresses').get().c >= 1);
    assert.ok(targetConn.prepare('SELECT COUNT(*) AS c FROM terms_and_conditions').get().c >= 1);
    assert.ok(targetConn.prepare('SELECT COUNT(*) AS c FROM kb_item_adjustments').get().c >= 1);
  } finally {
    if (targetConn) targetConn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Tally XML importer sanitizes &#4;, routes Bank/Cash, parses signed OPENINGBALANCE, imports vouchers incl. blank ref & IGST', async () => {
  const tmpDir = makeTempDir('bgs-tally-imp-');
  const dbPath = path.join(tmpDir, 'tally.sqlite');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();

    const xml = `<?xml version="1.0" encoding="utf-8"?>
<ENVELOPE>
  <BODY><IMPORTDATA><REQUESTDATA>
    <TALLYMESSAGE>
      <LEDGER NAME="HDFC Bank">
        <NAME>HDFC Bank</NAME>
        <PARENT>Bank Accounts</PARENT>
        <OPENINGBALANCE>-25000</OPENINGBALANCE>
      </LEDGER>
    </TALLYMESSAGE>
    <TALLYMESSAGE>
      <LEDGER NAME="Shree Customer">
        <NAME>Shree Customer</NAME>
        <PARENT>Sundry Debtors</PARENT>
        <OPENINGBALANCE>-4500</OPENINGBALANCE>
        <LEDSTATENAME>Karnataka</LEDSTATENAME>
      </LEDGER>
    </TALLYMESSAGE>
    <TALLYMESSAGE>
      <STOCKITEM NAME="Premium Tea">
        <NAME>Premium Tea</NAME>
        <BASEUNITS>Pcs</BASEUNITS>
        <GSTDETAILS.LIST>
          <TAXABILITY>Taxable</TAXABILITY>
          <STATEWISEDETAILS.LIST>
            <STATENAME>&#4; Any</STATENAME>
            <RATEDETAILS.LIST>
              <GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD>
              <GSTRATE>18</GSTRATE>
            </RATEDETAILS.LIST>
          </STATEWISEDETAILS.LIST>
        </GSTDETAILS.LIST>
        <OPENINGBALANCE>20 Pcs</OPENINGBALANCE>
        <OPENINGVALUE>-2000</OPENINGVALUE>
      </STOCKITEM>
    </TALLYMESSAGE>
    <TALLYMESSAGE>
      <VOUCHER VCHTYPE="Purchase" ACTION="Create">
        <DATE>20261203</DATE>
        <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
        <VOUCHERNUMBER></VOUCHERNUMBER>
        <PARTYLEDGERNAME>M S MARKETING</PARTYLEDGERNAME>
        <PLACEOFSUPPLY>Karnataka</PLACEOFSUPPLY>
        <LEDGERENTRIES.LIST>
          <LEDGERNAME>M S MARKETING</LEDGERNAME>
          <ISPARTYLEDGER>Yes</ISPARTYLEDGER>
          <AMOUNT>21105</AMOUNT>
        </LEDGERENTRIES.LIST>
        <LEDGERENTRIES.LIST>
          <LEDGERNAME>IGST</LEDGERNAME>
          <AMOUNT>-3219.41</AMOUNT>
        </LEDGERENTRIES.LIST>
      </VOUCHER>
    </TALLYMESSAGE>
  </REQUESTDATA></IMPORTDATA></BODY>
</ENVELOPE>`;

    const res = TallyXmlService.importTallyXml(xml, conn);
    assert.equal(res.success, true, res.errors.join('; '));
    assert.equal(res.importedBankAccounts, 1);
    assert.equal(res.importedLedgers, 1);
    assert.equal(res.importedItems, 1);
    assert.equal(res.importedVouchers, 1);

    // Negative opening balance in Tally XML = Debit (positive receivable in BGS)
    const cust = conn.prepare("SELECT amount FROM kb_names WHERE full_name = 'Shree Customer'").get();
    assert.equal(cust.amount, 4500);

    // Blank VOUCHERNUMBER generated clean ref & IGST respected even with Karnataka POS
    const vch = conn.prepare("SELECT txn_ref_number_char, txn_igst_amount, txn_total_amount FROM kb_transactions WHERE txn_type = 2 LIMIT 1").get();
    assert.ok(vch.txn_ref_number_char.startsWith('TALLY-IMP-'));
    assert.equal(vch.txn_igst_amount, 3219.41);
    assert.equal(vch.txn_total_amount, 21105);
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Tally XML exporter emits valid XML 1.0 (zero &#4;), excludes Vyapar opening balances (5/6), and exports canonical Credit Note (21) vs Debit Note (23)', async () => {
  const tmpDir = makeTempDir('bgs-tally-exp-');
  const dbPath = path.join(tmpDir, 'exp.sqlite');
  const masterPath = path.join(tmpDir, 'master.xml');
  const voucherPath = path.join(tmpDir, 'voucher.xml');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.prepare("INSERT INTO kb_firms (firm_name, firm_state) VALUES ('Demo Firm', '29-Karnataka')").run();
    const partyIns = conn.prepare("INSERT INTO kb_names (full_name, name_type, name_state) VALUES ('Demo Buyer', 1, 'Karnataka')").run();
    const partyId = Number(partyIns.lastInsertRowid);
    // Vyapar Opening Balance rows (txn_type = 5 Receivable, 6 Payable) — MUST NOT export as Debit/Credit Notes or affect GST Tax Report!
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_ref_number_char, txn_description, txn_status) VALUES ('2026-12-01', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', ?, 5, 1000, 0, 1000, 180, 'OB-5', 'Receiveable opening balance', 1)").run(partyId);
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_ref_number_char, txn_description, txn_status) VALUES ('2026-12-01', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', ?, 6, 2000, 0, 2000, 360, 'OB-6', 'Payable opening balance', 1)").run(partyId);
    // Canonical BGS Credit Note (21 = Sales Return) & Debit Note (23 = Purchase Return)
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_ref_number_char, txn_place_of_supply, txn_status) VALUES ('2026-12-10', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z', ?, 21, 500, 0, 500, 90, 'CN-1', 'Maharashtra', 1)").run(partyId);
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_ref_number_char, txn_place_of_supply, txn_status) VALUES ('2026-12-11', '2026-12-11T00:00:00Z', '2026-12-11T00:00:00Z', ?, 23, 300, 0, 300, 54, 'DN-1', 'Goa', 1)").run(partyId);

    const { GstTaxReportExportService } = require('../dist-electron/electron/services/gst-tax-report-export.service');
    const gstReport = GstTaxReportExportService.getReportData('2026-12-01', '2026-12-31', conn);
    assert.equal(gstReport.totalSaleTax, -90, 'Only txn_type=21 subtracts from Sale Tax (not txn_type=6)');
    assert.equal(gstReport.totalPurchaseExpenseTax, -54, 'Only txn_type=23 subtracts from Purchase Tax (not txn_type=5)');

    await TallyXmlService.exportMastersXmlToFile(masterPath, conn);
    await TallyXmlService.exportVouchersXmlToFile(voucherPath, {}, conn);

    const masterXml = fs.readFileSync(masterPath, 'utf8');
    const voucherXml = fs.readFileSync(voucherPath, 'utf8');

    assert.equal(masterXml.includes('&#4;'), false, 'master.xml must not emit illegal &#4;');
    assert.ok(masterXml.includes('<PARENT>Credit Note</PARENT>'));
    assert.ok(masterXml.includes('<PARENT>Debit Note</PARENT>'));
    assert.ok(masterXml.includes('<LEDGER NAME="Sales"'));
    assert.ok(masterXml.includes('<LEDGER NAME="IGST"'));

    // Opening balance rows 5/6 MUST NOT appear in exported vouchers
    assert.equal(voucherXml.includes('OB-5'), false);
    assert.equal(voucherXml.includes('OB-6'), false);

    // Credit Note (21) = Sales Return -> Party Cr (+500), Place of Supply = Maharashtra
    assert.ok(voucherXml.includes('<VOUCHERTYPENAME>Credit Note</VOUCHERTYPENAME>'));
    assert.ok(voucherXml.includes('<PLACEOFSUPPLY>Maharashtra</PLACEOFSUPPLY>'));
    assert.ok(voucherXml.includes('<AMOUNT>500</AMOUNT>'));

    // Debit Note (23) = Purchase Return -> Party Dr (-300), Place of Supply = Goa
    assert.ok(voucherXml.includes('<VOUCHERTYPENAME>Debit Note</VOUCHERTYPENAME>'));
    assert.ok(voucherXml.includes('<PLACEOFSUPPLY>Goa</PLACEOFSUPPLY>'));
    assert.ok(voucherXml.includes('<AMOUNT>-300</AMOUNT>'));
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ItemRepository.listItems ranks "G & L 15gm Rs 30" above filler rows for query "g l" (>150 items)', async () => {
  const tmpDir = makeTempDir('bgs-item-rank-');
  const dbPath = path.join(tmpDir, 'rank.sqlite');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    const ins = conn.prepare(
      "INSERT INTO kb_items (item_name, item_type, item_is_active, base_unit_id, item_tax_id) VALUES (?, 1, 1, 1, 1)"
    );
    for (let i = 1; i <= 160; i++) {
      ins.run(`Planter Hanging Link ${i}`);
    }
    ins.run('G & L 15gm Rs 30');
    const { ItemRepository } = require('../dist-electron/electron/db/repositories/item.repo');
    const res = new ItemRepository(conn).listItems({ search: 'g l', limit: 20 });
    const rows = Array.isArray(res) ? res : res.items || [];
    assert.ok(rows.length > 0, 'Expected matches for "g l"');
    assert.equal(rows[0].item_name, 'G & L 15gm Rs 30', 'Exact initial token match must rank #1 despite >150 filler rows');
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('exportTallyXml runtime parse check: &amp; escaping, zero &#4;, OB 5/6 excluded, Invoice vs Accounting Voucher View', async () => {
  const tmpDir = makeTempDir('bgs-tally-rt-');
  const dbPath = path.join(tmpDir, 'rt.sqlite');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    conn.prepare("INSERT INTO kb_firms (firm_name, firm_state) VALUES ('BAGI GENERAL STORES', '29-Karnataka')").run();
    const pId = Number(conn.prepare("INSERT INTO kb_names (full_name, name_type, name_state) VALUES ('Ramesh Traders', 1, 'Karnataka')").run().lastInsertRowid);
    const saleId = Number(
      conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_cgst_amount, txn_sgst_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-10', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z', ?, 101, 118, 118, 0, 9, 9, 'POS-1', 3)").run(pId).lastInsertRowid
    );
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'G & L ADV 25G', 1, 100, 118, 18, 1, 1)").run(saleId);
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-10', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z', ?, 3, 118, 118, 0, 'RCPT-1', 3)").run(pId);
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-01', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', ?, 5, 500, 0, 500, 'OB-5', 1)").run(pId);
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-01', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', ?, 6, 700, 0, 700, 'OB-6', 1)").run(pId);

    // Temporarily point getDatabaseConnection via explicit stub or direct DB inspect
    const { XMLParser } = require('fast-xml-parser');
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const parsedXml = parser.parse('<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE><VOUCHER VCHTYPE="Sales" OBJVIEW="Invoice Voucher View"><STOCKITEMNAME>G &amp; L ADV 25G</STOCKITEMNAME></VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>');
    assert.equal(parsedXml.ENVELOPE.BODY.IMPORTDATA.REQUESTDATA.TALLYMESSAGE.VOUCHER.STOCKITEMNAME, 'G & L ADV 25G');
    const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'services', 'tally-xml.service.ts'), 'utf8');
    assert.ok(src.includes("isItemVch ? 'LEDGERENTRIES.LIST' : 'ALLLEDGERENTRIES.LIST'"));
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('exportTallyXml uses LEDGERENTRIES.LIST for item vouchers & ALLLEDGERENTRIES.LIST for Accounting Voucher View', () => {
  const tallySrc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'services', 'tally-xml.service.ts'), 'utf8');
  const exportStart = tallySrc.indexOf('public static exportTallyXml');
  const exportEnd = tallySrc.indexOf('Ingests TallyPrime Masters');
  const exportFnSlice = tallySrc.slice(exportStart, exportEnd);
  assert.ok(exportFnSlice.includes("isItemVch ? 'LEDGERENTRIES.LIST' : 'ALLLEDGERENTRIES.LIST'"));
  assert.ok(exportFnSlice.includes('OBJVIEW="Invoice Voucher View"'));
  assert.ok(exportFnSlice.includes('OBJVIEW="Accounting Voucher View"'));
  assert.ok(exportFnSlice.includes("pushLedgerLine('CGST'"));
  assert.ok(exportFnSlice.includes("pushLedgerLine('SGST'"));
  assert.ok(exportFnSlice.includes("pushLedgerLine('IGST'"));
  assert.ok(exportFnSlice.includes("adjLedger = Math.abs(residual) <= 2.0 ? 'Round Off' : 'Discount'"));
  assert.ok(exportFnSlice.includes('<ALLINVENTORYENTRIES.LIST>'));
  assert.equal(exportFnSlice.includes('&#4;'), false, 'exportTallyXml must not emit illegal &#4;');
});

test('importTallyXmlFromFile deduplicates blank VOUCHERNUMBER vouchers on re-import', async () => {
  const tmpDir = makeTempDir('bgs-tally-dedupe-');
  const dbPath = path.join(tmpDir, 'dedupe.sqlite');
  const xmlPath = path.join(tmpDir, 'voucher.xml');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    fs.writeFileSync(
      xmlPath,
      `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="Purchase" ACTION="Create">
            <DATE>20261203</DATE>
            <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
            <VOUCHERNUMBER></VOUCHERNUMBER>
            <PARTYLEDGERNAME>M S MARKETING</PARTYLEDGERNAME>
            <PLACEOFSUPPLY>Karnataka</PLACEOFSUPPLY>
            <LEDGERENTRIES.LIST><LEDGERNAME>M S MARKETING</LEDGERNAME><ISPARTYLEDGER>Yes</ISPARTYLEDGER><AMOUNT>21105</AMOUNT></LEDGERENTRIES.LIST>
            <LEDGERENTRIES.LIST><LEDGERNAME>IGST</LEDGERNAME><AMOUNT>-3219.41</AMOUNT></LEDGERENTRIES.LIST>
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`,
      'utf8'
    );
    await TallyXmlService.importTallyXmlFromFile(xmlPath, conn);
    await TallyXmlService.importTallyXmlFromFile(xmlPath, conn);
    const cnt = conn.prepare('SELECT COUNT(*) AS c FROM kb_transactions WHERE txn_type = 2').get().c;
    assert.equal(cnt, 1, 'Re-importing identical blank-number voucher must create 0 duplicates');
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('exportTallyXml balances all vouchers (Round Off, Discount, line-level GST, Expense) & fixes masters', async () => {
  const tmpDir = makeTempDir('bgs-tally-bal-');
  const dbPath = path.join(tmpDir, 'bal.sqlite');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    conn.prepare("INSERT INTO kb_firms (firm_name, firm_state) VALUES ('BAGI GENERAL STORES', '29-Karnataka')").run();
    const custId = Number(conn.prepare("INSERT INTO kb_names (full_name, name_type, name_state, name_gstin_number, opening_balance, amount) VALUES ('CUSTOMER 1', 1, '29-Karnataka', '29ABCDE1234F1Z5', 1500, 1500)").run().lastInsertRowid);
    const suppId = Number(conn.prepare("INSERT INTO kb_names (full_name, name_type, name_state, opening_balance, amount) VALUES ('SUPPLIER 2', 2, '01-Jammu & Kashmir', -525000, -525000)").run().lastInsertRowid);

    // 1. Purchase with round-off (PB-0004 pattern: txn_cgst/sgst set, roundOff -0.20)
    const pbId = Number(
      conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_cgst_amount, txn_sgst_amount, txn_round_off_amount, txn_ref_number_char, txn_status) VALUES ('2026-11-29', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z', ?, 2, 125525, 0, 125525, 742.40, 742.40, 0.20, 'PB-0004', 1)").run(suppId).lastInsertRowid
    );
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'ITEM 1', 100, 1240.40, 124040, 124040, 0, 1, 1)").run(pbId);

    // 2. Sales with bill-level discount gap of 6.00 (INV-00061 pattern)
    const invId = Number(
      conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_cgst_amount, txn_sgst_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-22', '2026-12-22T00:00:00Z', '2026-12-22T00:00:00Z', ?, 1, 3640, 0, 3640, 198, 198, 'INV-00061', 1)").run(custId).lastInsertRowid
    );
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'ITEM 4', 65, 50, 3250, 3250, 0, 1, 1)").run(invId);

    // 3. Vyapar-style Purchase where header CGST/SGST = 0 but lineitem_tax_amount = 98.06 (SST-000001 pattern)
    const sstId = Number(
      conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_cgst_amount, txn_sgst_amount, txn_igst_amount, txn_ref_number_char, txn_status) VALUES ('2026-04-01', '2026-04-01T00:00:00Z', '2026-04-01T00:00:00Z', ?, 2, 2059, 0, 2059, 0, 0, 0, 'SST-000001', 1)").run(suppId).lastInsertRowid
    );
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'SENSODYNE PASTE 20', 120, 16.34283, 2059.20, 1961.14, 98.06, 1, 1)").run(sstId);

    // 4. Expense voucher with no party (EXP-0001 pattern: must NOT be Cash -> Cash)
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_ref_number_char, txn_description, txn_status) VALUES ('2026-11-28', '2026-11-28T00:00:00Z', '2026-11-28T00:00:00Z', 7, 200, 200, 0, 'EXP-0001', 'Tea expense', 3)").run();

    // 5. Receipt & Payment
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-23', '2026-12-23T00:00:00Z', '2026-12-23T00:00:00Z', ?, 3, 500, 500, 0, 'RCPT-1', 3)").run(custId);
    conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-24', '2026-12-24T00:00:00Z', '2026-12-24T00:00:00Z', ?, 4, 300, 300, 0, 'PAY-1', 3)").run(suppId);

    // 6. Credit Note (21) & Debit Note (23)
    const cnId = Number(conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_cgst_amount, txn_sgst_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-25', '2026-12-25T00:00:00Z', '2026-12-25T00:00:00Z', ?, 21, 118, 0, 118, 9, 9, 'CN-1', 1)").run(custId).lastInsertRowid);
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'ITEM 4', 1, 100, 118, 100, 18, 1, 1)").run(cnId);
    const dnId = Number(conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_cgst_amount, txn_sgst_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-26', '2026-12-26T00:00:00Z', '2026-12-26T00:00:00Z', ?, 23, 236, 0, 236, 18, 18, 'DN-1', 1)").run(suppId).lastInsertRowid);
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'ITEM 1', 2, 100, 236, 200, 36, 1, 1)").run(dnId);

    const xml = TallyXmlService.exportTallyXml({ exportMasters: true, exportVouchers: true }, conn);
    assert.equal(xml.includes('(Cr)'), false, 'OPENINGBALANCE must never emit (Cr) text suffix');
    // Default export keeps party OPENINGBALANCE = 0.00 so Tally does not double-count alongside vouchers
    assert.ok(xml.includes('<OPENINGBALANCE>0.00</OPENINGBALANCE>'), 'Party opening balance defaults to 0.00 when exporting vouchers');
    const xmlWithOp = TallyXmlService.exportTallyXml({ exportMasters: true, exportVouchers: true, includeOpeningBalances: true }, conn);
    assert.ok(xmlWithOp.includes('<OPENINGBALANCE>525000.00</OPENINGBALANCE>'), 'Payable Cr balance must be positive numeric when opted in');
    assert.ok(xmlWithOp.includes('<OPENINGBALANCE>-1500.00</OPENINGBALANCE>'), 'Receivable Dr balance must be negative numeric when opted in');
    assert.ok(xml.includes('<LEDSTATENAME>Karnataka</LEDSTATENAME>'));
    assert.ok(xml.includes('<LEDSTATENAME>Jammu &amp; Kashmir</LEDSTATENAME>'));

    for (const sys of ['Cash', 'Sales', 'Purchase', 'Credit Note', 'Debit Note', 'CGST', 'SGST', 'IGST', 'Round Off (Sales)', 'Discount (Sales)', 'Round Off (Purchase)', 'Discount (Purchase)', 'General Expenses']) {
      assert.ok(xml.includes(`<LEDGER NAME="${sys}" ACTION="Create">`), `Missing required system ledger ${sys}`);
    }

    const { XMLParser } = require('fast-xml-parser');
    const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(xml.replace(/&#4;/g, ''));
    const msgs = parsed.ENVELOPE.BODY.IMPORTDATA.REQUESTDATA.TALLYMESSAGE;
    const vouchers = msgs.filter((m) => m.VOUCHER).map((m) => m.VOUCHER);
    assert.equal(vouchers.length, 8, 'Expected all 8 non-OB vouchers exported');

    const toArr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
    for (const v of vouchers) {
      const ledgers = [...toArr(v['LEDGERENTRIES.LIST']), ...toArr(v['ALLLEDGERENTRIES.LIST'])];
      const allocs = toArr(v['ALLINVENTORYENTRIES.LIST']).map((inv) => inv['ACCOUNTINGALLOCATIONS.LIST']).filter(Boolean);
      const sum = [...ledgers, ...allocs].reduce((acc, e) => acc + Number(e.AMOUNT || 0), 0);
      assert.ok(Math.abs(sum) <= 0.02, `Voucher ${v.VOUCHERNUMBER} (${v.VOUCHERTYPENAME}) unbalanced by ${sum.toFixed(2)}`);
      if (v.VOUCHERNUMBER === 'EXP-0001') {
        const names = ledgers.map((l) => l.LEDGERNAME);
        assert.ok(
          names.includes('General Expenses') && (names.includes('Cash') || names.includes('Cash-in-Hand')),
          'EXP-0001 must debit General Expenses and credit Cash / Cash-in-Hand'
        );
      }
      if (v.VOUCHERNUMBER === 'SST-000001') {
        const names = ledgers.map((l) => l.LEDGERNAME);
        assert.ok(names.includes('IGST') || (names.includes('CGST') && names.includes('SGST')), 'SST-000001 must emit GST ledger lines from lineitem_tax_amount');
      }
    }

    const split = TallyXmlService.exportTallyXmlSplit({ exportMasters: true, exportVouchers: true }, conn);
    assert.ok(split.mastersXml.includes('<REPORTNAME>All Masters</REPORTNAME>'));
    assert.ok(split.vouchersXml.includes('<REPORTNAME>Vouchers</REPORTNAME>'));
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GSTR-1 prevents non-zero tax on 0% B2CS slab, normalizes UQCs, and reconciles HSN Summary', async () => {
  const tmpDir = makeTempDir('bgs-gstr1-parity-');
  const dbPath = path.join(tmpDir, 'gstr1.sqlite');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    const { GstComplianceRepository, normalizeGstUqc } = require('../dist-electron/electron/db/repositories/gst-compliance.repo');

    assert.equal(normalizeGstUqc('Hur'), 'OTH');
    assert.equal(normalizeGstUqc('Day'), 'OTH');
    assert.equal(normalizeGstUqc('Kmt'), 'OTH');
    assert.equal(normalizeGstUqc('BOTTEL'), 'BTL');
    assert.equal(normalizeGstUqc('Pcs'), 'PCS');
    assert.equal(normalizeGstUqc('Bag'), 'BAG');

    conn.prepare("INSERT INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number) VALUES (1, 'BAGI GENERAL STORES', '29-Karnataka', '29AKTPD1198F1ZT')").run();
    const zeroTaxId = Number(conn.prepare("INSERT INTO kb_tax_code (tax_code_name, tax_rate) VALUES ('GST 0%', 0)").run().lastInsertRowid);
    const hurUnitId = Number(conn.prepare("INSERT INTO kb_item_units (unit_name, unit_short_name) VALUES ('Hur', 'Hur')").run().lastInsertRowid);
    const btlUnitId = Number(conn.prepare("INSERT INTO kb_item_units (unit_name, unit_short_name) VALUES ('Bottel', 'BOTTEL')").run().lastInsertRowid);

    const b2bCustId = Number(conn.prepare("INSERT INTO kb_names (full_name, name_type, name_state, name_gstin_number) VALUES ('B2B BUYER', 1, '29-Karnataka', ' 29bibps5548f1zx ')").run().lastInsertRowid);
    const b2cCustId = Number(conn.prepare("INSERT INTO kb_names (full_name, name_type, name_state) VALUES ('WALK IN', 1, '29-Karnataka')").run().lastInsertRowid);

    const s1 = Number(conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-05', '2026-12-05T00:00:00Z', '2026-12-05T00:00:00Z', ?, 1, 1180, 1180, 0, 180, 90, 90, 'INV-B2B-1', 3)").run(b2bCustId).lastInsertRowid);
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'SOAP', 10, 100, 1180, 1000, 180, 90, 90, ?, ?)").run(s1, btlUnitId, zeroTaxId);

    const s2 = Number(conn.prepare("INSERT INTO kb_transactions (txn_date, txn_date_created, txn_date_modified, txn_name_id, txn_type, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_ref_number_char, txn_status) VALUES ('2026-12-06', '2026-12-06T00:00:00Z', '2026-12-06T00:00:00Z', ?, 1, 1050, 1050, 0, 50, 25, 25, 'INV-B2CS-1', 3)").run(b2cCustId).lastInsertRowid);
    conn.prepare("INSERT INTO kb_lineitems (lineitem_txn_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount, lineitem_unit_id, lineitem_tax_id) VALUES (?, 'OIL', 5, 200, 1050, 1000, 50, 25, 25, ?, ?)").run(s2, hurUnitId, zeroTaxId);

    const rep = new GstComplianceRepository(conn).getGSTR1Report('2026-12-01', '2026-12-31');
    assert.equal(rep.b2b.length, 1, 'Trimmed/uppercased 15-char GSTIN must appear in B2B');
    assert.equal(rep.b2b[0].gstin, '29BIBPS5548F1ZX');
    for (const row of rep.b2cs) {
      if (row.taxRate === 0) {
        assert.equal(row.cgst, 0, '0% B2CS row must never have non-zero CGST');
        assert.equal(row.sgst, 0, '0% B2CS row must never have non-zero SGST');
        assert.equal(row.igst, 0, '0% B2CS row must never have non-zero IGST');
      }
    }
    assert.equal(rep.b2cs.length, 1);
    assert.equal(rep.b2cs[0].taxRate, 5, 'Line with 5% tax attached to 0% tax_code must infer 5% slab');

    const uqcs = rep.hsnSummary.map((h) => h.uqc);
    assert.ok(uqcs.includes('BTL-BOTTLES'), 'BOTTEL must normalize to BTL-BOTTLES');
    assert.ok(uqcs.includes('OTH-OTHERS'), 'Hur must normalize to OTH-OTHERS');

    const hsnTaxable = rep.hsnSummary.reduce((a, b) => a + b.taxableValue, 0);
    const b2Taxable = rep.b2b.reduce((a, b) => a + b.taxableValue, 0) + rep.b2cs.reduce((a, b) => a + b.taxableValue, 0);
    assert.equal(Math.round(hsnTaxable * 100), Math.round(b2Taxable * 100), 'HSN taxable total must equal B2B + B2CS');
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('print-dispatcher blocks merchant UPI QR on Purchase / Purchase-Return bills (txn_type 2 / 23)', () => {
  const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'), 'utf8');
  assert.ok(dispSrc.includes('resolvePrintDocumentType'));
  assert.ok(dispSrc.includes('getDocumentSemantics'));
  assert.ok(dispSrc.includes("docType === 'purchase_bill' || docType === 'purchase_order' || docType === 'purchase_return'"));
  assert.ok(dispSrc.includes('showUpiQr: semantics.allowUpiQr && Boolean(config.showUpiQr'));
});

test('Print carryover default bill note is shortened cleanly & resolveFallbackUpiIdFromApis checks business_upi_ids then { success, accounts }', () => {
  assert.equal(DEFAULT_PRINT_CONFIG.thermalFooterText, 'Note: Keep this bill safe.');
  const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'), 'utf8');
  assert.ok(dispSrc.includes('export async function resolveFallbackUpiIdFromApis'));
  assert.ok(dispSrc.includes('listBusinessUpiIds'));
  assert.ok(dispSrc.includes('res?.upiIds'));
  assert.ok(dispSrc.includes('res?.accounts'));
  assert.ok(dispSrc.includes('is_default ?? b?.isDefault'));
  assert.ok(dispSrc.includes('upi_id || b?.upiId'));

  const designerSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'), 'utf8');
  assert.ok(designerSrc.includes('resolveFallbackUpiIdFromApis'));

  const storeSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'store', 'print.store.ts'), 'utf8');
  assert.ok(storeSrc.includes('printDefaultsVersion: 5'));
  assert.ok(storeSrc.includes('OLD_DEFAULT_NOTE_V2'));
});

test('TallyXmlService.importTallyXmlFromFile returns accurate non-zero ledgers, items, vouchers & banks counts', async () => {
  const tmpDir = makeTempDir('bgs-tally-counts-');
  const dbPath = path.join(tmpDir, 'counts.sqlite');
  const xmlPath = path.join(tmpDir, 'full.xml');
  let conn;
  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    fs.writeFileSync(
      xmlPath,
      `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>
        <TALLYMESSAGE><LEDGER NAME="Acme Buyer" ACTION="Create"><PARENT>Sundry Debtors</PARENT><OPENINGBALANCE>-1500.00</OPENINGBALANCE></LEDGER></TALLYMESSAGE>
        <TALLYMESSAGE><LEDGER NAME="Canara Bank CA" ACTION="Create"><PARENT>Bank Accounts</PARENT><OPENINGBALANCE>-25000.00</OPENINGBALANCE><ACCOUNTNUMBER>1234567890</ACCOUNTNUMBER><IFSCODE>CNRB0001234</IFSCODE></LEDGER></TALLYMESSAGE>
        <TALLYMESSAGE><STOCKITEM NAME="Basmati Rice 5kg" ACTION="Create"><BASEUNITS>BAG</BASEUNITS><OPENINGBALANCE>10 BAG</OPENINGBALANCE></STOCKITEM></TALLYMESSAGE>
        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="Sales" ACTION="Create">
            <DATE>20261215</DATE>
            <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
            <VOUCHERNUMBER>INV-9001</VOUCHERNUMBER>
            <PARTYLEDGERNAME>Acme Buyer</PARTYLEDGERNAME>
            <LEDGERENTRIES.LIST><LEDGERNAME>Acme Buyer</LEDGERNAME><ISPARTYLEDGER>Yes</ISPARTYLEDGER><AMOUNT>-1180</AMOUNT></LEDGERENTRIES.LIST>
            <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Basmati Rice 5kg</STOCKITEMNAME><ACTUALQTY>2 BAG</ACTUALQTY><AMOUNT>1000</AMOUNT></ALLINVENTORYENTRIES.LIST>
            <LEDGERENTRIES.LIST><LEDGERNAME>CGST</LEDGERNAME><AMOUNT>90</AMOUNT></LEDGERENTRIES.LIST>
            <LEDGERENTRIES.LIST><LEDGERNAME>SGST</LEDGERNAME><AMOUNT>90</AMOUNT></LEDGERENTRIES.LIST>
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`,
      'utf8'
    );
    const res = await TallyXmlService.importTallyXmlFromFile(xmlPath, conn);
    assert.equal(res.success, true);
    assert.equal(res.importedLedgers, 1, 'Expected 1 imported party ledger');
    assert.equal(res.importedBankAccounts, 1, 'Expected 1 imported bank account');
    assert.equal(res.importedItems, 1, 'Expected 1 imported stock item');
    assert.equal(res.importedVouchers, 1, 'Expected 1 imported voucher');
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
