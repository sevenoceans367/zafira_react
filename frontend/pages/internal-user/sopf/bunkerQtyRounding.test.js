import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEstimateCalculations } from './estimateCalculations.js';

// Bainbridge Legacy keeps each grade's SECA qty and NON-SECA qty in separate rows and rounds
// each to 2 dp before adding them and multiplying by price
// (dryout/addcoaestimates.php:3977, 4534 toFixed(2); getBunkerCalculation 3441-3487;
// same in dryout/addestimate.php:4100, 4657, 3564-3610).

const lookups = {
  bunkerGrades: [{ id: '29', name: 'VLSFO' }, { id: '23', name: 'LSMGO' }],
  complianceFactors: {},
};

// 3000 nm laden at 13 kn, 5% margin, 500 nm SECA: 1.683 SECA days, 8.413 NON-SECA days.
function form(legOverrides = {}, consOverrides = {}) {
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
      fromPortName: 'Fujairah (ARE)',
      toPortName: 'Singapore (SGP)',
      passageType: '2',
      speedType: '1',
      distance: '3000',
      secaDistance: '500',
      seaMargin: '5',
      lpBunkerGrades: [],
      dpBunkerGrades: [],
      tpBunkerGrades: [],
      ...legOverrides,
    }],
    consumptionRows: [{
      id: 'c1', identify: 'FO', bunkerGradeId: '29', ladSecaFs: '18', ladNonSecaFs: '21', ...consOverrides,
    }],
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
  };
}

describe('bunker qty rounding follows Legacy SECA / NON-SECA rows', () => {
  it('rounds SECA and NON-SECA qty separately before summing and pricing', () => {
    const next = applyEstimateCalculations(form(), lookups);
    // SECA 1.683 × 18 = 30.294 → 30.29; NON-SECA 8.413 × 21 = 176.673 → 176.67.
    // Summing first would give 206.967 → 206.97 MT and 124182.00.
    assert.equal(next.portLegs[0].secaDays, '1.683');
    assert.equal(next.portLegs[0].nonSecaDays, '8.413');
    assert.equal(next.vlsfoMt, '206.96');
    assert.equal(next.totalBunkerCost, '124176');
    assert.equal(next.bunkerResultsCost, '124176');
    assert.equal(next.secaBunkerRows[0].qty, '206.96');
  });

  it('puts in-port consumption at a non-SECA port into the NON-SECA row', () => {
    const next = applyEstimateCalculations(
      form({ lpBunkerGrades: ['VLSFO'], loadPortIdleDays: '0.333' }, { inPortSecaIdle: '2', inPortNonSecaIdle: '3' }),
      lookups,
    );
    // NON-SECA 176.673 + 0.333 × 3 = 177.672 → 177.67; SECA 30.29. Summing first: 207.97.
    assert.equal(next.vlsfoMt, '207.96');
    assert.equal(next.totalBunkerCost, '124776');
  });

  it('feeds the rounded bunker cost into Voyage Earnings and P&L', () => {
    const next = applyEstimateCalculations(form(), lookups);
    assert.equal(next.voyageEarnings, '-124176');
    assert.equal(next.profitLoss, '-124176');
  });
});
