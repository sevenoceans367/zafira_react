import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertHireSlaves, loadOffhireRows } from './hireStatementDb.js';

const emptySets = {
  hireDayRows: [],
  addRows: [],
  subRows: [],
  holdRows: [],
  surveyRows: [],
  adjAddRows: [],
  adjSubRows: [],
};

test('saves off-hire owner bunkers to invoice_hire_slave61 keyed to the new slave6 row (HS-05)', async () => {
  const calls = [];
  const conn = {
    async query(sql, params) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      return [{ insertId: /invoice_hire_slave6\s/.test(sql) ? 77 : 0 }];
    },
  };
  await insertHireSlaves(conn, 501, {
    ...emptySets,
    chkOffhire: 1,
    periodId: '9',
    offhireRows: [{
      reason: 'Engine repair',
      offFrom: '',
      offTo: '',
      percent: 0,
      days: 0,
      hireRate: 10000,
      amount: 0,
      bunkerRows: [
        { bunkerId: '3', qty: 10, price: 650, amount: 6500 },
        { bunkerId: '', qty: 5, price: 600, amount: 3000 },
      ],
    }],
  });

  const slave61 = calls.filter((call) => call.sql.includes('invoice_hire_slave61'));
  assert.equal(slave61.length, 1);
  assert.equal(
    slave61[0].sql,
    'INSERT INTO invoice_hire_slave61 (INVOICE_SLAVE6ID, INVOICEID, BUNKERID, BUNKERQTY, BUNKERPRICE, BUNKERAMT, PERIOD_ID) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  assert.deepEqual(slave61[0].params, [77, 501, '3', 10, 650, 6500, '9']);
});

test('reloads off-hire owner bunkers under their slave6 row', async () => {
  const pool = {
    async query(sql, params) {
      assert.deepEqual(params, [501]);
      if (sql.includes('invoice_hire_slave61')) {
        return [[
          { INVOICE_SLAVE6ID: 77, BUNKERID: 3, BUNKERQTY: '10.00', BUNKERPRICE: '650.00', BUNKERAMT: '6500.00' },
        ]];
      }
      return [[
        { INVOICE_SLAVE6ID: 77, OFF_REASON: 'Engine repair', OFF_HIRE_PERCENT: '', OFF_DAYS: 0, OFF_HIRE: 0, HIRE_RATE: 10000 },
        { INVOICE_SLAVE6ID: 78, OFF_REASON: 'Deviation', OFF_HIRE_PERCENT: 100, OFF_DAYS: 1, OFF_HIRE: 10000, HIRE_RATE: 10000 },
      ]];
    },
  };
  const rows = await loadOffhireRows(pool, 501);
  assert.deepEqual(rows[0].bunkerRows, [{ bunkerId: '3', qty: 10, price: 650, amount: 6500 }]);
  assert.equal(rows[0].percent, 0);
  assert.deepEqual(rows[1].bunkerRows, []);
});
