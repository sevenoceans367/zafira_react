import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { replaceCalcChildren } from './tcEstimateDb.js';

describe('Edit TC Recap TC Expense rows (chartering_estimate_tc_slave2 STATUS=2)', () => {
  const fakeConnection = () => {
    const calls = [];
    return {
      calls,
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return [[]];
      },
    };
  };

  it('writes Expense Desc. to DESCRIPTION, Account to EXPENSETYPEID and Vendor to OTHER_EXP_VENDOR', async () => {
    const connection = fakeConnection();
    await replaceCalcChildren(connection, 41, {
      otherExpenses: [
        { expenseTypeId: '1', description: 'DE0057', addToTotal: true, amount: '1500', vendor: 'V001' },
        { expenseTypeId: '3', description: 'DE0009', addToTotal: false, amount: '250', vendor: '' },
        { expenseTypeId: '', description: '', addToTotal: false, amount: '', vendor: 'V002' },
      ],
    });

    assert.ok(connection.calls.some((c) => c.sql === 'DELETE FROM chartering_estimate_tc_slave2 WHERE TC_SLAVE1ID = ? AND STATUS = 2'));
    const inserts = connection.calls.filter((c) => c.sql.startsWith('INSERT INTO chartering_estimate_tc_slave2 '));
    assert.equal(inserts.length, 2, 'a row with neither amount nor description is skipped');
    assert.match(inserts[0].sql, /\(TC_SLAVE1ID, EXPENSETYPEID, DESCRIPTION, CHK_ADDTTL, OTHER_AMT, OTHER_EXP_VENDOR, STATUS\) VALUES \(\?, \?, \?, \?, \?, \?, 2\)/);
    assert.deepEqual(inserts.map((c) => c.params), [
      [41, '1', 'DE0057', 1, '1500', 'V001'],
      [41, '3', 'DE0009', 0, '250', null],
    ]);
  });

  it('leaves TC Expense rows alone when the payload has no otherExpenses', async () => {
    const connection = fakeConnection();
    await replaceCalcChildren(connection, 41, { otherIncome: [] });
    assert.ok(!connection.calls.some((c) => c.sql.includes('STATUS = 2')));
  });
});
