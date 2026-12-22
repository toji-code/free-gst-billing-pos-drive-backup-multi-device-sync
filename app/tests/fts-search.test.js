const test = require('node:test');
const assert = require('node:assert/strict');
const { toFtsPrefixQuery } = require('../dist-electron/electron/db/fts-search.js');

test('toFtsPrefixQuery escapes normal/multi-word/invoice terms and returns null on special syntax', () => {
  assert.equal(toFtsPrefixQuery('bagi'), '"bagi"*');
  assert.equal(toFtsPrefixQuery('bagi general'), '"bagi"* AND "general"*');
  assert.equal(toFtsPrefixQuery('INV-0001'), '"INV-0001"*');
  assert.equal(toFtsPrefixQuery(''), null);
  assert.equal(toFtsPrefixQuery('   '), null);
  assert.equal(toFtsPrefixQuery('foo"bar'), null);
  assert.equal(toFtsPrefixQuery('a*b'), null);
  assert.equal(toFtsPrefixQuery('(test)'), null);
});
