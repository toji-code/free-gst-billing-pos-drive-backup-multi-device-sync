'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');

function loadCompiledPrintTemplates() {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-cp-ewb-'));
  const srcRoot = path.join(__dirname, '..', 'src');
  const files = [
    'utils/gst-states.ts',
    'utils/gst-calculator.ts',
    'utils/print-templates/print-typography.ts',
    'utils/print-templates/print-document-semantics.ts',
    'services/print-templates/types.ts',
    'services/print-templates/helpers.ts',
    'services/print-templates/regular/shared.ts',
    'services/print-templates/regular/eway-bill.ts',
    'services/print-templates/regular/statutory.ts',
    'services/print-templates/regular/modern.ts',
    'services/print-templates/regular/index.ts',
    'services/print-templates/thermal/index.ts',
    'services/print-templates/index.ts',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(srcRoot, rel), 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;
    const outPath = path.join(tmpOut, rel.replace(/\.ts$/, '.js'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, out, 'utf8');
  }
  const mod = require(path.join(tmpOut, 'services/print-templates/index.js'));
  return { mod, cleanup: () => fs.rmSync(tmpOut, { recursive: true, force: true }) };
}

const {
  buildNicEWayBillJson,
  validateForEWayBill,
} = require('../dist-electron/electron/services/eway-bill.service');

const SAMPLE_COMPANY = {
  name: 'BAGI GENERAL STORES',
  firm_name: 'BAGI GENERAL STORES',
  address: '1371 BAZAR ROAD HUKKERI',
  firm_address: '1371 BAZAR ROAD HUKKERI',
  pincode: '591309',
  firm_pincode: '591309',
  phone: '9448755660',
  firm_phone: '9448755660',
  email: 'dhanubagidhanu@gmail.com',
  firm_email: 'dhanubagidhanu@gmail.com',
  state: 'Karnataka',
  firm_state: 'Karnataka',
  gstin: '29AKTPD1198F1ZT',
  firm_gstin_number: '29AKTPD1198F1ZT',
};

const SAMPLE_SALE_TXN = {
  txn_id: 101,
  txn_type: 1,
  txn_ref_number_char: '14763',
  txn_date: '2026-12-30',
  txn_place_of_supply: 'Karnataka',
  customer_name: 'SRI GANESH TRADERS',
  customer_address: 'Main Market, Belagavi',
  customer_pincode: '590001',
  customer_state: 'Karnataka',
  customer_gstin: '',
  txn_total_amount: 65000,
  txn_cash_amount: 65000,
  txn_balance_amount: 0,
  txn_tax_amount: 3095.24,
  transporter_name: 'KARNATAKA ROADWAYS',
  transporter_id: '29AABCK1234F1Z5',
  vehicle_number: 'KA-23-AB-1234',
  transport_distance_km: 45,
  transport_mode: 'Road',
  line_items: [
    {
      item_name: 'BRITANNIA MARIE GOLD',
      item_hsn_sac_code: '19053100',
      quantity: 100,
      unit_short_name: 'Pcs.',
      priceperunit: 619.05,
      lineitem_tax_amount: 3095.24,
      lineitem_taxable_amount: 61904.76,
      total_amount: 65000,
      tax_rate: 5,
    },
  ],
};

test('Multi-copy regular print auto-ticks Original, Duplicate & Triplicate with crisp page breaks and ignores Purchase Bills', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
  const { buildNormalizedPrintDocument, renderMultiCopyRegularHtml } = mod;
  const saleDoc = buildNormalizedPrintDocument(
    { kind: 'sale', transaction: SAMPLE_SALE_TXN },
    { showCopyCheckboxes: true, regularTheme: 'regular_rule7_statutory' },
    SAMPLE_COMPANY,
    { mode: 'regular', paymentMode: 'Cash' }
  );
  const multiHtml = renderMultiCopyRegularHtml(
    'regular_rule7_statutory',
    saleDoc,
    ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE']
  );

  // 3 sheets rendered with exactly 2 page-break-after:always (none on final copy)
  const sheets = multiHtml.match(/class="invoice-copy-sheet"/g) || [];
  assert.equal(sheets.length, 3, 'Expected exactly 3 invoice-copy-sheet containers');
  const alwaysBreaks = multiHtml.match(/page-break-after:always/g) || [];
  assert.equal(alwaysBreaks.length, 2, 'Expected 2 page breaks between 3 pages (no trailing blank page)');
  assert.ok(multiHtml.includes('data-copy-type="TRIPLICATE" style="page-break-after:auto;break-after:auto;"'));

  // Verify each page ticks strictly its own copy box & banner
  const parts = multiHtml.split('class="invoice-copy-sheet"').slice(1);
  assert.ok(parts[0].includes('data-active-copy="ORIGINAL"') && parts[0].includes('ORIGINAL FOR RECIPIENT'));
  assert.ok(parts[1].includes('data-active-copy="DUPLICATE"') && parts[1].includes('DUPLICATE FOR TRANSPORTER'));
  assert.ok(parts[2].includes('data-active-copy="TRIPLICATE"') && parts[2].includes('TRIPLICATE FOR SUPPLIER'));

  // regular_simple_retail no longer hardcodes "Original Copy"
  const simpleHtml = renderMultiCopyRegularHtml('regular_simple_retail', saleDoc, ['DUPLICATE']);
  assert.ok(simpleHtml.includes('DUPLICATE FOR TRANSPORTER'));
  assert.ok(!simpleHtml.includes('Original Copy'));

  // Purchase Bill strictly ignores selectedCopies & emits ZERO copy checkboxes
  const purDoc = buildNormalizedPrintDocument(
    { kind: 'purchase', transaction: { ...SAMPLE_SALE_TXN, txn_type: 2, txn_ref_number_char: 'O001444' } },
    { showCopyCheckboxes: true, regularTheme: 'regular_rule7_statutory' },
    SAMPLE_COMPANY,
    { mode: 'regular', paymentMode: 'Credit' }
  );
  const purHtml = renderMultiCopyRegularHtml(
    'regular_rule7_statutory',
    purDoc,
    ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE']
  );
  assert.equal((purHtml.match(/data-testid="copy-checkboxes"/g) || []).length, 0, 'Purchase Bill must NEVER render copy checkboxes');
  assert.equal((purHtml.match(/class="invoice-copy-sheet"/g) || []).length, 0, 'Purchase Bill must ignore multi-copy wrapping');

  // Verify print-dispatcher forces driver copies: 1 when multi-copy HTML pages are already rendered
  const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'), 'utf8');
  assert.ok(dispSrc.includes('const hasExplicitMultiCopy ='), 'print-dispatcher must detect explicit multi-copy HTML');
  assert.ok(dispSrc.includes('? 1'), 'print-dispatcher must pass copies: 1 to Electron driver for multi-copy HTML');
  } finally {
    cleanup();
  }
});

test('NIC E-Way Bill validator & bulk JSON builder (1.0.062018 schema, URP, UQC, CGST===SGST, validation errors)', () => {
  // Valid ₹65,000 unregistered buyer sale
  const validRes = validateForEWayBill(SAMPLE_SALE_TXN, SAMPLE_COMPANY, {
    full_name: 'SRI GANESH TRADERS',
    address: 'Main Market, Belagavi',
    pincode: '590001',
    name_state: 'Karnataka',
    name_gstin_number: '',
  });
  assert.equal(validRes.valid, true, `Expected valid, got: ${validRes.errors.join('; ')}`);
  assert.equal(validRes.errors.length, 0);
  assert.equal(validRes.warnings.length, 0);

  // Build exact NIC JSON
  const nic = buildNicEWayBillJson(SAMPLE_SALE_TXN, SAMPLE_COMPANY, {
    full_name: 'SRI GANESH TRADERS',
    address: 'Main Market, Belagavi',
    pincode: '590001',
    name_state: 'Karnataka',
    name_gstin_number: '',
  });
  assert.equal(nic.version, '1.0.062018');
  assert.equal(nic.billLists.length, 1);
  const b = nic.billLists[0];
  assert.equal(b.docDate, '30/12/2026');
  assert.equal(b.fromPincode, 591309);
  assert.equal(b.toPincode, 590001);
  assert.equal(b.fromStateCode, 29);
  assert.equal(b.toStateCode, 29);
  assert.equal(b.toGstin, 'URP');
  assert.equal(b.vehicleNo, 'KA23AB1234');
  assert.equal(b.transMode, 1);
  assert.equal(b.transDistance, 45);
  assert.equal(b.cgstValue, b.sgstValue, 'CGST must equal SGST strictly');
  assert.equal(b.igstValue, 0);
  assert.equal(b.itemList[0].hsnCode, 19053100);
  assert.equal(b.itemList[0].qtyUnit, 'PCS');

  // Legacy 'Hur' unit collision never leaks into NIC JSON
  const hurJson = buildNicEWayBillJson(
    { ...SAMPLE_SALE_TXN, line_items: [{ ...SAMPLE_SALE_TXN.line_items[0], unit_short_name: 'Hur' }] },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(hurJson.billLists[0].itemList[0].qtyUnit, 'PCS');

  // Missing buyer pincode + missing HSN fail with clear actionable errors
  const invalidRes = validateForEWayBill(
    {
      ...SAMPLE_SALE_TXN,
      customer_pincode: '',
      customer_address: 'Belagavi',
      line_items: [{ ...SAMPLE_SALE_TXN.line_items[0], item_hsn_sac_code: '' }],
    },
    SAMPLE_COMPANY,
    { full_name: 'No Pin Buyer', address: 'Belagavi', pincode: '' }
  );
  assert.equal(invalidRes.valid, false);
  assert.ok(invalidRes.errors.some((e) => /pincode/i.test(e)), 'Must report missing buyer pincode');
  assert.ok(invalidRes.errors.some((e) => /HSN/i.test(e)), 'Must report missing numeric HSN');

  // <= ₹50,000 gives soft warning (NOT error)
  const smallRes = validateForEWayBill(
    { ...SAMPLE_SALE_TXN, txn_total_amount: 12000 },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(smallRes.valid, true);
  assert.ok(smallRes.warnings.some((w) => /50,000/.test(w)));
});

test('Form GST EWB-01 print template renders Part A/B, official QR vs DRAFT watermark, zero PAN/Sales clutter & zero rogue font-size', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
  const { buildNormalizedPrintDocument, renderTemplateHtml } = mod;
  const officialTxn = {
    ...SAMPLE_SALE_TXN,
    txn_eway_bill_number: '141001234567',
    txn_eway_bill_date: '2026-12-30',
  };
  const officialDoc = buildNormalizedPrintDocument(
    { kind: 'eway_bill', transaction: officialTxn },
    { regularTheme: 'regular_rule7_statutory' },
    SAMPLE_COMPANY,
    { mode: 'regular', paymentMode: '', ewayQrDataUrl: 'data:image/png;base64,AAAA' }
  );
  const officialHtml = renderTemplateHtml('regular', 'regular_rule7_statutory', officialDoc);
  assert.ok(officialHtml.includes('Part A'));
  assert.ok(officialHtml.includes('Part B'));
  assert.ok(officialHtml.includes('1410 0123 4567'));
  assert.ok(officialHtml.includes('data-testid="ewb-qr-block"'));
  assert.ok(!officialHtml.includes('data-testid="ewb-draft-banner"'));
  assert.ok(!/THANK YOU VISIT AGAIN|YOU SAVED|upi:\/\/pay|copy-checkboxes|\bPAN\b/i.test(officialHtml));
  assert.ok(!/font-size:\s*\d+(?:\.\d+)?px/i.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'regular', 'eway-bill.ts'), 'utf8')),
    'eway-bill.ts must use REGULAR_TYPOGRAPHY tokens with zero hardcoded font-size:Npx');

  // Blank EWB No. shows clear DRAFT banner and never emits QR
  const draftDoc = buildNormalizedPrintDocument(
    { kind: 'eway_bill', transaction: { ...SAMPLE_SALE_TXN, txn_eway_bill_number: '' } },
    { regularTheme: 'regular_rule7_statutory' },
    SAMPLE_COMPANY,
    { mode: 'regular', paymentMode: '' }
  );
  const draftHtml = renderTemplateHtml('regular', 'regular_rule7_statutory', draftDoc);
  assert.ok(draftHtml.includes('data-testid="ewb-draft-banner"'));
  assert.ok(draftHtml.includes('DRAFT — GENERATE OFFICIAL 12-DIGIT EWB NO.'));
  assert.ok(!draftHtml.includes('data-testid="ewb-qr-block"'));
  } finally {
    cleanup();
  }
});
