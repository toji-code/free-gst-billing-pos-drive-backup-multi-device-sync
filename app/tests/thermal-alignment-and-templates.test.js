const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildThermalEscPosBuffer } = require('../dist-electron/electron/services/escpos-builder');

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
  assert.match(src, /resolveActiveCompanyPrintMeta/);
});

test('PrintSettingsDesigner uses real company profile instead of hardcoded YOUR STORE NAME', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'),
    'utf8'
  );
  assert.doesNotMatch(src, /YOUR STORE NAME/);
  assert.doesNotMatch(src, /Main Market Road, City/);
  assert.match(src, /resolveActiveCompanyPrintMeta/);
  assert.match(src, /ActiveTemplateCard/);
  const cardSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'settings', 'ActiveTemplateCard.tsx'),
    'utf8'
  );
  assert.match(cardSrc, /Change Template/);
  assert.match(src, /Terms & Conditions/);
  assert.match(src, /label="Bill Note"/);
  assert.match(src, /Closing Greeting/);
});

test('ESC/POS prints Bill Note above Closing Greeting and deduplicates repeated greeting text', () => {
  const buf = buildThermalEscPosBuffer(
    {
      companyName: 'Real Mart',
      refNumber: 'INV-99',
      date: '2026-12-29',
      lines: [{ name: 'Rice', qty: 1, rate: 100, amount: 100 }],
      grandTotal: 100,
      footerNote: 'Note: Keep this bill safe.',
      greetingText: '*** THANK YOU VISIT AGAIN ***',
    },
    { rollWidth: '3inch', autoCut: false, extraLines: 0 }
  );
  const text = buf.toString('latin1');
  const noteIdx = text.indexOf('Note: Keep this bill safe.');
  const greetIdx = text.indexOf('*** THANK YOU VISIT AGAIN ***');
  assert.ok(noteIdx > -1 && greetIdx > -1 && noteIdx < greetIdx, 'Bill Note must render above Closing Greeting');

  const dupBuf = buildThermalEscPosBuffer(
    {
      companyName: 'Real Mart',
      refNumber: 'INV-100',
      date: '2026-12-29',
      lines: [{ name: 'Rice', qty: 1, rate: 100, amount: 100 }],
      grandTotal: 100,
      footerNote: '*** THANK YOU VISIT AGAIN ***',
      greetingText: '*** THANK YOU VISIT AGAIN ***',
    },
    { rollWidth: '3inch', autoCut: false, extraLines: 0 }
  );
  const dupText = dupBuf.toString('latin1');
  const matches = dupText.match(/THANK YOU VISIT AGAIN/g) || [];
  assert.equal(matches.length, 1, 'Greeting must render only once');
});

test('Settings auto-collapse defaults to ON and SettingsView sidebar uses compact width', () => {
  const uiSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'store', 'ui.store.ts'),
    'utf8'
  );
  assert.match(uiSrc, /setting_settings_auto_collapse_sidebar/);
  assert.match(uiSrc, /autoCollapsePref !== '0'/);

  const settingsSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'settings', 'SettingsView.tsx'),
    'utf8'
  );
  assert.match(settingsSrc, /lg:w-72 xl:w-\[296px\]/);
  assert.match(settingsSrc, /text-sm/);
});
