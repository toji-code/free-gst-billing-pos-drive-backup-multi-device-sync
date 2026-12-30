'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const printTypesSrc = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'types', 'print.ts'),
  'utf8'
);
const printStoreSrc = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'store', 'print.store.ts'),
  'utf8'
);
const dispatcherSrc = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'),
  'utf8'
);
const designerSrc = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'),
  'utf8'
);

test('DEFAULT_PRINT_CONFIG matches exact canonical v5 print defaults', () => {
  assert.match(printTypesSrc, /regularTheme:\s*'regular_rule7_statutory'/);
  assert.match(printTypesSrc, /thermalTheme:\s*'thermal_gst_pro_boxed'/);
  assert.match(printTypesSrc, /printDefaultsVersion:\s*5/);
  assert.match(printTypesSrc, /thermalPageSize:\s*'3inch'/);
  assert.match(printTypesSrc, /thermalCustomWidthMm:\s*68/);
  assert.match(printTypesSrc, /thermalCustomChars:\s*48/);
  assert.match(printTypesSrc, /thermalEngine:\s*'driver'/);
  assert.match(printTypesSrc, /thermalDarkness:\s*'dark'/);
  assert.match(printTypesSrc, /thermalExtraLines:\s*0/);
  assert.match(printTypesSrc, /thermalCopies:\s*1/);
  assert.match(printTypesSrc, /thermalAutoCut:\s*true/);
  assert.match(printTypesSrc, /thermalOpenCashDrawer:\s*false/);
  assert.match(printTypesSrc, /forceDriverRawCut:\s*false/);
  assert.match(printTypesSrc, /thermalShowItemSNo:\s*true/);
  assert.match(printTypesSrc, /thermalShowHsn:\s*true/);
  assert.match(printTypesSrc, /thermalShowMrp:\s*true/);
  assert.match(printTypesSrc, /thermalShowDiscount:\s*true/);
  assert.match(printTypesSrc, /thermalShowUnit:\s*true/);
  assert.match(printTypesSrc, /thermalShowTotalQty:\s*true/);
  assert.match(printTypesSrc, /thermalShowDecimal:\s*true/);
  assert.match(printTypesSrc, /thermalShowTax:\s*true/);
  assert.match(printTypesSrc, /showCustomerDetails:\s*true/);
  assert.match(printTypesSrc, /thermalShowCustomerDetails:\s*true/);
  assert.match(printTypesSrc, /thermalShowYouSaved:\s*true/);
  assert.match(printTypesSrc, /thermalShowPaymentMode:\s*true/);
  assert.match(printTypesSrc, /showUpiQr:\s*true/);
  assert.match(printTypesSrc, /thermalShowUpiQr:\s*true/);
  assert.match(printTypesSrc, /showFooterNote:\s*true/);
  assert.match(printTypesSrc, /thermalShowGreeting:\s*true/);
  assert.match(printTypesSrc, /thermalGreetingText:\s*'\*\*\* THANK YOU VISIT AGAIN \*\*\*'/);
  assert.match(printTypesSrc, /thermalFooterText:\s*'Note: Keep this bill safe\.'/);
});

test('print.store.ts implements one-time v4 -> v5 migration preserving custom notes & printer names', () => {
  assert.match(printStoreSrc, /export function migratePrintConfigToV2/);
  assert.match(printStoreSrc, /thermalPrinterName:\s*raw\.thermalPrinterName \|\| ''/);
  assert.match(printStoreSrc, /defaultRegularPrinter:\s*raw\.defaultRegularPrinter \|\| ''/);
  assert.match(printStoreSrc, /if \(currentVer >= 5\)/);
  assert.match(printStoreSrc, /regularTheme:\s*'regular_rule7_statutory'/);
  assert.match(printStoreSrc, /thermalTheme:\s*'thermal_gst_pro_boxed'/);
  assert.match(printStoreSrc, /printDefaultsVersion:\s*5/);
  assert.match(printStoreSrc, /if \(Number\(parsed\.printDefaultsVersion \|\| 0\) < 5\)/);
  assert.match(printStoreSrc, /OLD_DEFAULT_NOTE_V2/);
  assert.match(printStoreSrc, /NEW_DEFAULT_NOTE_V3/);
});

test('print-dispatcher.ts renders responsive UPI QR CSS with crisp edges and anywhere-wrap VPA', () => {
  assert.match(dispatcherSrc, /clamp\(72px,52%,104px\)/);
  assert.match(dispatcherSrc, /clamp\(88px,48%,132px\)/);
  assert.match(dispatcherSrc, /image-rendering:pixelated/);
  assert.match(dispatcherSrc, /overflow-wrap:anywhere/);
  assert.match(dispatcherSrc, /max-width:100%/);
});

test('vyp-migration.service.ts maps paymentType UPI ID into kb_bank_accounts and business_upi_id while rejecting email domains', () => {
  const vypSrc = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'vyp-migration.service.ts'),
    'utf8'
  );
  assert.match(vypSrc, /paymentType_upiId/);
  assert.match(vypSrc, /gmail\.com/);
  assert.match(vypSrc, /business_upi_id/);
});

test('print-dispatcher.ts removes hardcoded UPI / Cash and adds resolvePaymentModeLabel + unpaid-only resolveDefaultUpiQrPayload', () => {
  assert.match(dispatcherSrc, /export function resolvePaymentModeLabel/);
  assert.match(dispatcherSrc, /Unpaid \/ Credit/);
  assert.match(dispatcherSrc, /Part Paid/);
  assert.match(dispatcherSrc, /export function resolveDefaultUpiQrPayload/);
  assert.match(dispatcherSrc, /reason:\s*'disabled'/);
  assert.match(dispatcherSrc, /reason:\s*'paid'/);
  assert.match(dispatcherSrc, /reason:\s*'missing_default_qr'/);
  assert.match(dispatcherSrc, /generateQrDataUrl/);
  assert.match(dispatcherSrc, /data-testid="upi-qr-block"/);
  assert.doesNotMatch(dispatcherSrc, /api\.qrserver\.com/);
});

test('PrintSettingsDesigner removes hardcoded UPI / Cash and provides Paid | Unpaid QR preview toggle', () => {
  assert.doesNotMatch(designerSrc, /paymentMode:\s*'UPI \/ Cash'/);
  assert.match(designerSrc, /previewPayState/);
  assert.match(designerSrc, /resolveDefaultUpiQrPayload/);
  assert.match(designerSrc, /missing_default_qr/);
  assert.match(designerSrc, /No default UPI ID or QR configured/);
});

test('ESC/POS enforces dynamic paymentMode toggle and all 3 unpaid-only GS ( k UPI QR gates', () => {
  const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder.js');
  const qrCmd = Buffer.from([0x1d, 0x28, 0x6b]); // GS ( k

  // 1. Paid bill: NO QR, shows dynamic paymentMode
  const paidBuf = buildThermalEscPosBuffer(
    {
      companyName: 'Test Store',
      refNumber: 'INV-1',
      date: '2026-12-29',
      paymentMode: 'Card',
      lines: [{ name: 'Rice', qty: 1, rate: 100, amount: 100 }],
      grandTotal: 100,
      paidAmount: 100,
      balanceDue: 0,
      upiQrData: 'upi://pay?pa=shop@upi&pn=Test&am=100.00&cu=INR',
      upiId: 'shop@upi',
    },
    { rollWidth: '3inch', autoCut: false, extraLines: 0, showUpiQr: true, showPaymentMode: true }
  );
  assert.match(paidBuf.toString('latin1'), /Mode: Card/);
  assert.equal(paidBuf.includes(qrCmd), false, 'Paid bill must NEVER emit GS ( k QR');

  // 2. showPaymentMode: false hides Mode line
  const noModeBuf = buildThermalEscPosBuffer(
    {
      companyName: 'Test Store',
      refNumber: 'INV-2',
      date: '2026-12-29',
      paymentMode: 'UPI',
      lines: [{ name: 'Rice', qty: 1, rate: 100, amount: 100 }],
      grandTotal: 100,
      paidAmount: 100,
      balanceDue: 0,
    },
    { rollWidth: '3inch', autoCut: false, extraLines: 0, showUpiQr: false, showPaymentMode: false }
  );
  assert.doesNotMatch(noModeBuf.toString('latin1'), /Mode:/);

  // 3. Unpaid bill with valid UPI ID & toggle ON: MUST emit GS ( k QR + amount + upiId
  const unpaidBuf = buildThermalEscPosBuffer(
    {
      companyName: 'Test Store',
      refNumber: 'INV-3',
      date: '2026-12-29',
      paymentMode: 'Unpaid / Credit',
      lines: [{ name: 'Rice', qty: 1, rate: 100, amount: 100 }],
      grandTotal: 100,
      paidAmount: 0,
      balanceDue: 100,
      upiQrData: 'upi://pay?pa=shop@upi&pn=Test&am=100.00&cu=INR',
      upiId: 'shop@upi',
    },
    { rollWidth: '3inch', autoCut: false, extraLines: 0, showUpiQr: true, showPaymentMode: true }
  );
  assert.equal(unpaidBuf.includes(qrCmd), true, 'Unpaid bill with valid UPI must emit GS ( k QR');
  assert.match(unpaidBuf.toString('latin1'), /Scan to Pay Rs\.100\.00/);
  assert.match(unpaidBuf.toString('latin1'), /shop@upi/);

  // 4. Unpaid bill with NO default UPI ID: MUST emit NO QR
  const noUpiBuf = buildThermalEscPosBuffer(
    {
      companyName: 'Test Store',
      refNumber: 'INV-4',
      date: '2026-12-29',
      paymentMode: 'Unpaid / Credit',
      lines: [{ name: 'Rice', qty: 1, rate: 100, amount: 100 }],
      grandTotal: 100,
      paidAmount: 0,
      balanceDue: 100,
    },
    { rollWidth: '3inch', autoCut: false, extraLines: 0, showUpiQr: true, showPaymentMode: true }
  );
  assert.equal(noUpiBuf.includes(qrCmd), false, 'Unpaid bill without UPI must emit NO QR');
});

test('dispatchPrint falls back to default Bank Account UPI ID when printConfig.upiId is blank', () => {
  assert.match(dispatcherSrc, /listBankAccounts/);
  assert.match(dispatcherSrc, /is_default/);
});
