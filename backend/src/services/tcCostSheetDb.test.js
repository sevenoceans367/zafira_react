import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { tripSlave1Fields } from './tcCostSheetDb.js';

const trip = {
  randomId: '93761',
  nettHireInvoice: '2915325.00',
  addCommVendor: 'AC0001',
  brokerCommVendor: '',
  ttlRevVendor: 'CH1058',
  tcCpDate: '03-03-2026',
  tcCpNumber: 'S260027',
  tcDeliveryPort: 'Huangpu',
  tcRedeliveryPort: 'Passero',
  tcFinalHireage: '4278290.89',
  tcFinalVendor: 'SO1272',
  tcLessOffHire: '12000',
  tcIlohc: '5000',
  hirePeriods: [{ delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', days: '348.62569' }],
};

describe('worksheet trip slave1 columns (updatecost_sheet_tc.php parity)', () => {
  it('writes the charterer-side vendors and Net Hire to invoice', () => {
    const fields = tripSlave1Fields(trip, {}, 'tcinout');
    assert.equal(fields.NET_HIRE_AMT, '2915325.00');
    assert.equal(fields.ADD_COMM_VENDOR, 'AC0001');
    assert.equal(fields.BROKER_COMM_VENDOR, null);
    assert.equal(fields.TTL_REV_VENDOR, 'CH1058');
    assert.equal(fields.RANDOMID, '93761');
  });

  it('writes the TC In scalars and final hire-age vendor on a TC In/TC Out sheet', () => {
    const fields = tripSlave1Fields(trip, {}, 'tcinout');
    assert.equal(fields.TC_FINAL_HIERAGE, '4278290.89');
    assert.equal(fields.TC_FINAL_HIERAGE_VENDOR, 'SO1272');
    assert.equal(fields.TC_OFF_HIRE, '12000');
    assert.equal(fields.TXT_ILOHC_TC, '5000');
    assert.equal(fields.TC_CP_NUMBER, 'S260027');
    assert.equal(fields.TC_CP_DATE, '2026-03-03');
  });

  it('follows the estimate save on a TC Out sheet: final hire-age 0, no TC In vendor', () => {
    const fields = tripSlave1Fields(trip, {}, 'tcout');
    assert.equal(fields.TC_FINAL_HIERAGE, '0');
    assert.equal(fields.TC_FINAL_HIERAGE_VENDOR, null);
    assert.equal(fields.TC_OFF_HIRE, null);
    assert.equal(fields.TTL_REV_VENDOR, 'CH1058');
    assert.equal(fields.NET_HIRE_AMT, '2915325.00');
  });
});
