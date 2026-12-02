import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { attachLegLaytimeValues, loadWorksheetHireInvoices } from './estimateDetailDb.js';

// Fake pools only — no database connection.

describe('attachLegLaytimeValues (F-4)', () => {
  const legs = [
    { fromPortId: '10', toPortId: '20', slaveRandomId: 'R1' },
    { fromPortId: '11', toPortId: '21', slaveRandomId: 'R2' },
  ];

  it('scopes to the slave1 leg and prefers manual demurrage, else −despatch (dryout.inc.php:16095)', async () => {
    let seen;
    const pool = {
      async query(sql, params) {
        seen = { sql, params };
        return [[
          { PORT: 'LP', PORTID: 10, RANDOMID: 'R1', CNT: 1, SUM1: '40000.00', MANU_SUM1: '46500.00', SUM2: '0', MANU_SUM2: '0' },
          { PORT: 'DP', PORTID: 20, RANDOMID: 'R1', CNT: 2, SUM1: '0', MANU_SUM1: '0.00', SUM2: '8000.00', MANU_SUM2: '0.00' },
          { PORT: 'LP', PORTID: 11, RANDOMID: 'OTHER', CNT: 1, SUM1: '9999', MANU_SUM1: '0', SUM2: '0', MANU_SUM2: '0' },
        ]];
      },
    };
    const detail = await attachLegLaytimeValues(pool, { portLegs: legs }, 77);
    assert.deepEqual(seen.params, [77]);
    assert.match(seen.sql, /SUBMITID = 5 AND REVERSIBLE != 1/);
    assert.equal(detail.portLegs[0].lpLaytimeIs, 1);
    assert.equal(detail.portLegs[0].lpLaytimeCost, '46500.00');
    assert.equal(detail.portLegs[0].dpLaytimeIs, 2);
    assert.equal(detail.portLegs[0].dpLaytimeCost, '-8000.00');
    // RANDOMID mismatch → no laytime for that leg.
    assert.equal(detail.portLegs[1].lpLaytimeIs, 0);
    assert.equal(detail.portLegs[1].lpLaytimeCost, '');
  });

  it('skips the query without a COMID', async () => {
    const pool = { async query() { throw new Error('should not query'); } };
    const detail = await attachLegLaytimeValues(pool, { portLegs: legs }, null);
    assert.equal(detail.portLegs[0].lpLaytimeIs, undefined);
  });
});

describe('loadWorksheetHireInvoices (F-5)', () => {
  it('maps active hire invoices up to this worksheet (updatecost_sheet_tci.php:3698)', async () => {
    let seen;
    const pool = {
      async query(sql, params) {
        seen = { sql, params };
        return [[
          { INVOICEID: 5, INVOICE_NO: 'H1', INVOICE_TYPE: 'Provisional', P_AMT: '150000.00' },
          { INVOICEID: 6, INVOICE_NO: 'H2', INVOICE_TYPE: 'Final', P_AMT: '172400.00' },
        ]];
      },
    };
    const invoices = await loadWorksheetHireInvoices(pool, 77, 12);
    assert.match(seen.sql, /STATUS = 1 AND FCAID <= \?/);
    assert.deepEqual(seen.params.slice(2), [77, 12]);
    assert.deepEqual(invoices[1], { invoiceId: 6, invoiceNo: 'H2', invoiceType: 'Final', pAmt: '172400.00' });
  });
});
