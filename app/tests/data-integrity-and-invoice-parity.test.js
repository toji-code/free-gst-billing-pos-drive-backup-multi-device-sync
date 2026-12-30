'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SQLiteConnection, openDatabase, closeActiveDatabaseAsync } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { PurchaseRepository } = require('../dist-electron/electron/db/repositories/purchase.repo');
const { GstComplianceRepository } = require('../dist-electron/electron/db/repositories/gst-compliance.repo');
const {
  repairCanonicalInvoiceNumbers,
  getDataIntegrityDiagnostics,
} = require('../dist-electron/electron/db/repositories/anomalies.repo');
const { TallyXmlService } = require('../dist-electron/electron/services/tally-xml.service');

test('Unified Invoice/Bill # parity, legacy backfill, payment KPI reconciliation, zero leakage & Tally XML <REFERENCE> priority', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-integrity-'));
  const dbPath = path.join(tmpDir, 'integrity.sqlite');
  const conn = await SQLiteConnection.open(dbPath);
  try {
    new MigrationRunner(conn).runMigrations();
    conn.exec(`
      INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number)
      VALUES (1, 'Integrity Test Corp', '29-Karnataka', '29AKTPD1198F1ZT');
      INSERT INTO kb_names (name_id, full_name, name_type, name_gstin_number, name_state, is_deleted)
      VALUES (10, 'M/S S S KESTI', 2, '29ABCDE1234F1Z5', '29-Karnataka', 0);
    `);

    // 1. Vyapar-style purchase: txn_ref_number_char populated, supplier_invoice_number blank
    conn.prepare(`
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char, supplier_invoice_number,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_status, txn_place_of_supply, is_deleted
      ) VALUES (10, 1, 2, '2026-12-10', 'I/26-27/026578', '', 1000, 0, 400, 180, 2, '29-Karnataka', 0)
    `).run();

    // 2. Legacy row: empty txn_ref_number_char, populated supplier_invoice_number
    conn.prepare(`
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char, supplier_invoice_number,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_status, txn_place_of_supply, is_deleted
      ) VALUES (10, 1, 2, '2026-12-11', '', 'SUP-99', 500, 0, 500, 0, 1, '29-Karnataka', 0)
    `).run();

    // 3. Soft-deleted purchase & Estimate (must NEVER leak into Purchase KPIs or GSTR-2)
    conn.prepare(`
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_status, is_deleted
      ) VALUES (10, 1, 2, '2026-12-12', 'DEL-PUR', 99999, 0, 99999, 1000, 1, 1)
    `).run();
    conn.prepare(`
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_status, is_deleted
      ) VALUES (10, 1, 27, '2026-12-12', 'EST-1', 55555, 0, 55555, 0, 1, 0)
    `).run();

    // Safe backfill copies SUP-99 into txn_ref_number_char without touching I/26-27/026578
    const healed = repairCanonicalInvoiceNumbers(conn);
    assert.equal(healed, 1);

    const purchaseRepo = new PurchaseRepository(conn);
    const list = purchaseRepo.listPurchaseTransactions({});
    assert.equal(list.length, 2, 'Soft-deleted purchase and Estimate must be excluded');
    const byRef = new Map(list.map((r) => [r.txn_ref_number_char, r]));
    assert.ok(byRef.has('I/26-27/026578'));
    assert.ok(byRef.has('SUP-99'));
    assert.equal(byRef.get('I/26-27/026578').supplier_invoice_number, 'I/26-27/026578');

    // Paid KPI must include Payment-Out settlements (1000 - 400 = 600, NOT 0)
    const stats = purchaseRepo.getPurchaseSummaryStats();
    assert.equal(stats.totalPurchasesAmount, 1500);
    assert.equal(stats.totalPaidAmount, 600);
    assert.equal(stats.totalBalanceDue, 900);

    // GSTR-2 must exclude deleted & estimate rows
    const gstRepo = new GstComplianceRepository(conn);
    const g2 = gstRepo.getGSTR2Report('2026-12-01', '2026-12-31');
    assert.ok(g2.b2bPurchases.every((r) => r.billNumber !== 'DEL-PUR' && r.billNumber !== 'EST-1'));

    // Diagnostics report clean state
    const diag = getDataIntegrityDiagnostics(conn);
    assert.equal(diag.blankInvoiceNumbers, 0);
    assert.equal(diag.balanceMismatches, 0);
    assert.equal(diag.statusContradictions, 0);

    // Tally XML Purchase import prioritizes <REFERENCE> over <VOUCHERNUMBER>
    const xmlPath = path.join(tmpDir, 'purchase.xml');
    fs.writeFileSync(
      xmlPath,
      `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE>
        <VOUCHER VCHTYPE="Purchase" ACTION="Create">
          <DATE>20261215</DATE>
          <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
          <VOUCHERNUMBER>42</VOUCHERNUMBER>
          <REFERENCE>RA26-273857</REFERENCE>
          <PARTYLEDGERNAME>M/S S S KESTI</PARTYLEDGERNAME>
          <PARTYGSTIN>29ABCDE1234F1Z5</PARTYGSTIN>
          <PLACEOFSUPPLY>29-Karnataka</PLACEOFSUPPLY>
          <LEDGERENTRIES.LIST>
            <LEDGERNAME>M/S S S KESTI</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <ISPARTYLEDGER>Yes</ISPARTYLEDGER>
            <AMOUNT>1180</AMOUNT>
          </LEDGERENTRIES.LIST>
          <LEDGERENTRIES.LIST>
            <LEDGERNAME>Purchase Account</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-1000</AMOUNT>
          </LEDGERENTRIES.LIST>
          <LEDGERENTRIES.LIST>
            <LEDGERNAME>CGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-90</AMOUNT>
          </LEDGERENTRIES.LIST>
          <LEDGERENTRIES.LIST>
            <LEDGERNAME>SGST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-90</AMOUNT>
          </LEDGERENTRIES.LIST>
        </VOUCHER>
      </TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`,
      'utf8'
    );
    await TallyXmlService.importTallyXmlFromFile(xmlPath, conn);
    const tallyRow = conn
      .prepare("SELECT txn_ref_number_char FROM kb_transactions WHERE txn_ref_number_char = 'RA26-273857'")
      .get();
    assert.ok(tallyRow, 'Tally XML Purchase import must prioritize <REFERENCE> RA26-273857 over <VOUCHERNUMBER> 42');
  } finally {
    conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PurchasesListView uses ONE unified Bill / Inv # column (no redundant Supplier Inv # column)', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'purchases', 'PurchasesListView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('label="Bill / Inv #"'));
  assert.equal(src.includes('label="Supplier Inv #"'), false);
  assert.equal(src.includes('label="Reference ID"'), false);
});

test('openDatabase() auto-runs repairCanonicalInvoiceNumbers() and GSTR-2 coalesces supplier_invoice_number on readonly connections', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-open-heal-'));
  const dbPath = path.join(tmpDir, 'heal.sqlite');
  try {
    const conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    conn.exec(`
      INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number)
      VALUES (1, 'Auto Heal Stores', '29-Karnataka', '29AKTPD1198F1ZT');
      INSERT INTO kb_names (name_id, full_name, name_type, name_gstin_number, name_state, is_deleted)
      VALUES (10, 'Heal Supplier', 2, '29ABCDE1234F1Z5', '29-Karnataka', 0);
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char, supplier_invoice_number,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount, txn_status, txn_place_of_supply, is_deleted
      ) VALUES (10, 1, 2, '2026-12-10', '', 'AUTO-HEAL-77', 1180, 0, 1180, 180, 1, '29-Karnataka', 0);
    `);
    conn.close();

    // First verify GSTR-2 coalesces even on a strictly read-only connection BEFORE healing
    const roConn = await SQLiteConnection.open(dbPath, { readonly: true });
    try {
      const g2Ro = new GstComplianceRepository(roConn).getGSTR2Report('2026-12-01', '2026-12-31');
      assert.ok(
        g2Ro.b2bPurchases.some((r) => r.billNumber === 'AUTO-HEAL-77'),
        'GSTR-2 must coalesce supplier_invoice_number on readonly connections'
      );
    } finally {
      roConn.close();
    }

    // Now verify openDatabase() heals txn_ref_number_char automatically
    const opened = await openDatabase(dbPath);
    const healedRow = opened
      .prepare("SELECT txn_ref_number_char FROM kb_transactions WHERE supplier_invoice_number = 'AUTO-HEAL-77'")
      .get();
    assert.equal(healedRow.txn_ref_number_char, 'AUTO-HEAL-77');
  } finally {
    await closeActiveDatabaseAsync();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
