import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateLaytimeForSave,
  durationForPersist,
  isBlankOrFiniteNumber,
  isOpaAgencyLetter,
  isValidLtPartialPercent,
  mergeTankerEntityRows,
  parseDmyDateTimeMs,
  parseStrictDecimal,
  pickOrdinaryNominationLetter,
  validateDateRangeOrder,
  validateNamedEntityDates,
  validateTankerLaytimePayload,
  verifyRowDurations,
} from './laytimeTankerValidation.js';

it('derives stored financials and cumulatives from weighted rows, ignoring submitted totals', () => {
  const fields = { laytimeAllowed: '72', demurrageRate: '20000', actualLaytime: '1', ttlDemurrage: '1' };
  const activities = [{ activity: 'Loading', duration: '100', ltCounts: true, ltPartial: '100', cumulative: '1' }];
  const deductions = [{ activity: 'Weather', duration: '4', ltPartial: '100' }];
  const result = calculateLaytimeForSave(fields, activities, deductions, 'hours');
  // 100 h counted − 4 h deduction = 96 h used; 24 h over the 72 h allowed.
  assert.equal(result.actualLaytime, '96.0000');
  assert.equal(result.ttlDemurrage, '20000.00');
  assert.equal(result.activities[0].cumulative, '-28.0000');
  const defaulted = calculateLaytimeForSave(fields, [{ ...activities[0], ltPartial: '' }], deductions, 'hours');
  assert.equal(defaulted.actualLaytime, result.actualLaytime);
  assert.equal(defaulted.activities[0].ltPartial, '100');
  for (const [unit, dryLaytime] of [['hours', false], ['days', true]]) {
    const unmarked = { activity: 'Loading', duration: '24', ltCounts: false, ltNoCounts: false };
    const fields = { laytimeAllowed: '12' };
    const counted = calculateLaytimeForSave(fields, [unmarked], [], unit, { dryLaytime });
    assert.equal(counted.activities[0].ltCounts, true);
    assert.equal(counted.activities[0].ltPartial, '100');
    const excluded = calculateLaytimeForSave(fields, [{ ...unmarked, ltNoCounts: true }], [], unit, { dryLaytime });
    assert.equal(excluded.activities[0].ltNoCounts, true);
    assert.equal(excluded.actualLaytime, '0.0000');
  }
  const zero = calculateLaytimeForSave(fields, [{ ...activities[0], ltPartial: '0' }], [], 'hours');
  assert.equal(zero.actualLaytime, '0.0000');
  assert.equal(zero.activities[0].ltPartial, '0');
  // A deduction larger than the excess earns despatch: 74 − 4 = 70 h used, 2 h under the 72 h allowed.
  const crossover = calculateLaytimeForSave({ ...fields, despatchRate: '12000' }, [{ ...activities[0], duration: '74' }], deductions, 'hours');
  assert.equal(crossover.actualLaytime, '70.0000');
  assert.equal(crossover.timeToDemurrage, '00.00');
  assert.equal(crossover.timeToDespatch, '2.0000');
  assert.equal(crossover.ttlDespatch, '1000.00');
  assert.throws(() => calculateLaytimeForSave(fields, [{ ...activities[0], duration: '3' }], deductions, 'hours'),
    /Deductions exceed the time that counts as laytime/);
  assert.equal(verifyRowDurations([{ activity: 'Bad duration', duration: '-1' }], 'Activity').ok, false);
  assert.equal(validateTankerLaytimePayload(basePayload({
    activities: [{ activity: 'Conflicting flags', ltCounts: true, ltNoCounts: true }],
  })).ok, false);
});

function basePayload(overrides = {}) {
  return {
    norTendered: '01-01-2026 08:00',
    loadCommenced: '01-01-2026 12:00',
    loadCompleted: '02-01-2026 18:00',
    loadedRate: '',
    stowageQty: '',
    vesselArrived: '',
    vesselSailed: '',
    loadedQty: '5000',
    laytimeAllowed: '12',
    demurrageRate: '20000',
    despatchRate: '',
    activities: [],
    deductions: [],
    approvers: ['9'],
    submitId: 0,
    ...overrides,
  };
}

it('validates Dry required timing, cargo rate, and detention on the save path', () => {
  const dry = { dryLaytime: true };
  const payload = basePayload({
    stowageQty: '5000',
    vesselArrived: '01-01-2026 06:00',
    vesselSailed: '03-01-2026 09:00',
    loadedRate: '5000',
  });
  assert.equal(validateTankerLaytimePayload(payload, dry).ok, true);
  assert.equal(validateTankerLaytimePayload({ ...payload, loadedRate: '0' }, dry).field, 'loadedRate');
  assert.equal(validateTankerLaytimePayload({ ...payload, loadedRate: '', detention: '1' }, dry).ok, true);
  assert.equal(validateTankerLaytimePayload({ ...payload, vesselSailed: payload.norTendered, vesselArrived: payload.loadCompleted }, dry).field, 'vesselSailed');
});

it('rejects conflicting modes and saves either the checkbox result or a later recalculation', () => {
  const conflict = validateTankerLaytimePayload(basePayload({ detention: '1', reversible: '1' }));
  assert.equal(conflict.ok, false);
  assert.match(conflict.message, /both Detention and Reversible/i);

  const dryDetention = calculateLaytimeForSave({
    loadedQty: '3000', loadedRate: '1000', laytimeAllowed: '3', demurrageRate: '1200', despatchRate: '600', detention: '1',
  }, [{ activity: 'Loading', duration: '48', ltCounts: true, ltPartial: '100' }], [], 'days', { dryLaytime: true, legacyDetentionTogglePending: true });
  assert.equal(dryDetention.actualLaytime, '2.0000');
  assert.equal(dryDetention.ttlDemurrage, '2400.00');
  assert.equal(dryDetention.despatchRate, '0');
  assert.equal(dryDetention.ttlDespatch, '0.00');
  assert.equal(dryDetention.timeToDespatch, '1.0000');

  const fields = { loadedQty: '3000', loadedRate: '1000', laytimeAllowed: '72', demurrageRate: '1200', detention: 1 };
  const act = [{ activity: 'Loading', duration: '48', ltCounts: true, ltPartial: '100' }];
  const deductions = [{ activity: 'Weather', duration: '8', ltPartial: '50' }];
  const dry = calculateLaytimeForSave(fields, act, deductions, 'days', { dryLaytime: true });
  // Dry Detention keeps actual time gross.
  assert.equal(dry.actualLaytime, '2.0000');
  assert.equal(dry.ttlDemurrage, '0.00');
  // Dry deductions reduce time used, so one larger than the excess earns despatch (2.5 − 1 = 1.5 of 2 days).
  const dryCrossover = calculateLaytimeForSave({ loadedQty: '2000', loadedRate: '1000', demurrageRate: '1200', despatchRate: '600' },
    [{ activity: 'Loading', duration: '60', ltCounts: true, ltPartial: '100' }],
    [{ activity: 'Weather', duration: '24', ltPartial: '100' }], 'days', { dryLaytime: true });
  assert.equal(dryCrossover.actualLaytime, '1.5000');
  assert.equal(dryCrossover.timeToDemurrage, '00.00');
  assert.equal(dryCrossover.ttlDemurrage, '0.00');
  assert.equal(dryCrossover.timeToDespatch, '0.5000');
  assert.equal(dryCrossover.ttlDespatch, '300.00');
  // Tanker Detention: (48 h counted − 4 h weighted deduction) ÷ 24 × $1,200/day.
  const tanker = calculateLaytimeForSave(fields, act, deductions, 'hours');
  assert.equal(tanker.actualLaytime, '48.0000');
  assert.equal(tanker.timeToDemurrage, '44.0000');
  assert.equal(tanker.ttlDemurrage, '2200.00');
  // The Bainbridge checkbox amount (48 h × $1,200 = $57,600) is a Legacy defect and is not saved.
  const toggled = calculateLaytimeForSave({ ...fields, ttlDemurrage: '1' }, act, deductions, 'hours',
    { legacyDetentionTogglePending: true });
  assert.equal(toggled.ttlDemurrage, '2200.00');
  // The predecessor's saved 30 h is already net of its deductions: 48 + 30 − 4 = 74 h.
  const pooled = calculateLaytimeForSave(fields, act, deductions, 'hours',
    { laytimeAllowedExtra: '72', actualLaytimeExtra: '30' });
  assert.equal(pooled.actualLaytime, '78.0000');
  assert.equal(pooled.timeToDemurrage, '74.0000');
  assert.equal(pooled.ttlDemurrage, '3700.00');
  assert.throws(() => calculateLaytimeForSave({ ...fields, ttlDespatchManual: '600.00' }, act, [], 'days',
    { dryLaytime: true }), /manual despatch/);
  assert.throws(
    () => calculateLaytimeForSave({ detention: '1', reversible: '1', laytimeAllowed: '1' }, [], [], 'hours'),
    { status: 422 },
  );
});

it('settles Tanker from the entered allowance and the receiving port deductions', () => {
  const options = { laytimeAllowedExtra: '72', actualLaytimeExtra: '48' };
  const fields = { laytimeAllowed: '24', demurrageRate: '600', despatchRate: '600', firstCargoCall: false };
  const activities = [{ activity: 'Discharge', duration: '30', ltCounts: true }];
  const calculate = (allowance, deductions = []) =>
    calculateLaytimeForSave({ ...fields, laytimeAllowed: allowance }, activities, deductions, 'hours', options);
  const edited = calculate('24');
  assert.equal(edited.laytimeAllowed, '24');
  assert.equal(edited.actualLaytime, '78.0000');
  assert.equal(edited.timeToDemurrage, '54.0000');
  assert.equal(edited.ttlDemurrage, '1350.00');
  assert.equal(edited.activities[0].cumulative, '-6.0000');
  assert.equal(calculate('72').ttlDemurrage, '150.00');
  assert.equal(calculate('96').ttlDespatch, '450.00');
  const weather = calculate('24', [{ activity: 'Weather', duration: '4', ltPartial: '50' }]);
  assert.equal(weather.actualLaytime, '76.0000');
  assert.equal(weather.timeToDemurrage, '52.0000');
  // Despatch side: 96 h allowed − (78 − 2) h used = 20 h.
  assert.equal(calculate('96', [{ activity: 'Weather', duration: '4', ltPartial: '50' }]).timeToDespatch, '20.0000');
  assert.throws(() => calculate(''), /hours allowed for this port/);
});

it('pools Dry reversible carry into saved actual and allowance totals', () => {
  // A 72h/48h (3d/2d) reversible → B 24h/30h (1d/1.25d) pools to 96h/78h → 18h spare.
  const portB = calculateLaytimeForSave({
    loadedQty: '1000', loadedRate: '1000', laytimeAllowed: '999', demurrageRate: '1200', despatchRate: '600',
  }, [{ activity: 'Disc', duration: '30', ltCounts: true, ltPartial: '100' }], [], 'days', {
    dryLaytime: true,
    actualLaytimeExtra: '2.0000', laytimeAllowedExtra: '3.0000',
  });
  assert.equal(portB.laytimeAllowed, '4.0000');
  assert.equal(portB.actualLaytime, '3.2500');
  assert.equal(portB.timeToDespatch, '0.7500');
  assert.equal(portB.ttlDespatch, '450.00');
  assert.equal(portB.activities[0].cumulative, '2.7500');
});

describe('backend tanker validation', () => {
  it('allows Tanker save without loadedRate / hidden Dry fields', () => {
    const result = validateTankerLaytimePayload(basePayload());
    assert.equal(result.ok, true);
  });

  it('rejects missing tanker-visible operational fields with clear message', () => {
    const result = validateTankerLaytimePayload(basePayload({ loadCompleted: '' }));
    assert.equal(result.ok, false);
    assert.match(result.message, /CARGO COMPLETED/i);
  });

  it('rejects invalid LT partial %', () => {
    assert.equal(isValidLtPartialPercent('150'), false);
    const result = validateTankerLaytimePayload(basePayload({
      deductions: [{ activity: 'Rain', start: '01-01-2026 08:00', end: '01-01-2026 10:00', ltPartial: '150', duration: '2.0000', notes: '' }],
    }));
    assert.equal(result.ok, false);
    assert.match(result.message, /LT Partial %/);
  });

  it('verifies duration matches start/finish when both set', () => {
    const ok = verifyRowDurations([
      { activity: 'A', start: '01-01-2026 08:00', end: '01-01-2026 10:00', duration: '2.0000', notes: '' },
    ], 'Activity');
    assert.equal(ok.ok, true);

    const bad = verifyRowDurations([
      { activity: 'A', start: '01-01-2026 08:00', end: '01-01-2026 10:00', duration: '9', notes: '' },
    ], 'Activity');
    assert.equal(bad.ok, false);
  });

  it('requires approvers for submitId=1', () => {
    const result = validateTankerLaytimePayload(basePayload({ submitId: 1, approvers: [] }));
    assert.equal(result.ok, false);
    assert.equal(result.field, 'approvers');
  });

  it('rejects commas, hex, negatives, bad calendars and hour 25', () => {
    assert.equal(parseStrictDecimal('1,000').ok, false);
    assert.equal(parseStrictDecimal('0x10').ok, false);
    assert.equal(isBlankOrFiniteNumber('-1'), false);
    assert.equal(parseDmyDateTimeMs('31-02-2026'), null);
    assert.equal(parseDmyDateTimeMs('01-11-2026 25:00'), null);
    assert.equal(parseDmyDateTimeMs('01-11-2026 10:00x'), null);
    assert.equal(validateDateRangeOrder('01-11-2026 00:00', '').ok, false);
    const junkRate = validateTankerLaytimePayload(basePayload({ demurrageRate: '1,000' }));
    assert.equal(junkRate.ok, false);
    const badCal = validateTankerLaytimePayload(basePayload({ norTendered: '31-02-2026 08:00' }));
    assert.equal(badCal.ok, false);
  });

  it('allows blank optional NOR Accepted / Laytime Starts; rejects malformed when supplied', () => {
    assert.equal(validateTankerLaytimePayload(basePayload({ norAccepted: '', startCounting: '' })).ok, true);
    const badNor = validateTankerLaytimePayload(basePayload({ norAccepted: '31-02-2026 08:00' }));
    assert.equal(badNor.ok, false);
    assert.equal(badNor.field, 'norAccepted');
    const badStart = validateTankerLaytimePayload(basePayload({ startCounting: '01-11-2026 25:00' }));
    assert.equal(badStart.ok, false);
    assert.equal(badStart.field, 'startCounting');
  });

  it('allows blank duration when dates are present; rejects mismatched supplied duration', () => {
    const blankDur = verifyRowDurations([
      { activity: 'A', start: '01-11-2026 00:00', end: '01-11-2026 12:00', duration: '', notes: '' },
    ], 'Activity');
    assert.equal(blankDur.ok, true);
    const mismatch = verifyRowDurations([
      { activity: 'A', start: '01-11-2026 00:00', end: '01-11-2026 12:00', duration: '10.0000', notes: '' },
    ], 'Activity');
    assert.equal(mismatch.ok, false);
  });

  it('durationForPersist derives 12h for 00:00–12:00 even when client duration blank/stale', () => {
    assert.equal(durationForPersist({
      start: '01-11-2026 00:00', end: '01-11-2026 12:00', duration: '',
    }), '12.0000');
    assert.equal(durationForPersist({
      start: '01-11-2026 00:00', end: '01-11-2026 12:00', duration: '10.0000',
    }), '12.0000');
    assert.equal(durationForPersist({
      start: '', end: '', duration: '3.5',
    }), '3.5');
  });
});

describe('named entity dates', () => {
  it('rejects malformed All Clear / Laytime Ends / DEMM Starts on payload', () => {
    assert.equal(validateNamedEntityDates([{ name: 'All Clear', value: '' }]).ok, true);
    assert.equal(validateNamedEntityDates([{ name: 'All Clear', value: '31-02-2026 08:00' }]).ok, false);
    const bad = validateTankerLaytimePayload(basePayload({
      entityRows: [{ name: 'DEMM Starts', value: '01-11-2026 25:00' }],
    }));
    assert.equal(bad.ok, false);
    assert.equal(bad.field, 'demmStarts');
  });

  it('rejects duplicate alias with junk even when first row is valid', () => {
    const bad = validateNamedEntityDates([
      { name: 'All Clear', value: '01-11-2026 08:00' },
      { name: 'allclear', value: '01-11-2026 08:00 junk' },
    ]);
    assert.equal(bad.ok, false);
    assert.equal(bad.field, 'allClear');
  });

  it('rejects conflicting valid duplicate aliases', () => {
    const bad = validateNamedEntityDates([
      { name: 'All Clear', value: '01-11-2026 08:00' },
      { name: 'allclear', value: '02-11-2026 08:00' },
    ]);
    assert.equal(bad.ok, false);
    assert.match(bad.message, /conflicting/i);
  });

  it('compares canonical timestamps and treats a blank alias as a conflict', () => {
    const aliases = [
      { name: 'All Clear', value: '01-09-2026 08:00' },
      { name: 'allclear', value: '1-9-2026 8:0' },
    ];
    assert.equal(validateNamedEntityDates(aliases).ok, true);
    aliases[1].value = '';
    assert.equal(validateNamedEntityDates(aliases).ok, false);
  });

  it('fills missing named fields from SOF without dropping Surveyor; blank wins', () => {
    const filled = mergeTankerEntityRows(
      [{ name: 'Surveyor', value: 'SGS' }],
      [
        { name: 'All clear', value: '01-09-2026 10:00' },
        { name: 'Laytime Ends', value: '05-09-2026 12:00' },
      ],
    );
    assert.deepEqual(filled, [
      { name: 'Surveyor', value: 'SGS' },
      { name: 'All Clear', value: '01-09-2026 10:00' },
      { name: 'Laytime Ends', value: '05-09-2026 12:00' },
    ]);

    const blankWins = mergeTankerEntityRows(
      [{ name: 'All Clear', value: '' }],
      [{ name: 'All Clear', value: '01-09-2026 10:00' }],
    );
    assert.deepEqual(blankWins, [{ name: 'All Clear', value: '' }]);
  });

  it('fresh/empty-saved keeps all SOF points and only adds missing named from slave3', () => {
    const points = [
      { name: 'Pilot on board', value: '01-09-2026 06:00' },
      { name: 'All fast', value: '01-09-2026 07:00' },
    ];
    const slave3 = [
      { name: 'All Clear', value: '01-09-2026 08:00' },
      { name: 'Surveyor', value: 'SGS' },
    ];
    const fresh = mergeTankerEntityRows(null, points, slave3);
    assert.equal(fresh.some((r) => r.name === 'Pilot on board'), true);
    assert.equal(fresh.some((r) => r.name === 'All fast'), true);
    assert.equal(fresh.find((r) => r.name === 'All Clear').value, '01-09-2026 08:00');
    assert.equal(fresh.some((r) => r.name === 'Surveyor'), false);

    const emptySaved = mergeTankerEntityRows([], points, slave3);
    assert.equal(emptySaved.some((r) => r.name === 'Pilot on board'), true);

    const saved = mergeTankerEntityRows(
      [{ name: 'Surveyor', value: 'SGS' }, { name: 'All Clear', value: '' }],
      points,
      slave3,
    );
    assert.equal(saved.find((r) => r.name === 'Surveyor').value, 'SGS');
    assert.equal(saved.find((r) => r.name === 'All Clear').value, '');
  });
});

describe('ordinary nomination letter pick', () => {
  it('skips OPA via LP_DP and non-nomination kinds; picks nomination', () => {
    assert.equal(isOpaAgencyLetter({ PORT: 'LP', LP_DP: 'Yes' }, { hasLpDp: true }), true);
    assert.equal(isOpaAgencyLetter({ PORT: 'LP', LP_DP: 'No', KIND_ATTN_TO: 'nomination' }, { hasLpDp: true }), false);

    const picked = pickOrdinaryNominationLetter([
      { KIND_ATTN_TO: 'pda', PORT: 'LP', LP_DP: 'No', VENDORID: 'V1', vendorName: 'PDA Co' },
      { KIND_ATTN_TO: 'nomination', PORT: 'LP', LP_DP: 'Yes', VENDORID: 'V2', vendorName: 'OPA Co' },
      { KIND_ATTN_TO: 'nomination', PORT: 'LP', LP_DP: 'No', VENDORID: 'V3', vendorName: 'Nom Co' },
      { KIND_ATTN_TO: 'voyage', PORT: 'LP', LP_DP: 'No', VENDORID: 'V4', vendorName: 'Voy Co' },
    ], { hasLpDp: true });
    assert.equal(picked?.vendorName, 'Nom Co');

    assert.equal(pickOrdinaryNominationLetter([
      { KIND_ATTN_TO: 'pda', PORT: 'LP', vendorName: 'PDA' },
    ], { hasLpDp: false }), null);
  });
});

it('saves only the deduction hours before laytime expires (once on demurrage)', () => {
  const activities = [{ activity: 'Loading', start: '01-06-2026 00:00', end: '05-06-2026 04:00', duration: '100.0000', ltCounts: true, ltPartial: '100' }];
  const deductions = [
    { activity: 'Rain early', start: '02-06-2026 00:00', end: '02-06-2026 04:00', duration: '4.0000', ltPartial: '100' },
    { activity: 'Rain late', start: '04-06-2026 06:00', end: '04-06-2026 10:00', duration: '4.0000', ltPartial: '100' },
  ];
  const result = calculateLaytimeForSave({ laytimeAllowed: '72', demurrageRate: '24000' }, activities, deductions, 'hours');
  // Early rain delays expiry to 04-06 04:00; late rain starts after it and is on demurrage.
  assert.deepEqual(result.deductions.map((row) => row.cumulative), ['4.0000', '0.0000']);
  assert.equal(result.actualLaytime, '96.0000');
  assert.equal(result.timeToDemurrage, '24.0000');
  assert.equal(result.ttlDemurrage, '24000.00');
});
