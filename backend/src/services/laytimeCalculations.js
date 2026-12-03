/** Port of PHP laytime_calculation.php getFinalCalculation / getLaytime_Allowed. */

import { calcDetentionAmount, laytimeBillingBlock, TANKER_ALLOWANCE_REQUIRED, truthyLaytimeFlag } from './laytimeOptions.js';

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
  if (!String(loadedQty ?? '').trim() || !Number.isFinite(qty) || !Number.isFinite(rate) || qty < 0 || rate <= 0) return '';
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
 * Deductions are time that does not count as laytime used, so they reduce actual time
 * once, whichever side of the allowance the port finishes on (Zafira Legacy rule, chosen
 * 2026-12-03). Bainbridge only cut the demurrage excess, which dropped deductions on
 * despatch ports and billed negative demurrage when they exceeded the excess.
 * In the editors, deduction time after laytime expires does not count (once on demurrage).
 *
 * Returns a new draft object (immutable).
 */
export const DEDUCTIONS_EXCEED_COUNTED_MESSAGE = 'Deductions exceed the time that counts as laytime. A deduction can only remove counted time.';

export function countingActivityPartial(row) {
  return row.ltCounts && !row.ltNoCounts && !String(row.ltPartial ?? '').trim() ? '100' : row.ltPartial;
}

export function laytimeActivityCountDefaults(row) {
  const ltNoCounts = Number(row.ltNoCounts) === 1;
  const flags = { ltCounts: !ltNoCounts, ltNoCounts };
  return { ...flags, ltPartial: countingActivityPartial({ ...flags, ltPartial: row.ltPartial }) };
}

function rowDuration(row, editor) {
  const hasStart = Boolean(String(row.start || '').trim());
  const hasEnd = Boolean(String(row.end || '').trim());
  if (hasStart && hasEnd) {
    return editor ? hoursBetweenDmy(row.start, row.end)?.toFixed(4) ?? '' : hoursBetween(row.start, row.end);
  }
  if (editor && hasStart !== hasEnd) return '';
  return row.duration || '0.0';
}

function calculatedDeductions(rows, editor) {
  return (rows || []).map((row) => {
    const duration = rowDuration(row, editor);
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
}

function sumWeightedDeductions(rows) {
  return rows.reduce((acc, row) => acc + num(row.cumulative), 0);
}

const HOUR_MS = 3600000;

/**
 * Once on demurrage, always on demurrage: deduction time after laytime expires does not count.
 * Laytime is used at the weighted rate of the counting activities running at each moment,
 * less the weighted rate of the deductions running then, starting from the carried time.
 * It expires when the time used reaches the allowance. Returns the weighted deduction
 * hours that fall before expiry, one per deduction row. Returns null when any counting
 * activity or deduction that has time has no complete dates, because the rows cannot be
 * placed in time. Rows with no time add nothing and are skipped.
 */
function deductionHoursBeforeExpiry(activities, deductions, { allowedHours, startUsedHours }) {
  const interval = (row) => {
    const start = parseDmyDateTimeMs(row.start);
    const end = parseDmyDateTimeMs(row.end);
    return start == null || end == null || end < start ? null : { start, end };
  };
  const counted = [];
  for (const row of activities) {
    const weight = num(countingActivityPartial(row)) / 100;
    if (!row.ltCounts || row.ltNoCounts || weight === 0 || !num(row.duration)) continue;
    const span = interval(row);
    if (!span) return null;
    counted.push({ ...span, weight });
  }
  const timed = [];
  for (const row of deductions) {
    const weight = (row.ltPartial === '' || row.ltPartial == null ? 0 : num(row.ltPartial)) / 100;
    if (!num(row.cumulative)) { timed.push(null); continue; }
    const span = interval(row);
    if (!span) return null;
    timed.push({ ...span, weight });
  }
  const spans = [...counted, ...timed.filter(Boolean)];
  const points = [...new Set(spans.flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
  let used = startUsedHours;
  let expiry = used >= allowedHours ? -Infinity : Infinity;
  for (let i = 0; i < points.length - 1 && expiry === Infinity; i += 1) {
    const [from, to] = [points[i], points[i + 1]];
    const active = (list) => list.reduce((acc, s) => acc + (s && s.start <= from && s.end >= to ? s.weight : 0), 0);
    const rate = active(counted) - active(timed);
    const next = used + rate * ((to - from) / HOUR_MS);
    if (rate > 0 && next >= allowedHours) expiry = from + ((allowedHours - used) / rate) * HOUR_MS;
    used = next;
  }
  return timed.map((span) => (span
    ? round4(span.weight * (Math.max(0, Math.min(span.end, expiry) - span.start) / HOUR_MS))
    : 0));
}

/** Bainbridge Dry Total Days at Port: Vessel Sailed − Vessel Arrived in days, else 0.00. */
export function dryDaysAtPort(vesselArrived, vesselSailed) {
  const arrived = parseDmyDateTimeMs(vesselArrived);
  const sailed = parseDmyDateTimeMs(vesselSailed);
  if (arrived == null || sailed == null) return '0.00';
  return ((sailed - arrived) / 86400000).toFixed(4);
}

// The Dry Legacy Detention checkbox writes only the money field. Tanker does not use it:
// Bainbridge multiplies hours by the daily rate there (48 h × $1,200 = $57,600), a Legacy
// defect, so Tanker Detention always settles as counted hours ÷ 24 × daily rate.
export function applyLegacyDetentionToggle(draft) {
  // Unticking keeps the ordinary amount, which is also what Bainbridge shows after reload.
  // Bainbridge's own untick handler reads a missing field and always writes $0.00.
  if (draft.calcUnavailable || draft.calcError || !truthyLaytimeFlag(draft.detention)) return draft;
  return { ...draft, ttlDemurrage: (num(draft.actualLaytime) * num(draft.demurrageRate)).toFixed(2) };
}

export function recomputePortDraft(draft, rateUnit = 'days', { dryLaytime = false, editor = false } = {}) {
  const billingBlock = editor ? laytimeBillingBlock(draft) : '';
  if (billingBlock) return { ...draft, calcUnavailable: true, calcError: billingBlock };

  const divider = rateUnit === 'hours' ? 1 : 24;
  const divider1 = rateUnit === 'hours' ? 24 : 1;
  const legacyTanker = editor && !dryLaytime && rateUnit === 'hours';
  const legacyDry = editor && dryLaytime && rateUnit === 'days';
  const legacyWorksheet = legacyTanker || legacyDry;
  const detentionMode = editor && truthyLaytimeFlag(draft.detention);
  const reversible = editor && truthyLaytimeFlag(draft.reversible);
  const weightedDeductions = calculatedDeductions(draft.deductions, editor);

  // Distinguish unknown (blank/null) from an explicit numeric zero allowance.
  const allowanceRaw = draft.laytimeAllowed;
  const allowanceKnown = !(allowanceRaw == null || String(allowanceRaw).trim() === '');
  const laytimeAllowed = allowanceKnown ? num(allowanceRaw) : NaN;

  let sum = 0;
  const activities = (draft.activities || []).map((row) => {
    const duration = rowDuration(row, editor);
    if (duration === '') return { ...row, duration, cumulative: '' };
    const durationNum = num(duration);
    const partialPct = num(editor ? countingActivityPartial(row) : row.ltPartial);
    const weighted = (durationNum * partialPct) / 100;
    let cumulative = '0.00';
    if (row.ltCounts) {
      sum += weighted;
      if (legacyDry && rowIsEmpty(row) && !num(duration)) {
        cumulative = '0.00';
      } else if (!allowanceKnown) {
        cumulative = '';
      } else {
        // Legacy adds the preceding port's actual time in the summary only.
        const carriedActual = legacyWorksheet || (editor && !dryLaytime) ? 0 : num(draft.actualLaytimeExtra);
        const remaining = laytimeAllowed - (carriedActual + sum / divider);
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
  // Net duration shows the weighted hours actually deducted: none after laytime expires.
  const applied = editor && !detentionMode && allowanceKnown
    ? deductionHoursBeforeExpiry(activities, weightedDeductions, { allowedHours: laytimeAllowed * divider, startUsedHours: actualExtra * divider })
    : null;
  // Rows come back from the previous recompute, so drop any earlier on-demurrage split first.
  const deductions = weightedDeductions.map(({ onDemurrageHours: _previous, ...row }, i) => (
    applied && num(row.cumulative) - applied[i] > 0.00005
      ? { ...row, cumulative: applied[i].toFixed(4), onDemurrageHours: round4(num(row.cumulative) - applied[i]).toFixed(4) }
      : row));
  const deductionsOnDemurrageHours = round4(deductions.reduce((acc, row) => acc + num(row.onDemurrageHours), 0));
  // A saved reversible predecessor's actual is already net of its deductions, so only
  // this port's rows are deducted here.
  const deductionHours = round4(sumWeightedDeductions(deductions));
  const deductionTime = round4(deductionHours / divider);
  const counted = dryLaytime || legacyTanker ? round4(sum / divider) : sum / divider;
  // Detention keeps actual gross: Dry charges gross time, Tanker deducts in detentionTime below.
  const deducting = !detentionMode && deductionHours !== 0;
  // Deductions net against counted hours before the conversion to days, so the result is
  // rounded once (1 h less 0.5 h is 0.0208 day, not 0.0417 − 0.0208 = 0.0209).
  // Deduction rows are already at four decimals, so counted hours are too before netting.
  // Each row can round up by 0.00005 h, so a shortfall within that is rounding, not excess.
  const roundingSlack = 0.00005 * ((draft.deductions || []).length + 1);
  const rawNetHours = round4(sum) + actualExtra * divider - (deducting ? deductionHours : 0);
  const netUsedHours = rawNetHours < 0 && rawNetHours >= -roundingSlack ? 0 : rawNetHours;
  const actualLaytime = deducting ? round4(netUsedHours / divider) : round4(counted + actualExtra);

  let timeToDemurrage = '00.00';
  let timeToDespatch = '00.00';

  // Dryout renders a placeholder activity even on an empty worksheet. Its ordinary
  // time comparison treats numeric zero as blank, then prices despatch separately.
  const hasActivity = legacyDry || (editor ? (draft.activities || []).some((row) => !rowIsEmpty(row)
    && (String(row.start || '').trim() === '') === (String(row.end || '').trim() === '')) : activities.length > 0);
  // Time fully removed by deductions is ordinary despatch, so it shows the time saved.
  const dryZeroBoundary = legacyDry && (laytimeAllowed === 0 || (actualLaytime === 0 && deductionHours === 0));
  if (!hasActivity && (!editor || actualExtra === 0)) {
    if (allowanceKnown && laytimeAllowed > 0) {
      timeToDemurrage = '00.00';
      timeToDespatch = String(laytimeAllowed);
    } else if (allowanceKnown && laytimeAllowed < 0) {
      timeToDemurrage = '';
      timeToDespatch = '00.00';
    }
  } else if (allowanceKnown && !dryZeroBoundary) {
    if (actualLaytime > laytimeAllowed) {
      timeToDemurrage = Number(actualLaytime - laytimeAllowed).toFixed(4);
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

  // Zero counted time earns despatch on the whole allowance. Rates are per day, so
  // Tanker hours convert to days. Bainbridge skips the conversion (72 h × $2,400 =
  // $172,800); the owner confirmed that as a Legacy defect, so it is not ported.
  if (allowanceKnown && Number(actualLaytime.toFixed(4)) === 0) {
    ttlDespatch = ((laytimeAllowed / divider1) * despatchRate).toFixed(2);
  }

  // Detention settles all counted actual in the pool, less weighted deductions.
  const detentionTime = sum / divider + actualExtra - deductionTime;
  if (detentionMode && !legacyDry) {
    timeToDemurrage = Math.max(0, detentionTime).toFixed(4);
    timeToDespatch = '00.00';
    ttlDemurrage = calcDetentionAmount(Math.max(0, detentionTime), demRate, rateUnit);
    ttlDespatch = '0.00';
  }

  const financialUnknown = !detentionMode && !allowanceKnown && (dryLaytime || editor && (reversible || Boolean(draft.laytimeAllowedExtra) || draft.firstCargoCall === false));
  let calcError = '';
  if (detentionMode) {
    if (!String(draft.demurrageRate ?? '').trim() || !Number.isFinite(Number(draft.demurrageRate)) || demRate < 0) {
      calcError = 'Detention requires a valid daily rate before saving.';
    } else if (!legacyDry && round4(detentionTime) < 0) {
      calcError = 'Deductions exceed the counted time on Detention.';
    }
  } else if (editor && !dryLaytime && financialUnknown) {
    calcError = TANKER_ALLOWANCE_REQUIRED;
  } else if (editor && netUsedHours < 0) {
    calcError = DEDUCTIONS_EXCEED_COUNTED_MESSAGE;
  }
  return {
    ...draft,
    activities,
    deductions,
    laytimeAllowed: allowanceRaw,
    actualLaytime: actualLaytime.toFixed(4),
    // Bainbridge Dry Detention charges gross actual time, so no deduction applies to it.
    ...(editor && { detentionDeductionTime: detentionMode ? (legacyDry ? 0 : deductionTime).toFixed(4) : undefined }),
    ...(editor && { deductionsOnDemurrageHours: deductionsOnDemurrageHours.toFixed(4) }),
    ...(legacyDry && { totalDaysAtPort: dryDaysAtPort(draft.vesselArrived, draft.vesselSailed) }),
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
