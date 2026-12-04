import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  durationFromStrictDates,
  hoursBetweenStrict,
  isBlankOrFiniteNumber,
  isValidLtPartialPercent,
  parseStrictDecimal,
  parseStrictDisplayDateTime,
  manualOverrideSavePlan,
  finalAmountError,
  effectiveFinalAmount,
  FINAL_AMOUNT_ZERO_MESSAGE,
  FINAL_AMOUNT_DIFF_MESSAGE,
  recomputeTankerPortDraft,
  tankerCalcInputsValid,
  validateDateRangeOrder,
  validateNamedEntityDates,
  validateTankerLaytimeDraft,
} from './laytimeTankerValidation.js';
import { formatMoneyDisplay } from './laytimeTankerHelpers.js';

function baseDraft(overrides = {}) {
  return {
    norTendered: '01-01-2026 08:00',
    loadCommenced: '01-01-2026 12:00',
    loadCompleted: '02-01-2026 18:00',
    stowageQty: '',
    vesselArrived: '',
    vesselSailed: '',
    loadedRate: '',
    loadedQty: '1000',
    laytimeAllowed: '72',
    demurrageRate: '24000',
    despatchRate: '12000',
    activities: [],
    deductions: [],
    approvers: ['1'],
    firstCargoCall: true,
    ...overrides,
  };
}

it('deducts Tanker deductions once from time used, on both the demurrage and despatch side', () => {
  const draft = baseDraft({
    demurrageRate: '20000', despatchRate: '10000',
    activities: [{
      activity: 'Counting', start: '01-06-2026 00:00', end: '05-06-2026 04:00',
      ltCounts: true, ltPartial: '100',
    }],
    deductions: [{
      activity: 'Deduction', start: '02-06-2026 00:00', end: '02-06-2026 04:00',
      ltPartial: '100',
    }],
  });
  // 100 h counted − 4 h deduction = 96 h used, 24 h over the 72 h allowed.
  const demurrage = recomputeTankerPortDraft(draft);
  assert.equal(demurrage.actualLaytime, '96.0000');
  assert.equal(demurrage.timeToDemurrage, '24.0000');
  assert.equal(demurrage.ttlDemurrage, '20000.00');

  const despatch = recomputeTankerPortDraft({
    ...draft,
    activities: [{ ...draft.activities[0], end: '03-06-2026 12:00' }],
  });
  // 60 h counted − 4 h deduction = 56 h used, 16 h under the 72 h allowed.
  assert.equal(despatch.actualLaytime, '56.0000');
  assert.equal(despatch.timeToDespatch, '16.0000');
  assert.equal(despatch.ttlDespatch, '6666.67');

  const excess = recomputeTankerPortDraft({
    ...draft,
    activities: [{ ...draft.activities[0], end: '01-06-2026 02:00' }],
  });
  assert.equal(excess.calcUnavailable, true);
  assert.match(excess.calcError, /Deductions exceed the time that counts as laytime/);
});

it('prices Tanker despatch in days when no time counts, not as Legacy hours × daily rate', () => {
  const waiting = (start, end) => ({ activity: 'Waiting', start, end, ltCounts: false, ltNoCounts: true, ltPartial: '' });
  const result = recomputeTankerPortDraft(baseDraft({
    laytimeAllowed: '72',
    despatchRate: '2400',
    activities: [waiting('01-12-2026 00:00', '02-12-2026 00:00'), waiting('02-12-2026 00:00', '03-12-2026 00:00')],
  }));
  assert.equal(result.calcError, '');
  assert.equal(result.actualLaytime, '0.0000');
  assert.equal(result.timeToDespatch, '72.0000');
  assert.equal(result.ttlDespatch, '7200.00');
});

describe('tanker mandatory gate', () => {
  it('does not require hidden Dry fields or loadedRate', () => {
    const result = validateTankerLaytimeDraft(baseDraft({
      stowageQty: '',
      vesselArrived: '',
      vesselSailed: '',
      loadedRate: '',
    }));
    assert.equal(result.ok, true);
  });

  it('requires norTendered / cargo commenced / completed', () => {
    const missing = validateTankerLaytimeDraft(baseDraft({ norTendered: '' }));
    assert.equal(missing.ok, false);
    assert.equal(missing.field, 'norTendered');
  });

  it('requires approvers only for submitId=1', () => {
    const saveOk = validateTankerLaytimeDraft(baseDraft({ approvers: [] }), { submitId: 0 });
    assert.equal(saveOk.ok, true);
    const submitBad = validateTankerLaytimeDraft(baseDraft({ approvers: [] }), { submitId: 1 });
    assert.equal(submitBad.ok, false);
    assert.equal(submitBad.field, 'approvers');
  });

  it('allows blank named entity dates; rejects malformed on save', () => {
    assert.equal(validateNamedEntityDates([{ name: 'All Clear', value: '' }]).ok, true);
    assert.equal(validateNamedEntityDates([{ name: 'All Clear', value: '31-02-2026 08:00' }]).ok, false);
    const bad = validateTankerLaytimeDraft(baseDraft({
      entityRows: [{ name: 'Laytime Ends', value: '01-11-2026 25:00' }],
    }));
    assert.equal(bad.ok, false);
    assert.equal(bad.field, 'laytimeEnds');
  });

  it('rejects duplicate alias junk and conflicting valid values', () => {
    assert.equal(validateNamedEntityDates([
      { name: 'All Clear', value: '01-11-2026 08:00' },
      { name: 'allclear', value: '01-11-2026 08:00 junk' },
    ]).ok, false);
    assert.equal(validateNamedEntityDates([
      { name: 'All Clear', value: '01-11-2026 08:00' },
      { name: 'allclear', value: '02-11-2026 08:00' },
    ]).ok, false);
    assert.equal(validateNamedEntityDates([
      { name: 'All Clear', value: '01-11-2026 08:00' },
      { name: 'allclear', value: '1-11-2026 8:0' },
    ]).ok, true);
    assert.equal(validateNamedEntityDates([
      { name: 'All Clear', value: '01-11-2026 08:00' },
      { name: 'allclear', value: '' },
    ]).ok, false);
  });
});

describe('strict decimal parsing', () => {
  it('rejects commas, hex, trailing junk, negatives for rates', () => {
    assert.equal(parseStrictDecimal('1,000').ok, false);
    assert.equal(parseStrictDecimal('0x10').ok, false);
    assert.equal(parseStrictDecimal('10abc').ok, false);
    assert.equal(parseStrictDecimal('12.5').ok, true);
    assert.equal(parseStrictDecimal('12.5').value, 12.5);
    assert.equal(isBlankOrFiniteNumber('-5'), false);
    assert.equal(isBlankOrFiniteNumber('0'), true);
    assert.equal(isBlankOrFiniteNumber(''), true);
    assert.equal(isValidLtPartialPercent('150'), false);
    assert.equal(isValidLtPartialPercent('1,0'), false);
    assert.equal(isValidLtPartialPercent('50'), true);
  });
});

describe('strict date parsing', () => {
  it('rejects calendar rollover, hour 25, trailing junk, incomplete ranges', () => {
    assert.equal(parseStrictDisplayDateTime('31-02-2026'), null);
    assert.equal(parseStrictDisplayDateTime('01-11-2026 25:00'), null);
    assert.equal(parseStrictDisplayDateTime('01-11-2026 10:00junk'), null);
    assert.equal(parseStrictDisplayDateTime('01-11-2026 10:00')?.getUTCHours(), 10);
    assert.equal(validateDateRangeOrder('01-11-2026 00:00', '').ok, false);
    assert.equal(validateDateRangeOrder('', '01-11-2026 00:00').ok, false);
    assert.equal(validateDateRangeOrder('02-11-2026 00:00', '01-11-2026 00:00').ok, false);
    assert.equal(validateDateRangeOrder('01-11-2026 00:00', '01-11-2026 10:00').ok, true);
  });
});

describe('centralized tanker recompute — unavailable when invalid', () => {
  it('marks calculations unavailable for invalid LT % (no fake $0 financials)', () => {
    const draft = baseDraft({
      activities: [{
        activity: 'A',
        start: '01-11-2026 00:00',
        end: '01-11-2026 10:00',
        duration: '10.0000',
        ltCounts: true,
        ltNoCounts: false,
        ltPartial: '150',
        notes: '',
      }],
      deductions: [{
        activity: 'D',
        start: '01-11-2026 00:00',
        end: '01-11-2026 01:00',
        duration: '1.0000',
        ltPartial: '100',
        notes: '',
      }],
    });
    assert.equal(tankerCalcInputsValid(draft).ok, false);
    const next = recomputeTankerPortDraft(draft, 'hours');
    assert.equal(next.calcUnavailable, true);
    assert.equal(next.activities[0].ltPartial, '150');
    assert.equal(next.actualLaytime, '');
    assert.equal(next.ttlDemurrage, '');
    assert.equal(next.timeToDemurrage, '');
    // Duration still refreshes from strict dates
    assert.equal(next.activities[0].duration, '10.0000');
    assert.equal(next.activities[0].cumulative, '');
  });

  it('restores authoritative totals after correcting invalid A then editing valid B', () => {
    const invalid = baseDraft({
      activities: [{
        activity: 'A',
        start: '01-11-2026 00:00',
        end: '01-11-2026 12:00',
        duration: '12.0000',
        ltCounts: true,
        ltNoCounts: false,
        ltPartial: '150',
        notes: '',
      }],
    });
    const blocked = recomputeTankerPortDraft(invalid, 'hours');
    assert.equal(blocked.calcUnavailable, true);
    assert.equal(blocked.actualLaytime, '');

    const fixed = recomputeTankerPortDraft({
      ...invalid,
      activities: [{ ...invalid.activities[0], ltPartial: '100' }],
    }, 'hours');
    assert.equal(fixed.calcUnavailable, false);
    assert.equal(fixed.activities[0].duration, '12.0000');
    assert.equal(Number(fixed.actualLaytime), 12);

    const afterOtherEdit = recomputeTankerPortDraft({
      ...fixed,
      demurrageRate: '24000',
    }, 'hours');
    assert.equal(afterOtherEdit.calcUnavailable, false);
    assert.equal(Number(afterOtherEdit.actualLaytime), 12);
  });

  it('marks unavailable for invalid rates (no silent zero money)', () => {
    const draft = baseDraft({
      demurrageRate: 'nope',
      activities: [{
        activity: 'A',
        start: '01-11-2026 00:00',
        end: '01-11-2026 10:00',
        duration: '10.0000',
        ltCounts: true,
        ltNoCounts: false,
        ltPartial: '100',
        notes: '',
      }],
    });
    const next = recomputeTankerPortDraft(draft, 'hours');
    assert.equal(next.demurrageRate, 'nope');
    assert.equal(next.calcUnavailable, true);
    assert.equal(next.ttlDemurrage, '');
  });

  it('hoursBetweenStrict matches 00:00–12:00 → 12h', () => {
    assert.equal(hoursBetweenStrict('01-11-2026 00:00', '01-11-2026 12:00'), 12);
  });

  it('clears stale/negative duration when dates missing, unparseable, or reversed', () => {
    assert.equal(durationFromStrictDates({
      start: '', end: '', duration: '10.0000',
    }), '');
    assert.equal(durationFromStrictDates({
      start: '01-11-2026 00:00', end: '31-02-2026 12:00', duration: '10.0000',
    }), '');
    assert.equal(durationFromStrictDates({
      start: '01-11-2026 12:00', end: '01-11-2026 00:00', duration: '12.0000',
    }), '');
    assert.equal(durationFromStrictDates({
      start: '01-11-2026 00:00', end: '01-11-2026 12:00', duration: '10.0000',
    }), '12.0000');
  });
});

describe('lt partial % and rates', () => {
  it('flags bad activity partial on draft validate', () => {
    const result = validateTankerLaytimeDraft(baseDraft({
      activities: [{ activity: 'A', start: '', end: '', notes: '', ltPartial: '120' }],
    }));
    assert.equal(result.ok, false);
    assert.match(result.message, /LT Partial %/);
  });

  it('ignores LT partial on fully empty placeholder rows', () => {
    const result = validateTankerLaytimeDraft(baseDraft({
      activities: [{ activity: '', start: '', end: '', notes: '', ltPartial: '999' }],
    }));
    assert.equal(result.ok, true);
  });
});

it('formats calculated demurrage to two decimals', () => {
  assert.equal(formatMoneyDisplay(2666.7), '2,666.70');
  assert.equal(formatMoneyDisplay(0.75), '0.75');
  assert.equal(formatMoneyDisplay(0), '0.00');
});

it('settles Tanker Detention on counted hours in days and preserves stored mode conflicts', () => {
  const conflict = validateTankerLaytimeDraft(baseDraft({ detention: true, reversible: true }));
  assert.equal(conflict.ok, false);
  assert.match(conflict.message, /both Detention and Reversible/i);

  const detention = recomputeTankerPortDraft(baseDraft({
    detention: true,
    actualLaytime: '48.0000', ttlDemurrage: '789.00',
    laytimeAllowed: '72',
    demurrageRate: '1200',
    despatchRate: '600',
    activities: [{
      activity: 'Loading', start: '01-01-2026 00:00', end: '03-01-2026 00:00',
      ltCounts: true, ltPartial: '100',
    }],
  }));
  assert.equal(detention.actualLaytime, '48.0000');
  assert.equal(detention.timeToDemurrage, '48.0000');
  assert.equal(detention.ttlDemurrage, '2400.00');
  assert.equal(detention.calcError, '');
  assert.equal(detention.historicalFinancials, false);
  const historical = recomputeTankerPortDraft(baseDraft({ detention: true, reversible: true,
    demurrageRate: 'malformed', norTendered: 'bad date', actualLaytime: '48.0000', ttlDemurrage: '900.00' }));
  assert.equal(historical.ttlDemurrage, '900.00');
  assert.equal(historical.actualLaytime, '48.0000');
  assert.match(historical.calcError, /both Detention and Reversible/i);
});

it('validates Save for a reloaded row with dates and a stored duration', () => {
  const activity = {
    activity: 'Loading',
    start: '01-01-2026 00:00',
    end: '03-01-2026 00:00',
    duration: '48.0000',
    ltCounts: true,
    ltPartial: '100',
  };
  assert.equal(validateTankerLaytimeDraft(baseDraft({ activities: [activity] })).ok, true);
  assert.equal(validateTankerLaytimeDraft(baseDraft({ activities: [{ ...activity, duration: '49.0000' }] })).ok, false);
});

it('labels a closed mode conflict as historical and keeps the full saved figures', () => {
  for (const [rateUnit, dryLaytime] of [['hours', false], ['days', true]]) {
    const closed = baseDraft({
      detention: true, reversible: true, norTendered: 'legacy date',
      actualLaytime: '9', ttlDemurrage: '1200', ttlDespatch: '50',
      ttlDemurrageManual: '1150', ttlDespatchManual: '45',
    });
    const view = recomputeTankerPortDraft(closed, rateUnit, { dryLaytime, locked: true });
    assert.deepEqual(view, { ...closed, historicalFinancials: true, calcUnavailable: true,
      calcError: 'This closed port has both Detention and Reversible on.' });
    const standard = { ...closed, detention: false, reversible: false };
    assert.equal(recomputeTankerPortDraft(standard, rateUnit, { dryLaytime, locked: true }), standard);
  }
});

it('shows the legacy Tanker settlement for the prefilled, edited and despatch allowances', () => {
  const portB = baseDraft({
    firstCargoCall: false,
    laytimeAllowedExtra: '72',
    actualLaytimeExtra: '48',
    demurrageRate: '600',
    despatchRate: '600',
    activities: [{
      activity: 'Loading', start: '01-01-2026 00:00', end: '02-01-2026 06:00',
      ltCounts: true, ltPartial: '100',
    }],
  });
  const prefilled = recomputeTankerPortDraft({ ...portB, laytimeAllowed: '72' });
  assert.equal(prefilled.laytimeAllowed, '72');
  assert.equal(prefilled.actualLaytime, '78.0000');
  assert.equal(prefilled.timeToDemurrage, '6.0000');
  assert.equal(prefilled.ttlDemurrage, '150.00');
  const edited = recomputeTankerPortDraft({ ...prefilled, laytimeAllowed: '24' });
  assert.equal(edited.laytimeAllowed, '24');
  assert.equal(edited.actualLaytime, '78.0000');
  assert.equal(edited.timeToDemurrage, '54.0000');
  assert.equal(edited.ttlDemurrage, '1350.00');
  assert.equal(edited.ttlDespatch, '0.00');
  assert.equal(edited.activities[0].cumulative, '-6.0000');
  const despatch = recomputeTankerPortDraft({ ...edited, laytimeAllowed: '96' });
  assert.equal(despatch.timeToDespatch, '18.0000');
  assert.equal(despatch.ttlDespatch, '450.00');
  assert.equal(despatch.ttlDemurrage, '0.00');
});

it('settles Tanker Detention on counted hours less this port deductions, ignoring allowance', () => {
  const plain = recomputeTankerPortDraft(baseDraft({
    detention: true,
    laytimeAllowed: '',
    demurrageRate: '1200',
    despatchRate: '600',
    activities: [{
      activity: 'Loading', start: '01-01-2026 00:00', end: '03-01-2026 00:00',
      ltCounts: true, ltPartial: '100',
    }],
  }));
  assert.equal(plain.timeToDemurrage, '48.0000');
  assert.equal(plain.detentionDeductionTime, '0.0000');
  assert.equal(plain.ttlDemurrage, '2400.00');
  assert.equal(plain.timeToDespatch, '00.00');
  assert.equal(plain.ttlDespatch, '0.00');

  const deducted = recomputeTankerPortDraft({
    ...plain,
    deductions: [{
      activity: 'Rain', start: '01-01-2026 00:00', end: '01-01-2026 04:00',
      ltPartial: '50',
    }],
  });
  assert.equal(deducted.actualLaytime, '48.0000');
  assert.equal(deducted.timeToDemurrage, '46.0000');
  assert.equal(deducted.detentionDeductionTime, '2.0000');
  assert.equal(deducted.ttlDemurrage, '2300.00');

  const allowanceChanged = recomputeTankerPortDraft({ ...deducted, laytimeAllowed: '10' });
  assert.equal(allowanceChanged.ttlDemurrage, '2300.00');

  const receiving = recomputeTankerPortDraft(baseDraft({
    detention: true,
    firstCargoCall: false,
    laytimeAllowed: '24',
    laytimeAllowedExtra: '72',
    actualLaytimeExtra: '48',
    demurrageRate: '1200',
    activities: [{
      activity: 'Loading', start: '01-01-2026 00:00', end: '02-01-2026 06:00',
      ltCounts: true, ltPartial: '100',
    }],
    deductions: [{ activity: 'Weather', start: '01-01-2026 00:00', end: '01-01-2026 06:00', ltPartial: '100' }],
  }));
  // The predecessor's saved 48 h is already net of its own deductions: 30 + 48 − 6 = 72 h.
  assert.equal(receiving.actualLaytime, '78.0000');
  assert.equal(receiving.detentionDeductionTime, '6.0000');
  assert.equal(receiving.timeToDemurrage, '72.0000');
  assert.equal(receiving.ttlDemurrage, '3600.00');
  assert.equal(receiving.ttlDespatch, '0.00');
  assert.equal(recomputeTankerPortDraft({ ...receiving, detention: false }).detentionDeductionTime, undefined);
});

it('plans an explicit save confirmation for stored manual amounts', () => {
  assert.equal(manualOverrideSavePlan(baseDraft({ ttlDespatchManual: '0', ttlDemurrageManual: '' })), null);

  const stored = baseDraft({ detention: true, ttlDespatchManual: '45', ttlDemurrageManual: '1150', ttlDemurrage: '2400' });
  const blocked = manualOverrideSavePlan(stored);
  assert.match(blocked.message, /USD 45/);
  assert.doesNotMatch(blocked.message, /USD 1150/);
  assert.equal(blocked.clearsDespatch, true);
  assert.equal(blocked.draft.ttlDespatchManual, '');
  assert.equal(blocked.draft.ttlDemurrageManual, '1150');
  assert.equal(stored.ttlDespatchManual, '45');
  assert.equal(validateTankerLaytimeDraft(blocked.draft).ok, true);

  // A Final Demurrage the port uses is visible in the summary, so saving asks nothing extra.
  assert.equal(manualOverrideSavePlan(baseDraft({ ttlDemurrageManual: '1150', ttlDespatchManual: '0', ttlDemurrage: '1000.00' })), null);
});

it('checks Final Demurrage and Final Despatch the way Legacy MannualDemOrDes does', () => {
  assert.equal(finalAmountError('', '0.00'), '');
  assert.equal(finalAmountError('500', '0.00'), FINAL_AMOUNT_ZERO_MESSAGE);
  assert.equal(finalAmountError('500', ''), FINAL_AMOUNT_ZERO_MESSAGE);
  assert.equal(finalAmountError('7000', '7,500.00'), '');
  assert.equal(finalAmountError('6500', '7500.00'), '');
  assert.equal(finalAmountError('6499.99', '7500.00'), FINAL_AMOUNT_DIFF_MESSAGE);
  assert.equal(finalAmountError('33812.51', '32812.50'), FINAL_AMOUNT_DIFF_MESSAGE);
  assert.equal(effectiveFinalAmount('', '32812.50'), '32812.50');
  assert.equal(effectiveFinalAmount('0.00', '32812.50'), '32812.50');
  assert.equal(effectiveFinalAmount('32000', '32812.50'), '32000');
});

it('requires allowance hours on non-first Tanker ports before Save/Close', () => {
  const blocked = validateTankerLaytimeDraft(baseDraft({ firstCargoCall: false, laytimeAllowed: '' }));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.field, 'laytimeAllowed');
  assert.match(blocked.message, /hours allowed for this port/i);
  const closeBlocked = validateTankerLaytimeDraft(baseDraft({ firstCargoCall: false, laytimeAllowed: '' }), { submitId: 5 });
  assert.equal(closeBlocked.ok, false);
  const allowed = validateTankerLaytimeDraft(baseDraft({ firstCargoCall: false, laytimeAllowed: '24' }));
  assert.equal(allowed.ok, true);
  const firstBlank = validateTankerLaytimeDraft(baseDraft({ firstCargoCall: true, laytimeAllowed: '' }));
  assert.equal(firstBlank.ok, true);
  const detentionBlank = validateTankerLaytimeDraft(baseDraft({ firstCargoCall: false, laytimeAllowed: '', detention: true }));
  assert.equal(detentionBlank.ok, true);
});

it('Tanker once on demurrage: deductions after laytime expires, or after a reversible carry used it up, do not count', () => {
  const activity = { activity: 'Counting', start: '01-06-2026 00:00', end: '05-06-2026 04:00', ltCounts: true, ltPartial: '100' };
  const rain = (start, end) => [{ activity: 'Rain', start, end, ltPartial: '100' }];
  // 72 h allowed expires 04-06 00:00; 4 h of rain on 04-06 06:00 is on demurrage.
  const after = recomputeTankerPortDraft(baseDraft({ demurrageRate: '24000', activities: [activity], deductions: rain('04-06-2026 06:00', '04-06-2026 10:00') }));
  assert.equal(after.deductions[0].cumulative, '0.0000');
  assert.equal(after.deductionsOnDemurrageHours, '4.0000');
  assert.equal(after.actualLaytime, '100.0000');
  assert.equal(after.timeToDemurrage, '28.0000');
  assert.equal(after.ttlDemurrage, '28000.00');
  // A receiving port that arrives with 80 h already used of a 72 h pool is on demurrage throughout.
  const carried = recomputeTankerPortDraft(baseDraft({
    firstCargoCall: false, laytimeAllowed: '72', laytimeAllowedExtra: '72', actualLaytimeExtra: '80', demurrageRate: '24000',
    activities: [{ ...activity, end: '01-06-2026 10:00' }], deductions: rain('01-06-2026 02:00', '01-06-2026 04:00'),
  }));
  assert.equal(carried.deductions[0].cumulative, '0.0000');
  assert.equal(carried.actualLaytime, '90.0000');
  assert.equal(carried.timeToDemurrage, '18.0000');
  // Detention charges counted time less every deduction; there is no laytime to expire.
  const detention = recomputeTankerPortDraft(baseDraft({
    detention: true, laytimeAllowed: '', demurrageRate: '1200', activities: [activity],
    deductions: rain('04-06-2026 06:00', '04-06-2026 10:00'),
  }));
  assert.equal(detention.timeToDemurrage, '96.0000');
  assert.equal(detention.deductionsOnDemurrageHours, '0.0000');
});

it('clears the once-on-demurrage note when a later edit brings the deduction back inside laytime', () => {
  const draft = baseDraft({
    laytimeAllowed: '10', demurrageRate: '2400', despatchRate: '2400',
    activities: [{ activity: 'Counting', start: '01-06-2026 00:00', end: '01-06-2026 12:00', ltCounts: true, ltPartial: '100' }],
    deductions: [{ activity: 'Rain', start: '01-06-2026 11:00', end: '01-06-2026 12:00', ltPartial: '100' }],
  });
  const clipped = recomputeTankerPortDraft(draft);
  assert.equal(clipped.deductions[0].cumulative, '0.0000');
  assert.equal(clipped.deductionsOnDemurrageHours, '1.0000');
  // The editor feeds the previous result back in; raising the allowance to 20 h puts the rain inside laytime.
  const raised = recomputeTankerPortDraft({ ...clipped, laytimeAllowed: '20' });
  assert.equal(raised.deductions[0].cumulative, '1.0000');
  assert.equal(raised.deductions[0].onDemurrageHours, undefined);
  assert.equal(raised.deductionsOnDemurrageHours, '0.0000');
  assert.equal(raised.timeToDespatch, '9.0000');
  assert.equal(raised.ttlDespatch, '900.00');
});

it('says a stored manual amount on the other side of the settlement is not used', () => {
  const despatchPort = manualOverrideSavePlan(baseDraft({ ttlDemurrageManual: '200', ttlDemurrage: '0.00', ttlDespatch: '200.00' }));
  assert.match(despatchPort.message, /Final Demurrage is USD 200\. This port now settles despatch, so it is not used/);
  const demurragePort = manualOverrideSavePlan(baseDraft({ ttlDespatchManual: '45', ttlDemurrage: '300.00', ttlDespatch: '0.00' }));
  assert.match(demurragePort.message, /Final Despatch is USD 45\. This port now settles demurrage, so it is not used/);
  assert.equal(demurragePort.clearsDespatch, false);
});

it('takes the settled side from time in the save notice when the rate is zero', () => {
  const plan = manualOverrideSavePlan(baseDraft({
    timeToDespatch: '12.0000', timeToDemurrage: '00.00', ttlDespatch: '0.00', ttlDemurrage: '0.00',
    ttlDemurrageManual: '200', ttlDespatchManual: '75',
  }));
  assert.match(plan.message, /Final Demurrage is USD 200\. This port now settles despatch, so it is not used/);
  assert.doesNotMatch(plan.message, /Final Despatch/);
});

it('names the manual amount the invoice uses when the port has no settlement side', () => {
  const plan = manualOverrideSavePlan(baseDraft({
    timeToDespatch: '00.00', timeToDemurrage: '00.00', ttlDespatch: '0.00', ttlDemurrage: '0.00',
    ttlDemurrageManual: '200', ttlDespatchManual: '75',
  }));
  assert.match(plan.message, /Final Despatch is USD 75\. This port now settles demurrage, so it is not used/);
  assert.doesNotMatch(plan.message, /Final Demurrage/);
});
