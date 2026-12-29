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
