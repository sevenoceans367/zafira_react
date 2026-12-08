import { formatDateDMY, parsePeriodDate } from './estimateListMappers.js';
import { attachmentPublicUrl } from '../utils/attachmentUrl.js';

export { formatDateDMY, parsePeriodDate };

export const TC_BUSINESS_TYPES = [
  { id: '3', name: 'Dry' },
  { id: '2', name: 'Tankers' },
  { id: '1', name: 'Gas' },
];

export function nullIfEmpty(value) {
  if (value == null) return null;
  const str = String(value).trim();
  return str === '' ? null : str;
}

/** A stored vendor CODE for a picker. Legacy writes '0' for an empty picker (getCheckNullValue). */
export function vendorCode(value) {
  if (value == null) return '';
  const str = String(value).trim();
  return str === '0' ? '' : str;
}

export function toDbDate(value, withTime = false) {
  if (!value) return withTime ? '1970-01-01 08:00:00' : '1970-01-01';
  const str = String(value).trim();
  const dmyTime = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (dmyTime) {
    // PHP strtotime('d-m-Y') is midnight; 08:00 is only the empty-date sentinel.
    const [, day, month, year, hh = '00', mm = '00'] = dmyTime;
    const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    return withTime ? `${date} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00` : date;
  }
  const parsed = parsePeriodDate(value);
  if (!parsed) return withTime ? '1970-01-01 08:00:00' : '1970-01-01';
  if (!withTime) return parsed;
  const timeMatch = str.match(/(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (timeMatch) {
    return `${parsed} ${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}:00`;
  }
  return `${parsed} 00:00:00`;
}

/**
 * The recap's Date (TC_DATE) for a save: '' or absent is null (create stores today, update keeps the stored date);
 * dd-mm-yyyy or ISO becomes yyyy-mm-dd; anything else, or a date that does not exist (31-02-2026), is a 400.
 */
export function tcDateForSave(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const stored = toDbDate(text);
  const parts = stored.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let real = false;
  if (parts && !stored.startsWith('1970-01-01')) {
    const [y, m, d] = parts.slice(1).map(Number);
    const day = new Date(Date.UTC(y, m - 1, d));
    real = day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
  }
  if (!real) {
    const error = new Error(`Date: "${text}" is not a valid date.`);
    error.status = 400;
    throw error;
  }
  return stored;
}

/** Today as yyyy-mm-dd in the server's time zone (Bainbridge addtcestimate.php:155 date("d-m-Y")). */
export function todayDbDate(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** An off-hire date nobody entered: empty, or the 1970 sentinel toDbDate stores for an empty date. */
function isUnsetOffHireDate(value) {
  if (value == null) return true;
  const str = String(value).trim();
  return !str || /^0?1-0?1-1970\b/.test(str) || str.startsWith('1970-01-01') || str.startsWith('0000-00-00');
}

function isZeroOrEmpty(value) {
  if (value == null) return true;
  const str = String(value).trim();
  return !str || Number(str.replace(/,/g, '')) === 0;
}

/**
 * An off-hire bunker is saved only with a grade and a quantity (Legacy slave7 insert also needs both,
 * dryout F:25373). Add Bunkers pre-selects the grades, so a grade alone is not an entry.
 */
function isSavedOffHireBunker(b) {
  return Boolean(b) && String(b.bunkerId ?? '').trim() !== '' && String(b.qty ?? '').trim() !== '';
}

function hasOffHireBunker(row = {}) {
  return (row.bunkers || []).some(isSavedOffHireBunker);
}

/**
 * An off-hire row with nothing entered: no reason, no real dates, no days, no amount and no bunker.
 * The hire rate does not count, because Add Row pre-fills it. The recap calc hands back amount '0.00' for an
 * empty row, so checking `!row.amount` stored such rows dated 1970 (TC-25). Legacy saves no row without a reason.
 */
export function isBlankOffHireRow(row = {}) {
  if (String(row.reason ?? '').trim()) return false;
  if (!isUnsetOffHireDate(row.from) || !isUnsetOffHireDate(row.to)) return false;
  if (!isZeroOrEmpty(row.days) || !isZeroOrEmpty(row.amount)) return false;
  return !hasOffHireBunker(row);
}

/** Revenue off-hire bunker rows for chartering_estimate_tc_slave5: IDENTITY OFF<n>, n = index among saved rows. */
export function offHireBunkerInserts(savedOffHires = []) {
  const rows = [];
  savedOffHires.forEach((offRow, index) => {
    for (const bunker of offRow.bunkers || []) {
      if (!isSavedOffHireBunker(bunker)) continue;
      rows.push({ ...bunker, identity: `OFF${index}` });
    }
  });
  return rows;
}

/** Group slave5 OFF<n> rows by n, as the off-hire rows were stored. */
export function groupOffHireBunkers(bunkerRows = []) {
  const byIndex = new Map();
  for (const row of bunkerRows) {
    const identity = String(row.IDENTITY ?? row.IDENTIFY ?? '').trim().toUpperCase();
    const match = identity.match(/^OFF(\d+)$/);
    if (!match) continue;
    const index = Number(match[1]);
    const list = byIndex.get(index) || [];
    list.push({
      bunkerId: row.BUNKERID != null ? String(row.BUNKERID) : '',
      qty: row.QTY != null ? String(row.QTY) : '',
      price: row.PRICE != null ? String(row.PRICE) : '',
      amount: row.AMOUNT != null ? String(row.AMOUNT) : '',
    });
    byIndex.set(index, list);
  }
  return byIndex;
}

/** Format DB datetime as dd-mm-yyyy HH:mm (legacy calc page). */
export function formatDateTimeDMY(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    const str = String(value);
    const m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return formatDateDMY(value);
    const [, y, mo, d, hh, mm] = m;
    if (hh != null) return `${d}-${mo}-${y} ${hh}:${mm}`;
    return `${d}-${mo}-${y}`;
  }
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d}-${m}-${y} ${hh}:${mm}`;
}

/** Parse dd-mm-yyyy [HH:mm] or ISO into Date. */
export function parseDateTime(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  if (!str || /^0?1[-/]0?1[-/]1970\b/.test(str) || /^1970[-/]0?1[-/]0?1\b/.test(str)) {
    return null;
  }
  const dmy = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (dmy) {
    const [, day, month, year, hh = '0', mm = '0'] = dmy;
    const date = new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hh),
      Number(mm),
      0,
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const iso = new Date(str);
  return Number.isNaN(iso.getTime()) ? null : iso;
}

export function hasDateValue(value) {
  return parseDateTime(value) != null;
}

/** PHP getTimeDiff(end, start) — fractional days. */
export function daysBetween(endValue, startValue) {
  const end = parseDateTime(endValue);
  const start = parseDateTime(startValue);
  if (!end || !start) return 0;
  // Legacy getTimeDiff returns days.toFixed(5); hire and off-hire amounts multiply that rounded value.
  return Number(((end.getTime() - start.getTime()) / 86400000).toFixed(5));
}

export function formatNumber(value, decimals = 2) {
  if (value == null || value === '') return '';
  const num = Number(value);
  if (Number.isNaN(num)) return '';
  return num.toFixed(decimals);
}

export function dailyGrossHire(hireFixPer, exchangeRate) {
  const rate = Number(exchangeRate);
  const exchange = Number.isFinite(rate) && rate !== 0 ? rate : 1;
  return formatNumber(Number(hireFixPer || 0) * exchange);
}

/** Pure X-RATE multiplier (frontend resolveXRate): finite number as-is (incl. 0); blank/invalid → 0. */
export function resolveXRate(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function isTcSentToOps(comId) {
  return comId != null && String(comId).trim() !== '';
}

export function computeTcListStats(rows = []) {
  const inSubs = [];
  const inOps = [];
  for (const row of rows) {
    if (isTcSentToOps(row.COMID ?? row.comId)) inOps.push(row);
    else inSubs.push(row);
  }
  const revOf = (row) => Number(row.TOTAL_REV_EST ?? row.totalRev ?? row.calc?.totalRev ?? 0) || 0;
  return {
    openTrade: inSubs.reduce((sum, row) => sum + revOf(row), 0) / 1000,
    vesselsInSubs: inSubs.length,
    tradesInOperations: inOps.reduce((sum, row) => sum + revOf(row), 0) / 1000,
    vesselsOnWater: rows.length,
  };
}

/** Normalize form/API/DB contract mode to 'tcout' | 'tcinout' | ''. */
export function normalizeContractType(value) {
  const code = String(value || '').trim().toLowerCase();
  if (code === 'tcinout' || code === 'tc in/tc out' || code === 'tc in - tc out') {
    return 'tcinout';
  }
  if (code === 'tcout' || code === 'tc out') return 'tcout';
  return '';
}

/**
 * Resolve contract mode for writes.
 * Explicit valid body.contractType wins; invalid explicit → throw status 400;
 * omitted / null / '' → preserve existingMode; create omit → tcout.
 * (Explicit null/empty is treated as omitted — not as "clear mode".)
 */
export function resolveContractTypeForWrite(body = {}, existingMode = '') {
  const raw = body.contractType;
  if (raw != null && String(raw).trim() !== '') {
    const normalized = normalizeContractType(raw);
    if (!normalized) {
      const err = new Error(`Invalid contractType: ${String(raw)}`);
      err.status = 400;
      throw err;
    }
    return normalized;
  }
  const existing = normalizeContractType(existingMode);
  if (existing) return existing;
  return 'tcout';
}

/** True when a numeric field was explicitly provided (including 0 / negative). */
export function isExplicitNumber(value) {
  return value != null && value !== '';
}

export function toFiniteNumber(value) {
  if (!isExplicitNumber(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** True when Hire Recap has component rows that must drive server hireage (not a bare scalar). */
export function tcInHasHireageComponents(tcIn) {
  if (!tcIn || typeof tcIn !== 'object') return false;
  if ((tcIn.hires || []).length > 0) return true;
  if ((tcIn.deliveryBunkers || []).length > 0) return true;
  if ((tcIn.redeliveryBunkers || []).length > 0) return true;
  if ((tcIn.offHires || []).length > 0) return true;
  const ilohc = toFiniteNumber(tcIn.ilohc);
  if (ilohc != null && ilohc !== 0) return true;
  const awrp = toFiniteNumber(tcIn.awrpCost);
  if (awrp != null && awrp !== 0) return true;
  return false;
}

/**
 * Stamp finalHireage with the server-calculated amount before persisting Hire Recap JSON.
 * Prevents restoration from resurrecting a mismatched client scalar.
 * Scalar-only snapshots keep the provided canonical hireage (or existing scalar).
 */
export function withCanonicalTcInFinalHireage(tcIn, canonicalHireage = null) {
  if (!tcIn || typeof tcIn !== 'object') return tcIn;
  if (tcInHasHireageComponents(tcIn)) {
    return {
      ...tcIn,
      finalHireage: computeTcInFinalHireage(tcIn).finalHireage,
    };
  }
  const fromArg = toFiniteNumber(canonicalHireage);
  if (fromArg != null) {
    return { ...tcIn, finalHireage: fromArg.toFixed(2) };
  }
  const fromExisting = toFiniteNumber(tcIn.finalHireage);
  if (fromExisting != null) {
    return { ...tcIn, finalHireage: fromExisting.toFixed(2) };
  }
  return tcIn;
}

/**
 * Active TC In hireage for P&L. Dormant (tcout) → 0.
 * Authoritative edits: compute from components when present (server protection);
 * otherwise explicit body scalar (incl. 0 / negative empty edits).
 * Restoration: dormant JSON / snapshot components before stale calc scalars.
 * Rejected synthetic bodies must not supply bodyFinalHireage; phantoms must not activate.
 */
export function resolveActiveTcInHireage({
  isTcInOut = false,
  bodyFinalHireage,
  calcFinalHireage,
  jsonFinalHireage,
  tcInExpenses = null,
  authoritativeEdit = false,
  ignoreBodyFinalHireage = false,
} = {}) {
  if (!isTcInOut) return 0;
  if (authoritativeEdit) {
    if (tcInHasHireageComponents(tcInExpenses)) {
      const computed = computeTcInFinalHireage(tcInExpenses);
      const fromComponents = toFiniteNumber(computed.finalHireage);
      if (fromComponents != null) return fromComponents;
    }
    const fromBody = toFiniteNumber(bodyFinalHireage);
    if (fromBody != null) return fromBody;
    return 0;
  }
  // Restoration path: skip known synthetic / date-rate phantoms; scalars alone still restore.
  const phantom = tcInExpenses && typeof tcInExpenses === 'object' && isNonRetainedTcInRecap(tcInExpenses);
  if (!phantom) {
    const fromJson = toFiniteNumber(jsonFinalHireage);
    if (fromJson != null) return fromJson;
    if (tcInExpenses && typeof tcInExpenses === 'object') {
      const fromRetainedScalar = toFiniteNumber(tcInExpenses.finalHireage);
      if (fromRetainedScalar != null) return fromRetainedScalar;
      if (tcInHasHireageComponents(tcInExpenses)) {
        const n = toFiniteNumber(computeTcInFinalHireage(tcInExpenses).finalHireage);
        if (n != null) return n;
      }
    }
  }
  if (!ignoreBodyFinalHireage) {
    const fromBody = toFiniteNumber(bodyFinalHireage);
    if (fromBody != null) return fromBody;
  }
  const fromCalc = toFiniteNumber(calcFinalHireage);
  if (fromCalc != null) return fromCalc;
  return 0;
}

/**
 * Legacy SOPF/Dry Out: all STATUS=1 otherIncome is revenue.
 * Owner/Charterer discriminators are not part of Contract Type persistence.
 */
export function sumOwnerOtherIncome(_otherIncome = []) {
  return 0;
}

/** All STATUS=1 otherIncome → revenue OTHER_INCOME_EST (Legacy parity). */
export function sumChartererOtherIncome(otherIncome = []) {
  return (otherIncome || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}

/** PHP chkVal == 1 only — strict true/1, not !== false. */
export function sumAddToTotalExpenses(otherExpenses = []) {
  return (otherExpenses || []).reduce((sum, row) => {
    if (row?.addToTotal !== true && row?.addToTotal !== 1) return sum;
    return sum + (Number(row.amount) || 0);
  }, 0);
}

export function computeVoyageExpenseTotal(otherExpenses = [], _otherIncome = [], activeHireage = 0) {
  return sumAddToTotalExpenses(otherExpenses) + (Number(activeHireage) || 0);
}

/**
 * Persisted Hire Recap signal — ignore empty fixture seeds (deliveryDate-only).
 * Aligns with frontend hasSavedTcInHires (nonzero amounts / randomId / off-hire from).
 */
export function tcInRecapHasSignal(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const fh = toFiniteNumber(obj.finalHireage);
  if (fh != null && fh !== 0) return true;
  const hireHits = (obj.hires || []).some((row) => (
    (row.hireage != null && String(row.hireage).trim() !== '' && Number(row.hireage) !== 0)
    || (row.nettHireage != null && String(row.nettHireage).trim() !== '' && Number(row.nettHireage) !== 0)
    || (row.grossHireage != null && String(row.grossHireage).trim() !== '' && Number(row.grossHireage) !== 0)
    || (row.randomId != null && String(row.randomId).trim() !== '')
  ));
  if (hireHits) return true;
  const bunkerHits = [...(obj.deliveryBunkers || []), ...(obj.redeliveryBunkers || [])]
    .some((row) => (row.qty != null && String(row.qty).trim() !== '')
      || (row.amount != null && String(row.amount).trim() !== '' && Number(row.amount) !== 0));
  if (bunkerHits) return true;
  return (obj.offHires || []).some((row) => (
    (row.amount != null && String(row.amount).trim() !== '' && Number(row.amount) !== 0)
    || (row.from != null && String(row.from).trim() !== '')
  ));
}

/**
 * Synthetic fixture or untagged date/rate-only phantom — not a genuine retained recap.
 * Aligns with frontend isRetainedTcInRecap (inverse).
 */
export function isNonRetainedTcInRecap(obj) {
  if (!obj || typeof obj !== 'object') return true;
  if (obj.recapSource === 'synthetic') return true;
  if (obj.recapProvenance === 'edited' || obj.recapVersion || obj.identifiers || obj.periods) {
    return false;
  }
  if (obj.recapSource === 'snapshot' || obj.recapSource === 'period') return false;
  if (obj.recapSource === 'legacy') return !tcInRecapHasSignal(obj);
  return !tcInRecapHasSignal(obj);
}

/**
 * Authoritative Hire Recap edit — NOT merely "has hires array" (emptyTcIn seeds that).
 * True when client marks provenance, sends explicit finalHireage (incl. 0), or has saved signal.
 * Synthetic fixture fallback is never authoritative, even if mislabeled edited.
 */
export function isAuthoritativeTcInEdit(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.hires)) return false;
  if (obj.recapSource === 'synthetic') return false;
  if (obj.recapProvenance === 'edited' || obj.recapVersion) return true;
  // Snapshot / period provenance is enough; bare legacy tags need a real signal
  // so date/rate-only phantoms cannot rewrite dormant JSON.
  if (obj.recapSource === 'snapshot' || obj.recapSource === 'period') return true;
  if (obj.recapSource === 'legacy') return tcInRecapHasSignal(obj);
  if (isExplicitNumber(obj.finalHireage)) return true;
  return tcInRecapHasSignal(obj);
}

/**
 * Resolve which Hire Recap object to persist/activate.
 * - Authoritative body edit wins outright (including zero/reduced hireage).
 * - Explicit synthetic / date-rate phantoms are ignored (keep retained dormant, or null).
 * - Omitted body → retained dormant JSON only (phantoms do not restore).
 * - Seeded/partial body without signal → fill from retained dormant (do not wipe).
 */
export function resolveTcInExpensesForWrite({ bodyTcIn, dormantJson } = {}) {
  const safeDormant = (dormantJson && typeof dormantJson === 'object' && !isNonRetainedTcInRecap(dormantJson))
    ? dormantJson
    : null;
  if (bodyTcIn === undefined) return safeDormant;
  if (bodyTcIn === null) return safeDormant;
  // Explicit synthetic first — even if mislabeled edited / carrying a scalar.
  if (bodyTcIn?.recapSource === 'synthetic') return safeDormant;
  // Authoritative empty edits (e.g. finalHireage '0') win before phantom checks.
  if (isAuthoritativeTcInEdit(bodyTcIn)) return bodyTcIn;
  // Untagged date/rate phantoms must not merge or restore.
  if (isNonRetainedTcInRecap(bodyTcIn)) return safeDormant;
  if (safeDormant) {
    return { ...safeDormant, ...bodyTcIn };
  }
  return bodyTcIn;
}

/**
 * Repeated TC Out saves must keep stored dormant JSON verbatim when the client
 * omits tcInExpenses (inactive slave1 hireage is '0' and must not rebuild an empty shell).
 */
export function shouldPreserveStoredDormantJson({
  priorMode = '',
  bodyHasTcInKey = false,
  dormantJson = null,
} = {}) {
  return normalizeContractType(priorMode) === 'tcout'
    && !bodyHasTcInKey
    && dormantJson != null;
}

export function mapOtherIncomeRow(row = {}) {
  return {
    description: row.DESCRIPTION ?? row.description ?? '',
    amount: row.OTHER_AMT != null
      ? String(row.OTHER_AMT)
      : (row.amount != null ? String(row.amount) : ''),
    vendor: vendorCode(row.OTHER_EXP_VENDOR ?? row.vendor),
  };
}

/**
 * Server-side Final TC In Hireage (mirrors frontend calcTcInFinalHireage).
 * Used when restoring / recomputing without trusting a stale scalar alone.
 */
export function computeTcInFinalHireage(tcIn = {}) {
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const period = (tcIn.periods && tcIn.periods[0]) || null;
  const terms = period?.terms || tcIn.terms || {};
  // Hire-currency X-RATE (owner PR #32): same multiplier as frontend calcTcInFinalHireage.
  const xrate = resolveXRate(terms.exchangeRate ?? terms.xrate ?? tcIn.exchangeRate ?? 1);
  const hires = tcIn.hires || [];
  // PHP sums the txtTCDelAmount / txtTCReDelAmount boxes, each qty × price rounded to 2 decimals.
  const delTotal = (tcIn.deliveryBunkers || []).reduce((s, r) => s + Number((num(r.qty) * num(r.price)).toFixed(2)), 0);
  const reDelTotal = (tcIn.redeliveryBunkers || []).reduce((s, r) => s + Number((num(r.qty) * num(r.price)).toFixed(2)), 0);
  const offHireCveMonth = num(tcIn.offHireCveMonth);
  // Off-hire rows of one period at that period's X-RATE: hire part, owner's-account bunkers, CVE.
  const offHireTotals = (rows, rate) => {
    let days = 0;
    let amount = 0;
    let owner = 0;
    let bunkerRows = false;
    for (const row of rows || []) {
      let rowDays = num(row.days);
      if (hasDateValue(row.from) && hasDateValue(row.to)) {
        rowDays = Number(daysBetween(row.to, row.from).toFixed(5));
      }
      days += rowDays;
      amount += Number((rowDays * num(row.hireRate) * rate).toFixed(2));
      if (Array.isArray(row.bunkers) && row.bunkers.length) {
        bunkerRows = true;
        for (const bunker of row.bunkers) {
          if (bunker.onOwner || bunker.calc) owner += (num(bunker.qty) * num(bunker.price)) || num(bunker.amount);
        }
      }
    }
    const cveAmt = ((offHireCveMonth * 12) / 365) * Number(days.toFixed(2)) * rate;
    return { days, amount, owner, bunkerRows, cveAmt };
  };
  // Add Period (Extension): legs arrive priced with their period's terms; each period has its own X-RATE and ILOHC.
  const extensions = (tcIn.periods || []).slice(1).map((period) => {
    const t = period.terms || {};
    const rate = resolveXRate(t.exchangeRate ?? t.xrate ?? 1);
    const off = offHireTotals(period.offHires, rate);
    const hirePayable = (period.hires || []).reduce((s, r) => s + num(r.nettHireage) + num(r.cveAmt), 0) * rate
      + num(t.ilohcUsd ?? t.ilohc) * rate;
    return { rate, hirePayable, days: off.days, amount: off.amount, owner: off.owner, cveAmt: off.cveAmt };
  });
  const extSum = (key) => extensions.reduce((s, p) => s + p[key], 0);
  let offHireDays = 0;
  let offHireAmt = 0;
  let ownerBunker = 0;
  let hasBunkerRows = false;
  for (const row of tcIn.offHires || []) {
    let days = num(row.days);
    const dated = hasDateValue(row.from) && hasDateValue(row.to);
    if (dated) {
      // Same 5-decimal days as the page (tcInRecapCalcs resolveTcInOffHire, Legacy getTimeDiff).
      days = Number(daysBetween(row.to, row.from).toFixed(5));
    }
    const amount = days * num(row.hireRate) * xrate;
    // OffhireDays = txtTCOffHireDays_*.sum() (updatetcestimatecal.php:1894): the Days boxes, 4 decimals when
    // dated; typed days count too.
    offHireDays += dated ? Number(days.toFixed(4)) : days;
    // PHP sums txtTCOffHireAmt, each row rounded to 2 decimals.
    offHireAmt += Number(amount.toFixed(2));
    if (Array.isArray(row.bunkers) && row.bunkers.length) {
      hasBunkerRows = true;
      for (const bunker of row.bunkers) {
        // ChkOFFHireCal (updatetcestimatecal.php:1886): only owner's-account bunkers reduce hire.
        if (bunker.onOwner || bunker.calc) {
          ownerBunker += (num(bunker.qty) * num(bunker.price)) || num(bunker.amount);
        }
      }
    }
  }
  // Stored total only when no bunker rows are loaded (relational legacy load has none).
  if (!hasBunkerRows) ownerBunker = num(tcIn.bunkerOnOwner);
  // Legacy prices Off-Hire CVE once, on all off-hire days rounded to 2 decimals; exact while every period
  // shares Period 1's X-RATE, otherwise each period uses its own (same rule as tcInRecapCalcs).
  const offHireCveAmt = extensions.every((p) => p.rate === xrate)
    ? ((offHireCveMonth * 12) / 365) * Number((offHireDays + extSum('days')).toFixed(2)) * xrate
    : ((offHireCveMonth * 12) / 365) * Number(offHireDays.toFixed(2)) * xrate + extSum('cveAmt');
  const lessOffHire = offHireAmt + ownerBunker + extSum('amount') + extSum('owner') + offHireCveAmt;
  const nettPlusCve = hires.reduce((s, r) => s + num(r.nettHireage) + num(r.cveAmt), 0) * xrate;
  const finalHireage = nettPlusCve
    + num(tcIn.awrpCost)
    + delTotal
    - reDelTotal
    - lessOffHire
    + (num(tcIn.ilohc) * xrate)
    + extSum('hirePayable');
  const totalOwner = ownerBunker + extSum('owner');
  return {
    finalHireage: finalHireage.toFixed(2),
    lessOffHire: lessOffHire.toFixed(2),
    offHireCveAmt: offHireCveAmt.toFixed(2),
    bunkerOnOwner: hasBunkerRows || extSum('owner')
      ? (totalOwner ? totalOwner.toFixed(2) : '')
      : (tcIn.bunkerOnOwner || ''),
  };
}

/** Label for the grey contract-type chip (matches Recap Identifiers dropdown). */
export function tcContractTypeLabel({
  periodId = '',
  hasTcInRecap = false,
  contractType = '',
} = {}) {
  const code = normalizeContractType(contractType);
  if (code === 'tcinout') return 'TC In/TC Out';
  if (code === 'tcout') return 'TC Out';
  const hasPeriod = Number(periodId) > 0
    || (String(periodId || '').trim() !== '' && String(periodId).trim() !== '0');
  if (hasPeriod || hasTcInRecap) return 'TC In/TC Out';
  return 'TC Out';
}

export function mapTcListRow(row, index = 0) {
  const exchangeRate = Number(row.EXCHANGE_RATE);
  const hasRevenue = Number(row.TOTAL_REV_EST || 0) > 0;
  const sentToChart = isTcSentToOps(row.COMID);
  const delPort = row.DEL_RANGE_PORT ?? '';
  const reDelPort = row.RE_DEL_RANGE ?? '';
  const delRedel = [delPort, reDelPort].filter((part) => String(part).trim() !== '').join(' - ');
  const periodId = row.PERIODID != null && String(row.PERIODID).trim() !== '' && String(row.PERIODID) !== '0'
    ? String(row.PERIODID)
    : '';
  const hasTcInRecap = Number(row.HAS_TC_IN) === 1
    || (row.TC_IN_RECAP_JSON != null && String(row.TC_IN_RECAP_JSON).trim() !== '');
  const contractTypeCode = normalizeContractType(row.CONTRACT_TYPE);
  return {
    index: index + 1,
    tcOutId: row.TCOUTID,
    vesselName: row.VESSEL_NAME ?? '',
    vesselType: row.VESSEL_TYPE ?? '',
    tcNo: row.TC_NO ?? '',
    contractType: tcContractTypeLabel({
      periodId,
      hasTcInRecap,
      contractType: contractTypeCode,
    }),
    cpDate: formatDateDMY(row.CP_DATE1),
    dwt: row.DWT_SUMMER_CP ?? '',
    delPort,
    reDelPort,
    delRedel,
    tcDays: row.TC_DAYS_EST != null ? String(row.TC_DAYS_EST) : '',
    hireIn: row.HIRE_IN != null && String(row.HIRE_IN).trim() !== '' ? String(row.HIRE_IN) : '',
    hireOut: dailyGrossHire(row.HIRE_FIX_PER, exchangeRate),
    dailyGrossHire: dailyGrossHire(row.HIRE_FIX_PER, exchangeRate),
    totalRev: row.TOTAL_REV_EST != null ? String(row.TOTAL_REV_EST) : '',
    comId: row.COMID != null ? String(row.COMID) : '',
    sentToDecisionChart: sentToChart,
    canCompare: !sentToChart && hasRevenue,
    compareLabel: sentToChart
      ? 'Sent to Ops'
      : hasRevenue
        ? ''
        : 'Create Estimate',
  };
}

export function mapTcDetail(row, extras = {}) {
  if (!row) return null;
  return {
    tcOutId: row.TCOUTID,
    businessTypeId: row.ESTIMATE_TYPE != null ? String(row.ESTIMATE_TYPE) : '3',
    fixtureType: row.FIXTURE_TYPE != null ? String(row.FIXTURE_TYPE) : '',
    vesselImoId: row.VESSEL_IMO_ID != null ? String(row.VESSEL_IMO_ID) : '',
    vesselType: row.VESSEL_TYPE ?? '',
    flag: row.FLAG ?? '',
    tcDate: formatDateDMY(row.TC_DATE),
    tcNo: row.TC_NO ?? '',
    estimateNo: Number(row.ESTIMATE_NO) > 0 ? Number(row.ESTIMATE_NO) : 1,
    cpDate: formatDateDMY(row.CP_DATE1),
    cpType: row.SEL_CP_TYPE != null ? String(row.SEL_CP_TYPE) : '',
    charterer: row.SEL_CHARTERER != null ? String(row.SEL_CHARTERER) : '',
    charOperation: row.SEL_CHAR_OPER != null ? String(row.SEL_CHAR_OPER) : '',
    charteringTeam: row.CHARTERING_PIC != null && String(row.CHARTERING_PIC) !== '0'
      ? String(row.CHARTERING_PIC)
      : '',
    charteringPic1: row.CHARTERING_PIC_1 != null && String(row.CHARTERING_PIC_1) !== '0'
      ? String(row.CHARTERING_PIC_1)
      : '',
    charteringPic2: row.CHARTERING_PIC_2 != null && String(row.CHARTERING_PIC_2) !== '0'
      ? String(row.CHARTERING_PIC_2)
      : '',
    lawArbit: row.LAW_ARBITRA != null ? String(row.LAW_ARBITRA) : '',
    charOperAdd: row.CHAR_OPER_ADD ?? '',
    buildYard: row.BUILD_YARD ?? '',
    yearBuild: row.BUILT_YEAR1 ?? '',
    flag1: row.FLAG_1 ?? '',
    portOfReg: row.PORT_OF_REG ?? '',
    imoNo: row.IMO_NO ?? '',
    classId: row.CLASS_ID ?? '',
    lastSpSurvey: formatDateDMY(row.LAST_SP_SURVEY),
    lastDd: formatDateDMY(row.LAST_DD),
    ownersPi: row.OWNERS_PI ?? '',
    mastersName: row.MASTERS_NAME ?? '',
    callSign: row.CALL_SIGN ?? '',
    inmarsatTel: row.INMARSAT_TEL ?? '',
    inmarsatMail: row.INMARSAT_MAIL ?? '',
    loa1: row.LOA1 != null ? String(row.LOA1) : '',
    breadth: row.BREADTH != null ? String(row.BREADTH) : '',
    summerDwt: row.SUMMER_DWT != null ? String(row.SUMMER_DWT) : '',
    summerDraft: row.SUMMER_DRAFT != null ? String(row.SUMMER_DRAFT) : '',
    tpc1: row.TPC1 != null ? String(row.TPC1) : '',
    grossTonn: row.GROSS_TONN != null ? String(row.GROSS_TONN) : '',
    netTonn: row.NET_TONN != null ? String(row.NET_TONN) : '',
    cargoTankCap: row.CARGO_TANK_CAP != null ? String(row.CARGO_TANK_CAP) : '',
    noOfGrades: row.NO_OF_GRADES != null ? String(row.NO_OF_GRADES) : '',
    cargoPumpCap: row.CARGO_PUMP_CAP != null ? String(row.CARGO_PUMP_CAP) : '',
    totalSbtCap: row.TOTAL_SBT_CAP != null ? String(row.TOTAL_SBT_CAP) : '',
    suezGrt: row.SUEZ_GRT != null ? String(row.SUEZ_GRT) : '',
    suezNrt: row.SUEZ_NRT != null ? String(row.SUEZ_NRT) : '',
    panamaNrt: row.PANAMA_NRT != null ? String(row.PANAMA_NRT) : '',
    grainCap: row.GRAIN_CAP1 != null ? String(row.GRAIN_CAP1) : '',
    baleCap: row.BALE_CAP1 != null ? String(row.BALE_CAP1) : '',
    cranes: row.CRANES ?? '',
    grabs: row.GRABS ?? '',
    keelTopMast: row.KEEL_TOP_MAST != null ? String(row.KEEL_TOP_MAST) : '',
    waterlineTopMast: row.WTR_TOP_MAST_FB != null ? String(row.WTR_TOP_MAST_FB) : '',
    delRangePort: row.DEL_RANGE_PORT ?? '',
    durFixPer: row.DUR_FIX_PER != null ? String(row.DUR_FIX_PER) : '',
    tripTc: row.TRIP_TC != null ? String(row.TRIP_TC) : '',
    period: row.PERIOD != null ? String(row.PERIOD) : '',
    noOfTrip: row.NO_OF_TRIP != null ? String(row.NO_OF_TRIP) : '',
    delDate: formatDateDMY(row.DEL_DATE),
    reDelDate: formatDateDMY(row.RE_DEL_DATE),
    // Trip Schedule master fallback keeps d-m-Y H:i (updatetcestimatecal.php:240-241).
    delDateTime: formatDateDMY(row.DEL_DATE) ? formatDateTimeDMY(row.DEL_DATE) : '',
    reDelDateTime: formatDateDMY(row.RE_DEL_DATE) ? formatDateTimeDMY(row.RE_DEL_DATE) : '',
    durOptPer: row.DUR_OPT_PER != null ? String(row.DUR_OPT_PER) : '',
    commOptPer: row.COMM_OPT_PER != null ? String(row.COMM_OPT_PER) : '',
    laycanFrom: formatDateDMY(row.LAYCAN_FROM),
    laycanTo: formatDateDMY(row.LAYCAN_TO),
    laycanNarr: row.LAYCAN_NARR ?? '',
    reDelRange: row.RE_DEL_RANGE ?? '',
    hireFixPer: row.HIRE_FIX_PER != null ? String(row.HIRE_FIX_PER) : '',
    exchangeCurrency: row.EXCHANGE_CURRENCY || 'USD',
    exchangeRate: row.EXCHANGE_RATE != null ? String(row.EXCHANGE_RATE) : '1',
    hireOptPer: row.HIRE_OPT_PER != null ? String(row.HIRE_OPT_PER) : '',
    fuelSpecs: row.FUEL_SPECS ?? '',
    cveMonth: row.CVE_MONTH != null ? String(row.CVE_MONTH) : '',
    supercargoMeals: row.SUP_CARGO_MEAL ?? '',
    holdCleanInter: row.HOLD_CLEAN_INTER ?? '',
    ilohcUsd: row.ILOHC_USD != null ? String(row.ILOHC_USD) : '',
    ilohcRemarks: row.ILOHC_REMARKS ?? '',
    broCommPayable: row.BRO_COMM_PAYABLE ?? '',
    addComm: row.ADD_COMM != null ? String(row.ADD_COMM) : '',
    brokerComm: row.BROKER_COMM != null ? String(row.BROKER_COMM) : '',
    ownersBankDet: row.OWNERS_BANK_DET ?? '',
    docCreatBy: row.DOC_CREAT_BY ?? '',
    additInform: row.ADDIT_INFORM ?? '',
    attachments: (() => {
      const files = String(row.ATTACHMENT || '').split(',').map((s) => s.trim()).filter(Boolean);
      const names = String(row.ATTACHMENT_NAME || '').split(',').map((s) => s.trim());
      return files.map((file, i) => ({
        file,
        name: names[i] || file,
        url: attachmentPublicUrl(file),
      }));
    })(),
    dwtSummerCp: row.DWT_SUMMER_CP != null ? String(row.DWT_SUMMER_CP) : '',
    dwtTropicalCp: row.DWT_TROPICAL_CP != null ? String(row.DWT_TROPICAL_CP) : '',
    grainCapCp: row.GRAIN_CAP_CP != null ? String(row.GRAIN_CAP_CP) : '',
    baleCapCp: row.BALE_CAP_CP != null ? String(row.BALE_CAP_CP) : '',
    sfCp: row.SF_CP != null ? String(row.SF_CP) : '',
    loadableCp: row.LOADABLE_CP != null ? String(row.LOADABLE_CP) : '',
    grtNrtCp: row.GRT_NRT_CP ?? '',
    loaCp: row.LOA_CP != null ? String(row.LOA_CP) : '',
    gearCp: row.GEAR_CP ?? '',
    builtYearCp: row.BUILT_YEAR_CP ?? '',
    beamCp: row.BEAM_CP != null ? String(row.BEAM_CP) : '',
    tpcCp: row.TPC_CP != null ? String(row.TPC_CP) : '',
    bFullSpeedCp: row.B_FULL_SPEED_CP != null ? String(row.B_FULL_SPEED_CP) : '',
    bEcoSpeed1Cp: row.B_ECO_SPEED1_CP != null ? String(row.B_ECO_SPEED1_CP) : '',
    bEcoSpeed2Cp: row.B_ECO_SPEED2_CP != null ? String(row.B_ECO_SPEED2_CP) : '',
    lFullSpeedCp: row.L_FULL_SPEED_CP != null ? String(row.L_FULL_SPEED_CP) : '',
    lEcoSpeed1Cp: row.L_ECO_SPEED1_CP != null ? String(row.L_ECO_SPEED1_CP) : '',
    lEcoSpeed2Cp: row.L_ECO_SPEED2_CP != null ? String(row.L_ECO_SPEED2_CP) : '',
    windForce: row.WIND_FORCE_TCCP != null ? String(row.WIND_FORCE_TCCP) : '',
    speedLaden: row.SPD_LADEN_TCCP != null ? String(row.SPD_LADEN_TCCP) : '',
    speedBallast: row.SPD_BLST_TCCP != null ? String(row.SPD_BLST_TCCP) : '',
    cpSpeed: row.CP_SPD_TCCP != null ? String(row.CP_SPD_TCCP) : '',
    foConsLaden: row.FO_CONS_LDN_TCCP != null ? String(row.FO_CONS_LDN_TCCP) : '',
    doConsLaden: row.DO_CONS_LDN_TCCP != null ? String(row.DO_CONS_LDN_TCCP) : '',
    foConsBallast: row.FO_CONS_BLST_TCCP != null ? String(row.FO_CONS_BLST_TCCP) : '',
    doConsBallast: row.DO_CONS_BLST_TCCP != null ? String(row.DO_CONS_BLST_TCCP) : '',
    foConsLdg: row.FO_CONS_LDN2_TCCP != null ? String(row.FO_CONS_LDN2_TCCP) : '',
    doConsLdg: row.DO_CONS_LDN2_TCCP != null ? String(row.DO_CONS_LDN2_TCCP) : '',
    foConsDisch: row.FO_CONS_DISH_TCCP != null ? String(row.FO_CONS_DISH_TCCP) : '',
    doConsDisch: row.DO_CONS_DISH_TCCP != null ? String(row.DO_CONS_DISH_TCCP) : '',
    foConsIdle: row.FO_CONS_IDLE_TCCP != null ? String(row.FO_CONS_IDLE_TCCP) : '',
    doConsIdle: row.DO_CONS_IDLE_TCCP != null ? String(row.DO_CONS_IDLE_TCCP) : '',
    loadRate: row.LODE_RATE_TCCP != null ? String(row.LODE_RATE_TCCP) : '',
    dischRate: row.DISH_RATE_TCCP != null ? String(row.DISH_RATE_TCCP) : '',
    balticRoute: row.BALTIC_ROUTE != null ? String(row.BALTIC_ROUTE) : '',
    balticDate: formatDateDMY(row.BALTIC_DATE),
    balticRate: row.BALTIC_RATE != null ? String(row.BALTIC_RATE) : '',
    periodId: row.PERIODID != null && String(row.PERIODID).trim() !== '' && String(row.PERIODID) !== '0'
      ? String(row.PERIODID)
      : '',
    contractType: normalizeContractType(row.CONTRACT_TYPE),
    comId: row.COMID != null ? String(row.COMID) : '',
    vesselName: extras.vesselName || row.VESSEL_NAME || '',
    deliveryBunkers: extras.deliveryBunkers || [],
    redeliveryBunkers: extras.redeliveryBunkers || [],
    foConsumptions: extras.foConsumptions || [],
    doConsumptions: extras.doConsumptions || [],
    calc: extras.calc || null,
    otherIncome: extras.otherIncome || [],
    otherExpenses: extras.otherExpenses || [],
    offHires: extras.offHires || [],
    hirePeriods: extras.hirePeriods || [],
    itinerary: extras.itinerary || { from: {}, to: {} },
    itineraryExpenses: extras.itineraryExpenses || [],
    tcInExpenses: extras.tcInExpenses || null,
  };
}

export function mapCalcRow(row) {
  if (!row) {
    return {
      tripTc: '',
      period: '',
      noOfTrip: '',
      cpDate: '',
      cpType: '',
      charterers: '',
      delDate: '',
      reDelDate: '',
      delHfoMt: '',
      delHfoUsd: '',
      delMgoMt: '',
      delMgoUsd: '',
      reDelHfoMt: '',
      reDelHfoUsd: '',
      reDelMgoMt: '',
      reDelMgoUsd: '',
      delHfoAmt: '',
      delMdoAmt: '',
      reDelHfoAmt: '',
      reDelMdoAmt: '',
      bunkerDiffAmt: '',
      tcDays: '',
      utilisationDays: '',
      dailyGrossHire: '',
      addCommPct: '',
      addCommAmt: '',
      brokerCommPct: '',
      brokerCommAmt: '',
      nettHire: '',
      nettRev: '',
      lessOffHire: '',
      cve: '',
      otherIncome: '',
      totalRev: '',
      totalExp: '',
      voyageEarn: '',
      profitPerDay: '',
      exchangeCurrency: 'USD',
      exchangeRate: '1',
      tcDeliveryPort: '',
      tcRedeliveryPort: '',
      tcCpNumber: '',
      ballastBonus: '',
      cveMonth: '',
      ilohcAmt: '',
      nettHireInvoice: '',
      hireIncome: '',
      addCommVendor: '',
      brokerCommVendor: '',
      ttlRevVendor: '',
      tcCpDate: '',
      tcFinalHireage: '',
      tcFinalVendor: '',
      tcOffHireCveMonth: '',
      tcOffHireCveAmt: '',
      tcBunkerOnOwner: '',
      tcLessOffHire: '',
      tcIlohc: '',
      awrpCost: '',
    };
  }
  return {
    slave1Id: row.TC_SLAVE1ID,
    tripTc: row.TRIP_TC_EST != null ? String(row.TRIP_TC_EST) : '',
    period: row.PERIOD_TC_EST != null ? String(row.PERIOD_TC_EST) : '',
    noOfTrip: row.NO_OF_TRIP_EST != null ? String(row.NO_OF_TRIP_EST) : '',
    cpDate: formatDateDMY(row.CP_DATE_EST),
    cpType: row.CP_TYPE_EST != null ? String(row.CP_TYPE_EST) : '',
    charterers: row.CHARTERERS_EST != null ? String(row.CHARTERERS_EST) : '',
    delDate: formatDateTimeDMY(row.DEL_DATE_EST) || formatDateDMY(row.DEL_DATE_EST),
    reDelDate: formatDateTimeDMY(row.REDEL_DATE_EST) || formatDateDMY(row.REDEL_DATE_EST),
    delHfoMt: row.DEL_HFO_MT_EST != null ? String(row.DEL_HFO_MT_EST) : '',
    delHfoUsd: row.DEL_HFO_USD_EST != null ? String(row.DEL_HFO_USD_EST) : '',
    delMgoMt: row.DEL_MGO_MT_EST != null ? String(row.DEL_MGO_MT_EST) : '',
    delMgoUsd: row.DEL_MGO_USD_EST != null ? String(row.DEL_MGO_USD_EST) : '',
    reDelHfoMt: row.REDEL_HFO_MT_EST != null ? String(row.REDEL_HFO_MT_EST) : '',
    reDelHfoUsd: row.REDEL_HFO_USD_EST != null ? String(row.REDEL_HFO_USD_EST) : '',
    reDelMgoMt: row.REDEL_MGO_MT_EST != null ? String(row.REDEL_MGO_MT_EST) : '',
    reDelMgoUsd: row.REDEL_MGO_USD_EST != null ? String(row.REDEL_MGO_USD_EST) : '',
    delHfoAmt: row.DEL_HFO_AMT != null ? String(row.DEL_HFO_AMT) : '',
    delMdoAmt: row.DEL_MDO_AMT != null ? String(row.DEL_MDO_AMT) : '',
    reDelHfoAmt: row.REDEL_HFO_AMT != null ? String(row.REDEL_HFO_AMT) : '',
    reDelMdoAmt: row.REDEL_MDO_AMT != null ? String(row.REDEL_MDO_AMT) : '',
    bunkerDiffAmt: row.BUNKER_DIFF_AMT != null ? String(row.BUNKER_DIFF_AMT) : '',
    tcDays: row.TC_DAYS_EST != null ? String(row.TC_DAYS_EST) : '',
    utilisationDays: row.UTILISATION_DAY_EST != null ? String(row.UTILISATION_DAY_EST) : '',
    dailyGrossHire: row.DAILY_GROSS_HIRE_EST != null ? String(row.DAILY_GROSS_HIRE_EST) : '',
    addCommPct: row.ADD_COMM_EST != null ? String(row.ADD_COMM_EST) : '',
    addCommAmt: row.ADD_COMM_CAL_EST != null ? String(row.ADD_COMM_CAL_EST) : '',
    brokerCommPct: row.BROKER_COMM_EST != null ? String(row.BROKER_COMM_EST) : '',
    brokerCommAmt: row.BROKER_COMM_CAL_EST != null ? String(row.BROKER_COMM_CAL_EST) : '',
    nettHire: row.NETT_HIRE_EST != null ? String(row.NETT_HIRE_EST) : '',
    nettRev: row.NETT_REV_EST != null ? String(row.NETT_REV_EST) : '',
    lessOffHire: row.LESS_OFF_HIRE_EST != null ? String(row.LESS_OFF_HIRE_EST) : '',
    cve: row.CVE_EST != null ? String(row.CVE_EST) : '',
    cveMonth: row.CVE_MONTH != null ? String(row.CVE_MONTH) : '',
    otherIncome: row.OTHER_INCOME_EST != null ? String(row.OTHER_INCOME_EST) : '',
    totalRev: row.TOTAL_REV_EST != null ? String(row.TOTAL_REV_EST) : '',
    totalExp: row.TOTAL_EXP_EST != null ? String(row.TOTAL_EXP_EST) : '',
    voyageEarn: row.VOYAGE_EARN_EST != null ? String(row.VOYAGE_EARN_EST) : '',
    profitPerDay: row.PROFIT_PER_DAY_EST != null ? String(row.PROFIT_PER_DAY_EST) : '',
    exchangeCurrency: row.EXCHANGE_CURRENCY || 'USD',
    exchangeRate: row.EXCHANGE_RATE != null ? String(row.EXCHANGE_RATE) : '1',
    tcDeliveryPort: row.TC_PORT_DELIVERY ?? '',
    tcRedeliveryPort: row.TC_PORT_REDELIVERY ?? '',
    tcCpNumber: row.TC_CP_NUMBER ?? '',
    ballastBonus: row.BALLAST_BONUS_AMT != null ? String(row.BALLAST_BONUS_AMT) : '',
    nettHireInvoice: row.NET_HIRE_AMT != null ? String(row.NET_HIRE_AMT) : '',
    // Worksheet vendor pickers (updatecost_sheet_tc.php selAddCommVendor / selBroCommVendor / selESTtcVendor).
    addCommVendor: vendorCode(row.ADD_COMM_VENDOR),
    brokerCommVendor: vendorCode(row.BROKER_COMM_VENDOR),
    ttlRevVendor: vendorCode(row.TTL_REV_VENDOR),
    tcCpDate: formatDateDMY(row.TC_CP_DATE),
    tcFinalHireage: row.TC_FINAL_HIERAGE != null ? String(row.TC_FINAL_HIERAGE) : '',
    tcFinalVendor: row.TC_FINAL_HIERAGE_VENDOR != null ? String(row.TC_FINAL_HIERAGE_VENDOR) : '',
    tcOffHireCveMonth: row.TC_CVE_MONTH_OFFHIRE != null ? String(row.TC_CVE_MONTH_OFFHIRE) : '',
    tcOffHireCveAmt: row.TC_CVE_AMOUNT_OFFHIRE != null ? String(row.TC_CVE_AMOUNT_OFFHIRE) : '',
    tcBunkerOnOwner: row.TC_BUNKERS_ON_OWNER != null ? String(row.TC_BUNKERS_ON_OWNER) : '',
    tcLessOffHire: row.TC_OFF_HIRE != null ? String(row.TC_OFF_HIRE) : '',
    tcIlohc: row.TXT_ILOHC_TC != null ? String(row.TXT_ILOHC_TC) : '',
    awrpCost: row.AWRPCOST != null ? String(row.AWRPCOST) : '',
    ilohcAmt: '',
    hireIncome: '',
  };
}

function bunkerGridTotal(rows = []) {
  return rows.reduce((sum, row) => {
    const qty = Number(row.qty);
    const price = Number(row.price);
    const amount = Number(row.amount);
    if (Number.isFinite(amount) && amount !== 0 && (!Number.isFinite(qty) || !Number.isFinite(price))) {
      return sum + amount;
    }
    const q = Number.isFinite(qty) ? qty : 0;
    const p = Number.isFinite(price) ? price : 0;
    // PHP sums the txtDelAmount / txtReDelAmount boxes, each qty × price rounded to 2 decimals.
    return sum + Number((q * p).toFixed(2));
  }, 0);
}

/** True when bunker grid has real qty/price/amount (grade alone is not enough). */
function hasBunkerGridData(rows = []) {
  return Array.isArray(rows) && rows.some((row) => {
    const qty = Number(row.qty);
    const price = Number(row.price);
    const amount = Number(row.amount);
    return (Number.isFinite(qty) && qty !== 0)
      || (Number.isFinite(price) && price !== 0)
      || (Number.isFinite(amount) && amount !== 0);
  });
}

function offHireBunkerTotal(row = {}) {
  const bunkers = Array.isArray(row.bunkers) ? row.bunkers : [];
  return bunkers.reduce((sum, bunker) => {
    const qty = Number(bunker.qty);
    const price = Number(bunker.price);
    const fromQtyPrice = (Number.isFinite(qty) ? qty : 0) * (Number.isFinite(price) ? price : 0);
    if (fromQtyPrice) return sum + fromQtyPrice;
    const amount = Number(bunker.amount);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);
}

/**
 * P&L helpers aligned with php/updatetcestimatecal.php getFinalCalculation.
 * Hire income from hirePeriods (or dailyGrossHire × tcDays fallback).
 * Bunker diff = delivery total − redelivery total.
 * CVE amount = (cveMonth / 30) × utilisationDays when cveMonth is set.
 */
function calcTcPeriodTotals(input = {}) {
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  // Hire-currency X-RATE (owner PR #32), same rule as frontend calcTcTotals; omitted → 1.
  const xrate = resolveXRate(input.exchangeRate ?? 1);

  let hireIncome = 0;
  let tcDays = 0;
  const hirePeriods = Array.isArray(input.hirePeriods) ? input.hirePeriods : [];
  const resolvedPeriods = hirePeriods.map((period) => {
    // PHP getFinalCalculation always recomputes TC days from del/redel dates when present.
    let days = num(period.days);
    const hasDel = hasDateValue(period.delDate);
    const hasReDel = hasDateValue(period.reDelDate);
    if (hasDel && hasReDel) {
      // Legacy getTimeDiff rounds days to 5 decimals (updatecost_sheet_tc.php:1993).
      days = Number(daysBetween(period.reDelDate, period.delDate).toFixed(5));
    }
    const hireRate = num(period.hireRate);
    const amount = hireRate * days * xrate;
    // PHP sums the txtHireAmt fields, which hold each row's amount rounded to 2 decimals.
    hireIncome += Number(amount.toFixed(2));
    tcDays += days;
    return {
      ...period,
      days: days ? days.toFixed(4) : (days === 0 && hasDel && hasReDel ? '0.0000' : ''),
      amount: amount.toFixed(2),
    };
  });

  if (!hirePeriods.length) {
    tcDays = num(input.tcDays);
    // dailyGrossHire is already USD (HIRE_FIX_PER × EXCHANGE_RATE); do not multiply again.
    hireIncome = num(input.dailyGrossHire) * tcDays;
  }

  const ballastBonus = num(input.ballastBonus ?? input.ballastBonusAmt) * xrate;
  const commissionBase = hireIncome + ballastBonus;
  const addCommPct = num(input.addCommPct);
  const brokerCommPct = num(input.brokerCommPct);
  const addCommAmt = (commissionBase * addCommPct) / 100;
  const brokerCommAmt = (commissionBase * brokerCommPct) / 100;
  const nettHire = hireIncome - addCommAmt - brokerCommAmt;
  const nettRev = hireIncome + ballastBonus - addCommAmt - brokerCommAmt;

  let delTotal = 0;
  let reDelTotal = 0;
  const delHfoAmt = num(input.delHfoMt) * num(input.delHfoUsd);
  const delMdoAmt = num(input.delMgoMt) * num(input.delMgoUsd);
  const reDelHfoAmt = num(input.reDelHfoMt) * num(input.reDelHfoUsd);
  const reDelMdoAmt = num(input.reDelMgoMt) * num(input.reDelMgoUsd);
  if (hasBunkerGridData(input.deliveryBunkers)) {
    delTotal = bunkerGridTotal(input.deliveryBunkers);
  } else {
    delTotal = delHfoAmt + delMdoAmt;
  }
  if (hasBunkerGridData(input.redeliveryBunkers)) {
    reDelTotal = bunkerGridTotal(input.redeliveryBunkers);
  } else {
    reDelTotal = reDelHfoAmt + reDelMdoAmt;
  }
  const bunkerDiffAmt = delTotal - reDelTotal;

  let offHireDays = 0;
  let lessOffHire = num(input.lessOffHire);
  const offHires = Array.isArray(input.offHires) ? input.offHires : [];
  if (offHires.length) {
    lessOffHire = 0;
    for (const row of offHires) {
      let days = num(row.days);
      const hasFrom = hasDateValue(row.from);
      const hasTo = hasDateValue(row.to);
      // PHP getTimeDiff requires both dates and rounds to 5 decimals (updatecost_sheet_tc.php:2135);
      // amount can still use manual days×rate.
      if (hasFrom && hasTo) {
        days = Number(daysBetween(row.to, row.from).toFixed(5));
      }
      // Utilisation off-hire days only when From is filled and timediff is computed (both dates).
      if (hasFrom && hasTo) {
        offHireDays += days;
      }
      const bunkerAmt = offHireBunkerTotal(row);
      // PHP: second loop always adds bunkers; first loop adds them again when From is set.
      // Hire portion is hire-currency; bunkers stay USD.
      // PHP sums txtOffHireAmt = Days box (4 decimals when dated) × rate, rounded to 2 decimals.
      const amountDays = hasFrom && hasTo ? Number(days.toFixed(4)) : days;
      lessOffHire += Number((amountDays * num(row.hireRate) * xrate).toFixed(2)) + bunkerAmt;
      if (hasFrom) {
        lessOffHire += bunkerAmt;
      }
    }
  }

  const utilisationDays = tcDays - offHireDays;
  const netTcDays = utilisationDays;
  const netHirePerDay = netTcDays > 0 ? nettRev / netTcDays : 0;
  const hasCveMonth = input.cveMonth != null && String(input.cveMonth).trim() !== '';
  // PHP: empty txtCVEM → CVE amount 0 (do not keep a stale CVE_EST).
  const cveMonth = num(input.cveMonth);
  const cveRaw = hasCveMonth
    ? (cveMonth / 30) * utilisationDays
    : (input.cveMonth != null ? 0 : num(input.cve));
  const cve = cveRaw * xrate;
  const otherIncome = num(input.otherIncome);
  const ilohcAmt = num(input.ilohcAmt ?? input.ilohcUsd) * xrate;
  // PHP reads Less Off hire, CVE and Bunker Difference back from their 2-decimal fields.
  const round2 = (v) => Number(v.toFixed(2));
  const nettHireInvoice = nettRev - round2(lessOffHire) + round2(cve) + round2(bunkerDiffAmt) + ilohcAmt;
  const totalRev = nettHireInvoice + otherIncome;
  const totalExp = num(input.totalExp);
  // PHP: TC Earnings = Total Rev box − Total Expenses box; Profit/Day = that ÷ Utilisation Days box (4 decimals).
  const voyageEarn = round2(totalRev) - round2(totalExp);
  const utilisationBox = Number(utilisationDays.toFixed(4));
  const profitPerDay = utilisationBox ? round2(voyageEarn) / utilisationBox : 0;

  return {
    hirePeriods: resolvedPeriods,
    hireIncome: hireIncome.toFixed(2),
    tcDays: String(Number(tcDays.toFixed(4))),
    offHireDays: String(Number(offHireDays.toFixed(4))),
    utilisationDays: String(Number(utilisationDays.toFixed(4))),
    netTcDays: String(Number(netTcDays.toFixed(4))),
    netHirePerDay: netHirePerDay.toFixed(2),
    delHfoAmt: delHfoAmt.toFixed(2),
    delMdoAmt: delMdoAmt.toFixed(2),
    reDelHfoAmt: reDelHfoAmt.toFixed(2),
    reDelMdoAmt: reDelMdoAmt.toFixed(2),
    delBunkerTotal: delTotal.toFixed(2),
    reDelBunkerTotal: reDelTotal.toFixed(2),
    bunkerDiffAmt: bunkerDiffAmt.toFixed(2),
    addCommAmt: addCommAmt.toFixed(2),
    brokerCommAmt: brokerCommAmt.toFixed(2),
    nettHire: nettHire.toFixed(2),
    nettRev: nettRev.toFixed(2),
    lessOffHire: lessOffHire.toFixed(2),
    cve: cve.toFixed(2),
    cveMonth: hasCveMonth ? String(input.cveMonth) : '',
    ballastBonus: ballastBonus.toFixed(2),
    ilohcAmt: ilohcAmt.toFixed(2),
    nettHireInvoice: nettHireInvoice.toFixed(2),
    totalRev: totalRev.toFixed(2),
    voyageEarn: voyageEarn.toFixed(2),
    profitPerDay: profitPerDay.toFixed(2),
  };
}

// Add Period (Extension): each extension prices its own rows with its own terms (X-rate, ballast, CVE/month,
// ILOHC, AD Comm, brokerage); TC-level bunkers, other income and expenses stay on period 1. Totals add the periods.
const EXTENSION_SUM_KEYS = ['hireIncome', 'tcDays', 'offHireDays', 'utilisationDays', 'ballastBonus', 'addCommAmt',
  'brokerCommAmt', 'nettHire', 'nettRev', 'lessOffHire', 'cve', 'ilohcAmt', 'nettHireInvoice'];

export function calcTcTotals(input = {}) {
  const base = calcTcPeriodTotals(input);
  const extensions = Array.isArray(input.extensionPeriods) ? input.extensionPeriods : [];
  if (!extensions.length) return base;
  const parts = extensions.map((period) => calcTcPeriodTotals({
    ...period,
    hirePeriods: Array.isArray(period.hirePeriods) ? period.hirePeriods : [],
    offHires: Array.isArray(period.offHires) ? period.offHires : [],
    deliveryBunkers: [],
    redeliveryBunkers: [],
    otherIncome: 0,
    totalExp: 0,
  }));
  const sum = (key) => [base, ...parts].reduce((s, part) => s + (Number(part[key]) || 0), 0);
  const round2 = (v) => Number(v.toFixed(2));
  const days4 = (v) => String(Number(v.toFixed(4)));
  const utilisationDays = sum('utilisationDays');
  const nettRev = sum('nettRev');
  const nettHireInvoice = sum('nettHireInvoice');
  const totalRev = nettHireInvoice + (Number(input.otherIncome) || 0);
  const voyageEarn = round2(totalRev) - round2(Number(input.totalExp) || 0);
  const utilisationBox = Number(utilisationDays.toFixed(4));
  const combined = {};
  for (const key of EXTENSION_SUM_KEYS) combined[key] = sum(key).toFixed(2);
  return {
    ...base,
    ...combined,
    tcDays: days4(sum('tcDays')),
    offHireDays: days4(sum('offHireDays')),
    utilisationDays: days4(utilisationDays),
    netTcDays: days4(utilisationDays),
    netHirePerDay: (utilisationDays > 0 ? nettRev / utilisationDays : 0).toFixed(2),
    nettHireInvoice: nettHireInvoice.toFixed(2),
    totalRev: totalRev.toFixed(2),
    voyageEarn: voyageEarn.toFixed(2),
    profitPerDay: (utilisationBox ? round2(voyageEarn) / utilisationBox : 0).toFixed(2),
    extensionPeriods: parts,
  };
}

/**
 * One format for a Trip Schedule / Off Hire date ('dd-mm-yyyy HH:MM', as a saved row reads back), '' for an empty
 * date or the 1970-01-01 placeholder toDbDate writes for it. Accepts dd-mm-yyyy, dd-mm-yyyy HH:MM, ISO date and
 * ISO date-time input.
 */
export function canonicalTcDateTime(value) {
  if (value == null || !String(value).trim()) return '';
  const iso = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  const stored = iso ? `${iso[1]}-${iso[2]}-${iso[3]} ${iso[4]}:${iso[5]}:00` : toDbDate(value, true);
  if (stored.startsWith('1970-01-01')) return '';
  // An impossible date (31-02-2026, 25:00) is not a date: '' rather than the day JavaScript would roll it to.
  const parts = stored.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  if (!parts) return '';
  const [y, mo, d, hh, mi] = parts.slice(1).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d || hh > 23 || mi > 59) return '';
  return `${parts[3]}-${parts[2]}-${parts[1]} ${parts[4]}:${parts[5]}`;
}

/**
 * A number as a DECIMAL(p, scale) column stores it: rounded half away from zero at `scale`, as MySQL and MariaDB
 * round, as a fixed-point string ('1.005' at scale 2 is '1.01'). '' for empty; any other text is returned as is.
 */
export function roundToColumnScale(value, scale) {
  const text = String(value ?? '').trim();
  const m = text.match(/^(-?)(\d*)(?:\.(\d*))?$/);
  if (!text || !m || (!m[2] && !m[3])) return text;
  const [, sign, whole, frac = ''] = m;
  const padded = frac.padEnd(scale + 1, '0');
  let n = BigInt((whole || '0') + padded.slice(0, scale));
  if (Number(padded[scale]) >= 5) n += 1n;
  const digits = n.toString().padStart(scale + 1, '0');
  const out = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  return sign && n !== 0n ? `-${out}` : out;
}

/** Trip Schedule / Off Hire rows a save writes to chartering_estimate_tc_slave8 / slave3 (empty rows are skipped). */
export const isSavedHirePeriodRow = (row = {}) => Boolean(row.delDate || row.reDelDate || row.hireRate);
export const isSavedTcOffHireRow = (row = {}) => !isBlankOffHireRow(row);

/** Add Period (Extension) blocks as saved: TC Terms plus the rows the save writes for them. */
export function normalizeTcPeriodExtensions(list) {
  return (Array.isArray(list) ? list : []).map((period = {}) => ({
    terms: period.terms && typeof period.terms === 'object' ? period.terms : {},
    hirePeriods: (period.hirePeriods || []).filter(isSavedHirePeriodRow),
    offHires: (period.offHires || []).filter(isSavedTcOffHireRow),
  }));
}

/** calcTcTotals input for each extension: its own X-RATE, ballast, CVE/month, ILOHC, AD Comm and brokerage. */
export function tcExtensionCalcInputs(extensions = []) {
  return (extensions || []).map(({ terms = {}, hirePeriods = [], offHires = [] }) => ({
    exchangeRate: terms.exchangeRate ?? 1,
    ballastBonus: terms.ballastBonus ?? '',
    cveMonth: terms.cveMonth ?? '',
    ilohcAmt: terms.ilohcUsd ?? '',
    addCommPct: terms.addComm ?? '',
    brokerCommPct: terms.brokerComm ?? '',
    hirePeriods,
    offHires,
  }));
}

/**
 * Split loaded slave8 / slave3 rows back into Period 1 and the saved extensions. Extension rows are
 * the last rows of each table; if they no longer match what was saved (e.g. Legacy edited the TC),
 * every row stays in Period 1 and the extensions are dropped, because Legacy has no periods.
 */
/** Saved Add Period (Extension) blocks from TC_PERIOD_EXT_JSON; [] when absent or unreadable. */
export function parseTcPeriodExtensions(raw) {
  try {
    const stored = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : null;
    return normalizeTcPeriodExtensions(stored?.periods);
  } catch {
    return [];
  }
}

export function splitTcPeriodExtensions({ hirePeriods = [], offHires = [] } = {}, raw = null) {
  const periods = parseTcPeriodExtensions(raw);
  const none = { hirePeriods, offHires, tcPeriodExtensions: [] };
  if (!periods.length) return none;
  const extHire = periods.reduce((n, p) => n + p.hirePeriods.length, 0);
  const extOff = periods.reduce((n, p) => n + p.offHires.length, 0);
  if (hirePeriods.length < extHire || offHires.length < extOff) return none;
  // Compare as the columns store them: HIRE_RATE DECIMAL(12,2), OFF_DAYS DECIMAL(12,4), OFF_REASON trimmed by the save.
  const same = (a, b, dp = 2) => roundToColumnScale(a || 0, dp) === roundToColumnScale(b || 0, dp);
  const sameText = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
  const sameDate = (a, b) => canonicalTcDateTime(a) === canonicalTcDateTime(b);
  const hireTail = hirePeriods.slice(hirePeriods.length - extHire);
  const offTail = offHires.slice(offHires.length - extOff);
  const savedHire = periods.flatMap((p) => p.hirePeriods);
  const savedOff = periods.flatMap((p) => p.offHires);
  const hireMatches = hireTail.every((row, i) => sameDate(row.delDate, savedHire[i].delDate)
    && sameDate(row.reDelDate, savedHire[i].reDelDate) && same(row.hireRate, savedHire[i].hireRate));
  const offMatches = offTail.every((row, i) => sameText(row.reason, savedOff[i].reason)
    && sameDate(row.from, savedOff[i].from) && sameDate(row.to, savedOff[i].to)
    && same(row.hireRate, savedOff[i].hireRate) && same(row.days, savedOff[i].days, 4));
  if (!hireMatches || !offMatches) return none;
  let h = 0;
  let o = 0;
  return {
    hirePeriods: hirePeriods.slice(0, hirePeriods.length - extHire),
    offHires: offHires.slice(0, offHires.length - extOff),
    tcPeriodExtensions: periods.map((p) => {
      const period = {
        terms: p.terms,
        hirePeriods: hireTail.slice(h, h + p.hirePeriods.length),
        offHires: offTail.slice(o, o + p.offHires.length),
      };
      h += p.hirePeriods.length;
      o += p.offHires.length;
      return period;
    }),
  };
}
