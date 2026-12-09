import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeTcCalcSums, initFromDetail } from './tcCalcForm.js';
import {
  buildTcResultsRows,
  expensePartyTotals,
  formatSignedResult,
  tcResultsPanels,
} from './tcResultsRows.js';

/** GOLDEN VIOLET GV260026 (clone 13377, TCOUTID 16), only the fields the calculation reads. */
function goldenVioletDetail() {
  return {
    tcNo: 'GV260026',
    charterer: 'CH0005',
    contractType: 'tcinout',
    hireFixPer: '6500.00',
    exchangeRate: '1.00000',
    addComm: '3.75',
    brokerComm: '1.25',
    cveMonth: '1500.00',
    ilohcUsd: '5000',
    calc: {
      dailyGrossHire: '6500.00',
      addCommPct: '3.75',
      brokerCommPct: '1.25',
      cveMonth: '1500.00',
      ilohcAmt: '5000',
      exchangeRate: '1.00000',
    },
    hirePeriods: [{
      delDate: '04-12-2026 07:07',
      reDelDate: '31-12-2026 00:00',
      days: '26.70350',
      hireRate: '6500.00',
    }],
    tcInExpenses: {
      recapVersion: 1,
      ilohc: '5000',
      hires: [{
        deliveryDate: '04-12-2026 07:07',
        redeliveryDate: '31-12-2026 00:00',
        voyageDays: '26.7035',
        dailyHire: '6000',
        hireRate: '6000',
        addCommPct: '3.75',
        brokerCommPct: '1.25',
        cveMonth: '1500',
      }],
    },
  };
}

function resultsFor(detail, formPatch = {}) {
  const form = { ...initFromDetail(detail), ...formPatch };
  const sums = computeTcCalcSums(form, detail);
  return buildTcResultsRows({
    totals: sums.totals,
    totalExpenses: sums.totalExpenses,
    incomeTotal: sums.incomeTotal,
    itineraryExpenseTotal: sums.itineraryExpenseTotal,
    otherExpenses: form.otherExpenses,
    itineraryExpenses: form.itineraryExpenses,
    contractType: form.contractType,
    tcInExpenses: form.tcInExpenses,
  });
}

describe('buildTcResultsRows — GOLDEN VIOLET reference (owner screenshot of the recap)', () => {
  const r = resultsFor(goldenVioletDetail());
  it('Revenue panel', () => {
    assert.equal(r.nettRev, '164893.92');
    assert.equal(r.lessOffHire, '0.00');
    assert.equal(r.cve, '1335.17');
    assert.equal(r.ilohcAmt, '5000.00');
    assert.equal(r.nettHireInvoice, '171229.09');
    assert.equal(r.otherIncome, '0.00');
    assert.equal(r.totalRev, '171229.09');
    assert.equal(r.netTcDays, '26.7035');
    assert.equal(r.netHire, '164893.92');
    assert.equal(r.netHirePerDay, '6175.00');
  });
  it('Expenses panel', () => {
    assert.equal(r.refCharterers, '0.00');
    assert.equal(r.refOwners, '0.00');
    assert.equal(r.netHireInExpense, '158526.66');
    assert.equal(r.totalExp, '158526.66');
  });
  it('P&L panel matches the worksheet today (TC Earnings 12702.43, Profit/Day 475.68)', () => {
    assert.equal(r.profit, '12702.43');
    assert.equal(r.bunkerDiffAmt, '0.00');
    assert.equal(r.profitAdjPreTc, '12702.43');
    assert.equal(r.profitPerDay, '475.68');
  });
});

describe('buildTcResultsRows — other inputs', () => {
  it('hides Net Hire In Expense for TC Out', () => {
    const r = resultsFor({ ...goldenVioletDetail(), contractType: 'tcout', tcInExpenses: null });
    assert.equal(r.netHireInExpense, null);
    assert.equal(r.totalExp, '0.00');
    assert.equal(r.profit, r.totalRev);
    const expenseRows = tcResultsPanels(r)[1].rows.map((row) => row.label);
    assert.deepEqual(expenseRows, ['Ref Charterers', 'Ref Owners', 'Total Expenses']);
  });
  it('takes Pre-TC expenses off P&L (Adj. Pre TC) only', () => {
    const r = resultsFor(goldenVioletDetail(), {
      itineraryExpenses: [{ expenseType: 'Owner', amount: '700' }, { expenseType: 'Charterer', amount: '300' }],
    });
    assert.equal(r.profit, '12702.43');
    assert.equal(r.profitAdjPreTc, '11702.43');
    assert.equal(r.refOwners, '700.00');
    assert.equal(r.refCharterers, '300.00');
  });
  it('adds only Add-to-Total TC Expenses to Total Expenses', () => {
    const r = resultsFor(goldenVioletDetail(), {
      otherExpenses: [
        { expenseTypeId: '1', amount: '1000', addToTotal: true },
        { expenseTypeId: '2', amount: '400', addToTotal: false },
        { expenseTypeId: '3', amount: '50', addToTotal: true },
      ],
    });
    assert.equal(r.totalExp, (158526.66 + 1050).toFixed(2));
    assert.equal(r.refCharterers, '1000.00');
    assert.equal(r.refOwners, '400.00');
  });
  it('counts other income into Total Revenue', () => {
    const r = resultsFor(goldenVioletDetail(), { otherIncome: [{ description: 'x', amount: '250' }] });
    assert.equal(r.otherIncome, '250.00');
    assert.equal(r.totalRev, '171479.09');
    assert.equal(r.profit, '12952.43');
  });
});

describe('expensePartyTotals', () => {
  it('splits TC Expenses by Account (1 Charterer, 2 Shipowner, 3 Technical in neither)', () => {
    assert.deepEqual(expensePartyTotals([
      { expenseTypeId: '1', amount: '10' },
      { expenseTypeId: 2, amount: '20' },
      { expenseTypeId: '3', amount: '40' },
      { expenseTypeId: '', amount: '80' },
    ], [{ expenseType: 'owner', amount: '5' }, { expenseType: 'CHARTERER', amount: '1' }]), {
      refCharterers: 11,
      refOwners: 25,
    });
  });
});

describe('formatSignedResult', () => {
  it('signs non-zero values like the recap', () => {
    assert.equal(formatSignedResult(12.5), '+12.50');
    assert.equal(formatSignedResult('-3'), '-3.00');
    assert.equal(formatSignedResult(0), '0.00');
    assert.equal(formatSignedResult('x'), '0.00');
  });
});
