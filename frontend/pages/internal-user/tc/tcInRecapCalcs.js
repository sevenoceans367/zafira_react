import {
  daysBetween,
  hasDateValue,
  parseTcDate,
  resolveXRate,
  withMidnightTime,
} from '../../../services/tcEstimates.js';
import { formatDaysRateAmount, resolveBunkerProductAmount } from './tcPeriodAmounts.js';

export { resolveXRate };

/** Legacy getTimeDiff (updatecost_sheet_tc.php:1983): date-derived days are rounded to 5 decimals. */
function legacyDays(end, start) {
  const days = daysBetween(end, start);
  return Number.isFinite(days) ? Number(days.toFixed(5)) : 0;
}

export const EMPTY_TC_IN_HIRE = {
  deliveryDate: '',
  redeliveryDate: '',
  voyageDays: '',
  dailyHire: '',
  hireage: '',
  ballastBonus: '',
  grossHireage: '',
  addCommPct: '',
  addCommAmt: '',
  addCommVendor: '',
  brokerCommPct: '',
  brokerCommAmt: '',
  brokerVendor: '',
  nettHireage: '',
  cveMonth: '',
  cveAmt: '',
  randomId: '',
};

export const EMPTY_TC_IN_BUNKER = { bunkerId: '', qty: '', price: '', amount: '', bunkerDate: '' };
export const EMPTY_TC_IN_OFF = {
  reason: '',
  from: '',
  to: '',
  days: '',
  hireRate: '',
  amount: '',
  bunkers: [],
  bunkersOpen: false,
};

/**
 * If off-hire From/To falls inside a trip-schedule delivery→redelivery window,
 * return that leg's Hire ($/day) (may be blank). Otherwise null (no coincidence).
 */
export function matchedTripHireRateForOffHire({
  from = '',
  to = '',
  hirePeriods = [],
} = {}) {
  const anchor = parseTcDate(from) || parseTcDate(to);
  if (!anchor) return null;
  for (const period of hirePeriods || []) {
    const start = parseTcDate(period?.delDate || period?.deliveryDate);
    const end = parseTcDate(period?.reDelDate || period?.redeliveryDate);
    if (!start || !end) continue;
    if (anchor.getTime() >= start.getTime() && anchor.getTime() <= end.getTime()) {
      const rate = period?.hireRate ?? period?.dailyHire;
      return rate == null ? '' : String(rate);
    }
  }
  return null;
}

export const EMPTY_TC_IN_EXPENSE = {
  description: '',
  account: '',
  notes: '',
  addToTotal: false,
  amount: '',
  customer: '',
};
export const EMPTY_TC_IN_PRE_EXP = {
  ownerCharterer: '',
  description: '',
  amount: '',
  notes: '',
};
export const EMPTY_TC_IN_PERIOD = {
  terms: {
    // Parent-page / TcPeriodBlock keys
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
    // Legacy aliases kept for calcs / older snapshots
    laycan: '',
    hireCurrency: 'USD',
    xrate: '1',
    delPort: '',
    reDelPort: '',
    ilohc: '',
    adComm: '',
    brokerage: '',
    brokeragePaidBy: '',
  },
  hires: [{ ...EMPTY_TC_IN_HIRE }],
  offHires: [{ ...EMPTY_TC_IN_OFF }],
};

/** Blank extension period — same shape/workflow as TC Out `emptyTcPeriodExtension()`. */
export function emptyTcInPeriodExtension() {
  return {
    terms: {
      ...EMPTY_TC_IN_PERIOD.terms,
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
      hireCurrency: 'USD',
      xrate: '1',
      delPort: '',
      reDelPort: '',
      ilohc: '',
      adComm: '',
      brokerage: '',
      brokeragePaidBy: '',
    },
    hires: [{ ...EMPTY_TC_IN_HIRE }],
    offHires: [{ ...EMPTY_TC_IN_OFF }],
  };
}

/** Prefer the first defined value (including empty string / 0) so clears are not restored from aliases. */
function pickDefined(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null) return value;
  }
  return '';
}

function hasOwnKeys(obj, keys) {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(obj, key));
}

/**
 * Period fields that were supplied (including '') win; only fall back to draft-level
 * when the period omitted the field entirely.
 */
function syncFieldFromPeriodOrDraft(rawTerms, keys, normalizedValue, draftFallback) {
  if (hasOwnKeys(rawTerms, keys)) return normalizedValue;
  return pickDefined(draftFallback, normalizedValue);
}

/** Normalize period terms so TcPeriodBlock + calcs share one shape. */
export function normalizeTcInTerms(terms = {}) {
  // Currency keeps prior truthy fallback (empty primary still yields hireCurrency / USD).
  const exchangeCurrency = terms.exchangeCurrency || terms.hireCurrency || 'USD';
  const exchangeRate = terms.exchangeRate ?? terms.xrate ?? '1';
  const delRangePort = pickDefined(terms.delRangePort, terms.delPort);
  const reDelRange = pickDefined(terms.reDelRange, terms.reDelPort);
  const ilohcUsd = pickDefined(terms.ilohcUsd, terms.ilohc);
  const addComm = pickDefined(terms.addComm, terms.adComm);
  const brokerComm = pickDefined(terms.brokerComm, terms.brokerage);
  const broCommPayable = pickDefined(terms.broCommPayable, terms.brokeragePaidBy);
  return {
    ...EMPTY_TC_IN_PERIOD.terms,
    ...terms,
    laycanFrom: pickDefined(terms.laycanFrom),
    laycanTo: pickDefined(terms.laycanTo),
    exchangeCurrency,
    exchangeRate,
    delRangePort,
    reDelRange,
    ballastBonus: pickDefined(terms.ballastBonus),
    cveMonth: pickDefined(terms.cveMonth),
    ilohcUsd,
    addComm,
    brokerComm,
    broCommPayable,
    hireCurrency: exchangeCurrency,
    xrate: exchangeRate,
    delPort: delRangePort,
    reDelPort: reDelRange,
    ilohc: ilohcUsd,
    adComm: addComm,
    brokerage: brokerComm,
    brokeragePaidBy: broCommPayable,
  };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function resolveHireRow(row = {}, _opts = {}) {
  let voyageDays = num(row.voyageDays);
  // PHP getFinalCalculation overwrites txtTCdays from the date pair. A stored day
  // count cannot disagree with that span, including when a caller passes keepDays.
  if (hasDateValue(row.deliveryDate) && hasDateValue(row.redeliveryDate)) {
    voyageDays = legacyDays(row.redeliveryDate, row.deliveryDate);
  }
  const dailyHire = num(row.dailyHire);
  // PHP hireage_amt = (daily hire × tcdays).toFixed(2); gross, AD Comm and brokerage use that rounded value.
  const hireage = Number((dailyHire * voyageDays).toFixed(2));
  const ballastBonus = num(row.ballastBonus);
  const grossHireage = hireage + ballastBonus;
  const addCommPct = num(row.addCommPct);
  const brokerCommPct = num(row.brokerCommPct);
  const addCommAmt = (grossHireage * addCommPct) / 100;
  const brokerCommAmt = (hireage * brokerCommPct) / 100;
  const nettHireage = grossHireage - addCommAmt - brokerCommAmt;
  const cveMonth = num(row.cveMonth);
  const cveAmt = ((cveMonth * 12) / 365) * voyageDays;
  return {
    ...row,
    voyageDays: voyageDays ? String(Number(voyageDays.toFixed(4))) : '',
    hireage: hireage.toFixed(2),
    grossHireage: grossHireage.toFixed(2),
    addCommAmt: addCommAmt.toFixed(2),
    brokerCommAmt: brokerCommAmt.toFixed(2),
    nettHireage: nettHireage.toFixed(2),
    cveAmt: cveAmt.toFixed(2),
  };
}

// TC Terms key (and its alias) → the per-leg input Legacy reads in getFinalCalculation.
const TERM_TO_LEG = [
  { keys: ['addComm', 'adComm'], leg: 'addCommPct' }, // txtHireargePercent_
  { keys: ['brokerComm', 'brokerage'], leg: 'brokerCommPct' }, // txtHireargeBroPercent_
  { keys: ['cveMonth'], leg: 'cveMonth' }, // txtTCHireargeCVE_
  { keys: ['ballastBonus'], leg: 'ballastBonus', firstLegOnly: true }, // txtBallastBonus_
];

/**
 * The popup shows AD Comm, Brokerage, CVE/Month and Ballast Bonus once, in TC Terms, but
 * Legacy computes them per Trip Schedule leg (updatetcestimatecal.php:1813-1849). Copy the
 * terms onto every leg so Final TC In Hireage and the saved slave2 rows use them.
 * Ballast is a lump sum, so only the first leg carries it.
 * With `onlyPresent`, a term absent from `terms` leaves the leg value alone.
 */
export function applyTcInTermsToHires(hires = [], terms = {}, { onlyPresent = false } = {}) {
  const rawTerms = terms || {};
  const normalized = normalizeTcInTerms(rawTerms);
  return (hires || []).map((row, index) => {
    const next = { ...row };
    for (const { keys, leg, firstLegOnly } of TERM_TO_LEG) {
      if (onlyPresent && !hasOwnKeys(rawTerms, keys)) continue;
      const value = normalized[keys[0]] ?? '';
      next[leg] = firstLegOnly && index > 0 ? '' : value;
    }
    return resolveHireRow(next);
  });
}

/** CVE/Month edit only (kept for callers that patch one term). */
export function applyTcInCveMonthToHires(hires = [], cveMonth = '') {
  return (hires || []).map((row) => resolveHireRow({ ...row, cveMonth }, { keepDays: true }));
}

export function bunkerAmount(row = {}) {
  return resolveBunkerProductAmount(row.qty, row.price, { priorAmount: row.amount });
}

export function bunkerRowHasValues(row = {}) {
  return Boolean(
    String(row.bunkerId || '').trim()
    || String(row.qty || '').trim()
    || String(row.price || '').trim()
    || String(row.amount || '').trim(),
  );
}

/** Same as TC Out: copy delivery bunker lines onto redelivery (dates use redelivery). */
export function copyDeliveryBunkersToRedelivery(deliveryRows = [], reDelDate = '') {
  return syncRedeliveryFromDelivery(deliveryRows, [], reDelDate);
}

function sameBunkerLine(prev, row) {
  if (!prev) return false;
  const prevId = String(prev.bunkerId || '').trim();
  const nextId = String(row.bunkerId || '').trim();
  if (prevId || nextId) return prevId === nextId;
  return String(prev.gradeName || '') === String(row.gradeName || '');
}

/**
 * Mirror delivery grade and quantity onto redelivery.
 * Keep an existing redelivery price (including 0) and date for the same grade.
 * PHP stores the two prices independently; a delivery qty edit must not reset price.
 */
export function syncRedeliveryFromDelivery(deliveryRows = [], existingRows = [], reDelDate = '') {
  const source = deliveryRows?.length ? deliveryRows : [{ ...EMPTY_TC_IN_BUNKER }];
  const existing = Array.isArray(existingRows) ? existingRows : [];
  const used = new Set();
  return source.map((row) => {
    const prevIndex = existing.findIndex((prev, index) => !used.has(index) && sameBunkerLine(prev, row));
    const prev = prevIndex >= 0 ? existing[prevIndex] : null;
    if (prevIndex >= 0) used.add(prevIndex);
    const prevPrice = prev ? prev.price : undefined;
    const keepPrice = prev && prevPrice != null && String(prevPrice).trim() !== '';
    const price = keepPrice ? prevPrice : (row.price || '');
    const bunkerDate = prev && String(prev.bunkerDate || '').trim() !== ''
      ? prev.bunkerDate
      : (reDelDate || '');
    const next = {
      ...EMPTY_TC_IN_BUNKER,
      bunkerId: row.bunkerId != null && String(row.bunkerId).trim() !== '' ? String(row.bunkerId) : '',
      gradeName: row.gradeName || '',
      qty: row.qty || '',
      price,
      bunkerDate,
    };
    next.amount = bunkerAmount(next);
    return next;
  });
}

/**
 * TC In Less Off Hire (updatetcestimatecal.php:1852-1906), shared by Final TC In Hireage
 * and the popup so both use one rule. Hire-currency parts scale by X-RATE (PR #32).
 */
export function resolveTcInOffHire(tcIn = {}, offHireRows = tcIn.offHires || [], xrate = 1) {
  let offHireDays = 0;
  let offHireAmt = 0;
  let ownerBunker = 0;
  let hasBunkerRows = false;
  const offHires = (offHireRows || []).map((row) => {
    let days = num(row.days);
    const dated = hasDateValue(row.from) && hasDateValue(row.to);
    if (dated) {
      days = legacyDays(row.to, row.from);
    }
    const amount = days * num(row.hireRate) * xrate;
    // OffhireDays = txtTCOffHireDays_*.sum(): the Days boxes (4 decimals when dated); typed days count too.
    offHireDays += dated ? Number(days.toFixed(4)) : days;
    // PHP sums txtTCOffHireAmt, each row rounded to 2 decimals.
    offHireAmt += Number(amount.toFixed(2));
    if (Array.isArray(row.bunkers) && row.bunkers.length) {
      hasBunkerRows = true;
      for (const bunker of row.bunkers) {
        // ChkOFFHireCal: only owner's-account bunkers reduce hire.
        if (bunker.onOwner || bunker.calc) {
          ownerBunker += (num(bunker.qty) * num(bunker.price)) || num(bunker.amount);
        }
      }
    }
    return {
      ...row,
      days: days ? String(Number(days.toFixed(4))) : '',
      amount: amount.toFixed(2),
    };
  });
  // Stored total only when no bunker rows are loaded (relational legacy load has none).
  if (!hasBunkerRows) ownerBunker = num(tcIn.bunkerOnOwner);
  const offHireCveMonth = num(tcIn.offHireCveMonth);
  const offHireCveAmt = ((offHireCveMonth * 12) / 365) * Number(offHireDays.toFixed(2)) * xrate;
  return {
    offHires,
    offHireDays,
    offHireAmt,
    offHireCveAmt,
    ownerBunker,
    lessOffHire: offHireAmt + offHireCveAmt + ownerBunker,
    bunkerOnOwner: hasBunkerRows
      ? (ownerBunker ? ownerBunker.toFixed(2) : '')
      : (tcIn.bunkerOnOwner || ''),
  };
}

/**
 * Add Period (Extension) blocks. Each one is extra Trip Schedule legs and off-hire rows priced with its
 * own TC Terms, as Legacy prices every leg from its own inputs (updatetcestimatecal.php:1813-1849).
 * TC In bunkers, AWRP and Off-Hire CVE/month stay on the recap; the CVE/month also prices extension off-hire.
 */
export function calcTcInExtensionPeriods(tcIn = {}) {
  return (tcIn.periods || []).slice(1).map((period) => {
    const terms = normalizeTcInTerms(period.terms || {});
    const xrate = resolveXRate(terms.exchangeRate);
    const hires = applyTcInTermsToHires(period.hires || [], terms);
    const off = resolveTcInOffHire({ offHireCveMonth: tcIn.offHireCveMonth }, period.offHires || [], xrate);
    const nettPlusCve = hires.reduce((s, r) => s + num(r.nettHireage) + num(r.cveAmt), 0) * xrate;
    return {
      ...period,
      terms,
      hires,
      offHires: off.offHires,
      xrate,
      hirePayable: nettPlusCve + (num(terms.ilohcUsd) * xrate),
      tripHire: hires.reduce((s, r) => s + num(r.hireage), 0) * xrate,
      tripDays: hires.reduce((s, r) => s + num(r.voyageDays), 0),
      offHireDays: off.offHireDays,
      offHireAmt: off.offHireAmt,
      offHireCveAmt: off.offHireCveAmt,
      ownerBunker: off.ownerBunker,
      lessOffHire: off.lessOffHire,
    };
  });
}

/** Extension legs carry their period's terms, so the saved JSON and Legacy leg rows match the totals. */
export function withResolvedTcInExtensions(tcIn = {}) {
  if (!(tcIn.periods || []).length) return tcIn;
  const extensions = calcTcInExtensionPeriods(tcIn);
  return {
    ...tcIn,
    periods: [tcIn.periods[0], ...extensions.map(({ terms, hires, offHires }, index) => ({
      ...tcIn.periods[index + 1],
      terms,
      hires,
      offHires,
    }))],
  };
}

export function calcTcInFinalHireage(tcIn = {}) {
  const period = (tcIn.periods && tcIn.periods[0]) || null;
  const terms = period?.terms || tcIn.terms || {};
  const xrate = resolveXRate(terms.exchangeRate ?? terms.xrate ?? tcIn.exchangeRate ?? 1);
  const hires = (tcIn.hires || []).map(resolveHireRow);
  // PHP sums the txtTCDelAmount / txtTCReDelAmount boxes, each qty × price rounded to 2 decimals.
  const delTotal = (tcIn.deliveryBunkers || []).reduce((s, r) => s + Number((num(r.qty) * num(r.price)).toFixed(2)), 0);
  const reDelTotal = (tcIn.redeliveryBunkers || []).reduce((s, r) => s + Number((num(r.qty) * num(r.price)).toFixed(2)), 0);
  const off = resolveTcInOffHire(tcIn, tcIn.offHires || [], xrate);
  const extensions = calcTcInExtensionPeriods(tcIn);
  const extSum = (key) => extensions.reduce((s, p) => s + p[key], 0);
  const nettPlusCve = hires.reduce((s, r) => s + num(r.nettHireage) + num(r.cveAmt), 0) * xrate;
  const hirePayable = nettPlusCve + num(tcIn.awrpCost) + (num(tcIn.ilohc) * xrate) + extSum('hirePayable');
  // Legacy prices Off-Hire CVE once, on all off-hire days rounded to 2 decimals (updatetcestimatecal.php:1894-1896);
  // that is exact while every period shares Period 1's X-RATE, otherwise each period uses its own.
  const offHireCveAmt = extensions.every((p) => p.xrate === xrate)
    ? ((num(tcIn.offHireCveMonth) * 12) / 365) * Number((off.offHireDays + extSum('offHireDays')).toFixed(2)) * xrate
    : off.offHireCveAmt + extSum('offHireCveAmt');
  const lessOffHire = off.offHireAmt + off.ownerBunker + extSum('offHireAmt') + extSum('ownerBunker') + offHireCveAmt;
  const extOwnerBunker = extSum('ownerBunker');
  const finalHireage = hirePayable + delTotal - reDelTotal - lessOffHire;
  return {
    hirePayable: hirePayable.toFixed(2),
    bunkerDifferential: (delTotal - reDelTotal).toFixed(2),
    hires,
    deliveryBunkers: (tcIn.deliveryBunkers || []).map((r) => ({ ...r, amount: bunkerAmount(r) })),
    redeliveryBunkers: (tcIn.redeliveryBunkers || []).map((r) => ({ ...r, amount: bunkerAmount(r) })),
    offHires: off.offHires,
    // TC_BUNKERS_ON_OWNER: every period's owner's-account bunkers.
    bunkerOnOwner: extOwnerBunker
      ? (num(off.bunkerOnOwner) + extOwnerBunker).toFixed(2)
      : off.bunkerOnOwner,
    // The recap's own fallback scalar stays Period 1 only; extension bunkers always come from their rows.
    periodOneBunkerOnOwner: off.bunkerOnOwner,
    offHireCveAmt: offHireCveAmt.toFixed(2),
    lessOffHire: lessOffHire.toFixed(2),
    finalHireage: finalHireage.toFixed(2),
    extensionPeriods: extensions,
  };
}

/**
 * Popup Expenses panel. Legacy has one TC In figure, txtFinalHireargeAmt
 * (updatetcestimatecal.php:1907-1910), so Net Hire Expense is calcTcInFinalHireage on the
 * same rows; the panel only splits it into Hire Payable, Bunker Differential and Off-Hire.
 */
export function calcTcInGrossHireExpense(tcIn = {}) {
  const period = (tcIn.periods && tcIn.periods[0]) || null;
  const terms = period?.terms || tcIn.terms || {};
  const final = calcTcInFinalHireage({
    ...tcIn,
    terms,
    hires: period?.hires || tcIn.hires || [],
    offHires: period?.offHires || tcIn.offHires || [],
    ilohc: terms.ilohcUsd ?? terms.ilohc ?? tcIn.ilohc,
  });
  const { hires, offHires, extensionPeriods } = final;
  const xrate = resolveXRate(terms.exchangeRate ?? terms.xrate ?? tcIn.exchangeRate ?? 1);
  const extSum = (key) => extensionPeriods.reduce((s, p) => s + p[key], 0);

  const tripHire = hires.reduce((s, r) => s + num(r.hireage), 0) * xrate + extSum('tripHire');
  const tripDays = hires.reduce((s, r) => s + num(r.voyageDays), 0) + extSum('tripDays');
  const bunkerDifferential = num(final.bunkerDifferential);
  const lessOffHire = num(final.lessOffHire);
  // Σ(Nett Hire-age + CVE) + AWRP + ILOHC: hire payable to owners after AD Comm and brokerage.
  const totalHirePayable = num(final.hirePayable);
  const offHireDays = offHires.reduce((s, r) => s + num(r.days), 0) + extSum('offHireDays');
  const netHireExpense = num(final.finalHireage);
  const netTcDays = tripDays - offHireDays;
  const netHirePerDay = netTcDays > 0 ? netHireExpense / netTcDays : 0;

  const preTcTotal = (tcIn.preTc?.expenses || []).reduce((s, r) => s + num(r.amount), 0);
  const tcExpensesTotal = (tcIn.expenses || [])
    .filter((r) => r.addToTotal === true)
    .reduce((s, r) => s + num(r.amount), 0);
  const grossHireExpense = netHireExpense + preTcTotal + tcExpensesTotal;

  return {
    totalHirePayable: totalHirePayable.toFixed(2),
    lessOffHire: lessOffHire.toFixed(2),
    offHireCveAmt: final.offHireCveAmt,
    bunkerDifferential: bunkerDifferential.toFixed(2),
    netTcDays: netTcDays ? String(Number(netTcDays.toFixed(4))) : '0',
    netHirePerDay: netHirePerDay.toFixed(2),
    netHireExpense: netHireExpense.toFixed(2),
    preTcTotal: preTcTotal.toFixed(2),
    tcExpensesTotal: tcExpensesTotal.toFixed(2),
    grossHireExpense: grossHireExpense.toFixed(2),
    tripDays: tripDays ? String(Number(tripDays.toFixed(4))) : '0',
    tripHireAmt: tripHire.toFixed(2),
  };
}

export function syncPeriodOneToLegacy(tcIn = {}) {
  const period0 = (tcIn.periods && tcIn.periods[0]) || null;
  if (!period0) {
    return {
      ...tcIn,
      hires: (tcIn.hires || []).map(resolveHireRow),
      offHires: tcIn.offHires || [{ ...EMPTY_TC_IN_OFF }],
    };
  }
  const rawTerms = period0.terms || {};
  let terms = normalizeTcInTerms(rawTerms);
  const deliveryPort = syncFieldFromPeriodOrDraft(
    rawTerms,
    ['delRangePort', 'delPort'],
    pickDefined(terms.delRangePort, terms.delPort),
    tcIn.deliveryPort,
  );
  const redeliveryPort = syncFieldFromPeriodOrDraft(
    rawTerms,
    ['reDelRange', 'reDelPort'],
    pickDefined(terms.reDelRange, terms.reDelPort),
    tcIn.redeliveryPort,
  );
  const ilohc = syncFieldFromPeriodOrDraft(
    rawTerms,
    ['ilohcUsd', 'ilohc'],
    pickDefined(terms.ilohcUsd, terms.ilohc),
    tcIn.ilohc,
  );
  const ballastBonus = syncFieldFromPeriodOrDraft(
    rawTerms,
    ['ballastBonus'],
    pickDefined(terms.ballastBonus),
    tcIn.ballastBonus,
  );
  // Keep terms aligned with draft fallbacks when the period omitted those fields.
  if (!hasOwnKeys(rawTerms, ['ilohcUsd', 'ilohc'])) {
    terms = { ...terms, ilohcUsd: ilohc, ilohc };
  }
  if (!hasOwnKeys(rawTerms, ['ballastBonus'])) {
    terms = { ...terms, ballastBonus };
  }
  if (!hasOwnKeys(rawTerms, ['delRangePort', 'delPort'])) {
    terms = { ...terms, delRangePort: deliveryPort, delPort: deliveryPort };
  }
  if (!hasOwnKeys(rawTerms, ['reDelRange', 'reDelPort'])) {
    terms = { ...terms, reDelRange: redeliveryPort, reDelPort: redeliveryPort };
  }
  const periods = [...(tcIn.periods || [])];
  periods[0] = { ...period0, terms };
  return {
    ...tcIn,
    periods,
    terms,
    hires: (period0.hires || []).map(resolveHireRow),
    offHires: period0.offHires?.length ? period0.offHires : [{ ...EMPTY_TC_IN_OFF }],
    cpDate: tcIn.identifiers?.cpDate || tcIn.cpDate || '',
    contractRef: tcIn.contractRef || '',
    deliveryPort,
    redeliveryPort,
    ilohc,
    ballastBonus,
  };
}

/** Provenance at the fixture → Hire Recap modal boundary (not content heuristics). */
export const TC_IN_RECAP_SOURCE = {
  SYNTHETIC: 'synthetic',
  SNAPSHOT: 'snapshot',
  LEGACY: 'legacy',
  PERIOD: 'period',
};

/**
 * Persisted Hire Recap signal — ignore fixture seeds (deliveryDate / dailyHire only).
 * Aligns with backend tcInRecapHasSignal / local hasSavedTcInHires.
 */
export function hasTcInRecapSignal(tcIn) {
  if (!tcIn || typeof tcIn !== 'object') return false;
  const fh = Number(tcIn.finalHireage);
  if (Number.isFinite(fh) && fh !== 0) return true;
  const hireHits = (tcIn.hires || []).some((row) => (
    (row.hireage != null && String(row.hireage).trim() !== '' && Number(row.hireage) !== 0)
    || (row.nettHireage != null && String(row.nettHireage).trim() !== '' && Number(row.nettHireage) !== 0)
    || (row.grossHireage != null && String(row.grossHireage).trim() !== '' && Number(row.grossHireage) !== 0)
    || (row.randomId != null && String(row.randomId).trim() !== '')
  ));
  if (hireHits) return true;
  const bunkerHits = [...(tcIn.deliveryBunkers || []), ...(tcIn.redeliveryBunkers || [])]
    .some((row) => (row.qty != null && String(row.qty).trim() !== '')
      || (row.amount != null && String(row.amount).trim() !== '' && Number(row.amount) !== 0));
  if (bunkerHits) return true;
  return (tcIn.offHires || []).some((row) => (
    (row.amount != null && String(row.amount).trim() !== '' && Number(row.amount) !== 0)
    || (row.from != null && String(row.from).trim() !== '')
  ));
}

export function resolveLoadedTcInRecapSource(tcIn) {
  if (!tcIn || typeof tcIn !== 'object') return TC_IN_RECAP_SOURCE.SYNTHETIC;
  if (tcIn.recapSource) return tcIn.recapSource;
  if (tcIn.recapProvenance === 'edited' || tcIn.recapVersion || tcIn.identifiers || tcIn.periods) {
    return TC_IN_RECAP_SOURCE.SNAPSHOT;
  }
  // Untagged date/rate-only shells match emptyTcIn — not Legacy slaves.
  return hasTcInRecapSignal(tcIn) ? TC_IN_RECAP_SOURCE.LEGACY : TC_IN_RECAP_SOURCE.SYNTHETIC;
}

/** Saved/applied snapshot, signalful Legacy, or linked Period — not emptyTcIn phantoms. */
export function isRetainedTcInRecap(tcIn) {
  if (!tcIn || typeof tcIn !== 'object') return false;
  const source = resolveLoadedTcInRecapSource(tcIn);
  if (source === TC_IN_RECAP_SOURCE.SYNTHETIC) return false;
  if (source === TC_IN_RECAP_SOURCE.SNAPSHOT || source === TC_IN_RECAP_SOURCE.PERIOD) return true;
  if (source === TC_IN_RECAP_SOURCE.LEGACY) return hasTcInRecapSignal(tcIn);
  return tcIn.recapProvenance === 'edited'
    || Boolean(tcIn.recapVersion)
    || Boolean(tcIn.identifiers)
    || Boolean(tcIn.periods);
}

/** Untouched synthetic emptyTcIn must not persist as a user-applied recap. */
export function shouldIncludeTcInInPayload(tcIn) {
  if (!tcIn || typeof tcIn !== 'object') return false;
  return isRetainedTcInRecap(tcIn);
}

/**
 * Outer TC Recap Expenses sidebar: surface popup Net Hire Expense as "Net Hire In Expense".
 * Only for contract type TC in/TC out; returns null when the row must be hidden (TC out).
 * Value matches calcTcInGrossHireExpense(...).netHireExpense — additional surface, not a move.
 */
export function resolveNetHireInExpenseForContract(contractType, tcInExpenses) {
  if (String(contractType || '').toLowerCase() !== 'tcinout') return null;
  if (!shouldIncludeTcInInPayload(tcInExpenses)) return '0.00';
  return calcTcInGrossHireExpense(tcInExpenses).netHireExpense;
}

export function hasSavedTcInRecap(tcIn) {
  if (!tcIn) return false;
  if (resolveLoadedTcInRecapSource(tcIn) === TC_IN_RECAP_SOURCE.SYNTHETIC) return false;
  // Bare legacy shells without signal show Add, not Edit.
  if (isRetainedTcInRecap(tcIn)) return true;
  if (tcIn.recapVersion) return true;
  if (tcIn.identifiers || tcIn.terms || tcIn.periods || tcIn.expenses || tcIn.preTc) return true;
  return hasTcInRecapSignal(tcIn);
}

function copyParentVoyageTerms(detail = {}) {
  return {
    windForce: detail.windForce || '',
    speedLaden: detail.speedLaden || detail.speedL || '',
    speedBallast: detail.speedBallast || detail.speedB || '',
    cpSpeed: detail.cpSpeed || '',
    foConsLaden: detail.foConsLaden || '',
    doConsLaden: detail.doConsLaden || '',
    foConsBallast: detail.foConsBallast || '',
    doConsBallast: detail.doConsBallast || '',
    foConsLdg: detail.foConsLdg || '',
    doConsLdg: detail.doConsLdg || '',
    foConsDisch: detail.foConsDisch || '',
    doConsDisch: detail.doConsDisch || '',
    foConsIdle: detail.foConsIdle || '',
    doConsIdle: detail.doConsIdle || '',
    loadRate: detail.loadRate || '',
    dischRate: detail.dischRate || '',
  };
}

/** Snapshot of TC Out Vessel Particulars (same keys / labels as the parent page). */
export function copyParentParticulars(detail = {}) {
  const mastersName = detail.mastersName || detail.masterName || '';
  const vesselCode = detail.vesselCode || detail.vesselImoId || '';
  const flag = detail.flag1 || detail.flag || detail.portOfReg || '';
  const loa1 = detail.loa1 || detail.loa || '';
  const breadth = detail.breadth || detail.extremeBreadth || '';
  const grossTonn = detail.grossTonn || detail.grt || '';
  const netTonn = detail.netTonn || detail.nrt || '';
  const cargoTankCap = detail.cargoTankCap || detail.cargoTkCap || '';
  const noOfCargoPumps = detail.noOfCargoPumps || detail.noOfCargoPump || '';
  const totalSbtCap = detail.totalSbtCap || detail.sbtCap || '';
  const cargoPumpCap = detail.cargoPumpCap || detail.cargoPpCap || '';
  return {
    mastersName,
    // Legacy alias kept so older snapshots still round-trip.
    masterName: mastersName,
    vesselCode,
    imoNo: detail.imoNo || '',
    yearBuild: detail.yearBuild || detail.builtYear || '',
    flag,
    flag1: flag,
    summerDwt: detail.summerDwt || detail.dwtSummer || '',
    summerDraft: detail.summerDraft || '',
    loa1,
    loa: loa1,
    breadth,
    extremeBreadth: breadth,
    grossTonn,
    grt: grossTonn,
    netTonn,
    nrt: netTonn,
    cargoTankCap,
    cargoTkCap: cargoTankCap,
    noOfGrades: detail.noOfGrades || '',
    noOfCargoPumps,
    noOfCargoPump: noOfCargoPumps,
    totalSbtCap,
    sbtCap: totalSbtCap,
    cargoPumpCap,
    cargoPpCap: cargoPumpCap,
  };
}

/** Prefer saved snapshot values; fill blanks from parent TC Out. */
export function mergeVesselParticulars(saved = {}, detail = {}) {
  const parent = copyParentParticulars(detail);
  const out = { ...parent };
  for (const [key, value] of Object.entries(saved || {})) {
    if (value != null && String(value).trim() !== '') out[key] = value;
  }
  // Keep dual keys in sync when only one side was saved.
  const mastersName = out.mastersName || out.masterName || parent.mastersName;
  out.mastersName = mastersName;
  out.masterName = mastersName;
  out.loa1 = out.loa1 || out.loa || parent.loa1;
  out.loa = out.loa1;
  out.breadth = out.breadth || out.extremeBreadth || parent.breadth;
  out.extremeBreadth = out.breadth;
  out.grossTonn = out.grossTonn || out.grt || parent.grossTonn;
  out.grt = out.grossTonn;
  out.netTonn = out.netTonn || out.nrt || parent.netTonn;
  out.nrt = out.netTonn;
  out.flag = out.flag1 || out.flag || parent.flag;
  out.flag1 = out.flag;
  out.cargoTankCap = out.cargoTankCap || out.cargoTkCap || parent.cargoTankCap;
  out.cargoTkCap = out.cargoTankCap;
  out.noOfCargoPumps = out.noOfCargoPumps || out.noOfCargoPump || parent.noOfCargoPumps;
  out.noOfCargoPump = out.noOfCargoPumps;
  out.totalSbtCap = out.totalSbtCap || out.sbtCap || parent.totalSbtCap;
  out.sbtCap = out.totalSbtCap;
  out.cargoPumpCap = out.cargoPumpCap || out.cargoPpCap || parent.cargoPumpCap;
  out.cargoPpCap = out.cargoPumpCap;
  out.vesselCode = out.vesselCode || parent.vesselCode;
  return out;
}

/** Retained trip rows reopen as d-m-Y H:i; a date-only value shows 00:00, explicit times stay. */
function withHireTripTimes(row = {}) {
  return {
    ...EMPTY_TC_IN_HIRE,
    ...row,
    deliveryDate: withMidnightTime(row.deliveryDate),
    redeliveryDate: withMidnightTime(row.redeliveryDate),
  };
}

/** Build modal draft: prefer retained recap; else prefill from parent TC Out. */
export function buildTcInRecapDraft(detail = {}, existing = null) {
  const retained = isRetainedTcInRecap(existing);
  const hasSnapshotShape = Boolean(
    existing?.recapVersion || existing?.identifiers || existing?.periods,
  );

  if (retained && hasSnapshotShape) {
    // Primary period keeps raw terms so syncPeriodOneToLegacy can tell absent vs explicit clear.
    // Extension periods normalize immediately (sync only reads period 0).
    const periods = existing.periods?.length
      ? existing.periods.map((p, index) => {
        const terms = index === 0
          ? (p.terms || existing.terms || {})
          : normalizeTcInTerms(p.terms || existing.terms || {});
        const hires = (p.hires?.length ? p.hires : [{ ...EMPTY_TC_IN_HIRE }]).map(withHireTripTimes);
        return {
          ...EMPTY_TC_IN_PERIOD,
          ...p,
          terms,
          hires,
          offHires: (p.offHires?.length ? p.offHires : [{ ...EMPTY_TC_IN_OFF }]).map((r) => ({ ...EMPTY_TC_IN_OFF, ...r })),
        };
      })
      : [{
        ...EMPTY_TC_IN_PERIOD,
        terms: existing.terms || {},
        hires: existing.hires?.length
          ? existing.hires.map(withHireTripTimes)
          : [{ ...EMPTY_TC_IN_HIRE }],
        offHires: existing.offHires?.length
          ? existing.offHires.map((r) => ({ ...EMPTY_TC_IN_OFF, ...r }))
          : [{ ...EMPTY_TC_IN_OFF }],
      }];
    const synced = syncPeriodOneToLegacy({
      ...existing,
      periods,
      deliveryBunkers: existing.deliveryBunkers?.length
        ? existing.deliveryBunkers.map((r) => ({ ...EMPTY_TC_IN_BUNKER, ...r }))
        : [{ ...EMPTY_TC_IN_BUNKER }],
      redeliveryBunkers: existing.redeliveryBunkers?.length
        ? existing.redeliveryBunkers.map((r) => ({ ...EMPTY_TC_IN_BUNKER, ...r }))
        : [{ ...EMPTY_TC_IN_BUNKER }],
      vesselParticulars: mergeVesselParticulars(existing.vesselParticulars, detail),
    });
    // TC Terms are the popup's only AD Comm / Brokerage / CVE / Ballast inputs. Snapshots saved
    // before the legs followed them carry stale leg values, so realign the primary legs on reopen.
    // Only terms the snapshot holds are copied; ballast may come from the draft-level fallback.
    const rawTerms = periods[0].terms || {};
    const legTerms = hasOwnKeys(rawTerms, ['ballastBonus'])
      ? rawTerms
      : { ...rawTerms, ...(existing.ballastBonus != null ? { ballastBonus: synced.ballastBonus } : {}) };
    const alignedHires = applyTcInTermsToHires(synced.periods[0].hires, legTerms, { onlyPresent: true });
    const realigned = syncPeriodOneToLegacy({
      ...synced,
      periods: [{ ...synced.periods[0], hires: alignedHires }, ...synced.periods.slice(1)],
    });
    return {
      recapVersion: 1,
      recapSource: existing.recapSource || TC_IN_RECAP_SOURCE.SNAPSHOT,
      ...realigned,
    };
  }

  const hirePeriods = detail.hirePeriods?.length
    ? detail.hirePeriods
    : [{
      delDate: detail.delDateTime || detail.delDate || '',
      reDelDate: detail.reDelDateTime || detail.reDelDate || '',
      days: detail.durFixPer || '',
      hireRate: detail.hireFixPer || '',
    }];

  // Prefill TC Terms from parent TC Out; Laycan repeats TC Out; Brokerage Paid By stays blank.
  const terms = normalizeTcInTerms({
    laycanFrom: detail.laycanFrom || '',
    laycanTo: detail.laycanTo || '',
    exchangeCurrency: detail.exchangeCurrency || detail.hireCurrency || 'USD',
    exchangeRate: detail.exchangeRate || detail.xrate || '1',
    delRangePort: detail.delRangePort || '',
    reDelRange: detail.reDelRange || '',
    cveMonth: detail.cveMonth || '',
    ilohcUsd: detail.ilohcUsd || detail.ilohc || '',
    ballastBonus: detail.ballastBonus || '',
    addComm: detail.addComm || '',
    brokerComm: detail.brokerComm || '',
    broCommPayable: '',
  });

  // Copy trip schedule from parent TC Out; leave Hire ($/day) blank for manual entry.
  // Trip dates are d-m-Y H:i; a date-only parent value shows 00:00 (updatetcestimatecal.php:240).
  // Legs take AD Comm, Brokerage, CVE and Ballast from the TC Terms shown above them.
  const hires = applyTcInTermsToHires(hirePeriods.map((row) => ({
    ...EMPTY_TC_IN_HIRE,
    deliveryDate: withMidnightTime(row.delDate || row.deliveryDate),
    redeliveryDate: withMidnightTime(row.reDelDate || row.redeliveryDate),
    voyageDays: row.days || row.voyageDays || '',
    dailyHire: '',
    hireRate: '',
  })), terms);

  // Copy Off Hire (+ nested bunkers) from parent TC Out; Rate/Day follows trip schedule when dates coincide.
  const tripPeriodsForMatch = hires.map((h) => ({
    delDate: h.deliveryDate || '',
    reDelDate: h.redeliveryDate || '',
    hireRate: h.dailyHire || h.hireRate || '',
  }));
  const offHires = (detail.offHires?.length ? detail.offHires : [{ ...EMPTY_TC_IN_OFF }]).map((row) => {
    const bunkers = (row.bunkers || []).map((b) => ({
      ...EMPTY_TC_IN_BUNKER,
      ...b,
      amount: bunkerAmount(b),
    }));
    const matched = matchedTripHireRateForOffHire({
      from: row.from,
      to: row.to,
      hirePeriods: tripPeriodsForMatch,
    });
    // When dates fall in a trip leg, use that leg's Hire ($/day) (often blank until user fills it).
    // Otherwise keep the TC Out off-hire rate.
    const hireRate = matched != null
      ? matched
      : (row.hireRate || detail.hireFixPer || '');
    let days = Number(row.days) || 0;
    if (hasDateValue(row.from) && hasDateValue(row.to)) {
      days = legacyDays(row.to, row.from) || days;
    }
    return {
      ...EMPTY_TC_IN_OFF,
      ...row,
      hireRate,
      days: days ? String(Number(days.toFixed(4))) : (row.days || ''),
      amount: formatDaysRateAmount(days, hireRate, {
        priorAmount: row.amount,
        daysRaw: days ? String(Number(days.toFixed(4))) : row.days,
        rateRaw: hireRate,
      }),
      bunkers,
      bunkersOpen: bunkers.length > 0 || Boolean(row.bunkersOpen),
    };
  });

  // Copy Delivery + Redelivery bunkers from parent TC Out (same pattern as main page).
  const deliveryBunkers = (detail.deliveryBunkers?.length
    ? detail.deliveryBunkers
    : [{ ...EMPTY_TC_IN_BUNKER }]).map((r) => ({
    ...EMPTY_TC_IN_BUNKER,
    ...r,
    amount: bunkerAmount(r),
  }));
  const parentRedelivery = detail.redeliveryBunkers || [];
  const redeliveryHasValues = parentRedelivery.some(bunkerRowHasValues);
  const lastHire = (detail.hirePeriods || []).length
    ? detail.hirePeriods[detail.hirePeriods.length - 1]
    : null;
  const reDelDate = lastHire?.reDelDate || detail.reDelDate || '';
  const redeliveryBunkers = redeliveryHasValues
    ? parentRedelivery.map((r) => ({
      ...EMPTY_TC_IN_BUNKER,
      ...r,
      amount: bunkerAmount(r),
    }))
    : copyDeliveryBunkersToRedelivery(deliveryBunkers, reDelDate);

  const draft = {
    recapVersion: 1,
    identifiers: {
      contractType: 'tcin',
      businessType: detail.businessTypeName || detail.businessType || '',
      vessel: detail.vesselName || '',
      vesselType: detail.vesselType || '',
      // Copy CP Date + PIC/team from main TC Out recap (no TC No. / Est No. in popup)
      cpDate: detail.cpDate || '',
      charteringTeam: detail.charteringTeam || '',
      charteringPic: detail.charteringPic1 || detail.charteringPic || '',
      opsPic: detail.charOperation || detail.charteringPic2 || detail.opsPic || '',
    },
    cp: {
      cpType: '',
      lawArbit: '',
      headOwners: '',
      address: '',
    },
    terms,
    periods: [{
      ...EMPTY_TC_IN_PERIOD,
      terms: { ...terms },
      hires: hires.length ? hires : [{ ...EMPTY_TC_IN_HIRE }],
      offHires: offHires.length ? offHires : [{ ...EMPTY_TC_IN_OFF }],
    }],
    expenses: [{ ...EMPTY_TC_IN_EXPENSE }],
    vesselParticulars: copyParentParticulars(detail),
    preTc: {
      itinerary: {
        from: { place: '', dateTime: '', notes: '' },
        to: { place: '', dateTime: '', notes: '' },
      },
      expenses: [{ ...EMPTY_TC_IN_PRE_EXP }],
    },
    deliveryBunkers,
    redeliveryBunkers,
    voyageTerms: copyParentVoyageTerms(detail),
    additionalInfo: '',
    documents: [],
    attachmentFiles: [],
    // legacy Final Hireage fields
    hires: hires.length ? hires : [{ ...EMPTY_TC_IN_HIRE }],
    offHires: offHires.length ? offHires : [{ ...EMPTY_TC_IN_OFF }],
    cpDate: '',
    contractRef: '',
    deliveryPort: terms.delPort,
    redeliveryPort: terms.reDelPort,
    offHireCveMonth: retained ? (existing?.offHireCveMonth || '') : '',
    bunkerOnOwner: retained ? (existing?.bunkerOnOwner || '') : '',
    ilohc: terms.ilohc,
    awrpCost: retained ? (existing?.awrpCost || '') : '',
    finalVendor: retained ? (existing?.finalVendor || '') : '',
    finalHireage: retained ? (existing?.finalHireage || '0.00') : '0.00',
  };

  // Legacy / period without full snapshot shape: merge retained sections independently.
  // Hire fallback must not gate bunker/off-hire preservation (bunker-only shells).
  // Synthetic emptyTcIn must not overwrite parent trip-leg prefill.
  const retainedHires = (existing?.hires || []).filter((row) => (
    (row.deliveryDate != null && String(row.deliveryDate).trim() !== '')
    || (row.redeliveryDate != null && String(row.redeliveryDate).trim() !== '')
    || (row.dailyHire != null && String(row.dailyHire).trim() !== '')
    || (row.hireRate != null && String(row.hireRate).trim() !== '')
    || (row.randomId != null && String(row.randomId).trim() !== '')
    || (row.hireage != null && String(row.hireage).trim() !== '' && Number(row.hireage) !== 0)
  ));
  if (retained && !existing.recapVersion) {
    if (retainedHires.length) {
      draft.hires = retainedHires.map(withHireTripTimes);
      draft.periods[0].hires = draft.hires;
    }
    if (existing.deliveryBunkers?.length) {
      draft.deliveryBunkers = existing.deliveryBunkers.map((r) => ({ ...EMPTY_TC_IN_BUNKER, ...r }));
    }
    if (existing.redeliveryBunkers?.length) {
      draft.redeliveryBunkers = existing.redeliveryBunkers.map((r) => ({ ...EMPTY_TC_IN_BUNKER, ...r }));
    }
    if (existing.offHires?.length) {
      draft.offHires = existing.offHires.map((r) => ({ ...EMPTY_TC_IN_OFF, ...r }));
      draft.periods[0].offHires = draft.offHires;
    }
    draft.cpDate = existing.cpDate || draft.cpDate || '';
    draft.contractRef = existing.contractRef || draft.contractRef || '';
    draft.offHireCveMonth = existing.offHireCveMonth || draft.offHireCveMonth || '';
    draft.bunkerOnOwner = existing.bunkerOnOwner || draft.bunkerOnOwner || '';
    draft.ilohc = existing.ilohc || draft.ilohc;
    draft.awrpCost = existing.awrpCost || draft.awrpCost || '';
    draft.finalVendor = existing.finalVendor || draft.finalVendor || '';
    draft.recapSource = existing.recapSource || resolveLoadedTcInRecapSource(existing);
  }

  return draft;
}

/** Trip Schedule patch keys (TC Out names) → TC In hire row keys. */
export function mapHirePatchToTcIn(fields = {}) {
  const next = { ...fields };
  if ('delDate' in fields) next.deliveryDate = fields.delDate;
  if ('reDelDate' in fields) next.redeliveryDate = fields.reDelDate;
  if ('days' in fields) next.voyageDays = fields.days;
  if ('hireRate' in fields) next.dailyHire = fields.hireRate;
  if ('amount' in fields) next.hireage = fields.amount;
  return next;
}

/**
 * Hire Recap popup: one TC Terms edit on Period 1. AD Comm, Brokerage, CVE/Month and Ballast feed every leg, as
 * Legacy's per-leg inputs do. Only the edited term is copied, so other leg values loaded from Legacy stay as saved.
 */
export function patchTcInDraftTerms(draft, key, value) {
  const periods = [...(draft.periods || [{ ...EMPTY_TC_IN_PERIOD }])];
  const p0 = { ...(periods[0] || { ...EMPTY_TC_IN_PERIOD }) };
  p0.terms = normalizeTcInTerms({ ...(p0.terms || {}), [key]: value });
  p0.hires = applyTcInTermsToHires(p0.hires || [], { [key]: value }, { onlyPresent: true });
  periods[0] = p0;
  return syncPeriodOneToLegacy({ ...draft, terms: p0.terms, periods });
}

/** Hire Recap popup: one Period 1 Trip Schedule row edit. Days follow the dates only when a date changes. */
export function patchTcInDraftHire(draft, index, fields) {
  const periods = [...(draft.periods || [{ ...EMPTY_TC_IN_PERIOD }])];
  const p0 = { ...(periods[0] || { ...EMPTY_TC_IN_PERIOD }) };
  const hires = [...(p0.hires || [])];
  const datesChanging = ['delDate', 'reDelDate', 'deliveryDate', 'redeliveryDate']
    .some((key) => Object.prototype.hasOwnProperty.call(fields, key));
  hires[index] = resolveHireRow(
    { ...hires[index], ...mapHirePatchToTcIn(fields) },
    { keepDays: !datesChanging },
  );
  p0.hires = hires;
  // Off-hire Rate/Day is its own typed input (txtTCOffHireRate_); trip edits never rewrite it.
  periods[0] = p0;
  return syncPeriodOneToLegacy({ ...draft, periods, hires });
}

/** Hire Recap popup Apply: the recap the TC Recap form keeps (and saves) from an edited draft. */
export function finalizeTcInRecapDraft(draft) {
  const synced = withResolvedTcInExtensions(syncPeriodOneToLegacy(draft));
  const { extensionPeriods: _extensions, periodOneBunkerOnOwner, ...final } = calcTcInFinalHireage(synced);
  const gross = calcTcInGrossHireExpense(synced);
  // Persist new dropzone files as metadata in the TC In JSON snapshot (same UI as TC Out).
  const pendingDocs = (synced.attachmentFiles || []).map((f) => ({
    name: f?.name || 'Attachment',
    size: f?.size || 0,
    file: f?.name || '',
  }));
  const documents = [...(synced.documents || []), ...pendingDocs];
  return {
    ...synced,
    ...final,
    documents,
    attachmentFiles: [],
    // Period 1's owner bunkers only, or the next calculation would add the extensions' rows twice.
    bunkerOnOwner: periodOneBunkerOnOwner,
    finalHireage: final.finalHireage,
    offHireCveAmt: final.offHireCveAmt,
    lessOffHire: final.lessOffHire,
    grossHireExpense: gross.grossHireExpense,
    netHireExpense: gross.netHireExpense,
    recapVersion: 1,
    recapSource: 'snapshot',
    recapProvenance: 'edited',
  };
}
