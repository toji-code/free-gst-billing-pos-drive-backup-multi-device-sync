'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const { SQLiteConnection, closeActiveDatabaseAsync } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const {
  GstComplianceRepository,
  resolveEffectiveGstRate,
  formatGstUqcWithDesc,
} = require('../dist-electron/electron/db/repositories/gst-compliance.repo');
const { VypMigrationService } = require('../dist-electron/electron/services/vyp-migration.service');

test('GSTR-1 forensic GSTN parity: effective-rate snapping, B2B/B2CS 0% -> exemp, hsn(b2b)/hsn(b2c) split, CGST===SGST, docs & tax_code remap', async () => {
  // Unit assertions for pure helpers
  assert.equal(resolveEffectiveGstRate(9.76 * 2, 390.48, 18), 5, 'Must snap 5% even if collided catalog rate says 18%');
  assert.equal(resolveEffectiveGstRate(19.29, 160.72, 28), 12, 'Must snap 12% even if collided catalog rate says 28%');
  assert.equal(resolveEffectiveGstRate(394.29, 985.71, 0), 40, 'Must snap 40% even if catalog rate says 0%');
  assert.equal(resolveEffectiveGstRate(0, 1540.06, 18), 0, 'Zero charged tax must resolve to 0%');
  assert.equal(formatGstUqcWithDesc('Pcs.'), 'PCS-PIECES');
  assert.equal(formatGstUqcWithDesc('Kgs.'), 'KGS-KILOGRAMS');
  assert.equal(formatGstUqcWithDesc('PACKET'), 'PAC-PACKS');
  assert.equal(formatGstUqcWithDesc('BOTTEL'), 'BTL-BOTTLES');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-gstr1-forensic-'));
  const dbPath = path.join(tmpDir, 'gstr1.sqlite');
  let conn = null;

  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.exec('PRAGMA foreign_keys = OFF;');
    conn.exec(`
      UPDATE kb_firms SET firm_name = 'BAGI GENERAL STORES', firm_state = '29-Karnataka', firm_gstin_number = '29ABCDE1234F1Z5' WHERE firm_id = 1;

      INSERT OR REPLACE INTO kb_item_units (unit_id, unit_name, unit_short_name) VALUES
        (15, 'Pieces', 'Pcs.'),
        (22, 'Kilograms', 'Kgs.'),
        (23, 'Packet', 'PACKET'),
        (24, 'Bottle', 'BOTTEL');

      -- Deliberately WRONG/COLLIDED catalog tax rates to prove resolveEffectiveGstRate() heals them!
      INSERT OR REPLACE INTO kb_tax_code (tax_code_id, tax_code_name, tax_rate) VALUES
        (16, 'WRONG_18_FOR_5', 18),
        (20, 'WRONG_28_FOR_12', 28),
        (24, 'GST@18%', 18),
        (33, 'GST@40%', 40),
        (99, 'Nil', 0);

      INSERT INTO kb_names (name_id, full_name, name_type, name_gstin_number, name_state) VALUES
        (10, 'B2B Buyer Corp', 1, '29AABCU9603R1ZM', '29-Karnataka'),
        (11, 'Walk-in Retail', 1, NULL, '29-Karnataka'),
        (12, 'Blank PoS Customer', 1, NULL, '');

      INSERT INTO kb_items (item_id, item_name, item_type, base_unit_id, item_tax_id, item_hsn_sac_code) VALUES
        (1, 'Ghee Tin', 1, 22, 16, '04059020'),
        (2, 'Soap Bar', 1, 15, 24, '34011190'),
        (3, 'Ribbon Roll', 1, 23, 20, ''),
        (4, 'Sugar Nil', 1, 22, 99, '17019990'),
        (5, 'Cola 40pct', 1, 24, 33, '22021010'),
        (6, 'Phenely Colour', 1, 24, 24, '3924190');

      -- B2B #13557: mixed 18% + 5% (collided tax_id=16 says 18%, actual tax is 5%!)
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_place_of_supply, txn_status, is_deleted)
      VALUES (13557, 10, 1, '2026-12-05', '13557', 1590.00, 1590.00, 0, 199.52, '29-Karnataka', 3, 0);
      INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id, is_deleted) VALUES
        (1, 13557, 2, 'Soap Bar', 10, 100, 1180, 1000, 180, 15, 24, 0),
        (2, 13557, 1, 'Ghee Tin', 1, 390.48, 410, 390.48, 19.52, 22, 16, 0);

      -- B2B #14203: mixed 18% + 0% Nil Rated (₹1,540.06 must go to exemp, NOT b2b!)
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_place_of_supply, txn_status, is_deleted)
      VALUES (14203, 10, 1, '2026-12-10', '14203', 2720.06, 2720.06, 0, 180.00, '29-Karnataka', 3, 0);
      INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id, is_deleted) VALUES
        (3, 14203, 2, 'Soap Bar', 10, 100, 1180, 1000, 180, 15, 24, 0),
        (4, 14203, 4, 'Sugar Nil', 10, 154.006, 1540.06, 1540.06, 0, 22, 99, 0);

      -- B2CS #14300: 5% (collided 16), 12% (collided 20), 18%, 40%, odd-paisa, NULL tax_id & blank HSN
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_place_of_supply, txn_status, is_deleted)
      VALUES (14300, 12, 1, '2026-12-15', '14300', 3000.00, 3000.00, 0, 493.58, '', 3, 0);
      INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit, total_amount, lineitem_taxable_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id, is_deleted) VALUES
        (5, 14300, 1, 'Ghee Tin', 1, 1000, 1050, 1000, 50.00, 22, 16, 0),
        (6, 14300, 3, 'Ribbon Roll', 1, 160.72, 180.01, 160.72, 19.29, 23, 20, 0),
        (7, 14300, 6, 'Phenely Colour', 1, 100, 118, 100, 18.00, 24, 24, 0),
        (8, 14300, 5, 'Cola 40pct', 1, 985.71, 1380.00, 985.71, 394.29, 24, 33, 0),
        (9, 14300, 4, 'Sugar Nil', 1, 407.20, 407.20, 407.20, 0, 22, NULL, 0);

      -- Cancelled invoice (must be counted in docs.cancelled!)
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_place_of_supply, txn_status, is_deleted)
      VALUES (14301, 11, 1, '2026-12-20', '14301', 100, 0, 100, '29-Karnataka', 4, 0);
    `);
    conn.exec('PRAGMA foreign_keys = ON;');

    const report = new GstComplianceRepository(conn).getGSTR1Report('2026-12-01', '2026-12-31');

    // 1. B2B grouped cleanly: #13557 => 18% + 5% (2 rows), #14203 => 18% only (1 row; 0% went to exemp!)
    assert.equal(report.b2b.length, 3, `Expected 3 grouped taxable B2B rows, got ${report.b2b.length}`);
    assert.ok(report.b2b.some((r) => r.invoiceNumber === '13557' && r.taxRate === 5), '#13557 5% row must be labeled 5%');
    assert.ok(report.b2b.some((r) => r.invoiceNumber === '13557' && r.taxRate === 18), '#13557 18% row must be labeled 18%');
    assert.equal(report.b2b.some((r) => r.taxRate === 0), false, 'B2B must NEVER contain 0% Nil-Rated rows');

    // 2. B2CS has separate 5%, 12%, 18%, 40% slabs and ZERO 0% rows
    const b2csRates = report.b2cs.map((r) => r.taxRate).sort((a, b) => a - b);
    assert.deepEqual(b2csRates, [5, 12, 18, 40], `Expected exact [5, 12, 18, 40] B2CS slabs, got ${JSON.stringify(b2csRates)}`);
    assert.equal(report.b2cs.every((r) => r.placeOfSupply === '29-Karnataka'), true, 'Blank PoS must default to 29-Karnataka');

    // 3. Table 8 exemp captures Registered ₹1,540.06 & Unregistered ₹407.20 (NULL tax_id)
    const regIntra = report.exemp.find((e) => e.description === 'Intra-State supplies to registered persons');
    const unregIntra = report.exemp.find((e) => e.description === 'Intra-State supplies to unregistered persons');
    assert.equal(regIntra.nilRated, 1540.06, `Expected ₹1,540.06 Reg Nil Rated, got ${regIntra.nilRated}`);
    assert.equal(unregIntra.nilRated, 407.2, `Expected ₹407.20 Unreg Nil Rated (NULL tax_id), got ${unregIntra.nilRated}`);

    // 4. Table 12 hsnB2b / hsnB2c split, leading zero preserved, NO fake '9999', CODE-DESCRIPTION UQCs
    assert.ok(report.hsnB2b.length >= 2 && report.hsnB2c.length >= 4, 'HSN must split cleanly into hsnB2b and hsnB2c');
    assert.ok(report.hsnB2b.some((h) => h.hsnCode === '04059020' && h.uqc === 'KGS-KILOGRAMS' && h.rate === 5), 'Leading zero HSN & KGS-KILOGRAMS UQC preserved');
    assert.ok(report.hsnB2c.some((h) => h.hsnCode === '' && h.uqc === 'PAC-PACKS' && h.rate === 12), 'Blank HSN must stay empty (never 9999) with PAC-PACKS');
    assert.equal([...report.hsnB2b, ...report.hsnB2c].some((h) => h.hsnCode === '9999'), false, 'Fake HSN 9999 must NEVER be generated');

    // 5. Exact CGST === SGST symmetry on 100% of intra-state rows
    for (const row of [...report.b2b, ...report.b2cs, ...report.hsnB2b, ...report.hsnB2c, ...report.itemSummary]) {
      assert.equal(row.cgst, row.sgst, `CGST !== SGST symmetry violation: cgst=${row.cgst} vs sgst=${row.sgst}`);
    }

    // 6. Table 13 docs
    const invDoc = report.docs.find((d) => d.natureOfDocument === 'Invoices for outward supply');
    assert.ok(invDoc, 'docs must include Invoices for outward supply');
    assert.equal(invDoc.srNoFrom, '13557');
    assert.equal(invDoc.srNoTo, '14301');
    assert.equal(invDoc.totalNumber, 4);
    assert.equal(invDoc.cancelled, 1);
    assert.equal(invDoc.netIssued, 3);

    // 7. Validation warnings include NULL_TAX_ID, BLANK_POS_DEFAULTED, MISSING_HSN, INVALID_HSN_LENGTH
    const warnCodes = new Set(report.validationWarnings.map((w) => w.code));
    assert.ok(warnCodes.has('NULL_TAX_ID'));
    assert.ok(warnCodes.has('BLANK_POS_DEFAULTED'));
    assert.ok(warnCodes.has('MISSING_HSN'));
    assert.ok(warnCodes.has('INVALID_HSN_LENGTH'));

    // 8. Verify .vyp tax_code ID collision remapping (source 16=GST@5% into target where 16=WRONG_18_FOR_5)
    const srcVypPath = path.join(tmpDir, 'tax-collision.vyp');
    const srcDb = new Database(srcVypPath);
    srcDb.exec(`
      CREATE TABLE kb_firms (firm_id INTEGER PRIMARY KEY, firm_name TEXT, firm_state TEXT);
      INSERT INTO kb_firms VALUES (1, 'TEST', '29-Karnataka');
      CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY, tax_code_name TEXT, tax_rate REAL, tax_code_type INTEGER DEFAULT 0, tax_rate_type INTEGER);
      INSERT INTO kb_tax_code VALUES (16, 'GST@5%', 5, 0, 1);
      CREATE TABLE kb_items (item_id INTEGER PRIMARY KEY, item_name TEXT, item_type INTEGER DEFAULT 1, item_is_active INTEGER DEFAULT 1, item_tax_id INTEGER);
      INSERT INTO kb_items VALUES (500, 'Collided Item 5pct', 1, 1, 16);
    `);
    srcDb.close();

    const impRes = await VypMigrationService.migrateVypDatabase(
      { vypFilePath: srcVypPath, targetCompanyName: 'TEST', conflictMode: 'clean_company', historicalMode: 'carry_forward', selections: { companyProfile: false, parties: false, items: true, accounts: false, historicalTransactions: false } },
      undefined,
      conn
    );
    assert.equal(impRes.success, true);
    const importedItem = conn
      .prepare("SELECT tc.tax_rate FROM kb_items i JOIN kb_tax_code tc ON i.item_tax_id = tc.tax_code_id WHERE i.item_name = 'Collided Item 5pct'")
      .get();
    assert.equal(Number(importedItem.tax_rate), 5, `Imported Vyapar item tax_code_id=16 (GST@5%) MUST map to 5%, NOT collided 18% (got ${importedItem.tax_rate})`);

    // 9. Verify GSTR-2 odd-paisa intra-state purchase maintains exact CGST === SGST symmetry
    conn.exec(`
      PRAGMA foreign_keys = OFF;
      INSERT INTO kb_transactions (txn_id, txn_name_id, txn_type, txn_date, txn_ref_number_char, txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_place_of_supply, txn_status, is_deleted)
      VALUES (19999, 10, 2, '2026-12-22', 'PUR-ODD', 119.29, 119.29, 0, 19.29, 9.64, 9.65, '29-Karnataka', 3, 0);
      PRAGMA foreign_keys = ON;
    `);
    const gstr2 = new GstComplianceRepository(conn).getGSTR2Report('2026-12-01', '2026-12-31');
    const oddPur = gstr2.b2bPurchases.find((p) => p.billNumber === 'PUR-ODD');
    assert.ok(oddPur, 'GSTR-2 must include PUR-ODD');
    assert.equal(oddPur.cgst, oddPur.sgst, `GSTR-2 CGST !== SGST: ${oddPur.cgst} vs ${oddPur.sgst}`);

    console.log('[Gstr1Forensic] ALL 9 GSTN parity, GSTR-2 symmetry & tax-collision assertions PASSED!');
  } finally {
    await closeActiveDatabaseAsync();
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dbPath), false, 'Temp DB must delete cleanly with zero Windows EBUSY lock');
  }
});
