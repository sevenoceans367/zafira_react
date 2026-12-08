import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcTcTotals,
  computeTcListStats,
  computeTcInFinalHireage,
  computeVoyageExpenseTotal,
  dailyGrossHire,
  mapTcDetail,
  mapTcListRow,
  normalizeContractType,
  groupOffHireBunkers,
  isAuthoritativeTcInEdit,
  isBlankOffHireRow,
  offHireBunkerInserts,
  isNonRetainedTcInRecap,
  mapCalcRow,
  mapOtherIncomeRow,
  resolveActiveTcInHireage,
  resolveContractTypeForWrite,
  resolveTcInExpensesForWrite,
  shouldPreserveStoredDormantJson,
  sumChartererOtherIncome,
  sumOwnerOtherIncome,
  tcContractTypeLabel,
  tcInRecapHasSignal,
  toDbDate,
  vendorCode,
  withCanonicalTcInFinalHireage,
  daysBetween,
  splitTcPeriodExtensions,
  canonicalTcDateTime,
  roundToColumnScale,
  tcDateForSave,
  todayDbDate,
  tcExtensionCalcInputs,
} from './tcEstimateMappers.js';
import {
  calcTcTotals as feCalcTcTotals,
  daysBetween as feDaysBetween,
  mergeTcCalcForSave,
} from '../../../frontend/services/tcEstimates.js';
import { calcTcInFinalHireage as feCalcTcInFinalHireage } from '../../../frontend/pages/internal-user/tc/tcInRecapCalcs.js';

describe('tcEstimateMappers', () => {
  it('converts daily gross hire with exchange rate defaulting to 1', () => {
    assert.equal(dailyGrossHire(15000, 1), '15000.00');
    assert.equal(dailyGrossHire(15000, 1.1), '16500.00');
    assert.equal(dailyGrossHire(15000, 0), '15000.00');
    assert.equal(dailyGrossHire(15000, null), '15000.00');
  });

  it('maps list row compare eligibility from COMID and revenue', () => {
    const eligible = mapTcListRow({
      TCOUTID: 1,
      VESSEL_NAME: 'Atlantic Star',
      VESSEL_TYPE: 'Capesize',
      TC_NO: 'TC-1',
      CP_DATE1: '2026-01-15',
      DWT_SUMMER_CP: '180000',
      DEL_RANGE_PORT: 'Singapore',
      RE_DEL_RANGE: 'Rotterdam',
      TC_DAYS_EST: 30,
      HIRE_FIX_PER: 15000,
      EXCHANGE_RATE: 1,
      TOTAL_REV_EST: 400000,
      COMID: '',
    });
    assert.equal(eligible.canCompare, true);
    assert.equal(eligible.sentToDecisionChart, false);
    assert.equal(eligible.dailyGrossHire, '15000.00');
    assert.equal(eligible.hireOut, '15000.00');
    assert.equal(eligible.hireIn, '');
    assert.equal(eligible.delRedel, 'Singapore - Rotterdam');

    const draft = mapTcListRow({
      TCOUTID: 2,
      TOTAL_REV_EST: 0,
      HIRE_FIX_PER: 10000,
      EXCHANGE_RATE: 1,
      COMID: null,
    });
    assert.equal(draft.canCompare, false);
    assert.equal(draft.compareLabel, 'Create Estimate');

    const sent = mapTcListRow({
      TCOUTID: 3,
      TOTAL_REV_EST: 100,
      HIRE_FIX_PER: 10000,
      EXCHANGE_RATE: 1,
      COMID: '55',
    });
    assert.equal(sent.sentToDecisionChart, true);
    assert.equal(sent.compareLabel, 'Sent to Ops');
  });

  it('computes highlight stats from live revenue without inventing values', () => {
    const stats = computeTcListStats([
      { TOTAL_REV_EST: 1860000, COMID: '' },
      { TOTAL_REV_EST: 2710000, COMID: '12' },
    ]);
    assert.equal(stats.openTrade, 1860);
    assert.equal(stats.vesselsInSubs, 1);
    assert.equal(stats.tradesInOperations, 2710);
    assert.equal(stats.vesselsOnWater, 2);
  });

  it('calculates commissions, bunker diff, and profit/day like PHP getFinalCalculation', () => {
    const totals = calcTcTotals({
      tcDays: 30,
      dailyGrossHire: 15000,
      addCommPct: 1.25,
      brokerCommPct: 1.25,
      lessOffHire: 0,
      cve: 1000,
      otherIncome: 0,
      totalExp: 25000,
      delHfoMt: 500,
      delHfoUsd: 450,
      delMgoMt: 50,
      delMgoUsd: 700,
      reDelHfoMt: 400,
      reDelHfoUsd: 460,
      reDelMgoMt: 40,
      reDelMgoUsd: 710,
      utilisationDays: 30,
    });

    assert.equal(totals.hireIncome, '450000.00');
    assert.equal(totals.nettHire, '438750.00');
    assert.equal(totals.nettRev, '438750.00');
    assert.equal(totals.addCommAmt, '5625.00');
    assert.equal(totals.brokerCommAmt, '5625.00');
    assert.equal(totals.bunkerDiffAmt, '47600.00');
    assert.equal(totals.totalRev, '487350.00');
    assert.equal(totals.voyageEarn, '462350.00');
    assert.equal(totals.profitPerDay, '15411.67');
  });

  it('uses hire periods, prorated CVE, and ballast bonus', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 2,
      brokerCommPct: 1,
      ballastBonus: 5000,
      cveMonth: 3000,
      ilohcAmt: 100,
      otherIncome: 250,
      totalExp: 5000,
      deliveryBunkers: [{ qty: 10, price: 100 }],
      redeliveryBunkers: [{ qty: 5, price: 100 }],
      offHires: [],
    });
    assert.equal(totals.tcDays, '10');
    assert.equal(totals.hireIncome, '100000.00');
    assert.equal(totals.addCommAmt, '2100.00');
    assert.equal(totals.brokerCommAmt, '1050.00');
    assert.equal(totals.nettRev, '101850.00');
    assert.equal(totals.bunkerDiffAmt, '500.00');
    assert.equal(totals.cve, '1000.00');
    assert.equal(totals.totalRev, '103700.00');
  });

  it('rounds TC days to 5 decimals before pricing, like Legacy getTimeDiff', () => {
    // updatetcestimatecal.php getTimeDiff returns days.toFixed(5): 26.7034722… → 26.70347.
    assert.equal(daysBetween('31-12-2026 00:00', '04-12-2026 07:07'), 26.70347);
    assert.equal(feDaysBetween('31-12-2026 00:00', '04-12-2026 07:07'), 26.70347);
    const input = {
      hirePeriods: [{ delDate: '04-12-2026 07:07', reDelDate: '31-12-2026 00:00', hireRate: '6500' }],
      exchangeRate: 1,
      addCommPct: 3.75,
      brokerCommPct: 1.25,
      ballastBonus: '',
      cveMonth: 1500,
      ilohcAmt: 0,
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    };
    // Legacy SOPF Edit TC Estimate shows these values for the same inputs.
    for (const totals of [calcTcTotals(input), feCalcTcTotals(input)]) {
      assert.equal(totals.hireIncome, '173572.55');
      assert.equal(totals.addCommAmt, '6508.97');
      assert.equal(totals.brokerCommAmt, '2169.66');
      assert.equal(totals.nettRev, '164893.92');
      assert.equal(totals.cve, '1335.17');
      assert.equal(totals.totalRev, '166229.09');
    }
  });

  it('matches Legacy to the cent with off-hire, bunkers and P&L (Ops TC worksheet, 4 Dec 2026)', () => {
    const input = {
      hirePeriods: [{ delDate: '03-12-2026 05:13', reDelDate: '29-12-2026 17:47', hireRate: '12345.67' }],
      exchangeRate: 1,
      addCommPct: 3.75,
      brokerCommPct: 1.25,
      ballastBonus: '2500.55',
      cveMonth: '1234.56',
      ilohcAmt: '5000',
      otherIncome: '1234.56',
      deliveryBunkers: [{ qty: '415.176', price: '975.005' }],
      redeliveryBunkers: [{ qty: '389.413', price: '632.123' }],
      offHires: [{ from: '10-12-2026 03:17', to: '11-12-2026 21:41', hireRate: '12345.67', bunkers: [{ qty: '10.333', price: '611.117' }] }],
      totalExp: 429414.21,
    };
    // Values Legacy shows for the same inputs: off-hire 1.7667 d (Days box) × 12,345.67 = 21,811.10;
    // bunker boxes 404,798.68 − 246,156.91 = 158,641.77.
    for (const totals of [calcTcTotals(input), feCalcTcTotals(input)]) {
      assert.equal(totals.lessOffHire, '34440.44');
      assert.equal(totals.bunkerDiffAmt, '158641.77');
      assert.equal(totals.cve, '1018.80');
      assert.equal(totals.nettHireInvoice, '443674.81');
      assert.equal(totals.totalRev, '444909.37');
      assert.equal(totals.utilisationDays, '24.7569');
      assert.equal(totals.voyageEarn, '15495.16');
      assert.equal(totals.profitPerDay, '625.89');
    }
  });

  it('prefers date-derived hire days over stale stored days (PHP getFinalCalculation)', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        {
          delDate: '01-01-2026 00:00',
          reDelDate: '11-01-2026 00:00',
          days: '30',
          hireRate: '10000',
        },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      cveMonth: '',
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    });
    assert.equal(totals.tcDays, '10');
    assert.equal(totals.hireIncome, '100000.00');
  });

  it('only reduces utilisation when off-hire has both From and To', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      cveMonth: 3000,
      otherIncome: 0,
      totalExp: 0,
      offHires: [{ days: '2', hireRate: '5000', from: '', to: '' }],
    });
    assert.equal(totals.utilisationDays, '10');
    assert.equal(totals.lessOffHire, '10000.00');
    assert.equal(totals.cve, '1000.00');
  });

  it('ignores off-hire utilisation when To is missing (PHP getTimeDiff)', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      cveMonth: '',
      otherIncome: 0,
      totalExp: 0,
      offHires: [{ days: '2', hireRate: '5000', from: '02-01-2026 00:00', to: '' }],
    });
    assert.equal(totals.utilisationDays, '10');
    assert.equal(totals.lessOffHire, '10000.00');
  });

  it('treats empty cveMonth as zero CVE (not stale cve amount)', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      cveMonth: '',
      cve: 99999,
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    });
    assert.equal(totals.cve, '0.00');
  });

  it('falls back to HFO/MGO when bunker grid only has a grade selected', () => {
    const totals = calcTcTotals({
      tcDays: 10,
      dailyGrossHire: 1000,
      deliveryBunkers: [{ bunkerId: '12', qty: '', price: '', amount: '' }],
      redeliveryBunkers: [{ bunkerId: '12', qty: '', price: '', amount: '' }],
      delHfoMt: 10,
      delHfoUsd: 100,
      reDelHfoMt: 5,
      reDelHfoUsd: 100,
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    });
    assert.equal(totals.bunkerDiffAmt, '500.00');
  });

  it('adds nested off-hire bunkers into lessOffHire', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      otherIncome: 0,
      totalExp: 0,
      offHires: [{
        from: '02-01-2026 00:00',
        to: '04-01-2026 00:00',
        hireRate: '10000',
        bunkers: [
          { bunkerId: '1', qty: '10', price: '500' },
          { bunkerId: '2', qty: '2', price: '750' },
        ],
      }],
    });
    // PHP double-counts bunkers when From is set:
    // 2 days × 10000 + 2×((10×500)+(2×750)) = 33000
    assert.equal(totals.lessOffHire, '33000.00');
    assert.equal(totals.utilisationDays, '8');
  });

  it('counts off-hire bunkers once when From is empty', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      otherIncome: 0,
      totalExp: 0,
      offHires: [{
        days: '1',
        hireRate: '10000',
        bunkers: [{ qty: '5', price: '600' }],
      }],
    });
    assert.equal(totals.lessOffHire, '13000.00');
  });

  it('matches full PHP getFinalCalculation walkthrough', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 2,
      brokerCommPct: 1,
      ballastBonus: 5000,
      cveMonth: 3000,
      ilohcAmt: 100,
      otherIncome: 250,
      totalExp: 5000,
      deliveryBunkers: [{ qty: 10, price: 100 }],
      redeliveryBunkers: [{ qty: 5, price: 100 }],
      offHires: [{
        from: '02-01-2026 00:00',
        to: '04-01-2026 00:00',
        hireRate: '10000',
        bunkers: [
          { qty: '10', price: '500' },
          { qty: '2', price: '750' },
        ],
      }],
    });
    assert.equal(totals.tcDays, '10');
    assert.equal(totals.utilisationDays, '8');
    assert.equal(totals.hireIncome, '100000.00');
    assert.equal(totals.nettRev, '101850.00');
    assert.equal(totals.lessOffHire, '33000.00');
    assert.equal(totals.cve, '800.00');
    assert.equal(totals.bunkerDiffAmt, '500.00');
    assert.equal(totals.totalRev, '70500.00');
    assert.equal(totals.voyageEarn, '65500.00');
    assert.equal(totals.profitPerDay, '8187.50');
  });

  it('falls back to HFO/MGO summary when bunker grid is empty placeholders', () => {
    const totals = calcTcTotals({
      tcDays: 10,
      dailyGrossHire: 1000,
      deliveryBunkers: [{ bunkerId: '', qty: '', price: '', amount: '' }],
      redeliveryBunkers: [{ bunkerId: '', qty: '', price: '', amount: '' }],
      delHfoMt: 10,
      delHfoUsd: 100,
      reDelHfoMt: 5,
      reDelHfoUsd: 100,
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    });
    assert.equal(totals.bunkerDiffAmt, '500.00');
  });

  it('normalizes contract type codes', () => {
    assert.equal(normalizeContractType('tcout'), 'tcout');
    assert.equal(normalizeContractType('TC In/TC Out'), 'tcinout');
    assert.equal(normalizeContractType(''), '');
  });

  it('prefers CONTRACT_TYPE column over dormant JSON for list badge', () => {
    assert.equal(
      tcContractTypeLabel({ contractType: 'tcout', hasTcInRecap: true, periodId: '55' }),
      'TC Out',
    );
    assert.equal(
      tcContractTypeLabel({ contractType: '', hasTcInRecap: true }),
      'TC In/TC Out',
    );
    const row = mapTcListRow({
      TCOUTID: 9,
      CONTRACT_TYPE: 'tcout',
      HAS_TC_IN: 1,
      PERIODID: 55,
      HIRE_FIX_PER: 1000,
      EXCHANGE_RATE: 1,
      TOTAL_REV_EST: 0,
      COMID: null,
    });
    assert.equal(row.contractType, 'TC Out');
  });

  it('maps detail contractType and treats periodId 0 as empty', () => {
    const detail = mapTcDetail({
      TCOUTID: 1,
      CONTRACT_TYPE: 'tcout',
      PERIODID: 0,
      ESTIMATE_TYPE: 2,
    });
    assert.equal(detail.contractType, 'tcout');
    assert.equal(detail.periodId, '');
  });

  it('resolveContractTypeForWrite preserves omit and rejects invalid', () => {
    assert.equal(resolveContractTypeForWrite({}, 'tcinout'), 'tcinout');
    assert.equal(resolveContractTypeForWrite({ contractType: null }, 'tcinout'), 'tcinout');
    assert.equal(resolveContractTypeForWrite({ contractType: '' }, 'tcout'), 'tcout');
    assert.equal(resolveContractTypeForWrite({ periodId: '9' }), 'tcout');
    assert.throws(
      () => resolveContractTypeForWrite({ contractType: 'bogus' }),
      (err) => err.status === 400,
    );
  });

  it('keeps explicit zero/negative active hireage and zeros under tcout', () => {
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      authoritativeEdit: true,
      bodyFinalHireage: 0,
      calcFinalHireage: 999,
      jsonFinalHireage: 888,
      tcInExpenses: { hires: [], finalHireage: '0' },
    }), 0);
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      authoritativeEdit: true,
      bodyFinalHireage: -100,
      calcFinalHireage: 999,
      tcInExpenses: { hires: [], finalHireage: '-100' },
    }), -100);
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: false,
      bodyFinalHireage: 5000,
    }), 0);
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      authoritativeEdit: true,
      jsonFinalHireage: 8888,
      tcInExpenses: {
        hires: [{ nettHireage: '0', cveAmt: '0' }],
        deliveryBunkers: [],
        redeliveryBunkers: [],
        offHires: [],
        awrpCost: 0,
        ilohc: 0,
      },
    }), 0);
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      tcInExpenses: {
        hires: [{ nettHireage: '1000', cveAmt: '0' }],
        deliveryBunkers: [],
        redeliveryBunkers: [],
        offHires: [],
        awrpCost: 0,
        ilohc: 0,
      },
    }), 1000);
  });

  it('authoritative hireage prefers components over a mismatched body scalar', () => {
    const tcInExpenses = {
      finalHireage: '3568500',
      hires: [{ nettHireage: '290000', cveAmt: '0' }],
      deliveryBunkers: [{ qty: '10', price: '100' }],
      redeliveryBunkers: [],
      offHires: [],
      awrpCost: '0',
      ilohc: '50',
    };
    assert.equal(computeTcInFinalHireage(tcInExpenses).finalHireage, '291050.00');
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      authoritativeEdit: true,
      bodyFinalHireage: 3568500,
      tcInExpenses,
    }), 291050);
  });

  it('treats all otherIncome as Legacy revenue (no Owner expense split)', () => {
    const income = [
      { accountType: 'Owner', amount: '100' },
      { accountType: 'Charterer', amount: '250' },
      { amount: '50' },
    ];
    assert.equal(sumOwnerOtherIncome(income), 0);
    assert.equal(sumChartererOtherIncome(income), 400);
    assert.equal(computeVoyageExpenseTotal(
      [{ addToTotal: true, amount: '40' }, { addToTotal: false, amount: '999' }],
      income,
      10,
    ), 50);
  });

  it('authoritative edits win over dormant JSON including zero hireage', () => {
    assert.equal(tcInRecapHasSignal({ hires: [{ deliveryDate: '01-01-2026', dailyHire: '10000' }] }), false);
    assert.equal(tcInRecapHasSignal({ hires: [{ nettHireage: '100', randomId: '1' }] }), true);
    assert.equal(isAuthoritativeTcInEdit({ hires: [] }), false);
    assert.equal(isAuthoritativeTcInEdit({ hires: [], finalHireage: '0' }), true);
    const editedZero = { finalHireage: '0', hires: [] };
    const dormant = { finalHireage: '5000', hires: [{ nettHireage: '5000', randomId: 'a' }] };
    assert.deepEqual(resolveTcInExpensesForWrite({ bodyTcIn: editedZero, dormantJson: dormant }), editedZero);
    assert.deepEqual(resolveTcInExpensesForWrite({ bodyTcIn: undefined, dormantJson: dormant }), dormant);
  });

  it('rejects synthetic emptyTcIn even when mistakenly labeled edited', () => {
    const synthetic = {
      recapSource: 'synthetic',
      recapProvenance: 'edited',
      hires: [{ deliveryDate: '10-11-2026', dailyHire: '21500' }],
    };
    const dormant = { finalHireage: '5000', hires: [{ nettHireage: '5000', randomId: 'a' }] };
    assert.equal(isAuthoritativeTcInEdit(synthetic), false);
    // Explicit synthetic must not merge over dormant — leave dormant unchanged.
    assert.deepEqual(
      resolveTcInExpensesForWrite({ bodyTcIn: synthetic, dormantJson: dormant }),
      dormant,
    );
    assert.equal(
      resolveTcInExpensesForWrite({ bodyTcIn: synthetic, dormantJson: null }),
      null,
    );
    assert.equal(isAuthoritativeTcInEdit({
      recapSource: 'legacy',
      hires: [{ nettHireage: '100', randomId: '1' }],
    }), true);
    assert.equal(isAuthoritativeTcInEdit({
      recapSource: 'legacy',
      hires: [{ deliveryDate: '10-11-2026', dailyHire: '21500' }],
    }), false);
    assert.equal(isAuthoritativeTcInEdit({
      recapSource: 'legacy',
      hires: [],
    }), false);
    assert.equal(isAuthoritativeTcInEdit({
      recapSource: 'period',
      hires: [{ deliveryDate: '01-12-2026' }],
    }), true);
  });

  it('does not activate synthetic payloads via resolveActiveTcInHireage fallback', () => {
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      calcFinalHireage: '999',
      tcInExpenses: {
        recapSource: 'synthetic',
        hires: [{ voyageDays: '10', dailyHire: '21500', hireage: '215000' }],
        ilohc: '50',
      },
    }), 999);
  });

  it('ignores rejected synthetic body scalar when resolved recap is null', () => {
    const synthetic = {
      recapSource: 'synthetic',
      hires: [],
      finalHireage: '215000',
    };
    assert.equal(resolveTcInExpensesForWrite({ bodyTcIn: synthetic, dormantJson: null }), null);
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      bodyFinalHireage: synthetic.finalHireage,
      ignoreBodyFinalHireage: true,
      calcFinalHireage: '0',
      jsonFinalHireage: undefined,
      tcInExpenses: null,
      authoritativeEdit: false,
    }), 0);
  });

  it('does not restore untagged date/rate-only phantom dormant (ilohc-only expense)', () => {
    const phantom = {
      hires: [{ deliveryDate: '10-11-2026', dailyHire: '21500', voyageDays: '10' }],
      ilohc: '50',
    };
    assert.equal(isNonRetainedTcInRecap(phantom), true);
    assert.equal(resolveTcInExpensesForWrite({ bodyTcIn: undefined, dormantJson: phantom }), null);
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      calcFinalHireage: '0',
      jsonFinalHireage: phantom.finalHireage,
      tcInExpenses: resolveTcInExpensesForWrite({ bodyTcIn: undefined, dormantJson: phantom }),
      authoritativeEdit: false,
    }), 0);
    // Legitimate dormant still restores.
    const dormant = { finalHireage: '5000', hires: [{ nettHireage: '5000', randomId: 'a' }] };
    assert.equal(isNonRetainedTcInRecap(dormant), false);
    assert.deepEqual(
      resolveTcInExpensesForWrite({ bodyTcIn: undefined, dormantJson: dormant }),
      dormant,
    );
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      calcFinalHireage: '0',
      jsonFinalHireage: dormant.finalHireage,
      tcInExpenses: dormant,
      authoritativeEdit: false,
    }), 5000);
  });

  it('canonicalizes mismatched finalHireage before JSON persist', () => {
    const mismatched = {
      finalHireage: '3568500',
      hires: [{ nettHireage: '290000', cveAmt: '0' }],
      deliveryBunkers: [{ qty: '10', price: '100' }],
      redeliveryBunkers: [],
      offHires: [],
      awrpCost: '0',
      ilohc: '50',
    };
    const canonical = withCanonicalTcInFinalHireage(mismatched, 3568500);
    assert.equal(canonical.finalHireage, '291050.00');
    assert.equal(
      resolveActiveTcInHireage({
        isTcInOut: true,
        authoritativeEdit: false,
        jsonFinalHireage: canonical.finalHireage,
        tcInExpenses: null,
      }),
      291050,
    );
  });

  it('preserves stored dormant JSON on repeated TC Out without recap payload', () => {
    const dormant = { finalHireage: '5000', hires: [{ nettHireage: '5000', randomId: 'a' }] };
    assert.equal(shouldPreserveStoredDormantJson({
      priorMode: 'tcout',
      bodyHasTcInKey: false,
      dormantJson: dormant,
    }), true);
    assert.equal(shouldPreserveStoredDormantJson({
      priorMode: 'tcinout',
      bodyHasTcInKey: false,
      dormantJson: dormant,
    }), false);
    assert.equal(shouldPreserveStoredDormantJson({
      priorMode: 'tcout',
      bodyHasTcInKey: true,
      dormantJson: dormant,
    }), false);
  });

  it('maps otherIncome rows without ACCOUNT_TYPE discriminator', () => {
    assert.deepEqual(mapOtherIncomeRow({ ACCOUNT_TYPE: 'Owner', DESCRIPTION: 'Fee', OTHER_AMT: '10' }), {
      description: 'Fee',
      amount: '10',
      vendor: '',
    });
    assert.deepEqual(mapOtherIncomeRow({ DESCRIPTION: 'Legacy', OTHER_AMT: '5' }), {
      description: 'Legacy',
      amount: '5',
      vendor: '',
    });
  });

  it('rounds date-derived days to 5 decimals and each hire amount to cents, as Legacy getTimeDiff does', () => {
    // FUGA sheet 319 (Legacy-saved): HIRE_AMT 3135046.81, NETT_HIRE_EST 3017482.55.
    const totals = calcTcTotals({
      hirePeriods: [{ delDate: '03-03-2026 18:36', reDelDate: '22-10-2026 00:01', hireRate: '13500' }],
      addCommPct: '3.75',
      brokerCommPct: '0',
    });
    assert.equal(totals.hirePeriods[0].amount, '3135046.81');
    assert.equal(totals.addCommAmt, '117564.26');
    assert.equal(totals.nettHire, '3017482.55');
  });

  it('builds Net Hire to invoice from the 2-decimal CVE and bunker difference, as Legacy does', () => {
    // FUGA sheet 319: NET_HIRE_AMT 3050806.43 = 3017482.55 + CVE 11611.28 + bunkers 16712.60 + ILOHC 5000.
    const totals = calcTcTotals({
      hirePeriods: [{ delDate: '03-03-2026 18:36', reDelDate: '22-10-2026 00:01', hireRate: '13500' }],
      addCommPct: '3.75',
      brokerCommPct: '0',
      cveMonth: '1500',
      ilohcAmt: '5000',
      deliveryBunkers: [{ qty: '676.19', price: '500' }, { qty: '55.32', price: '680' }],
      redeliveryBunkers: [{ qty: '650', price: '500' }, { qty: '50', price: '680' }],
    });
    assert.equal(totals.cve, '11611.28');
    assert.equal(totals.bunkerDiffAmt, '16712.60');
    assert.equal(totals.nettHireInvoice, '3050806.43');
  });

  it('prices a dated off-hire from the 4-decimal Days box, as Legacy does', () => {
    // One minute at 14,000/day: Legacy shows Days 0.0007 and Amount 9.80, because its second
    // loop reprices the row from the Days box (updatecost_sheet_tc.php:2164-2172).
    const input = {
      hirePeriods: [{ delDate: '01-01-2026 00:00', reDelDate: '02-01-2026 00:00', hireRate: '1000' }],
      offHires: [{ from: '01-01-2026 10:00', to: '01-01-2026 10:01', hireRate: '14000' }],
    };
    for (const totals of [calcTcTotals(input), feCalcTcTotals(input)]) {
      assert.equal(totals.lessOffHire, '9.80');
      assert.equal(totals.nettHireInvoice, '990.20');
    }
  });

  it('computes TC In off-hire days the same way on the server as on the page', () => {
    const tcIn = {
      hires: [{ nettHireage: '1000', cveAmt: '0' }],
      offHires: [{ from: '01-01-2026 10:00', to: '01-01-2026 10:01', hireRate: '14000' }],
    };
    assert.equal(computeTcInFinalHireage(tcIn).finalHireage, feCalcTcInFinalHireage({
      ...tcIn,
      hires: [{ deliveryDate: '', redeliveryDate: '', voyageDays: '1', dailyHire: '1000' }],
    }).finalHireage);
  });

  it('maps the worksheet vendor columns, treating Legacy 0 as no vendor', () => {
    assert.equal(mapOtherIncomeRow({ DESCRIPTION: 'Fee', OTHER_AMT: '10', OTHER_EXP_VENDOR: 'CH1058' }).vendor, 'CH1058');
    assert.equal(vendorCode('0'), '');
    assert.equal(vendorCode(null), '');
    assert.equal(vendorCode(' SO1272 '), 'SO1272');
    const calc = mapCalcRow({ ADD_COMM_VENDOR: '0', BROKER_COMM_VENDOR: null, TTL_REV_VENDOR: 'CH1058' });
    assert.equal(calc.addCommVendor, '');
    assert.equal(calc.brokerCommVendor, '');
    assert.equal(calc.ttlRevVendor, 'CH1058');
  });

  it('restoration prefers retained JSON hireage over stale calc zero', () => {
    assert.equal(resolveActiveTcInHireage({
      isTcInOut: true,
      authoritativeEdit: false,
      calcFinalHireage: 0,
      jsonFinalHireage: 3568500,
      tcInExpenses: null,
    }), 3568500);
  });

  it('computes final TC In hireage from recap components', () => {
    const result = computeTcInFinalHireage({
      hires: [{ nettHireage: '10000', cveAmt: '100' }],
      deliveryBunkers: [{ qty: '10', price: '100' }],
      redeliveryBunkers: [{ qty: '5', price: '100' }],
      offHires: [],
      awrpCost: '0',
      ilohc: '50',
    });
    assert.equal(result.finalHireage, '10650.00');
  });
});

describe('F-3 TC X-RATE: backend totals equal frontend totals after save → reload', () => {
  // TC Calculate form inputs in hire currency; X-RATE 1.1 (owner PR #32 multiplier).
  const inputs = {
    exchangeRate: '1.1',
    hirePeriods: [{ delDate: '01-11-2026 00:00', reDelDate: '31-11-2026 00:00', days: '30', hireRate: '10000' }],
    ballastBonus: '1000',
    addCommPct: '2.5',
    brokerCommPct: '1.25',
    cveMonth: '3000',
    ilohcAmt: '500',
    offHires: [{ days: '2', hireRate: '10000', bunkers: [{ qty: '1', price: '100' }] }],
    deliveryBunkers: [{ qty: '10', price: '500' }],
    redeliveryBunkers: [{ qty: '10', price: '400' }],
    otherIncome: '0',
    totalExp: '1000',
  };

  it('posts inputs and recomputes the same totals server-side', () => {
    const fe = feCalcTcTotals(inputs);
    // 10000 × 30 × 1.1 = 330,000 hire; ballast 1000 × 1.1; ILOHC 500 × 1.1.
    assert.equal(fe.hireIncome, '330000.00');
    assert.equal(fe.ballastBonus, '1100.00');
    assert.equal(fe.ilohcAmt, '550.00');
    const payloadCalc = mergeTcCalcForSave(inputs, fe);
    const be = calcTcTotals(payloadCalc);
    for (const key of ['hireIncome', 'ballastBonus', 'nettRev', 'lessOffHire', 'cve', 'ilohcAmt',
      'bunkerDiffAmt', 'nettHireInvoice', 'totalRev', 'voyageEarn', 'profitPerDay']) {
      assert.equal(be[key], fe[key], key);
    }
    // Old payload ({...inputs, ...totals}) re-applied X-RATE to ballast/ILOHC: 1000 → 1210.
    assert.equal(calcTcTotals({ ...inputs, ...fe }).ballastBonus, '1210.00');
  });

  it('stores ballast bonus as the input so reload does not compound X-RATE', () => {
    const fe = feCalcTcTotals(inputs);
    const payloadCalc = mergeTcCalcForSave(inputs, fe);
    // dbSaveTcCalculation: BALLAST_BONUS_AMT = calc input; mapCalcRow reads it back.
    const reloaded = mapCalcRow({ BALLAST_BONUS_AMT: payloadCalc.ballastBonus, EXCHANGE_RATE: '1.1' });
    assert.equal(reloaded.ballastBonus, '1000');
    const afterReload = feCalcTcTotals({ ...inputs, ballastBonus: reloaded.ballastBonus });
    assert.equal(afterReload.totalRev, fe.totalRev);
  });

  it('matches frontend Final TC In Hireage at X-RATE 1.1', () => {
    const tcIn = {
      terms: { exchangeRate: '1.1' },
      hires: [{ voyageDays: '10', dailyHire: '10000', nettHireage: '100000.00', cveAmt: '0.00' }],
      offHires: [{ days: '1', hireRate: '10000' }],
      deliveryBunkers: [{ qty: '2', price: '50' }],
      redeliveryBunkers: [],
      ilohc: '100',
    };
    // (100,000 − 10,000 + 100) × 1.1 + bunkers 100 = 99,210
    assert.equal(computeTcInFinalHireage(tcIn).finalHireage, '99210.00');
    assert.equal(computeTcInFinalHireage(tcIn).finalHireage, feCalcTcInFinalHireage(tcIn).finalHireage);
  });
});

describe('TC In Less Off Hire (updatetcestimatecal.php:1852-1906)', () => {
  it('F-11: off-hire CVE days include typed rows without dates', () => {
    const result = computeTcInFinalHireage({
      hires: [],
      offHires: [{ days: '3', hireRate: '' }],
      offHireCveMonth: '1500',
    });
    // 1500 × 12 / 365 × 3
    assert.equal(result.offHireCveAmt, '147.95');
    assert.equal(result.lessOffHire, '147.95');
  });

  it('A2-6: owner bunkers come from flagged rows; stored total only without rows', () => {
    const flagged = computeTcInFinalHireage({
      hires: [],
      offHires: [{
        days: '1',
        hireRate: '0',
        bunkers: [{ qty: '10', price: '500' }, { qty: '2', price: '100', onOwner: true }],
      }],
      bunkerOnOwner: '9999',
    });
    assert.equal(flagged.bunkerOnOwner, '200.00');
    assert.equal(flagged.lessOffHire, '200.00');

    const storedOnly = computeTcInFinalHireage({
      hires: [],
      offHires: [{ days: '1', hireRate: '0' }],
      bunkerOnOwner: '750',
    });
    assert.equal(storedOnly.bunkerOnOwner, '750');
    assert.equal(storedOnly.lessOffHire, '750.00');
  });
});

describe('TC-01 Trip Schedule datetimes', () => {
  it('writes a date-only value at midnight and keeps the empty-date sentinel', () => {
    assert.equal(toDbDate('08-11-2026', true), '2026-11-08 00:00:00');
    assert.equal(toDbDate('08-11-2026 09:05', true), '2026-11-08 09:05:00');
    assert.equal(toDbDate('', true), '1970-01-01 08:00:00');
  });

  it('maps master datetimes for the Trip Schedule fallback (blank for the sentinel)', () => {
    const detail = mapTcDetail({
      TCOUTID: 14, DEL_DATE: '2026-11-08 00:00:00', RE_DEL_DATE: '1970-01-01 08:00:00',
    });
    assert.equal(detail.delDate, '08-11-2026');
    assert.equal(detail.delDateTime, '08-11-2026 00:00');
    assert.equal(detail.reDelDateTime, '');
  });
});

// Add Period (Extension). Period 1 is the 3-trip / 2-off-hire case; Period 2 has its own terms. Legacy has no
// periods, so the reference is the Legacy Ops TC worksheet (sopf/updatecost_sheet_tc.php, FUGA COMID 318) run
// twice: Period 1 alone (Nett Rev 314059.05, Nett Hire to invoice 462332.64) and Period 2 entered as its own TC
// (Nett Rev 315037.86, Less Off Hire 23735.92, CVE 658.01, Nett Hire to invoice 293959.95, Utilisation 19.7403).
describe('TC Recap Add Period (Extension)', () => {
  const period1 = {
    exchangeRate: '1',
    hirePeriods: [
      { delDate: '03-12-2026 05:13', reDelDate: '10-12-2026 17:47', hireRate: '12345.67' },
      { delDate: '10-12-2026 17:47', reDelDate: '19-12-2026 08:09', hireRate: '13579.24' },
      { delDate: '19-12-2026 08:09', reDelDate: '29-12-2026 23:59', hireRate: '11111.11' },
    ],
    offHires: [
      { reason: 'one minute', from: '10-12-2026 10:00', to: '10-12-2026 10:01', hireRate: '14000' },
      { reason: 'typed days', days: '1.3333', hireRate: '12345.67' },
    ],
    deliveryBunkers: [{ qty: '415.176', price: '975.005' }],
    redeliveryBunkers: [{ qty: '389.413', price: '632.123' }],
    ballastBonus: '2500.55',
    addCommPct: '3.75',
    brokerCommPct: '1.25',
    cveMonth: '1234.56',
    ilohcAmt: '5000',
    otherIncome: '1234.56',
    totalExp: '645392.76',
  };
  const extension = {
    terms: { exchangeRate: '1', ballastBonus: '1500', cveMonth: '1000', ilohcUsd: '2000', addComm: '2.5', brokerComm: '1' },
    hirePeriods: [
      { delDate: '29-12-2026 23:59', reDelDate: '08-01-2027 12:00', hireRate: '15000' },
      { delDate: '08-01-2027 12:00', reDelDate: '20-01-2027 06:30', hireRate: '15500.5' },
    ],
    offHires: [{ reason: 'ext off', from: '10-01-2027 06:00', to: '11-01-2027 18:45', hireRate: '15500.5' }],
  };

  it('adds each period priced with its own terms, matching the Legacy worksheet per period', () => {
    const input = { ...period1, extensionPeriods: tcExtensionCalcInputs([extension]) };
    for (const totals of [calcTcTotals(input), feCalcTcTotals(input)]) {
      assert.equal(totals.nettRev, '629096.91');
      assert.equal(totals.lessOffHire, '40206.20');
      assert.equal(totals.cve, '1760.11');
      assert.equal(totals.ilohcAmt, '7000.00');
      assert.equal(totals.nettHireInvoice, '756292.59');
      assert.equal(totals.totalRev, '757527.15');
      assert.equal(totals.utilisationDays, '46.5216');
      assert.equal(totals.voyageEarn, '112134.39');
      assert.equal(totals.profitPerDay, '2410.37');
    }
  });

  it('leaves Period 1 totals unchanged when there are no extensions', () => {
    const totals = calcTcTotals({ ...period1, extensionPeriods: [] });
    assert.equal(totals.nettHireInvoice, '462332.64');
    assert.equal(totals.utilisationDays, '26.7813');
  });

  it('splits saved rows back into Period 1 and the extension, and drops it when Legacy changed the rows', () => {
    const saved = JSON.stringify({ version: 1, periods: [extension] });
    const rows = {
      hirePeriods: [...period1.hirePeriods, ...extension.hirePeriods.map((r) => ({ ...r, hireRate: Number(r.hireRate).toFixed(2) }))],
      offHires: [...period1.offHires, ...extension.offHires],
    };
    const split = splitTcPeriodExtensions(rows, saved);
    assert.equal(split.hirePeriods.length, 3);
    assert.equal(split.offHires.length, 2);
    assert.equal(split.tcPeriodExtensions.length, 1);
    assert.equal(split.tcPeriodExtensions[0].hirePeriods.length, 2);
    assert.equal(split.tcPeriodExtensions[0].terms.addComm, '2.5');

    const edited = splitTcPeriodExtensions({ ...rows, hirePeriods: rows.hirePeriods.slice(0, 4) }, saved);
    assert.equal(edited.hirePeriods.length, 4);
    assert.equal(edited.tcPeriodExtensions.length, 0);
    assert.equal(splitTcPeriodExtensions(rows, null).hirePeriods.length, 5);
  });
});

describe('empty off-hire rows (TC-25) and off-hire bunker numbering (TCO-36)', () => {
  it('treats the row the TC In Hire Recap popup hands back for an empty off-hire as blank', () => {
    // Apply spreads calcTcInFinalHireage output, so an empty row comes back with amount '0.00'.
    const final = feCalcTcInFinalHireage({ hires: [], offHires: [{ reason: '', from: '', to: '', days: '', hireRate: '6500', amount: '' }] });
    const [row] = final.offHires;
    assert.equal(row.amount, '0.00');
    assert.equal(isBlankOffHireRow(row), true);
  });

  it('treats a stored empty row read back with 1970 dates as blank', () => {
    assert.equal(isBlankOffHireRow({ reason: '', from: '01-01-1970 08:00', to: '01-01-1970 08:00', days: '', hireRate: '6500.0000', amount: '0.0000' }), true);
    assert.equal(isBlankOffHireRow({ reason: null, from: '1970-01-01 08:00:00', to: '', days: '0', amount: '0' }), true);
  });

  it('keeps a row once anything other than the hire rate is entered', () => {
    assert.equal(isBlankOffHireRow({ reason: 'ME breakdown', from: '', to: '', amount: '' }), false);
    assert.equal(isBlankOffHireRow({ reason: '', from: '05-09-2026 05:00', to: '', amount: '0.00' }), false);
    assert.equal(isBlankOffHireRow({ reason: '', from: '', to: '06-09-2026 05:00', amount: '0.00' }), false);
    assert.equal(isBlankOffHireRow({ reason: '', from: '', to: '', days: '1.5', amount: '' }), false);
    assert.equal(isBlankOffHireRow({ reason: '', from: '', to: '', days: '', amount: '1,500.00' }), false);
    assert.equal(isBlankOffHireRow({ reason: '', from: '', to: '', amount: '', bunkers: [{ bunkerId: '29', qty: '10', price: '' }] }), false);
  });

  it('does not count a bunker row that would not be saved (grade pre-selected by Add Bunkers, or price alone)', () => {
    const blank = { reason: '', from: '', to: '', days: '', amount: '0.00' };
    assert.equal(isBlankOffHireRow({ ...blank, bunkers: [{ bunkerId: '29', qty: '', price: '' }, { bunkerId: '23', qty: '', price: '' }] }), true);
    assert.equal(isBlankOffHireRow({ ...blank, bunkers: [{ bunkerId: '', qty: '', price: '600' }] }), true);
    assert.equal(isBlankOffHireRow({ ...blank, bunkers: [{ bunkerId: '', qty: '', price: '' }] }), true);
  });

  it('numbers OFF<n> bunker rows by the saved off-hire rows and skips bunker rows without a grade and quantity', () => {
    const saved = [
      { reason: 'ME breakdown', bunkers: [{ bunkerId: '29', qty: '10', price: '1000', amount: '10000' }, { bunkerId: '23', qty: '', price: '' }] },
      { reason: 'Bad weather', bunkers: [] },
      { reason: 'Port strike', bunkers: [{ bunkerId: '23', qty: '5', price: '600', amount: '3000' }] },
    ];
    assert.deepEqual(offHireBunkerInserts(saved).map((b) => [b.identity, b.bunkerId]), [['OFF0', '29'], ['OFF2', '23']]);
  });

  it('groups stored OFF<n> rows by n and ignores DEL / REDEL', () => {
    const byIndex = groupOffHireBunkers([
      { IDENTITY: 'DEL', BUNKERID: 1, QTY: 1, PRICE: 1, AMOUNT: 1 },
      { IDENTITY: 'OFF0', BUNKERID: 29, QTY: '10.000', PRICE: '1000.00', AMOUNT: '10000.00' },
      { IDENTITY: 'off1', BUNKERID: 23, QTY: '10.000', PRICE: '1000.00', AMOUNT: '10000.00' },
    ]);
    assert.deepEqual([...byIndex.keys()], [0, 1]);
    assert.deepEqual(byIndex.get(0), [{ bunkerId: '29', qty: '10.000', price: '1000.00', amount: '10000.00' }]);
  });
});

describe('Add Period (Extension) reload split precision', () => {
  const saved = JSON.stringify({ version: 1, periods: [{
    terms: { exchangeRate: '2' },
    hirePeriods: [{ delDate: '02-01-2026 00:00', reDelDate: '03-01-2026 00:00', hireRate: '1000.125' }],
    offHires: [{ reason: 'ext', from: '02-01-2026 06:00', to: '02-01-2026 18:00', days: '0.5', hireRate: '1000' }],
  }] });
  const p1 = { delDate: '01-01-2026 00:00', reDelDate: '02-01-2026 00:00', hireRate: '1000.00' };
  it('matches rows stored at DECIMAL(12,2) / 4-decimal days', () => {
    const split = splitTcPeriodExtensions({
      hirePeriods: [p1, { delDate: '02-01-2026 00:00', reDelDate: '03-01-2026 00:00', hireRate: '1000.13' }],
      offHires: [{ reason: 'ext', from: '02-01-2026 06:00', to: '02-01-2026 18:00', days: '0.5000', hireRate: '1000.00' }],
    }, saved);
    assert.equal(split.tcPeriodExtensions.length, 1);
    assert.equal(split.hirePeriods.length, 1);
  });
  it('drops the split when Legacy moved the off-hire to another day', () => {
    const split = splitTcPeriodExtensions({
      hirePeriods: [p1, { delDate: '02-01-2026 00:00', reDelDate: '03-01-2026 00:00', hireRate: '1000.13' }],
      offHires: [{ reason: 'ext', from: '05-01-2026 06:00', to: '05-01-2026 18:00', days: '0.5000', hireRate: '1000.00' }],
    }, saved);
    assert.equal(split.tcPeriodExtensions.length, 0);
    assert.equal(split.hirePeriods.length, 2);
  });
});

describe('Add Period (Extension) dates on reload', () => {
  it('canonicalTcDateTime reads every input format the same way and empties the 1970 placeholder', () => {
    assert.equal(canonicalTcDateTime('2026-10-22'), '22-10-2026 00:00');
    assert.equal(canonicalTcDateTime('22-10-2026'), '22-10-2026 00:00');
    assert.equal(canonicalTcDateTime('22-10-2026 00:01'), '22-10-2026 00:01');
    assert.equal(canonicalTcDateTime('2026-10-22 00:01:00'), '22-10-2026 00:01');
    for (const blank of ['', null, undefined, '01-01-1970 08:00', '1970-01-01 08:00:00', 'not a date']) {
      assert.equal(canonicalTcDateTime(blank), '', String(blank));
    }
  });

  it('keeps an extension whose saved dates were ISO, date-only or empty', () => {
    const rowsAsReloaded = {
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '01-02-2026 00:00', hireRate: '1000.00' },
        { delDate: '22-10-2026 00:00', reDelDate: '21-11-2026 00:00', hireRate: '1500.00' },
        { delDate: '01-01-1970 08:00', reDelDate: '01-01-1970 08:00', hireRate: '900.00' },
      ],
      offHires: [],
    };
    const saved = JSON.stringify({ version: 1, periods: [
      { terms: {}, hirePeriods: [{ delDate: '2026-10-22', reDelDate: '21-11-2026', hireRate: '1500' }], offHires: [] },
      { terms: {}, hirePeriods: [{ delDate: '', reDelDate: '', hireRate: '900' }], offHires: [] },
    ] });
    const split = splitTcPeriodExtensions(rowsAsReloaded, saved);
    assert.equal(split.hirePeriods.length, 1);
    assert.deepEqual(split.tcPeriodExtensions.map((p) => p.hirePeriods.map((r) => r.hireRate)), [['1500.00'], ['900.00']]);
  });
});

describe('Add Period (Extension) reload: column rounding and trimming', () => {
  it('roundToColumnScale rounds half away from zero, as DECIMAL columns do', () => {
    assert.deepEqual(
      ['1.005', '-1.005', '0.00005', '12', '1000.999', '-0.001', ''].map((v, i) => roundToColumnScale(v, [2, 2, 4, 2, 2, 2, 2][i])),
      ['1.01', '-1.01', '0.0001', '12.00', '1001.00', '0.00', ''],
    );
    assert.equal(roundToColumnScale(1.005, 2), '1.01');
  });

  it('canonicalTcDateTime refuses a date that does not exist instead of rolling it over', () => {
    for (const bad of ['31-02-2026', '29-02-2026', '2026-04-31', '01-01-2026 24:00', '01-01-2026 10:60']) {
      assert.equal(canonicalTcDateTime(bad), '', bad);
    }
    assert.equal(canonicalTcDateTime('29-02-2028 23:59'), '29-02-2028 23:59');
  });

  it('keeps an extension whose saved JSON has a padded reason and a rate the column rounds', () => {
    const saved = JSON.stringify({ version: 1, periods: [{
      terms: {},
      hirePeriods: [{ delDate: '01-02-2026 00:00', reDelDate: '01-03-2026 00:00', hireRate: '1.005' }],
      offHires: [{ reason: '  Engine failure  ', from: '02-02-2026 00:00', to: '03-02-2026 00:00', days: '1.00005', hireRate: '1.005', amount: '1.01' }],
    }] });
    const split = splitTcPeriodExtensions({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '01-02-2026 00:00', hireRate: '1000.00' },
        { delDate: '01-02-2026 00:00', reDelDate: '01-03-2026 00:00', hireRate: '1.01' },
      ],
      offHires: [{ reason: 'Engine failure', from: '02-02-2026 00:00', to: '03-02-2026 00:00', days: '1.0001', hireRate: '1.01' }],
    }, saved);
    assert.equal(split.tcPeriodExtensions.length, 1);
    assert.equal(split.hirePeriods.length, 1);
    assert.equal(split.offHires.length, 0);
  });
});

describe('tcDateForSave / todayDbDate', () => {
  it('reads dd-mm-yyyy and ISO, keeps empty as null, refuses anything else', () => {
    assert.equal(tcDateForSave('05-12-2026'), '2026-12-05');
    assert.equal(tcDateForSave('2026-12-05'), '2026-12-05');
    assert.equal(tcDateForSave(''), null);
    assert.equal(tcDateForSave(undefined), null);
    for (const bad of ['31-02-2026', '29-02-2026', 'soon', '01-01-1970']) {
      assert.throws(() => tcDateForSave(bad), (e) => e.status === 400 && e.message.includes(`"${bad}" is not a valid date`), bad);
    }
    assert.equal(tcDateForSave('29-02-2028'), '2028-02-29');
  });

  it('todayDbDate is yyyy-mm-dd in local time', () => {
    assert.equal(todayDbDate(new Date(2026, 11, 8, 23, 59)), '2026-12-08');
  });
});
