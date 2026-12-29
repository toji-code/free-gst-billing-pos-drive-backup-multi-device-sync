const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('LiveSyncControlCenter removes blue Pair & Sync button and keeps Sync Full Company always visible', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'sync-backup', 'LiveSyncControlCenter.tsx'),
    'utf8'
  );
  assert.doesNotMatch(src, /Pair &amp; Sync Full Company Data/);
  assert.match(src, /Sync Full Company Data from Host/);
  assert.doesNotMatch(src, /\{cfg\.pairedHostIp && \(\s*<Button[\s\S]{0,200}Sync Full Company Data from Host/);
});

test('lan-sync.service.ts debounces status-changed at 1000ms, quiets routine PONG, and releases bootstrap heap', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'lan-sync.service.ts'),
    'utf8'
  );
  assert.match(src, /const STATUS_EMIT_DEBOUNCE_MS = 1000;/);
  assert.match(src, /Math\.abs\(nextLatency - prevLatency\) > 25/);
  assert.match(src, /releaseBootstrapHeap/);
  assert.match(src, /setImmediate/);
});

test('sync-engine.service.ts legacy applyFullCompanySnapshot clears sync_outbox and runs ANALYZE', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'services', 'sync-engine.service.ts'),
    'utf8'
  );
  assert.match(src, /DELETE FROM sync_outbox;/);
  assert.match(src, /PRAGMA wal_checkpoint\(TRUNCATE\);/);
  assert.match(src, /ANALYZE;/);
});
