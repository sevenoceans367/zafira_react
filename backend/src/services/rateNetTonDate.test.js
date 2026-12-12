process.env.TZ = 'Asia/Kolkata'; // prod runs in IST; mysql2 returns DATE columns as local midnight
import test from 'node:test';
import assert from 'node:assert/strict';
import { toInputDate } from './rateNetTonDb.js';

test('Rate Net Ton keeps the stored calendar day on an IST server', () => {
  assert.equal(toInputDate(new Date(2024, 6, 1)), '2024-07-01'); // mysql2 DATE 2024-07-01
  assert.equal(toInputDate(new Date(2030, 0, 1)), '2030-01-01');
  assert.equal(toInputDate('2025-06-30'), '2025-06-30');
  assert.equal(toInputDate(null), '');
});
