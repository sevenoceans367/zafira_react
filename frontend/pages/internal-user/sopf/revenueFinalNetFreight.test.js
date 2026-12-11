import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEstimateCalculations } from './estimateCalculations.js';
import { buildEstimateSubmitPayload } from './buildEstimateSubmitPayload.js';
import {
  ADCOM_COMM_TYPE,
  BROKERAGE_COMM_TYPE,
  ensureStandardCargoCommissions,
} from './estimateDetail.constants.js';

// Legacy getFinalCalculation: txtRevenue = freight − address commission + other income
// (Bainbridge dryout/addcoaestimates.php:5534-5557, addestimate.php:5657-5680), and
// txtTotalOperationalCost = ORC + brokerage (addcoaestimates.php:5749, addestimate.php:5872).
// Legacy saves txtRevenue to REVENUES_FREIGHT (includes/functions_internal_user_dryout.inc.php
// insertTCITemplateDetailsNew / insertCOAestimatesDetails).

// Round 7 T1: Lump Sum 400000, 2.5% address, 1% brokerage, ORC 4000, port 10000 + 15000.
function form(overrides = {}) {
  return {
    estimateType: 2,
    tankType: '1',
    chkLumpsum: true,
    lumpsum: '400000',
    lumpsumQty: '20000',
    cargoRows: [{
      id: 'c1',
      cargoId: '5',
      cargoMt: '',
      rateUsdMt: '',
      amountUsd: '',
      commissions: ensureStandardCargoCommissions([
        { id: 'a1', commType: ADCOM_COMM_TYPE, percent: '2.5', amount: '', vendorId: '' },
        { id: 'b1', commType: BROKERAGE_COMM_TYPE, percent: '1', amount: '', vendorId: '' },
      ]),
    }],
    overageCargoRows: [],
    deadfreightCargoRows: [],
    tankerWsRows: [],
    portLegs: [{ id: 'l1', loadPortCost: '10000', discPortCost: '15000' }],
    orcRows: [{ id: 'o1', costId: '1', amount: '4000' }],
    otherIncomeRows: [],
    bunkerRows: [],
    secaBunkerRows: [],
    freightQtyRows: [],
    hireRows: [],
    ...overrides,
  };
}

describe('Revenue (Final Net Freight) row matches Legacy txtRevenue', () => {
  it('shows freight less address commission; brokerage stays in Operational Expenses', () => {
    const next = applyEstimateCalculations(form(), {});
    assert.equal(next.freightGross, '400000');
    assert.equal(next.addressCommAmt, '10000.00');
    assert.equal(next.brokerageAmt, '4000.00');
    assert.equal(next.revenue, '390000');
    assert.equal(next.operationalExpenses, '8000');
    assert.equal(next.totalPortCost, '25000');
  });

  it('rows add up: Revenue − Ops − Port − Bunker = Voyage Earnings = P&L, brokerage counted once', () => {
    const next = applyEstimateCalculations(form(), {});
    // 390000 − 8000 − 25000 − 0 = 357000 (same P&L as when Revenue showed 386000)
    assert.equal(next.voyageEarnings, '357000');
    assert.equal(next.profitLoss, '357000');
  });

  it('adds other income after address commission', () => {
    const next = applyEstimateCalculations(form({
      otherIncomeRows: [{ id: 'i1', amount: '1000', addComm: '0' }],
    }), {});
    assert.equal(next.totalOtherIncome, '1000');
    assert.equal(next.revenue, '391000');
    assert.equal(next.profitLoss, '358000');
  });

  it('saves the Legacy value to REVENUES_FREIGHT', () => {
    const next = applyEstimateCalculations(form(), {});
    assert.equal(buildEstimateSubmitPayload(next, 2).revenue, '390000');
  });
});
