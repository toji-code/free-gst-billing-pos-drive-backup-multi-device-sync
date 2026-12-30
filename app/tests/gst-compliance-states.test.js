const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const {
  GST_STATES,
  GST_STATE_OPTIONS,
  GST_STANDARD_SLABS,
  extractStateCodeFromGstin,
  stateLabelFromGstin,
  normalizeGstState,
  isUtgstState,
  resolveBillPlaceOfSupply,
} = require('../dist-electron/src/utils/gst-states.js');

const {
  calculateInvoice,
  isInterStateGstSupply,
  isUtgstSupply,
} = require('../dist-electron/src/utils/gst-calculator.js');

const {
  GstComplianceRepository,
  normalizeGstUqc,
} = require('../dist-electron/electron/db/repositories/gst-compliance.repo.js');

test('GST_STATES ordering prevents JS integer-key Bihar-first fallback', () => {
  assert.equal(GST_STATES[0].code, '01');
  assert.equal(GST_STATES[0].label, '01-Jammu & Kashmir');
  assert.equal(GST_STATE_OPTIONS[0].value, '01-Jammu & Kashmir');
  assert.notEqual(GST_STATE_OPTIONS[0].value, '10-Bihar');
  assert.ok(GST_STATES.length >= 37, 'must include all 36 States/UTs plus 97-Other Territory');
});

test('normalizeGstState handles names, codes, labels, legacy names, and ampersands', () => {
  assert.equal(normalizeGstState('Karnataka'), '29-Karnataka');
  assert.equal(normalizeGstState('29'), '29-Karnataka');
  assert.equal(normalizeGstState('29-Karnataka'), '29-Karnataka');
  assert.equal(normalizeGstState('Jammu and Kashmir'), '01-Jammu & Kashmir');
  assert.equal(normalizeGstState('01-Jammu and Kashmir'), '01-Jammu & Kashmir');
  assert.equal(normalizeGstState('Orissa'), '21-Odisha');
  assert.equal(normalizeGstState('Pondicherry'), '34-Puducherry');
  assert.equal(normalizeGstState('Daman and Diu'), '26-Dadra & Nagar Haveli and Daman & Diu');
  assert.equal(normalizeGstState('25'), '26-Dadra & Nagar Haveli and Daman & Diu');
  assert.equal(normalizeGstState('', '27ABCDE1234F1Z5'), '27-Maharashtra');
  assert.equal(normalizeGstState('Unknown Place'), '');
});

test('extractStateCodeFromGstin and stateLabelFromGstin handle live typing & legacy codes', () => {
  assert.equal(extractStateCodeFromGstin('29ABCDE1234F1Z5'), '29');
  assert.equal(extractStateCodeFromGstin('27'), '27');
  assert.equal(extractStateCodeFromGstin('25ABCDE1234F1Z5'), '26');
  assert.equal(extractStateCodeFromGstin('99ABCDE1234F1Z5'), '');
  assert.equal(extractStateCodeFromGstin('2'), '');
  assert.equal(stateLabelFromGstin('04ABCDE1234F1Z5'), '04-Chandigarh');
});

test('isUtgstState flags only the 5 UTs without legislature', () => {
  for (const utCode of ['04', '26', '31', '35', '38']) {
    assert.equal(isUtgstState(utCode), true, `${utCode} must be UTGST`);
  }
  for (const nonUtgst of ['01', '07', '29', '34', '27', '10']) {
    assert.equal(isUtgstState(nonUtgst), false, `${nonUtgst} must be SGST, not UTGST`);
  }
});

test('resolveBillPlaceOfSupply follows strict 4-tier priority order', () => {
  // 1. Customer GSTIN wins over Party State, Settings, and Company
  assert.equal(
    resolveBillPlaceOfSupply({
      partyGstin: '27ABCDE1234F1Z5',
      shipToState: '33-Tamil Nadu',
      partyState: '32-Kerala',
      defaultPlaceOfSupply: '07-Delhi',
      companyState: 'Karnataka',
    }),
    '27-Maharashtra'
  );

  // 2. When autoDetectFromGstin is OFF, Ship-To / Party State wins
  assert.equal(
    resolveBillPlaceOfSupply({
      partyGstin: '27ABCDE1234F1Z5',
      shipToState: '33-Tamil Nadu',
      partyState: '32-Kerala',
      defaultPlaceOfSupply: '07-Delhi',
      companyState: 'Karnataka',
      autoDetectFromGstin: false,
    }),
    '33-Tamil Nadu'
  );

  // 3. Settings override applies when customer has no GSTIN or state
  assert.equal(
    resolveBillPlaceOfSupply({
      defaultPlaceOfSupply: '07-Delhi',
      companyState: 'Karnataka',
    }),
    '07-Delhi'
  );

  // 4. Auto falls back to Company GSTIN prefix, then Company State (normalized)
  assert.equal(
    resolveBillPlaceOfSupply({
      defaultPlaceOfSupply: 'auto',
      companyGstin: '29ABCDE1234F1Z5',
      companyState: '',
    }),
    '29-Karnataka'
  );
  assert.equal(
    resolveBillPlaceOfSupply({
      defaultPlaceOfSupply: 'auto',
      companyState: 'Karnataka',
    }),
    '29-Karnataka'
  );
});

test('GST component split supports CGST+SGST, CGST+UTGST, IGST, GST 2.0 slabs & rounding', () => {
  // Format mismatch ("Karnataka" vs "29-Karnataka") must be intra-state
  assert.equal(isInterStateGstSupply('Karnataka', '29-Karnataka'), false);
  assert.equal(isInterStateGstSupply('29-Karnataka', '27-Maharashtra'), true);
  assert.equal(isUtgstSupply('04-Chandigarh', 'Chandigarh'), true);
  assert.equal(isUtgstSupply('07-Delhi', 'Delhi'), false);

  // Confirm GST 2.0 + legacy slabs are present
  for (const slab of [0, 0.25, 3, 5, 12, 18, 28, 40]) {
    assert.ok(GST_STANDARD_SLABS.includes(slab), `Missing slab ${slab}%`);
  }

  // Intra-UT (Chandigarh 04) 18% supply
  const utInv = calculateInvoice({
    isInterState: false,
    isUtgst: true,
    autoRoundOff: true,
    lineItems: [
      { quantity: 1, pricePerUnit: 100.33, taxRatePercent: 18, taxType: 1 },
    ],
  });
  assert.equal(utInv.isUtgst, true);
  assert.equal(utInv.totalCgst, 9.03);
  assert.equal(utInv.totalUtgst, 9.03);
  assert.equal(utInv.totalIgst, 0);
  assert.equal(utInv.finalTotal, 118);
  assert.equal(utInv.roundOffAmount, -0.39);
});

test('GSTR-1 B2CL uses ₹1,00,000 inter-state unregistered threshold', () => {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm_name TEXT,
      firm_gstin TEXT,
      firm_state TEXT
    );
    INSERT INTO kb_firms (firm_name, firm_gstin, firm_state)
    VALUES ('Karnataka Store', '29AAACB0000A1Z5', 'Karnataka');

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT,
      name_gstin_number TEXT,
      name_state TEXT
    );
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES
      (1, 'Interstate Consumer High', '', '27-Maharashtra'),
      (2, 'Interstate Consumer Low', '', '27-Maharashtra'),
      (3, 'Intrastate Consumer High', '', '29-Karnataka');

    CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY, tax_rate REAL);
    INSERT INTO kb_tax_code (tax_code_id, tax_rate) VALUES (1, 18);

    CREATE TABLE kb_item_units (unit_id INTEGER PRIMARY KEY, unit_name TEXT, unit_short_name TEXT);
    INSERT INTO kb_item_units (unit_id, unit_name, unit_short_name) VALUES (1, 'Pieces', 'PCS');

    CREATE TABLE kb_items (item_id INTEGER PRIMARY KEY, item_name TEXT, item_hsn_sac_code TEXT, base_unit_id INTEGER);
    INSERT INTO kb_items (item_id, item_name, item_hsn_sac_code, base_unit_id) VALUES (1, 'Item A', '8471', 1);

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY,
      txn_type INTEGER,
      txn_ref_number_char TEXT,
      txn_date TEXT,
      txn_name_id INTEGER,
      txn_total_amount REAL,
      txn_cash_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_place_of_supply TEXT,
      txn_reverse_charge INTEGER DEFAULT 0,
      txn_tax_amount REAL DEFAULT 0,
      txn_cgst_amount REAL DEFAULT 0,
      txn_sgst_amount REAL DEFAULT 0,
      txn_igst_amount REAL DEFAULT 0,
      txn_cess_amount REAL DEFAULT 0,
      txn_round_off_amount REAL DEFAULT 0,
      txn_itc_applicable INTEGER DEFAULT 1,
      txn_status INTEGER DEFAULT 1,
      is_deleted INTEGER DEFAULT 0
    );

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY AUTOINCREMENT,
      lineitem_txn_id INTEGER,
      item_id INTEGER,
      item_name TEXT DEFAULT 'Item A',
      lineitem_hsn_sac_code TEXT DEFAULT '8471',
      lineitem_unit_id INTEGER DEFAULT 1,
      quantity REAL,
      priceperunit REAL,
      total_amount REAL DEFAULT 0,
      lineitem_tax_id INTEGER,
      lineitem_taxable_amount REAL,
      lineitem_tax_amount REAL,
      lineitem_cgst_amount REAL DEFAULT 0,
      lineitem_sgst_amount REAL DEFAULT 0,
      lineitem_igst_amount REAL DEFAULT 0,
      lineitem_cess_amount REAL DEFAULT 0,
      is_deleted INTEGER DEFAULT 0
    );

    -- ₹1,50,000 inter-state unregistered -> MUST be B2CL (even though < old ₹2.5L limit)
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_igst_amount)
    VALUES (1, 1, 'INV-1', '2026-04-01', 1, 150000, '27-Maharashtra', 22881.36, 22881.36);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_igst_amount)
    VALUES (1, 1, 1, 127118.64, 150000, 1, 127118.64, 22881.36, 22881.36);

    -- ₹95,000 inter-state unregistered -> MUST be B2CS
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_igst_amount)
    VALUES (2, 1, 'INV-2', '2026-04-02', 2, 95000, '27-Maharashtra', 14491.53, 14491.53);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_igst_amount)
    VALUES (2, 1, 1, 80508.47, 95000, 1, 80508.47, 14491.53, 14491.53);

    -- ₹2,00,000 intra-state ("Karnataka" vs "29-Karnataka") -> MUST be B2CS (NOT B2CL)
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount)
    VALUES (3, 1, 'INV-3', '2026-04-03', 3, 200000, '29-Karnataka', 30508.47, 15254.24, 15254.23);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES (3, 1, 1, 169491.53, 200000, 1, 169491.53, 30508.47, 15254.24, 15254.23);
  `);

  const repo = new GstComplianceRepository(db);
  const gstr1 = repo.getGSTR1Report('2026-04-01', '2026-04-30');

  assert.equal(gstr1.b2cl.length, 1);
  assert.equal(gstr1.b2cl[0].invoiceNumber, 'INV-1');
  assert.equal(gstr1.b2cl[0].invoiceValue, 150000);

  const inv2 = gstr1.invoices.find((i) => i.invoiceNumber === 'INV-2');
  const inv3 = gstr1.invoices.find((i) => i.invoiceNumber === 'INV-3');
  assert.equal(inv2.category, 'B2CS');
  assert.equal(inv3.category, 'B2CS');

  db.close();
});

function createFullGstRepoTestDb(firmGstin = '29AAACB0000A1Z5', firmState = '29-Karnataka') {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm_name TEXT,
      firm_gstin TEXT,
      firm_state TEXT,
      firm_address TEXT DEFAULT 'MG Road',
      firm_pincode TEXT DEFAULT '560001'
    );
    INSERT INTO kb_firms (firm_name, firm_gstin, firm_state)
    VALUES ('Compliance Store', '${firmGstin}', '${firmState}');

    CREATE TABLE kb_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT
    );

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT,
      name_gstin_number TEXT,
      name_state TEXT,
      address TEXT DEFAULT 'Test Street',
      pincode TEXT DEFAULT '400001'
    );

    CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY, tax_rate REAL);
    INSERT INTO kb_tax_code (tax_code_id, tax_rate) VALUES (1, 18), (2, 0), (3, 5);

    CREATE TABLE kb_item_units (unit_id INTEGER PRIMARY KEY, unit_name TEXT, unit_short_name TEXT);
    INSERT INTO kb_item_units (unit_id, unit_name, unit_short_name) VALUES
      (1, 'Pieces', 'PCS'),
      (2, 'Bottles', 'BOTTEL'),
      (3, 'Hours', 'Hur');

    CREATE TABLE kb_items (item_id INTEGER PRIMARY KEY, item_name TEXT, item_hsn_sac_code TEXT, base_unit_id INTEGER);
    INSERT INTO kb_items (item_id, item_name, item_hsn_sac_code, base_unit_id) VALUES
      (1, 'Gadget', '8471', 1),
      (2, 'Exempt Rice', '1006', 1),
      (3, 'Syrup', '3004', 2),
      (4, 'Service', '9983', 3);

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY,
      txn_type INTEGER,
      txn_ref_number_char TEXT,
      txn_date TEXT,
      txn_name_id INTEGER,
      txn_total_amount REAL,
      txn_cash_amount REAL DEFAULT 0,
      txn_balance_amount REAL DEFAULT 0,
      txn_place_of_supply TEXT,
      txn_reverse_charge INTEGER DEFAULT 0,
      txn_tax_amount REAL DEFAULT 0,
      txn_cgst_amount REAL DEFAULT 0,
      txn_sgst_amount REAL DEFAULT 0,
      txn_igst_amount REAL DEFAULT 0,
      txn_cess_amount REAL DEFAULT 0,
      txn_round_off_amount REAL DEFAULT 0,
      txn_itc_applicable INTEGER DEFAULT 1,
      txn_status INTEGER DEFAULT 1,
      is_deleted INTEGER DEFAULT 0,
      txn_original_invoice_no TEXT,
      txn_original_invoice_date TEXT
    );

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY AUTOINCREMENT,
      lineitem_txn_id INTEGER,
      item_id INTEGER,
      item_name TEXT DEFAULT 'Gadget',
      lineitem_hsn_sac_code TEXT DEFAULT '8471',
      lineitem_unit_id INTEGER DEFAULT 1,
      quantity REAL,
      priceperunit REAL,
      total_amount REAL DEFAULT 0,
      lineitem_discount_amount REAL DEFAULT 0,
      lineitem_tax_id INTEGER,
      lineitem_taxable_amount REAL,
      lineitem_tax_amount REAL,
      lineitem_cgst_amount REAL DEFAULT 0,
      lineitem_sgst_amount REAL DEFAULT 0,
      lineitem_igst_amount REAL DEFAULT 0,
      lineitem_cess_amount REAL DEFAULT 0,
      is_deleted INTEGER DEFAULT 0
    );
  `);
  return db;
}

test('GSTR-3B enforces Rule 88A ITC set-off, RCM cash-only, and Table 3.1(c) nil-rated separation', () => {
  const db = createFullGstRepoTestDb();
  db.exec(`
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES
      (1, 'Local Buyer', '', '29-Karnataka'),
      (2, 'MH Buyer', '27ABCDE1234F1Z5', '27-Maharashtra'),
      (3, 'IGST Supplier', '27SUPPL1234F1Z5', '27-Maharashtra'),
      (4, 'GTA RCM Supplier', '', '29-Karnataka');

    -- Outward intra-state taxable sale: taxable 1000, CGST 90, SGST 90
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount)
    VALUES (1, 1, 'INV-1', '2026-04-01', 1, 1180, '29-Karnataka', 180, 90, 90);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES (1, 1, 1, 1000, 1180, 1, 1000, 180, 90, 90);

    -- Outward 0% exempt sale: taxable 500 -> MUST go to Table 3.1(c) nilRatedExempt
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount)
    VALUES (2, 1, 'INV-2', '2026-04-02', 1, 500, '29-Karnataka', 0);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount)
    VALUES (2, 2, 1, 500, 500, 2, 500, 0);

    -- Inward IGST purchase: IGST ITC 120 (exceeds IGST liab 0 -> should offset CGST 90, then SGST 30 under Rule 88A)
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_igst_amount, txn_itc_applicable)
    VALUES (3, 2, 'PUR-1', '2026-04-03', 3, 1120, '27-Maharashtra', 120, 120, 1);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_igst_amount)
    VALUES (3, 1, 1, 1000, 1120, 1, 1000, 120, 120);

    -- Inward RCM purchase (GTA): CGST 25, SGST 25 -> MUST be paid 100% in cash!
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_reverse_charge, txn_itc_applicable)
    VALUES (4, 2, 'RCM-1', '2026-04-04', 4, 1050, '29-Karnataka', 50, 25, 25, 1, 1);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES (4, 1, 1, 1000, 1050, 3, 1000, 50, 25, 25);
  `);

  const repo = new GstComplianceRepository(db);
  const gstr3b = repo.getGSTR3BSummary('2026-04-01', '2026-04-30');

  // Table 3.1(c) nil-rated / exempt separation
  assert.equal(gstr3b.table31_outwardSupplies.nilRatedExempt.taxableValue, 500);
  assert.equal(gstr3b.table31_outwardSupplies.taxableOutward.taxableValue, 1000);

  // Rule 88A on forward-charge (CGST 90, SGST 90) with IGST ITC 120 (+ RCM ITC 25 CGST, 25 SGST):
  // IGST ITC 120 -> CGST 90 (rem CGST 0) + SGST 30 (rem SGST 60)
  // SGST ITC 25 -> SGST 25 (rem SGST 35)
  // CGST ITC 25 -> CANNOT offset SGST! (stays unused)
  // Cash = remaining forward-charge (SGST 35) + Inward RCM (CGST 25 + SGST 25)
  assert.equal(gstr3b.table61_paymentOfTax.paidThroughItc.cgst, 90);
  assert.equal(gstr3b.table61_paymentOfTax.paidThroughItc.sgst, 55); // 30 from IGST ITC + 25 from SGST ITC
  assert.equal(gstr3b.table61_paymentOfTax.taxPayableInCash.cgst, 25); // RCM cash-only!
  assert.equal(gstr3b.table61_paymentOfTax.taxPayableInCash.sgst, 60); // 35 forward + 25 RCM cash-only!

  db.close();
});

test('GSTR-1 merges "Karnataka" and "29-Karnataka" in B2CS and keeps CDNR strictly B2B', () => {
  const db = createFullGstRepoTestDb();
  db.exec(`
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES
      (1, 'Walkin A', '', 'Karnataka'),
      (2, 'Walkin B', '', '29-Karnataka'),
      (3, 'Registered Buyer', '29ABCDE1234F1Z5', '29-Karnataka');

    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount) VALUES
      (1, 1, 'INV-1', '2026-04-01', 1, 1180, 'Karnataka', 180, 90, 90),
      (2, 1, 'INV-2', '2026-04-02', 2, 1180, '29-Karnataka', 180, 90, 90);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount) VALUES
      (1, 1, 1, 1000, 1180, 1, 1000, 180, 90, 90),
      (2, 1, 1, 1000, 1180, 1, 1000, 180, 90, 90);

    -- Unregistered credit note -> MUST NOT pollute CDNR
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount)
    VALUES (3, 21, 'CN-UNREG', '2026-04-03', 1, 236, 'Karnataka', 36, 18, 18);

    -- Registered credit note with original invoice details -> MUST appear in CDNR
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_original_invoice_no, txn_original_invoice_date)
    VALUES (4, 21, 'CN-B2B', '2026-04-04', 3, 118, '29-Karnataka', 18, 9, 9, 'INV-99', '2026-03-15');
  `);

  const repo = new GstComplianceRepository(db);
  const gstr1 = repo.getGSTR1Report('2026-04-01', '2026-04-30');

  assert.equal(gstr1.b2cs.length, 1);
  assert.equal(gstr1.b2cs[0].placeOfSupply, '29-Karnataka');
  assert.equal(gstr1.b2cs[0].taxableValue, 1800); // 1000 + 1000 - 200 unregistered CN

  assert.equal(gstr1.cdnr.length, 1);
  assert.equal(gstr1.cdnr[0].noteNumber, 'CN-B2B');
  assert.equal(gstr1.cdnr[0].origInvoiceNumber, 'INV-99');
  assert.equal(gstr1.cdnr[0].origInvoiceDate, '2026-03-15');

  db.close();
});

test('E-Way Bill & E-Invoice validate GSTINs, normalize UQC, and use Place of Supply', () => {
  // Missing seller GSTIN MUST throw (no fake 29AAAAA0000A1Z5)
  const badSellerDb = createFullGstRepoTestDb('', '29-Karnataka');
  badSellerDb.exec(`
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES (1, 'Buyer', '', '27-Maharashtra');
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply)
    VALUES (1, 1, 'INV-1', '2026-04-01', 1, 60000, '27-Maharashtra');
  `);
  const badRepo = new GstComplianceRepository(badSellerDb);
  assert.throws(() => badRepo.generateEWayBillJson(1), /Seller GSTIN/i);
  assert.throws(() => badRepo.generateEInvoiceIrnPayload(1), /Seller GSTIN/i);
  badSellerDb.close();

  // Valid seller + URP inter-state E-Way Bill + Bill-To/Ship-To E-Invoice
  const db = createFullGstRepoTestDb('29AAACB0000A1Z5', '29-Karnataka');
  db.exec(`
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES
      (1, 'URP MH Buyer', '', '27-Maharashtra'),
      (2, 'MH B2B Shipped to KA', '27ABCDE1234F1Z5', '27-Maharashtra');

    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_igst_amount)
    VALUES (1, 1, 'EWB-1', '2026-04-01', 1, 59000, '27-Maharashtra', 9000, 9000);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, lineitem_unit_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_igst_amount)
    VALUES
      (1, 3, 2, 10, 2500, 29500, 1, 25000, 4500, 4500),
      (1, 4, 3, 10, 2500, 29500, 1, 25000, 4500, 4500);

    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount)
    VALUES (2, 1, 'EINV-1', '2026-04-02', 2, 11800, '29-Karnataka', 1800, 900, 900);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, lineitem_unit_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES (2, 3, 2, 1, 10000, 11800, 1, 10000, 1800, 900, 900);
  `);
  const repo = new GstComplianceRepository(db);

  const ewb = repo.generateEWayBillJson(1);
  assert.equal(ewb.toGstin, 'URP');
  assert.equal(ewb.toStateCode, 27);
  assert.equal(ewb.itemList[0].qtyUnit, 'BTL');
  assert.equal(ewb.itemList[1].qtyUnit, 'OTH');

  // Unregistered buyer MUST throw on E-Invoice IRN (no fake 29BBBBB0000B1Z6)
  assert.throws(() => repo.generateEInvoiceIrnPayload(1), /Buyer GSTIN/i);

  // Bill-To MH (27) / Ship-To KA (29) -> Pos must be 29, Stcd must be 27, Unit must be BTL
  const einv = repo.generateEInvoiceIrnPayload(2);
  assert.equal(einv.BuyerDtls.Pos, '29');
  assert.equal(einv.BuyerDtls.Stcd, '27');
  assert.equal(einv.ItemList[0].Unit, 'BTL');

  db.close();
});

test('GSTR-4 / CMP-08 summary computes composition tax + inward RCM cash liability', () => {
  const db = createFullGstRepoTestDb();
  db.exec(`
    INSERT INTO kb_names (name_id, full_name, name_gstin_number, name_state) VALUES
      (1, 'Customer', '', '29-Karnataka'),
      (2, 'GTA Supplier', '', '29-Karnataka');

    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount)
    VALUES (1, 1, 'BOS-1', '2026-04-01', 1, 100000, '29-Karnataka', 0);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount)
    VALUES (1, 1, 1, 100000, 100000, 1, 100000, 0);

    -- Inward RCM purchase: CGST 50, SGST 50
    INSERT INTO kb_transactions (txn_id, txn_type, txn_ref_number_char, txn_date, txn_name_id, txn_total_amount, txn_place_of_supply, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_reverse_charge)
    VALUES (2, 2, 'RCM-1', '2026-04-02', 2, 2100, '29-Karnataka', 100, 50, 50, 1);
    INSERT INTO kb_lineitems (lineitem_txn_id, item_id, quantity, priceperunit, total_amount, lineitem_tax_id, lineitem_taxable_amount, lineitem_tax_amount, lineitem_cgst_amount, lineitem_sgst_amount)
    VALUES (2, 1, 1, 2000, 2100, 3, 2000, 100, 50, 50);
  `);

  const repo = new GstComplianceRepository(db);
  const gstr4 = repo.getGSTR4Summary('2026-04-01', '2026-04-30', 1);

  assert.equal(gstr4.compositionTaxRate, 1);
  assert.equal(gstr4.outwardTurnover, 100000);
  assert.equal(gstr4.taxableTurnover, 100000);
  assert.equal(gstr4.compositionTaxPayable.cgst, 500);
  assert.equal(gstr4.compositionTaxPayable.sgst, 500);
  assert.equal(gstr4.compositionTaxPayable.total, 1000);
  assert.equal(gstr4.totalCashPayable.cgst, 550);
  assert.equal(gstr4.totalCashPayable.sgst, 550);
  assert.equal(gstr4.totalCashPayable.total, 1100);

  db.close();
});

test('normalizeGstUqc strips trailing punctuation (Pcs., No., Kg.) while preserving dotted aliases (SQ.FT, SQ.M)', () => {
  assert.equal(normalizeGstUqc('Pcs.'), 'PCS');
  assert.equal(normalizeGstUqc('No.'), 'NOS');
  assert.equal(normalizeGstUqc('Kg.'), 'KGS');
  assert.equal(normalizeGstUqc('Btl.'), 'BTL');
  assert.equal(normalizeGstUqc('SQ.FT'), 'SQF');
  assert.equal(normalizeGstUqc('SQ.M'), 'SQM');
});
