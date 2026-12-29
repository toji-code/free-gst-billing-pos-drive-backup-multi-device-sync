const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('LoginScreen exposes Sync from Host Device (LAN) trigger opening JoinHostOnboardingModal', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'auth', 'LoginScreen.tsx'),
    'utf8'
  );
  assert.match(src, /Sync from Host Device \(LAN\)/);
  assert.match(src, /<JoinHostOnboardingModal/);
});

test('JoinHostOnboardingModal subscribes to progress, includes Allow in Windows Firewall, and locks while syncing', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'features', 'sync-backup', 'JoinHostOnboardingModal.tsx'),
    'utf8'
  );
  assert.match(src, /onFullCompanySyncProgress/);
  assert.match(src, /allowWindowsFirewall/);
  assert.match(src, /locked=\{isLocked\}/);
  assert.match(src, /do not close the app or disconnect from Wi-Fi/i);
});

test('sync:pairLanHost respects explicit bootstrap flag', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'ipc', 'sync.ipc.ts'),
    'utf8'
  );
  assert.match(src, /input\.bootstrap !== false/);
});
