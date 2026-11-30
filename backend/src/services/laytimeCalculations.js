/** Port of PHP laytime_calculation.php getFinalCalculation / getLaytime_Allowed. */

import { calcDetentionAmount, DRY_DETENTION_DEDUCTIONS_UNAVAILABLE, laytimeBillingBlock, truthyLaytimeFlag } from './laytimeOptions.js';

function num(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function round4(value) {
  return Number(Number(value).toFixed(4));
}

/** Parse dd-mm-yyyy or dd-mm-yyyy hh:mm display strings. */
export function parseDisplayDateTime(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if (!match) return null;
  const [, dd, mm, yyyy, hh = '0', min = '0'] = match;
  return new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min));
}

/** Hours between two display datetimes, fixed to 4 decimals (PHP HH.toFixed(4)). */
export function hoursBetween(start, end) {
  const from = parseDisplayDateTime(start);
  const to = parseDisplayDateTime(end);
  if (!from || !to) return '0.0';
  const hours = (to.getTime() - from.getTime()) / (1000 * 60 * 60);
  return hours.toFixed(4);
}

/** Dry rounds the quantity/rate term before adding turn and reversible time. */
export function calcDryLaytimeAllowed({ loadedQty, loadedRate, turnTimeToAdd, laytimeAllowedExtra }) {
  const qty = Number(loadedQty);
  const rate = Number(loadedRate);
  if (!Number.isFinite(qty) || !Number.isFinite(rate) || qty <= 0 || rate <= 0) return '';
  if (!Number.isFinite(Number(turnTimeToAdd ?? ''))) return '';
  return (round4(qty / rate) + num(turnTimeToAdd) / 24 + num(laytimeAllowedExtra)).toFixed(4);
}

/**
 * Laytime allowed = qty/rate (+ turn time).
 * days: turnTimeToAdd is hours → add turn/24.
 * hours: add turnTimeToAdd raw.
 */
export function calcLaytimeAllowed(loadedQty, loadedRate, turnTimeToAdd, rateUnit = 'days') {
  const qty = num(loadedQty);
  const rate = num(loadedRate);
  if (!qty || !rate) return '';
  const base = qty / rate;
  const turn = num(turnTimeToAdd);
  const allowed = rateUnit === 'hours' ? base + turn : base + (turn / 24);
  return round4(allowed).toFixed(4);
}

/**
 * Recompute durations, cumulatives, actual/demurrage/despatch fields.
 * Uses the pinned Laytime rules for each editor and preserves the classic form's calculations.
 *
 * Legacy divider (getFun158):
 *   Fun158==1|2 (CBM/Hr, MT/Hr tanker) → divider=1  → Cumulative Time in Hrs
 *   Fun158==3   (MT/Day dry)           → divider=24 → Cumulative Time in Days
 *
 * Activity cumulative = remaining allowance:
 *   laytimeAllowed - Σ(durationHrs × LT_PARTIAL / 100) / divider
 * when LT(C) is checked; otherwise 0.00.
 *
 * Blank/null laytimeAllowed is unknown (not zero). Counting rows then leave
 * cumulative blank so we do not invent a remaining balance.
 *
 * Returns a new draft object (immutable).
 */
export const DEDUCTION_CROSSOVER_MESSAGE = 'Deductions exceed the time on demurrage. Confirm the contractual treatment before saving.';

export function countingActivityPartial(row) {
  return row.ltCounts && !row.ltNoCounts && !String(row.ltPartial ?? '').trim() ? '100' : row.ltPartial;
}

export function laytimeActivityCountDefaults(row) {
  const ltNoCounts = Number(row.ltNoCounts) === 1;
  const flags = { ltCounts: !ltNoCounts, ltNoCounts };
  return { ...flags, ltPartial: countingActivityPartial({ ...flags, ltPartial: row.ltPartial }) };
}

export function recomputePortDraft(draft, rateUnit = 'days', { dryLaytime = false, deductFromActual = !dryLaytime, editor = false } = {}) {
  const billingBlock = editor ? laytimeBillingBlock(draft, { dryLaytime }) : '';
  if (billingBlock) return { ...draft, calcUnavailable: true, calcError: billingBlock };

  const divider = rateUnit === 'hours' ? 1 : 24;
  const divider1 = rateUnit === 'hours' ? 24 : 1;
  const detentionMode = editor && dryLaytime && truthyLaytimeFlag(draft.detention);
  const durationForRow = (row) => {
    const hasStart = Boolean(String(row.start || '').trim());
    const hasEnd = Boolean(String(row.end || '').trim());
    if (hasStart && hasEnd) {
      return editor ? hoursBetweenDmy(row.start, row.end)?.toFixed(4) ?? '' : hoursBetween(row.start, row.end);
    }
    if (editor && hasStart !== hasEnd) return '';
    return row.duration || '0.0';
  };

  const deductions = (draft.deductions || []).map((row) => {
    const duration = durationForRow(row);
    if (duration === '') return { ...row, duration, cumulative: '' };
    const durationNum = num(duration);
    const partialPct = row.ltPartial === '' || row.ltPartial == null ? 0 : num(row.ltPartial);
    const cumulative = round4((durationNum * partialPct) / 100);
    return {
      ...row,
      duration,
      cumulative: cumulative.toFixed(4),
    };
  });

  const sumDeductionPartial = deductions.reduce((acc, row) => acc + num(row.cumulative), 0);
  const deductionTime = deductFromActual ? num((sumDeductionPartial / divider).toFixed(2)) : 0;

  // Distinguish unknown (blank/null) from an explicit numeric zero allowance.
  const allowanceRaw = draft.laytimeAllowed;
  const allowanceKnown = !(allowanceRaw == null || String(allowanceRaw).trim() === '');
  const laytimeAllowed = allowanceKnown ? num(allowanceRaw) : NaN;

  let sum = 0;
  const activities = (draft.activities || []).map((row) => {
    const duration = durationForRow(row);
    if (duration === '') return { ...row, duration, cumulative: '' };
    const durationNum = num(duration);
    const partialPct = num(editor ? countingActivityPartial(row) : row.ltPartial);
    const weighted = (durationNum * partialPct) / 100;
    let cumulative = '0.00';
    if (row.ltCounts) {
      sum += weighted;
      if (!allowanceKnown) {
        cumulative = '';
      } else {
        const remaining = laytimeAllowed - (sum / divider);
        cumulative = Number.isFinite(remaining) ? remaining.toFixed(4) : '';
      }
    }
    return {
      ...row,
      duration,
      cumulative,
    };
  });

  const actualExtra = num(draft.actualLaytimeExtra);
  const counted = dryLaytime ? round4(sum / divider) : sum / divider;
  const actualLaytime = round4(counted + actualExtra - deductionTime);

  let timeToDemurrage = '00.00';
  let timeToDespatch = '00.00';

  // Explicit NC rows use the empty-list result when Dry has no actual time.
  const hasActivity = editor ? (draft.activities || []).some((row) => !rowIsEmpty(row)
    && !(dryLaytime && actualLaytime === 0 && Number(row.ltNoCounts) === 1)
    && (String(row.start || '').trim() === '') === (String(row.end || '').trim() === '')) : activities.length > 0;
  const dryZeroBoundary = dryLaytime && allowanceKnown && (
    (laytimeAllowed === 0 && actualLaytime > 0)
    || (hasActivity && actualLaytime === 0 && laytimeAllowed > 0)
  );
  if (!hasActivity) {
    if (allowanceKnown && laytimeAllowed > 0) {
      timeToDemurrage = '00.00';
      timeToDespatch = String(laytimeAllowed);
    } else if (allowanceKnown && laytimeAllowed < 0) {
      timeToDemurrage = '';
      timeToDespatch = '00.00';
    }
  } else if (allowanceKnown && !dryZeroBoundary) {
    if (actualLaytime > laytimeAllowed) {
      // Apply the weighted deduction at the demurrage step.
      const deductions2 = sumDeductionPartial / divider;
      const diff = actualLaytime - laytimeAllowed - Number(deductions2.toFixed(4));
      timeToDemurrage = Number(diff).toFixed(4);
      timeToDespatch = '00.00';
    } else if (laytimeAllowed > actualLaytime) {
      timeToDespatch = Number(laytimeAllowed - actualLaytime).toFixed(4);
      timeToDemurrage = '00.00';
    }
  }

  const dem = num(timeToDemurrage);
  const demRate = num(draft.demurrageRate);
  let ttlDemurrage = ((dem / divider1) * demRate).toFixed(2);

  const despatch = num(timeToDespatch);
  const despatchRate = num(draft.despatchRate);
  let ttlDespatch = ((despatch / divider1) * despatchRate).toFixed(2);

  // PHP quirk when actual laytime rounds to 0: still convert allowance
  // into day-equivalent money when rateUnit is hours (USD/day).
  if (allowanceKnown && Number(actualLaytime.toFixed(4)) === 0) {
    ttlDespatch = ((laytimeAllowed / divider1) * despatchRate).toFixed(2);
  }

  // Detention: charge actual recorded laytime at the daily rate; suppress despatch.
  if (detentionMode) {
    timeToDemurrage = actualLaytime.toFixed(4);
    timeToDespatch = '00.00';
    ttlDemurrage = calcDetentionAmount(actualLaytime, demRate, rateUnit);
    ttlDespatch = '0.00';
  }

  const financialUnknown = dryLaytime && !allowanceKnown;
  let calcError = dryZeroBoundary
    ? 'Dry Laytime has zero allowance or zero counted time. Confirm the contractual treatment before saving.'
    : editor && !detentionMode && Number(timeToDemurrage) < 0 ? DEDUCTION_CROSSOVER_MESSAGE : '';
  if (detentionMode && sumDeductionPartial !== 0) calcError = DRY_DETENTION_DEDUCTIONS_UNAVAILABLE;
  if (detentionMode && (!allowanceKnown || !String(draft.demurrageRate ?? '').trim() || demRate < 0)) {
    calcError ||= 'Detention requires a known allowance and a valid daily rate before saving.';
  }
  return {
    ...draft,
    activities,
    deductions,
    actualLaytime: actualLaytime.toFixed(4),
    ...((editor || dryLaytime) && { calcError, financialUnknown }),
    timeToDemurrage: financialUnknown ? null : timeToDemurrage,
    timeToDespatch: financialUnknown ? null : timeToDespatch,
    ttlDemurrage: financialUnknown ? null : ttlDemurrage,
    ttlDespatch: financialUnknown ? null : ttlDespatch,
  };
}

// Laytime timestamps are port-local clock readings without a time zone.
export function parseDmyDateTimeMs(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?$/);
  if (!match) return null;
  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  const hh = match[4] != null ? Number(match[4]) : 0;
  const min = match[5] != null ? Number(match[5]) : 0;
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || hh > 23 || min > 59) return null;
  const date = new Date(Date.UTC(yyyy, mm - 1, dd, hh, min));
  if (
    date.getUTCFullYear() !== yyyy
    || date.getUTCMonth() !== mm - 1
    || date.getUTCDate() !== dd
    || date.getUTCHours() !== hh
    || date.getUTCMinutes() !== min
  ) {
    return null;
  }
  return date.getTime();
}

export function hoursBetweenDmy(start, end) {
  const from = parseDmyDateTimeMs(start);
  const to = parseDmyDateTimeMs(end);
  if (from == null || to == null) return null;
  return Number(((to - from) / (1000 * 60 * 60)).toFixed(4));
}

export function rowIsEmpty(row) {
  return !String(row?.activity || '').trim()
    && !String(row?.start || '').trim()
    && !String(row?.end || '').trim()
    && !String(row?.notes || '').trim();
}
