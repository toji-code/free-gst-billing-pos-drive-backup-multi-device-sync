const test = require('node:test');
const assert = require('node:assert/strict');

const {
  syncEventBus,
  emitFullCompanySyncProgress,
} = require('../dist-electron/electron/services/sync-engine.service');

test('full-company-progress milestones emit in order and clean up listener properly', () => {
  const received = [];
  const handler = (payload) => received.push(payload);
  syncEventBus.on('full-company-progress', handler);

  const stages = [
    { percent: 10, stageId: 'connecting', stageLabel: 'Connecting...', detail: 'Acquiring lock' },
    { percent: 45, stageId: 'downloading', stageLabel: 'Downloading...', detail: 'Staging snapshot' },
    { percent: 75, stageId: 'validating', stageLabel: 'Validating...', detail: 'PRAGMA check' },
    { percent: 88, stageId: 'swapping', stageLabel: 'Swapping...', detail: 'Atomic rename' },
    { percent: 95, stageId: 'optimizing', stageLabel: 'Optimizing...', detail: 'WAL truncate' },
    { percent: 100, stageId: 'completed', stageLabel: 'Done', detail: 'OK', mode: 'updated', syncEpoch: 2 },
  ];

  for (const s of stages) {
    emitFullCompanySyncProgress(s);
  }

  assert.deepEqual(
    received.map((r) => r.stageId),
    ['connecting', 'downloading', 'validating', 'swapping', 'optimizing', 'completed']
  );
  assert.equal(received[received.length - 1].percent, 100);
  assert.equal(received[received.length - 1].syncEpoch, 2);

  // Verify clean listener removal (no leaks)
  syncEventBus.removeListener('full-company-progress', handler);
  const beforeCount = received.length;
  emitFullCompanySyncProgress({ percent: 10, stageId: 'connecting', stageLabel: 'Ignored', detail: '' });
  assert.equal(received.length, beforeCount);
});
