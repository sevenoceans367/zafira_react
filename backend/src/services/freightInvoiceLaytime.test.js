import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertDemRowsMatchClosedLaytime, invoiceVoyageIsCoa, laytimeSettlementAmount } from './freightInvoiceDb.js';

const closed = (fields) => ({
  TTL_DEMURRAGE: '0.00', TTL_DESPATCH: '0.00', TTL_DEMURRAGE_MANUAL: null, TTL_DESPATCH_MANUAL: null,
  TIME_TO_DEMURRAGE: '00.00', TIME_TO_DESPATCH: '00.00', DETENTION: '0', ...fields,
});

describe('freight invoice laytime settlement', () => {
  it('applies a manual amount only on the side the port settles', () => {
    // 11 h allowed, 12 h counted, 3 h deducted -> 2 h despatch = $200, stale manual demurrage $200.
    assert.equal(laytimeSettlementAmount(closed({ TIME_TO_DESPATCH: '2.0000', TTL_DESPATCH: '200.00', TTL_DEMURRAGE_MANUAL: '200.00' })), -200);
    assert.equal(laytimeSettlementAmount(closed({ TIME_TO_DEMURRAGE: '5.0000', TTL_DEMURRAGE: '500.00', TTL_DEMURRAGE_MANUAL: '450.00', TTL_DESPATCH_MANUAL: '90.00' })), 450);
    assert.equal(laytimeSettlementAmount(closed({ TIME_TO_DESPATCH: '3.0000', TTL_DESPATCH: '300.00', TTL_DESPATCH_MANUAL: '250.00' })), -250);
    assert.equal(laytimeSettlementAmount(closed({ TIME_TO_DEMURRAGE: '5.0000', TTL_DEMURRAGE: '500.00' })), 500);
  });

  it('takes the side from time when the rate is zero, as the laytime statement does', () => {
    // 0.5 day despatch at $0/day, stored manual demurrage $200 and manual despatch $75.
    assert.equal(laytimeSettlementAmount(closed({ TIME_TO_DESPATCH: '0.5000', TTL_DEMURRAGE_MANUAL: '200.00', TTL_DESPATCH_MANUAL: '75.00' })), -75);
    assert.equal(laytimeSettlementAmount(closed({ TIME_TO_DEMURRAGE: '0.5000', TTL_DEMURRAGE_MANUAL: '200.00', TTL_DESPATCH_MANUAL: '75.00' })), 200);
  });

  it('bills Detention even when the Dry worksheet also shows despatch time', () => {
    assert.equal(laytimeSettlementAmount(closed({ DETENTION: '1', TIME_TO_DESPATCH: '1.0000', TTL_DEMURRAGE: '2400.00', TTL_DESPATCH: '500.00' })), 2400);
  });

  it('keeps the Legacy manual amount when the port has no side', () => {
    assert.equal(laytimeSettlementAmount(closed({ TTL_DEMURRAGE_MANUAL: '120.00', TTL_DESPATCH_MANUAL: '0' })), 120);
    assert.equal(laytimeSettlementAmount(closed({ TTL_DESPATCH_MANUAL: '60.00' })), -60);
    assert.equal(laytimeSettlementAmount(closed({})), 0);
  });
});

describe('freight invoice save checks billed laytime rows', () => {
  const conn = (rows) => ({ calls: [], async query(sql, params) { this.calls.push({ sql, params }); return [rows]; } });
  const row = { port: 'DP', portId: '9', randomId: '0', amount: 200, fullAmount: 200, prorate: 0 };
  const dem = (amount) => closed({ TIME_TO_DEMURRAGE: '1.0000', TTL_DEMURRAGE: String(amount) });

  it('refuses an amount from a laytime that was reopened after the invoice loaded', async () => {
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
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([closed({ TIME_TO_DESPATCH: '1', TTL_DESPATCH: '200.00' })]), '33', [row]), /closed laytime USD -200\.00/);
    await assertDemRowsMatchClosedLaytime(conn([dem(200)]), '33', [row]);
    // A screen from before this change sends no full amount; an unprorated row checks its amount.
    await assertDemRowsMatchClosedLaytime(conn([dem(200)]), '33', [{ ...row, fullAmount: null }]);
  });

  it('checks a prorated COA row against the full amount it was taken from', async () => {
    const share = { ...row, amount: 250, fullAmount: 1000, prorate: 1 };
    const coa = { isCoa: true };
    await assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [share], coa);
    // Re-closed at $2,000 after the screen loaded.
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(2000)]), '33', [share], coa), /closed laytime USD 2000\.00/);
    // A share with the wrong sign, or larger than the whole amount, is refused.
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [{ ...share, amount: -250 }], coa), /changed/);
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [{ ...share, amount: 1200 }], coa), /changed/);
    // Prorate unticked bills the full amount.
    await assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [{ ...share, amount: 1000, prorate: 0 }], coa);
    // A prorated row without the full amount (tab opened before this change) must reload.
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [{ ...share, fullAmount: null }], coa), /Reload the invoice/);
  });

  it('bills the whole amount when a row is marked prorated on a voyage that is not a COA', async () => {
    const flagged = { ...row, amount: 250, fullAmount: 1000, prorate: 1 };
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [flagged]), /invoice USD 250\.00, closed laytime USD 1000\.00/);
    await assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [{ ...flagged, amount: 1000 }]);
  });

  it('reads the COA flag the way the invoice screen does', () => {
    assert.equal(invoiceVoyageIsCoa({ COAID: null, QTY_TYPE_RADIO: '1' }, { COAID: null, QTY_TYPE_RADIO: '1' }), false);
    assert.equal(invoiceVoyageIsCoa({ COAID: '7' }, {}), true);
    // Only the nominated estimate (joined into the compare row) is a COA.
    assert.equal(invoiceVoyageIsCoa({ COAID: null }, { COAID: '7' }), true);
    assert.equal(invoiceVoyageIsCoa(null, { QTY_TYPE_RADIO: '2' }), true);
    assert.equal(invoiceVoyageIsCoa({}, { COAAID: '3' }), true);
  });

  it('checks $0 rows too, so a laytime closed after loading is not billed as $0', async () => {
    const zero = { ...row, amount: 0, fullAmount: 0 };
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(100)]), '33', [zero]), /closed laytime USD 100\.00/);
    // Reversible or still-open ports stay at $0 and pass.
    await assertDemRowsMatchClosedLaytime(conn([]), '33', [zero]);
  });
});
