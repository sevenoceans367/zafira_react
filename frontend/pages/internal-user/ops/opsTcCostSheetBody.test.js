import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  blankPlaceholderDates,
  blankWorksheetDates,
  formToCostSheetBody,
  loadedWorksheetHeader,
} from './opsTcCostSheetBody.js';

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
  const loadedHeader = {
    delRangePort: 'Singapore', reDelRange: 'singapore', charterer: 'CH0003', charteringTeam: '7', charteringPic1: '75', periodId: '0',
  };
  const changed = {
    delRangePort: 'Jurong', reDelRange: 'Port Kelang', charterer: 'CH0004', charteringTeam: '8', charteringPic1: '76', periodId: '3',
  };
  const headerKeys = (body) => ['delRangePort', 'reDelRange', 'charterer', 'charteringTeam', 'charteringPic1', 'periodId']
    .filter((key) => Object.hasOwn(body.header, key));

  it('sends the header fields the user changed against the loaded values', () => {
    const body = formToCostSheetBody({ ...savePayload(changed), loadedHeader }, sheetMeta);
    for (const [key, value] of Object.entries(changed)) assert.equal(body.header[key], value, key);
  });

  it('omits unchanged fields, so a stale tab cannot write back what it loaded', () => {
    const body = formToCostSheetBody({ ...savePayload({ ...loadedHeader }), loadedHeader }, sheetMeta);
    assert.deepEqual(headerKeys(body), []);
    const one = formToCostSheetBody({ ...savePayload({ ...loadedHeader, reDelRange: 'Port Kelang' }), loadedHeader }, sheetMeta);
    assert.deepEqual(headerKeys(one), ['reDelRange']);
  });

  it('omits fields the form does not have', () => {
    assert.deepEqual(headerKeys(formToCostSheetBody({ ...savePayload(), loadedHeader }, sheetMeta)), []);
  });

  it('treats a picker 0 as empty and sends a cleared text field as empty', () => {
    const body = formToCostSheetBody({ ...savePayload({ ...loadedHeader, periodId: '', reDelRange: null }), loadedHeader }, sheetMeta);
    assert.deepEqual(headerKeys(body), ['reDelRange']);
    assert.equal(body.header.reDelRange, '');
  });

  it('compares against the loaded detail when no loadedHeader is passed', () => {
    const payload = savePayload({ periodId: '2', charterer: 'CH0004' });
    payload.detail = { ...payload.detail, charterer: 'CH0003' };
    assert.deepEqual(headerKeys(formToCostSheetBody(payload, sheetMeta)), ['charterer']);
  });

  it('resolves each key a partial loadedHeader lacks against the loaded detail', () => {
    const payload = { ...savePayload({ periodId: '2', charterer: 'CH0003', reDelRange: 'Port Kelang' }), loadedHeader: { charterer: 'CH0003' } };
    payload.detail = { ...payload.detail, periodId: '2', reDelRange: 'singapore' };
    assert.deepEqual(headerKeys(formToCostSheetBody(payload, sheetMeta)), ['reDelRange']);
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

describe('loadedWorksheetHeader', () => {
  it('keeps the six header values as loaded, as strings', () => {
    const detail = {
      delRangePort: 'SGP RANGE', reDelRange: '', charterer: 'CH0005', charteringTeam: 3, charteringPic1: null, periodId: 0,
      tcNo: 'ignored',
    };
    assert.deepEqual(loadedWorksheetHeader(detail), {
      delRangePort: 'SGP RANGE', reDelRange: '', charterer: 'CH0005', charteringTeam: '3', charteringPic1: '', periodId: '0',
    });
  });

  it('lets an unchanged header go unsent and a changed one through', () => {
    const detail = { delRangePort: 'SGP', reDelRange: 'KAN', charterer: 'CH1', charteringTeam: '3', charteringPic1: '7', periodId: '2' };
    const loadedHeader = loadedWorksheetHeader(detail);
    const same = formToCostSheetBody({ ...savePayload(detail), loadedHeader }, sheetMeta);
    for (const key of Object.keys(loadedHeader)) assert.equal(Object.hasOwn(same.header, key), false, key);
    const changed = formToCostSheetBody({ ...savePayload({ ...detail, reDelRange: 'JPN' }), loadedHeader }, sheetMeta);
    assert.equal(changed.header.reDelRange, 'JPN');
    assert.equal(Object.hasOwn(changed.header, 'delRangePort'), false);
  });
});

describe('blankWorksheetDates', () => {
  it('blanks the 01-01-1970 08:00 placeholder on hire and off-hire rows and keeps real dates', () => {
    const detail = {
      hirePeriods: [
        { delDate: '01-01-1970 08:00', reDelDate: '01-01-1970 08:00', days: '10.0000', hireRate: '6500' },
        { delDate: '04-12-2026 07:07', reDelDate: '31-12-2026 00:00' },
      ],
      offHires: [{ reason: 'Engine', from: '1970-01-01 08:00:00', to: '', days: '1.5' }],
      tcNo: 'X',
    };
    const out = blankWorksheetDates(detail);
    assert.deepEqual(out.hirePeriods[0], { delDate: '', reDelDate: '', days: '10.0000', hireRate: '6500' });
    assert.deepEqual(out.hirePeriods[1], detail.hirePeriods[1]);
    assert.equal(out.offHires[0].from, '');
    assert.equal(out.offHires[0].days, '1.5');
    assert.equal(out.tcNo, 'X');
    assert.equal(detail.hirePeriods[0].delDate, '01-01-1970 08:00');
  });

  it('blanks the placeholder in Add Period (Extension) blocks too', () => {
    const detail = {
      tcPeriodExtensions: [{
        terms: { exchangeRate: '1' },
        hirePeriods: [{ delDate: '01-01-1970 08:00', reDelDate: '01-01-1970 08:00', days: '5', hireRate: '15000' }],
        offHires: [{ reason: 'Delay', from: '01-01-1970 08:00', to: '02-01-2027 10:00' }],
      }],
    };
    const [period] = blankWorksheetDates(detail).tcPeriodExtensions;
    assert.deepEqual(period.terms, { exchangeRate: '1' });
    assert.equal(period.hirePeriods[0].delDate, '');
    assert.equal(period.hirePeriods[0].reDelDate, '');
    assert.equal(period.hirePeriods[0].days, '5');
    assert.equal(period.offHires[0].from, '');
    assert.equal(period.offHires[0].to, '02-01-2027 10:00');
    assert.equal(blankWorksheetDates({}).tcPeriodExtensions, undefined);
  });

  it('leaves missing lists and keys alone', () => {
    assert.equal(blankPlaceholderDates(undefined, ['delDate']), undefined);
    assert.deepEqual(blankPlaceholderDates([{ amount: '1' }], ['delDate']), [{ amount: '1' }]);
  });
});

describe('formToCostSheetBody Spot-flow fields and Ops PIC', () => {
  const loadedHeader = { cpDate: '06-01-2026', laycanFrom: '01-02-2026', laycanTo: '05-02-2026', speedLaden: '12.50', loadRate: '5000.00' };
  const sentKeys = (body) => Object.keys(body.header).filter((key) => ['cpDate', 'laycanFrom', 'laycanTo', 'speedLaden', 'loadRate', 'operatorId'].includes(key));

  it('sends CP Date, Laycan and voyage terms only when changed; a figure typed differently is not a change', () => {
    const same = formToCostSheetBody({ ...savePayload({ ...loadedHeader, speedLaden: '12.5', loadRate: '5000' }), loadedHeader }, sheetMeta);
    assert.deepEqual(sentKeys(same), []);
    const changed = formToCostSheetBody({ ...savePayload({ ...loadedHeader, cpDate: '07-01-2026', loadRate: '5200' }), loadedHeader }, sheetMeta);
    assert.deepEqual(sentKeys(changed), ['cpDate', 'loadRate']);
    assert.equal(changed.header.cpDate, '07-01-2026');
  });

  it('compares Ops PIC with the operator the sheet GET returned', () => {
    const meta = { ...sheetMeta, header: { ...sheetMeta.header, operatorId: '75' } };
    assert.deepEqual(sentKeys(formToCostSheetBody(savePayload({ operatorId: '75' }), meta)), []);
    const body = formToCostSheetBody(savePayload({ operatorId: '83' }), meta);
    assert.equal(body.header.operatorId, '83');
  });
});

describe('formToCostSheetBody fields the TC Recap lets the user edit', () => {
  const loadedHeader = {
    tcDate: '05-12-2026', cpType: '2', lawArbit: '1', broCommPayable: 'Owner', mastersName: 'A. Master',
    windForce: '4.00', cpSpeed: '12.00', additInform: 'note', vesselImoId: '41',
  };
  const keys = ['tcDate', 'cpType', 'lawArbit', 'broCommPayable', 'mastersName', 'windForce', 'cpSpeed', 'additInform', 'vesselImoId', 'vessel'];
  const sentKeys = (body) => Object.keys(body.header).filter((key) => keys.includes(key));

  it('sends each one only when changed; a figure typed differently is not a change', () => {
    const same = formToCostSheetBody({ ...savePayload({ ...loadedHeader, windForce: '4', cpSpeed: '12' }), loadedHeader }, sheetMeta);
    assert.deepEqual(sentKeys(same), []);
    const changed = formToCostSheetBody({
      ...savePayload({ ...loadedHeader, tcDate: '06-12-2026', broCommPayable: 'Charterer', additInform: 'new note' }),
      loadedHeader,
    }, sheetMeta);
    assert.deepEqual(sentKeys(changed), ['tcDate', 'broCommPayable', 'additInform']);
  });

  it('a changed Vessel carries the particulars its pick refilled; an unchanged one sends none', () => {
    const picked = { ...loadedHeader, vesselImoId: '57', vesselName: 'SEDNA', vesselType: 'SMALL TANKER', flag: 'MT', loa1: '183' };
    const body = formToCostSheetBody({ ...savePayload(picked), loadedHeader }, sheetMeta);
    assert.equal(body.header.vesselImoId, '57');
    assert.equal(body.header.vessel.vesselType, 'SMALL TANKER');
    assert.equal(body.header.vessel.loa1, '183');
    assert.equal(body.header.vessel.imoNo, '');
    const unchanged = formToCostSheetBody({ ...savePayload({ ...loadedHeader, vesselType: 'X' }), loadedHeader }, sheetMeta);
    assert.equal(unchanged.header.vessel, undefined);
  });
});
