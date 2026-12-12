import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { coaDisplayNo } from './coaDisplayNo.js';

describe('coaDisplayNo', () => {
  it('shows the COA No when the COA has one', () => {
    assert.equal(coaDisplayNo({ coaNo: 'COA-PET-001-2026', coaIdentity: 'COA-001-2026' }), 'COA-PET-001-2026');
  });

  it('falls back to the generated number when the COA No is empty', () => {
    assert.equal(coaDisplayNo({ coaNo: null, coaIdentity: 'COA-004-2026' }), 'COA-004-2026');
    assert.equal(coaDisplayNo({ coaNo: '  ', coaIdentity: 'COA-005-2026' }), 'COA-005-2026');
    assert.equal(coaDisplayNo({ coaIdentity: 'COA-006-2026' }), 'COA-006-2026');
  });

  it('is empty when the row has neither', () => {
    assert.equal(coaDisplayNo({}), '');
    assert.equal(coaDisplayNo(null), '');
  });
});
