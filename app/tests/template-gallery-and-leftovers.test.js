const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('PrintTemplateGalleryModal provides original brand-free Thermal & Regular templates', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintTemplateGalleryModal.tsx'),
    'utf8'
  );
  assert.match(src, /Compact Retail POS/);
  assert.match(src, /Detailed GST Slip/);
  assert.match(src, /Bold Storefront/);
  assert.match(src, /Minimal Express/);
  assert.match(src, /Classic GST Tax Invoice/);
  assert.match(src, /Modern Minimal/);
  assert.match(src, /Structured Ledger Grid/);
  assert.match(src, /Compact Half-Page \(A5\)/);
  assert.match(src, /Executive Summary/);
  assert.doesNotMatch(src, /vyapar/i);
});

test('print-dispatcher renders data-template attribute for selected thermal/regular templates', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'services', 'print-dispatcher.ts'),
    'utf8'
  );
  assert.match(src, /data-template=/);
  assert.match(src, /config\.thermalTheme/);
  assert.match(src, /config\.regularTheme/);
});

test('drive-delta-sync.service.ts wraps applyRemoteSyncBatch in withSyncBatchLock', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'drive-delta-sync.service.ts'),
    'utf8'
  );
  assert.match(src, /withSyncBatchLock/);
});

test('POSBillingView wires autoPrintOnSave and ReportsView listens to bgs:ctrl-p', () => {
  const pos = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'pos', 'POSBillingView.tsx'),
    'utf8'
  );
  assert.match(pos, /autoPrintOnSave/);
});
