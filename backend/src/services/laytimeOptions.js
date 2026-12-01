/**
 * Laytime billing mode: Standard (both off), Reversible, or Detention.
 * Detention and Reversible are mutually exclusive for new saves.
 *
 */

export const LAYTIME_MODE_CONFLICT_MESSAGE = 'This port has both Detention and Reversible. Turn one off to choose a single mode before recalculating or saving.';

export const DETENTION_MANUAL_DESPATCH_MESSAGE = 'Clear the manual despatch override before saving Detention.';
export const REVERSIBLE_SUCCESSOR_REQUIRED = 'Reversible needs a following cargo port on this voyage.';
export const TANKER_OWN_ALLOWANCE_REQUIRED = 'Enter the hours allowed for this port before adding the preceding reversible allowance.';

export function truthyLaytimeFlag(value) {
  return value === true || value === 1 || value === '1';
}

/** @returns {'standard' | 'reversible' | 'detention' | 'conflict'} */
export function resolveLaytimeMode(detention, reversible) {
  const det = truthyLaytimeFlag(detention);
  const rev = truthyLaytimeFlag(reversible);
  if (det && rev) return 'conflict';
  if (det) return 'detention';
  if (rev) return 'reversible';
  return 'standard';
}

export function laytimeModeConflict(detention, reversible) {
  return resolveLaytimeMode(detention, reversible) === 'conflict';
}

/**
 * Exclusive mode patch for editor toggles.
 * Turning one mode on clears the other. Turning one off leaves standard.
 */
export function patchLaytimeMode(current, { detention, reversible } = {}) {
  const next = { ...current };
  if (detention !== undefined) {
    next.detention = Boolean(detention);
    if (next.detention) next.reversible = false;
  }
  if (reversible !== undefined) {
    next.reversible = Boolean(reversible);
    if (next.reversible) next.detention = false;
  }
  return next;
}

/**
 * Detention charge at a daily rate.
 * days unit: actual is already in days → actual × rate
 * hours unit: convert hours → days → (actual / 24) × rate
 *
 */
export function calcDetentionAmount(actualLaytime, demurrageRate, rateUnit = 'days') {
  const actual = Number(actualLaytime);
  const rate = Number(demurrageRate);
  if (!Number.isFinite(actual) || !Number.isFinite(rate)) return '0.00';
  const dayFactor = rateUnit === 'hours' ? 24 : 1;
  return ((actual / dayFactor) * rate).toFixed(2);
}

/**
 * Validate mode flags for a new save. Rejects both-true.
 * Callers should surface conflicted historical rows in the editor first.
 */
export function validateLaytimeModeFlags(payload = {}) {
  if (laytimeModeConflict(payload.detention, payload.reversible)) {
    return {
      ok: false,
      field: 'detention',
      message: LAYTIME_MODE_CONFLICT_MESSAGE,
    };
  }
  return { ok: true };
}

/** Returns the reason an editor draft cannot produce or save current financial amounts. */
export function laytimeBillingBlock(draft) {
  const mode = resolveLaytimeMode(draft.detention, draft.reversible);
  if (mode === 'conflict') return LAYTIME_MODE_CONFLICT_MESSAGE;
  if (draft.carryError) return draft.carryError;
  return '';
}

export function validateLaytimeEditorMode(payload) {
  const message = laytimeBillingBlock(payload);
  if (message) return { ok: false, field: 'detention', message };
  if (truthyLaytimeFlag(payload.detention)) {
    if (Number(payload.ttlDespatchManual || 0) !== 0) {
      return { ok: false, field: 'ttlDespatchManual', message: DETENTION_MANUAL_DESPATCH_MESSAGE };
    }
    const manual = Number(payload.ttlDemurrageManual || 0);
    if (!Number.isFinite(manual) || manual < 0) {
      return { ok: false, field: 'ttlDemurrageManual', message: 'Enter a valid nonnegative manual Detention amount.' };
    }
  }
  return { ok: true };
}
