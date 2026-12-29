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

test('DEFAULT_PRINT_CONFIG stays pinned at printDefaultsVersion: 3 with Note: Keep this bill safe.', () => {
  assert.equal(DEFAULT_PRINT_CONFIG.printDefaultsVersion, 3);
  assert.equal(DEFAULT_PRINT_CONFIG.thermalFooterText, 'Note: Keep this bill safe.');
  assert.equal(DEFAULT_PRINT_CONFIG.forceDriverRawCut, false);
});
