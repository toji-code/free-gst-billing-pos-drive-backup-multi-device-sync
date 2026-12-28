const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { withSyncBatchLock } = require('../dist-electron/electron/services/sync-engine.service');

test('executeRevokeAndWipe never calls SecurityService.lockSession()', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main', 'company-manager.ts'), 'utf8');
  const start = src.indexOf('public async executeRevokeAndWipe');
  const end = src.indexOf('public async closeFiscalYearAndRollover');
  assert.ok(start > -1 && end > start);
  const body = src.slice(start, end);
  assert.doesNotMatch(body, /SecurityService\.lockSession\s*\(/);
});

test('withSyncBatchLock serializes concurrent LAN + Drive batches strictly in order', async () => {
  const order = [];
  const p1 = withSyncBatchLock(async () => {
    order.push('a-start');
    await new Promise((r) => setTimeout(r, 25));
    order.push('a-end');
  });
  const p2 = withSyncBatchLock(async () => {
    order.push('b-start');
    order.push('b-end');
  });
  await Promise.all([p1, p2]);
  assert.deepEqual(order, ['a-start', 'a-end', 'b-start', 'b-end']);
});

test('sync-engine.service.ts logs losing LWW edits into sync_conflicts', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'sync-engine.service.ts'),
    'utf8'
  );
  assert.match(src, /CREATE TABLE IF NOT EXISTS sync_conflicts/);
  assert.match(src, /recordSyncConflict\(/);
});

test('BarcodeLabelModal routes through dispatchPrint and raw-spooler caches compiled DLL', () => {
  const barcode = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'items', 'BarcodeLabelModal.tsx'),
    'utf8'
  );
  assert.match(barcode, /dispatchPrint\(/);
  assert.doesNotMatch(barcode, /window\.api\.printHtml\(/);

  const spooler = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'raw-spooler.ts'),
    'utf8'
  );
  assert.match(spooler, /bgs-raw-spooler-v1\.dll/);
  assert.match(spooler, /Assembly\]::LoadFrom/);
});

test('SaleInvoiceFormView wires autoPrintOnSave to dispatchPrint', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'sales', 'SaleInvoiceFormView.tsx'),
    'utf8'
  );
  assert.match(src, /autoPrintOnSave/);
  assert.match(src, /dispatchPrint\(/);
});
