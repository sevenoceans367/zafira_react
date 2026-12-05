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

// Sheets saved in v5 have no FINAL_HIERAGE_AMOUNT yet: keep the earlier hire less address commission.
test('falls back to hire less address commission when no final hireage is stored', () => {
  assert.equal(soaTotalHire({ HIREAGE_AMT: '378480.00', FINAL_HIERAGE_AMOUNT: null }, 378480), 378480);
  assert.equal(soaTotalHire({ HIREAGE_AMT: '100000.00' }, 97500), 97500);
});

test('uses the stored value for DRY001 and OC260020 (3306 copy)', () => {
  assert.equal(soaTotalHire({ FINAL_HIERAGE_AMOUNT: '892001.61' }, 903738.47), '892001.61');
  assert.equal(soaTotalHire({ FINAL_HIERAGE_AMOUNT: '96279.30' }, 98748), '96279.30');
});

// DO260022 (COMID 33): Legacy SOA shows Daily Hire 12000.00; v5 read HIRE_RATE, which does not exist, and showed blank.
test('shows DAILY_VESSEL_OPERATION_EXP as SOA Daily Hire (SOA-02)', () => {
  assert.equal(soaDailyHire({ DAILY_VESSEL_OPERATION_EXP: '12000.00', TOTAL_DAYS: '25.380', HIREAGE_AMT: '378480.00' }), '12000.00');
});

test('keeps an explicit zero Daily Hire and leaves a missing one blank', () => {
  assert.equal(soaDailyHire({ DAILY_VESSEL_OPERATION_EXP: '0.00' }), '0.00');
  assert.equal(soaDailyHire({}), '');
});
