/**
 * Add Period (Extension) blocks as the SOPF Edit TC Recap handles them (TcFixtureFormPage.jsx: emptyTcPeriodTerms,
 * resolveHirePeriod, resolveOffHire, mergeOffHiresForCalc, extensionPeriodsForSave, normalizeCapexFields), copied for
 * the TC Ops worksheet while the recap screen is being retired. Saved in TC_PERIOD_EXT_JSON plus the trip's rows.
 */
import { daysBetween, hasDateValue, parseTcDate } from '../../../services/tcEstimates.js';
import { formatDaysRateAmount } from './tcPeriodAmounts.js';

export const EXT_EMPTY_HIRE = { delDate: '', reDelDate: '', days: '', hireRate: '', amount: '', randomId: '' };
export const EXT_EMPTY_OFF = {
  reason: '',
  from: '',
  to: '',
  days: '',
  hireRate: '',
  amount: '',
  vendorId: '',
  bunkers: [],
  bunkersOpen: false,
};
export const EXT_EMPTY_OFF_BUNKER = { bunkerId: '', gradeName: '', qty: '', price: '', amount: '' };

/** Add Period (Extension) terms; period 1 stays on the worksheet's own fields. */
export function emptyTcPeriodTerms() {
  return {
    laycanFrom: '',
    laycanTo: '',
    exchangeCurrency: 'USD',
    exchangeRate: '1',
    delRangePort: '',
    reDelRange: '',
    ballastBonus: '',
    cveMonth: '',
    ilohcUsd: '',
    addComm: '',
    brokerComm: '',
    broCommPayable: '',
  };
}

export function emptyTcPeriodExtension() {
  return {
    terms: emptyTcPeriodTerms(),
    hirePeriods: [{ ...EXT_EMPTY_HIRE }],
    offHires: [{ ...EXT_EMPTY_OFF }],
  };
}

export function resolveHirePeriod(row = {}, xrate = 1) {
  let days = Number(row.days) || 0;
  if (hasDateValue(row.delDate) && hasDateValue(row.reDelDate)) {
    days = daysBetween(row.reDelDate, row.delDate) || 0;
  }
  const hireRate = Number(row.hireRate) || 0;
  return {
    ...row,
    days: days ? String(Number(days.toFixed(4))) : (row.days || ''),
    amount: formatDaysRateAmount(days, hireRate, {
      xrate,
      priorAmount: row.amount,
      daysRaw: row.days,
      rateRaw: row.hireRate,
    }),
  };
}

export function resolveOffHire(row = {}, xrate = 1) {
  let days = Number(row.days) || 0;
  // Both dates readable: the days are their difference, 0 included (From = To), as the totals count them.
  const dated = Boolean(parseTcDate(row.from) && parseTcDate(row.to));
  if (dated) {
    days = daysBetween(row.to, row.from);
  }
  const hireRate = Number(row.hireRate) || 0;
  return {
    ...row,
    days: days || dated ? String(Number(days.toFixed(4))) : (row.days || ''),
    // PHP prices the row from the 4-decimal Days box (updatetcestimatecal.php:1737-1741).
    amount: formatDaysRateAmount(dated ? Number(days.toFixed(4)) : days, hireRate, {
      xrate,
      priorAmount: row.amount,
      daysRaw: row.days,
      rateRaw: row.hireRate,
    }),
  };
}

function summarize(rows, counted = () => true) {
  const totalDays = rows.reduce((sum, row) => sum + (counted(row) ? Number(row.days) || 0 : 0), 0);
  const totalAmt = rows.reduce((sum, row) => sum + (counted(row) ? Number(row.amount) || 0 : 0), 0);
  return { rows, totalDays: totalDays ? Number(totalDays.toFixed(4)) : 0, totalAmt: totalAmt.toFixed(2) };
}

/** Trip Schedule subtotal: every row shown, only the rows the server keeps (isKeptHireRow) counted, as in P&L. */
export function summarizeHirePeriodRows(hirePeriods = [], xrate = 1) {
  return summarize(
    (hirePeriods?.length ? hirePeriods : [{ ...EXT_EMPTY_HIRE }]).map((row) => resolveHirePeriod(row, xrate)),
    isKeptHireRow,
  );
}

export function summarizeOffHireRows(offHires = [], xrate = 1) {
  return summarize((offHires?.length ? offHires : [{ ...EXT_EMPTY_OFF }]).map((row) => resolveOffHire(row, xrate)));
}

/** Off-hire rows with their own bunkers, priced at the period's X-RATE. */
export function mergeOffHiresForCalc(offHires, xrate = 1) {
  return (offHires?.length ? offHires : [{ ...EXT_EMPTY_OFF }]).map((row) => {
    const resolved = resolveOffHire(row, xrate);
    return { ...resolved, bunkers: (row.bunkers || []).filter((b) => b.qty || b.price || b.bunkerId) };
  });
}

const hasNumber = (value) => (Number(String(value ?? '').replace(/,/g, '')) || 0) !== 0;
const hasText = (value) => String(value ?? '').trim() !== '';

/**
 * A Trip Schedule row the server keeps (backend isSavedHirePeriodRow: a date or a hire rate). A row with only
 * days is dropped on save, so it is not counted either; worksheetSaveErrors asks for its rate or dates.
 */
export function isKeptHireRow(row = {}) {
  return hasDateValue(row.delDate) || hasDateValue(row.reDelDate) || hasText(row.hireRate);
}

/**
 * An Off Hire row the server keeps (backend isBlankOffHireRow): a reason, a date, non-zero days or amount, or a
 * bunker with a grade and a quantity. The rate alone does not count; Add Row pre-fills it.
 */
export function isKeptOffHireRow(row = {}) {
  return hasText(row.reason) || hasDateValue(row.from) || hasDateValue(row.to) || hasNumber(row.days)
    || hasNumber(row.amount) || (row.bunkers || []).some((b) => hasText(b.bunkerId) && hasText(b.qty));
}

/** "Add Period N, row M" for each days-only Trip Schedule row (no dates, no hire rate). */
export function daysOnlyExtensionRows(extensions = []) {
  const found = [];
  (extensions || []).forEach((period, p) => (period.hirePeriods || []).forEach((row, r) => {
    if (!isKeptHireRow(row) && hasNumber(row.days)) found.push(`Add Period ${p + 2}, row ${r + 1}`);
  }));
  return found;
}

const DEFAULT_TERMS = emptyTcPeriodTerms();

/** A term someone set: a non-zero number, a date or text that is not the new block's default. */
function termTouched(key, value) {
  if (key === 'exchangeCurrency') return hasText(value) && String(value).trim().toUpperCase() !== DEFAULT_TERMS.exchangeCurrency;
  if (key === 'exchangeRate') return hasText(value) && Number(value) !== Number(DEFAULT_TERMS.exchangeRate);
  if (key === 'laycanFrom' || key === 'laycanTo') return hasDateValue(value);
  if (['delRangePort', 'reDelRange', 'broCommPayable'].includes(key)) return hasText(value) && String(value).trim() !== '0';
  return hasNumber(value);
}

/**
 * A block nobody touched: every term still at the new block's default (USD, X-rate 1, nothing else) and no row the
 * server would keep (isKeptHireRow / isKeptOffHireRow, the same rule the save and the totals use). A block with only
 * a term set (a Ballast Bonus, CVE, ILOHC, commission, ...) is kept, because its terms change the totals; so is a
 * saved row at rate 0.00 with no dates, which the server keeps too.
 */
export function isEmptyExtension(period = {}) {
  const termsTouched = Object.entries(period.terms || {}).some(([key, value]) => termTouched(key, value));
  const hireKept = (period.hirePeriods || []).some(isKeptHireRow);
  const offKept = (period.offHires || []).some(isKeptOffHireRow);
  return !termsTouched && !hireKept && !offKept;
}

/**
 * Add Period (Extension) blocks as saved: terms, Trip Schedule rows and Off Hire rows at the period's X-RATE.
 * An untouched block (isEmptyExtension) is left out, so it changes no total and is not saved. Trip Schedule rows
 * the server would drop (isKeptHireRow) are left out too, so the totals match what a reload shows; a block left
 * with nothing once they are gone is left out as well.
 */
export function extensionPeriodsForSave(extensions = []) {
  return (extensions || []).filter((period) => !isEmptyExtension(period)).map((period) => {
    const xrate = period.terms?.exchangeRate ?? 1;
    return {
      terms: period.terms || {},
      hirePeriods: (period.hirePeriods || []).filter(isKeptHireRow).map((row) => resolveHirePeriod(row, xrate)),
      offHires: mergeOffHiresForCalc(period.offHires, xrate),
    };
  }).filter((period) => !isEmptyExtension(period));
}

/** Loaded extensions (estimate detail) in the editable shape the recap uses. */
export function normalizeLoadedExtensions(extensions = []) {
  return (extensions || []).map((period) => {
    const terms = { ...emptyTcPeriodTerms(), ...(period.terms || {}) };
    return {
      terms,
      hirePeriods: period.hirePeriods?.length
        ? period.hirePeriods.map((row) => resolveHirePeriod({ ...EXT_EMPTY_HIRE, ...row }, terms.exchangeRate))
        : [{ ...EXT_EMPTY_HIRE }],
      offHires: period.offHires?.length
        ? period.offHires.map((row) => resolveOffHire({
          ...EXT_EMPTY_OFF,
          ...row,
          bunkers: (row.bunkers || []).map((b) => ({ ...EXT_EMPTY_OFF_BUNKER, ...b })),
          bunkersOpen: Boolean((row.bunkers || []).some((b) => b.qty || b.price || b.bunkerId)),
        }, terms.exchangeRate))
        : [{ ...EXT_EMPTY_OFF }],
    };
  });
}
