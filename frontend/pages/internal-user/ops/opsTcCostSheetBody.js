import { VESSEL_PREFILL_KEYS } from '../tc/tcVesselPrefill.js';
import { hasDateValue } from '../../../services/tcEstimates.js';

/**
 * Worksheet header fields the save writes: the Legacy header (updateTCCostSheetDetails F:25164-25176), Ops PIC, and
 * the Spot-flow fields on the sheet row (CP Date, Laycan, voyage terms). Period Contract and Chartering Team go on
 * every row of the TC, so a tab left open must not write back values it loaded earlier.
 */
const VOYAGE_TERM_KEYS = [
  'speedLaden', 'speedBallast', 'foConsLaden', 'doConsLaden', 'foConsBallast', 'doConsBallast', 'foConsLdg', 'doConsLdg',
  'foConsDisch', 'doConsDisch', 'foConsIdle', 'doConsIdle', 'loadRate', 'dischRate',
];
const WORKSHEET_HEADER_KEYS = [
  'delRangePort', 'reDelRange', 'charterer', 'charteringTeam', 'charteringPic1', 'periodId', 'operatorId',
  'cpDate', 'laycanFrom', 'laycanTo', ...VOYAGE_TERM_KEYS,
  // Fields the TC Recap lets the user edit, editable on the worksheet too (owner rule, 9 Dec).
  'tcDate', 'cpType', 'lawArbit', 'broCommPayable', 'mastersName', 'windForce', 'cpSpeed',
  'additInform', 'vesselImoId',
];
// Picker ids; Legacy stores 0 for "none".
const WORKSHEET_HEADER_IDS = new Set(['charteringTeam', 'charteringPic1', 'periodId', 'operatorId', 'vesselImoId']);
const WORKSHEET_HEADER_NUMBERS = new Set([...VOYAGE_TERM_KEYS, 'windForce', 'cpSpeed']);

function headerValue(key, value) {
  const text = String(value ?? '').trim();
  if (WORKSHEET_HEADER_IDS.has(key) && text === '0') return '';
  // '12.50' as loaded and '12.5' as typed are the same figure.
  if (WORKSHEET_HEADER_NUMBERS.has(key) && text !== '' && Number.isFinite(Number(text))) return String(Number(text));
  return text;
}

/**
 * The header keys the user changed: a key is sent only when the form has it and its value differs from the one
 * loaded with the sheet, so the server keeps what is stored for every other field. Each key's loaded value is
 * `loadedHeader[key]`, else the loaded detail's, else the sheet GET header's (Ops PIC is `operatorId` there).
 */
function changedHeaderFields(form = {}, loadedSources = []) {
  const fields = {};
  for (const key of WORKSHEET_HEADER_KEYS) {
    if (form[key] === undefined) continue;
    const source = loadedSources.find((values) => values?.[key] !== undefined);
    if (headerValue(key, form[key]) !== headerValue(key, source?.[key])) fields[key] = form[key] ?? '';
  }
  return fields;
}

/** The six header values as loaded with the sheet, sent as `payload.loadedHeader` on every save. */
export function loadedWorksheetHeader(detail = {}) {
  // Only keys the detail carries: a key it lacks (Ops PIC) is compared against the sheet GET header instead.
  return Object.fromEntries(WORKSHEET_HEADER_KEYS
    .filter((key) => detail[key] !== undefined)
    .map((key) => [key, detail[key] == null ? '' : String(detail[key])]));
}

/** Rows with every `keys` date that is empty or the 01-01-1970 08:00 placeholder set to ''. */
export function blankPlaceholderDates(rows, keys) {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row) => {
    const next = { ...row };
    keys.forEach((key) => {
      if (key in next && !hasDateValue(next[key])) next[key] = '';
    });
    return next;
  });
}

/**
 * The server stores an empty worksheet date as 01-01-1970 08:00. The worksheet shows such a date blank, in Period 1
 * and in every Add Period (Extension) block, and it is blanked before the form is built so the hire days are not
 * counted from 1970.
 */
export function blankWorksheetDates(detail) {
  return {
    ...detail,
    hirePeriods: blankPlaceholderDates(detail.hirePeriods, ['delDate', 'reDelDate']),
    offHires: blankPlaceholderDates(detail.offHires, ['from', 'to']),
    tcPeriodExtensions: Array.isArray(detail.tcPeriodExtensions)
      ? detail.tcPeriodExtensions.map((period) => ({
        ...period,
        hirePeriods: blankPlaceholderDates(period.hirePeriods, ['delDate', 'reDelDate']),
        offHires: blankPlaceholderDates(period.offHires, ['from', 'to']),
      }))
      : detail.tcPeriodExtensions,
  };
}

/**
 * A changed Vessel carries the particulars its pick refilled (VESSEL_PREFILL_KEYS), saved with it on the sheet's row
 * as the TC Recap saves them.
 */
function withVesselParticulars(form, fields) {
  if (fields.vesselImoId === undefined) return fields;
  return { ...fields, vessel: Object.fromEntries(VESSEL_PREFILL_KEYS.map((key) => [key, form[key] ?? ''])) };
}

/**
 * POST /api/vc/ops-tc/:comId/cost-sheets/:sheetId body from the TcCalculatePage save payload. `finalStatus` is the
 * footer button's status, as on the Spot worksheet: Save 0, Submit 1 (closes the sheet). Re-Open passes
 * `{ finalStatus: 0, reopen: true }`; the server only reopens the sheet (the rest of the body is ignored) and refuses
 * any other save on a closed sheet.
 * Header fields (WORKSHEET_HEADER_KEYS) are sent only when changed against `payload.loadedHeader`, the values loaded
 * with the sheet; a key it lacks is compared against `payload.detail`, then `sheetMeta.header`.
 */
export function formToCostSheetBody(payload, sheetMeta, { finalStatus = 0, reopen = false } = {}) {
  const { form, totals, detail } = payload;
  const firstTrip = (sheetMeta.trips && sheetMeta.trips[0]) || {};
  const restTrips = (sheetMeta.trips || []).slice(1);

  const tripPayload = {
    slave1Id: firstTrip.slave1Id || '',
    randomId: firstTrip.randomId || '',
    // Same calc as the estimate save: hire-currency inputs plus totals and the TC In tc* scalars
    // (tcFinalHireage, tcFinalVendor, tcCpDate, …) and the worksheet vendors.
    ...payload.calc,
    delDate: form.hirePeriods?.[0]?.delDate || form.calc?.delDate || '',
    reDelDate: form.hirePeriods?.[0]?.reDelDate || form.calc?.reDelDate || '',
    tcDays: totals.tcDays || form.hirePeriods?.[0]?.days || '',
    utilisationDays: totals.utilisationDays || '',
    hirePeriods: payload.hirePeriods || form.hirePeriods || [],
    deliveryBunkers: form.deliveryBunkers || [],
    redeliveryBunkers: form.redeliveryBunkers || [],
    offHires: form.offHires || [],
    otherIncome: form.otherIncome || [],
    otherExpenses: form.otherExpenses || [],
    itinerary: payload.itinerary,
    itineraryExpenses: payload.itineraryExpenses,
    otherIncomeTotal: String(payload.incomeTotal ?? ''),
    totalRev: totals.totalRev || '',
    totalExp: String(payload.totalExpenses ?? totals.totalExp ?? ''),
    voyageEarn: totals.voyageEarn || '',
    profitPerDay: totals.profitPerDay || '',
    bunkerDiffAmt: totals.bunkerDiffAmt || '',
    ballastBonus: form.calc?.ballastBonus || '',
    cveMonth: form.calc?.cveMonth || '',
    cve: totals.cve || '',
    addCommPct: form.calc?.addCommPct || '',
    addCommAmt: totals.addCommAmt || '',
    brokerCommPct: form.calc?.brokerCommPct || '',
    brokerCommAmt: totals.brokerCommAmt || '',
    nettHire: totals.nettHire || '',
    nettRev: totals.nettRev || '',
    lessOffHire: totals.lessOffHire || '',
    dailyGrossHire: form.calc?.dailyGrossHire || '',
    exchangeRate: form.calc?.exchangeRate || '1',
    exchangeCurrency: form.calc?.exchangeCurrency || 'USD',
    nettHireInvoice: totals.nettHireInvoice || '',
  };
  // TC-In section (cost_sheet_tc.php TC In block): only a retained Hire Recap is sent, as on the estimate.
  if (payload.tcInExpenses) tripPayload.tcInExpenses = payload.tcInExpenses;
  // Add Period (Extension) blocks, resolved as the TC Recap saves them. Not sent: the server keeps the stored ones.
  if (Array.isArray(payload.tcPeriodExtensions)) tripPayload.tcPeriodExtensions = payload.tcPeriodExtensions;

  return {
    contractType: payload.contractType,
    header: {
      tripTc: form.calc?.tripTc || detail?.tripTc || '',
      period: form.calc?.period || detail?.period || '',
      noOfTrip: form.calc?.noOfTrip || detail?.noOfTrip || '',
      totalDays: totals.utilisationDays || sheetMeta.header?.totalDays || '',
      totalEarning: totals.voyageEarn || sheetMeta.header?.totalEarning || '',
      hireFixPer: detail?.hireFixPer || sheetMeta.header?.hireFixPer || '',
      addComm: form.calc?.addCommPct || '',
      brokerComm: form.calc?.brokerCommPct || '',
      exchangeRate: form.calc?.exchangeRate || '1',
      cveMonth: form.calc?.cveMonth || '',
      ilohcUsd: form.calc?.ilohcAmt ?? '',
      // Loaded values, key by key: payload.loadedHeader, the detail TcCalculatePage was opened with, the sheet GET header.
      ...withVesselParticulars(form, changedHeaderFields(form, [payload.loadedHeader, detail, sheetMeta.header])),
    },
    trips: [tripPayload, ...restTrips],
    finalStatus: Number(finalStatus) === 1 ? 1 : 0,
    ...(reopen ? { reopen: true } : {}),
  };
}
