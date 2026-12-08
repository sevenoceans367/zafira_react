import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureCostSheetEstimate } from './opsVcDb.js';

// Fake pool: no sheet estimate yet, FVF 37 is the newest estimate; any connection means a write.
const pool = {
  query: async (sql) => (/SHEET_NO = \?/.test(sql)
    ? [[]]
    : [[{ FCAID: 37, ESTIMATE_TYPE: 2, VOYAGE_NO: '26007' }]]),
  getConnection: async () => { throw new Error('view mode must not open a write connection'); },
};

test('view mode shows the source estimate and writes nothing', async () => {
  const row = await ensureCostSheetEstimate(pool, 7, 36, { create: false });
  assert.deepEqual(row, { FCAID: 37, ESTIMATE_TYPE: 2, FINAL_STATUS: 0, VOYAGE_NO: '26007', PREVIEW: true });
});

test('edit mode still seeds the sheet estimate', async () => {
  await assert.rejects(ensureCostSheetEstimate(pool, 7, 36), /must not open a write connection/);
});
