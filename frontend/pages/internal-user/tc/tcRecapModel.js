/**
 * TC Recap (SOPF > Time Charter > Edit) form model: load a saved estimate into form state, compute the RHS
 * Revenue / Expenses / P&L panels, and build the two save requests the TC Recap Save sends. Pure functions,
 * no React. TcFixtureFormPage and the TC Sensitivity Analysis modal both use them, so a value edited in the
 * modal is computed and saved exactly as the TC Recap would.
 */
import { attachmentUrl } from '@bainbridge/shared-routing';
import {
  calcTcTotals,
  daysBetween,
  hasDateValue,
  hireRateForOffHireEvent,
  resolveXRate,
  tcExtensionCalcInputs,
  withMidnightTime,
} from '../../../services/tcEstimates.js';
import { formatDaysRateAmount, resolveBunkerProductAmount } from './tcPeriodAmounts.js';
import {
  EMPTY_TC_IN_BUNKER,
  EMPTY_TC_IN_HIRE,
  EMPTY_TC_IN_OFF,
  calcTcInFinalHireage,
  copyDeliveryBunkersToRedelivery,
  hasTcInRecapSignal,
  isRetainedTcInRecap,
  resolveLoadedTcInRecapSource,
  resolveNetHireInExpenseForContract,
  shouldIncludeTcInInPayload,
  TC_IN_RECAP_SOURCE,
} from './tcInRecapCalcs.js';
import {
  EMPTY_TC_EXPENSE,
  expensePartyTotals as sumExpenseParties,
  recapExpenseRowFromDetail,
  recapExpensesForSave,
} from './tcRecapExpenses.js';

/**
 * The 9 Bainbridge chartering teams (getCountyListForChartering, CHARTERING_PIC codes), as the TC lookups list them.
 * The one list for the TC Recap, the TC In popup, the calculate page and the worksheet.
 */
const CHARTERING_TEAM_IDS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9']);

export function normalizeCharteringTeam(value) {
  const id = value == null ? '' : String(value).trim();
  if (!id || id === '0' || !CHARTERING_TEAM_IDS.has(id)) return '';
  return id;
}

export const EMPTY_BUNKER = { bunkerId: '', qty: '', price: '', amount: '', bunkerDate: '' };
export const EMPTY_HIRE = { delDate: '', reDelDate: '', days: '', hireRate: '', amount: '', randomId: '' };
export const EMPTY_OFF = {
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
export const EMPTY_OFF_BUNKER = { bunkerId: '', gradeName: '', qty: '', price: '', amount: '' };
export const EMPTY_EXPENSE = EMPTY_TC_EXPENSE;
export const EMPTY_INCOME = {
  description: '',
  amount: '',
};
export const EMPTY_ITIN_EXP = { expenseType: '', expenseDescId: '', description: '', amount: '', notes: '' };
export const EMPTY_ITINERARY = {
  from: { place: '', date: '', notes: '' },
  to: { place: '', date: '', notes: '' },
};

/** Add Period (Extension) terms; period 1 stays on top-level form fields. Saved in TC_PERIOD_EXT_JSON. */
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
    hirePeriods: [{ ...EMPTY_HIRE }],
    offHires: [{ ...EMPTY_OFF }],
  };
}
export const ADDRESS_NOT_FOUND = 'address not found';

export function resolveChartererAddress(lookups, chartererCode) {
  const code = String(chartererCode || '').trim();
  if (!code) return '';
  const match = (lookups?.charterers || []).find((opt) => String(opt.id) === code);
  const address = String(match?.address || '').trim();
  return address || ADDRESS_NOT_FOUND;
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
  const dated = hasDateValue(row.from) && hasDateValue(row.to);
  if (dated) {
    days = daysBetween(row.to, row.from) || days;
  }
  const hireRate = Number(row.hireRate) || 0;
  return {
    ...row,
    days: days ? String(Number(days.toFixed(4))) : (row.days || ''),
    // PHP prices the row from the 4-decimal Days box (updatetcestimatecal.php:1737-1741).
    amount: formatDaysRateAmount(dated ? Number(days.toFixed(4)) : days, hireRate, {
      xrate,
      priorAmount: row.amount,
      daysRaw: row.days,
      rateRaw: row.hireRate,
    }),
  };
}

export function summarizeHirePeriodRows(hirePeriods = [], xrate = 1) {
  const rows = (hirePeriods?.length ? hirePeriods : [{ ...EMPTY_HIRE }])
    .map((row) => resolveHirePeriod(row, xrate));
  const totalDays = rows.reduce((sum, row) => sum + (Number(row.days) || 0), 0);
  const totalAmt = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  return {
    rows,
    totalDays: totalDays ? Number(totalDays.toFixed(4)) : 0,
    totalAmt: totalAmt.toFixed(2),
  };
}

export function summarizeOffHireRows(offHires = [], xrate = 1) {
  const rows = (offHires?.length ? offHires : [{ ...EMPTY_OFF }])
    .map((row) => resolveOffHire(row, xrate));
  const totalDays = rows.reduce((sum, row) => sum + (Number(row.days) || 0), 0);
  const totalAmt = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  return {
    rows,
    totalDays: totalDays ? Number(totalDays.toFixed(4)) : 0,
    totalAmt: totalAmt.toFixed(2),
  };
}

export function defaultOffHireBunkers(lookupsBunkers = []) {
  const preferred = ['VLSFO', 'LSMGO'];
  const rows = preferred.map((name) => {
    const match = (lookupsBunkers || []).find((b) => String(b.name || '').toUpperCase().includes(name));
    return {
      ...EMPTY_OFF_BUNKER,
      bunkerId: match ? String(match.id) : '',
      gradeName: match?.name || name,
    };
  }).filter((row) => row.bunkerId || row.gradeName);
  if (rows.length) return rows;
  const first = findVlsfoBunker(lookupsBunkers) || (lookupsBunkers || [])[0];
  if (first) {
    return [{ ...EMPTY_OFF_BUNKER, bunkerId: String(first.id), gradeName: first.name || '' }];
  }
  return [{ ...EMPTY_OFF_BUNKER }];
}

export function isVlsfoName(name) {
  const upper = String(name || '').toUpperCase().replace(/\s+/g, '');
  return upper.includes('VLSFO') || (upper.includes('VLS') && !upper.includes('HSFO'));
}

export function findVlsfoBunker(bunkers = []) {
  return (bunkers || []).find((b) => isVlsfoName(b.name)) || null;
}

/** VLSFO first in bunker grade dropdowns. */
export function sortBunkersVlsfoFirst(bunkers = []) {
  return [...(bunkers || [])].sort((a, b) => {
    const aRank = isVlsfoName(a.name) ? 0 : 1;
    const bRank = isVlsfoName(b.name) ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

export function defaultBunkerRow(bunkers = []) {
  const vlsfo = findVlsfoBunker(bunkers);
  if (!vlsfo) return { ...EMPTY_BUNKER };
  return {
    ...EMPTY_BUNKER,
    bunkerId: String(vlsfo.id),
    gradeName: vlsfo.name || 'VLSFO',
  };
}

export function seedEmptyBunkerRows(rows, bunkers) {
  const list = rows?.length ? rows : [{ ...EMPTY_BUNKER }];
  const fallback = defaultBunkerRow(bunkers);
  if (!fallback.bunkerId) return list;
  return list.map((row) => (
    String(row.bunkerId || '').trim()
      ? row
      : { ...row, bunkerId: fallback.bunkerId, gradeName: row.gradeName || fallback.gradeName }
  ));
}

export function collectOffHireBunkers(offHires = []) {
  const nested = [];
  for (const row of offHires || []) {
    for (const b of row.bunkers || []) nested.push({ ...EMPTY_OFF_BUNKER, ...b });
  }
  return nested;
}

/** Add Period (Extension) blocks as saved: terms, Trip Schedule rows and Off Hire rows at the period's X-RATE. */
export function extensionPeriodsForSave(extensions = []) {
  return (extensions || []).map((period) => {
    const xrate = period.terms?.exchangeRate ?? 1;
    return {
      terms: period.terms || {},
      hirePeriods: (period.hirePeriods || []).map((row) => resolveHirePeriod(row, xrate)),
      offHires: mergeOffHiresForCalc(period.offHires, [], xrate),
    };
  });
}

/** Prefer nested bunkers on each off-hire; fall back to legacy flat grid on first row. */
export function mergeOffHiresForCalc(offHires, offHireBunkers, xrate = 1) {
  const legacyBunkers = (offHireBunkers || [])
    .filter((row) => row.qty || row.price || row.bunkerId)
    .map((row) => ({
      bunkerId: row.bunkerId || '',
      gradeName: row.gradeName || '',
      qty: row.qty || '',
      price: row.price || '',
      amount: row.amount || '',
    }));
  const rows = (offHires?.length ? offHires : [{ ...EMPTY_OFF }]).map((row) => resolveOffHire(row, xrate));
  return rows.map((row, index) => {
    const nested = (row.bunkers || []).filter((b) => b.qty || b.price || b.bunkerId);
    if (nested.length) return { ...row, bunkers: nested };
    if (index === 0 && legacyBunkers.length) return { ...row, bunkers: legacyBunkers };
    return { ...row, bunkers: nested };
  });
}

export function emptyTcIn(detail = {}, calc = {}) {
  return {
    recapSource: TC_IN_RECAP_SOURCE.SYNTHETIC,
    cpDate: calc.tcCpDate || detail.cpDate || '',
    contractRef: calc.tcCpNumber || detail.tcNo || '',
    deliveryPort: calc.tcDeliveryPort || detail.delRangePort || '',
    redeliveryPort: calc.tcRedeliveryPort || detail.reDelRange || '',
    hires: [{
      ...EMPTY_TC_IN_HIRE,
      deliveryDate: withMidnightTime(detail.delDateTime || detail.delDate),
      redeliveryDate: withMidnightTime(detail.reDelDateTime || detail.reDelDate),
      // Hire stays blank until the user enters it in Hire Recap (modal seeds blank too).
      dailyHire: '',
      addCommPct: detail.addComm || '',
    }],
    deliveryBunkers: [{ ...EMPTY_TC_IN_BUNKER }],
    redeliveryBunkers: [{ ...EMPTY_TC_IN_BUNKER }],
    offHires: [{ ...EMPTY_TC_IN_OFF }],
    offHireCveMonth: calc.tcOffHireCveMonth || '',
    bunkerOnOwner: calc.tcBunkerOnOwner || '',
    ilohc: calc.tcIlohc || detail.ilohcUsd || '',
    awrpCost: calc.awrpCost || '',
    finalVendor: calc.tcFinalVendor || '',
    finalHireage: calc.tcFinalHireage || '0.00',
  };
}

/** True only for persisted/user Hire Recap — not fixture-seeded emptyTcIn defaults. */
export const hasSavedTcInHires = hasTcInRecapSignal;

export function applyPeriodTcIn(baseTcIn, periodData) {
  if (!periodData) return baseTcIn;
  const hires = (periodData.hires || []).map((row) => ({ ...EMPTY_TC_IN_HIRE, ...row }));
  const deliveryBunkers = (periodData.deliveryBunkers || []).map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }));
  const redeliveryBunkers = (periodData.redeliveryBunkers || []).map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }));
  const offHires = (periodData.offHires || []).map((row) => ({ ...EMPTY_TC_IN_OFF, ...row }));
  return {
    ...baseTcIn,
    recapSource: TC_IN_RECAP_SOURCE.PERIOD,
    hires: hires.length ? hires : baseTcIn.hires,
    deliveryBunkers: deliveryBunkers.length ? deliveryBunkers : baseTcIn.deliveryBunkers,
    redeliveryBunkers: redeliveryBunkers.length ? redeliveryBunkers : baseTcIn.redeliveryBunkers,
    offHires: offHires.length ? offHires : baseTcIn.offHires,
    bunkerOnOwner: periodData.bunkerOnOwner || baseTcIn.bunkerOnOwner || '',
  };
}

export function normalizeCapexFields(detail = {}) {
  const calc = detail.calc || {};
  const hirePeriods = detail.hirePeriods?.length
    ? detail.hirePeriods.map((row) => resolveHirePeriod({ ...EMPTY_HIRE, ...row }, detail.exchangeRate ?? 1))
    : [{
      ...EMPTY_HIRE,
      // Master fallback keeps d-m-Y H:i, 00:00 when only a date exists (updatetcestimatecal.php:240-241).
      delDate: withMidnightTime(detail.delDateTime || detail.delDate || calc.delDate),
      reDelDate: withMidnightTime(detail.reDelDateTime || detail.reDelDate || calc.reDelDate),
      days: detail.durFixPer || '',
      hireRate: detail.hireFixPer || '',
    }].map((row) => resolveHirePeriod(row, detail.exchangeRate ?? 1));
  const offHires = detail.offHires?.length
    ? detail.offHires.map((row) => resolveOffHire({
      ...EMPTY_OFF,
      ...row,
      bunkers: (row.bunkers || []).map((b) => ({ ...EMPTY_OFF_BUNKER, ...b })),
      bunkersOpen: Boolean((row.bunkers || []).some((b) => b.qty || b.price || b.bunkerId)),
    }))
    : [{ ...EMPTY_OFF }];
  const flatBunkers = collectOffHireBunkers(offHires);
  // Legacy: if bunkers lived only on a flat grid, attach to first reason
  if (flatBunkers.length && !(offHires[0]?.bunkers || []).length) {
    offHires[0] = {
      ...offHires[0],
      bunkers: flatBunkers,
      bunkersOpen: true,
    };
  }
  const defaultOffHireRate = detail.hireFixPer || calc.dailyGrossHire || '';
  const periodIdNorm = detail.periodId != null
    && String(detail.periodId).trim() !== ''
    && String(detail.periodId).trim() !== '0'
    ? String(detail.periodId).trim()
    : '';
  const contractType = detail.contractType
    || ((periodIdNorm || hasSavedTcInHires(detail.tcInExpenses)) ? 'tcinout' : 'tcout');
  return {
    contractType,
    itinerary: {
      from: { ...EMPTY_ITINERARY.from, ...(detail.itinerary?.from || {}) },
      to: { ...EMPTY_ITINERARY.to, ...(detail.itinerary?.to || {}) },
    },
    itineraryExpenses: detail.itineraryExpenses?.length
      ? detail.itineraryExpenses.map((row) => ({ ...EMPTY_ITIN_EXP, ...row }))
      : [{ ...EMPTY_ITIN_EXP }],
    hirePeriods,
    otherIncome: detail.otherIncome?.length
      ? detail.otherIncome.map((row) => ({ ...EMPTY_INCOME, ...row }))
      : [{ ...EMPTY_INCOME }],
    otherExpenses: detail.otherExpenses?.length
      ? detail.otherExpenses.map((row) => recapExpenseRowFromDetail(row))
      : [{ ...EMPTY_EXPENSE }],
    offHires: offHires.map((row) => (
      row.hireRate
        ? row
        : resolveOffHire({
          ...row,
          hireRate: hireRateForOffHireEvent({
            from: row.from,
            to: row.to,
            hirePeriods,
            fallback: defaultOffHireRate,
          }),
        })
    )),
    offHireBunkers: [],
    tcPeriodExtensions: (detail.tcPeriodExtensions || []).map((period) => {
      const terms = { ...emptyTcPeriodTerms(), ...(period.terms || {}) };
      return {
        terms,
        hirePeriods: period.hirePeriods?.length
          ? period.hirePeriods.map((row) => resolveHirePeriod({ ...EMPTY_HIRE, ...row }, terms.exchangeRate))
          : [{ ...EMPTY_HIRE }],
        offHires: period.offHires?.length
          ? period.offHires.map((row) => resolveOffHire({
            ...EMPTY_OFF,
            ...row,
            bunkers: (row.bunkers || []).map((b) => ({ ...EMPTY_OFF_BUNKER, ...b })),
            bunkersOpen: Boolean((row.bunkers || []).some((b) => b.qty || b.price || b.bunkerId)),
          }, terms.exchangeRate))
          : [{ ...EMPTY_OFF }],
      };
    }),
    tcInExpenses: (() => {
      const seeded = emptyTcIn(detail, calc);
      if (!detail.tcInExpenses) return seeded;
      const recapSource = resolveLoadedTcInRecapSource(detail.tcInExpenses);
      const tagged = { ...detail.tcInExpenses, recapSource };
      // Date/rate-only phantoms resolve synthetic — drop them so form calc cannot
      // invent Final Hireage / ILOHC expense without a genuine applied recap.
      if (!isRetainedTcInRecap(tagged)) return seeded;
      // Retained legacy/period/snapshot with no hire rows must not inherit emptyTcIn's
      // parent-rate seed — that looked "saved" and wiped TC Out trip prefill.
      return {
        ...seeded,
        ...detail.tcInExpenses,
        hires: detail.tcInExpenses.hires?.length
          ? detail.tcInExpenses.hires.map((row) => ({ ...EMPTY_TC_IN_HIRE, ...row }))
          : [],
        deliveryBunkers: detail.tcInExpenses.deliveryBunkers?.length
          ? detail.tcInExpenses.deliveryBunkers.map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }))
          : [{ ...EMPTY_TC_IN_BUNKER }],
        redeliveryBunkers: detail.tcInExpenses.redeliveryBunkers?.length
          ? detail.tcInExpenses.redeliveryBunkers.map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }))
          : [{ ...EMPTY_TC_IN_BUNKER }],
        offHires: detail.tcInExpenses.offHires?.length
          ? detail.tcInExpenses.offHires.map((row) => ({ ...EMPTY_TC_IN_OFF, ...row }))
          : [{ ...EMPTY_TC_IN_OFF }],
        recapSource,
      };
    })(),
  };
}

export function updateRow(list, index, patch) {
  const next = [...list];
  next[index] = { ...next[index], ...patch };
  return next;
}

export function todayDmy() {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
}

export function emptyForm(businessTypeId = '2') {
  return {
    businessTypeId,
    contractType: 'tcout',
    fixtureType: '1',
    vesselImoId: '',
    vesselName: '',
    vesselType: '',
    flag: '',
    tcDate: '',
    tcNo: '',
    estimateNo: 1,
    cpDate: '',
    cpType: '',
    charterer: '',
    charOperation: '',
    charteringTeam: '',
    charteringPic1: '',
    charteringPic2: '',
    lawArbit: '',
    charOperAdd: '',
    buildYard: '',
    yearBuild: '',
    flag1: '',
    portOfReg: '',
    imoNo: '',
    classId: '',
    lastSpSurvey: '',
    lastDd: '',
    ownersPi: '',
    mastersName: '',
    callSign: '',
    inmarsatTel: '',
    inmarsatMail: '',
    loa1: '',
    breadth: '',
    summerDwt: '',
    summerDraft: '',
    tpc1: '',
    grossTonn: '',
    netTonn: '',
    cargoTankCap: '',
    noOfGrades: '',
    noOfCargoPumps: '',
    cargoPumpCap: '',
    totalSbtCap: '',
    vesselCode: '',
    suezGrt: '',
    suezNrt: '',
    panamaNrt: '',
    grainCap: '',
    baleCap: '',
    cranes: '',
    grabs: '',
    keelTopMast: '',
    waterlineTopMast: '',
    delRangePort: '',
    durFixPer: '',
    tripTc: '',
    period: '',
    noOfTrip: '',
    delDate: '',
    reDelDate: '',
    durOptPer: '',
    commOptPer: '',
    laycanFrom: '',
    laycanTo: '',
    laycanNarr: '',
    reDelRange: '',
    hireFixPer: '',
    exchangeCurrency: 'USD',
    exchangeRate: '1',
    hireOptPer: '',
    fuelSpecs: '',
    cveMonth: '',
    ballastBonus: '',
    supercargoMeals: '',
    holdCleanInter: '',
    ilohcUsd: '',
    ilohcRemarks: '',
    broCommPayable: '',
    addComm: '',
    brokerComm: '',
    ownersBankDet: '',
    docCreatBy: '',
    additInform: '',
    attachments: [],
    attachmentFiles: [],
    windForce: '',
    speedLaden: '',
    speedBallast: '',
    cpSpeed: '',
    foConsLaden: '',
    doConsLaden: '',
    foConsBallast: '',
    doConsBallast: '',
    foConsLdg: '',
    doConsLdg: '',
    foConsDisch: '',
    doConsDisch: '',
    foConsIdle: '',
    doConsIdle: '',
    loadRate: '',
    dischRate: '',
    balticRoute: '',
    balticDate: '',
    balticRate: '',
    periodId: '',
    dwtSummerCp: '',
    dwtTropicalCp: '',
    grainCapCp: '',
    baleCapCp: '',
    sfCp: '',
    loadableCp: '',
    grtNrtCp: '',
    loaCp: '',
    gearCp: '',
    builtYearCp: '',
    beamCp: '',
    tpcCp: '',
    bFullSpeedCp: '',
    bEcoSpeed1Cp: '',
    bEcoSpeed2Cp: '',
    lFullSpeedCp: '',
    lEcoSpeed1Cp: '',
    lEcoSpeed2Cp: '',
    foConsumptions: [],
    doConsumptions: [],
    deliveryBunkers: [{ ...EMPTY_BUNKER }],
    redeliveryBunkers: [{ ...EMPTY_BUNKER }],
    calc: null,
    itinerary: {
      from: { ...EMPTY_ITINERARY.from },
      to: { ...EMPTY_ITINERARY.to },
    },
    itineraryExpenses: [{ ...EMPTY_ITIN_EXP }],
    hirePeriods: [{ ...EMPTY_HIRE }],
    otherIncome: [{ ...EMPTY_INCOME }],
    otherExpenses: [{ ...EMPTY_EXPENSE }],
    offHires: [{ ...EMPTY_OFF }],
    offHireBunkers: [],
    tcPeriodExtensions: [],
    tcInExpenses: emptyTcIn(),
  };
}
export function bunkerAmount(qty, price) {
  return resolveBunkerProductAmount(qty, price);
}

export function sumBunkerAmounts(rows = []) {
  return rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0).toFixed(2);
}

export function redeliveryBunkerDateFromForm(form = {}) {
  const periods = form.hirePeriods || [];
  const last = periods[periods.length - 1];
  return last?.reDelDate || form.reDelDate || '';
}

export function bunkerRowHasValues(row = {}) {
  return Boolean(
    String(row.bunkerId || '').trim()
    || String(row.qty || '').trim()
    || String(row.price || '').trim()
    || String(row.amount || '').trim(),
  );
}

export function formatResult(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
}

export function formatSignedResult(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  const abs = Math.abs(n).toFixed(2);
  if (n > 0) return `+${abs}`;
  if (n < 0) return `-${abs}`;
  return abs;
}


/**
 * Every figure the TC Recap derives from its form: the TC Details totals and the RHS Revenue / Expenses / P&L
 * panels (tcResults, formatted as the page shows them).
 */
export function computeTcRecapResults(form) {
  const showSubCharter = form.contractType === 'tcinout';
  const itineraryExpenseTotal = (form.itineraryExpenses || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  // Legacy: all otherIncome is STATUS=1 revenue — no Owner/Charterer income split.
  const otherIncomeChartererTotal = (form.otherIncome || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  // Pre-TC rows by their Owner / Charterer type; TC Expense rows by Account (EXPENSETYPEID 1 / 2).
  const expensePartyTotals = sumExpenseParties(form.itineraryExpenses, form.otherExpenses);

  const hirePeriodTotals = (() => {
    const xrate = resolveXRate(form.exchangeRate);
    const rows = (form.hirePeriods || []).map((row) => resolveHirePeriod(row, xrate));
    const totalDays = rows.reduce((sum, row) => sum + (Number(row.days) || 0), 0);
    const totalAmt = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    return {
      rows,
      totalDays: totalDays ? Number(totalDays.toFixed(4)) : 0,
      totalAmt: totalAmt.toFixed(2),
    };
  })();

  const offHireTotals = (() => {
    const xrate = resolveXRate(form.exchangeRate);
    const rows = (form.offHires || []).map((row) => resolveOffHire(row, xrate));
    const totalDays = rows.reduce((sum, row) => sum + (Number(row.days) || 0), 0);
    const totalAmt = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    return {
      rows,
      totalDays: totalDays ? Number(totalDays.toFixed(4)) : 0,
      totalAmt: totalAmt.toFixed(2),
    };
  })();

  const dailyHireUsd = (() => {
    if (hirePeriodTotals.rows[0]?.amount) return hirePeriodTotals.rows[0].amount;
    const hire = Number(form.hireFixPer) || 0;
    const days = Number(form.durFixPer) || 0;
    const exchange = resolveXRate(form.exchangeRate);
    if (days > 0) return (hire * days * exchange).toFixed(2);
    return (hire * exchange).toFixed(2);
  })();

  // PHP Final TC In Hireage only applies when TC In section is in play. Synthetic / phantom shells must not
  // invent expense (even with date/rate rows). Always trust the live TC In calc — including 0.
  const tcInFinalCalc = showSubCharter && shouldIncludeTcInInPayload(form.tcInExpenses)
    ? calcTcInFinalHireage(form.tcInExpenses)
    : null;
  const tcInFinalHireage = Number(tcInFinalCalc?.finalHireage) || 0;

  // Same Net Hire Expense as the TC In hire-recap popup RHS — surfaced only for TC in/TC out.
  const tcInNetHireExpense = resolveNetHireInExpenseForContract(form.contractType, form.tcInExpenses);

  const tcResults = (() => {
    const calc = form.calc || {};
    const hire = Number(form.hireFixPer) || 0;
    const exchange = resolveXRate(form.exchangeRate);
    const dailyGrossHire = calc.dailyGrossHire || String((hire * exchange).toFixed(2));
    const cveMonth = form.cveMonth ?? calc.cveMonth ?? '';

    const hirePeriods = (form.hirePeriods?.length ? form.hirePeriods : [{ ...EMPTY_HIRE }]).map((row) => {
      const resolved = resolveHirePeriod(row, exchange);
      const seeded = {
        ...resolved,
        delDate: hasDateValue(resolved.delDate) ? resolved.delDate : withMidnightTime(form.delDate),
        reDelDate: hasDateValue(resolved.reDelDate) ? resolved.reDelDate : withMidnightTime(form.reDelDate),
        days: Number(resolved.days) ? resolved.days : (form.durFixPer || resolved.days || ''),
        // Seed missing rate from Hire Fix (same field PHP schedule uses), not exchanged daily gross.
        hireRate: Number(resolved.hireRate) ? resolved.hireRate : (form.hireFixPer || ''),
      };
      if (
        seeded.delDate === resolved.delDate
        && seeded.reDelDate === resolved.reDelDate
        && seeded.days === resolved.days
        && seeded.hireRate === resolved.hireRate
      ) {
        return resolved;
      }
      return resolveHirePeriod(seeded, exchange);
    });

    // PHP Total Expenses = Add-to-TTL TC expenses + Final TC In Hireage (no Pre-TC).
    const voyageExp = expensePartyTotals.tcAddToTotal + tcInFinalHireage;
    const totals = calcTcTotals({
      ...calc,
      // Form bunker grids are source of truth — do not mix in stale HFO/MGO flat fields.
      delHfoMt: '',
      delHfoUsd: '',
      delMgoMt: '',
      delMgoUsd: '',
      reDelHfoMt: '',
      reDelHfoUsd: '',
      reDelMgoMt: '',
      reDelMgoUsd: '',
      dailyGrossHire,
      exchangeRate: form.exchangeRate,
      tcDays: form.durFixPer || calc.tcDays || '',
      addCommPct: form.addComm ?? calc.addCommPct,
      brokerCommPct: form.brokerComm ?? calc.brokerCommPct,
      ballastBonus: form.ballastBonus ?? calc.ballastBonus ?? '',
      cveMonth,
      // PHP empty CVE/month → 0; do not reuse stale CVE_EST from calc spread.
      cve: 0,
      ilohcAmt: form.ilohcUsd ?? calc.ilohcAmt,
      // Pass currency hireRate rows; calcTcTotals applies exchangeRate (avoid double multiply via amount).
      hirePeriods: hirePeriods.map(({ amount: _amount, ...rest }) => rest),
      deliveryBunkers: form.deliveryBunkers,
      redeliveryBunkers: form.redeliveryBunkers,
      offHires: mergeOffHiresForCalc(form.offHires, form.offHireBunkers, form.exchangeRate),
      extensionPeriods: tcExtensionCalcInputs(extensionPeriodsForSave(form.tcPeriodExtensions)),
      otherIncome: otherIncomeChartererTotal,
      totalExp: voyageExp,
    });

    const netRev = Number(totals.totalRev) || 0;
    const nettRev = Number(totals.nettRev) || 0;
    const lessOffHire = Number(totals.lessOffHire) || 0;
    const bunkerDiffAmt = Number(totals.bunkerDiffAmt) || 0;
    // PHP Total Expenses — excludes Pre-TC (shown only on Adj Profit).
    const totalExp = voyageExp;
    const voyageEarn = Number(totals.voyageEarn);
    // TC Earnings = txtVoyageEarnings = Total Rev − Total Expenses (updatetcestimatecal.php:743).
    const profit = Number.isFinite(voyageEarn) ? voyageEarn : (netRev - voyageExp);
    const profitAdjPreTc = profit - itineraryExpenseTotal;
    const utilisationDays = Number(totals.utilisationDays) || 0;
    const profitPerDay = utilisationDays
      ? (profit / utilisationDays).toFixed(2)
      : formatResult(0);

    const netTcDays = Number(totals.netTcDays ?? totals.utilisationDays) || 0;
    const netHirePerDay = Number(totals.netHirePerDay) || 0;

    // Legacy waterfall (updatetcestimatecal.php:581-649): Nett Rev → Less Off hire → CVE → ILOHC
    // → Nett Hire to invoice → Other Income → Total Rev.
    return {
      nettRev: formatResult(nettRev),
      lessOffHire: formatResult(lessOffHire),
      cve: formatResult(Number(totals.cve) || 0),
      ilohcAmt: formatResult(Number(totals.ilohcAmt) || 0),
      nettHireInvoice: formatResult(Number(totals.nettHireInvoice) || 0),
      otherIncome: formatResult(Number(otherIncomeChartererTotal) || 0),
      totalRev: formatResult(netRev),
      netTcDays: netTcDays ? String(Number(netTcDays.toFixed(4))) : '0',
      netHire: formatResult(Number(totals.nettHire) || 0),
      netHirePerDay: formatResult(netHirePerDay),
      bunkerDiffAmt: formatSignedResult(bunkerDiffAmt),
      refCharterers: formatResult(expensePartyTotals.refCharterers),
      refOwners: formatResult(expensePartyTotals.refOwners),
      netHireInExpense: tcInNetHireExpense,
      totalExp: formatResult(totalExp),
      profit: formatResult(profit),
      profitAdjPreTc: formatResult(profitAdjPreTc),
      profitPerDay,
      utilisationDays: totals.utilisationDays || '0',
    };
  })();

  return {
    itineraryExpenseTotal,
    otherIncomeChartererTotal,
    expensePartyTotals,
    hirePeriodTotals,
    offHireTotals,
    dailyHireUsd,
    tcInFinalCalc,
    tcInFinalHireage,
    tcInNetHireExpense,
    tcResults,
  };
}

/**
 * Form state for a loaded estimate, as the TC Recap Edit (or Replicate) screen builds it.
 * queryPeriodId: a period id from the URL (Add from Period Contract), which also implies TC In/TC Out.
 */
export function tcRecapFormFromDetail(detail, {
  queryPeriodId = '',
  businessTypeFallback = '2',
  asReplicate = false,
  replicateFrom = '',
} = {}) {
  const periodIdRaw = queryPeriodId || detail.periodId || '';
  const periodId = periodIdRaw && String(periodIdRaw).trim() !== '0' ? String(periodIdRaw).trim() : '';
  const next = {
    ...emptyForm(detail.businessTypeId || businessTypeFallback || '2'),
    ...detail,
    fixtureType: detail.fixtureType || '1',
    charteringTeam: normalizeCharteringTeam(detail.charteringTeam),
    ballastBonus: detail.calc?.ballastBonus || detail.ballastBonus || '',
    cveMonth: detail.calc?.cveMonth || detail.cveMonth || '',
    ilohcUsd: detail.ilohcUsd || detail.calc?.ilohcAmt || '',
    deliveryBunkers: detail.deliveryBunkers?.length ? detail.deliveryBunkers : [{ ...EMPTY_BUNKER }],
    redeliveryBunkers: detail.redeliveryBunkers?.length ? detail.redeliveryBunkers : [{ ...EMPTY_BUNKER }],
    foConsumptions: detail.foConsumptions || [],
    doConsumptions: detail.doConsumptions || [],
    calc: detail.calc || null,
    periodId,
    // normalizeCapexFields prefers detail.contractType; query period still implies tcinout when present
    ...normalizeCapexFields({
      ...detail,
      periodId,
      contractType: detail.contractType || (queryPeriodId ? 'tcinout' : detail.contractType),
    }),
  };
  if (asReplicate) {
    // New estimate: keep tcNo so next EstN is fetched; drop identity + attachments
    delete next.tcOutId;
    delete next.id;
    next.estimateNo = 1;
    // A replicate is a new recap: its Date is today, as on Add.
    next.tcDate = todayDmy();
    next.attachments = [];
    next.attachmentFiles = [];
    next.replicateFrom = String(detail.tcOutId || replicateFrom || '');
  } else {
    next.attachments = (detail.attachments || []).map((item) => ({
      ...item,
      url: item.url || attachmentUrl(item.file),
    }));
    next.attachmentFiles = [];
  }
  return next;
}

/** Hire Recap as saved: keep a dormant / retained recap, never an untouched synthetic shell. */
function tcInExpensesForSave(tcInExpenses) {
  if (!shouldIncludeTcInInPayload(tcInExpenses)) return null;
  return {
    ...tcInExpenses,
    recapProvenance: tcInExpenses.recapProvenance === 'edited'
      || tcInExpenses.recapSource === TC_IN_RECAP_SOURCE.SNAPSHOT
      ? 'edited'
      : (tcInExpenses.recapProvenance || tcInExpenses.recapSource),
  };
}

/**
 * TC Recap Save, step 1: the fixture master request (POST create / PUT update), its upload files, and the
 * resolved hire and off-hire rows that step 2 reuses.
 */
export function buildTcRecapMasterPayload(form) {
  const hirePeriods = (form.hirePeriods?.length ? form.hirePeriods : [{ ...EMPTY_HIRE }])
    .map((row) => resolveHirePeriod(row, form.exchangeRate));
  const firstHire = hirePeriods[0] || {};
  const offHires = mergeOffHiresForCalc(form.offHires, form.offHireBunkers, form.exchangeRate);
  const attachments = form.attachments || [];
  const attachmentFiles = form.attachmentFiles || [];
  const payload = {
    ...form,
    contractType: form.contractType || 'tcout',
    fixtureType: form.fixtureType || '1',
    delDate: firstHire.delDate || form.delDate,
    reDelDate: firstHire.reDelDate || form.reDelDate,
    durFixPer: firstHire.days || form.durFixPer,
    hireFixPer: firstHire.hireRate || form.hireFixPer,
    hirePeriods,
    offHires,
    otherExpenses: recapExpensesForSave(form.otherExpenses),
    keepAttachment: attachments.map((item) => item.file).filter(Boolean).join(','),
    keepAttachmentName: attachments.map((item) => item.name || item.file).filter(Boolean).join(','),
  };
  const tcIn = tcInExpensesForSave(form.tcInExpenses);
  if (tcIn) payload.tcInExpenses = tcIn;
  else delete payload.tcInExpenses;
  delete payload.attachmentFiles;
  delete payload.attachments;
  delete payload.tcPeriodExtensions;
  return { payload, attachmentFiles, hirePeriods, offHires };
}

/**
 * TC Recap Save, step 2: the calculate request. `existing` is the estimate re-read after step 1 (its calc
 * children are merged); `recap` is computeTcRecapResults(form).
 */
export function buildTcRecapCalcPayload(form, recap, {
  existing = null,
  baseContractType = 'tcout',
  hirePeriods,
  offHires,
}) {
  const { expensePartyTotals, tcInFinalHireage, tcInFinalCalc } = recap;
  const includeTcIn = shouldIncludeTcInInPayload(form.tcInExpenses);
  const calcTcInHireage = form.contractType === 'tcinout' ? Number(tcInFinalHireage) || 0 : 0;
  const calcPayload = {
    contractType: form.contractType || 'tcout',
    baseContractType,
    calc: {
      ...(existing?.calc || form.calc || {}),
      // Server totals apply the same X-RATE as tcResults (form.exchangeRate), not a stale calc rate.
      exchangeRate: form.exchangeRate ?? (existing?.calc || form.calc || {}).exchangeRate,
      ballastBonus: form.ballastBonus ?? '',
      cveMonth: form.cveMonth ?? '',
      ilohcAmt: form.ilohcUsd ?? '',
      addCommPct: form.addComm ?? '',
      brokerCommPct: form.brokerComm ?? '',
      totalExp: String(expensePartyTotals.tcAddToTotal + calcTcInHireage),
      deliveryBunkers: form.deliveryBunkers,
      redeliveryBunkers: form.redeliveryBunkers,
      tcCpDate: includeTcIn ? (form.tcInExpenses?.cpDate || '') : '',
      tcCpNumber: includeTcIn
        ? (form.tcInExpenses?.contractRef || form.tcNo || '')
        : (form.tcNo || ''),
      tcDeliveryPort: includeTcIn
        ? (form.tcInExpenses?.deliveryPort || form.delRangePort || '')
        : (form.delRangePort || ''),
      tcRedeliveryPort: includeTcIn
        ? (form.tcInExpenses?.redeliveryPort || form.reDelRange || '')
        : (form.reDelRange || ''),
      tcFinalVendor: includeTcIn ? (form.tcInExpenses?.finalVendor || '') : '',
      tcFinalHireage: includeTcIn ? String(tcInFinalHireage) : '0',
      tcOffHireCveMonth: includeTcIn ? (form.tcInExpenses?.offHireCveMonth || '') : '',
      // TC_CVE_AMOUNT_OFFHIRE / TC_OFF_HIRE / TC_BUNKERS_ON_OWNER from the same calc as
      // TC_FINAL_HIERAGE, so the loaded '0.00' in calc cannot overwrite them on save.
      tcOffHireCveAmt: tcInFinalCalc ? tcInFinalCalc.offHireCveAmt : '',
      tcLessOffHire: tcInFinalCalc ? tcInFinalCalc.lessOffHire : '',
      tcBunkerOnOwner: tcInFinalCalc ? (tcInFinalCalc.bunkerOnOwner || '') : '',
      tcIlohc: includeTcIn ? (form.tcInExpenses?.ilohc || '') : '',
      awrpCost: includeTcIn ? (form.tcInExpenses?.awrpCost || '') : '',
    },
    hirePeriods,
    deliveryBunkers: form.deliveryBunkers,
    redeliveryBunkers: form.redeliveryBunkers,
    otherIncome: form.otherIncome?.length ? form.otherIncome : (existing?.otherIncome || []),
    otherExpenses: recapExpensesForSave(
      form.otherExpenses?.length ? form.otherExpenses : (existing?.otherExpenses || []),
    ),
    offHires,
    tcPeriodExtensions: extensionPeriodsForSave(form.tcPeriodExtensions),
    itinerary: form.itinerary,
    itineraryExpenses: form.itineraryExpenses,
  };
  const tcIn = tcInExpensesForSave(form.tcInExpenses);
  if (tcIn) calcPayload.tcInExpenses = tcIn;
  return calcPayload;
}

/**
 * The TC Recap Edit Save: PUT the fixture master, re-read the estimate, PUT the calculation.
 * `api` holds updateTcEstimate, fetchTcEstimate and saveTcCalculation (services/tcEstimates.js).
 */
export async function saveTcRecapEdit(tcOutId, form, { baseContractType = 'tcout', api }) {
  const recap = computeTcRecapResults(form);
  const { payload, attachmentFiles, hirePeriods, offHires } = buildTcRecapMasterPayload(form);
  // Reject stale mode under master lock before fixture master/bunker writes.
  await api.updateTcEstimate(tcOutId, { ...payload, baseContractType }, attachmentFiles);
  // Capex/itinerary/tcIn persist only via calculate endpoint — merge existing calc children.
  let existing = null;
  try {
    existing = await api.fetchTcEstimate(tcOutId);
  } catch {
    existing = null;
  }
  await api.saveTcCalculation(tcOutId, buildTcRecapCalcPayload(form, recap, {
    existing,
    baseContractType,
    hirePeriods,
    offHires,
  }));
  return recap;
}

/**
 * Load-time settling the TC Recap does once its lookups arrive: the charterer's address, and VLSFO in empty
 * delivery / redelivery bunker rows (redelivery copied from delivery when blank).
 */
export function settleTcRecapFormWithLookups(form, lookups, { readOnly = false } = {}) {
  if (!lookups) return form;
  let next = form;
  const address = next.charterer ? resolveChartererAddress(lookups, next.charterer) : '';
  if (next.charOperAdd !== address) next = { ...next, charOperAdd: address };
  if (lookups.bunkers?.length && !readOnly) {
    const nextDelivery = seedEmptyBunkerRows(next.deliveryBunkers, lookups.bunkers);
    let nextRedelivery = seedEmptyBunkerRows(next.redeliveryBunkers, lookups.bunkers);
    const deliveryHasValues = (nextDelivery || []).some(bunkerRowHasValues);
    const redeliveryBlank = !(nextRedelivery || []).some(bunkerRowHasValues);
    if (deliveryHasValues && redeliveryBlank) {
      nextRedelivery = copyDeliveryBunkersToRedelivery(nextDelivery, redeliveryBunkerDateFromForm(next));
    }
    if (JSON.stringify(nextDelivery) !== JSON.stringify(next.deliveryBunkers || [])
      || JSON.stringify(nextRedelivery) !== JSON.stringify(next.redeliveryBunkers || [])) {
      next = { ...next, deliveryBunkers: nextDelivery, redeliveryBunkers: nextRedelivery };
    }
  }
  return next;
}
