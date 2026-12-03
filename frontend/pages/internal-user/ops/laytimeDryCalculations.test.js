import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLegacyDetentionToggle, calcDryLaytimeAllowed } from './laytimeCalculations.js';
import { recomputeTankerPortDraft } from './laytimeTankerValidation.js';
import { hoursDurationToDays } from './sofTankerHelpers.js';

const activity = {
  activity: 'Loading',
  start: '01-01-2026 00:00',
  end: '03-01-2026 00:00',
  ltCounts: true,
  ltPartial: '75',
};
const deduction = {
  activity: 'Weather',
  start: '01-01-2026 00:00',
  end: '01-01-2026 12:00',
  ltPartial: '50',
};

test('Dry rounds quantity divided by rate before adding turn hours and reversible days', () => {
  assert.equal(calcDryLaytimeAllowed({ loadedQty: '2', loadedRate: '3', turnTimeToAdd: '1' }), '0.7084');
  assert.equal(calcDryLaytimeAllowed({
    loadedQty: '12000', loadedRate: '12000', turnTimeToAdd: '6', laytimeAllowedExtra: '0.5',
  }), '1.7500');
  assert.equal(calcDryLaytimeAllowed({ loadedQty: '1000', loadedRate: '' }), '');
});

test('Dry deducts weighted deduction time from actual and keeps row durations in hours', () => {
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '1',
    actualLaytimeExtra: '0.125',
    demurrageRate: '20000',
    vesselArrived: '01-01-2026 00:00',
    vesselSailed: '03-01-2026 12:00',
    totalDaysAtPort: '2.25',
    activities: [activity, { ...activity, ltCounts: false }],
    deductions: [deduction],
  }, 'days', { dryLaytime: true });

  // Bainbridge derives Total Days at Port from Vessel Arrived and Vessel Sailed.
  assert.equal(result.totalDaysAtPort, '2.5000');
  assert.equal(result.activities[0].duration, '48.0000');
  assert.equal(hoursDurationToDays(result.activities[0].duration), '2.0000');
  assert.equal(result.activities[0].cumulative, '-0.5000');
  assert.equal(result.activities[1].cumulative, '0.00');
  assert.equal(result.deductions[0].cumulative, '6.0000');
  assert.equal(hoursDurationToDays(result.deductions[0].cumulative), '0.2500');
  // 1.5 counted + 0.125 carried − 0.25 deducted = 1.375 days used.
  assert.equal(result.actualLaytime, '1.3750');
  assert.equal(result.timeToDemurrage, '0.3750');
  assert.equal(result.ttlDemurrage, '7500.00');
});

test('Dry deductions increase despatch', () => {
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '2',
    despatchRate: '10000',
    activities: [activity],
    deductions: [deduction],
  }, 'days', { dryLaytime: true });

  // 1.5 counted − 0.25 deducted = 1.25 days used, 0.75 under the 2 days allowed.
  assert.equal(result.actualLaytime, '1.2500');
  assert.equal(result.timeToDespatch, '0.7500');
  assert.equal(result.ttlDespatch, '7500.00');
  assert.equal(result.timeToDemurrage, '00.00');
});

test('Dry keeps Legacy time and money at zero boundaries and distinguishes unknown allowance', () => {
  const calculate = (laytimeAllowed, activities) => recomputeTankerPortDraft({
    laytimeAllowed, activities, demurrageRate: '10000', despatchRate: '5000',
  }, 'days', { dryLaytime: true });
  const zeroAllowed = calculate('0', [activity]);
  const zeroCounted = calculate('1', [{ ...activity, ltPartial: '0' }]);
  assert.equal(zeroAllowed.actualLaytime, '1.5000');
  assert.equal(zeroAllowed.ttlDemurrage, '0.00');
  assert.equal(zeroCounted.actualLaytime, '0.0000');
  assert.equal(zeroCounted.ttlDespatch, '5000.00');
  for (const draft of [zeroAllowed, zeroCounted]) {
    assert.equal(draft.calcUnavailable, false);
    assert.equal(draft.timeToDemurrage, '00.00');
    assert.equal(draft.timeToDespatch, '00.00');
  }
  const excluded = calculate('1', [{ ...activity, ltCounts: false, ltNoCounts: true, ltPartial: '0' }]);
  assert.equal(excluded.calcUnavailable, false);
  assert.equal(excluded.actualLaytime, '0.0000');
  assert.equal(Number(excluded.timeToDespatch), 0);
  assert.equal(excluded.ttlDespatch, '5000.00');
  for (const rows of [[], [{ ltCounts: true, ltPartial: '100' }]]) {
    const empty = calculate('1', rows);
    assert.equal(Number(empty.timeToDespatch), 0);
    assert.equal(empty.ttlDespatch, '5000.00');
  }
  const unknown = calculate('', [activity]);
  assert.equal(unknown.financialUnknown, true);
  assert.equal(unknown.actualLaytime, '1.5000');
  assert.equal(unknown.ttlDemurrage, null);
});

test('Dry keeps historical duration-only activity and deduction rows in hours', () => {
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '0.5',
    activities: [{ activity: 'Loading', duration: '24', ltCounts: true, ltPartial: '100' }],
    deductions: [{ activity: 'Weather', duration: '6', ltPartial: '100' }],
  }, 'days', { dryLaytime: true });
  assert.equal(result.activities[0].duration, '24');
  assert.equal(result.deductions[0].duration, '6');
  assert.equal(result.actualLaytime, '0.7500');
  assert.equal(result.timeToDemurrage, '0.2500');
});

test('Dry preserves completed balances while adding the third and later activities', () => {
  const recalculate = (activities, deductions = []) => recomputeTankerPortDraft({
    laytimeAllowed: '4.1667',
    activities,
    deductions,
  }, 'days', { dryLaytime: true });
  const counting = { ltCounts: true, ltPartial: '100' };
  const rows = [
    { ...counting, start: '01-11-2026 04:00', end: '02-11-2026 00:00' },
    { ...counting, start: '02-11-2026 00:00', end: '05-11-2026 01:00' },
  ];
  const nextRows = [
    { start: '05-11-2026 01:00', end: '05-11-2026 04:00', cumulative: '0.1667' },
    { start: '05-11-2026 04:00', end: '05-11-2026 07:00', cumulative: '0.0417' },
  ];
  const balances = ['3.3334', '0.2917'];
  for (const { start, end, cumulative } of nextRows) {
    const pending = recalculate(
      [...rows, { ...counting, start, end: '', duration: '99.0000', cumulative: '99.0000' }],
      [{ ...deduction, start: '', duration: '99.0000', cumulative: '99.0000' }],
    );
    assert.equal(pending.calcUnavailable, false);
    assert.deepEqual(pending.activities.map((row) => row.cumulative), [...balances, '']);
    assert.equal(pending.activities.at(-1).duration, '');
    assert.equal(pending.deductions[0].cumulative, '');
    assert.equal(pending.actualLaytime, recalculate(rows).actualLaytime);

    rows.push({ ...counting, start, end });
    balances.push(cumulative);
    assert.deepEqual(recalculate(rows).activities.map((row) => row.cumulative), balances);
  }
});

test('a row with an invalid entered date still makes Dry calculations unavailable', () => {
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '4.1667',
    activities: [activity, { ...activity, start: '31-02-2026 10:00', end: '' }],
  }, 'days', { dryLaytime: true });
  assert.equal(result.calcUnavailable, true);
});

test('Dry reversible A 72h/48h then B 24h/30h pools to 96h/78h and 18h spare', () => {
  const portB = recomputeTankerPortDraft({
    laytimeAllowed: '4.0000',
    actualLaytimeExtra: '2.0000',
    demurrageRate: '1200',
    despatchRate: '600',
    activities: [{
      activity: 'Disc', start: '01-01-2026 00:00', end: '02-01-2026 06:00',
      ltCounts: true, ltPartial: '100',
    }],
  }, 'days', { dryLaytime: true });
  assert.equal(portB.actualLaytime, '3.2500');
  assert.equal(portB.activities[0].cumulative, '2.7500');
  assert.equal(portB.timeToDespatch, '0.7500');
  assert.equal(portB.ttlDespatch, '450.00');
});

test('Dry Detention checkbox prices gross actual days and rate edits return to ordinary laytime', () => {
  const result = recomputeTankerPortDraft({
    detention: true,
    laytimeAllowed: '3',
    demurrageRate: '1200',
    despatchRate: '600',
    activities: [{
      activity: 'Loading', start: '01-01-2026 00:00', end: '03-01-2026 00:00',
      ltCounts: true, ltPartial: '100',
    }],
    deductions: [{ ...deduction, end: '01-01-2026 03:00' }],
  }, 'days', { dryLaytime: true });
  assert.equal(result.actualLaytime, '2.0000');
  const checked = applyLegacyDetentionToggle(result);
  assert.equal(checked.ttlDemurrage, '2400.00');
  assert.equal(checked.timeToDemurrage, '00.00');
  assert.equal(checked.timeToDespatch, '1.0000');
  const edited = recomputeTankerPortDraft({ ...checked, demurrageRate: '1300' }, 'days', { dryLaytime: true });
  assert.equal(edited.ttlDemurrage, '0.00');
  assert.equal(edited.ttlDespatch, '600.00');
});

// Bainbridge d4dd2d5 scenarios (2 Dec 2026). Deductions follow the Zafira Legacy rule since
// 3 Dec 2026, so S02, S05, S06 and S09 differ from Bainbridge, which ignores them below laytime.
test('Dry scenario matrix with deductions reducing time used', () => {
  const day = (d, h = '00:00') => `${String(d).padStart(2, '0')}-12-2026 ${h}`;
  const run = ({ allowed, carry = '', acts, deds = [], reversible = false, detention = false }) => recomputeTankerPortDraft({
    reversible,
    detention,
    laytimeAllowed: allowed,
    actualLaytimeExtra: carry,
    demurrageRate: '1200',
    despatchRate: '600',
    activities: acts.map(([start, end]) => ({ activity: 'Cargo', start, end, ltCounts: true, ltPartial: '100' })),
    deductions: deds.map(([start, end, ltPartial = '100']) => ({ activity: 'Weather', start, end, ltPartial })),
  }, 'days', { dryLaytime: true });
  const pick = (r) => [r.actualLaytime, r.timeToDemurrage, r.timeToDespatch, r.ttlDemurrage, r.ttlDespatch];

  // S02: 3 h weather at 50% = 0.0625 day off time used; despatch rises from Bainbridge's $150.
  assert.deepEqual(pick(run({ allowed: '2.2500', acts: [[day(1), day(3)]], deds: [[day(1), day(1, '03:00'), '50']] })),
    ['1.9375', '00.00', '0.3125', '0.00', '187.50']);
  // S03 / S04: over laytime the money matches Bainbridge; time used is now net.
  assert.deepEqual(pick(run({ allowed: '2.0000', acts: [[day(1), day(4)]], deds: [[day(2), day(2, '12:00')]] })),
    ['2.5000', '0.5000', '00.00', '600.00', '0.00']);
  assert.deepEqual(pick(run({ allowed: '2.0000', acts: [[day(1), day(4)]], deds: [[day(2), day(2, '03:00'), '50']] })),
    ['2.9375', '0.9375', '00.00', '1125.00', '0.00']);
  // S06: a 1-day deduction under laytime adds a day of despatch (Bainbridge: $600).
  assert.deepEqual(pick(run({ allowed: '3.0000', acts: [[day(1), day(3)]], deds: [[day(2), day(3)]] })),
    ['1.0000', '00.00', '2.0000', '0.00', '1200.00']);
  // S09: reversible receiving port; this port's 6 h deduction reduces the pooled time used.
  assert.deepEqual(pick(run({ allowed: '3.2500', carry: '2.0000', acts: [[day(4), day(5, '06:00')]], deds: [[day(4), day(4, '06:00')]] })),
    ['3.0000', '00.00', '0.2500', '0.00', '150.00']);
  // S05: a deduction larger than the excess earns despatch instead of negative demurrage, reversible or not.
  for (const reversible of [false, true]) {
    const crossover = run({ allowed: '2.0000', acts: [[day(1), day(3, '12:00')]], deds: [[day(2), day(3)]], reversible });
    assert.equal(crossover.calcError, '');
    assert.notEqual(crossover.calcUnavailable, true);
    assert.deepEqual(pick(crossover), ['1.5000', '00.00', '0.5000', '0.00', '300.00']);
  }
  // Deductions larger than all counted time are invalid and block the calculation.
  const overDeducted = run({ allowed: '2.0000', acts: [[day(1), day(1, '12:00')]], deds: [[day(2), day(3)]] });
  assert.equal(overDeducted.calcUnavailable, true);
  assert.match(overDeducted.calcError, /Deductions exceed the time that counts as laytime/);

  // S11: ticking Detention charges gross actual; unticking returns the ordinary amount, not 0 or gross excess.
  const s11 = run({ allowed: '2.0000', acts: [[day(1), day(4)]], deds: [[day(2), day(2, '12:00')]] });
  const s11Detention = run({ allowed: '2.0000', acts: [[day(1), day(4)]], deds: [[day(2), day(2, '12:00')]], detention: true });
  assert.equal(s11Detention.actualLaytime, '3.0000');
  assert.equal(applyLegacyDetentionToggle(s11Detention).ttlDemurrage, '3600.00');
  assert.equal(applyLegacyDetentionToggle({ ...s11, detention: false }).ttlDemurrage, '600.00');
});

test('Dry Total Days at Port follows Vessel Arrived and Vessel Sailed', () => {
  const days = (vesselArrived, vesselSailed) => recomputeTankerPortDraft({
    laytimeAllowed: '1', vesselArrived, vesselSailed, totalDaysAtPort: '9', activities: [activity],
  }, 'days', { dryLaytime: true }).totalDaysAtPort;
  assert.equal(days('04-12-2026 00:00', '05-12-2026 06:00'), '1.2500');
  assert.equal(days('', '05-12-2026 06:00'), '0.00');
  const invalid = recomputeTankerPortDraft({
    laytimeAllowed: '1', vesselArrived: '01-12-2026 00:00', vesselSailed: '03-12-2026 00:00',
    activities: [{ ...activity, start: '31-02-2026 10:00', end: '' }],
  }, 'days', { dryLaytime: true });
  assert.equal(invalid.calcUnavailable, true);
  assert.equal(invalid.totalDaysAtPort, '2.0000');
});

test('both Detention and Reversible keep stored totals and block recalculation', () => {
  const result = recomputeTankerPortDraft({
    detention: true,
    reversible: true,
    laytimeAllowed: '3',
    actualLaytime: '2.0000',
    ttlDemurrage: '999.00',
    demurrageRate: '1200',
    activities: [activity],
  }, 'days', { dryLaytime: true });
  assert.equal(result.calcUnavailable, true);
  assert.match(result.calcError, /both Detention and Reversible/i);
  assert.equal(result.ttlDemurrage, '999.00');
});

test('Dry once on demurrage: deduction time after laytime expires is not deducted', () => {
  const run = (deductions) => recomputeTankerPortDraft({
    laytimeAllowed: '2.0000',
    demurrageRate: '1000',
    despatchRate: '500',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: '05-12-2026 00:00', ltCounts: true, ltPartial: '100' }],
    deductions,
  }, 'days', { dryLaytime: true });
  // Laytime expires 03-12 00:00. A 12 h deduction on 04-12 is on demurrage and does not count.
  const after = run([{ activity: 'Rain', start: '04-12-2026 00:00', end: '04-12-2026 12:00', ltPartial: '100' }]);
  assert.equal(after.deductions[0].cumulative, '0.0000');
  assert.equal(after.deductions[0].onDemurrageHours, '12.0000');
  assert.equal(after.deductionsOnDemurrageHours, '12.0000');
  assert.equal(after.actualLaytime, '4.0000');
  assert.equal(after.timeToDemurrage, '2.0000');
  assert.equal(after.ttlDemurrage, '2000.00');
  // The same rain on 01-12 is inside laytime and counts in full.
  const before = run([{ activity: 'Rain', start: '01-12-2026 00:00', end: '01-12-2026 12:00', ltPartial: '100' }]);
  assert.equal(before.deductions[0].cumulative, '12.0000');
  assert.equal(before.deductionsOnDemurrageHours, '0.0000');
  assert.equal(before.actualLaytime, '3.5000');
  assert.equal(before.ttlDemurrage, '1500.00');
  // 48 h at 50% from 02-12 12:00: 1.5 days used by then, laytime runs at half rate and
  // expires 03-12 12:00, so 12 of the 24 weighted hours count.
  const straddle = run([{ activity: 'Rain', start: '02-12-2026 12:00', end: '04-12-2026 12:00', ltPartial: '50' }]);
  assert.equal(straddle.deductions[0].cumulative, '12.0000');
  assert.equal(straddle.deductions[0].onDemurrageHours, '12.0000');
  assert.equal(straddle.actualLaytime, '3.5000');
  assert.equal(straddle.timeToDemurrage, '1.5000');
  // Undated deductions cannot be placed in time, so they count in full.
  const undated = run([{ activity: 'Rain', duration: '12', ltPartial: '100' }]);
  assert.equal(undated.deductions[0].cumulative, '12.0000');
  assert.equal(undated.actualLaytime, '3.5000');
});

test('Dry time fully removed by deductions shows the time saved next to the despatch amount', () => {
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '2', demurrageRate: '2400', despatchRate: '2400',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: '02-12-2026 00:00', ltCounts: true, ltPartial: '100' }],
    deductions: [{ activity: 'Rain', start: '01-12-2026 00:00', end: '02-12-2026 00:00', ltPartial: '100' }],
  }, 'days', { dryLaytime: true });
  assert.equal(result.actualLaytime, '0.0000');
  assert.equal(result.timeToDespatch, '2.0000');
  assert.equal(result.ttlDespatch, '4800.00');
  assert.equal(result.timeToDemurrage, '00.00');
});

test('Dry nets deductions in hours before converting to days, so it rounds once', () => {
  const dry = (counted, deducted) => recomputeTankerPortDraft({
    laytimeAllowed: '2', demurrageRate: '2400', despatchRate: '2400',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: counted, ltCounts: true, ltPartial: '100' }],
    deductions: deducted ? [{ activity: 'Rain', start: '01-12-2026 00:00', end: deducted, ltPartial: '100' }] : [],
  }, 'days', { dryLaytime: true });
  // 1 h less 0.5 h = 0.5 h = 0.0208 day (rounding each side first gave 0.0417 - 0.0208 = 0.0209).
  const half = dry('01-12-2026 01:00', '01-12-2026 00:30');
  assert.equal(half.actualLaytime, '0.0208');
  assert.equal(half.timeToDespatch, '1.9792');
  assert.equal(half.calcError, '');
  // Without deductions the Bainbridge rounding is unchanged: 1 h = 0.0417 day.
  assert.equal(dry('01-12-2026 01:00', '').actualLaytime, '0.0417');
});

test('a deduction larger than counted time is blocked even when the day values round close to zero', () => {
  // 59 min counted vs 1 h deducted: 0.9833 h - 1 h is below zero.
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '2', demurrageRate: '2400', despatchRate: '2400',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: '01-12-2026 00:59', ltCounts: true, ltPartial: '100' }],
    deductions: [{ activity: 'Rain', start: '01-12-2026 00:00', end: '01-12-2026 01:00', ltPartial: '100' }],
  }, 'days', { dryLaytime: true });
  assert.match(result.calcError, /Deductions exceed/);
});

test('Dry accepts a deduction that exactly matches counted time at a small partial', () => {
  // 3 min at 4.3% on both sides: 0.00215 h each, which is 0.0022 h at four decimals.
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '1', demurrageRate: '2400', despatchRate: '1200',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: '01-12-2026 00:03', ltCounts: true, ltPartial: '4.3' }],
    deductions: [{ activity: 'Rain', start: '01-12-2026 00:00', end: '01-12-2026 00:03', ltPartial: '4.3' }],
  }, 'days', { dryLaytime: true });
  assert.equal(result.calcError, '');
  assert.equal(result.actualLaytime, '0.0000');
  assert.equal(result.timeToDespatch, '1.0000');
  assert.equal(result.ttlDespatch, '1200.00');
});

test('Dry shows the despatch time when a tiny counted time is fully deducted', () => {
  // 1 min at 3% fully deducted: deduction days round to 0, but time was still removed.
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '1', demurrageRate: '2400', despatchRate: '1200',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: '01-12-2026 00:01', ltCounts: true, ltPartial: '3' }],
    deductions: [{ activity: 'Rain', start: '01-12-2026 00:00', end: '01-12-2026 00:01', ltPartial: '3' }],
  }, 'days', { dryLaytime: true });
  assert.equal(result.timeToDespatch, '1.0000');
  assert.equal(result.ttlDespatch, '1200.00');
});

test('Dry accepts one counted interval deducted as two consecutive rows', () => {
  // 2 min counted = 0.0333 h; deducted as 1 min + 1 min = 0.0167 + 0.0167 = 0.0334 h after per-row rounding.
  const result = recomputeTankerPortDraft({
    laytimeAllowed: '1', demurrageRate: '2400', despatchRate: '1200',
    activities: [{ activity: 'Cargo', start: '01-12-2026 00:00', end: '01-12-2026 00:02', ltCounts: true, ltPartial: '100' }],
    deductions: [
      { activity: 'Rain', start: '01-12-2026 00:00', end: '01-12-2026 00:01', ltPartial: '100' },
      { activity: 'Rain', start: '01-12-2026 00:01', end: '01-12-2026 00:02', ltPartial: '100' },
    ],
  }, 'days', { dryLaytime: true });
  assert.equal(result.calcError, '');
  assert.equal(result.actualLaytime, '0.0000');
  assert.equal(result.timeToDespatch, '1.0000');
});
