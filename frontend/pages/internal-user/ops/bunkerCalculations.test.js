import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { recomputeRow } from './bunkerCalculations.js';

describe('bunker stem value precision', () => {
  it('multiplies the unrounded effective price and rounds the displayed value (BK-03)', () => {
    const row = recomputeRow({ qtyStemmed: '3', supplyPrice: '33.3333', addCost: '0' });
    assert.equal(row.effectivePrice, '33.333');
    assert.equal(row.stemmedValue, '100.000');
  });
});
