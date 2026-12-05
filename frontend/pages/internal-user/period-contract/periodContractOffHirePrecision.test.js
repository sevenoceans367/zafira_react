import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recalcHireAndOffHireRows } from './periodContractCalculations.js';

describe('recalcHireAndOffHireRows (PC-04)', () => {
  it('prices off-hire from five-decimal days while displaying four decimals', () => {
    const result = recalcHireAndOffHireRows({
      hireRates: [],
      offHires: [{ from: '01-01-2024 00:00', to: '02-01-2024 05:37', rate: '1000', bunkers: [] }],
    });
    assert.equal(result.offHires[0].days, '1.2340');
    assert.equal(result.offHires[0].amount, '1234.03');
  });
});
