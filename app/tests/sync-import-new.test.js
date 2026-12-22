const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SQLiteConnection } = require('../dist-electron/electron/db/connection.js');
const { SyncEngineService } = require('../dist-electron/electron/services/sync-engine.service.js');

test('sanitizeCompanyFileName strips Windows illegal chars and trailing dots/spaces', () => {
  const dirty = 'Bagi: Store / \\ * ? " < > | Ltd.   ';
  const clean = SyncEngineService.sanitizeCompanyFileName(dirty);
  assert.equal(/[<>:"/\\|?*]/.test(clean), false);
  assert.equal(clean.endsWith('.'), false);
  assert.equal(clean.endsWith(' '), false);
  assert.ok(clean.length > 0);
  assert.equal(SyncEngineService.sanitizeCompanyFileName('///...   '), 'HostCompany');
});

test('importFullCompanySnapshotAsNew leaves original DB untouched and cleans up .sync.tmp on bad checksum', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-sync-new-'));
  const origDbPath = path.join(tmpDir, 'Original_COMP_1.sqlite');
  const origConn = await SQLiteConnection.open(origDbPath);
  try {
    origConn.exec(`CREATE TABLE kb_firms (firm_id INTEGER PRIMARY KEY, firm_name TEXT); INSERT INTO kb_firms VALUES (1, 'My Local Store');`);
    origConn.checkpoint('TRUNCATE');
  } finally {
    origConn.close();
  }
  const origBeforeBytes = fs.readFileSync(origDbPath);

  const snapshot = {
    schemaVersion: 1,
    generatedAtUtc: new Date().toISOString(),
    sourceDeviceId: 'HOST-1',
    sourceDeviceName: 'Host PC',
    tables: {
      kb_firms: [{ firm_id: 1, firm_name: 'Host: Main / Branch' }],
    },
  };

  // Bad checksum must reject, clean up .sync.tmp, and leave original untouched
  await assert.rejects(
    () =>
      SyncEngineService.importFullCompanySnapshotAsNew(snapshot, tmpDir, {
        expectedSha256: '0'.repeat(64),
      }),
    /SHA-256 mismatch/
  );
  const leftovers = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.sync.tmp'));
  assert.equal(leftovers.length, 0);
  assert.deepEqual(fs.readFileSync(origDbPath), origBeforeBytes);

  // Successful import creates a distinct .sqlite file while leaving original untouched
  const res = await SyncEngineService.importFullCompanySnapshotAsNew(snapshot, tmpDir);
  assert.notEqual(path.resolve(res.dbPath), path.resolve(origDbPath));
  assert.ok(fs.existsSync(res.dbPath));
  assert.ok(res.dbFileName.includes('_HOST_'));
  assert.deepEqual(fs.readFileSync(origDbPath), origBeforeBytes);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
