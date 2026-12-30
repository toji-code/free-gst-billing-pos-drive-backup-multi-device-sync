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
