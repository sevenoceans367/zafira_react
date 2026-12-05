import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soaDailyHire, soaTotalHire } from './soaReportDb.js';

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

// DO260022 (COMID 33): Legacy SOA shows Daily Hire 12000.00; v5 read HIRE_RATE, which does not exist, and showed blank.
test('shows DAILY_VESSEL_OPERATION_EXP as SOA Daily Hire (SOA-02)', () => {
  assert.equal(soaDailyHire({ DAILY_VESSEL_OPERATION_EXP: '12000.00', TOTAL_DAYS: '25.380', HIREAGE_AMT: '378480.00' }), '12000.00');
});

test('keeps an explicit zero Daily Hire and leaves a missing one blank', () => {
  assert.equal(soaDailyHire({ DAILY_VESSEL_OPERATION_EXP: '0.00' }), '0.00');
  assert.equal(soaDailyHire({}), '');
});
