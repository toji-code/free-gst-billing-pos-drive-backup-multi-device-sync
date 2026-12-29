'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder');
const { DEFAULT_PRINT_CONFIG } = require('../dist-electron/src/types/print');

test('SettingsView widens expanded inner sidebar to lg:w-72 xl:w-[296px] while keeping lg:w-14 rail', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'SettingsView.tsx'), 'utf8');
  assert.ok(src.includes("isSettingsNavCollapsed ? 'lg:w-14' : 'lg:w-72 xl:w-[296px]'"));
  assert.ok(src.includes('overscroll-contain'));
});

test('PrintTemplateGalleryModal renders distinct data-preview-template cards for all 10 Regular & 7 Thermal templates', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintTemplateGalleryModal.tsx'), 'utf8');
  const allIds = [
    'regular_classic_gst',
    'regular_crimson_retail',
    'regular_corporate_teal',
    'regular_tally_einvoice',
    'regular_wave_premium',
    'regular_sky_executive',
    'regular_blueprint_grid',
    'regular_modern_garments',
    'regular_mono_laser',
    'regular_compact_a5',
    'thermal_gst_detailed',
    'thermal_compact',
    'thermal_bold_header',
    'thermal_minimal',
    'thermal_ascii_matrix',
    'thermal_supermarket_card',
    'thermal_gst_pro_boxed',
  ];
  for (const id of allIds) {
    assert.ok(src.includes(`data-preview-template="${id}"`), `Missing distinct gallery preview for ${id}`);
  }
  assert.equal(src.includes('Product A'), false, 'Must not use identical dummy Product A card');
});

test('print-templates engine wires all customization flags, real tax derivation, and unpaid-only QR testid', () => {
  const helpers = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'helpers.ts'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'index.ts'), 'utf8');
  const thermal = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'thermal', 'index.ts'), 'utf8');
  assert.ok(helpers.includes('export interface PrintToggleFlags'));
  assert.ok(helpers.includes('data-testid="upi-qr-block"'));
  assert.ok(helpers.includes('!doc.flags?.showTaxBreakup || !doc.hsnMatrix.rows.length'));
  assert.ok(helpers.includes('!doc.flags?.showUpiQr || doc.isPurchaseDoc || doc.balanceAmount <= 0.01'));
  assert.ok(index.includes('const flags: PrintToggleFlags'));
  assert.ok(index.includes('total - total / (1 + explicitTaxRate / 100)'));
  for (const flag of ['showCompanyName', 'showCompanyAddress', 'showCompanyPhone', 'showCompanyGstin', 'showItemSNo', 'showHsn', 'showMrp', 'showDiscount', 'showUnit', 'showTotalQty', 'showTaxBreakup', 'showYouSaved', 'showPaymentMode', 'showFooterNote', 'showGreeting']) {
    assert.ok(thermal.includes(`doc.flags.${flag}`), `Thermal renderer missing toggle gate for ${flag}`);
  }
  // Verify exact mode-specific PrintConfig keys (fixes image_4803b9.png HSN/MRP/Disc/Tax bug)
  assert.ok(index.includes('config?.thermalShowHsn'));
  assert.ok(index.includes('config?.thermalShowMrp'));
  assert.ok(index.includes('config?.thermalShowDiscount'));
  assert.ok(index.includes('config?.thermalShowTax'));
  assert.ok(index.includes('config?.thermalShowYouSaved'));
  assert.ok(index.includes('config?.colHsn'));
  assert.ok(index.includes('config?.colMrp'));
  assert.ok(index.includes('config?.colDiscount'));
  assert.ok(index.includes('config?.showTaxBreakup'));
  assert.ok(index.includes('config?.showYouSaved'));

  const designer = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'), 'utf8');
  assert.ok(designer.includes('Template Color / Accent'), 'Regular tab must expose Template Color / Accent picker');
  assert.ok(designer.includes('ACCENT_PRESETS'), 'Regular tab must render accent color presets');
  assert.ok(designer.includes('type="color"'), 'Regular tab must support custom color picker');
  assert.ok(designer.includes('listBankAccounts'), 'Preview must hydrate default Bank Details');
});

test('print-templates registry defines exactly 10 Regular and 7 Thermal unique templates', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'types.ts'), 'utf8');
  const regIds = [
    'regular_classic_gst',
    'regular_crimson_retail',
    'regular_corporate_teal',
    'regular_tally_einvoice',
    'regular_wave_premium',
    'regular_sky_executive',
    'regular_blueprint_grid',
    'regular_modern_garments',
    'regular_mono_laser',
    'regular_compact_a5',
  ];
  const thermIds = [
    'thermal_gst_detailed',
    'thermal_compact',
    'thermal_bold_header',
    'thermal_minimal',
    'thermal_ascii_matrix',
    'thermal_supermarket_card',
    'thermal_gst_pro_boxed',
  ];
  for (const id of regIds) assert.ok(src.includes(`id: '${id}'`), `Missing regular template ${id}`);
  for (const id of thermIds) assert.ok(src.includes(`id: '${id}'`), `Missing thermal template ${id}`);
});

test('All 7 Thermal templates produce distinct ESC/POS buffers and thermal_bold_header resets GS B 0', () => {
  const payload = {
    companyName: 'BAGI GENERAL STORES',
    companyAddress: '1371 Bazar Road, Hukkeri',
    companyPhone: '9448755660',
    companyGstin: '29ABCDE1234F1Z5',
    refNumber: 'INV-101',
    date: '2026-12-29',
    partyName: 'Ramesh Traders',
    lines: [
      { name: 'G & L 15gm Rs 30', qty: 2, unit: 'Pcs', rate: 30, mrp: 35, amount: 60 },
    ],
    grandTotal: 60,
    paidAmount: 60,
    balanceDue: 0,
    paymentMode: 'Cash',
    footerNote: 'Note: Keep this bill safe.',
    greetingText: '*** THANK YOU VISIT AGAIN ***',
  };

  const themes = [
    'thermal_gst_detailed',
    'thermal_compact',
    'thermal_bold_header',
    'thermal_minimal',
    'thermal_ascii_matrix',
    'thermal_supermarket_card',
    'thermal_gst_pro_boxed',
  ];
  const buffers = new Map();
  for (const theme of themes) {
    const buf = buildThermalEscPosBuffer(payload, {
      rollWidth: '3inch',
      thermalTheme: theme,
      autoCut: true,
      copies: 1,
    });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 40);
    buffers.set(theme, buf.toString('hex'));
  }

  assert.equal(new Set(buffers.values()).size, themes.length, 'All 7 thermal ESC/POS templates must produce distinct buffers');

  // Verify thermal_bold_header emits GS B 1 (1d 42 01) AND resets GS B 0 (1d 42 00)
  const boldHex = buffers.get('thermal_bold_header');
  assert.ok(boldHex.includes('1d4201'), 'thermal_bold_header must enable GS B 1');
  assert.ok(boldHex.includes('1d4200'), 'thermal_bold_header must reset GS B 0');
});

test('ESC/POS runtime toggle matrix honors every boolean flag across all 7 Thermal templates', () => {
  const payload = {
    companyName: 'BAGI GENERAL STORES',
    companyAddress: '1371 Bazar Road, Hukkeri',
    companyPhone: '9448755660',
    companyGstin: '29ABCDE1234F1Z5',
    refNumber: 'INV-101',
    date: '2026-12-29',
    partyName: 'Ramesh Traders',
    lines: [
      { name: 'Basmati Rice', hsn: '1006', qty: 2, unit: 'BAG', rate: 580, mrp: 650, discount: 40, amount: 1120 },
    ],
    subtotal: 1160,
    discountAmount: 40,
    taxAmount: 53.33,
    grandTotal: 1120,
    paidAmount: 0,
    balanceDue: 1120,
    paymentMode: 'Unpaid / Credit',
    footerNote: 'Note: Keep this bill safe.',
    greetingText: '*** THANK YOU VISIT AGAIN ***',
    upiId: '8088224416-2@ibl',
    upiQrData: 'upi://pay?pa=8088224416-2@ibl&pn=BAGI&am=1120',
  };

  const themes = [
    'thermal_gst_detailed',
    'thermal_compact',
    'thermal_bold_header',
    'thermal_minimal',
    'thermal_ascii_matrix',
    'thermal_supermarket_card',
    'thermal_gst_pro_boxed',
  ];

  for (const theme of themes) {
    const allOn = buildThermalEscPosBuffer(payload, {
      rollWidth: '3inch',
      thermalTheme: theme,
      showCompanyName: true,
      showCompanyAddress: true,
      showCompanyPhone: true,
      showCompanyGstin: true,
      showItemSNo: true,
      showHsn: true,
      showMrp: true,
      showDiscount: true,
      showUnit: true,
      showTotalQty: true,
      showDecimal: true,
      showTaxBreakup: true,
      showYouSaved: true,
      showPaymentMode: true,
      showUpiQr: true,
      showFooterNote: true,
      showGreeting: true,
    }).toString('latin1');

    const allOff = buildThermalEscPosBuffer(payload, {
      rollWidth: '3inch',
      thermalTheme: theme,
      showCompanyName: false,
      showCompanyAddress: false,
      showCompanyPhone: false,
      showCompanyGstin: false,
      showItemSNo: false,
      showHsn: false,
      showMrp: false,
      showDiscount: false,
      showUnit: false,
      showTotalQty: false,
      showDecimal: false,
      showTaxBreakup: false,
      showYouSaved: false,
      showPaymentMode: false,
      showUpiQr: false,
      showFooterNote: false,
      showGreeting: false,
    }).toString('latin1');

    assert.ok(allOn.includes('BAGI'), `${theme} ON must show company name`);
    assert.ok(!allOff.includes('BAGI GENERAL STORES'), `${theme} OFF must hide company name`);
    assert.ok(!allOff.includes('1371 Bazar'), `${theme} OFF must hide address`);
    assert.ok(!allOff.includes('9448755660'), `${theme} OFF must hide phone`);
    assert.ok(!allOff.includes('29ABCDE1234F1Z5'), `${theme} OFF must hide GSTIN`);
    assert.ok(!allOff.includes('MRP:'), `${theme} OFF must hide MRP`);
    assert.ok(!allOff.includes('1006'), `${theme} OFF must hide HSN`);
    assert.ok(!allOff.includes('Total Items / Qty'), `${theme} OFF must hide Total Qty`);
    assert.ok(!allOff.includes('YOU SAVED'), `${theme} OFF must hide You Saved`);
    assert.ok(!allOff.includes('Mode:'), `${theme} OFF must hide Payment Mode`);
    assert.ok(!allOff.includes('Keep this bill safe'), `${theme} OFF must hide Footer Note`);
    assert.ok(!allOff.includes('THANK YOU VISIT AGAIN'), `${theme} OFF must hide Greeting`);
    assert.ok(!allOff.includes('1120.00'), `${theme} OFF showDecimal=false must omit .00`);
    assert.ok(allOn.includes('1120.00'), `${theme} ON showDecimal=true must show .00`);
    assert.ok(allOn.includes('upi://pay?'), `${theme} ON unpaid must emit native GS ( k QR payload`);
    assert.ok(!allOff.includes('upi://pay?'), `${theme} OFF showUpiQr=false must omit QR payload`);
  }
});

test('DEFAULT_PRINT_CONFIG stays pinned at printDefaultsVersion: 3 with Note: Keep this bill safe. & Crimson default', () => {
  assert.equal(DEFAULT_PRINT_CONFIG.printDefaultsVersion, 3);
  assert.equal(DEFAULT_PRINT_CONFIG.thermalFooterText, 'Note: Keep this bill safe.');
  assert.equal(DEFAULT_PRINT_CONFIG.forceDriverRawCut, false);
  assert.equal(DEFAULT_PRINT_CONFIG.accentColor, '#dc2626');
  assert.equal(DEFAULT_PRINT_CONFIG.showYouSaved, false);
  assert.equal(DEFAULT_PRINT_CONFIG.showBankDetails, false);
});

test('CreateCompanyModal reads importedStats & Tally voucher/bank counts (fixes 0/0/0/0 bug)', () => {
  const modal = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'company', 'CreateCompanyModal.tsx'), 'utf8');
  assert.ok(modal.includes('res.importedStats || res.counts || res.stats'));
  assert.ok(modal.includes('Number(res.importedVouchers || 0)'));
  assert.ok(modal.includes('Number(res.importedBankAccounts || 0)'));
});

test('All 10 Regular templates render HSN/GST matrix & gallery includes Vyapar-style Color Picker', () => {
  const regSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-templates', 'regular', 'index.ts'), 'utf8');
  const hsnCalls = (regSrc.match(/\$\{renderHsnMatrixHtml\(/g) || []).length;
  assert.equal(hsnCalls, 10, `Expected all 10 Regular templates to render renderHsnMatrixHtml(), found ${hsnCalls}`);

  const gallerySrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintTemplateGalleryModal.tsx'), 'utf8');
  assert.ok(gallerySrc.includes('Template Color'));
  assert.ok(gallerySrc.includes('ACCENT_PRESETS'));
  assert.ok(gallerySrc.includes('onAccentChange'));
  assert.ok(gallerySrc.includes('accent={activeAccent}'));
});

test('Runtime HTML toggle-matrix: all 10 Regular + 7 Thermal templates honor every flag, accentColor, @page & QR gates', () => {
  const ts = require('typescript');
  const os = require('node:os');
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-tpl-rt-'));
  try {
    const baseDir = path.join(__dirname, '..', 'src', 'services', 'print-templates');
    const files = ['types.ts', 'helpers.ts', 'regular/index.ts', 'thermal/index.ts', 'index.ts'];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(baseDir, rel), 'utf8');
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

    const mod = require(path.join(tmpOut, 'index.js'));
    const sampleData = {
      kind: 'sale',
      txn_type: 1,
      txn_ref_number_char: 'INV-0042',
      txn_date: '2026-12-29',
      customer_name: 'Ramesh Traders',
      lines: [
        { name: 'Basmati Rice 5kg', hsn: '1006', qty: 2, unit: 'BAG', mrp: 650, rate: 580, discount: 40, taxPercent: 5, amount: 1120 },
      ],
      grandTotal: 1120,
      paidAmount: 0,
      balanceDue: 1120,
      upiQrDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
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
      thermalShowPaymentMode: true,
      showUpiQr: true,
      thermalShowUpiQr: true,
      showFooterNote: true,
      thermalFooterText: 'Note: Keep this bill safe.',
      thermalShowGreeting: true,
      thermalGreetingText: '*** THANK YOU VISIT AGAIN ***',
      paperSize: 'A5',
      orientation: 'landscape',
      accentColor: '#0f766e',
    };

    const allOffConfig = {
      showCompanyName: false,
      showCompanyAddress: false,
      showCompanyPhone: false,
      showCompanyGstin: false,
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
      thermalShowPaymentMode: false,
      showUpiQr: false,
      thermalShowUpiQr: false,
      showFooterNote: false,
      thermalShowGreeting: false,
      paperSize: 'A4',
      orientation: 'portrait',
      accentColor: '#b91c1c',
    };

    // All 10 Regular HTML templates
    for (const tpl of mod.REGULAR_TEMPLATES) {
      const cfgOn = { ...allOnConfig, regularTheme: tpl.id };
      const cfgOff = { ...allOffConfig, regularTheme: tpl.id };
      const docOn = mod.buildNormalizedPrintDocument(sampleData, cfgOn, company, { mode: 'regular', paymentMode: 'Unpaid / Credit', upiQrDataUrl: sampleData.upiQrDataUrl, upiId: company.upiId });
      const docOff = mod.buildNormalizedPrintDocument(sampleData, cfgOff, company, { mode: 'regular', paymentMode: 'Unpaid / Credit', upiQrDataUrl: sampleData.upiQrDataUrl, upiId: company.upiId });
      const htmlOn = mod.renderTemplateHtml('regular', tpl.id, docOn, cfgOn.accentColor);
      const htmlOff = mod.renderTemplateHtml('regular', tpl.id, docOff, cfgOff.accentColor);

      assert.ok(htmlOn.includes(`data-template="${tpl.id}"`));
      assert.ok(htmlOn.includes('@page { size: A5 landscape;'), `${tpl.id} must emit A5 landscape @page`);
      assert.ok(htmlOff.includes('@page { size: A4 portrait;'), `${tpl.id} must emit A4 portrait @page`);
      assert.ok(htmlOn.includes('#0f766e'), `${tpl.id} must apply accentColor #0f766e`);
      assert.ok(htmlOff.includes('#b91c1c'), `${tpl.id} must apply accentColor #b91c1c`);
      assert.ok(htmlOn.includes('HSN / SAC'), `${tpl.id} ON must render HSN matrix`);
      assert.ok(!htmlOff.includes('HSN / SAC'), `${tpl.id} OFF must hide HSN matrix`);
      assert.ok(htmlOn.includes('data-testid="upi-qr-block"'), `${tpl.id} ON unpaid must show QR`);
      assert.ok(!htmlOff.includes('data-testid="upi-qr-block"'), `${tpl.id} OFF must hide QR`);
      assert.ok(!htmlOff.includes('BAGI GENERAL STORES'), `${tpl.id} OFF must hide company name`);
      assert.ok(!htmlOff.includes('1371 Bazar Road'), `${tpl.id} OFF must hide address`);
      assert.ok(!htmlOff.includes('9448755660'), `${tpl.id} OFF must hide phone`);
      assert.ok(!htmlOff.includes('29ABCDE1234F1Z5'), `${tpl.id} OFF must hide GSTIN`);
      assert.ok(!htmlOff.includes('YOU SAVED'), `${tpl.id} OFF must hide You Saved`);
      assert.ok(!htmlOff.includes('Keep this bill safe'), `${tpl.id} OFF must hide footer note`);
      assert.ok(!htmlOff.includes('THANK YOU VISIT AGAIN'), `${tpl.id} OFF must hide greeting`);
      assert.ok(!htmlOff.includes('1,120.00'), `${tpl.id} OFF showDecimal=false must omit .00`);

      // Purchase doc (txn_type = 2) & Purchase Return (txn_type = 23) must NEVER render merchant collection QR or YOU SAVED
      for (const pType of [2, 23]) {
        const purDoc = mod.buildNormalizedPrintDocument({ ...sampleData, kind: 'purchase', txn_type: pType }, { ...cfgOn, showBankDetails: false }, company, { mode: 'regular', paymentMode: 'Unpaid / Credit', upiQrDataUrl: sampleData.upiQrDataUrl, upiId: company.upiId });
        const purHtml = mod.renderTemplateHtml('regular', tpl.id, purDoc, cfgOn.accentColor);
        assert.ok(!purHtml.includes('data-testid="upi-qr-block"'), `${tpl.id} txn_type=${pType} must never show merchant UPI QR`);
        assert.ok(!purHtml.includes('YOU SAVED'), `${tpl.id} txn_type=${pType} must never show YOU SAVED`);
        assert.ok(!purHtml.includes('Bank Details'), `${tpl.id} showBankDetails=false must omit Bank Details`);
      }
      const bankOnDoc = mod.buildNormalizedPrintDocument(sampleData, { ...cfgOn, showBankDetails: true }, company, { mode: 'regular', paymentMode: 'Paid', upiId: company.upiId });
      assert.ok(mod.renderTemplateHtml('regular', tpl.id, bankOnDoc, cfgOn.accentColor).includes('Bank Details'), `${tpl.id} showBankDetails=true must show Bank Details`);
    }

    // All 7 Thermal HTML templates
    for (const tpl of mod.THERMAL_TEMPLATES) {
      const cfgOn = { ...allOnConfig, thermalTheme: tpl.id };
      const cfgOff = { ...allOffConfig, thermalTheme: tpl.id };
      const docOn = mod.buildNormalizedPrintDocument(sampleData, cfgOn, company, { mode: 'thermal', paymentMode: 'Unpaid / Credit', upiQrDataUrl: sampleData.upiQrDataUrl, upiId: company.upiId, paperWidthMm: 68 });
      const docOff = mod.buildNormalizedPrintDocument(sampleData, cfgOff, company, { mode: 'thermal', paymentMode: 'Unpaid / Credit', upiQrDataUrl: sampleData.upiQrDataUrl, upiId: company.upiId, paperWidthMm: 68 });
      const htmlOn = mod.renderTemplateHtml('thermal', tpl.id, docOn);
      const htmlOff = mod.renderTemplateHtml('thermal', tpl.id, docOff);

      assert.ok(htmlOn.includes(`data-template="${tpl.id}"`));
      assert.ok(htmlOn.includes('CGST@2.5%'), `${tpl.id} ON must render GST breakup`);
      assert.ok(!htmlOff.includes('CGST@2.5%'), `${tpl.id} OFF must hide GST breakup`);
      assert.ok(!htmlOff.includes('BAGI GENERAL STORES'), `${tpl.id} OFF must hide company name`);
      assert.ok(!htmlOff.includes('1371 Bazar Road'), `${tpl.id} OFF must hide address`);
      assert.ok(!htmlOff.includes('9448755660'), `${tpl.id} OFF must hide phone`);
      assert.ok(!htmlOff.includes('29ABCDE1234F1Z5'), `${tpl.id} OFF must hide GSTIN`);
      assert.ok(!htmlOff.includes('HSN: 1006'), `${tpl.id} OFF must hide HSN`);
      assert.ok(!htmlOff.includes('MRP:'), `${tpl.id} OFF must hide MRP`);
      assert.ok(!htmlOff.includes('Disc:'), `${tpl.id} OFF must hide Discount`);
      assert.ok(!htmlOff.includes('YOU SAVED'), `${tpl.id} OFF must hide You Saved`);
      assert.ok(!htmlOff.includes('Keep this bill safe'), `${tpl.id} OFF must hide footer note`);
      assert.ok(!htmlOff.includes('THANK YOU VISIT AGAIN'), `${tpl.id} OFF must hide greeting`);
      assert.ok(htmlOn.includes('data-testid="upi-qr-block"'), `${tpl.id} ON unpaid must show QR`);
      assert.ok(!htmlOff.includes('data-testid="upi-qr-block"'), `${tpl.id} OFF must hide QR`);
      assert.ok(!htmlOff.includes('1,120.00'), `${tpl.id} OFF showDecimal=false must omit .00`);
      for (const pType of [2, 23]) {
        const tPurDoc = mod.buildNormalizedPrintDocument({ ...sampleData, kind: 'purchase', txn_type: pType }, cfgOn, company, { mode: 'thermal', paymentMode: 'Unpaid / Credit', upiQrDataUrl: sampleData.upiQrDataUrl, upiId: company.upiId, paperWidthMm: 68 });
        const tPurHtml = mod.renderTemplateHtml('thermal', tpl.id, tPurDoc);
        assert.ok(!tPurHtml.includes('YOU SAVED'), `${tpl.id} thermal txn_type=${pType} must never show YOU SAVED`);
      }
      const escPur = buildThermalEscPosBuffer(
        {
          companyName: 'BAGI GENERAL STORES',
          refNumber: 'PB-1',
          date: '2026-12-29',
          lines: [{ name: 'Rice', qty: 2, rate: 580, mrp: 650, discount: 40, amount: 1120 }],
          grandTotal: 1120,
        },
        { rollWidth: '3inch', thermalTheme: tpl.id, showYouSaved: true, isPurchaseDoc: true }
      ).toString('latin1');
      assert.ok(!escPur.includes('YOU SAVED'), `${tpl.id} ESC/POS isPurchaseDoc must never show YOU SAVED`);
    }
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
