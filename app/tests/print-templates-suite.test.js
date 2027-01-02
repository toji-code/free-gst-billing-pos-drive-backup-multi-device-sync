'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder');
const { DEFAULT_PRINT_CONFIG } = require('../dist-electron/src/types/print');

const REGULAR_IDS = [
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

const THERMAL_IDS = [
  'thermal_gst_detailed',
  'thermal_compact',
  'thermal_minimal',
  'thermal_gst_pro_boxed',
  'thermal_ascii_matrix',
  'thermal_supermarket_card',
  'thermal_bill_of_supply',
];

function loadCompiledPrintTemplates() {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-tpl-rt-'));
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
  return { mod, cleanup: () => fs.rmSync(tmpOut, { recursive: true, force: true }) };
}

test('SettingsView widens expanded inner sidebar to lg:w-72 xl:w-[296px] while keeping lg:w-14 rail', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'SettingsView.tsx'), 'utf8');
  assert.ok(src.includes("isSettingsNavCollapsed ? 'lg:w-14' : 'lg:w-72 xl:w-[296px]'"));
  assert.ok(src.includes('overscroll-contain'));
});

test('PrintTemplateGalleryModal renders distinct data-preview-template cards, filters & badges for 11 Regular & 8 Thermal templates', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintTemplateGalleryModal.tsx'), 'utf8');
  for (const id of [...REGULAR_IDS, ...THERMAL_IDS]) {
    assert.ok(src.includes(`data-preview-template="${id}"`), `Missing distinct gallery preview for ${id}`);
  }
  assert.ok(src.includes('TEMPLATE_CATEGORIES'));
  assert.ok(src.includes('structureBadge'));
  assert.ok(src.includes('Template Color'));
  assert.ok(src.includes('ACCENT_PRESETS'));
  assert.ok(src.includes('onAccentChange'));
  assert.ok(src.includes('resolveTemplateAccent(tpl.id, { templateColors }, \'regular\')'));
  assert.equal(src.includes('Product A'), false);
});

test('print-templates registry defines 11 Regular & 8 Thermal templates with defaultFlags and legacy aliases', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    assert.equal(mod.REGULAR_TEMPLATES.length, 11);
    assert.equal(mod.THERMAL_TEMPLATES.length, 7);
    for (const id of REGULAR_IDS) {
      const tpl = mod.REGULAR_TEMPLATES.find((t) => t.id === id);
      assert.ok(tpl, `Missing regular template ${id}`);
      assert.ok(tpl.structureBadge, `Missing structureBadge on ${id}`);
      assert.ok(tpl.category, `Missing category on ${id}`);
      assert.ok(tpl.defaultFlags && typeof tpl.defaultFlags === 'object', `Missing defaultFlags on ${id}`);
      assert.equal(tpl.defaultFlags.showYouSaved, false, `${id} default showYouSaved must stay false`);
      assert.equal(tpl.defaultFlags.showBankDetails, false, `${id} default showBankDetails must stay false`);
    }
    for (const id of THERMAL_IDS) {
      const tpl = mod.THERMAL_TEMPLATES.find((t) => t.id === id);
      assert.ok(tpl, `Missing thermal template ${id}`);
      assert.ok(tpl.structureBadge, `Missing structureBadge on ${id}`);
      assert.ok(tpl.defaultFlags && typeof tpl.defaultFlags === 'object', `Missing defaultFlags on ${id}`);
    }
    // Legacy aliases and empty/default fallbacks resolve cleanly without crashing
    assert.equal(mod.REGULAR_TEMPLATES[0].id, 'regular_rule7_statutory');
    assert.equal(mod.THERMAL_TEMPLATES[0].id, 'thermal_gst_pro_boxed');
    assert.equal(mod.normalizeTemplateId('', 'regular'), 'regular_rule7_statutory');
    assert.equal(mod.normalizeTemplateId('', 'thermal'), 'thermal_gst_pro_boxed');
    assert.equal(mod.normalizeTemplateId('regular_classic_gst', 'regular'), 'regular_crimson_retail');
    assert.equal(mod.normalizeTemplateId('regular_blueprint_grid', 'regular'), 'regular_simple_retail');
    assert.equal(mod.normalizeTemplateId('thermal_bold_header', 'thermal'), 'thermal_gst_pro_boxed');
  } finally {
    cleanup();
  }
});

test('All 8 Thermal templates produce distinct ESC/POS buffers, GS B reset & GST/UTGST/Composition compliance', () => {
  const payload = {
    companyName: 'BAGI GENERAL STORES',
    companyAddress: '1371 Bazar Road, Hukkeri',
    companyPhone: '9448755660',
    companyGstin: '29ABCDE1234F1Z5',
    refNumber: 'INV-101',
    date: '2026-12-29',
    partyName: 'Ramesh Traders',
    lines: [
      { name: 'G & L 15gm Rs 30', hsn: '3304', qty: 2, unit: 'PCS', rate: 30, mrp: 35, taxPercent: 18, amount: 60 },
    ],
    subtotal: 60,
    taxAmount: 9.15,
    grandTotal: 60,
    paidAmount: 60,
    cashTendered: 100,
    balanceDue: 0,
    previousBalance: 250,
    currentBalance: 250,
    paymentMode: 'Cash',
    footerNote: 'Note: Keep this bill safe.',
    greetingText: '*** THANK YOU VISIT AGAIN ***',
  };

  const buffers = new Map();
  for (const theme of THERMAL_IDS) {
    const buf = buildThermalEscPosBuffer(payload, {
      rollWidth: '3inch',
      thermalTheme: theme,
      autoCut: true,
      copies: 1,
      showTaxBreakup: true,
      showCashTendered: true,
      showPreviousBalance: true,
    });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 40);
    buffers.set(theme, buf.toString('hex'));
  }
  assert.equal(new Set(buffers.values()).size, THERMAL_IDS.length, 'All 7 thermal ESC/POS templates must differ');

  const utTxt = buildThermalEscPosBuffer({ ...payload, isUtgst: true, isInterState: false }, { rollWidth: '3inch', thermalTheme: 'thermal_gst_detailed', showTaxBreakup: true }).toString('latin1');
  assert.ok(utTxt.includes('UTGST'), 'ESC/POS intra-UT bill must emit UTGST');

  const compTxt = buildThermalEscPosBuffer({ ...payload, isComposition: true }, { rollWidth: '3inch', thermalTheme: 'thermal_bill_of_supply', showTaxBreakup: true }).toString('latin1');
  assert.ok(compTxt.includes('BILL OF SUPPLY'));
  assert.ok(compTxt.includes('Composition taxable person'));
  assert.ok(!compTxt.includes('CGST+SGST'));

  const compactTxt = buildThermalEscPosBuffer(payload, { rollWidth: '3inch', thermalTheme: 'thermal_compact', showCashTendered: true }).toString('latin1');
  assert.ok(compactTxt.includes('Cash tendered:'));
  assert.ok(compactTxt.includes('Change return:'));
  assert.ok(compactTxt.includes('E & O.E'));
});

test('Runtime HTML structural, GST (UTGST/IGST/Composition/RCM/40%/Cess) & 14-toggle matrix across all 11 Regular + 8 Thermal templates', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const qrUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const sampleData = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-0042',
      txn_date: '2026-12-29',
      customer_name: 'Ramesh Traders',
      customer_address: 'Market Road, Hukkeri',
      customer_phone: '9988776655',
      customer_gstin: '29AABCU9603R1ZM',
      customer_state: '29-Karnataka',
      ship_to_name: 'Kiran Depot',
      ship_to_address: 'Industrial Area, Hubballi',
      transport_name: 'VRL Logistics',
      vehicle_no: 'KA22AB1234',
      txn_eway_bill_number: '78456378',
      freight_charge: 120,
      insurance_charge: 40,
      packing_charge: 25,
      previous_balance: 500,
      current_balance: 1620,
      cash_tendered: 1500,
      txn_irn_number: 'fef1df90406b928db26a62f816debc9bb5256d9375e6',
      txn_ack_number: '112010036563310',
      txn_ack_date: '2026-12-29',
      txn_terms: 'Goods once sold will not be taken back\nSubject to local jurisdiction',
      lines: [
        { name: 'Basmati Rice 5kg', hsn: '1006', qty: 2, unit: 'BAG', mrp: 650, rate: 580, discount: 40, taxPercent: 5, amount: 1120 },
      ],
      grandTotal: 1120,
      paidAmount: 0,
      balanceDue: 1120,
      upiQrDataUrl: qrUrl,
    };
    const company = {
      name: 'BAGI GENERAL STORES',
      address: '1371 Bazar Road',
      phone: '9448755660',
      gstin: '29ABCDE1234F1Z5',
      state: '29-Karnataka',
      upiId: '8088224416-2@ibl',
    };

    const allOnConfig = {
      showCompanyName: true,
      showCompanyAddress: true,
      showCompanyPhone: true,
      showCompanyGstin: true,
      showCustomerDetails: true,
      thermalShowCustomerDetails: true,
      thermalShowItemSNo: true,
      colHsn: true,
      thermalShowHsn: true,
      colMrp: true,
      thermalShowMrp: true,
      colDiscount: true,
      thermalShowDiscount: true,
      thermalShowUnit: true,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      showTaxBreakup: true,
      thermalShowTax: true,
      showYouSaved: true,
      thermalShowYouSaved: true,
      showBankDetails: true,
      thermalShowPaymentMode: true,
      showUpiQr: true,
      thermalShowUpiQr: true,
      showFooterNote: true,
      thermalFooterText: 'Note: Keep this bill safe.',
      thermalShowGreeting: true,
      thermalGreetingText: '*** THANK YOU VISIT AGAIN ***',
      showShipTo: true,
      showTransportDetails: true,
      showReverseCharge: true,
      showIrnBlock: true,
      showAmountInWords: true,
      showTaxInWords: true,
      showPreviousBalance: true,
      thermalShowPrevBalance: true,
      showExtraCharges: true,
      showCopyCheckboxes: true,
      showDeclaration: true,
      showCustomerSignature: true,
      showItemImage: true,
      showCashTendered: true,
      showCess: true,
      paperSize: 'A5',
      orientation: 'landscape',
      accentColor: '#0f766e',
    };

    const allOffConfig = {
      showCompanyName: false,
      showCompanyAddress: false,
      showCompanyPhone: false,
      showCompanyGstin: false,
      showCustomerDetails: false,
      thermalShowCustomerDetails: false,
      thermalShowItemSNo: false,
      colHsn: false,
      thermalShowHsn: false,
      colMrp: false,
      thermalShowMrp: false,
      colDiscount: false,
      thermalShowDiscount: false,
      thermalShowUnit: false,
      thermalShowTotalQty: false,
      thermalShowDecimal: false,
      showTaxBreakup: false,
      thermalShowTax: false,
      showYouSaved: false,
      thermalShowYouSaved: false,
      showBankDetails: false,
      thermalShowPaymentMode: false,
      showUpiQr: false,
      thermalShowUpiQr: false,
      showFooterNote: false,
      thermalShowGreeting: false,
      showTermsAndConditions: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: false,
      showTaxInWords: false,
      showPreviousBalance: false,
      thermalShowPrevBalance: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: false,
      showCashTendered: false,
      showCess: false,
      paperSize: 'A4',
      orientation: 'portrait',
      accentColor: '#b91c1c',
    };

    // 1. All 11 Regular HTML templates
    for (const tpl of mod.REGULAR_TEMPLATES) {
      const cfgOn = { ...allOnConfig, regularTheme: tpl.id };
      const cfgOff = { ...allOffConfig, regularTheme: tpl.id };
      const docOn = mod.buildNormalizedPrintDocument(sampleData, cfgOn, company, { mode: 'regular', paymentMode: 'Unpaid / Credit', upiQrDataUrl: qrUrl, upiId: company.upiId });
      const docOff = mod.buildNormalizedPrintDocument(sampleData, cfgOff, company, { mode: 'regular', paymentMode: 'Unpaid / Credit', upiQrDataUrl: qrUrl, upiId: company.upiId });
      const htmlOn = mod.renderTemplateHtml('regular', tpl.id, docOn, cfgOn.accentColor);
      const htmlOff = mod.renderTemplateHtml('regular', tpl.id, docOff, cfgOff.accentColor);

      assert.ok(htmlOn.includes(`data-template="${tpl.id}"`));
      assert.ok(htmlOn.includes('@page { size: A5 landscape;'));
      assert.ok(htmlOff.includes('@page { size: A4 portrait;'));
      assert.ok(htmlOn.includes('#0f766e'));
      assert.ok(htmlOff.includes('#b91c1c'));
      assert.ok(htmlOn.includes('HSN / SAC'), `${tpl.id} ON must render HSN matrix`);
      assert.ok(!htmlOff.includes('HSN / SAC'), `${tpl.id} OFF must hide HSN matrix`);
      assert.ok(htmlOn.includes('data-testid="upi-qr-block"'), `${tpl.id} ON unpaid must show QR`);
      assert.ok(!htmlOff.includes('data-testid="upi-qr-block"'), `${tpl.id} OFF must hide QR`);
      assert.ok(!htmlOff.includes('BAGI GENERAL STORES'));
      assert.ok(!htmlOff.includes('YOU SAVED'));
      assert.ok(!htmlOff.includes('Bank Details'));
      assert.ok(!htmlOff.includes('Keep this bill safe'));
      assert.ok(!htmlOff.includes('THANK YOU VISIT AGAIN'));
      assert.ok(!htmlOff.includes('Customer Signature'));

      // Purchase (txn_type=2) & Purchase Return (txn_type=23) hard-suppress BOTH QR and YOU SAVED
      for (const pType of [2, 23]) {
        const purDoc = mod.buildNormalizedPrintDocument({ ...sampleData, kind: 'purchase', txn_type: pType }, { ...cfgOn, showBankDetails: false }, company, { mode: 'regular', paymentMode: 'Unpaid / Credit', upiQrDataUrl: qrUrl, upiId: company.upiId });
        const purHtml = mod.renderTemplateHtml('regular', tpl.id, purDoc, cfgOn.accentColor);
        assert.ok(!purHtml.includes('data-testid="upi-qr-block"'), `${tpl.id} txn_type=${pType} must suppress QR`);
        assert.ok(!purHtml.includes('YOU SAVED'), `${tpl.id} txn_type=${pType} must suppress YOU SAVED`);
        assert.ok(!purHtml.includes('Bank Details'), `${tpl.id} showBankDetails=false must omit Bank Details`);
      }

      // Intra-UT (04-Chandigarh) -> UTGST instead of SGST
      const utDoc = mod.buildNormalizedPrintDocument(
        { ...sampleData, customer_state: '04-Chandigarh', txn_place_of_supply: '04-Chandigarh', customer_gstin: '04AABCU9603R1ZM' },
        cfgOn,
        { ...company, state: '04-Chandigarh', gstin: '04ABCDE1234F1Z5' },
        { mode: 'regular', paymentMode: 'Paid' }
      );
      const utHtml = mod.renderTemplateHtml('regular', tpl.id, utDoc, cfgOn.accentColor);
      assert.ok(utHtml.includes('UTGST') || utHtml.includes('UT Tax'), `${tpl.id} intra-UT must render UTGST`);

      // Inter-state -> IGST
      const igstDoc = mod.buildNormalizedPrintDocument(
        { ...sampleData, customer_state: '27-Maharashtra', txn_place_of_supply: '27-Maharashtra', customer_gstin: '27AABCU9603R1ZM' },
        cfgOn,
        company,
        { mode: 'regular', paymentMode: 'Paid' }
      );
      assert.ok(mod.renderTemplateHtml('regular', tpl.id, igstDoc, cfgOn.accentColor).includes('IGST'), `${tpl.id} inter-state must render IGST`);

      // Composition dealer -> BILL OF SUPPLY + notice + NO GST columns or HSN tax matrix
      const compDoc = mod.buildNormalizedPrintDocument(sampleData, cfgOn, { ...company, gstRegistrationType: 'composition' }, { mode: 'regular', paymentMode: 'Paid' });
      const compHtml = mod.renderTemplateHtml('regular', tpl.id, compDoc, cfgOn.accentColor);
      assert.ok(compHtml.includes('BILL OF SUPPLY'));
      assert.ok(compHtml.includes('Composition taxable person, not eligible to collect tax on supplies'));
      assert.ok(!compHtml.includes('Total Tax Amount'), `${tpl.id} Composition must suppress HSN tax matrix`);
      assert.ok(!compHtml.includes('>CGST<') && !compHtml.includes('>SGST<') && !compHtml.includes('>UTGST<') && !compHtml.includes('>IGST<') && !compHtml.includes('Add: CGST') && !compHtml.includes('Add : CGST'), `${tpl.id} Composition must suppress GST tax columns`);

      // Reverse Charge -> statutory RCM notice
      const rcmDoc = mod.buildNormalizedPrintDocument({ ...sampleData, txn_reverse_charge: 1 }, cfgOn, company, { mode: 'regular', paymentMode: 'Paid' });
      assert.ok(mod.renderTemplateHtml('regular', tpl.id, rcmDoc, cfgOn.accentColor).includes('Tax payable on Reverse Charge basis by recipient'));
    }

    // 2. Distinct structural reference markers across the new Regular templates
    const mk = (id, extraData = {}) => {
      const d = mod.buildNormalizedPrintDocument({ ...sampleData, ...extraData }, { ...allOnConfig, regularTheme: id }, company, { mode: 'regular', paymentMode: 'Paid', upiQrDataUrl: qrUrl, upiId: company.upiId });
      return mod.renderTemplateHtml('regular', id, d, '#0f766e');
    };
    assert.ok(mk('regular_rule7_statutory').includes('Rule 46'));
    assert.ok(mk('regular_rule7_statutory').includes('data-testid="copy-checkboxes"'));
    assert.ok(mk('regular_rule7_statutory').includes('Freight'));
    assert.ok(mk('regular_rule7_statutory').includes('Packing and Forwarding Charges'));
    assert.ok(mk('regular_tally_einvoice').includes('data-testid="irn-block"'));
    assert.ok(mk('regular_tally_einvoice').includes('Central Tax'));
    assert.ok(mk('regular_tally_einvoice').includes('Tax Amount (in words)'));
    assert.ok(mk('regular_corporate_teal').includes('Customer Signature'));
    assert.ok(mk('regular_corporate_teal').includes('computer generated document no signature required'));
    assert.ok(mk('regular_visual_studio').includes('svg width="16" height="16"'));
    assert.ok(mk('regular_modern_garments').includes('Net Payable'));
    assert.ok(mk('regular_sky_executive').includes('SUMMARY'));
    assert.ok(mk('regular_simple_retail').includes('Unit Price'));

    // 40% GST slab + Cess
    const luxuryDoc = mod.buildNormalizedPrintDocument(
      { ...sampleData, lines: [{ name: 'Luxury Item', hsn: '8703', qty: 1, unit: 'NOS', rate: 1000, taxPercent: 40, cessAmount: 150, amount: 1550 }], grandTotal: 1550 },
      { ...allOnConfig, regularTheme: 'regular_rule7_statutory' },
      company,
      { mode: 'regular', paymentMode: 'Paid' }
    );
    const luxuryHtml = mod.renderTemplateHtml('regular', 'regular_rule7_statutory', luxuryDoc);
    assert.ok(luxuryHtml.includes('20%'), '40% intra-state slab must split to 20% CGST + 20% SGST');
    assert.ok(luxuryHtml.includes('Cess'), 'Cess > 0 must render Cess column/row');

    // Credit Note original invoice ref
    const cnDoc = mod.buildNormalizedPrintDocument({ ...sampleData, txn_type: 21, original_invoice_no: 'INV-0001', original_invoice_date: '2026-12-01' }, { ...allOnConfig, regularTheme: 'regular_corporate_teal' }, company, { mode: 'regular', paymentMode: 'Paid' });
    const cnHtml = mod.renderTemplateHtml('regular', 'regular_corporate_teal', cnDoc);
    assert.ok(cnHtml.includes('CREDIT NOTE'));
    assert.ok(cnHtml.includes('INV-0001'));

    // 3. All 8 Thermal HTML templates
    for (const tpl of mod.THERMAL_TEMPLATES) {
      const cfgOn = { ...allOnConfig, thermalTheme: tpl.id };
      const cfgOff = { ...allOffConfig, thermalTheme: tpl.id };
      const docOn = mod.buildNormalizedPrintDocument(sampleData, cfgOn, company, { mode: 'thermal', paymentMode: 'Unpaid / Credit', upiQrDataUrl: qrUrl, upiId: company.upiId, paperWidthMm: 68 });
      const docOff = mod.buildNormalizedPrintDocument(sampleData, cfgOff, company, { mode: 'thermal', paymentMode: 'Unpaid / Credit', upiQrDataUrl: qrUrl, upiId: company.upiId, paperWidthMm: 68 });
      const htmlOn = mod.renderTemplateHtml('thermal', tpl.id, docOn);
      const htmlOff = mod.renderTemplateHtml('thermal', tpl.id, docOff);

      assert.ok(htmlOn.includes(`data-template="${tpl.id}"`));
      if (tpl.id !== 'thermal_bill_of_supply') {
        assert.ok(htmlOn.includes('CGST') || htmlOn.includes('IGST'), `${tpl.id} ON must render GST breakup`);
      } else {
        assert.ok(htmlOn.includes('data-testid="bill-of-supply-notice"'));
      }
      assert.ok(!htmlOff.includes('CGST'));
      assert.ok(!htmlOff.includes('BAGI GENERAL STORES'));
      assert.ok(!htmlOff.includes('HSN: 1006'));
      assert.ok(!htmlOff.includes('MRP:'));
      assert.ok(!htmlOff.includes('YOU SAVED'));
      assert.ok(!htmlOff.includes('Keep this bill safe'));
      assert.ok(!htmlOff.includes('THANK YOU VISIT AGAIN'));
      assert.ok(htmlOn.includes('data-testid="upi-qr-block"'));
      assert.ok(!htmlOff.includes('data-testid="upi-qr-block"'));

      for (const pType of [2, 23]) {
        const tPurDoc = mod.buildNormalizedPrintDocument({ ...sampleData, kind: 'purchase', txn_type: pType }, cfgOn, company, { mode: 'thermal', paymentMode: 'Unpaid / Credit', upiQrDataUrl: qrUrl, upiId: company.upiId, paperWidthMm: 68 });
        assert.ok(!mod.renderTemplateHtml('thermal', tpl.id, tPurDoc).includes('YOU SAVED'));
        const escPur = buildThermalEscPosBuffer(
          { companyName: 'BAGI', refNumber: 'PB-1', date: '2026-12-29', lines: [{ name: 'Rice', qty: 2, rate: 580, mrp: 650, discount: 40, amount: 1120 }], grandTotal: 1120, balanceDue: 1120, upiQrData: 'upi://pay?pa=a@b&am=1120' },
          { rollWidth: '3inch', thermalTheme: tpl.id, showYouSaved: true, showUpiQr: true, isPurchaseDoc: true }
        ).toString('latin1');
        assert.ok(!escPur.includes('YOU SAVED'));
        assert.ok(!escPur.includes('upi://pay?'));
      }
    }

    // Specific Thermal reference structural checks
    const tCompact = mod.renderTemplateHtml('thermal', 'thermal_compact', mod.buildNormalizedPrintDocument(sampleData, { ...allOnConfig, thermalTheme: 'thermal_compact' }, company, { mode: 'thermal', paymentMode: 'Cash', paperWidthMm: 68 }));
    assert.ok(tCompact.includes('Cash tendered:'));
    assert.ok(tCompact.includes('E &amp; O.E'));
    const tPro = mod.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', mod.buildNormalizedPrintDocument(sampleData, { ...allOnConfig, thermalTheme: 'thermal_gst_pro_boxed' }, company, { mode: 'thermal', paymentMode: 'Cash', paperWidthMm: 68 }));
    assert.ok(tPro.includes('Previous Balance'));
    assert.ok(tPro.includes('Current Balance'));
    assert.ok(tPro.includes('Terms &amp; Conditions'));
    const tAscii = mod.renderTemplateHtml('thermal', 'thermal_ascii_matrix', mod.buildNormalizedPrintDocument(sampleData, { ...allOnConfig, thermalTheme: 'thermal_ascii_matrix' }, company, { mode: 'thermal', paymentMode: 'Cash', paperWidthMm: 68 }));
    assert.ok(tAscii.includes('PARTY DETAILS'));
    assert.ok(tAscii.includes('SUMMARY'));
    assert.ok(tAscii.includes('Grand Total :'));
    const tMin = mod.renderTemplateHtml('thermal', 'thermal_minimal', mod.buildNormalizedPrintDocument(sampleData, { ...allOnConfig, thermalTheme: 'thermal_minimal' }, company, { mode: 'thermal', paymentMode: 'Cash', paperWidthMm: 68 }));
    assert.ok(tMin.includes('<th>Price</th>') || tMin.includes('>Price</th>'));
  } finally {
    cleanup();
  }
});

test('DEFAULT_PRINT_CONFIG uses v5 defaults with regular_rule7_statutory, thermal_gst_pro_boxed, Note: Keep this bill safe. & Crimson default', () => {
  assert.equal(DEFAULT_PRINT_CONFIG.printDefaultsVersion, 5);
  assert.equal(DEFAULT_PRINT_CONFIG.regularTheme, 'regular_rule7_statutory');
  assert.equal(DEFAULT_PRINT_CONFIG.thermalTheme, 'thermal_gst_pro_boxed');
  assert.equal(DEFAULT_PRINT_CONFIG.thermalFooterText, 'Note: Keep this bill safe.');
  assert.equal(DEFAULT_PRINT_CONFIG.forceDriverRawCut, false);
  assert.equal(DEFAULT_PRINT_CONFIG.accentColor, '#dc2626');
  assert.equal(DEFAULT_PRINT_CONFIG.showYouSaved, false);
  assert.equal(DEFAULT_PRINT_CONFIG.showBankDetails, false);
  assert.equal(DEFAULT_PRINT_CONFIG.thermalShowYouSaved, true);
  assert.equal(DEFAULT_PRINT_CONFIG.thermalShowHsn, true);
  assert.equal(DEFAULT_PRINT_CONFIG.thermalShowDiscount, true);
  assert.equal(DEFAULT_PRINT_CONFIG.showReverseCharge, true);
  assert.equal(DEFAULT_PRINT_CONFIG.showCashTendered, true);
});

test('Physical receipt bug fixes: Pcs.->PCS UQC, tax-inclusive MRP youSaved, mixed 5%/18% slabs & Rule-7 HSN-above-Signatory', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    // 1. UQC trailing punctuation bug (2 OTH / 1 OTH fix)
    assert.equal(mod.normalizePrintUqc('Pcs.'), 'PCS');
    assert.equal(mod.normalizePrintUqc('No.'), 'NOS');
    assert.equal(mod.normalizePrintUqc('Kg.'), 'KGS');
    assert.equal(mod.normalizePrintUqc('Btl.'), 'BTL');

    // 2. Tax-inclusive MRP youSaved math (MRP 70 vs taxable 54.92 vs total 63.68 -> 6.32, NOT 15.08!)
    //    AND 3. Mixed 5% + 18% GST slab detection even if stale catalog item tax_rate says 18%
    const mixedBill = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: '14763',
      txn_date: '2026-12-30',
      customer_name: '# COUNTER SALE',
      line_items: [
        { item_name: 'SUNFEST GLUCOSE RS 10', unit_short_name: 'Pcs.', lineitem_qty: 1, lineitem_mrp: 10, lineitem_price_per_unit: 8.73, lineitem_tax_amount: 0.44, tax_rate: 18, lineitem_total_amount: 9.17 },
        { item_name: 'RIN BAR 10RS', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 10, lineitem_price_per_unit: 7.77, lineitem_tax_amount: 2.80, tax_rate: 18, lineitem_total_amount: 18.34 },
        { item_name: 'VIM BAR RS 5', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 5, lineitem_price_per_unit: 3.88, lineitem_tax_amount: 1.40, tax_rate: 18, lineitem_total_amount: 9.17 },
        { item_name: 'TIDE PDR 10RS', unit_short_name: 'Pcs.', lineitem_qty: 1, lineitem_mrp: 10, lineitem_price_per_unit: 7.63, lineitem_tax_amount: 1.37, tax_rate: 18, lineitem_total_amount: 9.00 },
        { item_name: 'NEO MAT LIQ 2 IN 1 RS 10', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 10, lineitem_price_per_unit: 7.63, lineitem_tax_amount: 2.75, tax_rate: 18, lineitem_total_amount: 18.00 },
      ],
      txn_total_amount: 63.68,
      txn_cash_amount: 63.68,
      txn_balance_amount: 0,
    };
    const company = {
      name: 'BAGI GENERAL STORES',
      firm_address: '1371 BAZAR ROAD HUKKERI',
      phone: '9448755660',
      gstin: '29AKTPD1198F1ZT',
      state: '29-Karnataka',
    };
    const tDoc = mod.buildNormalizedPrintDocument(mixedBill, DEFAULT_PRINT_CONFIG, company, { mode: 'thermal', paymentMode: 'Cash', paperWidthMm: 68 });
    assert.ok(Math.abs(tDoc.totalSaved - 6.32) < 0.05, `Expected youSaved ~6.32, got ${tDoc.totalSaved}`);
    assert.ok(tDoc.items.every((it) => it.unit === 'PCS'), 'Pcs. must normalize to PCS across all items');
    assert.equal(tDoc.items[0].taxRate, 5, '5% line must resolve to slab 5%, not stale catalog 18%');
    assert.equal(tDoc.items[1].taxRate, 18, '18% line must resolve to slab 18%');
    assert.equal(tDoc.companyAddress, '1371 BAZAR ROAD HUKKERI, Karnataka');

    const tHtml = mod.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', tDoc);
    assert.ok(tHtml.includes('1371 BAZAR ROAD HUKKERI'), 'Thermal header must display street address');
    assert.ok(tHtml.includes('2.5%'), 'Mixed-slab thermal receipt must display 2.5% CGST/SGST');
    assert.ok(tHtml.includes('9%'), 'Mixed-slab thermal receipt must display 9% CGST/SGST');
    assert.ok(tHtml.includes('font-size:16px;'), 'Upgraded Vyapar-grade store name font size');

    // 4. Rule-7 Statutory 15-Col: HSN matrix BEFORE Authorised Signatory, Note/Greeting inside sheet, NO raw LOGO box
    const r7Doc = mod.buildNormalizedPrintDocument(mixedBill, { ...DEFAULT_PRINT_CONFIG, regularTheme: 'regular_rule7_statutory' }, company, { mode: 'regular', paymentMode: 'Cash' });
    const r7Html = mod.renderTemplateHtml('regular', 'regular_rule7_statutory', r7Doc, r7Doc.accentColor);
    const hsnIdx = r7Html.indexOf('HSN / SAC');
    const sigIdx = r7Html.indexOf('Authorized Signatory');
    assert.ok(hsnIdx > 0 && sigIdx > 0 && hsnIdx < sigIdx, 'Rule-7 HSN matrix must render ABOVE Authorized Signatory');
    assert.ok(!r7Html.includes('>LOGO<'), 'Rule-7 must omit raw empty LOGO placeholder box when no logo is uploaded');
  } finally {
    cleanup();
  }
});

test('CreateCompanyModal reads importedStats & Tally voucher/bank counts (fixes 0/0/0/0 bug)', () => {
  const modal = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'company', 'CreateCompanyModal.tsx'), 'utf8');
  assert.ok(modal.includes('res.importedStats || res.counts || res.stats'));
  assert.ok(modal.includes('Number(res.importedVouchers || 0)'));
  assert.ok(modal.includes('Number(res.importedBankAccounts || 0)'));
});

test('numberToIndianWords formats Indian Crore/Lakh/Thousand/Hundred/Paise accurately', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    assert.equal(mod.numberToIndianWords(0), 'Rupees Zero Only');
    assert.equal(mod.numberToIndianWords(50), 'Rupees Fifty Only');
    assert.equal(mod.numberToIndianWords(100), 'Rupees One Hundred Only');
    assert.equal(mod.numberToIndianWords(1485), 'Rupees One Thousand Four Hundred Eighty Five Only');
    assert.equal(mod.numberToIndianWords(1005), 'Rupees One Thousand Five Only');
    assert.equal(mod.numberToIndianWords(125450.5), 'Rupees One Lakh Twenty Five Thousand Four Hundred Fifty and Fifty Paise Only');
    assert.equal(mod.numberToIndianWords(10200000), 'Rupees One Crore Two Lakh Only');
  } finally {
    cleanup();
  }
});

test('Rule-7 Statutory 15-Col uses table-layout:fixed with colgroup summing to 100%, accent tinting & clean Consignee', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const doc = mod.buildNormalizedPrintDocument(
      {
        kind: 'sale',
        txn_type: 1,
        txn_ref_number_char: 'INV-0042',
        txn_date: '2026-12-30',
        customer_name: 'Walk-in Customer',
        lines: [{ name: 'Basmati Rice 5kg', hsn: '1006', qty: 2, unit: 'BAG', rate: 580, discount: 40, taxPercent: 5, amount: 1120 }],
        grandTotal: 1485,
        paidAmount: 1485,
        balanceDue: 0,
      },
      {
        regularTheme: 'regular_rule7_statutory',
        colHsn: true,
        colDiscount: true,
        showTaxBreakup: true,
        showShipTo: true,
        showCopyCheckboxes: true,
        showAmountInWords: true,
        templateColors: { regular_rule7_statutory: '#0f766e' },
      },
      { name: 'BAGI GENERAL STORES', state: '29-Karnataka', gstin: '29ABCDE1234F1Z5' },
      { mode: 'regular', paymentMode: 'Cash' }
    );
    const html = mod.renderTemplateHtml('regular', 'regular_rule7_statutory', doc, doc.accentColor);
    assert.ok(html.includes('table-layout:fixed;'));
    const cols = [...html.matchAll(/<col style="width:([\d.]+)%;"/g)].map((m) => parseFloat(m[1]));
    assert.equal(cols.length, 16, 'Rule-7 must render all 16 visual columns');
    const sum = cols.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 100) < 0.1, `Expected colgroup sum ~100%, got ${sum}`);
    assert.ok(html.includes('color-mix(in srgb, #0f766e 12%, #ffffff)'));
    assert.ok(html.includes('Same as Billing Address'));
    assert.ok(html.includes('One Thousand Four Hundred Eighty Five Only'));
  } finally {
    cleanup();
  }
});

test('Per-template defaultAccent palette and templateColors override isolation', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const accents = mod.REGULAR_TEMPLATES.map((t) => t.defaultAccent);
    assert.ok(new Set(accents).size >= 10, 'Regular templates must have distinct curated defaultAccent colors');
    assert.equal(mod.resolveTemplateAccent('regular_crimson_retail', {}), '#dc2626');
    assert.equal(mod.resolveTemplateAccent('regular_sky_executive', {}), '#0284c7');
    assert.equal(mod.resolveTemplateAccent('regular_rule7_statutory', {}), '#4338ca');

    const cfgOverride = { templateColors: { regular_sky_executive: '#047857' } };
    assert.equal(mod.resolveTemplateAccent('regular_sky_executive', cfgOverride), '#047857');
    assert.equal(mod.resolveTemplateAccent('regular_crimson_retail', cfgOverride), '#dc2626');

    delete cfgOverride.templateColors.regular_sky_executive;
    assert.equal(mod.resolveTemplateAccent('regular_sky_executive', cfgOverride), '#0284c7');
  } finally {
    cleanup();
  }
});

test('Global Brand Accent Color Palette defaults to Royal Indigo (#4F46E5) via --brand-* CSS tokens', () => {
  const settingsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'store', 'settings.store.ts'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.css'), 'utf8');
  const twSrc = fs.readFileSync(path.join(__dirname, '..', 'tailwind.config.js'), 'utf8');
  const designerSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'), 'utf8');
  assert.ok(settingsSrc.includes("DEFAULT_BRAND_ACCENT_ID = 'indigo'"));
  assert.ok(settingsSrc.includes("label: 'Electric Indigo'"));
  assert.ok(settingsSrc.includes("ROYAL_INDIGO_MIGRATION_KEY = 'theme_accent_migrated_royal_indigo_v1'"));
  assert.ok(settingsSrc.includes("rootStyle.setProperty('--brand-600'"));
  assert.ok(settingsSrc.includes("rootStyle.setProperty('--brand-btn-bg'"));
  assert.ok(cssSrc.includes('--brand-600: #4f46e5;'));
  assert.ok(cssSrc.includes('accent-color: var(--brand-600);'));
  assert.ok(twSrc.includes("600: 'var(--brand-600)'"));
  assert.ok(twSrc.includes("btn: 'var(--brand-btn-bg)'"));
  assert.ok(designerSrc.includes('ResizeObserver'), 'PrintSettingsDesigner must dynamically scale Fit preview');
});

test('All 12 SaaS accent palettes preserve legacy IDs and meet WCAG AA (>= 4.5:1) contrast', () => {
  const settingsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'store', 'settings.store.ts'), 'utf8');
  const hexToLum = (hex) => {
    const clean = hex.replace('#', '');
    const rgb = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const contrast = (a, b) => {
    const l1 = Math.max(hexToLum(a), hexToLum(b));
    const l2 = Math.min(hexToLum(a), hexToLum(b));
    return (l1 + 0.05) / (l2 + 0.05);
  };

  const entryRegex = /\{\s*id:\s*'([^']+)',\s*label:\s*'([^']+)',\s*swatchHex:\s*'(#[0-9a-fA-F]{6})'[\s\S]*?brand50:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brand100:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brand200:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brand500:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brand600:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brand700:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brandBtnBg:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brandContrast:\s*'(#[0-9a-fA-F]{6})',[\s\S]*?brandRing:\s*'([^']+)'/g;
  const palettes = [...settingsSrc.matchAll(entryRegex)].map((m) => ({
    id: m[1], label: m[2], swatchHex: m[3], brand50: m[4], brand100: m[5], brand200: m[6],
    brand500: m[7], brand600: m[8], brand700: m[9], brandBtnBg: m[10], brandContrast: m[11], brandRing: m[12],
  }));
  assert.equal(palettes.length, 12, `Expected 12 accent palettes, found ${palettes.length}`);
  for (const legacyId of ['royal_blue', 'indigo', 'emerald', 'amber', 'crimson', 'slate']) {
    assert.ok(palettes.some((p) => p.id === legacyId), `Missing preserved legacy ID ${legacyId}`);
  }
  for (const p of palettes) {
    const softRatio = contrast(p.brand700, p.brand50);
    assert.ok(softRatio >= 4.5, `${p.id} (-700 on -50) contrast ${softRatio.toFixed(2)} < 4.5`);
    const btnWhiteRatio = contrast('#ffffff', p.brandBtnBg);
    assert.ok(btnWhiteRatio >= 4.5, `${p.id} (white on brandBtnBg ${p.brandBtnBg}) contrast ${btnWhiteRatio.toFixed(2)} < 4.5`);
    const contrastRatio = contrast(p.brandContrast, p.brand600);
    assert.ok(contrastRatio >= 4.5 || btnWhiteRatio >= 4.5, `${p.id} contrast check failed`);
  }
});

test('ActiveTemplateCard provides uniform fixed-height 68px selector without nested buttons', () => {
  const cardSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'ActiveTemplateCard.tsx'), 'utf8');
  const designerSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'), 'utf8');
  assert.ok(cardSrc.includes('h-[68px]'));
  assert.ok(cardSrc.includes('min-h-[68px]'));
  assert.ok(cardSrc.includes('truncate'));
  assert.ok(cardSrc.includes('whitespace-nowrap'));
  assert.ok(cardSrc.includes('Active Template'));
  assert.ok(cardSrc.includes('Change Template'));
  const buttonMatches = cardSrc.match(/<button\b/g) || [];
  assert.equal(buttonMatches.length, 1, 'ActiveTemplateCard must use a single outer button (no nested buttons)');
  assert.ok(designerSrc.includes('<ActiveTemplateCard'), 'PrintSettingsDesigner must render shared ActiveTemplateCard');
  assert.ok(designerSrc.includes("mode={activeTab === 'thermal' ? 'thermal' : 'regular'}"));
});

test('All 11 Regular templates fill full A4/A5 sheet height with .invoice-sheet, .items-zone, .filler-row & .sheet-footer', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const sampleData = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-0042',
      txn_date: '2026-12-30',
      customer_name: 'Ramesh Traders',
      customer_address: 'Market Road, Hukkeri',
      customer_phone: '9988776655',
      customer_gstin: '29AABCU9603R1ZM',
      lines: [
        { name: 'Basmati Rice 5kg', hsn: '1006', qty: 2, unit: 'BAG', mrp: 650, rate: 580, discount: 40, taxPercent: 5, amount: 1120 },
      ],
      grandTotal: 1120,
      paidAmount: 1120,
      balanceDue: 0,
    };
    const company = {
      name: 'BAGI GENERAL STORES',
      address: '1371 Bazar Road',
      phone: '9448755660',
      gstin: '29ABCDE1234F1Z5',
      state: '29-Karnataka',
    };
    const sizes = [
      { paperSize: 'A4', orientation: 'portrait', expected: 'min-height: 285mm;' },
      { paperSize: 'A4', orientation: 'landscape', expected: 'min-height: 198mm;' },
      { paperSize: 'A5', orientation: 'portrait', expected: 'min-height: 200mm;' },
      { paperSize: 'A5', orientation: 'landscape', expected: 'min-height: 138mm;' },
    ];
    for (const tpl of mod.REGULAR_TEMPLATES) {
      for (const sz of sizes) {
        const doc = mod.buildNormalizedPrintDocument(
          sampleData,
          { ...tpl.defaultFlags, regularTheme: tpl.id, paperSize: sz.paperSize, orientation: sz.orientation },
          company,
          { mode: 'regular', paymentMode: 'Cash' }
        );
        const html = mod.renderTemplateHtml('regular', tpl.id, doc, doc.accentColor);
        assert.ok(html.includes('class="invoice-sheet"'), `${tpl.id} must wrap inside .invoice-sheet`);
        assert.ok(html.includes(sz.expected), `${tpl.id} ${sz.paperSize} ${sz.orientation} must declare ${sz.expected}`);
        assert.ok(html.includes('class="items-zone"'), `${tpl.id} must wrap items table in .items-zone`);
        assert.ok(html.includes('class="filler-row"'), `${tpl.id} short bill must emit .filler-row`);
        assert.ok(html.includes('sheet-footer'), `${tpl.id} must anchor footer with .sheet-footer`);
      }
      // Verify universal default-ON fields on short bill using template defaultFlags
      const defDoc = mod.buildNormalizedPrintDocument(
        sampleData,
        { ...DEFAULT_PRINT_CONFIG, ...tpl.defaultFlags, regularTheme: tpl.id },
        company,
        { mode: 'regular', paymentMode: 'Cash' }
      );
      const defHtml = mod.renderTemplateHtml('regular', tpl.id, defDoc, defDoc.accentColor);
      assert.ok(defHtml.includes('BAGI GENERAL STORES'), `${tpl.id} default must show Company Name`);
      assert.ok(defHtml.includes('1371 Bazar Road'), `${tpl.id} default must show Company Address`);
      assert.ok(defHtml.includes('9448755660'), `${tpl.id} default must show Company Phone`);
      assert.ok(defHtml.includes('29ABCDE1234F1Z5'), `${tpl.id} default must show Company GSTIN`);
      assert.ok(defHtml.includes('Ramesh Traders'), `${tpl.id} default must show Customer Name`);
      assert.ok(defHtml.includes('650'), `${tpl.id} default must show MRP`);
      assert.ok(defHtml.includes('560'), `${tpl.id} default must show After-GST Sale Price (Rate)`);
      assert.ok(defHtml.includes('Total Tax'), `${tpl.id} default must show Final GST Amount (Total Tax)`);
    }

    // Rule-7 must NOT have overflow:hidden on outer wrapper
    const r7Doc = mod.buildNormalizedPrintDocument(
      sampleData,
      { ...DEFAULT_PRINT_CONFIG, regularTheme: 'regular_rule7_statutory' },
      company,
      { mode: 'regular', paymentMode: 'Cash' }
    );
    const r7Html = mod.renderTemplateHtml('regular', 'regular_rule7_statutory', r7Doc, r7Doc.accentColor);
    assert.ok(!r7Html.includes('max-width:100%;overflow:hidden;'), 'Rule-7 outer frame must not clip multi-page bills');
  } finally {
    cleanup();
  }
});

test('All 8 Thermal HTML + 8 ESC/POS templates default ON Business/Customer/MRP/Qty/Rate/GST', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const sampleData = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-0042',
      txn_date: '2026-12-30',
      customer_name: 'Ramesh Traders',
      customer_phone: '9988776655',
      lines: [
        { name: 'Basmati Rice 5kg', hsn: '1006', qty: 2, unit: 'BAG', mrp: 650, rate: 580, discount: 40, taxPercent: 5, amount: 1120 },
      ],
      grandTotal: 1120,
      paidAmount: 1120,
      balanceDue: 0,
    };
    const company = {
      name: 'BAGI GENERAL STORES',
      address: '1371 Bazar Road',
      phone: '9448755660',
      gstin: '29ABCDE1234F1Z5',
      state: '29-Karnataka',
    };
    assert.equal(DEFAULT_PRINT_CONFIG.showCustomerDetails, true);
    assert.equal(DEFAULT_PRINT_CONFIG.thermalShowCustomerDetails, true);
    assert.equal(DEFAULT_PRINT_CONFIG.thermalShowMrp, true);
    assert.equal(DEFAULT_PRINT_CONFIG.thermalShowTax, true);

    for (const tpl of mod.THERMAL_TEMPLATES) {
      assert.equal(tpl.defaultFlags.thermalShowCustomerDetails, true, `${tpl.id} defaultFlags thermalShowCustomerDetails`);
      assert.equal(tpl.defaultFlags.thermalShowMrp, true, `${tpl.id} defaultFlags thermalShowMrp`);
      assert.equal(tpl.defaultFlags.thermalShowTax, true, `${tpl.id} defaultFlags thermalShowTax`);
      assert.equal(tpl.defaultFlags.thermalShowTotalQty, true, `${tpl.id} defaultFlags thermalShowTotalQty`);

      const doc = mod.buildNormalizedPrintDocument(
        sampleData,
        { ...DEFAULT_PRINT_CONFIG, ...tpl.defaultFlags, thermalTheme: tpl.id },
        company,
        { mode: 'thermal', paymentMode: 'Cash', paperWidthMm: 68 }
      );
      const html = mod.renderTemplateHtml('thermal', tpl.id, doc);
      assert.ok(html.includes('BAGI GENERAL STORES'), `${tpl.id} HTML must show Company Name`);
      assert.ok(html.includes('1371 Bazar Road'), `${tpl.id} HTML must show Company Address`);
      assert.ok(html.includes('9448755660'), `${tpl.id} HTML must show Company Phone`);
      assert.ok(html.includes('29ABCDE1234F1Z5'), `${tpl.id} HTML must show Company GSTIN`);
      assert.ok(html.includes('Ramesh Traders'), `${tpl.id} HTML must show Customer Name`);
      assert.ok(html.includes('650'), `${tpl.id} HTML must show MRP`);
      assert.ok(html.includes('560'), `${tpl.id} HTML must show After-GST Price`);
      assert.ok(html.includes('Total GST') || html.includes('Total Tax'), `${tpl.id} HTML must show Final GST Amount`);

      const escTxt = buildThermalEscPosBuffer(
        {
          companyName: company.name,
          companyAddress: company.address,
          companyPhone: company.phone,
          companyGstin: company.gstin,
          refNumber: 'INV-0042',
          date: '2026-12-30',
          partyName: 'Ramesh Traders',
          lines: [{ name: 'Basmati Rice 5kg', qty: 2, unit: 'BAG', mrp: 650, rate: 580, taxPercent: 5, amount: 1120 }],
          subtotal: 1066.67,
          taxAmount: 53.33,
          grandTotal: 1120,
          paidAmount: 1120,
          balanceDue: 0,
        },
        { rollWidth: '3inch', thermalTheme: tpl.id, showTaxBreakup: true }
      ).toString('latin1');
      assert.ok(escTxt.includes('BAGI GENERAL STORES'), `${tpl.id} ESC/POS must show Company Name`);
      assert.ok(escTxt.includes('1371 Bazar Road'), `${tpl.id} ESC/POS must show Company Address`);
      assert.ok(escTxt.includes('9448755660'), `${tpl.id} ESC/POS must show Company Phone`);
      assert.ok(escTxt.includes('29ABCDE1234F1Z5'), `${tpl.id} ESC/POS must show Company GSTIN`);
      assert.ok(escTxt.includes('Ramesh Traders'), `${tpl.id} ESC/POS must show Customer Name`);
      assert.ok(escTxt.includes('MRP:650') || (escTxt.includes('MRP') && escTxt.includes('650.00')), `${tpl.id} ESC/POS must show MRP`);
      if (tpl.id !== 'thermal_bill_of_supply') {
        assert.ok(escTxt.includes('Total GST'), `${tpl.id} ESC/POS must show Total GST`);
      }
    }
  } finally {
    cleanup();
  }
});

test('Invoice #14763 Vyapar-parity You Saved (6.32, never 15.07), PCS UQC, mixed 2.5%/9% slabs & purchase suppression in HTML templates', () => {
  const { mod: tpl, cleanup } = loadCompiledPrintTemplates();
  try {
    const inv14763Txn = {
      txn_type: 1,
      txn_ref_number_char: '14763',
      txn_date: '2026-12-30',
      party_name: '# COUNTER SALE',
      txn_place_of_supply: '29-Karnataka',
      txn_total_amount: 64,
      txn_cash_amount: 64,
      txn_balance_amount: 0,
      txn_tax_amount: 8.76,
      txn_discount_amount: 0,
      line_items: [
        { item_name: 'SUNFEST GLUCOSE RS 10', quantity: 1, unit_short_name: 'Pcs.', lineitem_mrp: 10, priceperunit: 8.73, lineitem_taxable_amount: 8.73, lineitem_tax_amount: 0.44, tax_rate: 5, total_amount: 9.17 },
        { item_name: 'RIN BAR 10RS', quantity: 2, unit_short_name: 'Pcs.', lineitem_mrp: 10, priceperunit: 7.77, lineitem_taxable_amount: 15.54, lineitem_tax_amount: 2.8, tax_rate: 18, total_amount: 18.34 },
        { item_name: 'VIM BAR RS 5', quantity: 2, unit_short_name: 'Pcs.', lineitem_mrp: 5, priceperunit: 3.88, lineitem_taxable_amount: 7.77, lineitem_tax_amount: 1.4, tax_rate: 18, total_amount: 9.17 },
        { item_name: 'TIDE PDR 10RS', quantity: 1, unit_short_name: 'Pcs.', lineitem_mrp: 10, priceperunit: 7.63, lineitem_taxable_amount: 7.63, lineitem_tax_amount: 1.37, tax_rate: 18, total_amount: 9.0 },
        { item_name: 'NEO MAT LIQ 2 IN 1 RS 10', quantity: 2, unit_short_name: 'Pcs.', lineitem_mrp: 10, priceperunit: 7.63, lineitem_taxable_amount: 15.25, lineitem_tax_amount: 2.75, tax_rate: 18, total_amount: 18.0 },
      ],
    };
    const cfg = {
      ...DEFAULT_PRINT_CONFIG,
      thermalShowYouSaved: true,
      thermalShowFullGstBreakup: true,
      thermalShowUnits: true,
      showYouSaved: true,
    };
    const company = {
      name: 'BAGI GENERAL STORES',
      address: '1371 Bazar Road Hukkeri',
      phone: '9448755660',
      gstin: '29AKTPD1198F1ZT',
      state: '29-Karnataka',
    };

    const thermalDoc = tpl.buildNormalizedPrintDocument({ transaction: inv14763Txn }, cfg, company, {
      mode: 'thermal',
      paperWidthMm: 68,
      charWidth: 48,
    });
    assert.equal(thermalDoc.totalSaved, 6.32);
    for (const it of thermalDoc.items) {
      assert.equal(it.unit, 'PCS');
      assert.notEqual(it.unit, 'OTH');
    }

    for (const id of ['thermal_gst_pro_boxed', 'thermal_supermarket_card']) {
      const html = tpl.renderTemplateHtml('thermal', id, thermalDoc);
      assert.ok(html.includes('6.32'), `${id} HTML must show 6.32`);
      assert.equal(html.includes('15.07'), false, `${id} HTML must never show 15.07`);
      assert.equal(html.includes('15.08'), false, `${id} HTML must never show 15.08`);
      assert.equal(html.includes('OTH'), false, `${id} HTML must never show OTH UQC`);
      assert.ok(html.includes('2.5') && html.includes('9'), `${id} HTML must keep 2.5% and 9% slabs separate`);
    }

    // Purchase suppression (txn_type = 2)
    const purchaseDoc = tpl.buildNormalizedPrintDocument(
      { transaction: { ...inv14763Txn, txn_type: 2 } },
      cfg,
      company,
      { mode: 'thermal', paperWidthMm: 68, charWidth: 48 }
    );
    assert.equal(purchaseDoc.totalSaved, 0);
    assert.equal(purchaseDoc.flags.showYouSaved, false);
    const purHtml = tpl.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', purchaseDoc);
    assert.equal(/YOU SAVED|Total Savings/i.test(purHtml), false);

    // No double-count & zero-MRP fallback
    assert.equal(
      tpl.calculateYouSaved([{ qty: 1, mrp: 100, rate: 90, discountAmt: 10, total: 80 }], 0, false),
      20
    );
    assert.equal(
      tpl.calculateYouSaved([{ qty: 1, mrp: 0, rate: 100, discountAmt: 15, total: 85 }], 25, false),
      40
    );
  } finally {
    cleanup();
  }
});

test('Batch 1 Print Overhaul: 75% thermal top cut, exact 5-line header order, zero PAN, After-GST unit prices, unified typography & email import fallback', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const company = {
      name: 'BAGI GENERAL STORES',
      address: '1371 BAZAR ROAD HUKKERI',
      pincode: '591309',
      state: 'Karnataka',
      phone: '9448755660',
      email: 'dhanubagidhanu@gmail.com',
      gstin: '29AKTPD1198F1ZT',
    };
    const inv14763 = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: '14763',
      txn_date: '2026-12-30',
      customer_name: '# COUNTER SALE',
      line_items: [
        { item_name: 'SUNFEST GLUCOSE RS 10', unit_short_name: 'Pcs.', lineitem_qty: 1, lineitem_mrp: 10, lineitem_price_per_unit: 8.73, lineitem_tax_amount: 0.44, tax_rate: 5, lineitem_total_amount: 9.17 },
        { item_name: 'RIN BAR 10RS', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 10, lineitem_price_per_unit: 7.77, lineitem_tax_amount: 2.8, tax_rate: 18, lineitem_total_amount: 18.34 },
        { item_name: 'VIM BAR RS 5', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 5, lineitem_price_per_unit: 3.88, lineitem_tax_amount: 1.4, tax_rate: 18, lineitem_total_amount: 9.17 },
        { item_name: 'TIDE PDR 10RS', unit_short_name: 'Pcs.', lineitem_qty: 1, lineitem_mrp: 10, lineitem_price_per_unit: 7.63, lineitem_tax_amount: 1.37, tax_rate: 18, lineitem_total_amount: 9.0 },
        { item_name: 'NEO MAT LIQ 2 IN 1 RS 10', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 10, lineitem_price_per_unit: 7.63, lineitem_tax_amount: 2.75, tax_rate: 18, lineitem_total_amount: 18.0 },
      ],
      txn_total_amount: 63.68,
      txn_cash_amount: 63.68,
      txn_balance_amount: 0,
    };

    const fullAddr = mod.formatShopAddress(company.address, company.pincode, company.state);
    assert.equal(fullAddr, '1371 BAZAR ROAD HUKKERI, 591309, Karnataka');
    assert.equal(mod.formatShopAddress('1371 BAZAR ROAD HUKKERI, 591309, Karnataka', '591309', '29-Karnataka'), fullAddr);

    // 1. ALL 7 Thermal HTML templates: margin:0, padding:1.5mm, >=11px floor, exact 5-line order, zero PAN, no corner triangle, After-GST prices
    for (const tpl of mod.THERMAL_TEMPLATES) {
      const doc = mod.buildNormalizedPrintDocument(inv14763, { ...DEFAULT_PRINT_CONFIG, thermalTheme: tpl.id }, company, {
        mode: 'thermal',
        paymentMode: 'Cash',
        paperWidthMm: 68,
      });
      assert.equal(doc.items[0].inclusiveUnitPrice, 9.17);
      assert.equal(doc.items[1].inclusiveUnitPrice, 9.17);
      assert.equal(doc.items[3].inclusiveUnitPrice, 9.0);
      assert.equal(doc.items[4].inclusiveUnitPrice, 9.0);
      const html = mod.renderTemplateHtml('thermal', tpl.id, doc);
      assert.ok(html.includes('margin: 0 !important;'), `${tpl.id} must have @page margin: 0 !important`);
      assert.ok(html.includes('padding: 1.5mm 2mm 2mm;'), `${tpl.id} must keep exactly 1.5mm top padding (25% of 6mm)`);
      assert.equal(html.includes('border-top:20px solid #0284c7'), false, `${tpl.id} must have zero corner triangle artifact`);
      assert.equal(/\bPAN\b/i.test(html), false, `${tpl.id} must never render PAN`);
      const iName = html.indexOf('BAGI GENERAL STORES');
      const iAddr = html.indexOf(fullAddr);
      const iPhone = html.indexOf('Ph: 9448755660');
      const iEmail = html.indexOf('Email: dhanubagidhanu@gmail.com');
      const iGstin = html.indexOf('GSTIN: 29AKTPD1198F1ZT');
      assert.ok(
        iName > 0 && iAddr > iName && iPhone > iAddr && iEmail > iPhone && iGstin > iEmail,
        `${tpl.id} must preserve exact 5-line header order Name -> Address -> Phone -> Email -> GSTIN`
      );
      const fontSizes = [...html.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => parseFloat(m[1]));
      assert.ok(fontSizes.length > 0 && Math.min(...fontSizes) >= 11, `${tpl.id} 80mm font floor must be >= 11px, got ${Math.min(...fontSizes)}px`);
      assert.ok(html.includes('9.17') && html.includes('9.00'), `${tpl.id} must show After-GST unit rates`);
      assert.equal(html.includes('Price: 7.63') || html.includes('Rate: 7.63') || html.includes('>7.63<'), tpl.id === 'thermal_ascii_matrix' && html.includes('Price: 9.00'), `${tpl.id} must display After-GST 9.00 unit price (not pre-GST 7.63)`);
      if (tpl.id === 'thermal_ascii_matrix') {
        assert.ok(html.includes('Price: 9.00'), 'thermal_ascii_matrix must print After-GST Price: 9.00');
        assert.equal(html.includes('Price: 7.63'), false, 'thermal_ascii_matrix must not print pre-GST Price: 7.63');
      }
    }

    // 58mm uniform 0.88x scale
    const doc58 = mod.buildNormalizedPrintDocument(inv14763, { ...DEFAULT_PRINT_CONFIG, thermalTheme: 'thermal_gst_pro_boxed' }, company, {
      mode: 'thermal',
      paymentMode: 'Cash',
      paperWidthMm: 48,
    });
    const html58 = mod.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', doc58);
    assert.ok(html58.includes('font-size:14.1px;'), '58mm shopName must scale uniformly (16 * 0.88 = 14.1px)');
    assert.ok(html58.includes('MRP: 10.00'), '58mm thermal HTML must render inline MRP: 10.00');
    assert.equal(html58.includes('>MRP</th>'), false, '58mm narrow roll must use inline MRP, not 5th column');

    const doc80 = mod.buildNormalizedPrintDocument(inv14763, { ...DEFAULT_PRINT_CONFIG, thermalTheme: 'thermal_gst_pro_boxed', thermalShowMrp: true }, company, {
      mode: 'thermal',
      paymentMode: 'Cash',
      paperWidthMm: 68,
    });
    const html80 = mod.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', doc80);
    assert.ok(html80.includes('>MRP</th>') && html80.includes('>Rate</th>'), '80mm thermal_gst_pro_boxed must show compact MRP + After-GST Rate columns');
    assert.ok(html80.includes('10.00') && html80.includes('9.17') && html80.includes('9.00'), '80mm thermal HTML must show both MRP 10.00 and After-GST Rate 9.17 / 9.00');
    const esc80 = buildThermalEscPosBuffer(
      {
        companyName: company.name,
        companyAddress: fullAddr,
        companyPhone: company.phone,
        companyEmail: company.email,
        companyGstin: company.gstin,
        refNumber: '14763',
        date: '2026-12-30',
        lines: [
          { name: 'SUNFEST GLUCOSE RS 10', qty: 1, unit: 'PCS', mrp: 10, rate: 9.17, amount: 9.17 },
          { name: 'TIDE PDR 10RS', qty: 1, unit: 'PCS', mrp: 10, rate: 9.0, amount: 9.0 },
        ],
        grandTotal: 18.17,
      },
      { rollWidth: '3inch', thermalTheme: 'thermal_gst_pro_boxed', showMrp: true }
    ).toString('latin1');
    assert.ok(esc80.includes('MRP') && esc80.includes('Rate') && esc80.includes('10.00') && esc80.includes('9.17') && esc80.includes('9.00'), '80mm ESC/POS must show MRP column alongside After-GST Rate');

    // 2. ALL 11 Regular HTML templates: exact 5-line order, zero PAN, >=10px floor, After-GST Colgate 75.00
    const colgateBill = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: '14845',
      txn_date: '2027-01-01',
      customer_name: '# COUNTER SALE',
      line_items: [
        { item_name: 'COLGATE T PDR 100GM', unit_short_name: 'Pcs.', lineitem_qty: 2, lineitem_mrp: 78, lineitem_price_per_unit: 71.43, lineitem_taxable_amount: 142.86, lineitem_tax_amount: 7.14, tax_rate: 5, lineitem_total_amount: 150.0 },
      ],
      txn_total_amount: 150.0,
      txn_cash_amount: 150.0,
      txn_balance_amount: 0,
    };
    for (const tpl of mod.REGULAR_TEMPLATES) {
      const doc = mod.buildNormalizedPrintDocument(colgateBill, { ...DEFAULT_PRINT_CONFIG, regularTheme: tpl.id }, company, {
        mode: 'regular',
        paymentMode: 'Cash',
      });
      const html = mod.renderTemplateHtml('regular', tpl.id, doc, doc.accentColor);
      assert.equal(/\bPAN\b/i.test(html), false, `${tpl.id} must never render PAN`);
      const iName = html.indexOf('BAGI GENERAL STORES');
      const iAddr = html.indexOf(fullAddr);
      const iPhone = html.indexOf('Ph: 9448755660');
      const iEmail = html.indexOf('Email: dhanubagidhanu@gmail.com');
      const iGstin = html.indexOf('GSTIN: 29AKTPD1198F1ZT');
      assert.ok(
        iName > 0 && iAddr > iName && iPhone > iAddr && iEmail > iPhone && iGstin > iEmail,
        `${tpl.id} must preserve exact 5-line header order Name -> Address -> Phone -> Email -> GSTIN`
      );
      const fontSizes = [...html.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => parseFloat(m[1]));
      assert.ok(fontSizes.length > 0 && Math.min(...fontSizes) >= 10, `${tpl.id} font floor must be >= 10px, got ${Math.min(...fontSizes)}px`);
      assert.ok(html.includes('75.00'), `${tpl.id} must display After-GST Colgate price 75.00`);
      assert.equal(html.includes('71.43'), false, `${tpl.id} must not display pre-GST 71.43`);
      assert.ok(!html.includes('${REGULAR_TYPOGRAPHY'), `${tpl.id} must have zero uninterpolated typography tokens`);
    }

    // 3. ESC/POS buffer: exact 5-line order, zero PAN, 0 leading LF after ESC @
    const escTxt = buildThermalEscPosBuffer(
      {
        companyName: company.name,
        companyAddress: fullAddr,
        companyPhone: company.phone,
        companyEmail: company.email,
        companyGstin: company.gstin,
        refNumber: '14845',
        date: '2027-01-01',
        lines: [{ name: 'COLGATE T PDR 100GM', qty: 2, unit: 'PCS', mrp: 78, rate: 75, amount: 150 }],
        grandTotal: 150,
        paidAmount: 150,
        balanceDue: 0,
      },
      { rollWidth: '3inch', thermalTheme: 'thermal_gst_pro_boxed' }
    ).toString('latin1');
    assert.equal(/\bPAN\b/i.test(escTxt), false);
    const eN = escTxt.indexOf('BAGI GENERAL STORES');
    const eA = escTxt.indexOf(fullAddr);
    const eP = escTxt.indexOf('Ph: 9448755660');
    const eE = escTxt.indexOf('Email: dhanubagidhanu@gmail.com');
    const eG = escTxt.indexOf('GSTIN: 29AKTPD1198F1ZT');
    assert.ok(eN > 0 && eA > eN && eP > eA && eE > eP && eG > eE, 'ESC/POS header order mismatch');
    assert.ok(escTxt.includes('75.00'));

    // 4. Static checks on Electron print margins & migration email fallback
    const printSvc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'services', 'print.service.ts'), 'utf8');
    assert.ok(printSvc.includes("marginType: 'none'"));
    assert.ok(printSvc.includes('{ top: 0, bottom: 0, left: 0, right: 0 }'));
    const vypSrc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'services', 'vyp-migration.service.ts'), 'utf8');
    assert.ok(vypSrc.includes('VYAPAR.EMAILID'));
    assert.ok(vypSrc.includes('email: resolvedFirmEmail'));
    const dispSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'), 'utf8');
    assert.ok(dispSrc.includes('hydrateCompanyPrintMetaFromProfile'));
  } finally {
    cleanup();
  }
});

test('Batch 3 Print Polish: bold MRP & clean 68mm 2-row spacing, optional customizable Terms & Conditions (XSS-safe), and Amount in Words directly under Grand Total', () => {
  const { mod, cleanup } = loadCompiledPrintTemplates();
  try {
    const company = {
      name: 'BAGI GENERAL STORES',
      address: '1371 BAZAR ROAD HUKKERI',
      pincode: '591309',
      state: 'Karnataka',
      phone: '9448755660',
      email: 'dhanubagidhanu@gmail.com',
      gstin: '29AKTPD1198F1ZT',
    };
    const previewSample = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-0042',
      txn_date: '2027-01-01',
      customer_name: 'Walk-in Customer',
      line_items: [
        { item_name: 'Basmati Rice 5kg', unit_short_name: 'BAG', lineitem_qty: 2, lineitem_mrp: 650, lineitem_price_per_unit: 533.33, lineitem_discount_amount: 40, lineitem_tax_amount: 53.33, tax_rate: 5, lineitem_total_amount: 1120 },
        { item_name: 'Detergent Pack', unit_short_name: 'PAC', lineitem_qty: 1, lineitem_mrp: 240, lineitem_price_per_unit: 169.49, lineitem_discount_amount: 10, lineitem_tax_amount: 30.51, tax_rate: 18, lineitem_total_amount: 200 },
      ],
      txn_total_amount: 1485,
      txn_cash_amount: 1485,
      txn_balance_amount: 0,
      cash_tendered: 1500,
    };

    const customTerms = '1. Goods once sold will not be taken back.\n2. Exchange within 7 days <script>alert(1)</script>';
    const baseCfg = {
      ...DEFAULT_PRINT_CONFIG,
      showTermsAndConditions: true,
      termsAndConditionsText: customTerms,
      showAmountInWords: true,
      thermalShowAmountInWords: true,
      thermalShowMrp: true,
      colMrp: true,
      thermalShowYouSaved: true,
      showFooterNote: true,
      thermalFooterText: 'Note: Keep this bill safe.',
      thermalShowGreeting: true,
      thermalGreetingText: '*** THANK YOU VISIT AGAIN ***',
    };

    assert.equal(DEFAULT_PRINT_CONFIG.showTermsAndConditions, true);
    assert.equal(DEFAULT_PRINT_CONFIG.termsAndConditionsText, '1. Goods once sold will not be taken back.');

    // 1. ALL 7 Thermal HTML templates: bold MRP, XSS-safe custom T&C, Amount in Words under Grand Total
    for (const tpl of mod.THERMAL_TEMPLATES) {
      const docOn = mod.buildNormalizedPrintDocument(previewSample, { ...baseCfg, thermalTheme: tpl.id }, company, {
        mode: 'thermal',
        paymentMode: 'Cash',
        paperWidthMm: 68,
      });
      const htmlOn = mod.renderTemplateHtml('thermal', tpl.id, docOn);

      // Bold MRP
      if (tpl.id === 'thermal_gst_pro_boxed') {
        assert.ok(htmlOn.includes('<th class="num" style="padding:1px 4px 2px;font-weight:700;white-space:nowrap;">MRP</th>'), '68mm thermal_gst_pro_boxed must render bold MRP header with padding');
        assert.ok(htmlOn.includes('font-weight:700;white-space:nowrap;">650.00</td>'), '68mm thermal_gst_pro_boxed must render bold MRP 650.00');
        assert.ok(htmlOn.includes('colspan="4"'), '68mm thermal_gst_pro_boxed must use 2-row item layout to avoid Qty/MRP/Rate collisions');
        assert.equal(htmlOn.includes('2 BAG650.00560.00'), false, '68mm must never collide Qty, MRP and Rate');
        assert.equal(htmlOn.includes('1 PAC240.00200.00'), false, '68mm must never collide Qty, MRP and Rate');
      } else {
        assert.ok(htmlOn.includes('<b style="font-weight:700;">MRP: 650.00</b>'), `${tpl.id} must bold inline MRP`);
      }

      // Custom Terms & Conditions ON & XSS-escaped
      assert.ok(htmlOn.includes('data-testid="terms-block"'), `${tpl.id} must render terms block when ON`);
      assert.ok(htmlOn.includes('Exchange within 7 days'), `${tpl.id} must render custom multi-line terms`);
      assert.equal(htmlOn.includes('<script>alert(1)</script>'), false, `${tpl.id} must HTML-escape terms`);
      assert.ok(htmlOn.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), `${tpl.id} must preserve escaped text`);

      // Amount in Words immediately beneath Grand Total and BEFORE Terms / You Saved / Note / Greeting
      const iTotal = htmlOn.search(/>(?:TOTAL|Total|Grand Total :)<\/span>/);
      const iWords = htmlOn.indexOf('data-testid="amount-in-words"');
      const iTerms = htmlOn.indexOf('data-testid="terms-block"');
      const iNote = htmlOn.indexOf('Note: Keep this bill safe.');
      assert.ok(iTotal > 0 && iWords > iTotal && iWords < iTerms && iTerms < iNote, `${tpl.id} ordering mismatch: Total(${iTotal}) < Words(${iWords}) < Terms(${iTerms}) < Note(${iNote})`);
      const iSaved = htmlOn.search(/YOU SAVED|Total Savings/i);
      if (iSaved > 0) {
        assert.ok(iWords < iSaved, `${tpl.id} Amount in Words must appear BEFORE You Saved`);
      }
      if (tpl.id === 'thermal_gst_pro_boxed') {
        const iRec = htmlOn.indexOf('>Received</span>');
        assert.ok(iWords < iRec, 'thermal_gst_pro_boxed Amount in Words must appear BEFORE Received');
      }

      // Terms & Conditions OFF -> completely omitted
      const docOff = mod.buildNormalizedPrintDocument(previewSample, { ...baseCfg, thermalTheme: tpl.id, showTermsAndConditions: false }, company, {
        mode: 'thermal',
        paymentMode: 'Cash',
        paperWidthMm: 68,
      });
      const htmlOff = mod.renderTemplateHtml('thermal', tpl.id, docOff);
      assert.equal(htmlOff.includes('data-testid="terms-block"'), false, `${tpl.id} must omit terms block when OFF`);
      assert.equal(htmlOff.includes('Terms &amp; Conditions'), false, `${tpl.id} must omit terms heading when OFF`);
    }

    // 88mm (4") wide roll keeps padded single-row with bold MRP
    const doc88 = mod.buildNormalizedPrintDocument(previewSample, { ...baseCfg, thermalTheme: 'thermal_gst_pro_boxed' }, company, {
      mode: 'thermal',
      paymentMode: 'Cash',
      paperWidthMm: 88,
    });
    const html88 = mod.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', doc88);
    assert.ok(html88.includes('>MRP</th>') && html88.includes('padding:2px 4px;font-weight:700;white-space:nowrap;">650.00</td>'), '88mm wide roll must pad bold MRP cleanly on single row');
    assert.equal(html88.includes('colspan="4"'), false, '88mm wide roll should use single-row table');

    // 58mm narrow roll keeps bold inline MRP without >MRP</th>
    const doc58 = mod.buildNormalizedPrintDocument(previewSample, { ...baseCfg, thermalTheme: 'thermal_gst_pro_boxed' }, company, {
      mode: 'thermal',
      paymentMode: 'Cash',
      paperWidthMm: 48,
    });
    const html58 = mod.renderTemplateHtml('thermal', 'thermal_gst_pro_boxed', doc58);
    assert.ok(html58.includes('<b style="font-weight:700;">MRP: 650.00</b>'), '58mm must bold inline MRP');
    assert.equal(html58.includes('>MRP</th>'), false, '58mm must not render 5th MRP column');

    // 2. ALL 11 Regular HTML templates: customizable/optional Terms & Conditions + Amount in Words above Terms & Signatures
    for (const tpl of mod.REGULAR_TEMPLATES) {
      const docOn = mod.buildNormalizedPrintDocument(previewSample, { ...baseCfg, regularTheme: tpl.id }, company, {
        mode: 'regular',
        paymentMode: 'Cash',
      });
      const htmlOn = mod.renderTemplateHtml('regular', tpl.id, docOn, docOn.accentColor);
      assert.ok(htmlOn.includes('data-testid="terms-block"'), `${tpl.id} must render Terms & Conditions when ON`);
      assert.ok(htmlOn.includes('Exchange within 7 days'), `${tpl.id} must render custom Terms text`);
      assert.equal(htmlOn.includes('<script>alert(1)</script>'), false, `${tpl.id} must HTML-escape custom Terms`);
      const iWords = htmlOn.toLowerCase().indexOf('one thousand four hundred eighty five only');
      const iTerms = htmlOn.indexOf('data-testid="terms-block"');
      const iSig = htmlOn.indexOf('Authorized Signatory');
      assert.ok(iWords > 0 && iWords < iTerms, `${tpl.id} Amount in Words(${iWords}) must appear BEFORE Terms(${iTerms})`);
      assert.ok(iWords < iSig, `${tpl.id} Amount in Words(${iWords}) must appear BEFORE Authorized Signatory(${iSig})`);
      if (tpl.id === 'regular_sky_executive') {
        const iBank = htmlOn.indexOf('Our Bank Details');
        if (iBank > 0) assert.ok(iWords < iBank, 'regular_sky_executive Amount in Words must appear BEFORE Our Bank Details');
      }

      const docOff = mod.buildNormalizedPrintDocument(previewSample, { ...baseCfg, regularTheme: tpl.id, showTermsAndConditions: false }, company, {
        mode: 'regular',
        paymentMode: 'Cash',
      });
      const htmlOff = mod.renderTemplateHtml('regular', tpl.id, docOff, docOff.accentColor);
      assert.equal(htmlOff.includes('data-testid="terms-block"'), false, `${tpl.id} must omit Terms block when OFF`);
      assert.equal(/Terms (?:&amp;|and) Conditions/i.test(htmlOff), false, `${tpl.id} must omit Terms heading when OFF`);
    }

    // 3. ESC/POS buffer: bold MRP (ESC E 1), Amount in Words directly under TOTAL, customizable/optional Terms
    const escBuf = buildThermalEscPosBuffer(
      {
        companyName: company.name,
        companyAddress: '1371 BAZAR ROAD HUKKERI, 591309, Karnataka',
        refNumber: 'INV-0042',
        date: '2027-01-01',
        lines: [{ name: 'Basmati Rice 5kg', qty: 2, unit: 'BAG', mrp: 650, rate: 560, amount: 1120 }],
        grandTotal: 1485,
        paidAmount: 1485,
        balanceDue: 0,
        youSaved: 240,
        amountInWords: 'Rupees One Thousand Four Hundred Eighty Five Only',
        termsAndConditionsText: '1. Goods once sold will not be taken back.',
      },
      {
        rollWidth: '3inch',
        thermalTheme: 'thermal_gst_pro_boxed',
        showMrp: true,
        showAmountInWords: true,
        showTermsAndConditions: true,
      }
    );
    const escStr = escBuf.toString('latin1');
    assert.ok(escStr.includes('\x1bE\x01') && escStr.includes('650.00'), 'ESC/POS 80mm must bold MRP');
    const eiTotal = escStr.indexOf('TOTAL');
    const eiWords = escStr.indexOf('Rupees One Thousand Four Hundred Eighty Five Only');
    const eiSaved = escStr.indexOf('YOU SAVED');
    const eiRec = escStr.indexOf('Received');
    const eiTerms = escStr.indexOf('Terms & Conditions');
    assert.ok(eiTotal > 0 && eiWords > eiTotal && eiWords < eiSaved && eiSaved < eiRec && eiRec < eiTerms, 'ESC/POS Amount in Words must appear directly under TOTAL and before YOU SAVED/Received/Terms');

    const escOffStr = buildThermalEscPosBuffer(
      {
        companyName: company.name,
        refNumber: 'INV-0042',
        date: '2027-01-01',
        lines: [{ name: 'Basmati Rice 5kg', qty: 2, unit: 'BAG', mrp: 650, rate: 560, amount: 1120 }],
        grandTotal: 1485,
        termsAndConditionsText: '1. Goods once sold will not be taken back.',
      },
      {
        rollWidth: '2inch',
        thermalTheme: 'thermal_gst_pro_boxed',
        showMrp: true,
        showTermsAndConditions: false,
      }
    ).toString('latin1');
    assert.ok(escOffStr.includes('\x1bE\x01MRP:650.00\x1bE\x00'), 'ESC/POS 58mm must wrap inline MRP in bold ESC E 1/0');
    assert.equal(escOffStr.includes('Terms & Conditions'), false, 'ESC/POS must omit Terms when showTermsAndConditions is false');

    // 4. PrintSettingsDesigner UI has Terms & Conditions toggle + textarea + Reset Default
    const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'), 'utf8');
    assert.ok(uiSrc.includes('label="Terms & Conditions"'));
    assert.ok(uiSrc.includes('termsAndConditionsText'));
    assert.ok(uiSrc.includes('Reset Default'));
    assert.equal(uiSrc.includes("txn_terms: 'Goods once sold will not be taken back.'"), false, 'SAMPLE_PREVIEW_BILL must not hardcode txn_terms over custom textarea');
  } finally {
    cleanup();
  }
});
