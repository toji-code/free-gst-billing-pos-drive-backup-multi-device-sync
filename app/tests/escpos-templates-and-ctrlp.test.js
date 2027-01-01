const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder');

const SAMPLE_DOC = {
  companyName: 'Sunrise Mart',
  companyAddress: 'MG Road',
  companyPhone: '9999999999',
  companyGstin: '29ABCDE1234F1Z5',
  title: 'TAX INVOICE',
  refNumber: 'POS-42',
  date: '2026-12-28',
  partyName: 'Walk-in',
  lines: [{ name: 'Soap Bar', hsn: '3401', qty: 2, rate: 40, amount: 80 }],
  taxAmount: 14.4,
  grandTotal: 94.4,
};

test('buildThermalEscPosBuffer produces distinct output for compact, detailed GST, bold header, and minimal themes', () => {
  const compact = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '80mm', thermalTheme: 'theme3' }).toString('ascii');
  const gst = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '80mm', thermalTheme: 'theme2' }).toString('ascii');
  const bold = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '80mm', thermalTheme: 'theme4' }).toString('ascii');
  const minimal = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '80mm', thermalTheme: 'theme1' }).toString('ascii');

  const minimalOff = buildThermalEscPosBuffer(SAMPLE_DOC, {
    rollWidth: '80mm',
    thermalTheme: 'theme1',
    showCompanyGstin: false,
    showCustomerDetails: false,
  }).toString('ascii');

  assert.match(gst, /GSTIN:/);
  assert.match(gst, /\[3401\]/);
  assert.match(gst, /CGST\+SGST/);
  // Default-ON: minimal shows Business GSTIN and Customer Party when toggles are omitted
  assert.match(minimal, /GSTIN:/);
  assert.match(minimal, /Party:/);
  // Explicit OFF: minimal hides GSTIN and Party cleanly
  assert.doesNotMatch(minimalOff, /GSTIN:/);
  assert.doesNotMatch(minimalOff, /Party:/);
  // theme4 (legacy Bold Storefront) now maps cleanly to Vyapar-style GST Tax Invoice Pro
  assert.match(bold, /SUNRISE MART\n.*MG Road\nPh: 9999999999\nGSTIN: 29ABCDE1234F1Z5\n-+\n.*TAX INVOICE/s);
  assert.notEqual(compact, gst);
  assert.notEqual(bold, minimal);
});

test('bgs:ctrl-p listeners are wired in ReportsView, POSSalesListView, and PurchasesListView', () => {
  for (const rel of [
    'src/features/reports/ReportsView.tsx',
    'src/features/pos/POSSalesListView.tsx',
    'src/features/purchases/PurchasesListView.tsx',
  ]) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.match(src, /addEventListener\('bgs:ctrl-p'/);
    assert.match(src, /removeEventListener\('bgs:ctrl-p'/);
  }
});

test('SettingsView and AppShell include responsive min-w-0 and horizontal tab strip classes', () => {
  const settings = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'settings', 'SettingsView.tsx'),
    'utf8'
  );
  assert.match(settings, /overflow-x-auto/);
  const shell = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'layout', 'AppShell.tsx'),
    'utf8'
  );
  assert.match(shell, /flex-1 flex flex-col min-w-0 overflow-hidden/);
});
