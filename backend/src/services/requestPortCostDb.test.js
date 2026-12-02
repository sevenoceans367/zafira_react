import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadPaidSummary } from './requestPortCostDb.js';

test('balance is the amount less what approved requests actually paid (A7-03)', async () => {
  const pool = {
    async query(sql, params) {
      assert.match(sql, /STATUS = 5/);
      assert.deepEqual(params.slice(0, 1), ['C1']);
      return [[{ REQ_ID: 1, REQ_TO_PAY: '10000.00', P_AMT: '8000.00' }]];
    },
  };
  const summary = await loadPaidSummary(pool, {
    comId: 'C1',
    nameKey: 'PORT',
    nameId: '4',
    gradeId: '',
    vendorId: 'V1',
    outstandingAmount: 10000,
  });
  assert.deepEqual(summary, { totalPaid: 8000, balance: 2000, paidCount: 1 });
});
