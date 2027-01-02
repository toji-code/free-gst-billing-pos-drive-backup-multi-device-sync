const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const {
  LATEST_SCHEMA_MIGRATION_NUM,
  checkDiskSpaceForBytes,
  parseMigrationNumber,
  redactSensitiveObject,
  redactSensitiveString,
  sanitizeSpreadsheetCell,
  stripIllegalXmlControlChars,
  writeFileAtomic,
} = require('../dist-electron/electron/services/governance-safety');
const {
  checkpointWal,
  closeActiveDatabase,
  openDatabase,
} = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { UtilitiesRepository } = require('../dist-electron/electron/db/repositories/utilities.repo');
const { logVoucherAudit } = require('../dist-electron/electron/db/audit-log');
const { BackupVaultService } = require('../dist-electron/electron/services/backup-vault.service');
const { withResolvedVyaparSqlite } = require('../dist-electron/electron/db/migration-vyp/vyb-archive');

function mkTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildMinimalZip(entries) {
  // Minimal STORE (method 0) ZIP builder for Zip-Slip / Zip-Bomb unit tests
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const dataBuf = e.data || Buffer.alloc(0);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(e.fakeUncompressedSize ?? dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(e.fakeUncompressedSize ?? dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + dataBuf.length;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

function makeBgsBakV2(dbBuf, passphrase, headerOverrides = {}) {
  const sha256 = crypto.createHash('sha256').update(dbBuf).digest('hex');
  const header = {
    formatVersion: 2,
    companyUuid: 'test-uuid-1',
    companyName: 'Test Co',
    createdAt: new Date().toISOString(),
    sha256,
    ...headerOverrides,
  };
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const headerLen = Buffer.alloc(4);
  headerLen.writeUInt32BE(headerBuf.length, 0);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(dbBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('BGSBAK02', 'utf8'), headerLen, headerBuf, salt, iv, tag, enc]);
}

test('Governance: Zip-Slip & Zip-Bomb archives are rejected cleanly before extraction', async () => {
  const dir = mkTempDir('bgs-zip-sec-');
  try {
    // Zip-Slip path traversal
    const slipPath = path.join(dir, 'slip.vyb.zip');
    fs.writeFileSync(slipPath, buildMinimalZip([{ name: '../../evil.vyp', data: Buffer.from('SQLite format 3\0') }]));
    await assert.rejects(
      () => withResolvedVyaparSqlite(slipPath, async () => 'should-not-run'),
      /ZIP-slip|path traversal/i
    );

    // Zip-Bomb entry count (> 200)
    const manyEntries = Array.from({ length: 205 }, (_, i) => ({ name: `f${i}.txt`, data: Buffer.from('x') }));
    const bombCountPath = path.join(dir, 'bomb-count.zip');
    fs.writeFileSync(bombCountPath, buildMinimalZip(manyEntries));
    await assert.rejects(
      () => withResolvedVyaparSqlite(bombCountPath, async () => 'should-not-run'),
      /zip-bomb|205 entries/i
    );

    // Zip-Bomb uncompressed size (> 1024 MB)
    const bombSizePath = path.join(dir, 'bomb-size.zip');
    fs.writeFileSync(
      bombSizePath,
      buildMinimalZip([{ name: 'huge.vyp', data: Buffer.from('tiny'), fakeUncompressedSize: 2 * 1024 * 1024 * 1024 }])
    );
    await assert.rejects(
      () => withResolvedVyaparSqlite(bombSizePath, async () => 'should-not-run'),
      /zip-bomb|exceeds/i
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Governance: CSV/Excel formula injection, XML 1.0 control chars, DPDP redactor & atomic write', () => {
  const dir = mkTempDir('bgs-san-');
  try {
    // Formula injection neutralization while preserving numeric & signed numbers
    assert.equal(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.equal(sanitizeSpreadsheetCell('+1+1'), "'+1+1"); // formula-like expression safely neutralized
    assert.equal(sanitizeSpreadsheetCell('+150.25'), '+150.25'); // valid signed numeric stays untouched
    assert.equal(sanitizeSpreadsheetCell('+SUM(A1)'), "'+SUM(A1)");
    assert.equal(sanitizeSpreadsheetCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(sanitizeSpreadsheetCell('-150.25'), '-150.25');
    assert.equal(sanitizeSpreadsheetCell(-150.25), -150.25);
    assert.equal(sanitizeSpreadsheetCell(4200), 4200);

    // Illegal XML 1.0 control chars stripped
    const cleaned = stripIllegalXmlControlChars('Rice\x00Bag\x07\x0B\x0C\x1F 50kg');
    assert.equal(cleaned, 'RiceBag 50kg');

    // Redactor catches secrets, Bearer tokens, Gemini/OpenAI keys
    const redactedStr = redactSensitiveString('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9 key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz');
    assert.equal(redactedStr.includes('eyJhbG'), false);
    assert.equal(redactedStr.includes('AIzaSy'), false);

    const redactedObj = redactSensitiveObject({
      party: 'Rajguru Traders',
      apiKey: 'secret-1',
      clientSecret: 'secret-2',
      apiPassword: 'secret-3',
      nested: { authtoken: 'tok-9', pin_hash: 'hash-9', safe: 123 },
    });
    assert.equal(redactedObj.party, 'Rajguru Traders');
    assert.equal(redactedObj.apiKey, '[REDACTED]');
    assert.equal(redactedObj.clientSecret, '[REDACTED]');
    assert.equal(redactedObj.apiPassword, '[REDACTED]');
    assert.equal(redactedObj.nested.authtoken, '[REDACTED]');
    assert.equal(redactedObj.nested.pin_hash, '[REDACTED]');
    assert.equal(redactedObj.nested.safe, 123);

    // Atomic file write leaves 0 .tmp files
    const target = path.join(dir, 'export.json');
    writeFileAtomic(target, JSON.stringify({ ok: true }));
    assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).ok, true);
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.tmp')).length, 0);

    // Disk space check succeeds for tiny payload
    assert.equal(checkDiskSpaceForBytes(dir, 1024).ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Governance: SQLite pragmas, WAL checkpoint, audit log immutability, JSON secret strip & restore guards', async () => {
  const dir = mkTempDir('bgs-gov-db-');
  try {
    const dbPath = path.join(dir, 'company.sqlite');
    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();

    // Pragmas
    assert.ok(Number(conn.prepare('PRAGMA busy_timeout').get().timeout) >= 5000);
    assert.equal(Number(conn.prepare('PRAGMA foreign_keys').get().foreign_keys), 1);
    assert.equal(String(conn.prepare('PRAGMA journal_mode').get().journal_mode).toLowerCase(), 'wal');
    assert.equal(checkpointWal(conn).ok, true);

    // Audit trail survives Verify & Heal (autoFixDataIssues)
    logVoucherAudit(conn, {
      entityType: 'SALE',
      entityId: 1,
      refNumber: 'INV-1',
      action: 'CREATE',
      after: { total: 100 },
    });
    const beforeCount = conn.prepare('SELECT COUNT(*) AS c FROM kb_audit_log').get().c;
    assert.ok(beforeCount >= 1);
    const utilRepo = new UtilitiesRepository(conn);
    utilRepo.autoFixDataIssues();
    const afterCount = conn.prepare('SELECT COUNT(*) AS c FROM kb_audit_log').get().c;
    assert.equal(afterCount, beforeCount);

    // Full JSON bundle contains ZERO secrets / password hashes
    const bundleStr = JSON.stringify(utilRepo.exportFullBusinessJson());
    assert.equal(bundleStr.includes('password_hash'), false);
    assert.equal(bundleStr.includes('totp_secret_enc'), false);
    assert.equal(bundleStr.includes('api-vault.enc.json'), false);

    // Tampered SHA-256 & future schema guard reject restore cleanly before touching live DB
    const dummySqlite = fs.readFileSync(dbPath);
    const fakeManager = {
      getActiveCompany: () => ({ id: 'c1', name: 'Test', dbPath }),
      listCompanies: () => [{ id: 'c1', name: 'Test', dbPath }],
      getBackupsDir: () => dir,
      getDefaultBackupsDir: () => dir,
    };

    const tamperedPath = path.join(dir, 'tampered.bgs');
    fs.writeFileSync(tamperedPath, makeBgsBakV2(dummySqlite, 'pass1234', { sha256: 'deadbeef'.repeat(8) }));
    const tamperedRes = await BackupVaultService.restoreEncryptedBackup(
      { backupFilePath: tamperedPath, passphrase: 'pass1234' },
      fakeManager
    );
    assert.equal(tamperedRes.success, false);
    assert.match(tamperedRes.error, /SHA-256 mismatch/i);

    const futurePath = path.join(dir, 'future.bgs');
    fs.writeFileSync(futurePath, makeBgsBakV2(dummySqlite, 'pass1234', { schemaVersion: '999_future_schema' }));
    assert.ok(parseMigrationNumber('999_future_schema') > LATEST_SCHEMA_MIGRATION_NUM);
    const futureRes = await BackupVaultService.restoreEncryptedBackup(
      { backupFilePath: futurePath, passphrase: 'pass1234' },
      fakeManager
    );
    assert.equal(futureRes.success, false);
    assert.match(futureRes.error, /newer version/i);

    // Verify original live DB is still untouched and queryable!
    assert.equal(conn.prepare('SELECT COUNT(*) AS c FROM kb_audit_log').get().c, beforeCount);
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Governance closure: single shell.openExternal choke point, post-import WAL checkpoint, live EWB audit log & abortAll on quit', () => {
  const roots = ['services', 'utils', 'ipc', 'main'];
  const hits = [];
  for (const r of roots) {
    const dir = path.join(__dirname, '..', 'electron', r);
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.ts')) continue;
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      if (src.includes('shell.openExternal(')) {
        hits.push(`${r}/${f}`);
      }
    }
  }
  assert.deepEqual(hits, ['utils/safe-url.ts']);

  const vypSrc = fs.readFileSync(path.join(__dirname, '../electron/services/vyp-migration.service.ts'), 'utf8');
  assert.equal(vypSrc.includes('checkpointWal(targetConn)'), true);

  const apiIpcSrc = fs.readFileSync(path.join(__dirname, '../electron/ipc/api-settings.ipc.ts'), 'utf8');
  assert.equal(apiIpcSrc.includes('ewb_live_generate'), true);
  assert.equal(apiIpcSrc.includes('ewb_live_cancel'), true);
  assert.equal(apiIpcSrc.includes('export function abortAllChatbotRequests'), true);

  const mainSrc = fs.readFileSync(path.join(__dirname, '../electron/main/index.ts'), 'utf8');
  assert.equal(mainSrc.includes('abortAllChatbotRequests()'), true);
});

test('Part 3 closure: formula sanitization, Tally XXE guard, bulk import caps, quick_check DB_CORRUPTED & ModernSelect disabled', async () => {
  const {
    assertDatabaseIntegrityQuickCheck,
    sanitizeSpreadsheetCell,
  } = require('../dist-electron/electron/services/governance-safety');
  const {
    assertSafeTallyXmlContent,
  } = require('../dist-electron/electron/services/tally-xml.service');

  // 1. Formula injection & numeric preservation
  assert.equal(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeSpreadsheetCell(-42.5), -42.5);
  assert.equal(sanitizeSpreadsheetCell('-42.5'), '-42.5');
  const exportUtilsSrc = fs.readFileSync(path.join(__dirname, '../src/utils/export-utils.ts'), 'utf8');
  const gstr1ExportSrc = fs.readFileSync(path.join(__dirname, '../src/utils/gstr1-gstn-export.ts'), 'utf8');
  assert.equal(exportUtilsSrc.includes('sanitizeSpreadsheetCell('), true);
  assert.equal(gstr1ExportSrc.includes('sanitizeSpreadsheetCell('), true);

  // 2. Tally XML XXE defense
  assert.throws(
    () => assertSafeTallyXmlContent('<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><ENVELOPE></ENVELOPE>'),
    /DOCTYPE|ENTITY|XXE/i
  );

  // 3. Startup PRAGMA quick_check(1) structured error
  const fakeBadConn = { prepare: () => ({ get: () => ({ quick_check: 'row 1 missing from index' }) }) };
  assert.throws(
    () => assertDatabaseIntegrityQuickCheck(fakeBadConn),
    (err) => err && err.code === 'DB_CORRUPTED' && /Backup & Disaster Recovery Center/i.test(err.message)
  );
  const fakeGoodConn = { prepare: () => ({ get: () => ({ quick_check: 'ok' }) }) };
  assert.doesNotThrow(() => assertDatabaseIntegrityQuickCheck(fakeGoodConn));

  // 4. Bulk import caps & validation (UtilitiesRepository)
  const dir = mkTempDir('bgs-bulk-cap-');
  try {
    const { UtilitiesRepository } = require('../dist-electron/electron/db/repositories/utilities.repo');
    const dbPath = path.join(dir, 'bulk.sqlite');
    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();
    const utilRepo = new UtilitiesRepository(conn);
    const tooMany = new Array(50001).fill({ item_name: 'X' });
    const capRes = utilRepo.importItemsBatch(tooMany);
    assert.equal(capRes.success, false);
    assert.match(capRes.errors[0], /50,000/);

    const badPrice = utilRepo.importItemsBatch([{ item_name: 'Bad', sale_price: -5 }]);
    assert.match(badPrice.errors[0], /Invalid sale price/i);

    const badGstin = utilRepo.importPartiesBatch([{ full_name: 'Bad Co', gstin: 'INVALID123' }]);
    assert.match(badGstin.errors[0], /GSTIN/i);
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 5. ModernSelect explicit disabled inside locked fieldsets
  const ewbViewSrc = fs.readFileSync(path.join(__dirname, '../src/features/settings/EWayBillSettingsView.tsx'), 'utf8');
  const apiViewSrc = fs.readFileSync(path.join(__dirname, '../src/features/settings/ApiSettingsView.tsx'), 'utf8');
  assert.match(ewbViewSrc, /<ModernSelect[\s\S]{0,120}disabled=\{!apiEnabled/);
  assert.match(apiViewSrc, /<ModernSelect[\s\S]{0,120}disabled=\{!chatEnabled/);
});
