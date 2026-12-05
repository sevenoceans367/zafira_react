import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePeriodSpan, recalcHireAndOffHireRows } from './periodContractCalculations.js';

describe('calculatePeriodSpan (PC-01)', () => {
  it('inverts the Legacy start plus N months minus one day rule', () => {
    assert.deepEqual(calculatePeriodSpan({
      deliveryDate: '01-01-2024',
      reDelMinDate: '31-03-2024',
      reDelMaxDate: '31-03-2024',
      periodType: '1',
    }), { periodMin: '3', periodMax: '3' });
    assert.deepEqual(calculatePeriodSpan({
      deliveryDate: '01-01-2024',
      reDelMinDate: '30-03-2024',
      reDelMaxDate: '30-03-2024',
      periodType: '1',
    }), { periodMin: '2', periodMax: '2' });
  });
});

