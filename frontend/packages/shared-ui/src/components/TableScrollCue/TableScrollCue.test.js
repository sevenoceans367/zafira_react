import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countHiddenColumns } from './tableScrollCueCount.js';

test('counts header cells past the right edge of the box', () => {
  assert.equal(countHiddenColumns([100, 400, 900, 1100, 1300], 1042), 2);
});

test('a cell ending within 2px of the edge still counts as visible', () => {
  assert.equal(countHiddenColumns([1043, 1044, 1045], 1042), 1);
});

test('nothing hidden when every header fits', () => {
  assert.equal(countHiddenColumns([], 1042), 0);
  assert.equal(countHiddenColumns([300, 600], 1042), 0);
});
