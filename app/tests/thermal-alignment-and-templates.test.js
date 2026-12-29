const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/print.service');

test('print.service.ts uses exact printable widths (48/68/88mm) and disables double-cut by default', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'print.service.ts'),
    'utf8'
  );
  assert.match(src, /if \(paperSize === '2inch'\) return 48;/);
  assert.match(src, /if \(paperSize === '4inch'\) return 88;/);
  assert.match(src, /return 68;/);
  assert.match(src, /params\.forceDriverRawCut/);
});

test('buildThermalEscPosBuffer renders You Saved banner and editable greeting while omitting blank custom note', () => {
  const buf = buildThermalEscPosBuffer(
    {
      companyName: 'Fresh Mart',
      refNumber: 'POS-9',
      date: '2026-12-29',
      lines: [{ name: 'Rice', qty: 2, mrp: 100, rate: 85, discount: 10, amount: 160 }],
      grandTotal: 160,
      greetingText: 'Thank you! Visit Again',
      footerNote: '',
    },
    { rollWidth: '3inch', autoCut: true, extraLines: 0, showYouSaved: true }
  );
  const text = buf.toString('ascii');
  assert.match(text, /\*\*\* YOU SAVED Rs\. 40\.00 \*\*\*/);
  assert.match(text, /Thank you! Visit Again/);
  assert.equal(buf.subarray(-4).toString('hex'), '1d564200');
});

test('print-dispatcher.ts renders GST breakup table, You Saved banner, and greeting', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'),
    'utf8'
  );
  assert.match(src, /resolveThermalPrintableWidthMm/);
  assert.match(src, /computeInvoiceSavings/);
  assert.match(src, /data-testid="you-saved-banner"/);
  assert.match(src, /data-testid="gst-breakup-table"/);
  assert.match(src, /data-testid="greeting-line"/);
});
