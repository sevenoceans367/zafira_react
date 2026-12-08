import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTcCalcSavePayload, computeTcCalcSums, initFromDetail } from './tcCalcForm.js';
import {
  daysOnlyExtensionRows,
  emptyTcPeriodExtension,
  extensionPeriodsForSave,
  isEmptyExtension,
  isKeptHireRow,
  isKeptOffHireRow,
  normalizeLoadedExtensions,
  resolveOffHire,
  summarizeHirePeriodRows,
} from './tcPeriodExtensions.js';
import { formToCostSheetBody } from '../ops/opsTcCostSheetBody.js';

function baseDetail() {
  return {
    contractType: 'tcout',
    hireFixPer: '6500.00',
    exchangeRate: '1',
    addComm: '3.75',
    brokerComm: '1.25',
    calc: { dailyGrossHire: '6500.00', addCommPct: '3.75', brokerCommPct: '1.25', cveMonth: '0', ilohcAmt: '0' },
    hirePeriods: [{ delDate: '01-01-2027 00:00', reDelDate: '11-01-2027 00:00', hireRate: '6500' }],
  };
}

const EXTENSION = {
  terms: { exchangeRate: '1', addComm: '2.5', brokerComm: '1.25', cveMonth: '', ilohcUsd: '', ballastBonus: '' },
  hirePeriods: [{ delDate: '11-01-2027 00:00', reDelDate: '21-01-2027 00:00', hireRate: '7000' }],
  offHires: [{ reason: 'Drydock', days: '1', hireRate: '7000', bunkers: [{ bunkerId: '29', qty: '2', price: '500' }] }],
};

describe('extensionPeriodsForSave', () => {
  it('prices hire and off-hire rows at the period X-RATE and keeps off-hire bunkers', () => {
    const [saved] = extensionPeriodsForSave([EXTENSION]);
    assert.equal(saved.hirePeriods[0].days, '10');
    assert.equal(saved.hirePeriods[0].amount, '70000.00');
    assert.equal(saved.offHires[0].amount, '7000.00');
    assert.deepEqual(saved.offHires[0].bunkers, [{ bunkerId: '29', qty: '2', price: '500' }]);
    assert.equal(saved.terms.addComm, '2.5');
  });
  it('applies a non-1 X-RATE to amounts', () => {
    const [saved] = extensionPeriodsForSave([{ ...EXTENSION, terms: { ...EXTENSION.terms, exchangeRate: '0.5' } }]);
    assert.equal(saved.hirePeriods[0].amount, '35000.00');
  });
  it('drops blank off-hire bunker rows', () => {
    const [saved] = extensionPeriodsForSave([{
      ...EXTENSION,
      offHires: [{ ...EXTENSION.offHires[0], bunkers: [{ bunkerId: '', qty: '', price: '' }] }],
    }]);
    assert.deepEqual(saved.offHires[0].bunkers, []);
  });
});

describe('normalizeLoadedExtensions', () => {
  it('fills empty terms and rows for a saved block', () => {
    const [period] = normalizeLoadedExtensions([{ terms: { addComm: '2' } }]);
    assert.equal(period.terms.exchangeCurrency, 'USD');
    assert.equal(period.terms.addComm, '2');
    assert.equal(period.hirePeriods.length, 1);
    assert.equal(period.offHires.length, 1);
  });
  it('re-opens the off-hire bunker grid when a row has bunkers', () => {
    const [period] = normalizeLoadedExtensions([EXTENSION]);
    assert.equal(period.offHires[0].bunkersOpen, true);
  });
  it('round-trips through the save shape', () => {
    const saved = extensionPeriodsForSave(normalizeLoadedExtensions([EXTENSION]));
    assert.deepEqual(extensionPeriodsForSave(normalizeLoadedExtensions(saved)), saved);
  });
});

describe('worksheet totals and save with Add Period (Extension)', () => {
  it('counts the extension in the totals as the calculate page counts the loaded one', () => {
    const detail = { ...baseDetail(), tcPeriodExtensions: [EXTENSION] };
    const calcPage = computeTcCalcSums(initFromDetail(detail), detail).totals;
    const worksheetForm = { ...initFromDetail(detail), tcPeriodExtensions: normalizeLoadedExtensions([EXTENSION]) };
    const worksheet = computeTcCalcSums(worksheetForm, detail).totals;
    assert.equal(worksheet.totalRev, calcPage.totalRev);
    assert.equal(worksheet.utilisationDays, calcPage.utilisationDays);
    assert.equal(worksheet.lessOffHire, calcPage.lessOffHire);
  });
  it('adds a new block to the totals', () => {
    const detail = baseDetail();
    const form = initFromDetail(detail);
    const without = computeTcCalcSums({ ...form, tcPeriodExtensions: [] }, detail).totals;
    const withExt = computeTcCalcSums({ ...form, tcPeriodExtensions: [EXTENSION] }, detail).totals;
    assert.equal(Number(without.utilisationDays), 10);
    assert.equal(Number(withExt.utilisationDays), 20);
    assert.ok(Number(withExt.totalRev) > Number(without.totalRev));
  });
  it('sends the blocks on trips[0].tcPeriodExtensions only from the worksheet form', () => {
    const detail = baseDetail();
    const form = { ...initFromDetail(detail), tcPeriodExtensions: [EXTENSION, emptyTcPeriodExtension()] };
    const payload = buildTcCalcSavePayload(form, detail, computeTcCalcSums(form, detail));
    // The untouched block is left out (isEmptyExtension).
    assert.equal(payload.tcPeriodExtensions.length, 1);
    const body = formToCostSheetBody(payload, { trips: [{ slave1Id: 5 }] }, { finalStatus: 0 });
    assert.deepEqual(body.trips[0].tcPeriodExtensions, extensionPeriodsForSave(form.tcPeriodExtensions));

    const calcForm = initFromDetail(detail);
    const calcPayload = buildTcCalcSavePayload(calcForm, detail, computeTcCalcSums(calcForm, detail));
    assert.equal('tcPeriodExtensions' in calcPayload, false);
  });
  it('sends [] when every block is removed, so the server clears them', () => {
    const detail = baseDetail();
    const form = { ...initFromDetail(detail), tcPeriodExtensions: [] };
    const payload = buildTcCalcSavePayload(form, detail, computeTcCalcSums(form, detail));
    assert.deepEqual(formToCostSheetBody(payload, { trips: [{}] }).trips[0].tcPeriodExtensions, []);
  });
});

describe('empty Add Period block', () => {
  // GOLDEN VIOLET: 04-12-2026 07:07 to 31-12-2026 00:00 at 6500, AD Comm 3.75, Brokerage 1.25.
  function goldenViolet() {
    return {
      ...baseDetail(),
      calc: { ...baseDetail().calc, cveMonth: '1500', ilohcAmt: '5000' },
      hirePeriods: [{ delDate: '04-12-2026 07:07', reDelDate: '31-12-2026 00:00', hireRate: '6500' }],
    };
  }

  it('counts only an untouched block as empty', () => {
    assert.equal(isEmptyExtension(emptyTcPeriodExtension()), true);
    assert.equal(isEmptyExtension({ ...emptyTcPeriodExtension(), terms: { exchangeCurrency: 'USD', exchangeRate: '1.00000', ballastBonus: '0.00' } }), true);
    assert.equal(isEmptyExtension({ hirePeriods: [{ delDate: '01-01-1970 08:00', reDelDate: '', days: '0', hireRate: '' }] }), true);
    assert.equal(isEmptyExtension({ offHires: [{ reason: '', bunkers: [{ bunkerId: '29', qty: '', price: '' }] }] }), true);
  });

  it('keeps a block that carries only terms', () => {
    for (const terms of [
      { ballastBonus: '1000' }, { cveMonth: '1500' }, { ilohcUsd: '5000' }, { addComm: '3.75' }, { brokerComm: '1.25' },
      { exchangeRate: '0.5' }, { exchangeCurrency: 'EUR' }, { delRangePort: 'KAN' }, { broCommPayable: '2' },
      { laycanFrom: '01-01-2027' },
    ]) {
      assert.equal(isEmptyExtension({ ...emptyTcPeriodExtension(), terms: { ...emptyTcPeriodExtension().terms, ...terms } }), false, JSON.stringify(terms));
    }
  });

  it('counts a Ballast Bonus-only block in the totals and sends it', () => {
    const detail = baseDetail();
    const form = initFromDetail(detail);
    const ballastOnly = { ...emptyTcPeriodExtension(), terms: { ...emptyTcPeriodExtension().terms, ballastBonus: '1000' } };
    const without = computeTcCalcSums({ ...form, tcPeriodExtensions: [] }, detail).totals;
    const withBlock = computeTcCalcSums({ ...form, tcPeriodExtensions: [ballastOnly] }, detail);
    assert.equal(Number(withBlock.totals.nettRev) - Number(without.nettRev), 1000);
    const payload = buildTcCalcSavePayload({ ...form, tcPeriodExtensions: [ballastOnly] }, detail, withBlock);
    assert.equal(payload.tcPeriodExtensions.length, 1);
    assert.equal(payload.tcPeriodExtensions[0].terms.ballastBonus, '1000');
  });

  it('counts a block as filled by the rows the server keeps, and only those', () => {
    assert.equal(isEmptyExtension({ hirePeriods: [{ hireRate: '7000' }] }), false);
    assert.equal(isEmptyExtension({ hirePeriods: [{ delDate: '31-12-2026 00:00' }] }), false);
    assert.equal(isEmptyExtension({ offHires: [{ reason: 'Delay' }] }), false);
    assert.equal(isEmptyExtension({ offHires: [{ days: '1' }] }), false);
    assert.equal(isEmptyExtension({ offHires: [{ bunkers: [{ bunkerId: '29', qty: '2' }] }] }), false);
    // Dropped by the server (isSavedHirePeriodRow / isBlankOffHireRow), so they fill nothing here either.
    assert.equal(isEmptyExtension({ hirePeriods: [{ days: '5' }] }), true);
    assert.equal(isEmptyExtension({ offHires: [{ hireRate: '7000' }] }), true);
    assert.equal(isEmptyExtension({ offHires: [{ vendorId: 'CH0005' }] }), true);
    assert.equal(isEmptyExtension({ offHires: [{ bunkers: [{ qty: '2' }] }] }), true);
  });

  it('keeps a saved row at rate 0.00 with no dates, as the server does (A2)', () => {
    const saved = { terms: { exchangeRate: '1' }, hirePeriods: [{ delDate: '', reDelDate: '', days: '0', hireRate: '0.00', amount: '0.00' }], offHires: [] };
    assert.equal(isKeptHireRow(saved.hirePeriods[0]), true);
    assert.equal(isEmptyExtension(saved), false);
    const [sent] = extensionPeriodsForSave([saved]);
    assert.equal(sent.hirePeriods.length, 1);
    assert.equal(sent.hirePeriods[0].hireRate, '0.00');
    assert.equal(isKeptOffHireRow({ reason: '', from: '', to: '', days: '0', amount: '0.00' }), false);
  });

  it('a Currency-only block leaves Net Hire/Day at full precision (A3)', () => {
    const detail = goldenViolet();
    const form = initFromDetail(detail);
    const eurOnly = { ...emptyTcPeriodExtension(), terms: { ...emptyTcPeriodExtension().terms, exchangeCurrency: 'EUR' } };
    const without = computeTcCalcSums({ ...form, tcPeriodExtensions: [] }, detail).totals;
    const withBlock = computeTcCalcSums({ ...form, tcPeriodExtensions: [eurOnly] }, detail).totals;
    assert.equal(without.netHirePerDay, '6175.00');
    assert.equal(withBlock.netHirePerDay, '6175.00');
    assert.equal(withBlock.nettRev, without.nettRev);
    assert.equal(withBlock.utilisationDays, without.utilisationDays);
    assert.equal(withBlock.profitPerDay, without.profitPerDay);
    // Nothing extra reaches a save: the unrounded period values are not enumerable.
    assert.equal(JSON.stringify(withBlock).includes('tcPeriodRaw'), false);
    assert.deepEqual(Object.keys({ ...withBlock }).sort(), Object.keys(withBlock).sort());
  });

  it('changes no total and is not sent', () => {
    const detail = goldenViolet();
    const form = initFromDetail(detail);
    const without = computeTcCalcSums({ ...form, tcPeriodExtensions: [] }, detail).totals;
    const withEmpty = computeTcCalcSums({ ...form, tcPeriodExtensions: [emptyTcPeriodExtension()] }, detail).totals;
    assert.deepEqual(withEmpty, without);
    assert.equal(without.netHirePerDay, '6175.00');
    const payload = buildTcCalcSavePayload(
      { ...form, tcPeriodExtensions: [emptyTcPeriodExtension()] },
      detail,
      computeTcCalcSums({ ...form, tcPeriodExtensions: [emptyTcPeriodExtension()] }, detail),
    );
    assert.deepEqual(payload.tcPeriodExtensions, []);
  });
});

describe('extension-only schedule', () => {
  // Period 1 has no saved row; Period 2 holds 5 days at 7000. The fixture rate is 1000/day.
  function extensionOnly() {
    return {
      ...baseDetail(),
      hireFixPer: '1000',
      calc: { ...baseDetail().calc, dailyGrossHire: '1000', tcDays: '5', addCommPct: '', brokerCommPct: '' },
      hirePeriods: [],
      tcPeriodExtensions: [{
        terms: { exchangeRate: '1' },
        hirePeriods: [{ delDate: '', reDelDate: '', days: '5', hireRate: '7000', amount: '35000.00' }],
        offHires: [],
      }],
    };
  }

  it('keeps Period 1 empty after a reload instead of inventing a row at the fixture rate', () => {
    const detail = extensionOnly();
    const form = initFromDetail(detail);
    assert.equal(form.hirePeriods.length, 1);
    assert.equal(form.hirePeriods[0].days, '');
    assert.equal(form.hirePeriods[0].hireRate, '');
    const worksheet = computeTcCalcSums({ ...form, tcPeriodExtensions: normalizeLoadedExtensions(detail.tcPeriodExtensions) }, detail).totals;
    assert.equal(Number(worksheet.utilisationDays), 5);
    assert.equal(Number(worksheet.nettRev), 35000);
    const calcPage = computeTcCalcSums(form, detail).totals;
    assert.equal(Number(calcPage.utilisationDays), 5);
  });

  it('still seeds Period 1 from the trip when nothing is saved in extensions', () => {
    const detail = { ...extensionOnly(), tcPeriodExtensions: [] };
    const form = initFromDetail(detail);
    assert.equal(form.hirePeriods[0].days, '5');
    assert.equal(form.hirePeriods[0].hireRate, '1000');
  });
});

describe('days-only extension row', () => {
  it('is not counted, not sent, and named for the Save message', () => {
    const detail = baseDetail();
    const form = initFromDetail(detail);
    const block = { ...emptyTcPeriodExtension(), hirePeriods: [{ delDate: '', reDelDate: '', days: '5', hireRate: '', amount: '' }] };
    const without = computeTcCalcSums({ ...form, tcPeriodExtensions: [] }, detail).totals;
    const withRow = computeTcCalcSums({ ...form, tcPeriodExtensions: [block] }, detail).totals;
    // Nothing is left of the block once the row is dropped, so no total moves (Net Hire/Day stays 6175.00 on GV).
    assert.deepEqual(withRow, without);
    assert.deepEqual(extensionPeriodsForSave([block]), []);
    const withTerms = { ...block, terms: { ...block.terms, ballastBonus: '1000' } };
    assert.deepEqual(extensionPeriodsForSave([withTerms])[0].hirePeriods, []);
    assert.deepEqual(daysOnlyExtensionRows([block]), ['Add Period 2, row 1']);
    assert.deepEqual(daysOnlyExtensionRows([{ hirePeriods: [{ days: '5', hireRate: '7000' }] }]), []);
  });
});

describe('extension off hire with From = To', () => {
  it('prices the row at 0 days, as the totals do', () => {
    const row = resolveOffHire({
      reason: 'Delay', from: '10-01-2027 00:00', to: '10-01-2027 00:00', days: '1', hireRate: '1000', amount: '1000.00',
    }, 1);
    assert.equal(row.days, '0');
    assert.equal(row.amount, '0.00');
    const dated = resolveOffHire({ from: '10-01-2027 00:00', to: '11-01-2027 12:00', days: '', hireRate: '1000' }, 1);
    assert.equal(dated.days, '1.5');
    assert.equal(dated.amount, '1500.00');
    const undated = resolveOffHire({ days: '2', hireRate: '1000' }, 1);
    assert.equal(undated.days, '2');
    assert.equal(undated.amount, '2000.00');
  });
});

describe('Trip Schedule subtotal (A4)', () => {
  it('counts only the rows the server keeps; a days-only row shows but adds nothing', () => {
    const daysOnly = summarizeHirePeriodRows([{ delDate: '', reDelDate: '', days: '5', hireRate: '' }], 1);
    assert.equal(daysOnly.rows.length, 1);
    assert.equal(daysOnly.totalDays, 0);
    assert.equal(daysOnly.totalAmt, '0.00');
    const kept = summarizeHirePeriodRows([
      { delDate: '', reDelDate: '', days: '5', hireRate: '7000' },
      { delDate: '', reDelDate: '', days: '3', hireRate: '' },
    ], 1);
    assert.equal(kept.totalDays, 5);
    assert.equal(kept.totalAmt, '35000.00');
  });
});

describe('summarizeHirePeriodRows', () => {
  it('totals days and amounts', () => {
    const s = summarizeHirePeriodRows(EXTENSION.hirePeriods, 1);
    assert.equal(s.totalDays, 10);
    assert.equal(s.totalAmt, '70000.00');
  });
});
