import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextTcWorksheetName } from './opsTcSheetName.js';

describe('nextTcWorksheetName', () => {
  it('starts at SHEET 01 when the nomination has no worksheets', () => {
    assert.equal(nextTcWorksheetName([]), 'SHEET 01');
    assert.equal(nextTcWorksheetName(), 'SHEET 01');
  });

  it('numbers after the existing worksheets, typed names included', () => {
    assert.equal(nextTcWorksheetName(['SHEET 01']), 'SHEET 02');
    assert.equal(nextTcWorksheetName(['Sheet 1', 'SE6106']), 'SHEET 03');
  });

  it('skips a number that is already taken, ignoring case', () => {
    assert.equal(nextTcWorksheetName(['sheet 02']), 'SHEET 03');
    assert.equal(nextTcWorksheetName(['SHEET 02', 'SHEET 03']), 'SHEET 04');
  });

  it('goes past two digits', () => {
    const names = Array.from({ length: 99 }, (_, i) => `SHEET ${String(i + 1).padStart(2, '0')}`);
    assert.equal(nextTcWorksheetName(names), 'SHEET 100');
  });
});
