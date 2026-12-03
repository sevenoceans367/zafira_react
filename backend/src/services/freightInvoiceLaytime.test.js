import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertDemRowsMatchClosedLaytime, laytimeSettlementAmount } from './freightInvoiceDb.js';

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
  // Answers each query the check makes. COA voyage: this vendor carries 25 of 100 cargo units.
  const conn = (laytimeRows, { coa = false } = {}) => ({
    calls: [],
    async query(sql, params) {
      this.calls.push({ sql, params });
      if (/FROM laytime_master/.test(sql)) return [laytimeRows];
      if (/FROM freight_cost_estimete_master/.test(sql)) return [[{ COAID: coa ? '7' : null, BL_QTY_FREIGHT: '25' }]];
      if (/FROM freight_cost_estimate_compare/.test(sql)) return [[{}]];
      if (/SUM\(QUANTITY\)/.test(sql)) return [[{ TOTAL_QTY: '100' }]];
      if (/DF_QUANTITY AS TOTAL_QTY/.test(sql)) return [[{ TOTAL_QTY: '0' }]];
      throw new Error('unexpected query ' + sql);
    },
  });
  const ctx = { fcaId: '143', vendorId: '27' };
  const row = { port: 'DP', portId: '9', randomId: '0', amount: 200, fullAmount: 200, prorate: 0 };
  const dem = (amount) => closed({ TIME_TO_DEMURRAGE: '1.0000', TTL_DEMURRAGE: String(amount) });

  it('refuses an amount from a laytime that was reopened after the invoice loaded', async () => {
    const reopened = conn([]);
    await assert.rejects(assertDemRowsMatchClosedLaytime(reopened, '33', [row], ctx), (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /discharge port laytime changed .*invoice USD 200\.00, now USD 0\.00/);
      return true;
    });
    assert.match(reopened.calls[0].sql, /SUBMITID = 5[\s\S]*LOCK IN SHARE MODE/);
    assert.deepEqual(reopened.calls[0].params, ['33', 'DP', '9', '0']);
  });

  it('refuses a closed laytime whose amount changed, and accepts a matching one', async () => {
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([closed({ TIME_TO_DESPATCH: '1', TTL_DESPATCH: '200.00' })]), '33', [row], ctx), /now USD -200\.00/);
    await assertDemRowsMatchClosedLaytime(conn([dem(200)]), '33', [row], ctx);
    // A screen from before this change sends no full amount; the billed amount is what is checked.
    await assertDemRowsMatchClosedLaytime(conn([dem(200)]), '33', [{ ...row, fullAmount: undefined }], ctx);
  });

  it('works out a prorated COA share itself and checks the billed amount against it', async () => {
    // 25% of $1,000 = $250.
    const share = { ...row, amount: 250, fullAmount: 1000, prorate: 1 };
    await assertDemRowsMatchClosedLaytime(conn([dem(1000)], { coa: true }), '33', [share], ctx);
    // Re-closed at $2,000: the share is now $500.
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(2000)], { coa: true }), '33', [share], ctx), /invoice USD 250\.00, now USD 500\.00/);
    // The wrong sign is refused even though the full amount matches.
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(1000)], { coa: true }), '33', [{ ...share, amount: -250 }], ctx), /now USD 250\.00/);
    // Prorate unticked: the full $1,000 is billed.
    await assertDemRowsMatchClosedLaytime(conn([dem(1000)], { coa: true }), '33', [{ ...share, amount: 1000, prorate: 0 }], ctx);
    // Prorate on a voyage that is not a COA bills the full amount, as the screen does.
    await assertDemRowsMatchClosedLaytime(conn([dem(1000)]), '33', [{ ...share, amount: 1000 }], ctx);
  });

  it('checks $0 rows too, so a laytime closed after loading is not billed as $0', async () => {
    const zero = { ...row, amount: 0, fullAmount: 0 };
    await assert.rejects(assertDemRowsMatchClosedLaytime(conn([dem(100)]), '33', [zero], ctx), /now USD 100\.00/);
    // Reversible or still-open ports stay at $0 and pass.
    await assertDemRowsMatchClosedLaytime(conn([]), '33', [zero], ctx);
  });
});
