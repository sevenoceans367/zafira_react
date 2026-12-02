import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recomputeBunkerForm, recomputeRow } from './bunkerCalculations.js';

function stem(overrides) {
  return {
    bunkerId: '1',
    qtyStemmed: '',
    supplyPrice: '',
    addCost: '',
    robSosp: '',
    accountOf: 'Charterer',
    ...overrides,
  };
}

function form({ previousFo = [], previousDo = [], foRows = [], doRows = [] }) {
  return recomputeBunkerForm({
    previousFo,
    previousDo,
    ports: [{ key: 'p1', foRows, doRows }],
  });
}

describe('bunker_calculation.php getCalculate parity', () => {
  it('values the SOSP ROB by FIFO layers and consumed value as stem − ROB value + previous (A5-1)', () => {
    // Prev VLSFO 250 MT / $125,000 (250*500); stem 50 MT @ 482; ROB 180 at the last port.
    const result = form({
      previousFo: [{ bunkerId: '1', name: 'VLSFO', qty: '250', value: '125000', calDesc: '250*500' }],
      foRows: [stem({ qtyStemmed: '50', supplyPrice: '482', robSosp: '180' })],
    });
    assert.deepEqual(result.sospResults.fo, [{
      bunkerId: '1',
      name: 'VLSFO',
      value: '89100.000',
      calDesc: '50.000*482.000,130*500.000',
    }]);
    assert.deepEqual(result.consumedCharterer.fo, [{
      bunkerId: '1', name: 'VLSFO', qty: '120.000', value: '60000.000',
    }]);
    assert.deepEqual(result.consumedOwner.fo, []);
  });

  it('takes the ROB from the last row with ROB > 0, scanning ports backwards', () => {
    const result = recomputeBunkerForm({
      previousFo: [{ bunkerId: '1', name: 'VLSFO', qty: '100', value: '50000', calDesc: '100*500' }],
      ports: [
        { key: 'a', foRows: [stem({ qtyStemmed: '40', supplyPrice: '480', robSosp: '120' })], doRows: [] },
        { key: 'b', foRows: [stem({ qtyStemmed: '', robSosp: '' })], doRows: [] },
      ],
    });
    // 40 @ 480 covers the first 40 MT, the remaining 80 MT come from the 100*500 layer.
    assert.equal(result.sospResults.fo[0].value, '59200.000');
    assert.equal(result.sospResults.fo[0].calDesc, '40.000*480.000,80*500.000');
    assert.equal(result.consumedCharterer.fo[0].qty, '20.000');
    assert.equal(result.consumedCharterer.fo[0].value, '10000.000');
  });

  it('chains owner consumption per owner row and deducts it from the charterer (A5-3)', () => {
    // DO prev 40 MT (40*600), owner-account stem 10 MT @ 600, ROB 35.
    const result = form({
      previousDo: [{ bunkerId: '7', name: 'MGO', qty: '40', value: '24000', calDesc: '40*600' }],
      doRows: [stem({ bunkerId: '7', qtyStemmed: '10', supplyPrice: '600', robSosp: '35', accountOf: 'Owner' })],
    });
    assert.deepEqual(result.consumedOwner.do, [{
      bunkerId: '7', name: 'MGO', qty: '15.000', value: '9000.000',
    }]);
    assert.deepEqual(result.consumedCharterer.do, [{
      bunkerId: '7', name: 'MGO', qty: '0.000', value: '0.000',
    }]);
  });

  it('multiplies the unrounded effective price into the stemmed value (A5-8)', () => {
    const row = recomputeRow({ qtyStemmed: '30', supplyPrice: '0', addCost: '100' });
    assert.equal(row.effectivePrice, '3.333');
    assert.equal(row.stemmedValue, '100.000');
  });
});
