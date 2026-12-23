const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  isMaintenanceActive,
  getMaintenanceReason,
  withMaintenanceLock,
} = require('../dist-electron/electron/services/maintenance-lock');
const {
  FACTORY_RESET_SENTINEL,
  applyPendingFactoryResetIfPresent,
  performLocalDataWipe,
} = require('../dist-electron/electron/main/factory-reset');

test('withMaintenanceLock sets active state, blocks concurrent runs, and releases on completion', async () => {
  assert.equal(isMaintenanceActive(), false);
  await withMaintenanceLock('Vyapar Import', async () => {
    assert.equal(isMaintenanceActive(), true);
    assert.equal(getMaintenanceReason(), 'Vyapar Import');
    await assert.rejects(
      () => withMaintenanceLock('Auto Backup', async () => 'should not run'),
      /already in progress/i
    );
  });
  assert.equal(isMaintenanceActive(), false);
  assert.equal(getMaintenanceReason(), null);
});

test('performLocalDataWipe removes company DBs/registry and applyPendingFactoryResetIfPresent clears sentinel', () => {
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs_reset_test_'));
  const billingDir = path.join(tmpUserData, 'BillingApp');
  const companiesDir = path.join(billingDir, 'companies');
  fs.mkdirSync(companiesDir, { recursive: true });
  fs.writeFileSync(path.join(companiesDir, 'demo.sqlite'), 'dummy-sqlite');
  fs.writeFileSync(path.join(billingDir, 'companies.json'), '{}');

  const wipeRes = performLocalDataWipe(tmpUserData);
  assert.equal(wipeRes.wiped, true);
  assert.equal(wipeRes.sentinelWritten, false);
  assert.equal(fs.existsSync(companiesDir), false);
  assert.equal(fs.existsSync(path.join(billingDir, 'companies.json')), false);

  // Re-create data + sentinel to test startup cleanup
  fs.mkdirSync(companiesDir, { recursive: true });
  fs.writeFileSync(path.join(companiesDir, 'leftover.sqlite'), 'leftover');
  const sentinelPath = path.join(tmpUserData, FACTORY_RESET_SENTINEL);
  fs.writeFileSync(sentinelPath, JSON.stringify({ requestedAt: new Date().toISOString() }));

  const ran = applyPendingFactoryResetIfPresent(tmpUserData);
  assert.equal(ran, true);
  assert.equal(fs.existsSync(companiesDir), false);
  assert.equal(fs.existsSync(sentinelPath), false);

  fs.rmSync(tmpUserData, { recursive: true, force: true });
});
