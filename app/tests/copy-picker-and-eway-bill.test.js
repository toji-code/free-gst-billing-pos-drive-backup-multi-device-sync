'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');

const REGULAR_TEMPLATE_IDS = [
  'regular_corporate_teal',
  'regular_visual_studio',
  'regular_tally_einvoice',
  'regular_modern_garments',
  'regular_sky_executive',
  'regular_rule7_statutory',
  'regular_simple_retail',
  'regular_crimson_retail',
  'regular_wave_premium',
  'regular_mono_laser',
  'regular_compact_a5',
];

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
  buildBulkNicEWayBillJson,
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
  txn_status: 3,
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
  vehicle_number: 'ka-23 ab 1234',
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

test('ALL 11 Regular templates render distinct Original/Duplicate/Triplicate banners, honor forceShowCopyLabel & isolate Purchase Bills', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const { buildNormalizedPrintDocument, renderMultiCopyRegularHtml } = mod;

    for (const tplId of REGULAR_TEMPLATE_IDS) {
      const saleDoc = buildNormalizedPrintDocument(
        { kind: 'sale', transaction: SAMPLE_SALE_TXN },
        { showCopyCheckboxes: true, regularTheme: tplId },
        SAMPLE_COMPANY,
        { mode: 'regular', paymentMode: 'Cash' }
      );
      const html = renderMultiCopyRegularHtml(tplId, saleDoc, ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE']);
      const sheets = html.match(/class="invoice-copy-sheet"/g) || [];
      assert.equal(sheets.length, 3, `${tplId}: expected 3 invoice-copy-sheet containers`);
      const alwaysBreaks = html.match(/page-break-after:always/g) || [];
      assert.equal(alwaysBreaks.length, 2, `${tplId}: expected 2 page breaks`);

      const parts = html.split('class="invoice-copy-sheet"').slice(1);
      assert.ok(parts[0].includes('ORIGINAL FOR RECIPIENT') && parts[0].includes('data-testid="copy-banner-label"'), `${tplId} page 1 missing ORIGINAL banner`);
      assert.ok(parts[1].includes('DUPLICATE FOR TRANSPORTER') && parts[1].includes('data-testid="copy-banner-label"'), `${tplId} page 2 missing DUPLICATE banner`);
      assert.ok(parts[2].includes('TRIPLICATE FOR SUPPLIER') && parts[2].includes('data-testid="copy-banner-label"'), `${tplId} page 3 missing TRIPLICATE banner`);
      assert.ok(!html.includes('Original Copy'), `${tplId} must not hardcode "Original Copy"`);
    }

    // forceShowCopyLabel override even when global showCopyCheckboxes === false
    const hiddenDoc = buildNormalizedPrintDocument(
      { kind: 'sale', transaction: SAMPLE_SALE_TXN },
      { showCopyCheckboxes: false, regularTheme: 'regular_rule7_statutory' },
      SAMPLE_COMPANY,
      { mode: 'regular', paymentMode: 'Cash' }
    );
    const forcedHtml = renderMultiCopyRegularHtml('regular_rule7_statutory', hiddenDoc, ['ORIGINAL', 'DUPLICATE'], undefined, { forceShowCopyLabel: true });
    assert.ok(forcedHtml.includes('ORIGINAL FOR RECIPIENT') && forcedHtml.includes('DUPLICATE FOR TRANSPORTER'));

    // Purchase Bill strictly ignores selectedCopies & emits ZERO copy checkboxes/banners
    const purDoc = buildNormalizedPrintDocument(
      { kind: 'purchase', transaction: { ...SAMPLE_SALE_TXN, txn_type: 2, txn_ref_number_char: 'O001444' } },
      { showCopyCheckboxes: true, regularTheme: 'regular_rule7_statutory' },
      SAMPLE_COMPANY,
      { mode: 'regular', paymentMode: 'Credit' }
    );
    const purHtml = renderMultiCopyRegularHtml('regular_rule7_statutory', purDoc, ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE']);
    assert.equal((purHtml.match(/data-testid="copy-checkboxes"/g) || []).length, 0);
    assert.equal((purHtml.match(/data-testid="copy-banner-label"/g) || []).length, 0);
    assert.equal((purHtml.match(/class="invoice-copy-sheet"/g) || []).length, 0);

    // Thermal-mode override guard inside print-dispatcher.ts
    const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'), 'utf8');
    assert.ok(dispSrc.includes('explicitCopyOverride'));
    assert.ok(dispSrc.includes('const hasExplicitMultiCopy ='));
  } finally {
    cleanup();
  }
});

test('NIC E-Way Bill worst-case suite: otherValue conservation, integer hsnCode, same-pincode distance, Cancelled/Services block, Delivery Challan & Bulk JSON', () => {
  // 1. Round-off (-₹0.14) conservation via otherValue
  const roundedTxn = {
    ...SAMPLE_SALE_TXN,
    txn_total_amount: 64999.86,
  };
  const validRes = validateForEWayBill(roundedTxn, SAMPLE_COMPANY, {
    full_name: 'SRI GANESH TRADERS',
    address: 'Main Market, Belagavi',
    pincode: '590001',
    name_state: 'Karnataka',
    name_gstin_number: '',
  });
  assert.equal(validRes.valid, true, `Expected valid, got: ${validRes.errors.join('; ')}`);

  const nic = buildNicEWayBillJson(roundedTxn, SAMPLE_COMPANY, {
    full_name: 'SRI GANESH TRADERS',
    address: 'Main Market, Belagavi',
    pincode: '590001',
    name_state: 'Karnataka',
    name_gstin_number: '',
  });
  assert.equal(nic.version, '1.0.062018');
  const b = nic.billLists[0];
  assert.equal(typeof b.itemList[0].hsnCode, 'number', 'hsnCode must be integer number');
  assert.equal(b.itemList[0].hsnCode, 19053100);
  assert.equal(b.otherValue, -0.14, 'otherValue must capture round-off (-0.14)');
  const eqSum = Math.round((b.totalValue + b.cgstValue + b.sgstValue + b.igstValue + b.cessValue + b.otherValue) * 100) / 100;
  assert.equal(eqSum, b.totInvValue, 'NIC equation totalValue + taxes + otherValue === totInvValue');
  assert.equal(b.vehicleNo, 'KA23AB1234');
  assert.equal(b.toGstin, 'URP');
  assert.equal(b.cgstValue, b.sgstValue);
  assert.equal(b.docType, 'INV');

  // 2. Same-pincode distance auto-guarded to >= 1 km
  const samePinJson = buildNicEWayBillJson(
    { ...SAMPLE_SALE_TXN, transport_distance_km: 0, customer_pincode: '591309' },
    SAMPLE_COMPANY,
    { pincode: '591309', name_state: 'Karnataka' }
  );
  assert.equal(samePinJson.billLists[0].transDistance, 1);

  // 3. Cancelled invoice blocked
  const cancelledRes = validateForEWayBill(
    { ...SAMPLE_SALE_TXN, txn_status: 4 },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(cancelledRes.valid, false);
  assert.ok(cancelledRes.errors.some((e) => /cancelled/i.test(e)));

  // 4. Services-only (HSN 99xxxx) blocked
  const serviceRes = validateForEWayBill(
    { ...SAMPLE_SALE_TXN, line_items: [{ ...SAMPLE_SALE_TXN.line_items[0], item_hsn_sac_code: '998314' }] },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(serviceRes.valid, false);
  assert.ok(serviceRes.errors.some((e) => /Services-only/i.test(e)));

  // 5. Invalid vehicle number blocked
  const badVehRes = validateForEWayBill(
    { ...SAMPLE_SALE_TXN, vehicle_number: '123' },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(badVehRes.valid, false);
  assert.ok(badVehRes.errors.some((e) => /Vehicle/i.test(e)));

  // 6. Legacy 'Hur' unit collision never leaks
  const hurJson = buildNicEWayBillJson(
    { ...SAMPLE_SALE_TXN, line_items: [{ ...SAMPLE_SALE_TXN.line_items[0], unit_short_name: 'Hur' }] },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(hurJson.billLists[0].itemList[0].qtyUnit, 'PCS');

  // 7. Delivery Challan (txn_type = 17 / 30) emits docType: 'CHL', subSupplyType: 8
  const challanJson = buildNicEWayBillJson(
    { ...SAMPLE_SALE_TXN, txn_type: 17 },
    SAMPLE_COMPANY,
    { pincode: '590001', name_state: 'Karnataka' }
  );
  assert.equal(challanJson.billLists[0].docType, 'CHL');
  assert.equal(challanJson.billLists[0].subSupplyType, 8);

  // 8. Bulk NIC JSON export (2 valid + 1 invalid => billLists.length === 2, skipped.length === 1)
  const bulk = buildBulkNicEWayBillJson([
    { invoice: SAMPLE_SALE_TXN, company: SAMPLE_COMPANY, party: { pincode: '590001', name_state: 'Karnataka' } },
    { invoice: { ...SAMPLE_SALE_TXN, txn_id: 102, txn_ref_number_char: '14764' }, company: SAMPLE_COMPANY, party: { pincode: '590001', name_state: 'Karnataka' } },
    { invoice: { ...SAMPLE_SALE_TXN, txn_id: 103, txn_ref_number_char: '14765', customer_pincode: '', customer_address: 'Belagavi' }, company: SAMPLE_COMPANY, party: { pincode: '', address: 'Belagavi' } },
  ]);
  assert.equal(bulk.exportedCount, 2);
  assert.equal(bulk.json.billLists.length, 2);
  assert.equal(bulk.skipped.length, 1);
  assert.equal(bulk.skipped[0].refNo, '14765');
});

test('Form GST EWB-01 print template renders Part A/B, Rule 138(10) Valid Until, official QR vs DRAFT watermark & zero Sales clutter', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const { buildNormalizedPrintDocument, renderTemplateHtml } = mod;
    const officialTxn = {
      ...SAMPLE_SALE_TXN,
      txn_eway_bill_number: '141001234567',
      txn_eway_bill_date: '2026-12-30',
      transport_distance_km: 450,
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
    assert.ok(officialHtml.includes('data-testid="ewb-valid-until"'));
    assert.ok(officialHtml.includes('02/01/2027 (3d)'), '450 km = 3 days from 2026-12-30 => 02/01/2027');
    assert.ok(!officialHtml.includes('data-testid="ewb-draft-banner"'));
    assert.ok(!/THANK YOU VISIT AGAIN|YOU SAVED|upi:\/\/pay|copy-checkboxes|\bPAN\b/i.test(officialHtml));
    assert.ok(
      !/font-size:\s*\d+(?:\.\d+)?px/i.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'regular', 'eway-bill.ts'), 'utf8')),
      'eway-bill.ts must use REGULAR_TYPOGRAPHY tokens with zero hardcoded font-size:Npx'
    );

    const draftDoc = buildNormalizedPrintDocument(
      { kind: 'eway_bill', transaction: { ...SAMPLE_SALE_TXN, txn_eway_bill_number: '' } },
      { regularTheme: 'regular_rule7_statutory' },
      SAMPLE_COMPANY,
      { mode: 'regular', paymentMode: '' }
    );
    const draftHtml = renderTemplateHtml('regular', 'regular_rule7_statutory', draftDoc);
    assert.ok(draftHtml.includes('data-testid="ewb-draft-banner"'));
    assert.ok(!draftHtml.includes('data-testid="ewb-qr-block"'));
  } finally {
    cleanup();
  }
});
