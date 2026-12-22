const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SQLiteConnection } = require('../dist-electron/electron/db/connection.js');
const { logVoucherAudit, listRecentVoucherAudits } = require('../dist-electron/electron/db/audit-log.js');

test('logVoucherAudit appends CREATE/UPDATE/CANCEL and respects limit ordering', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-audit-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const conn = await SQLiteConnection.open(dbPath);
  try {
    conn.exec(`
      CREATE TABLE kb_audit_log (
        audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL,
        entity_id INTEGER,
        ref_number TEXT,
        action TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'Owner',
        before_json TEXT,
        after_json TEXT,
        created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )
    `);
    logVoucherAudit(conn, { entityType: 'SALE', entityId: 1, refNumber: 'INV-1', action: 'CREATE', actor: 'Owner', after: { total: 100 } });
    logVoucherAudit(conn, { entityType: 'SALE', entityId: 1, refNumber: 'INV-1', action: 'UPDATE', actor: 'Cashier', before: { total: 100 }, after: { total: 120 } });
    logVoucherAudit(conn, { entityType: 'SALE', entityId: 1, refNumber: 'INV-1', action: 'CANCEL', actor: 'Owner', before: { total: 120 } });

    const top2 = listRecentVoucherAudits(conn, { limit: 2, entityType: 'SALE' });
    assert.equal(top2.length, 2);
    assert.equal(top2[0].action, 'CANCEL');
    assert.equal(top2[1].action, 'UPDATE');
    assert.equal(JSON.parse(top2[1].before_json).total, 100);
    assert.equal(JSON.parse(top2[1].after_json).total, 120);
  } finally {
    conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
