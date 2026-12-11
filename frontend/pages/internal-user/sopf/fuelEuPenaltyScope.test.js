import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEstimateCalculations } from './estimateCalculations.js';

// Fuel EU is v5 only (Bainbridge Legacy has no Fuel EU panel). A voyage with no EU-scoped fuel
// has no penalty, as in Zafira Legacy (internal-user/dryout/addestimate.php:8067-8074, which
// zeroes the penalty fields when none of the EU ETS MT fields is above 0). On a voyage that
// does have EU-scoped fuel the penalty is unchanged: $/MT x the grade's total MT.

const factors = (vlsfoIntensity) => ({
  HSFO: { co2Fac: 3.114, penalty: 64, intensity: 89.34, ghgRate: 89.34, euaCo2Rate: 100 },
  VLSFO: { co2Fac: 3.114, penalty: 67, intensity: vlsfoIntensity, ghgRate: 89.34, euaCo2Rate: 100 },
  LSMGO: { co2Fac: 3.206, penalty: 39, intensity: 89.34, ghgRate: 89.34, euaCo2Rate: 100 },
});
const lookups = (vlsfoIntensity = 91.6) => ({
  bunkerGrades: [{ id: '29', name: 'VLSFO' }, { id: '23', name: 'LSMGO' }],
  complianceFactors: factors(vlsfoIntensity),
});

// 3000 nm laden at 13 kn, 5% margin, 500 nm SECA; VLSFO 18 MT/day SECA, 21 MT/day NON-SECA.
function form(fromPortName, toPortName, overrides = {}) {
  return {
    estimateType: 2,
    tankType: '1',
    chkLumpsum: true,
    lumpsum: '',
    lumpsumQty: '',
    lFullSpeed: '13',
    bFullSpeed: '13',
    portLegs: [{
      id: 'l1',
      fromPortName,
      toPortName,
      passageType: '2',
      speedType: '1',
      distance: '3000',
      secaDistance: '500',
      seaMargin: '5',
      lpBunkerGrades: [],
      dpBunkerGrades: [],
      tpBunkerGrades: [],
    }],
    consumptionRows: [{ id: 'c1', identify: 'FO', bunkerGradeId: '29', ladSecaFs: '18', ladNonSecaFs: '21' }],
    secaBunkerRows: [{ id: 's1', identify: 'SECA', bunkerType: 'FO', bunkerGradeId: '29', qty: '', price: '600' }],
    bunkerRows: [],
    cargoRows: [],
    overageCargoRows: [],
    deadfreightCargoRows: [],
    tankerWsRows: [],
    orcRows: [],
    otherIncomeRows: [],
    freightQtyRows: [],
    hireRows: [],
    ...overrides,
  };
}

const round2 = (value) => Math.round(value * 100) / 100;

describe('Fuel EU penalty needs EU-scoped fuel on the voyage', () => {
  it('is 0 on a voyage with no EU port', () => {
    const next = applyEstimateCalculations(form('Fujairah (ARE)', 'Singapore (SGP)'), lookups());
    assert.equal(next.vlsfoMt, '206.96');
    assert.equal(next.etsVlsfoMt, '');
    assert.equal(next.vlsfoPenalty, '');
    assert.equal(next.totalCarbonCost, '');
    // Rate per MT still shows
    assert.equal(next.vlsfoPenaltyPerMt, '67');
  });

  it('adds nothing to Operational Expenses or P&L with "Add to freight cost" on and no EU leg', () => {
    const next = applyEstimateCalculations(
      form('Fujairah (ARE)', 'Singapore (SGP)', { fuelEuAddToFreight: true }),
      lookups(),
    );
    assert.equal(next.operationalExpenses, '');
    assert.equal(next.profitLoss, '-124176');
  });

  it('is unchanged on a voyage to the EU: $/MT x the total MT of the grade', () => {
    const next = applyEstimateCalculations(form('Singapore (SGP)', 'Rotterdam (NLD)'), lookups());
    assert.ok(Number(next.etsVlsfoMt) > 0);
    assert.equal(Number(next.vlsfoPenalty), round2(Number(next.vlsfoMt) * 67));
    assert.equal(Number(next.totalCarbonCost), round2(Number(next.vlsfoMt) * 67));
  });

  it('feeds Operational Expenses and P&L on an intra-EU voyage when added to freight cost', () => {
    const off = applyEstimateCalculations(form('Antwerp (BEL)', 'Rotterdam (NLD)'), lookups());
    const on = applyEstimateCalculations(
      form('Antwerp (BEL)', 'Rotterdam (NLD)', { fuelEuAddToFreight: true }),
      lookups(),
    );
    const penalty = round2(Number(on.vlsfoMt) * 67);
    assert.equal(Number(on.vlsfoPenalty), penalty);
    assert.equal(Number(on.operationalExpenses), penalty);
    assert.equal(round2(Number(off.profitLoss) - Number(on.profitLoss)), penalty);
  });
});
