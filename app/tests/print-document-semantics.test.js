'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder');
const { DEFAULT_PRINT_CONFIG } = require('../dist-electron/src/types/print');

function loadCompiledPrintStack() {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-sem-rt-'));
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
    const transpiled = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
      fileName: rel,
    });
    const outPath = path.join(tmpOut, rel.replace(/\.ts$/, '.js'));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, transpiled.outputText, 'utf8');
  }
  const mod = require(path.join(tmpOut, 'services', 'print-templates', 'index.js'));
  const sem = require(path.join(tmpOut, 'utils', 'print-templates', 'print-document-semantics.js'));
  return { mod, sem, cleanup: () => fs.rmSync(tmpOut, { recursive: true, force: true }) };
}

const COMPANY = {
  name: 'BAGI GENERAL STORES',
  address: '1371 BAZAR ROAD HUKKERI',
  pincode: '591309',
  state: '29-Karnataka',
  phone: '9448755660',
  email: 'dhanubagidhanu@gmail.com',
  gstin: '29AKTPD1198F1ZT',
};

const O001444_PURCHASE = {
  kind: 'purchase',
  txn_type: 2,
  txn_ref_number_char: 'O001444',
  txn_date: '2026-12-30',
  supplier_name: 'SIDDIVINAYAK ENTERPRISES',
  supplier_address: 'CTS NO 4330/B PLOT NO108 NIDASOSHI ROAD SANKESHWAR',
  supplier_gstin: '29ATUPK4239Q1ZK',
  supplier_state: '29-Karnataka',
  txn_place_of_supply: '29-Karnataka',
  txn_total_amount: 24457.0,
  txn_cash_amount: 0,
  txn_balance_amount: 24457.0,
  txn_reverse_charge: 0,
  line_items: [
    { item_name: 'BRI MARIE GOLD', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 384, mrp: 10, priceperunit: 8.28, lineitem_taxable_amount: 3180.95, lineitem_tax_amount: 159.05, tax_rate: 5, total_amount: 3340.0 },
    { item_name: 'BRI GOOD DAY BISCUITE 10RS', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 270, mrp: 10, priceperunit: 8.34, lineitem_taxable_amount: 2251.43, lineitem_tax_amount: 112.57, tax_rate: 5, total_amount: 2364.0 },
    { item_name: 'BRI GOODDAY CASHEW RS 10', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 180, mrp: 10, priceperunit: 8.34, lineitem_taxable_amount: 1500.95, lineitem_tax_amount: 75.05, tax_rate: 5, total_amount: 1576.0 },
    { item_name: 'BRI GOOD DAY RS 5', master_hsn_sac_code: '1905', unit_short_name: 'PAC', quantity: 1080, mrp: 5, priceperunit: 4.11, lineitem_taxable_amount: 4440.0, lineitem_tax_amount: 222.0, tax_rate: 5, total_amount: 4662.0 },
    { item_name: 'BRI GOOD DAY CASHEW RS5', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 720, mrp: 5, priceperunit: 4.11, lineitem_taxable_amount: 2960.0, lineitem_tax_amount: 148.0, tax_rate: 5, total_amount: 3108.0 },
    { item_name: 'BRI BOURBON RS 10', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 280, mrp: 10, priceperunit: 8.5, lineitem_taxable_amount: 2380.95, lineitem_tax_amount: 119.05, tax_rate: 5, total_amount: 2500.0 },
    { item_name: 'BRI TIGER BISCUITE RS 10', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 60, mrp: 10, priceperunit: 8.25, lineitem_taxable_amount: 495.24, lineitem_tax_amount: 24.76, tax_rate: 5, total_amount: 520.0 },
    { item_name: 'BRI TIGER CREAM RS 5', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 432, mrp: 5, priceperunit: 4.13, lineitem_taxable_amount: 1785.71, lineitem_tax_amount: 89.29, tax_rate: 5, total_amount: 1875.0 },
    { item_name: 'BRI MASKA CHASKA 50-50 RS 10', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 96, mrp: 10, priceperunit: 8.57, lineitem_taxable_amount: 822.86, lineitem_tax_amount: 41.14, tax_rate: 5, total_amount: 864.0 },
    { item_name: 'BRI 50-50 RS 10', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 108, mrp: 10, priceperunit: 8.57, lineitem_taxable_amount: 925.71, lineitem_tax_amount: 46.29, tax_rate: 5, total_amount: 972.0 },
    { item_name: 'BRI NUTRI CHOICE RS 25', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 72, mrp: 25, priceperunit: 21.21, lineitem_taxable_amount: 1527.27, lineitem_tax_amount: 76.36, tax_rate: 5, total_amount: 1603.63 },
    { item_name: 'BRI GOOD DAY BISCUTE 20 RS', master_hsn_sac_code: '1905', unit_short_name: 'PCS', quantity: 60, mrp: 20, priceperunit: 17.02, lineitem_taxable_amount: 1021.44, lineitem_tax_amount: 51.07, tax_rate: 5, total_amount: 1072.51 },
  ],
};

const ALL_ON = {
  ...DEFAULT_PRINT_CONFIG,
  showCompanyName: true,
  showCompanyAddress: true,
  showCompanyPhone: true,
  showCompanyEmail: true,
  showCompanyGstin: true,
  showCustomerDetails: true,
  showCopyCheckboxes: true,
  showYouSaved: true,
  showUpiQr: true,
  showGreeting: true,
  showCustomerSignature: true,
  showDeclaration: true,
  showTaxBreakup: true,
  thermalShowTax: true,
  thermalShowYouSaved: true,
  thermalShowGreeting: true,
  thermalShowUpiQr: true,
};

test('PrintDocumentSemantics contract covers all 14 document types cleanly', () => {
  const { sem, cleanup } = loadCompiledPrintStack();
  try {
    const types = [
      'sale_invoice', 'pos_sale', 'sale_return', 'estimate', 'proforma',
      'sale_order', 'delivery_challan', 'purchase_bill', 'purchase_order',
      'purchase_return', 'payment_in', 'payment_out', 'expense', 'report',
    ];
    for (const dt of types) {
      const s = sem.getDocumentSemantics(dt, { companyName: COMPANY.name });
      assert.equal(s.docType, dt);
      assert.ok(s.title && s.primaryPartySectionLabel && s.secondaryPartySectionLabel);
      if (dt !== 'sale_invoice' && dt !== 'pos_sale') {
        assert.equal(s.allowYouSaved, false, `${dt} must disallow You Saved`);
        assert.equal(s.allowUpiQr, false, `${dt} must disallow UPI QR`);
        assert.equal(s.allowThankYouFooter, false, `${dt} must disallow Thank You footer`);
        assert.equal(s.showCopyCheckboxes, false, `${dt} must disallow Sales Copy Checkboxes`);
      }
    }
    const pur = sem.getDocumentSemantics('purchase_bill');
    assert.equal(pur.isInwardPartyOrder, true);
    assert.equal(pur.primaryPartySectionLabel, 'Purchased From (Supplier / Vendor)');
    assert.equal(pur.secondaryPartySectionLabel, 'Billed & Delivered To (Buyer / Receiver)');
    assert.equal(pur.leftSignatureLabel, 'Prepared / Verified By');
    assert.equal(sem.getDocumentSemantics('payment_in').primaryPartySectionLabel, 'Received From (Payer / Customer)');
    assert.equal(sem.getDocumentSemantics('payment_out').primaryPartySectionLabel, 'Paid To (Supplier / Payee)');
  } finally {
    cleanup();
  }
});

test('Purchase Bill O001444 firewall across ALL 11 Regular + ALL 7 Thermal + ESC/POS: From/To directionality, forbidden-phrase firewall, header breathing room, CGST===SGST, Round Off & HSN fallback', () => {
  const { mod, cleanup } = loadCompiledPrintStack();
  try {
    const qrUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const fullAddr = '1371 BAZAR ROAD HUKKERI, 591309, Karnataka';

    for (const tpl of mod.REGULAR_TEMPLATES) {
      const doc = mod.buildNormalizedPrintDocument(O001444_PURCHASE, { ...ALL_ON, regularTheme: tpl.id }, COMPANY, {
        mode: 'regular',
        paymentMode: 'Unpaid / Credit',
        upiQrDataUrl: qrUrl,
        upiId: 'store@upi',
      });
      // Mathematical conservation
      assert.equal(doc.hsnMatrix.totalCgst, doc.hsnMatrix.totalSgst, `${tpl.id} Purchase CGST must equal SGST`);
      const sumTax = Math.round((doc.hsnMatrix.totalTaxable + doc.hsnMatrix.totalTax + doc.roundOff) * 100) / 100;
      assert.ok(Math.abs(sumTax - 24457.0) <= 0.01, `${tpl.id} Taxable+Tax+RoundOff=${sumTax} must equal 24457.00`);
      assert.ok(Math.abs(doc.roundOff) >= 0.01, `${tpl.id} must compute visible Round Off`);
      assert.ok(doc.items.every((i) => i.hsn === '1905'), `${tpl.id} must fall back HSN 1905 from master_hsn_sac_code`);

      const html = mod.renderTemplateHtml('regular', tpl.id, doc, doc.accentColor);
      // Spacious 5-line top company header bar
      assert.ok(html.includes('class="shop-header"'), `${tpl.id} must use .shop-header`);
      assert.ok(html.includes('min-height:68px;padding:12px 14px 10px 14px;'), `${tpl.id} must have spacious Regular header bar`);
      const iN = html.indexOf(COMPANY.name);
      const iA = html.indexOf(fullAddr);
      const iP = html.indexOf(`Ph: ${COMPANY.phone}`);
      const iE = html.indexOf(`Email: ${COMPANY.email}`);
      const iG = html.indexOf(`GSTIN: ${COMPANY.gstin}`);
      assert.ok(iN > 0 && iA > iN && iP > iA && iE > iP && iG > iE, `${tpl.id} header order mismatch`);

      // Directionality
      assert.ok(html.includes('Purchased From (Supplier / Vendor)'), `${tpl.id} Purchase must label Supplier as Purchased From`);
      assert.ok(html.includes('SIDDIVINAYAK ENTERPRISES'), `${tpl.id} Purchase must show Supplier name`);
      assert.ok(html.includes('Billed &amp; Delivered To (Buyer / Receiver)'), `${tpl.id} Purchase must label Our Company as Buyer`);
      assert.ok(html.includes('Round Off'), `${tpl.id} Purchase must print visible Round Off`);

      // Forbidden-element firewall
      assert.equal(/thank you.*visit again/i.test(html), false, `${tpl.id} Purchase must NOT say Thank You Visit Again`);
      assert.equal(/customer signature/i.test(html), false, `${tpl.id} Purchase must NOT say Customer Signature`);
      assert.equal(/see rule 7/i.test(html), false, `${tpl.id} Purchase must NOT cite Rule 7`);
      assert.equal(/section 31/i.test(html), false, `${tpl.id} Purchase must NOT cite Section 31 when RCM=false`);
      assert.equal(/you saved/i.test(html), false, `${tpl.id} Purchase must NOT show You Saved`);
      assert.equal(/data-testid="upi-qr-block"/i.test(html), false, `${tpl.id} Purchase must NOT render UPI QR`);
      assert.equal(/data-testid="copy-checkboxes"/i.test(html), false, `${tpl.id} Purchase must NOT render Original/Duplicate/Triplicate`);
      assert.equal(/actual price of the goods described/i.test(html), false, `${tpl.id} Purchase must NOT show seller declaration`);
      assert.equal(/\bPAN\b/i.test(html), false, `${tpl.id} Purchase must NOT show PAN`);
    }

    // Rule-7 Reverse Charge prints No / ₹0.00 (never raw 0)
    const r7Doc = mod.buildNormalizedPrintDocument(O001444_PURCHASE, { ...ALL_ON, regularTheme: 'regular_rule7_statutory' }, COMPANY, {
      mode: 'regular',
      paymentMode: 'Unpaid / Credit',
    });
    const r7Html = mod.renderTemplateHtml('regular', 'regular_rule7_statutory', r7Doc, r7Doc.accentColor);
    assert.ok(r7Html.includes('No / ₹0.00'), 'Rule-7 RCM must print No / ₹0.00 instead of raw 0');
    assert.ok(r7Html.includes('Prepared / Verified By'));
    assert.ok(r7Html.includes('Approved By (Authorized Signatory)'));
    assert.equal(/data-testid="terms-block"/i.test(r7Html), false, 'Purchase Bill must suppress retail Terms & Conditions block');

    // Thermal Purchase Voucher firewall (all 7 templates)
    for (const tpl of mod.THERMAL_TEMPLATES) {
      const tDoc = mod.buildNormalizedPrintDocument(O001444_PURCHASE, { ...ALL_ON, thermalTheme: tpl.id }, COMPANY, {
        mode: 'thermal',
        paymentMode: 'Unpaid / Credit',
        paperWidthMm: 68,
        upiQrDataUrl: qrUrl,
      });
      const tHtml = mod.renderTemplateHtml('thermal', tpl.id, tDoc);
      assert.ok(tHtml.includes('padding:8px 6px 8px 6px;'), `${tpl.id} thermal header must have internal breathing room`);
      assert.ok(tHtml.includes('SIDDIVINAYAK ENTERPRISES'));
      assert.ok(tHtml.includes('Supplier (From):') || tHtml.includes('SUPPLIER (FROM)'));
      assert.equal(/thank you.*visit again/i.test(tHtml), false, `${tpl.id} thermal Purchase must NOT say Thank You`);
      assert.equal(/customer signature/i.test(tHtml), false, `${tpl.id} thermal Purchase must NOT say Customer Signature`);
      assert.equal(/you saved/i.test(tHtml), false, `${tpl.id} thermal Purchase must NOT show You Saved`);
      assert.equal(/data-testid="upi-qr-block"/i.test(tHtml), false, `${tpl.id} thermal Purchase must NOT render UPI QR`);
      assert.equal(/\bPAN\b/i.test(tHtml), false, `${tpl.id} thermal Purchase must NOT render PAN`);
      assert.equal(/data-testid="terms-block"/i.test(tHtml), false, `${tpl.id} thermal Purchase must suppress retail Terms & Conditions`);
    }

    // ESC/POS Purchase Voucher firewall
    const escTxt = buildThermalEscPosBuffer(
      {
        companyName: COMPANY.name,
        companyAddress: fullAddr,
        companyPhone: COMPANY.phone,
        companyEmail: COMPANY.email,
        companyGstin: COMPANY.gstin,
        title: 'PURCHASE VOUCHER',
        refNumber: 'O001444',
        date: '2026-12-30',
        partyName: 'SIDDIVINAYAK ENTERPRISES',
        lines: [{ name: 'BRI MARIE GOLD', qty: 384, unit: 'PCS', rate: 8.7, amount: 3340 }],
        grandTotal: 3340,
        balanceDue: 3340,
        upiQrData: 'upi://pay?pa=store@upi&am=3340',
        greetingText: '*** THANK YOU VISIT AGAIN ***',
      },
      { rollWidth: '3inch', thermalTheme: 'thermal_gst_pro_boxed', isPurchaseDoc: true, showGreeting: true, showYouSaved: true, showUpiQr: true }
    ).toString('latin1');
    assert.ok(escTxt.includes('Supplier (From): SIDDIVINAYAK ENTERPRISES'));
    assert.ok(escTxt.includes('Buyer (To): BAGI GENERAL STORES'));
    assert.equal(/thank you.*visit again/i.test(escTxt), false);
    assert.equal(/upi:\/\/pay/i.test(escTxt), false);
    assert.equal(/you saved/i.test(escTxt), false);

    // Non-sale voucher types firewall: Debit Note (23), Purchase Order (28), Credit Note (21)
    for (const [txnType, expectedTitle] of [
      [23, 'DEBIT NOTE (PURCHASE RETURN)'],
      [28, 'PURCHASE ORDER'],
      [21, 'CREDIT NOTE (SALE RETURN)'],
    ]) {
      const d = mod.buildNormalizedPrintDocument({ ...O001444_PURCHASE, txn_type: txnType, kind: txnType === 21 ? 'sale' : 'purchase' }, { ...ALL_ON, regularTheme: 'regular_rule7_statutory' }, COMPANY, {
        mode: 'regular',
        paymentMode: 'Paid',
        upiQrDataUrl: qrUrl,
      });
      const h = mod.renderTemplateHtml('regular', 'regular_rule7_statutory', d, d.accentColor);
      assert.ok(h.includes(expectedTitle), `txn_type=${txnType} must render ${expectedTitle}`);
      assert.equal(/thank you.*visit again/i.test(h), false);
      assert.equal(/customer signature/i.test(h), false);
      assert.equal(/data-testid="copy-checkboxes"/i.test(h), false);
      assert.equal(/data-testid="upi-qr-block"/i.test(h), false);
      assert.equal(/you saved/i.test(h), false);
    }

    // Governance doc & repo HSN joins check
    const stdPath = path.join(__dirname, '..', '..', 'docs', 'PRINT_DOCUMENT_STANDARDS.md');
    assert.ok(fs.existsSync(stdPath), 'docs/PRINT_DOCUMENT_STANDARDS.md must exist');
    const purRepo = fs.readFileSync(path.join(__dirname, '..', 'electron', 'db', 'repositories', 'purchase.repo.ts'), 'utf8');
    const salRepo = fs.readFileSync(path.join(__dirname, '..', 'electron', 'db', 'repositories', 'sales.repo.ts'), 'utf8');
    assert.ok(purRepo.includes('master_hsn_sac_code'), 'purchase.repo.ts must fall back to kb_items.item_hsn_sac_code');
    assert.ok(salRepo.includes('master_hsn_sac_code'), 'sales.repo.ts must fall back to kb_items.item_hsn_sac_code');
  } finally {
    cleanup();
  }
});

test('billDiscount does not leak into Round Off (both pre-discount taxable & already-discounted lines)', () => {
  const { mod, cleanup } = loadCompiledPrintStack();
  try {
    // Case A: ₹50 bill-level discount NOT yet deducted from line taxable (1000 taxable + 50 tax - 50 billDiscount - 0.14 roundOff = 999.86)
    const billWithDisc = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-DISC-1',
      txn_date: '2026-12-30',
      customer_name: 'Ramesh Traders',
      txn_discount_amount: 50,
      txn_total_amount: 999.86,
      txn_cash_amount: 999.86,
      txn_balance_amount: 0,
      line_items: [
        { item_name: 'Item A', quantity: 10, priceperunit: 100, lineitem_taxable_amount: 1000, lineitem_tax_amount: 50, tax_rate: 5, total_amount: 1050 },
      ],
    };
    const d1 = mod.buildNormalizedPrintDocument(billWithDisc, { ...ALL_ON, regularTheme: 'regular_rule7_statutory' }, COMPANY, { mode: 'regular', paymentMode: 'Cash' });
    assert.equal(d1.billDiscount, 50, 'billDiscount must capture un-distributed bill-level discount');
    assert.equal(d1.roundOff, -0.14, 'roundOff must be -0.14, NOT -50.14');
    const eq1 = Math.round((d1.hsnMatrix.totalTaxable + d1.hsnMatrix.totalTax + d1.extraCharges - d1.billDiscount + d1.roundOff) * 100) / 100;
    assert.equal(eq1, 999.86, 'Taxable + Tax + ExtraCharges - BillDiscount + RoundOff must equal GrandTotal');

    // Case B: ₹50 bill-level discount ALREADY distributed in line taxable (950 + 47.50 = 997.50)
    const alreadyDisc = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-DISC-2',
      txn_date: '2026-12-30',
      customer_name: 'Ramesh Traders',
      txn_discount_amount: 50,
      txn_total_amount: 997.5,
      txn_cash_amount: 997.5,
      txn_balance_amount: 0,
      line_items: [
        { item_name: 'Item A', quantity: 10, priceperunit: 95, lineitem_taxable_amount: 950, lineitem_tax_amount: 47.5, tax_rate: 5, total_amount: 997.5 },
      ],
    };
    const d2 = mod.buildNormalizedPrintDocument(alreadyDisc, { ...ALL_ON, regularTheme: 'regular_rule7_statutory' }, COMPANY, { mode: 'regular', paymentMode: 'Cash' });
    assert.equal(d2.billDiscount, 0, 'Already-distributed billDiscount must not be subtracted twice');
    assert.equal(d2.roundOff, 0, 'roundOff must be 0 when line totals already equal grandTotal');
  } finally {
    cleanup();
  }
});
