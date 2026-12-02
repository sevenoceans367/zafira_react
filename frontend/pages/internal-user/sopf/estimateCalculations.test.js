import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEstimateCalculations,
  calcLaytimeWorkingDays,
  computeEstimateTotals,
  legacyTimeDiffDays,
} from './estimateCalculations.js';
import {
  ADCOM_COMM_TYPE,
  BROKERAGE_COMM_TYPE,
  ensureStandardCargoCommissions,
} from './estimateDetail.constants.js';

// Expected values are worked from Bainbridge Legacy internal-user/sopf/addestimate.php
// (estimate) and updatecost_sheet_tci.php (Voyage Worksheet) getFinalCalculation.

describe('tanker Worldscale freight (SOPF-01)', () => {
  it('multiplies by distance leg / total distance (addestimate.php:5414)', () => {
    const totals = computeEstimateTotals({
      tankerWsRows: [{
        minCargoQty: '10000',
        minFlatRate: '20',
        minWs: '100',
        minDisLeg: '500',
        minDistance: '1000',
        oveCargoQty: '2000',
        oveFlatRate: '50',
        oveWs: '100',
        oveDisLeg: '1000',
        oveDistance: '1000',
      }],
    });
    assert.equal(totals.tankerWsRows[0].minAmount, '100000');
    assert.equal(totals.tankerWsRows[0].oveAmount, '100000');
    assert.equal(totals.tankerWsRows[0].totalAmount, '200000');
  });

  it('is 0 when total distance is blank (NaN / Infinity → 0)', () => {
    const totals = computeEstimateTotals({
      tankerWsRows: [{ minCargoQty: '10000', minFlatRate: '20', minWs: '100', minDisLeg: '500' }],
    });
    assert.equal(totals.tankerWsRows[0].minAmount, '0');
  });
});

describe('other income (SOPF-02, A3-08)', () => {
  it('blank add-comm percent gives net 0 (parseFloat("") is NaN)', () => {
    const totals = computeEstimateTotals({ otherIncomeRows: [{ amount: '25000', addComm: '' }] });
    assert.equal(totals.otherIncomeRows[0].netAmount, '0.00');
    assert.equal(totals.totalOtherIncome, '');
  });

  it('net = amount − amount × percent / 100', () => {
    const totals = computeEstimateTotals({ otherIncomeRows: [{ amount: '10000', addComm: '2.5' }] });
    assert.equal(totals.otherIncomeRows[0].netAmount, '9750');
    assert.equal(totals.totalOtherIncome, '9750');
  });

  it('clearing the amount recomputes net to 0 (no stale net)', () => {
    const totals = computeEstimateTotals({
      otherIncomeRows: [{ amount: '', addComm: '0', netAmount: '5000' }],
    });
    assert.equal(totals.otherIncomeRows[0].netAmount, '0.00');
    assert.equal(totals.totalOtherIncome, '');
  });
});

describe('demurrage (SOPF-03, SOPF-04, SOPF-05)', () => {
  const leg = { demmDaysLp: '5', demmRateLp: '10000', loadPortTerms: '4' };

  it('Voyage Earnings has no demurrage term; P&L keeps it (addestimate.php:6021-6022)', () => {
    const totals = computeEstimateTotals({ portLegs: [leg] });
    assert.equal(totals.demurrageRevenue, '50000');
    assert.equal(totals.voyageEarnings, '');
    assert.equal(totals.profitLoss, '50000');
  });

  it('no demurrage commission in operational cost (addestimate.php:6011)', () => {
    const totals = computeEstimateTotals({ demurrageBrokerPercent: '2.5', portLegs: [leg] });
    assert.equal(totals.operationalExpenses, '');
    assert.equal(totals.profitLoss, '50000');
  });

  it('net = actual − actual × ADD comm % (addestimate.php:6525-6551)', () => {
    const totals = computeEstimateTotals({ portLegs: [{ ...leg, ddcLpAddComm: '3.75' }] });
    assert.equal(totals.portLegs[0].ddcLpReal, '50000.00');
    assert.equal(totals.portLegs[0].ddcLpNett, '48125.00');
    assert.equal(totals.demurrageRevenue, '48125');
  });
});

describe('laytime working days (SOPF-06)', () => {
  it('rounds like PHP txtWDays toFixed(3)', () => {
    assert.equal(calcLaytimeWorkingDays(100, 30, 1, 2), 0.139);
    const totals = computeEstimateTotals({
      estimateType: 2,
      portLegs: [{ loadQty: '100', loadPortRate: '30', loadPortTerms: '1' }],
    });
    assert.equal(totals.portLegs[0].loadPortWorkDays, '0.139');
  });
});

describe('off hire / delivery bunkers (A3-01, A3-04, owner account)', () => {
  it('rewrites off-hire, off-hire bunker, delivery and redelivery amounts every calc', () => {
    const totals = computeEstimateTotals({
      offHireRows: [{
        days: '2',
        rate: '1000',
        amount: '9999',
        bunkers: [{ qty: '10', price: '500', amount: '1', calc: true }],
      }],
      deliveryBunkerRows: [{ qty: '100', price: '600', amount: '1' }],
      redeliveryBunkerRows: [{ qty: '50', price: '600', amount: '1' }],
    });
    assert.equal(totals.offHireRows[0].amount, '2000');
    assert.equal(totals.offHireRows[0].bunkers[0].amount, '5000');
    assert.equal(totals.deliveryBunkerRows[0].amount, '60000');
    assert.equal(totals.redeliveryBunkerRows[0].amount, '30000');
    // Less Off Hire = 2000 + owner bunker 5000
    assert.equal(totals.lessOffHire, '7000');
  });

  it('derives off-hire days from From/To (getTimeDiff toFixed(5), addestimate.php:5934-5940)', () => {
    const totals = computeEstimateTotals({
      offHireRows: [{ from: '01-01-2026 00:00', to: '04-01-2026 12:00', days: '', rate: '10000' }],
    });
    assert.equal(totals.offHireRows[0].days, '3.50000');
    assert.equal(totals.offHireRows[0].amount, '35000');
  });

  it('date-only values give 0 like getDateWithSpecificFormat', () => {
    assert.equal(legacyTimeDiffDays('04-01-2026', '01-01-2026'), 0);
  });

  it('counts only checked (ChkOFFHireCal) bunkers; unchecked / unset are not deducted', () => {
    const totals = computeEstimateTotals({
      offHireRows: [{
        days: '0',
        rate: '0',
        bunkers: [
          { qty: '10', price: '500', calc: false },
          { qty: '10', price: '400' },
          { qty: '10', price: '300', calc: true },
        ],
      }],
    });
    assert.equal(totals.lessOffHire, '3000');
  });
});

describe('hire rows (A3-05)', () => {
  const hireRows = [
    { hireDays: '', hireRate: '0' },
    { hireDays: '10', hireRate: '5000', hireFrom: '01-01-2026 00:00', hireTo: '06-01-2026 00:00' },
  ];

  it('estimate uses typed days for rows ≥ 2 (addestimate.php:5845-5851 getTimeDiff commented out)', () => {
    const totals = computeEstimateTotals({ hireRows });
    assert.equal(totals.hireRows[1].hireAmt, '50000');
  });

  it('Voyage Worksheet uses the From/To span', () => {
    const totals = computeEstimateTotals({ _worksheet: true, hireRows });
    assert.equal(totals.hireRows[1].hireAmt, '25000');
  });
});

describe('hireage (F-2, F-9)', () => {
  it('Final Hire-age includes ILOHC; P&L is reduced by ILOHC once (addestimate.php:6003/6022)', () => {
    const totals = computeEstimateTotals({
      orcRows: [{ costId: '12', costName: 'ILOHC', amount: '5000' }],
    });
    assert.equal(totals.netHireage, '5000');
    assert.equal(totals.profitLoss, '-5000');
  });

  it('blank CVE Off Hire is 0, not the main CVE (addestimate.php:5977-5981)', () => {
    const totals = computeEstimateTotals({
      cvePerMonth: '1500',
      offHireCve: '',
      offHireRows: [{ days: '4', rate: '12000' }],
    });
    assert.equal(totals.offHireCveAmt, '');
    assert.equal(totals.lessOffHire, '48000');
  });

  it('CVE Off Hire = CVE × 12 / 365 × off-hire days', () => {
    const totals = computeEstimateTotals({
      offHireCve: '1500',
      offHireRows: [{ days: '4', rate: '12000' }],
    });
    assert.equal(totals.offHireCveAmt, '197.26');
    assert.equal(totals.lessOffHire, '48197.26');
  });
});

describe('revenue and operational cost (F-10)', () => {
  it('revenue = gross − address comm + other income; brokerage only in operational cost', () => {
    const next = applyEstimateCalculations({
      estimateType: 3,
      dryMarket: '1',
      tankType: '1',
      tankerFreightRate: '100',
      cargoQuantity: '10000',
      cargoRows: [{
        id: '1',
        cargoMt: '',
        rateUsdMt: '',
        amountUsd: '',
        commissions: ensureStandardCargoCommissions([
          { id: 'c1', commType: ADCOM_COMM_TYPE, percent: '2.5', amount: '', vendorId: '' },
          { id: 'c2', commType: BROKERAGE_COMM_TYPE, percent: '1.25', amount: '', vendorId: '' },
        ]),
      }],
      portLegs: [],
    }, {});
    assert.equal(next.freightGross, '1000000');
    assert.equal(next.revenue, '975000');
    assert.equal(next.operationalExpenses, '12500');
    // P&L unchanged: 1,000,000 − 25,000 − 12,500
    assert.equal(next.profitLoss, '962500');
  });
});

describe('Voyage Worksheet (F-4, F-5, F-6, F-7)', () => {
  it('Voyage Earnings subtracts Final Hire-age on the worksheet, hireage CVE on the estimate', () => {
    const form = { ballastBonus: '310000', cvePerMonth: '1500' };
    const estimate = computeEstimateTotals(form);
    const worksheet = computeEstimateTotals({ ...form, _worksheet: true });
    assert.equal(estimate.netHireage, worksheet.netHireage);
    // estimate: 0 − 0 − hireage CVE (no hire days → 0)
    assert.equal(estimate.voyageEarnings, '');
    // worksheet: 0 − 0 − Final Hire-age (updatecost_sheet_tci.php:7173)
    assert.equal(worksheet.voyageEarnings, String(-Number(worksheet.netHireage)));
  });

  it('a Final hire invoice replaces Final Hire-age in Voyage Earnings / P&L (worksheet only)', () => {
    const hireInvoices = [
      { invoiceId: 1, invoiceNo: 'H1', invoiceType: 'Provisional', pAmt: '150000' },
      { invoiceId: 2, invoiceNo: 'H2', invoiceType: 'Final', pAmt: '172400' },
    ];
    const worksheet = computeEstimateTotals({ ballastBonus: '310000', hireInvoices, _worksheet: true });
    assert.equal(worksheet.netHireage, '310000');
    assert.equal(worksheet.voyageEarnings, '-322400');
    assert.equal(worksheet.profitLoss, '-322400');

    const provisionalOnly = computeEstimateTotals({
      ballastBonus: '310000',
      hireInvoices: hireInvoices.slice(0, 1),
      _worksheet: true,
    });
    assert.equal(provisionalOnly.profitLoss, '-310000');

    const estimate = computeEstimateTotals({ ballastBonus: '310000', hireInvoices });
    assert.equal(estimate.profitLoss, '-310000');
  });

  it('supply bunkers drive Bunker Expenses on the worksheet (updatecost_sheet_tci.php:5454)', () => {
    const bunkerRows = [
      { identify: 'CONSUMPTION', bunkerGradeId: '29', qty: '400', price: '550' },
      { identify: 'SUPPLY', bunkerGradeId: '29', qty: '500', price: '610' },
    ];
    const worksheet = computeEstimateTotals({ bunkerRows, _worksheet: true });
    assert.equal(worksheet.totalBunkerCost, '305000');
    const estimate = computeEstimateTotals({ bunkerRows });
    assert.equal(estimate.totalBunkerCost, '220000');
  });

  it('worksheet Actual demurrage = submitted laytime value (updatecost_sheet_tci.php:2243-2283)', () => {
    const leg = {
      demmDaysLp: '2',
      demmRateLp: '10000',
      loadPortTerms: '4',
      lpLaytimeIs: '1',
      lpLaytimeCost: '46500.00',
      dpLaytimeIs: '1',
      dpLaytimeCost: '-8000.00',
    };
    const worksheet = computeEstimateTotals({ portLegs: [leg], _worksheet: true });
    assert.equal(worksheet.portLegs[0].ddcLpEst, '20000.00');
    assert.equal(worksheet.portLegs[0].ddcLpReal, '46500.00');
    assert.equal(worksheet.portLegs[0].ddcDpReal, '-8000.00');
    assert.equal(worksheet.demurrageRevenue, '38500');

    const estimate = computeEstimateTotals({ portLegs: [leg] });
    assert.equal(estimate.portLegs[0].ddcLpReal, '20000.00');
    assert.equal(estimate.demurrageRevenue, '20000');
  });
});
