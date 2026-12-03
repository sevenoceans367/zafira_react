import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertDemRowsMatchClosedLaytime, laytimeSettlementAmount } from './freightInvoiceDb.js';

describe('freight invoice laytime settlement', () => {
  it('applies a manual amount only on the side the port settles', () => {
    // Review case: 11 h allowed, 12 h counted, 3 h deducted -> 2 h despatch = $200, stale manual demurrage $200.
    assert.equal(laytimeSettlementAmount({ TTL_DEMURRAGE: '0.00', TTL_DESPATCH: '200.00', TTL_DEMURRAGE_MANUAL: '200.00', TTL_DESPATCH_MANUAL: '0.00' }), -200);
    assert.equal(laytimeSettlementAmount({ TTL_DEMURRAGE: '500.00', TTL_DESPATCH: '0.00', TTL_DEMURRAGE_MANUAL: '450.00', TTL_DESPATCH_MANUAL: '90.00' }), 450);
    assert.equal(laytimeSettlementAmount({ TTL_DEMURRAGE: '0.00', TTL_DESPATCH: '300.00', TTL_DEMURRAGE_MANUAL: '0.00', TTL_DESPATCH_MANUAL: '250.00' }), -250);
    assert.equal(laytimeSettlementAmount({ TTL_DEMURRAGE: '500.00', TTL_DESPATCH: '0.00', TTL_DEMURRAGE_MANUAL: null, TTL_DESPATCH_MANUAL: null }), 500);
    // Nothing calculated on either side: the manual amount stands, as in Legacy.
    assert.equal(laytimeSettlementAmount({ TTL_DEMURRAGE: '0.00', TTL_DESPATCH: '0.00', TTL_DEMURRAGE_MANUAL: '120.00', TTL_DESPATCH_MANUAL: '0' }), 120);
    assert.equal(laytimeSettlementAmount({ TTL_DEMURRAGE: '0.00', TTL_DESPATCH: '0.00', TTL_DEMURRAGE_MANUAL: '', TTL_DESPATCH_MANUAL: '' }), 0);
  });

  const conn = (rows) => ({ calls: [], async query(sql, params) { this.calls.push({ sql, params }); return [rows]; } });
  const row = { port: 'DP', portId: '9', randomId: '0', amount: 200, prorate: 0 };

  it('refuses to save an amount from a laytime that was reopened after the invoice loaded', async () => {
    const reopened = conn([]);
    await assert.rejects(assertDemRowsMatchClosedLaytime(reopened, '33', [row]), (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /discharge port laytime changed .*invoice USD 200\.00, closed laytime USD 0\.00/);
      return true;
    });
    assert.match(reopened.calls[0].sql, /SUBMITID = 5[\s\S]*LOCK IN SHARE MODE/);
    assert.deepEqual(reopened.calls[0].params, ['33', 'DP', '9', '0']);
  });

  it('refuses a closed laytime whose amount changed, and accepts a matching one', async () => {
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([{ TTL_DEMURRAGE: '0', TTL_DESPATCH: '200.00' }]), '33', [row]), /closed laytime USD -200\.00/);
    await assertDemRowsMatchClosedLaytime(conn([{ TTL_DEMURRAGE: '200.00', TTL_DESPATCH: '0' }]), '33', [row]);
  });

  it('checks only the sign of a prorated COA share and skips zero rows', async () => {
    await assertDemRowsMatchClosedLaytime(conn([{ TTL_DEMURRAGE: '800.00', TTL_DESPATCH: '0' }]), '33', [{ ...row, prorate: 1 }]);
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([]), '33', [{ ...row, prorate: 1 }]), /changed/);
    const untouched = conn([]);
    await assertDemRowsMatchClosedLaytime(untouched, '33', [{ ...row, amount: 0 }]);
    assert.equal(untouched.calls.length, 0);
  });
});
