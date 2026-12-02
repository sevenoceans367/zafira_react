import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compareHeaderState, toggleCompareSelection } from './compareSelection.js';

const tenRows = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

describe('Compare Select All toggle', () => {
  it('selects the first five rows when a page has more than five', () => {
    assert.deepEqual(toggleCompareSelection(tenRows, []), ['1', '2', '3', '4', '5']);
  });

  it('shows checked once the five-row cap is reached', () => {
    const state = compareHeaderState(tenRows, ['1', '2', '3', '4', '5']);
    assert.equal(state.checked, true);
    assert.equal(state.label, 'Deselect all');
  });

  it('clears all five on the second click', () => {
    const afterFirst = toggleCompareSelection(tenRows, []);
    assert.deepEqual(toggleCompareSelection(tenRows, afterFirst), []);
  });

  it('shows indeterminate for a partial manual selection and fills to five', () => {
    assert.equal(compareHeaderState(tenRows, ['3']).indeterminate, true);
    assert.deepEqual(toggleCompareSelection(tenRows, ['3']), ['3', '1', '2', '4', '5']);
  });

  it('toggles a short page where every row fits under the cap', () => {
    const three = ['a', 'b', 'c'];
    const all = toggleCompareSelection(three, []);
    assert.deepEqual(all, ['a', 'b', 'c']);
    assert.equal(compareHeaderState(three, all).checked, true);
    assert.deepEqual(toggleCompareSelection(three, all), []);
  });

  it('treats selections kept from another page as reaching the cap', () => {
    const otherPage = ['x1', 'x2', 'x3', 'x4', 'x5'];
    assert.equal(compareHeaderState(['a', 'b'], otherPage).checked, true);
    assert.deepEqual(toggleCompareSelection(['a', 'b'], otherPage), []);
  });

  it('is unchecked with nothing selected', () => {
    const state = compareHeaderState(tenRows, []);
    assert.equal(state.checked, false);
    assert.equal(state.indeterminate, false);
    assert.equal(state.label, 'Select all');
  });
});
