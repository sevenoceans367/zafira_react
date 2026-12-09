import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDaysRateAmount,
  displayHireAmount,
  resolveBunkerProductAmount,
} from './tcPeriodAmounts.js';

describe('formatDaysRateAmount — dynamic zero reset', () => {
  it('keeps positive products', () => {
    assert.equal(formatDaysRateAmount(10, 1000), '10000.00');
  });

  it('resets to 0.00 when days is 0 and rate remains set (no sticky prior amount)', () => {
    assert.equal(
      formatDaysRateAmount(0, 10000, { priorAmount: '100000.00' }),
      '0.00',
    );
  });

  it('resets to 0.00 when hire rate is 0 and days remain set', () => {
    assert.equal(
      formatDaysRateAmount(10, 0, { priorAmount: '100000.00' }),
      '0.00',
    );
  });

  it('resets to 0.00 when both factors are explicit zeros', () => {
    assert.equal(
      formatDaysRateAmount(0, 0, { priorAmount: '5000.00', daysRaw: '0', rateRaw: '0' }),
      '0.00',
    );
  });

  it('stays blank for an untouched empty row', () => {
    assert.equal(
      formatDaysRateAmount(0, 0, { priorAmount: '', daysRaw: '', rateRaw: '' }),
      '',
    );
  });

  it('applies xrate as a pure multiplier including 0', () => {
    assert.equal(formatDaysRateAmount(10, 1000, { xrate: 1.5 }), '15000.00');
    assert.equal(formatDaysRateAmount(10, 1000, { xrate: 0, priorAmount: '999' }), '0.00');
  });
});

describe('displayHireAmount — never resurrect fallback on zero', () => {
  it('shows computed 0.00 instead of a non-zero fallback', () => {
    assert.equal(displayHireAmount('0.00', '272090.28'), '0.00');
  });

  it('shows blank computed amount as 0.00 when factors were zeroed', () => {
    assert.equal(displayHireAmount('', '272090.28', { daysRaw: '0', rateRaw: '10000' }), '0.00');
  });

  it('allows fallback only for untouched empty hire rows', () => {
    assert.equal(displayHireAmount('', '272090.28', { daysRaw: '', rateRaw: '' }), '272090.28');
  });
});

describe('resolveBunkerProductAmount — qty/price zero reset', () => {
  it('multiplies qty × price', () => {
    assert.equal(resolveBunkerProductAmount(10, 100), '1000.00');
  });

  it('resets to 0.00 when qty is 0 (ignores prior amount)', () => {
    assert.equal(resolveBunkerProductAmount(0, 100, { priorAmount: '1000.00' }), '0.00');
  });

  it('resets to 0.00 when price is 0', () => {
    assert.equal(resolveBunkerProductAmount(10, 0, { priorAmount: '1000.00' }), '0.00');
  });

  it('stays blank when both qty and price are empty', () => {
    assert.equal(resolveBunkerProductAmount('', '', { priorAmount: '1000.00' }), '');
  });
});
