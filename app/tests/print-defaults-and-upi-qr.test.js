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

test('DEFAULT_PRINT_CONFIG matches exact canonical v2 thermal print defaults', () => {
  assert.match(printTypesSrc, /thermalTheme:\s*'theme2'/);
  assert.match(printTypesSrc, /printDefaultsVersion:\s*2/);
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
  assert.match(printTypesSrc, /thermalShowHsn:\s*false/);
  assert.match(printTypesSrc, /thermalShowMrp:\s*true/);
  assert.match(printTypesSrc, /thermalShowDiscount:\s*false/);
  assert.match(printTypesSrc, /thermalShowUnit:\s*true/);
  assert.match(printTypesSrc, /thermalShowTotalQty:\s*true/);
  assert.match(printTypesSrc, /thermalShowDecimal:\s*true/);
  assert.match(printTypesSrc, /thermalShowTax:\s*false/);
  assert.match(printTypesSrc, /thermalShowYouSaved:\s*true/);
  assert.match(printTypesSrc, /thermalShowPaymentMode:\s*true/);
  assert.match(printTypesSrc, /showUpiQr:\s*true/);
  assert.match(printTypesSrc, /thermalShowUpiQr:\s*true/);
  assert.match(printTypesSrc, /showFooterNote:\s*true/);
  assert.match(printTypesSrc, /thermalShowGreeting:\s*true/);
  assert.match(printTypesSrc, /thermalGreetingText:\s*'\*\*\* THANK YOU VISIT AGAIN \*\*\*'/);
  assert.match(printTypesSrc, /Note: Keep this bill safe\. Goods once sold will not be taken back or exchanged\./);
});

test('print.store.ts implements one-time printDefaultsVersion: 2 migration preserving printer names', () => {
  assert.match(printStoreSrc, /export function migratePrintConfigToV2/);
  assert.match(printStoreSrc, /thermalPrinterName:\s*raw\.thermalPrinterName \|\| ''/);
  assert.match(printStoreSrc, /defaultRegularPrinter:\s*raw\.defaultRegularPrinter \|\| ''/);
  assert.match(printStoreSrc, /if \(currentVer >= 2\)/);
  assert.match(printStoreSrc, /printDefaultsVersion:\s*2/);
  assert.match(printStoreSrc, /if \(Number\(parsed\.printDefaultsVersion \|\| 0\) < 2\)/);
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
