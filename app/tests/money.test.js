const test = require('node:test');
const assert = require('node:assert/strict');
const {
  toPaise,
  fromPaise,
  roundMoney,
  addMoney,
  subMoney,
  mulMoney,
  pctOf,
  splitGst,
  computeRoundOff,
} = require('../dist-electron/src/utils/money.js');

test('money primitives handle float edge cases and nullish values', () => {
  assert.equal(addMoney(0.1, 0.2), 0.3);
  assert.equal(mulMoney(19.99, 3), 59.97);
  assert.equal(subMoney(100.1, 0.2), 99.9);
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(toPaise(null), 0);
  assert.equal(toPaise(undefined), 0);
  assert.equal(toPaise(NaN), 0);
  assert.equal(fromPaise(12345), 123.45);
  assert.equal(pctOf(100, 18), 18);
});

test('splitGst guarantees cgstPaise + sgstPaise === totalTaxPaise on odd-paisa amounts', () => {
  for (const rate of [5, 12, 18, 28]) {
    const intra = splitGst(toPaise(100.01), rate, false);
    assert.equal(intra.cgstPaise + intra.sgstPaise, intra.totalTaxPaise, `intra rate=${rate}`);
    assert.equal(intra.igstPaise, 0);

    const inter = splitGst(toPaise(100.01), rate, true);
    assert.equal(inter.igstPaise, inter.totalTaxPaise, `inter rate=${rate}`);
    assert.equal(inter.cgstPaise, 0);
    assert.equal(inter.sgstPaise, 0);
  }
});

test('computeRoundOff handles .49, .50, and .51 boundaries deterministically', () => {
  const r49 = computeRoundOff(toPaise(100.49));
  assert.equal(r49.roundedTotalRupees, 100);
  assert.equal(r49.roundOffRupees, -0.49);

  const r50 = computeRoundOff(toPaise(100.5));
  assert.equal(r50.roundedTotalRupees, 101);
  assert.equal(r50.roundOffRupees, 0.5);

  const r51 = computeRoundOff(toPaise(100.51));
  assert.equal(r51.roundedTotalRupees, 101);
  assert.equal(r51.roundOffRupees, 0.49);
});
