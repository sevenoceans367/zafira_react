import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formToCostSheetBody } from './opsTcCostSheetBody.js';

const sheetMeta = {
  header: { periodId: '0', totalDays: '348.6', totalEarning: '1000.00' },
  trips: [{ slave1Id: '10', randomId: '93761' }],
};

function savePayload(form = {}) {
  return {
    contractType: 'tcout',
    calc: {},
    totals: {},
    detail: { periodId: '2', tripTc: '1' },
    form: { calc: {}, hirePeriods: [], ...form },
  };
}

describe('formToCostSheetBody header fields', () => {
  it('sends the worksheet header fields the form has', () => {
    const body = formToCostSheetBody(savePayload({
      delRangePort: 'Singapore',
      reDelRange: 'Port Kelang',
      charterer: 'CH0004',
      charteringTeam: '8',
      charteringPic1: '76',
      periodId: '3',
    }), sheetMeta);
    assert.equal(body.header.delRangePort, 'Singapore');
    assert.equal(body.header.reDelRange, 'Port Kelang');
    assert.equal(body.header.charterer, 'CH0004');
    assert.equal(body.header.charteringTeam, '8');
    assert.equal(body.header.charteringPic1, '76');
    assert.equal(body.header.periodId, '3');
  });

  it('omits fields the form does not have, so the server keeps them', () => {
    const body = formToCostSheetBody(savePayload(), sheetMeta);
    for (const key of ['delRangePort', 'reDelRange', 'charterer', 'charteringTeam', 'charteringPic1']) {
      assert.equal(Object.hasOwn(body.header, key), false, key);
    }
    assert.equal(body.header.periodId, '2');
  });

  it('sends a cleared field as empty', () => {
    const body = formToCostSheetBody(savePayload({ reDelRange: null, periodId: '' }), sheetMeta);
    assert.equal(body.header.reDelRange, '');
    assert.equal(body.header.periodId, '');
  });
});

describe('formToCostSheetBody status', () => {
  it('sends 0 by default and the footer button status when given', () => {
    assert.equal(formToCostSheetBody(savePayload(), sheetMeta).finalStatus, 0);
    assert.equal(formToCostSheetBody(savePayload(), sheetMeta, { finalStatus: 1 }).finalStatus, 1);
    assert.equal(formToCostSheetBody(savePayload(), sheetMeta, { finalStatus: '1' }).finalStatus, 1);
    assert.equal(formToCostSheetBody(savePayload(), sheetMeta, { finalStatus: 0 }).finalStatus, 0);
  });

  it('sends reopen only for Re-Open', () => {
    assert.equal(Object.hasOwn(formToCostSheetBody(savePayload(), sheetMeta), 'reopen'), false);
    assert.equal(Object.hasOwn(formToCostSheetBody(savePayload(), sheetMeta, { finalStatus: 0, reopen: false }), 'reopen'), false);
    const body = formToCostSheetBody(savePayload(), sheetMeta, { finalStatus: 0, reopen: true });
    assert.equal(body.reopen, true);
    assert.equal(body.finalStatus, 0);
  });
});

describe('formToCostSheetBody Add Period (Extension)', () => {
  it('sends the resolved extensions on the first trip only when the payload has them', () => {
    const extensions = [{ terms: { exchangeRate: '1' }, hirePeriods: [{ hireRate: '15000' }], offHires: [] }];
    const withExt = formToCostSheetBody({ ...savePayload(), tcPeriodExtensions: extensions }, sheetMeta);
    assert.deepEqual(withExt.trips[0].tcPeriodExtensions, extensions);
    const cleared = formToCostSheetBody({ ...savePayload(), tcPeriodExtensions: [] }, sheetMeta);
    assert.deepEqual(cleared.trips[0].tcPeriodExtensions, []);
    const absent = formToCostSheetBody(savePayload(), sheetMeta);
    assert.equal(Object.hasOwn(absent.trips[0], 'tcPeriodExtensions'), false);
  });
});
