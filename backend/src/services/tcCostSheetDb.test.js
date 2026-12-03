import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { tripSlave1Fields } from './tcCostSheetDb.js';

const trip = {
  randomId: '93761',
  nettHireInvoice: '2915325.00',
  addCommVendor: 'AC0001',
  brokerCommVendor: '',
  ttlRevVendor: 'CH1058',
  tcFinalHireage: '4278290.89',
  tcFinalVendor: 'SO1272',
  hirePeriods: [{ delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', days: '348.62569' }],
};

describe('worksheet trip slave1 columns (updatecost_sheet_tc.php parity)', () => {
  it('writes the charterer-side vendors and Net Hire to invoice', () => {
    const fields = tripSlave1Fields(trip, {});
    assert.equal(fields.NET_HIRE_AMT, '2915325.00');
    assert.equal(fields.ADD_COMM_VENDOR, 'AC0001');
    assert.equal(fields.BROKER_COMM_VENDOR, null);
    assert.equal(fields.TTL_REV_VENDOR, 'CH1058');
    assert.equal(fields.RANDOMID, '93761');
  });

  it('leaves the TC In scalars to resolveCostSheetTcIn, so trips 2+ keep their stored values', () => {
    const fields = tripSlave1Fields(trip, {});
    const tcInColumns = [
      'TC_CP_DATE', 'TC_CP_NUMBER', 'TC_PORT_DELIVERY', 'TC_PORT_REDELIVERY', 'TC_FINAL_HIERAGE',
      'TC_FINAL_HIERAGE_VENDOR', 'TC_CVE_MONTH_OFFHIRE', 'TC_CVE_AMOUNT_OFFHIRE', 'TC_BUNKERS_ON_OWNER',
      'TC_OFF_HIRE', 'TXT_ILOHC_TC',
    ];
    assert.deepEqual(tcInColumns.filter((col) => col in fields), []);
  });
});
