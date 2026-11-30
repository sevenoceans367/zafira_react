import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcDetentionAmount,
  laytimeModeConflict,
  patchLaytimeMode,
  resolveLaytimeMode,
  validateLaytimeModeFlags,
} from './laytimeOptions.js';

describe('laytime options mode', () => {
  it('resolves standard, reversible, detention, and conflict', () => {
    assert.equal(resolveLaytimeMode(false, false), 'standard');
    assert.equal(resolveLaytimeMode('0', '1'), 'reversible');
    assert.equal(resolveLaytimeMode(1, 0), 'detention');
    assert.equal(resolveLaytimeMode('1', '1'), 'conflict');
    assert.equal(laytimeModeConflict(true, true), true);
  });

  it('clears the other flag when switching modes', () => {
    assert.deepEqual(patchLaytimeMode({ detention: false, reversible: true }, { detention: true }), {
      detention: true,
      reversible: false,
    });
    assert.deepEqual(patchLaytimeMode({ detention: true, reversible: false }, { reversible: true }), {
      detention: false,
      reversible: true,
    });
  });

  it('rejects both-true saves', () => {
    const bad = validateLaytimeModeFlags({ detention: '1', reversible: 1 });
    assert.equal(bad.ok, false);
    assert.match(bad.message, /both Detention and Reversible/i);
    assert.equal(validateLaytimeModeFlags({ detention: '1', reversible: '0' }).ok, true);
  });
});

describe('detention amount', () => {
  it('charges Dry days from actual laytime at the daily rate', () => {
    // 48 hours = 2.0 days at USD 1200/day → 2400
    assert.equal(calcDetentionAmount('2.0000', '1200', 'days'), '2400.00');
    assert.equal(calcDetentionAmount(0, '1200', 'days'), '0.00');
  });

  it('converts Tanker hours to days for the USD/day PDF label (open vs Legacy raw×rate)', () => {
    // Modern/PDF-aligned: 48 h / 24 × 1200 = 2400. Legacy toggle: 48 × 1200 = 57600.
    assert.equal(calcDetentionAmount('48', '1200', 'hours'), '2400.00');
    assert.equal(calcDetentionAmount(48 * 1200, '1', 'days'), '57600.00');
  });
});
