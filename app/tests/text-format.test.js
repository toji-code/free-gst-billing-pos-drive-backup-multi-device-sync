const test = require('node:test');
const assert = require('node:assert/strict');
const { toTitleCase } = require('../dist-electron/src/utils/text-format');

test('toTitleCase normalizes item, party, and category names while preserving acronyms', () => {
  assert.equal(toTitleCase('item 5'), 'Item 5');
  assert.equal(toTitleCase('ITEM 3'), 'Item 3');
  assert.equal(toTitleCase('dhanu bagi'), 'Dhanu Bagi');
  assert.equal(toTitleCase('CUSTOMER TUPPA'), 'Customer Tuppa');
  assert.equal(toTitleCase('led tv 32 inch gst'), 'LED TV 32 Inch GST');
  assert.equal(toTitleCase('  usb   hdmi   cable (pcs) '), 'USB HDMI Cable (PCS)');
  assert.equal(toTitleCase(''), '');
  assert.equal(toTitleCase(null), '');
  assert.equal(toTitleCase(undefined), '');
});
