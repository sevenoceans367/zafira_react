import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAmount, isNegativeAmount } from './amountFormat.js';

test('adds thousands separators and keeps two decimals', () => {
  assert.equal(formatAmount(3017482.55), '3,017,482.55');
  assert.equal(formatAmount('414337.62'), '414,337.62');
  assert.equal(formatAmount(100), '100.00');
  assert.equal(formatAmount(1000), '1,000.00');
});

test('negative values keep their sign', () => {
  assert.equal(formatAmount(-2384163.88), '-2,384,163.88');
  assert.equal(formatAmount(-57.77), '-57.77');
  assert.equal(isNegativeAmount(-1540.58), true);
});

test('rounding is the same as toFixed(2)', () => {
  for (const v of [1.005, 2.675, 184817.855, -0.125, 12993.745]) {
    assert.equal(formatAmount(v).replace(/,/g, ''), Number(v).toFixed(2).replace(/^-0\.00$/, '0.00'));
  }
});

test('empty, zero and tiny negatives show as 0.00 and are not negative', () => {
  assert.equal(formatAmount(''), '0.00');
  assert.equal(formatAmount(null), '0.00');
  assert.equal(formatAmount('abc'), '0.00');
  assert.equal(formatAmount(-0.004), '0.00');
  assert.equal(isNegativeAmount(-0.004), false);
});
