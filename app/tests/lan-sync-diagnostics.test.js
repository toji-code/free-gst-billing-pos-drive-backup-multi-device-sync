const test = require('node:test');
const assert = require('node:assert/strict');

const {
  formatLanFetchError,
  computeDirectedBroadcast,
  getDirectedBroadcastAddresses,
} = require('../dist-electron/electron/services/lan-sync.service');

test('formatLanFetchError unwraps Node fetch cause codes into actionable messages', () => {
  const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  assert.match(formatLanFetchError(refused, '192.168.31.142', 47820), /Connection refused by 192\.168\.31\.142:47820/);

  const timeout = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } });
  assert.match(formatLanFetchError(timeout, '192.168.31.142', 47820), /timed out.*192\.168\.31\.142:47820/i);

  const unreach = Object.assign(new TypeError('fetch failed'), { cause: { code: 'EHOSTUNREACH' } });
  assert.match(formatLanFetchError(unreach, '192.168.31.142', 47820), /unreachable/i);

  const headersTimeout = Object.assign(new TypeError('fetch failed'), {
    cause: { code: 'UND_ERR_HEADERS_TIMEOUT' },
  });
  assert.match(formatLanFetchError(headersTimeout, '192.168.31.142', 47820), /too long|dropped/i);
});

test('computeDirectedBroadcast calculates exact IPv4 subnet broadcast address', () => {
  assert.equal(computeDirectedBroadcast('192.168.31.142', '255.255.255.0'), '192.168.31.255');
  assert.equal(computeDirectedBroadcast('10.0.5.12', '255.255.0.0'), '10.0.255.255');
  assert.equal(computeDirectedBroadcast('invalid', '255.255.255.0'), null);
});

test('getDirectedBroadcastAddresses always includes global broadcast 255.255.255.255', () => {
  const addrs = getDirectedBroadcastAddresses();
  assert.equal(addrs.includes('255.255.255.255'), true);
});
