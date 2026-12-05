import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soaTotalHire } from './soaReportDb.js';

test('uses the stored final hireage for SOA Total Hire (SOA-01)', () => {
  assert.equal(soaTotalHire({
    HIREAGE_AMT: '100000.00',
    HIREAGE_PERCENT: '2.5',
    NET_HIREAGE: '97500.00',
    FINAL_HIERAGE_AMOUNT: '92000.00',
  }), '92000.00');
});

test('leaves SOA Total Hire blank when no final hireage is stored', () => {
  assert.equal(soaTotalHire({ HIREAGE_AMT: '100000.00', HIREAGE_PERCENT: '2.5' }), '');
});
