import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePeriodSpan,
  calculateRedeliveryDates,
  diffDays,
  recalcHireAndOffHireRows,
} from './periodContractCalculations.js';

describe('diffDays (Legacy getTimeDiff)', () => {
  it('returns 0.0000 for date-only values, like Legacy NaN -> 0', () => {
    assert.equal(diffDays('01-01-2024', '05-01-2024'), '0.0000');
  });

  it('returns blank when either side is empty', () => {
    assert.equal(diffDays('', '05-01-2024 00:00'), '');
  });

  it('diffs date-times at 5dp and displays 4dp', () => {
    assert.equal(diffDays('01-01-2024 00:00', '02-01-2024 05:37', 5), '1.23403');
    assert.equal(diffDays('01-01-2024 00:00', '02-01-2024 05:37'), '1.2340');
  });
});

describe('recalcHireAndOffHireRows off-hire amount', () => {
  it('multiplies the 5dp day diff by the rate (Legacy getcalculatedays)', () => {
    const result = recalcHireAndOffHireRows({
      hireRates: [],
      offHires: [{ from: '01-01-2024 00:00', to: '02-01-2024 05:37', rate: '1000', bunkers: [] }],
    });
    assert.equal(result.offHires[0].days, '1.2340');
    // Legacy: parseFloat('1.23403') * 1000 = 1234.03 (4dp days would give 1234.00).
    assert.equal(result.offHires[0].amount, '1234.03');
  });
});

describe('calculateRedeliveryDates (Legacy getDaysAfterDate id=86)', () => {
  it('adds N months minus one day and ignores about-days', () => {
    assert.deepEqual(calculateRedeliveryDates({
      deliveryDate: '01-01-2024',
      periodMin: '3',
      periodMax: '6',
      periodType: '1',
      aboutDaysMin: '15',
      aboutDaysMax: '15',
    }), { reDelMinDate: '31-03-2024', reDelMaxDate: '30-06-2024' });
  });

  it('adds N days for the Days period type', () => {
    assert.deepEqual(calculateRedeliveryDates({
      deliveryDate: '01-01-2024',
      periodMin: '30',
      periodMax: '',
      periodType: '2',
    }), { reDelMinDate: '31-01-2024', reDelMaxDate: '' });
  });

  it('follows PHP strtotime month overflow for month-end starts', () => {
    // strtotime('+1 Months', 31-01-2024) = 02-03-2024, then -1 day.
    assert.equal(calculateRedeliveryDates({
      deliveryDate: '31-01-2024',
      periodMin: '1',
      periodMax: '1',
      periodType: '1',
    }).reDelMinDate, '01-03-2024');
  });
});

describe('calculatePeriodSpan', () => {
  it('is the inverse of the redelivery date rule', () => {
    assert.deepEqual(calculatePeriodSpan({
      deliveryDate: '01-01-2024',
      reDelMinDate: '31-03-2024',
      reDelMaxDate: '30-06-2024',
      periodType: '1',
    }), { periodMin: '3', periodMax: '6' });
  });
});
