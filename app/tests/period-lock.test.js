const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SQLiteConnection } = require('../dist-electron/electron/db/connection.js');
const {
  getPeriodLockDate,
  setPeriodLockDate,
  assertPeriodNotLocked,
} = require('../dist-electron/electron/db/period-lock.js');

test('period lock allows all dates when unset and blocks <= lockDate when set', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-lock-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const conn = await SQLiteConnection.open(dbPath);
  try {
    conn.exec(`CREATE TABLE kb_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT)`);
    assert.equal(getPeriodLockDate(conn), '');
    assert.doesNotThrow(() => assertPeriodNotLocked(conn, '2026-01-15', 'create'));

    setPeriodLockDate(conn, '2026-03-31');
    assert.equal(getPeriodLockDate(conn), '2026-03-31');

    assert.throws(() => assertPeriodNotLocked(conn, '2026-03-31', 'edit'), /Period locked through 2026-03-31/);
    assert.throws(() => assertPeriodNotLocked(conn, '2026-01-15', 'cancel'), /Period locked through 2026-03-31/);
    assert.doesNotThrow(() => assertPeriodNotLocked(conn, '2026-04-01', 'create'));
  } finally {
    conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
