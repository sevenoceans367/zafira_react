import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_EXPENSE,
  buildTcCalcSavePayload,
  computeTcCalcSums,
  initFromDetail,
  legacyDays,
  priceBunkerRow,
  priceHirePeriodRow,
  priceOffHireRow,
  resolveTcInFinalHireage,
  shouldSeedTcInFromPeriod,
  sumAddToTotalExpenses,
  sumOtherIncome,
  updateRow,
} from './tcCalcForm.js';

const TC_IN_HIRE = {
  deliveryDate: '04-12-2026 07:07',
  redeliveryDate: '31-12-2026 00:00',
  voyageDays: '26.7035',
  dailyHire: '6000',
  hireRate: '6000',
  addCommPct: '3.75',
  brokerCommPct: '1.25',
  cveMonth: '1500',
};

/** GOLDEN VIOLET GV260026 (clone 13377, TCOUTID 16), only the fields the calculation reads. */
function goldenVioletDetail() {
  return {
    tcOutId: 16,
    tcNo: 'GV260026',
    cpDate: '01-12-2026',
    charterer: 'CH0005',
    contractType: 'tcinout',
    periodId: '',
    hireFixPer: '6500.00',
    exchangeRate: '1.00000',
    exchangeCurrency: 'USD',
    addComm: '3.75',
    brokerComm: '1.25',
    cveMonth: '1500.00',
    ilohcUsd: '5000',
    delRangePort: 'SGP',
    reDelRange: 'KAN',
    calc: {
      dailyGrossHire: '6500.00',
      addCommPct: '3.75',
      brokerCommPct: '1.25',
      cveMonth: '1500.00',
      ilohcAmt: '5000',
      exchangeCurrency: 'USD',
      exchangeRate: '1.00000',
      tcDeliveryPort: 'SGP',
      tcRedeliveryPort: 'KAN',
      tcCpNumber: 'GV260026',
      tcIlohc: '5000',
      tcFinalHireage: '158526.67',
    },
    hirePeriods: [{
      delDate: '04-12-2026 07:07',
      reDelDate: '31-12-2026 00:00',
      days: '26.70350',
      hireRate: '6500.00',
      amount: '0.00',
    }],
    otherIncome: [],
    otherExpenses: [],
    offHires: [],
    tcPeriodExtensions: [],
    tcInExpenses: {
      recapVersion: 1,
      cpDate: '01-12-2026',
      deliveryPort: 'SGP',
      redeliveryPort: 'KAN',
      ilohc: '5000',
      finalHireage: '158526.67',
      hires: [TC_IN_HIRE],
      offHires: [{ reason: '', from: '', to: '', days: '', hireRate: '6500.00', amount: '0.00', bunkers: [] }],
    },
  };
}

describe('legacyDays', () => {
  it('rounds to 5 decimals like Legacy getTimeDiff', () => {
    assert.equal(legacyDays('31-12-2026 00:00', '04-12-2026 07:07'), 26.70347);
  });
  it('returns 0 for missing dates', () => {
    assert.equal(legacyDays('', ''), 0);
  });
});

describe('row pricing', () => {
  it('prices a dated hire row from Legacy days', () => {
    const row = priceHirePeriodRow({ delDate: '04-12-2026 07:07', reDelDate: '31-12-2026 00:00', hireRate: '6500' });
    assert.equal(row.days, '26.7035');
    assert.equal(row.amount, '173572.55');
  });
  it('prices an undated hire row from typed days', () => {
    const row = priceHirePeriodRow({ delDate: '', reDelDate: '', days: '10', hireRate: '100' });
    assert.equal(row.days, '10');
    assert.equal(row.amount, '1000.00');
  });
  it('prices a dated off-hire row from the 4-decimal Days box', () => {
    const row = priceOffHireRow({ from: '01-12-2026 00:00', to: '02-12-2026 12:00', hireRate: '1000', days: '' });
    assert.equal(row.days, '1.5000');
    assert.equal(row.amount, '1500.00');
  });
  it('prices a bunker row as qty × price', () => {
    assert.equal(priceBunkerRow({ qty: '10', price: '550.5', amount: '' }).amount, '5505.00');
  });
  it('updateRow patches one row without touching the others', () => {
    const list = [{ a: 1 }, { a: 2 }];
    const next = updateRow(list, 1, { a: 3 });
    assert.deepEqual(next, [{ a: 1 }, { a: 3 }]);
    assert.notEqual(next, list);
  });
});

describe('initFromDetail', () => {
  it('re-prices loaded hire rows and seeds the worksheet vendor default', () => {
    const form = initFromDetail(goldenVioletDetail());
    assert.equal(form.hirePeriods[0].days, '26.7035');
    assert.equal(form.hirePeriods[0].amount, '173572.55');
    assert.equal(form.calc.ttlRevVendor, 'CH0005');
    assert.equal(form.contractType, 'tcinout');
    assert.deepEqual(form.otherExpenses, [{ ...EMPTY_EXPENSE }]);
  });
  it('builds one hire row from the fixture dates when none are saved', () => {
    const form = initFromDetail({ hireFixPer: '100', delDate: '01-01-2026', reDelDate: '11-01-2026' });
    assert.equal(form.hirePeriods.length, 1);
    assert.equal(form.hirePeriods[0].delDate, '01-01-2026 00:00');
    assert.equal(form.hirePeriods[0].days, '10.0000');
    assert.equal(form.hirePeriods[0].hireRate, '100');
    assert.equal(form.contractType, 'tcout');
  });
  it('treats a period-linked estimate as TC In/TC Out', () => {
    assert.equal(initFromDetail({ periodId: '7' }).contractType, 'tcinout');
    assert.equal(initFromDetail({ periodId: '0' }).contractType, 'tcout');
  });
});

describe('shouldSeedTcInFromPeriod', () => {
  it('seeds only TC In/TC Out with a period and no saved recap', () => {
    assert.equal(shouldSeedTcInFromPeriod({ contractType: 'tcinout' }, { periodId: '7' }), true);
    assert.equal(shouldSeedTcInFromPeriod({ contractType: 'tcout' }, { periodId: '7' }), false);
    assert.equal(shouldSeedTcInFromPeriod({ contractType: 'tcinout' }, { periodId: '0' }), false);
  });
});

describe('totals', () => {
  it('sums other income and only Add-to-TTL expenses', () => {
    assert.equal(sumOtherIncome([{ amount: '10' }, { amount: 'x' }, { amount: '5.5' }]), 15.5);
    assert.equal(sumAddToTotalExpenses([
      { amount: '10', addToTotal: true },
      { amount: '20', addToTotal: false },
      { amount: '30' },
    ]), 10);
  });
  it('counts Final Hire-age only for TC In/TC Out', () => {
    const { tcInExpenses } = initFromDetail(goldenVioletDetail());
    assert.equal(resolveTcInFinalHireage('tcout', tcInExpenses), 0);
    assert.ok(resolveTcInFinalHireage('tcinout', tcInExpenses) > 0);
  });
  it('reproduces the GOLDEN VIOLET worksheet figures', () => {
    const detail = goldenVioletDetail();
    const sums = computeTcCalcSums(initFromDetail(detail), detail);
    assert.equal(sums.totals.nettRev, '164893.92');
    assert.equal(sums.totals.cve, '1335.17');
    assert.equal(sums.totals.nettHireInvoice, '171229.09');
    assert.equal(sums.totals.totalRev, '171229.09');
    assert.equal(sums.totals.netHirePerDay, '6175.00');
    assert.equal(sums.tcInFinalHireage.toFixed(2), '158526.66');
    assert.equal(sums.totalExpenses.toFixed(2), '158526.66');
    assert.equal(sums.totals.voyageEarn, '12702.43');
    assert.equal(sums.totals.profitPerDay, '475.68');
  });
  it('returns empty sums before the form loads', () => {
    assert.deepEqual(computeTcCalcSums(null, null).totals, {});
  });
});

describe('buildTcCalcSavePayload', () => {
  it('sends the figures the page shows and the TC In rows it computed', () => {
    const detail = goldenVioletDetail();
    const form = initFromDetail(detail);
    const sums = computeTcCalcSums(form, detail);
    const payload = buildTcCalcSavePayload(form, detail, sums);
    assert.equal(payload.contractType, 'tcinout');
    assert.equal(payload.calc.delDate, '04-12-2026 07:07');
    assert.equal(payload.calc.reDelDate, '31-12-2026 00:00');
    assert.equal(payload.calc.totalExp, String(sums.totalExpenses));
    assert.equal(payload.calc.tcFinalHireage, '158526.66');
    assert.equal(payload.calc.tcDeliveryPort, 'SGP');
    assert.equal(payload.calc.tcIlohc, '5000');
    assert.equal(payload.tcInExpenses.hires.length, 1);
    assert.equal(payload.form, form);
    assert.equal(payload.detail, detail);
  });
  it('leaves the TC In scalars empty for TC Out', () => {
    const detail = { ...goldenVioletDetail(), contractType: 'tcout', tcInExpenses: null };
    const form = initFromDetail(detail);
    const payload = buildTcCalcSavePayload(form, detail, computeTcCalcSums(form, detail));
    assert.equal(payload.tcInExpenses, undefined);
    assert.equal(payload.calc.tcFinalHireage, '0.00');
    assert.equal(payload.calc.tcFinalVendor, '');
    assert.equal(payload.calc.tcCpNumber, 'GV260026');
  });
});
