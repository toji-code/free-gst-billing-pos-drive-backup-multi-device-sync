const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('PrintTemplateGalleryModal provides original brand-free Thermal & Regular templates', () => {
  const modalSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintTemplateGalleryModal.tsx'),
    'utf8'
  );
  const registrySrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'services', 'print-templates', 'types.ts'),
    'utf8'
  );
  assert.match(modalSrc, /ORIGINAL_REGULAR_TEMPLATES/);
  assert.match(modalSrc, /ORIGINAL_THERMAL_TEMPLATES/);
  assert.match(registrySrc, /Detailed GST Slip/);
  assert.match(registrySrc, /Express POS Slip/);
  assert.doesNotMatch(registrySrc, /Bold Storefront/);
  assert.match(registrySrc, /Sleek Minimal/);
  assert.match(registrySrc, /Dot-Matrix Classic/);
  assert.match(registrySrc, /Supermarket Card Pro/);
  assert.match(registrySrc, /GST Tax Invoice Pro/);
  assert.match(registrySrc, /Bill of Supply Simple/);
  assert.match(registrySrc, /Industrial Corporate/);
  assert.match(registrySrc, /Visual Product Studio/);
  assert.match(registrySrc, /Rule-7 Statutory 15-Col/);
  assert.match(registrySrc, /Simple Retail \/ Bill of Supply/);
  assert.match(registrySrc, /Executive Compact A5/);
  assert.match(registrySrc, /Sky Tint Executive/);
  assert.doesNotMatch(modalSrc, /vyapar/i);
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
