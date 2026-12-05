import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveIdentifyDetails } from './todoListDb.js';

// laytime_master as it exists in the zafira and bainbridge schemas: no STATUS / PAYMENT_STATUS.
const LAYTIME_COLUMNS = new Set(['COMID', 'LAYTIME_ID', 'PORT', 'PORTID', 'SUBMITID', 'VENDOR']);

function fakePool({ laytime } = {}) {
  return {
    async query(sql) {
      if (sql.includes('FROM laytime_master')) {
        const selected = sql.match(/SELECT\s+([\s\S]+?)\s+FROM/)[1].split(',').map((c) => c.trim());
        const unknown = selected.find((column) => !LAYTIME_COLUMNS.has(column));
        if (unknown) throw new Error(`Unknown column '${unknown}' in 'field list'`);
        return [[laytime]];
      }
      if (sql.includes('FROM port_master')) return [[{ PortName: 'PARADIP' }]];
      if (sql.includes('FROM freight_cost_estimete_master')) {
        return [[{ VOYAGE_NO: 'DO260022', VESSEL_IMO_ID: 1, VESSEL_NAME: 'OCEAN CHARM', DTCVENDORID: '' }]];
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

const laytimeRow = { COMID: 33, LAYTIME_ID: 13, SUBMITID: 1, PORT: 'LP', PORTID: 6910, VENDOR: 'CH0011' };
const laytimeAlert = { IDENTIFY: 'LAYTIME', IDENTIFYID: 13 };

describe('To-Do LAYTIME alerts (to_do_list.php laytime branch)', () => {
  it('reads only columns laytime_master has, so a visible LAYTIME alert no longer fails the list (ZAF-161)', async () => {
    const details = await resolveIdentifyDetails(fakePool({ laytime: laytimeRow }), laytimeAlert, 'payable');
    assert.deepEqual(details, {
      comid: 33,
      voyageNo: 'DO260022',
      vesselName: 'OCEAN CHARM',
      formName: 'LAYTIME',
      invoiceNo: 'LP - PARADIP',
      payType: 'Receivable',
      vendorCode: 'CH0011',
      status: 1,
      paymentStatus: '',
    });
  });

  it('has no payment status, so the row lists under Payable and never under Hold', async () => {
    const details = await resolveIdentifyDetails(fakePool({ laytime: laytimeRow }), laytimeAlert, 'hold');
    assert.equal(details.paymentStatus, '');
    assert.equal(details.payType, 'HOLD');
  });

  it('keeps a blank vendor blank', async () => {
    const details = await resolveIdentifyDetails(
      fakePool({ laytime: { ...laytimeRow, VENDOR: null } }),
      laytimeAlert,
      'payable',
    );
    assert.equal(details.vendorCode, '');
  });
});
