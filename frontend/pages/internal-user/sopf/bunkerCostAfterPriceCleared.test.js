import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEstimateCalculations } from './estimateCalculations.js';

// Clearing the last bunker price must take the bunker cost to 0. Before the fix the amount
// from the previous pass came back through the stored-amount fallback (FCAID 5235 on the QA
// clone kept 5064 in Bunker Expenses and P&L after both prices were cleared).

const lookups = {
  bunkerGrades: [{ id: '29', name: 'VLSFO' }, { id: '23', name: 'LSMGO' }],
  complianceFactors: {},
};

function form(overrides = {}) {
  return {
    estimateType: 2,
    tankType: '1',
    chkLumpsum: true,
    lumpsum: '400000',
    lumpsumQty: '20000',
    lFullSpeed: '13',
    bFullSpeed: '13',
    portLegs: [{
      id: 'l1',
      fromPortName: 'Fujairah (ARE)',
      toPortName: 'Singapore (SGP)',
      passageType: '2',
      speedType: '1',
      distance: '3000',
      secaDistance: '0',
      seaMargin: '5',
      lpBunkerGrades: [],
      dpBunkerGrades: [],
      tpBunkerGrades: [],
    }],
    consumptionRows: [
      { id: 'c1', identify: 'FO', bunkerGradeId: '29', ladSecaFs: '18', ladNonSecaFs: '21' },
      { id: 'c2', identify: 'DO', bunkerGradeId: '23', ladSecaFs: '1', ladNonSecaFs: '1' },
    ],
    secaBunkerRows: [
      { id: 's1', identify: 'SECA', bunkerType: 'FO', bunkerGradeId: '29', qty: '', price: '600' },
      { id: 's2', identify: 'SECA', bunkerType: 'DO', bunkerGradeId: '23', qty: '', price: '800' },
    ],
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

const setPrice = (state, rowId, price) => ({
  ...state,
  secaBunkerRows: state.secaBunkerRows.map((row) => (row.id === rowId ? { ...row, price } : row)),
});
const n = (value) => Number(value || 0);

describe('bunker cost after a price is cleared', () => {
  it('drops to the remaining grade, then to 0 when the last price is cleared', () => {
    const priced = applyEstimateCalculations(form(), lookups);
    const vlsfo = n(priced.secaBunkerRows[0].cost);
    const lsmgo = n(priced.secaBunkerRows[1].cost);
    assert.ok(vlsfo > 0 && lsmgo > 0);
    assert.equal(n(priced.totalBunkerCost), vlsfo + lsmgo);

    const oneLeft = applyEstimateCalculations(setPrice(priced, 's1', ''), lookups);
    assert.equal(n(oneLeft.totalBunkerCost), lsmgo);

    const none = applyEstimateCalculations(setPrice(oneLeft, 's2', ''), lookups);
    assert.equal(n(none.totalBunkerCost), 0);
    assert.equal(n(none.bunkerResultsCost), 0);
    assert.equal(n(none.profitLoss), n(priced.profitLoss) + vlsfo + lsmgo);

    // And it stays 0 on the next recalculation.
    const again = applyEstimateCalculations(none, lookups);
    assert.equal(n(again.totalBunkerCost), 0);
    assert.equal(n(again.profitLoss), n(none.profitLoss));
  });

  it('is the same in the other order and with 0 typed as the price', () => {
    const priced = applyEstimateCalculations(form(), lookups);
    const a = applyEstimateCalculations(setPrice(priced, 's2', '0'), lookups);
    const b = applyEstimateCalculations(setPrice(a, 's1', '0'), lookups);
    assert.equal(n(b.totalBunkerCost), 0);
  });

  it('comes back when a price is typed again', () => {
    const priced = applyEstimateCalculations(form(), lookups);
    let state = applyEstimateCalculations(setPrice(priced, 's1', ''), lookups);
    state = applyEstimateCalculations(setPrice(state, 's2', ''), lookups);
    state = applyEstimateCalculations(setPrice(state, 's1', '600'), lookups);
    assert.equal(n(state.totalBunkerCost), n(priced.secaBunkerRows[0].cost));
  });

  it('keeps the stored amount of a saved estimate whose rows have an amount but no price', () => {
    const saved = form({
      secaBunkerRows: [
        { id: 's1', identify: 'SECA', bunkerType: 'FO', bunkerGradeId: '29', qty: '200', price: '', cost: '120000' },
      ],
      totalBunkerCost: '120000',
      bunkerResultsCost: '120000',
    });
    const opened = applyEstimateCalculations(saved, lookups);
    assert.equal(n(opened.totalBunkerCost), 120000);
    const again = applyEstimateCalculations(opened, lookups);
    assert.equal(n(again.totalBunkerCost), 120000);
  });
});
