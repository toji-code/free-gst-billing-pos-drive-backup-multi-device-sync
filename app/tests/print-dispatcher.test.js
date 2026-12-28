const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('print.store.ts loadConfig strips base64 logoDataUrl and signatureDataUrl before caching in localStorage', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'store', 'print.store.ts'), 'utf8');
  assert.match(src, /const lightCfg = \{ \.\.\.merged, logoDataUrl: '', signatureDataUrl: '' \};/);
  assert.doesNotMatch(src, /localStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(merged\)\)/);
});

test('print.ipc.ts exposes canonical print:getPrinters and removes duplicate print:listPrinters', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'ipc', 'print.ipc.ts'), 'utf8');
  assert.match(src, /ipcMain\.handle\('print:getPrinters'/);
  assert.doesNotMatch(src, /ipcMain\.handle\('print:listPrinters'/);
});

test('print-dispatcher.ts routes thermal+escpos to printEscPos and normal to printDirectHtml with zero hardcoded notes', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'), 'utf8');
  assert.match(src, /config\.thermalEngine === 'escpos'/);
  assert.match(src, /apiAny\.printEscPos\(/);
  assert.match(src, /apiAny\.printDirectHtml\(/);
  assert.doesNotMatch(src, /Deliver before 6 PM/i);
  assert.doesNotMatch(src, /warehouse gate 2/i);
});

test('UniversalPrintPreviewModal.tsx eliminates preview UI and noisy Sent-to-printer banner', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'print', 'UniversalPrintPreviewModal.tsx'),
    'utf8'
  );
  assert.match(src, /dispatchPrint\(/);
  assert.doesNotMatch(src, /Sent \$\{title\} to/);
  assert.doesNotMatch(src, /universal-print-document-root/);
});
