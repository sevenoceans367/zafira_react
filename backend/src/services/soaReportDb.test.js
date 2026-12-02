import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soaHireCostFigures } from './soaReportDb.js';

test('shows the stored add-comm and final hire amounts, not a recomputation (A7-01)', () => {
  const figures = soaHireCostFigures({
    HIREAGE_PERCENT: '3.75',
    HIREAGE_PER_AMT: '3750.00',
    NET_HIREAGE: '96250.00',
    FINAL_HIERAGE_AMOUNT: '98500.00',
  });
  assert.deepEqual(figures, { hireAddPct: '3.75', hireAddAmt: '3750.00', totalHire: '98500.00' });
});

test('leaves the figures blank when the estimate has none stored', () => {
  assert.deepEqual(soaHireCostFigures({}), { hireAddPct: '', hireAddAmt: '', totalHire: '' });
});
