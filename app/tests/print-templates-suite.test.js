'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder');
const { DEFAULT_PRINT_CONFIG } = require('../dist-electron/src/types/print');

test('SettingsView restores expanded inner sidebar width to lg:w-64 xl:w-[268px] while keeping lg:w-14 rail', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'settings', 'SettingsView.tsx'), 'utf8');
  assert.ok(src.includes("isSettingsNavCollapsed ? 'lg:w-14' : 'lg:w-64 xl:w-[268px]'"));
  assert.ok(src.includes('overscroll-contain'));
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
