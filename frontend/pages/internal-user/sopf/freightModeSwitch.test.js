import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEstimateCalculations } from './estimateCalculations.js';
import { buildEstimateSubmitPayload } from './buildEstimateSubmitPayload.js';
import {
  ADCOM_COMM_TYPE,
  BROKERAGE_COMM_TYPE,
  ensureStandardCargoCommissions,
} from './estimateDetail.constants.js';

// Spot estimates and COA voyages share this form and calc. Legacy getFinalCalculation
// (sopf/addestimate.php:5347, dryout/addcoaestimates.php:5082) reads only the selected
// freight mode, and an empty mode gives 0.

const calc = (form) => applyEstimateCalculations(form, {});

const commissions = () => ensureStandardCargoCommissions([
  { id: 'a1', commType: ADCOM_COMM_TYPE, percent: '2.5', amount: '', vendorId: '' },
  { id: 'b1', commType: BROKERAGE_COMM_TYPE, percent: '1.25', amount: '', vendorId: '' },
]);

const emptyWsRow = () => ({
  id: 'w1', minCargoQty: '', minFlatRate: '', minWs: '', oveCargoQty: '', oveFlatRate: '', oveWs: '',
});

function form(overrides = {}) {
  return {
    estimateType: 2,
    tankType: '1',
    chkLumpsum: true,
    lumpsum: '',
    lumpsumQty: '',
    cargoRows: [{ id: 'c1', cargoId: '5', cargoMt: '', rateUsdMt: '', amountUsd: '', commissions: commissions() }],
    overageCargoRows: [],
    deadfreightCargoRows: [],
    tankerWsRows: [emptyWsRow()],
    portLegs: [],
    orcRows: [],
    otherIncomeRows: [],
    bunkerRows: [],
    secaBunkerRows: [],
    freightQtyRows: [],
    hireRows: [],
    ...overrides,
  };
}

// Saved estimates whose stored freight matches their inputs. Expected values were taken
// from the calc before this change; opening these must give the same numbers.
// Revenue is Legacy txtRevenue (freight − address commission); profitLoss still deducts
// brokerage once, so it is the same as before Revenue stopped netting brokerage.
const savedLumpsum = () => form({
  lumpsum: '100000', lumpsumQty: '10000', freightGross: '100000', cargoQuantity: '10000',
});
const savedWorldScale = () => form({
  chkLumpsum: false,
  freightGross: '393750',
  cargoQuantity: '22000',
  tankerWsRows: [{
    id: 'w1', minCargoQty: '20000', minFlatRate: '12.5', minWs: '150', oveCargoQty: '2000', oveFlatRate: '6.25', oveWs: '150',
  }],
});
const savedMultiple = () => form({
  tankType: '2',
  chkLumpsum: false,
  freightGross: '157500',
  cargoQuantity: '5500',
  cargoRows: [{ id: 'c1', cargoId: '5', cargoMt: '5000', rateUsdMt: '30', amountUsd: '', commissions: commissions() }],
  overageCargoRows: [{ id: 'o1', cargoId: '5', cargoMt: '500', rateUsdMt: '15', amountUsd: '', commissions: [] }],
});

const totals = (f) => ({
  freightGross: f.freightGross,
  cargoQuantity: f.cargoQuantity,
  addressCommAmt: f.addressCommAmt,
  brokerageAmt: f.brokerageAmt,
  revenue: f.revenue,
  profitLoss: f.profitLoss,
});

describe('tanker freight mode switch (reviewer repro)', () => {
  it('Lump Sum → World Scale with nothing entered gives freight 0 and qty 0', () => {
    const ls = calc(savedLumpsum());
    assert.equal(ls.freightGross, '100000');
    assert.equal(ls.cargoQuantity, '10000');

    const ws = calc({ ...ls, chkLumpsum: false });
    assert.equal(ws.freightGross, '');
    assert.equal(ws.cargoQuantity, '');
    assert.equal(ws.revenue, '');
    assert.equal(ws.addressCommAmt, '');
    // A second recalc must not pick the old value back up.
    assert.equal(calc(ws).freightGross, '');

    const payload = buildEstimateSubmitPayload(ws, 2);
    assert.equal(payload.freightGross, '');
    assert.equal(payload.cargoQuantity, '');
    assert.equal(payload.chkLumpsum, false);
  });

  it('switching back to Lump Sum brings the typed Lump Sum values back', () => {
    const ws = calc({ ...calc(savedLumpsum()), chkLumpsum: false });
    const back = calc({ ...ws, chkLumpsum: true });
    assert.equal(back.freightGross, '100000');
    assert.equal(back.cargoQuantity, '10000');
  });

  it('World Scale → Lump Sum uses only the Lump Sum fields', () => {
    const ws = calc(savedWorldScale());
    assert.equal(ws.freightGross, '393750');

    const emptyLs = calc({ ...ws, chkLumpsum: true });
    assert.equal(emptyLs.freightGross, '');
    assert.equal(emptyLs.cargoQuantity, '');

    const typedLs = calc({ ...emptyLs, lumpsum: '250000', lumpsumQty: '15000' });
    assert.equal(typedLs.freightGross, '250000');
    assert.equal(typedLs.cargoQuantity, '15000');

    // Back to World Scale: the WS rows were kept, so their totals return.
    const backToWs = calc({ ...typedLs, chkLumpsum: false });
    assert.equal(backToWs.freightGross, '393750');
    assert.equal(backToWs.cargoQuantity, '22000');
  });

  it('Lump Sum → Multiple with no cargo rows gives 0; filled rows give their totals', () => {
    const ls = calc(savedLumpsum());
    // TankerFreightModeSection setCargoType('2') sets tankType 2 and clears chkLumpsum.
    const multiple = calc({ ...ls, tankType: '2', chkLumpsum: false });
    assert.equal(multiple.freightGross, '');
    assert.equal(multiple.cargoQuantity, '');

    const filled = calc({
      ...multiple,
      cargoRows: [{ ...multiple.cargoRows[0], cargoMt: '5000', rateUsdMt: '30' }],
    });
    assert.equal(filled.freightGross, '150000');
    assert.equal(filled.cargoQuantity, '5000');
  });

  it('World Scale → Multiple ignores the WS rows', () => {
    const multiple = calc({ ...calc(savedWorldScale()), tankType: '2', chkLumpsum: false });
    assert.equal(multiple.freightGross, '');
    assert.equal(multiple.cargoQuantity, '');
  });

  it('Multiple → Single ignores the cargo rows left from Multiple', () => {
    const multiple = calc(savedMultiple());
    assert.equal(multiple.freightGross, '157500');

    // setCargoType('1') keeps chkLumpsum false → World Scale with empty WS rows.
    const ws = calc({ ...multiple, tankType: '1' });
    assert.equal(ws.freightGross, '');
    assert.equal(ws.cargoQuantity, '');

    const ls = calc({ ...ws, chkLumpsum: true, lumpsum: '90000', lumpsumQty: '9000' });
    assert.equal(ls.freightGross, '90000');
    assert.equal(ls.cargoQuantity, '9000');
  });
});

describe('saved consistent estimates calculate as before', () => {
  it('Lump Sum estimate', () => {
    const first = calc(savedLumpsum());
    assert.deepEqual(totals(first), {
      freightGross: '100000',
      cargoQuantity: '10000',
      addressCommAmt: '2500.00',
      brokerageAmt: '1250.00',
      revenue: '97500',
      profitLoss: '96250',
    });
    assert.deepEqual(totals(calc(first)), totals(first));
  });

  it('World Scale estimate', () => {
    const first = calc(savedWorldScale());
    assert.deepEqual(totals(first), {
      freightGross: '393750',
      cargoQuantity: '22000',
      addressCommAmt: '9843.75',
      brokerageAmt: '4921.88',
      revenue: '383906.25',
      profitLoss: '378984.37',
    });
    assert.deepEqual(totals(calc(first)), totals(first));
  });

  it('Multiple estimate', () => {
    const first = calc(savedMultiple());
    assert.deepEqual(totals(first), {
      freightGross: '157500',
      cargoQuantity: '5500',
      addressCommAmt: '3750.00',
      brokerageAmt: '1875.00',
      revenue: '153750',
      profitLoss: '151875',
    });
    assert.deepEqual(totals(calc(first)), totals(first));
  });

  it('Gas lumpsum, Gas base freight and Dry rate / LS estimates', () => {
    assert.deepEqual(
      totals(calc(form({
        estimateType: 1, gasMarket: '2', gasLumsum: '400000', lumpsum: '400000', cargoQuantity: '10000', freightGross: '400000',
      }))),
      {
        freightGross: '400000', cargoQuantity: '10000', addressCommAmt: '10000.00', brokerageAmt: '5000.00', revenue: '390000', profitLoss: '385000',
      },
    );
    assert.deepEqual(
      totals(calc(form({
        estimateType: 1, gasMarket: '1', gasBaseRate: '25', cargoQuantity: '10000', freightGross: '250000',
      }))),
      {
        freightGross: '250000', cargoQuantity: '10000', addressCommAmt: '6250.00', brokerageAmt: '3125.00', revenue: '243750', profitLoss: '240625',
      },
    );
    assert.deepEqual(
      totals(calc(form({
        estimateType: 3, dryMarket: '1', marketRate: '23.4', tankerFreightRate: '23.4', cargoQuantity: '32000', dfQty: '1000', freightGross: '772200',
      }))),
      {
        freightGross: '772200', cargoQuantity: '32000', addressCommAmt: '19305.00', brokerageAmt: '9652.50', revenue: '752895', profitLoss: '743242.5',
      },
    );
    assert.deepEqual(
      totals(calc(form({
        estimateType: 3, dryMarket: '2', lumpsum: '600000', cargoQuantity: '50000', freightGross: '600000',
      }))),
      {
        freightGross: '600000', cargoQuantity: '50000', addressCommAmt: '15000.00', brokerageAmt: '7500.00', revenue: '585000', profitLoss: '577500',
      },
    );
  });
});

describe('gas freight method switch', () => {
  it('Lumpsum → Base Freight with no rate gives 0, and back', () => {
    const ls = calc(form({
      estimateType: 1, gasMarket: '2', gasLumsum: '400000', lumpsum: '400000', cargoQuantity: '10000',
    }));
    assert.equal(ls.freightGross, '400000');

    // GasFreightModeSection setGasMarket('1') clears gasLumsum / lumpsum.
    const base = calc({ ...ls, gasMarket: '1', gasLumsum: '', lumpsum: '' });
    assert.equal(base.freightGross, '');
    assert.equal(base.cargoQuantity, '10000');

    const typed = calc({ ...base, gasBaseRate: '25' });
    assert.equal(typed.freightGross, '250000');

    // setGasMarket('2') clears gasBaseRate.
    const lsAgain = calc({ ...typed, gasMarket: '2', gasBaseRate: '' });
    assert.equal(lsAgain.freightGross, '');
  });

  it('gas qty is the typed Quantity, not the cargo rows or tanker Lump Sum qty', () => {
    const next = calc(form({
      estimateType: 1,
      gasMarket: '1',
      gasBaseRate: '10',
      cargoQuantity: '3000',
      lumpsumQty: '9999',
      cargoRows: [{ id: 'c1', cargoId: '5', cargoMt: '7777', rateUsdMt: '', amountUsd: '', commissions: [] }],
    }));
    assert.equal(next.cargoQuantity, '3000');
    assert.equal(next.freightGross, '30000');
  });
});

describe('dry cargo type switch', () => {
  it('Multiple → Single with no rate or LS gives 0, not the Multiple cargo amounts', () => {
    const multiple = calc(form({
      estimateType: 3,
      tankType: '2',
      chkLumpsum: false,
      dryMarket: '1',
      cargoRows: [{ id: 'c1', cargoId: '5', cargoMt: '2000', rateUsdMt: '50', amountUsd: '', commissions: [] }],
    }));
    assert.equal(multiple.freightGross, '100000');
    assert.equal(multiple.cargoQuantity, '2000');

    const single = calc({ ...multiple, tankType: '1' });
    assert.equal(single.freightGross, '');
  });

  it('Single QTY does not fall back to the Multiple cargo rows', () => {
    const single = calc(form({
      estimateType: 3,
      tankType: '1',
      dryMarket: '1',
      marketRate: '20',
      cargoQuantity: '',
      cargoRows: [{ id: 'c1', cargoId: '5', cargoMt: '2000', rateUsdMt: '50', amountUsd: '', commissions: [] }],
    }));
    assert.equal(single.cargoQuantity, '');
    assert.equal(single.freightGross, '');

    const typed = calc({ ...single, cargoQuantity: '3000' });
    assert.equal(typed.cargoQuantity, '3000');
    assert.equal(typed.freightGross, '60000');
  });
});
