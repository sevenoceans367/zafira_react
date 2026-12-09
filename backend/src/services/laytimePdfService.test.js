import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computePdfActivityTimeUsed, draftLaytimePdfPort } from './laytimePdfService.js';

describe('PDF activity time used', () => {
  it('counts NC and explicit zero percent as zero', () => {
    assert.equal(computePdfActivityTimeUsed({ duration: '4', ltCounts: false, ltNoCounts: true }, { isDays: false }), 0);
    assert.equal(computePdfActivityTimeUsed({ duration: '4', ltCounts: true, ltPartial: '0' }, { isDays: false }), 0);
    assert.equal(computePdfActivityTimeUsed({ duration: '4', ltCounts: true, ltPartial: '50' }, { isDays: false }), 2);
  });

  it('treats a blank partial as zero for a Dry form when the port has no rate unit', () => {
    const form = { rateUnit: 'days' };
    const port = {};
    assert.equal(computePdfActivityTimeUsed(
      { duration: '24', ltCounts: true, ltPartial: '' },
      { isDays: (port.rateUnit || form.rateUnit) === 'days' },
    ), 0);
  });
});

it('uses synced rows for a draft PDF and keeps closed and classic reports on stored totals', () => {
  const port = {
    norTendered: '01-01-2026 00:00', loadCommenced: '01-01-2026 01:00', loadCompleted: '01-01-2026 04:00',
    laytimeAllowed: '1', demurrageRate: '24000', actualLaytime: '2.0000', ttlDemurrage: '1000.00',
    activities: [{ activity: 'Loading', duration: '3', ltCounts: true, ltPartial: '100' }], deductions: [],
  };
  const draft = draftLaytimePdfPort(port, 2);
  assert.equal(draft.draftSummary, true);
  assert.equal(draft.actualLaytime, '3.0000');
  assert.equal(draft.ttlDemurrage, '2000.00');
  assert.equal(port.ttlDemurrage, '1000.00');
  assert.equal(draftLaytimePdfPort(port, 1), port);
  const closed = { ...port, locked: true };
  assert.equal(draftLaytimePdfPort(closed, 2), closed);
  const deductions = [{ activity: 'Weather', duration: '2', ltPartial: '100' }];
  // 3 h counted − 2 h deduction = 1 h used, exactly the 1 h allowed.
  const fullyDeducted = draftLaytimePdfPort({ ...port, deductions }, 2);
  assert.equal(fullyDeducted.actualLaytime, '1.0000');
  assert.equal(fullyDeducted.ttlDemurrage, '0.00');
});

it('saved Dry Detention PDF keeps whichever amount was saved and the manual override', () => {
  const port = {
    norTendered: '01-01-2026 00:00', loadCommenced: '01-01-2026 01:00', loadCompleted: '01-01-2026 04:00',
    detention: '1', laytimeAllowed: '3', loadedQty: '3000', loadedRate: '1000', demurrageRate: '1200', despatchRate: '600',
    stowageQty: '3000', vesselArrived: '01-01-2026 00:00', vesselSailed: '03-01-2026 00:00',
    actualLaytime: '48.0000', timeToDemurrage: '0', ttlDemurrage: '0.00',
    ttlDemurrageManual: '2500.00',
    activities: [{ activity: 'Loading', duration: '48', ltCounts: true, ltPartial: '100' }], deductions: [],
  };
  const saved = { ...port, laytimeId: '17', actualLaytime: '2.0000', ttlDemurrage: '2400.00', ttlDespatch: '0.00' };
  const draft = draftLaytimePdfPort(saved, 3);
  assert.equal(draft.detention, '1');
  assert.equal(draft.actualLaytime, '2.0000');
  assert.equal(draft.ttlDemurrage, '2400.00');
  assert.equal(draft.ttlDespatch, '0.00');
  assert.equal(draft.ttlDemurrageManual, '2500.00');
  assert.equal(draftLaytimePdfPort({ ...saved, ttlDemurrage: '0.00' }, 3).ttlDemurrage, '0.00');
  const tanker = draftLaytimePdfPort(port, 2);
  assert.equal(tanker.timeToDemurrage, '48.0000');
  assert.equal(tanker.ttlDemurrage, '2400.00');
  const conflicted = draftLaytimePdfPort({ ...port, reversible: '1', norTendered: 'malformed' }, 3);
  assert.match(conflicted.calculationNote, /both Detention and Reversible/i);
  assert.equal(conflicted.actualLaytime, port.actualLaytime);
  assert.equal(conflicted.ttlDemurrageManual, port.ttlDemurrageManual);
  assert.equal(conflicted.historicalFinancials, true);
  const successor = draftLaytimePdfPort({ ...port, detention: '0', carryError: 'Resolve preceding port' }, 3);
  assert.equal(successor.calculationNote, 'Resolve preceding port');
  assert.equal(successor.ttlDemurrage, port.ttlDemurrage);
});

it('uses the saved Tanker allowance on the draft PDF with reversible actual time', () => {
  const port = {
    norTendered: '01-01-2026 00:00', loadCommenced: '01-01-2026 01:00', loadCompleted: '01-01-2026 04:00',
    laytimeAllowed: '24', laytimeAllowedExtra: '72', actualLaytimeExtra: '48',
    demurrageRate: '600', despatchRate: '600',
    stowageQty: '3000', vesselArrived: '01-01-2026 00:00', vesselSailed: '03-01-2026 00:00',
    actualLaytime: '78.0000', timeToDemurrage: '00.00', ttlDemurrage: '0.00',
    timeToDespatch: '18.0000', ttlDespatch: '450.00',
    activities: [{ activity: 'Loading', duration: '30', ltCounts: true, ltPartial: '100' }], deductions: [],
  };
  const draft = draftLaytimePdfPort(port, 2);
  assert.equal(draft.laytimeAllowed, '24');
  assert.equal(draft.timeToDemurrage, '54.0000');
  assert.equal(draft.ttlDemurrage, '1350.00');
  assert.equal(draft.ttlDespatch, '0.00');
  assert.equal(draft.actualLaytime, '78.0000');
  const standalone = draftLaytimePdfPort({ ...port, firstCargoCall: false, laytimeAllowedExtra: '', actualLaytimeExtra: '', actualLaytime: '30.0000' }, 2);
  assert.equal(standalone.ttlDemurrage, '150.00');
  assert.equal(standalone.ttlDespatch, '0.00');
  assert.equal(draftLaytimePdfPort({ ...port, locked: true }, 2).ttlDespatch, '450.00');
});

it('gives the PDF the deducted hours and the hours that fell after laytime expired', () => {
  // 10 h allowed, 12 h counted; 4 h rain at 25% from hour 9 to 13 -> 1 h weighted, part of it after expiry.
  const port = {
    norTendered: '01-01-2026 00:00', loadCommenced: '01-01-2026 00:00', loadCompleted: '01-01-2026 12:00',
    laytimeAllowed: '10', demurrageRate: '2400', despatchRate: '2400', rateUnit: 'hours',
    activities: [{ activity: 'Loading', start: '01-01-2026 00:00', end: '01-01-2026 12:00', ltCounts: true, ltPartial: '100' }],
    deductions: [{ activity: 'Rain', start: '01-01-2026 09:00', end: '01-01-2026 13:00', ltPartial: '25' }],
  };
  const draft = draftLaytimePdfPort(port, 2);
  assert.equal(draft.deductions[0].duration, '4.0000');
  assert.equal(draft.deductions[0].ltPartial, '25');
  assert.ok(Number(draft.deductions[0].cumulative) < 1);
  assert.equal((Number(draft.deductions[0].cumulative) + Number(draft.deductions[0].onDemurrageHours)).toFixed(4), '1.0000');
  assert.ok(Number(draft.deductionsOnDemurrageHours) > 0);
});

it('does not read a blank stored net as a deduction on demurrage', async () => {
  const { pdfDeductionsOnDemurrage } = await import('./laytimePdfService.js');
  const stored = { deductions: [{ duration: '4.0000', ltPartial: '25', cumulative: '' }] };
  assert.equal(pdfDeductionsOnDemurrage(stored), 0);
  const clipped = { deductions: [{ duration: '4.0000', ltPartial: '25', cumulative: '0.6667' }] };
  assert.equal(pdfDeductionsOnDemurrage(clipped).toFixed(4), '0.3333');
});
