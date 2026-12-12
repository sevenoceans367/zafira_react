/**
 * TC Hire Statement (payable to the vessel owner), ported from Bainbridge Legacy PHP
 * internal-user/dryout/invoice_hiretc.php (+ insertInvoiceHireDetailsTC, insertHirePaymentReceivedDetailsTC,
 * deleteHireInvoiceRecordsTC in includes/functions_internal_user_dryout.inc.php).
 *
 * Tables: invoice_hiretc_master, _slave1 (add/sub/hold/survey), _slave2 (DEL/REDEL/OVERCONSP bunkers),
 * _slave3 (periods), _slave5 (off-hire) + _slave51 (off-hire bunkers), _slave6 (ORC recoveries),
 * _slave7 (previous statements), _adj (adjustments).
 */
import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';
import { dbGetVendorBanking } from './genericFinancesDb.js';
import { dbLogRecentWork } from './userAlertsDb.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

export const ALERT_IDENTIFY = 'TC HIRE STATEMENT';
export const PREVIOUS_ADJUSTMENT_ORC = 'PA0001';

export const APPROVAL_COLS = Object.freeze({
  creator: 'HIRE_STSTMENT_CHK_CRETR',
  app1: 'HIRE_STSTMENT_CHK_APP_1',
  app2: 'HIRE_STSTMENT_CHK_APP_2',
  acc: 'HIRE_STSTMENT_CHK_ACC',
});

/** FN getCurrencyList (FN:15823): the 11 Legacy currencies. */
export const TC_CURRENCIES = Object.freeze([
  { id: 'EURO', name: 'Euro (EUR)' },
  { id: 'USD', name: 'United States Dollar (USD)' },
  { id: 'AUD', name: 'Australian dollar (AUD)' },
  { id: 'GBP', name: 'United Kingdom Pound (GBP)' },
  { id: 'INR', name: 'Indian Rupee (INR)' },
  { id: 'AED', name: 'Emirati Dirham (AED)' },
  { id: 'JPY', name: 'Japanese Yen (JPY)' },
  { id: 'SGD', name: 'Singapore Doller (SGD)' },
  { id: 'ZAR', name: 'South Africa Rand(ZAR)' },
  { id: 'MAD', name: 'Moroccan Dirham(MAD)' },
  { id: 'NZD', name: 'New Zealand Dollar (NZD)' },
]);

/** FN getITypeForHireStmnt (FN:45913). */
export const TC_INVOICE_TYPES = Object.freeze([
  { id: 'Interim', name: 'Interim' },
  { id: 'Accrual', name: 'Accrual' },
  { id: 'Final', name: 'Final' },
  { id: 'Memo', name: 'Memo' },
  { id: 'Debit Note', name: 'Debit Note' },
  { id: 'Credit Note', name: 'Credit Note' },
  { id: 'Adjustment', name: 'Adjustment' },
  { id: 'PFHS', name: 'PFHS' },
  { id: 'FHS2', name: 'FHS - 2' },
  { id: 'Interim-Period-Final', name: 'Period Interim-Final' },
]);

/* ------------------------------------------------------------------ helpers */

export function str(value) {
  if (value == null || value === '') return '';
  return String(value).trim();
}

/** PHP/JS parseFloat style: blank or NaN -> 0. */
export function num(value) {
  const n = parseFloat(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

export const fix = (value, digits = 2) => Number(Number(value).toFixed(digits));
const money2 = (value) => fix(num(value), 2);
const days5 = (value) => fix(num(value), 5);
const chk = (value) => (value === true || value === 1 || value === '1' || value === 'true' || value === 'on' ? 1 : 0);

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 'dd-mm-yyyy' (or ISO) -> 'yyyy-mm-dd', else null. */
export function toSqlDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime()) || value.getFullYear() < 1971) return null;
    return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
  }
  const raw = String(value || '').trim();
  let match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (match) return `${match[3]}-${pad2(match[2])}-${pad2(match[1])}`;
  match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** 'dd-mm-yyyy hh:mm' (or ISO) -> 'yyyy-mm-dd hh:mm:00', else null (years before 1971 are blanks). */
export function toSqlDateTime(value) {
  const raw = String(value || '').trim();
  let match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  let y;
  let m;
  let d;
  let h = '0';
  let mi = '0';
  if (match) {
    [, d, m, y, h = '0', mi = '0'] = match;
  } else {
    match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2}))?/);
    if (!match) return null;
    [, y, m, d, h = '0', mi = '0'] = match;
  }
  if (Number(y) < 1971) return null;
  return `${y}-${pad2(m)}-${pad2(d)} ${pad2(h)}:${pad2(mi)}:00`;
}

const OFFHIRE_EPOCH = '1970-01-01 08:00:00';

export function fmtDate(value) {
  const out = formatDateDMY(value);
  return !out || out === '01-01-1970' ? '' : out;
}

/** 'dd-mm-yyyy hh:mm'; Legacy epoch / zero dates show blank. */
export function fmtDateTime(value) {
  if (!value) return '';
  if (value instanceof Date) {
    const dmy = formatDateDMY(value);
    return dmy ? `${dmy} ${pad2(value.getHours())}:${pad2(value.getMinutes())}` : '';
  }
  const raw = String(value).trim();
  if (!raw || raw.startsWith('0000-00-00') || raw.startsWith('1970-01-01')) return '';
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (iso) {
    if (Number(iso[1]) < 1971) return '';
    return iso[4] != null ? `${iso[3]}-${iso[2]}-${iso[1]} ${iso[4]}:${iso[5]}` : `${iso[3]}-${iso[2]}-${iso[1]}`;
  }
  return /^\d{1,2}-\d{1,2}-\d{4}/.test(raw) ? raw.slice(0, 16) : fmtDate(value);
}

function todayDmy() {
  const now = new Date();
  return `${pad2(now.getDate())}-${pad2(now.getMonth() + 1)}-${now.getFullYear()}`;
}

function parseList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function parseApprovers(value) {
  if (Array.isArray(value)) return value.map(str).filter(Boolean);
  const raw = str(value);
  if (!raw) return [];
  if (raw.startsWith('[')) return parseList(raw).map(str).filter(Boolean);
  return raw.split(',').map((item) => item.trim()).filter(Boolean);
}

const httpError = (message, status = 400) => Object.assign(new Error(message), { status });

/* -------------------------------------------------------------- calculation */

/** getTimeDiff (TC:506): days between 'dd-mm-yyyy hh:mm' strings, toFixed(5); blank -> 0. */
export function diffDays(toStr, fromStr) {
  const ms = (value) => {
    const match = String(value || '').trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/);
    if (!match) return NaN;
    const [, d, m, y, h = '0', mi = '0'] = match;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(mi));
  };
  const diff = (ms(toStr) - ms(fromStr)) / 86400000;
  return Number.isFinite(diff) ? Number(diff.toFixed(5)) : 0;
}

/** getString1 (TC:132): 'dd-mm-yyyy hh:mm' -> 'yyyy/mm/dd hh:mm' for the Legacy string comparison. */
function sortKey(value) {
  const [datePart = '', timePart] = String(value || '').split(' ');
  const [d, m, y] = datePart.split('-');
  return `${y}/${m}/${d} ${timePart}`;
}

const sumAmounts = (rows) => rows.reduce((sum, row) => sum + num(row.amount), 0);
const bunkerRowAmount = (row) => num(row.qty) * num(row.price);

/**
 * getFullClaculation (TC:595-1031). Every figure follows the Legacy order of rounding.
 * input: periods[{randomId, rate, hireFrom, hireTo, ballast, addCommPer, broCommPer, cveMonth}], chk flags,
 * offhireRows[{offFrom, offTo, percent, days, hireRate, bunkers[{bunkerId, qty, price}]}],
 * addRows/subRows/holdRows/surveyRows/adjAddRows/adjSubRows, bunkerDelRows/RedelRows/OverRows,
 * recoveries[{amount}] and prevStatements[{pAmt}] (already filtered to the ticked ones).
 */
export function computeTcHireTotals(input = {}) {
  const periods = input.periods || [];
  const chkOffhire = Boolean(input.chkOffhire);
  const offhireRows = chkOffhire ? (input.offhireRows || []) : [];
  const graded = (rows = []) => rows.filter((row) => str(row.bunkerId));

  let ownersBunker = 0;
  const offRows = offhireRows.map((row) => {
    const pct = num(row.percent);
    let effective;
    let fieldDays;
    if (str(row.offTo) && str(row.offFrom)) {
      effective = (diffDays(row.offTo, row.offFrom) * pct) / 100;
      fieldDays = fix(effective, 5);
    } else {
      effective = (num(row.days) * pct) / 100;
      fieldDays = num(row.days);
    }
    // Legacy counts every off-hire bunker row, with or without a grade (invoice_hiretc.php:643-658).
    const bunkers = (row.bunkers || []).map((b) => ({ ...b, amount: fix(bunkerRowAmount(b), 2) }));
    ownersBunker += (row.bunkers || []).reduce((sum, b) => sum + bunkerRowAmount(b), 0);
    return {
      ...row,
      effectiveDays: effective,
      days: fieldDays,
      amount: fix(effective * num(row.hireRate), 2),
      bunkers,
    };
  });

  const periodRows = periods.map((period) => {
    const rate = num(period.rate);
    let days = diffDays(period.hireTo, period.hireFrom);
    for (const off of offRows) {
      if (rate !== num(off.hireRate) || !(off.days > 0)) continue;
      if (str(off.offTo) && str(off.offFrom)) {
        if (sortKey(off.offFrom) >= sortKey(period.hireFrom) && sortKey(off.offTo) <= sortKey(period.hireTo)) {
          days -= off.days;
        }
      } else {
        days -= (num(off.days) * num(off.percent)) / 100;
      }
    }
    let nett = rate * days;
    const hireExBallast = fix(nett, 2);
    if (input.chkBallast) nett += fix(num(period.ballast), 2);
    return {
      randomId: period.randomId,
      utilisedDays: fix(days, 5),
      hireExBallast,
      hireAmt: fix(nett, 2),
      addComm: fix((nett * num(period.addCommPer)) / 100, 2),
      broComm: fix((nett * num(period.broCommPer)) / 100, 2),
      cve: fix((((num(period.cveMonth) * 12) / 365) * days), 2),
    };
  });

  const totalHire = fix(periodRows.reduce((s, r) => s + r.hireAmt, 0), 2);
  const addCommTotal = fix(periodRows.reduce((s, r) => s + r.addComm, 0), 2);
  const broCommTotal = fix(periodRows.reduce((s, r) => s + r.broComm, 0), 2);
  const cveTotal = fix(periodRows.reduce((s, r) => s + r.cve, 0), 2);
  const ballastTotal = fix(periods.reduce((s, p) => s + fix(num(p.ballast), 2), 0), 2);

  let prevSum = 0;
  for (const row of input.prevStatements || []) prevSum += num(row.pAmt);
  for (const row of input.recoveries || []) prevSum += num(row.amount);

  const adjAdd = input.adjAddRows || [];
  const adjSub = input.adjSubRows || [];
  let otherAdd = fix(sumAmounts(input.addRows || []), 2);
  let preAdd = 0;
  let hasPrevAdj = false;
  for (const row of adjAdd) {
    if (str(row.orcId) === PREVIOUS_ADJUSTMENT_ORC) {
      preAdd += num(row.amount);
      hasPrevAdj = true;
    } else {
      preAdd = 0; // Legacy resets the accumulator on any other row (order dependent)
    }
  }
  const addAdj = fix(sumAmounts(adjAdd), 2) - preAdd;
  otherAdd += cveTotal;
  let otherLess = fix(sumAmounts(input.subRows || []), 2);
  let preLess = 0;
  let previousAdjustment = preAdd;
  for (const row of adjSub) {
    if (str(row.orcId) === PREVIOUS_ADJUSTMENT_ORC) {
      preLess += num(row.amount);
      previousAdjustment = preAdd - preLess;
      hasPrevAdj = true;
    } else {
      preLess = 0;
    }
  }
  const lessAdj = fix(sumAmounts(adjSub), 2) - preLess;
  const hold = fix(sumAmounts(input.holdRows || []), 2);
  for (const row of input.surveyRows || []) {
    if (row.chkOwnerAcc) otherAdd += num(row.amount);
    else otherLess += num(row.amount);
  }
  otherAdd += hold;
  const bunkerSum = (rows) => graded(rows).reduce((s, r) => s + fix(bunkerRowAmount(r), 2), 0);
  if (input.chkDelivery) otherAdd += bunkerSum(input.bunkerDelRows);
  if (input.chkRedelivery) otherLess += bunkerSum(input.bunkerRedelRows);
  if (input.chkOverconsp) otherLess += bunkerSum(input.bunkerOverRows);
  otherLess += addCommTotal + broCommTotal;

  const final = totalHire + otherAdd + addAdj - otherLess - ownersBunker - lessAdj;
  const finalAmt = fix(final, 2);
  const balance = fix(final - prevSum, 2);
  return {
    periodRows,
    offhireRows: offRows,
    totalHire,
    ballastTotal,
    addCommTotal,
    broCommTotal,
    cveTotal,
    ownersBunker: fix(ownersBunker, 2),
    finalAmt,
    balance,
    hasPrevAdj,
    previousAdjustment: hasPrevAdj ? fix(previousAdjustment, 2) : 0,
    payableAfterPrevAdj: hasPrevAdj ? fix(balance + previousAdjustment, 2) : balance,
  };
}

/** The calculation input for a form-shaped statement (periods carry the estimate rates). */
export function calcInputFromForm(form) {
  return {
    periods: (form.periods || []).map((p) => ({
      randomId: p.randomId,
      rate: p.dailyRate,
      hireFrom: p.hireFrom,
      hireTo: p.hireTo,
      ballast: p.ballastBonus,
      addCommPer: p.addCommPer,
      broCommPer: p.broCommPer,
      cveMonth: p.cveMonth,
    })),
    chkOffhire: form.chkOffhire,
    chkBallast: form.chkBallast,
    chkDelivery: form.chkDelivery,
    chkRedelivery: form.chkRedelivery,
    chkOverconsp: form.chkOverconsp,
    offhireRows: form.offhireRows,
    addRows: form.addRows,
    subRows: form.subRows,
    holdRows: form.holdRows,
    surveyRows: form.surveyRows,
    adjAddRows: form.adjAddRows,
    adjSubRows: form.adjSubRows,
    bunkerDelRows: form.bunkerDelRows,
    bunkerRedelRows: form.bunkerRedelRows,
    bunkerOverRows: form.bunkerOverRows,
    recoveries: (form.recoveries || []).filter((r) => r.checked),
    prevStatements: (form.prevStatements || []).filter((p) => p.checked),
  };
}

/* --------------------------------------------------------------- row mapping */

const mapLine = (row) => ({
  orcId: str(row.ORC_ID),
  description: str(row.DESCRIPTION),
  amount: money2(row.AMOUNT),
  chkOwnerAcc: Number(row.CHK_OWNER_ACC) === 1,
});

const mapAdj = (row) => ({
  orcId: str(row.ORC_ID),
  fixtureNo: str(row.FIXTURE_NO),
  vessel: str(row.VESSEL),
  description: str(row.DESCRIPTION),
  amount: money2(row.AMOUNT),
});

const mapBunker = (row) => ({
  bunkerId: str(row.BUNKERID),
  qty: num(row.BUNKER_QTY),
  price: num(row.BUNKER_PRICE),
  amount: money2(row.BUNKER_AMT),
});

const isBlankLine = (row) => !(num(row.amount) > 0) && !str(row.description);
const isBlankAdj = (row) => !str(row.description) && !num(row.amount) && !str(row.orcId) && !str(row.fixtureNo) && !str(row.vessel);

/* ------------------------------------------------------------ estimate load */

/** getLatestCostSheetIDTC + viewTCEstimationTempleteRecordsNew + the trip slave1/slave2 rows. */
export async function loadTcEstimate(pool, comId, randomId) {
  const [[master]] = await pool.query(
    `SELECT m.TCOUTID, m.TC_NO, m.VESSEL_IMO_ID, m.PERIODID, vim.VESSEL_NAME
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );
  if (!master) throw httpError('TC nomination not found.', 404);

  const slaveParams = [master.TCOUTID];
  let slaveWhere = 'TCOUTID = ?';
  if (str(randomId)) {
    slaveWhere += ' AND RANDOMID = ?';
    slaveParams.push(randomId);
  }
  const [[slave1]] = await pool.query(
    `SELECT TC_SLAVE1ID, RANDOMID, TC_FINAL_HIERAGE_VENDOR, TC_CP_DATE, TC_CP_NUMBER,
            TC_PORT_DELIVERY, TC_PORT_REDELIVERY
     FROM chartering_tc_estimate_slave1
     WHERE ${slaveWhere}
     ORDER BY TC_SLAVE1ID
     LIMIT 1`,
    slaveParams,
  );
  if (!slave1) throw httpError('TC trip not found for this nomination.', 404);

  const [periodRows] = await pool.query(
    `SELECT RANDOMID, TC_DELIVERY_DATE, TC_REDELIVERY_DATE, TC_RATE, TD_DAYS, BALLAST_BONUS,
            ADD_COMM, BROKERAGE_COMM, CVE_MONTH
     FROM chartering_tc_estimate_slave2
     WHERE TC_SLAVE1ID = ?
     ORDER BY TC_SLAVE2ID`,
    [slave1.TC_SLAVE1ID],
  );
  const periods = periodRows.map((row) => ({
    randomId: str(row.RANDOMID),
    deliveryDate: fmtDateTime(row.TC_DELIVERY_DATE),
    redeliveryDate: fmtDateTime(row.TC_REDELIVERY_DATE),
    rate: num(row.TC_RATE),
    totalDays: days5(row.TD_DAYS),
    ballast: num(row.BALLAST_BONUS),
    addCommPer: num(row.ADD_COMM),
    broCommPer: num(row.BROKERAGE_COMM),
    cveMonth: num(row.CVE_MONTH),
  }));

  const ownerCode = str(slave1.TC_FINAL_HIERAGE_VENDOR);
  const [[vendor]] = ownerCode
    ? await pool.query(
      `SELECT CODE, NAME, VENDORID, STREET_1, STREET_2, CITY, COUNTRY, CITY_POSTAL_CODE, BANKING_DETAILS
       FROM vendor_master WHERE CODE = ? LIMIT 1`,
      [ownerCode],
    )
    : [[null]];

  const [recoveryRows] = ownerCode
    ? await pool.query(
      `SELECT TC_SLAVE2ID, DESCRIPTION, OTHER_AMT, EXPENSETYPEID, OTHER_EXP_VENDOR
       FROM chartering_estimate_tc_slave2
       WHERE STATUS = 2 AND TC_SLAVE1ID = ? AND OTHER_EXP_VENDOR = ?
       ORDER BY TC_SLAVE2ID`,
      [slave1.TC_SLAVE1ID, ownerCode],
    )
    : [[]];

  return {
    comId: String(comId),
    tcoutId: master.TCOUTID,
    tcNo: str(master.TC_NO),
    periodId: str(master.PERIODID),
    vesselImoId: str(master.VESSEL_IMO_ID),
    vesselName: str(master.VESSEL_NAME),
    slave1,
    randomId: str(slave1.RANDOMID),
    ownerCode,
    vendor: vendor || null,
    cpDate: fmtDate(slave1.TC_CP_DATE),
    cpNumber: str(slave1.TC_CP_NUMBER),
    deliveryPort: str(slave1.TC_PORT_DELIVERY),
    redeliveryPort: str(slave1.TC_PORT_REDELIVERY),
    periods,
    estHireDays: days5(periods.reduce((sum, p) => sum + p.totalDays, 0)),
    recoveries: recoveryRows.map((row) => ({
      key: String(row.TC_SLAVE2ID),
      expenseTypeId: str(row.EXPENSETYPEID),
      description: str(row.DESCRIPTION),
      amount: money2(row.OTHER_AMT),
      vendorId: str(row.OTHER_EXP_VENDOR),
    })),
  };
}

/** TC:57-75: COMIDs sharing the period, on the TC and on the VC (spot) side. */
async function loadPeriodSiblings(pool, comId, periodId) {
  if (!str(periodId)) return { tcComIds: [Number(comId)], vcComIds: [] };
  const [tc] = await pool.query(
    `SELECT COMID FROM chartering_estimate_tc_master
     WHERE PERIODID = ? AND COMID IS NOT NULL GROUP BY COMID`,
    [periodId],
  );
  const [vc] = await pool.query(
    `SELECT COMID FROM freight_cost_estimete_master
     WHERE PERIODID = ? AND COMID IS NOT NULL GROUP BY COMID`,
    [periodId],
  ).catch(() => [[]]);
  return {
    tcComIds: tc.map((row) => Number(row.COMID)),
    vcComIds: vc.map((row) => Number(row.COMID)),
  };
}

/* --------------------------------------------------------- invoice number */

const legacyHNumber = (invoiceNo) => parseInt(String(invoiceNo || '').split('H')[1], 10) || 0;

/** getInvoiceNumber(TC_NO, 'TC', 'TCHIREEXPENSE', comid) (FN:47248-47398). */
export async function nextTcInvoiceNo(pool, { tcNo, comId }) {
  let invoiceNo = `${tcNo}H1`;
  const latestOf = async (table, id) => {
    const [[row]] = await pool.query(
      `SELECT INVOICE_NO, INVOICE_DATE FROM ${table}
       WHERE COMID = ? AND INVOICE_TYPE != 'PFHS' ORDER BY INVOICEID DESC LIMIT 1`,
      [id],
    ).catch(() => [[null]]);
    return row || null;
  };
  const [[periodRow]] = await pool.query(
    `SELECT PERIODID FROM chartering_estimate_tc_master WHERE COMID = ? ORDER BY TCOUTID DESC LIMIT 1`,
    [comId],
  );
  const periodId = periodRow?.PERIODID || 0;
  const latestVcStatement = async () => {
    if (!periodId) return null;
    const [[vc]] = await pool.query(
      `SELECT COMID FROM freight_cost_estimete_master WHERE PERIODID = ? ORDER BY FCAID DESC LIMIT 1`,
      [periodId],
    ).catch(() => [[null]]);
    return vc ? latestOf('invoice_hire_master', vc.COMID) : null;
  };
  const newerVc = (tcDate, vcRow) => Boolean(vcRow?.INVOICE_DATE && tcDate && new Date(vcRow.INVOICE_DATE) > new Date(tcDate));

  const own = await latestOf('invoice_hiretc_master', comId);
  if (own?.INVOICE_NO) {
    invoiceNo = `${tcNo}H${legacyHNumber(own.INVOICE_NO) + 1}`;
    const vcRow = await latestVcStatement();
    if (periodId > 0 && newerVc(own.INVOICE_DATE, vcRow)) {
      invoiceNo = `${tcNo}H${legacyHNumber(vcRow.INVOICE_NO) + 1}`;
    }
    return invoiceNo;
  }
  if (!periodId) return invoiceNo;
  const [[earlier]] = await pool.query(
    `SELECT COMID FROM chartering_estimate_tc_master
     WHERE PERIODID = ? AND COMID < ? ORDER BY TCOUTID DESC LIMIT 1`,
    [periodId, comId],
  );
  if (earlier) {
    const prior = await latestOf('invoice_hiretc_master', earlier.COMID);
    if (prior) {
      invoiceNo = `${tcNo}H${legacyHNumber(prior.INVOICE_NO) + 1}`;
      const vcRow = await latestVcStatement();
      if (newerVc(prior.INVOICE_DATE, vcRow)) invoiceNo = `${tcNo}H${legacyHNumber(vcRow.INVOICE_NO) + 1}`;
    }
    return invoiceNo;
  }
  const vcRow = await latestVcStatement();
  if (vcRow) invoiceNo = `${tcNo}H${legacyHNumber(vcRow.INVOICE_NO) + 1}`;
  return invoiceNo;
}

/* ------------------------------------------------------ approval / alerts */

async function getUserAuthority(pool, userId, col) {
  if (!userId || !col) return false;
  const [[row]] = await pool.query(
    `SELECT ${col} AS flag FROM approval_matrix WHERE MCOMPANYID = ? AND LOGINID = ? LIMIT 1`,
    [COMPANY_ID, userId],
  ).catch(() => [[null]]);
  return Number(row?.flag) === 1;
}

async function getUsersWithAuthority(db, col) {
  const [rows] = await db.query(
    `SELECT am.LOGINID AS id
     FROM approval_matrix am INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${col} = 1 AND l.STATUS = 1`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  return (rows || []).map((row) => String(row.id));
}

async function getUserFlags(pool, userId) {
  const [[row]] = await pool.query(
    `SELECT CONTACT_PERSON, USER_TYPE, PAY_ACCESS FROM login WHERE LOGINID = ? LIMIT 1`,
    [userId],
  ).catch(() => [[null]]);
  return {
    name: str(row?.CONTACT_PERSON),
    mgmt: row?.USER_TYPE === 'mgmt_user',
    payAccess: Number(row?.PAY_ACCESS) === 1,
  };
}

/** Approver counts and the logged-in user's rights (TC:43-49, TC:3213-3252). */
export async function getApprovalContext(pool, userId, { mgmtUser } = {}) {
  const cols = APPROVAL_COLS;
  const [approverRows] = await pool.query(
    `SELECT am.LOGINID AS id, l.CONTACT_PERSON AS name
     FROM approval_matrix am INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${cols.app1} = 1 AND l.STATUS = 1
     ORDER BY l.CONTACT_PERSON`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  const [[counts]] = await pool.query(
    `SELECT SUM(CASE WHEN ${cols.app1} = 1 THEN 1 ELSE 0 END) AS app1,
            SUM(CASE WHEN ${cols.app2} = 1 THEN 1 ELSE 0 END) AS app2
     FROM approval_matrix WHERE MCOMPANYID = ?`,
    [COMPANY_ID],
  ).catch(() => [[{ app1: 0, app2: 0 }]]);
  const hasApp1 = Number(counts?.app1) > 0;
  const hasApp2 = Number(counts?.app2) > 0;
  const [creator, approver1, approver2, flags] = await Promise.all([
    getUserAuthority(pool, userId, cols.creator),
    getUserAuthority(pool, userId, cols.app1),
    getUserAuthority(pool, userId, cols.app2),
    getUserFlags(pool, userId),
  ]);
  const isMgmtUser = mgmtUser != null ? Boolean(mgmtUser) : flags.mgmt;
  let sendForApprovalStatus = 1;
  if (!hasApp1 && !hasApp2) sendForApprovalStatus = 5;
  else if (!hasApp1 && hasApp2) sendForApprovalStatus = 4;
  return {
    approvers: approverRows.map((row) => ({ id: String(row.id), name: row.name || String(row.id) })),
    hasApp1,
    hasApp2,
    creator,
    approver1,
    approver2,
    isMgmtUser,
    canPay: isMgmtUser || flags.payAccess,
    userName: flags.name,
    sendForApprovalStatus,
  };
}

/** Which statuses the user may submit from the current draft status (TC:3213-3252). */
export function allowedStatuses(auth, draftStatus) {
  const hasDraft = draftStatus != null;
  const allowed = new Set();
  if (auth.creator && (!hasDraft || draftStatus === 0 || draftStatus === 2)) {
    allowed.add(0);
    allowed.add(auth.sendForApprovalStatus);
  }
  if (auth.approver1 && (draftStatus === 1 || draftStatus === 4)) {
    allowed.add(2);
    allowed.add(auth.hasApp2 ? 3 : 5);
  }
  if (auth.approver2 && draftStatus === 3) {
    allowed.add(auth.hasApp1 ? 4 : 2);
    allowed.add(5);
  }
  return allowed;
}

async function insertAlerts(conn, { invoiceId, status, invoiceNo, invoiceType, vesselName, creatorId, approvers, userId, userName, redirectTo }) {
  await conn.query(
    `UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFY = ? AND IDENTIFYID = ?`,
    [ALERT_IDENTIFY, invoiceId],
  );
  if (!(status >= 1)) return;
  const label = `${ALERT_IDENTIFY} (${vesselName} - ${invoiceNo})`;
  const name = userName || 'User';
  let recipients = [];
  let comments = '';
  if (status === 1) {
    recipients = approvers.length ? approvers : await getUsersWithAuthority(conn, APPROVAL_COLS.app2);
    comments = `${name} sent ${label} for Level 1 Approval`;
  } else if (status === 2) {
    recipients = creatorId ? [String(creatorId)] : [];
    comments = `${name} sent ${label} for Review`;
  } else if (status === 4) {
    recipients = approvers;
    comments = `${name} sent ${label} for Review`;
  } else if (status === 3) {
    recipients = await getUsersWithAuthority(conn, APPROVAL_COLS.app2);
    comments = `${name} sent ${label} for Level 2 Approval`;
  } else if (status === 5 && invoiceType !== 'PFHS') {
    await conn.query(`UPDATE invoice_hiretc_master SET SYNC_STATUS = 1 WHERE INVOICEID = ?`, [invoiceId]);
    recipients = await getUsersWithAuthority(conn, APPROVAL_COLS.acc);
    comments = `${name} Approved ${label}`;
  }
  for (const to of recipients) {
    await conn.query(
      `INSERT INTO alert_master
         (ADDEDBY, ADDONDATE, SENDTO, REDIRECTTO, SHOW_STATUS, IDENTIFY, COMMENTS, IDENTIFYID, MCOMPANYID)
       VALUES (?, NOW(), ?, ?, 1, ?, ?, ?, ?)`,
      [userId, to, redirectTo, ALERT_IDENTIFY, comments, invoiceId, COMPANY_ID],
    );
  }
}

/* -------------------------------------------------------------- save build */

function rowsOf(payload, key) {
  return parseList(payload[key]);
}

const cleanLine = (row) => ({
  orcId: str(row.orcId),
  description: str(row.description),
  amount: money2(row.amount),
  chkOwnerAcc: chk(row.chkOwnerAcc),
});

const cleanAdj = (row) => ({
  orcId: str(row.orcId),
  fixtureNo: str(row.fixtureNo),
  vessel: str(row.vessel),
  description: str(row.description),
  amount: money2(row.amount),
});

const cleanBunker = (row) => {
  const qty = num(row.qty);
  const price = num(row.price);
  return { bunkerId: str(row.bunkerId), qty, price, amount: fix(qty * price, 2) };
};

/**
 * Validates the posted statement and recomputes every total from the estimate rates (never from client totals).
 * Pure: estimate, prior-statement amounts and the existing row are passed in.
 */
export function buildTcHireSave(payload, { estimate, prevLookup = new Map(), existing = null }) {
  const status = Number(payload.status ?? payload.txtStatus ?? 0);
  if (!Number.isInteger(status) || status < 0 || status > 5) throw httpError('Invalid status.');
  const approvers = parseApprovers(payload.selApprovers);
  if (status === 1 && !approvers.length) throw httpError('Please select Level 1 Approvers first.');

  const invoiceType = str(payload.invoiceType);
  const invoiceNo = str(payload.invoiceNo).replace(/\s+/g, '');
  const invoiceDate = toSqlDate(payload.invoiceDate);
  const exchangeDate = toSqlDate(payload.exchangeDate);
  const exchangeRate = num(payload.exchangeRate);
  const currency = str(payload.exchangeCurrency);
  const paymentTerms = str(payload.paymentTerms);
  const shipOwner = str(payload.shipOwner);
  if (!shipOwner) throw httpError('Creating Company is required.');
  if (!invoiceType) throw httpError('Statement Type is required.');
  if (!invoiceNo) throw httpError('Hire Statement Number is required.');
  if (!invoiceDate) throw httpError('Hire Statement Date is required.');
  if (!(exchangeRate > 0)) throw httpError('Exchange Rate is required.');
  if (!exchangeDate) throw httpError('Exchange Date is required.');
  if (!currency) throw httpError('Exchange To Currency is required.');
  if (!paymentTerms) throw httpError('Payment Terms are required.');

  const chkOffhire = chk(payload.chkOffhire);
  const chkDelivery = chk(payload.chkDelivery);
  const chkRedelivery = chk(payload.chkRedelivery);
  const chkBallast = chk(payload.chkBallast);
  const chkOverconsp = chk(payload.chkOverconsp);

  const postedPeriods = rowsOf(payload, 'periods');
  const periods = estimate.periods.map((est) => {
    const posted = postedPeriods.find((p) => str(p.randomId) === est.randomId) || {};
    return {
      ...est,
      hireFrom: str(posted.hireFrom) || est.deliveryDate,
      hireTo: str(posted.hireTo),
    };
  });
  const missingTo = periods.findIndex((p) => !toSqlDateTime(p.hireTo));
  if (missingTo >= 0) throw httpError('Hire To is required for every period.');

  // Dropped (decision 4): blank adjustment/line rows are not persisted.
  const adjAddRows = rowsOf(payload, 'adjAddRows').map(cleanAdj).filter((r) => !isBlankAdj(r));
  const adjSubRows = rowsOf(payload, 'adjSubRows').map(cleanAdj).filter((r) => !isBlankAdj(r));
  for (const row of [...adjAddRows, ...adjSubRows]) {
    if (!row.orcId || !row.fixtureNo || !row.vessel || !row.description || !row.amount) {
      throw httpError('Please select all the fields in Adjustment.');
    }
  }
  const addRows = rowsOf(payload, 'addRows').map(cleanLine).filter((r) => !isBlankLine(r));
  const subRows = rowsOf(payload, 'subRows').map(cleanLine).filter((r) => !isBlankLine(r));
  for (const row of [...addRows, ...subRows]) {
    if (row.amount > 0 && !row.orcId) throw httpError('Please Select Cost Type.');
  }
  const holdRows = rowsOf(payload, 'holdRows').map(cleanLine).filter((r) => !isBlankLine(r));
  const surveyRows = rowsOf(payload, 'surveyRows').map(cleanLine).filter((r) => !isBlankLine(r));

  const offhireRows = rowsOf(payload, 'offhireRows').map((row) => ({
    reason: str(row.reason),
    offFrom: str(row.offFrom),
    offTo: str(row.offTo),
    percent: row.percent,
    days: row.days,
    hireRate: num(row.hireRate),
    bunkers: parseList(row.bunkers).map(cleanBunker),
  }));
  const bunkerDelRows = rowsOf(payload, 'bunkerDelRows').map(cleanBunker).filter((r) => r.bunkerId);
  const bunkerRedelRows = rowsOf(payload, 'bunkerRedelRows').map(cleanBunker).filter((r) => r.bunkerId);
  const bunkerOverRows = rowsOf(payload, 'bunkerOverRows').map(cleanBunker).filter((r) => r.bunkerId);

  const tickedRecoveries = new Set(parseList(payload.recoveryKeys).map(String));
  const recoveries = estimate.recoveries.filter((r) => tickedRecoveries.has(r.key));
  const prevRefs = parseList(payload.prevStatementKeys).map((key) => {
    const [identify, id] = String(key).split(':');
    return { identify, id };
  }).filter((ref) => ['TC', 'VC'].includes(ref.identify) && ref.id);
  const prevStatements = prevRefs.map((ref) => {
    const found = prevLookup.get(`${ref.identify}:${ref.id}`);
    if (!found) throw httpError(`Previous statement ${ref.id} is not an approved statement of this contract.`);
    return { ...ref, pAmt: found.pAmt };
  });

  const calc = computeTcHireTotals({
    periods,
    chkOffhire,
    chkBallast,
    chkDelivery,
    chkRedelivery,
    chkOverconsp,
    offhireRows,
    addRows,
    subRows,
    holdRows,
    surveyRows,
    adjAddRows,
    adjSubRows,
    bunkerDelRows,
    bunkerRedelRows,
    bunkerOverRows,
    recoveries,
    prevStatements,
  });

  const keptOffhire = chkOffhire ? calc.offhireRows.filter((r) => str(r.reason)) : [];
  return {
    status,
    approvers: status === 0 || status === 1 || !existing ? approvers : parseApprovers(existing.APPROVERS),
    master: {
      INVOICE_DATE: invoiceDate,
      STATUS: status,
      INVOICE_TYPE: invoiceType,
      INVOICE_NO: invoiceNo,
      EXCHANGE_DATE: exchangeDate,
      EXCHANGE_RATE: exchangeRate,
      CURRENCY: currency,
      PAYMENT_TERMS: paymentTerms,
      DESCRIPTION: str(payload.description),
      HIRE_DAYS: 0,
      HIRE_AMT: calc.totalHire,
      CVE: 0,
      CVE_AMT: calc.cveTotal,
      ADD_COMM_PER: 0,
      ADD_COMM_AMT: calc.addCommTotal,
      OFFHIRE_DAYS: 0,
      OFFHIRE_AMT: 0,
      OFFHIRE_CVE: 0,
      OFFHIRE_CVE_AMT: 0,
      FINAL_AMT: calc.finalAmt,
      BRO_COMM_PER: 0,
      BRO_COMM_AMT: calc.broCommTotal,
      CHK_OFFHIRE: chkOffhire,
      CHK_DELIVERY: chkDelivery,
      CHK_REDELIVERY: chkRedelivery,
      SHIP_OWNER: shipOwner,
      TCOUTID: estimate.tcoutId,
      CHK_BALLAST_BONUS: chkBallast,
      BALLAST_BONUS: calc.ballastTotal,
      STATEMENT_DATE: '1970-01-01',
      UPLOAD: str(payload.upload),
      UPLOAD_NAME: str(payload.uploadName),
      CHK_OVERCONSP: chkOverconsp,
      BALANCE_TO_OWNER: calc.balance,
      BANKING_DETAILS: str(estimate.vendor?.BANKING_DETAILS),
      VENDOR_SLAVEID: Number(payload.bankingId) || null,
      BANKINGDETAILID: Number(payload.bankingDetailId) || null,
      PAYMENT_STATUS: str(payload.paymentStatus) || str(existing?.PAYMENT_STATUS) || 'payment_payable',
      IS_SHOW_TC: 1,
    },
    hireFrom: toSqlDateTime(periods[periods.length - 1]?.hireFrom),
    hireTo: toSqlDateTime(periods[periods.length - 1]?.hireTo),
    periodId: Number(estimate.periodId) || null,
    calc,
    addRows,
    subRows,
    adjAddRows,
    adjSubRows,
    holdRows,
    surveyRows,
    periods: periods.map((p, i) => ({
      randomId: p.randomId,
      utilisedDays: calc.periodRows[i].utilisedDays,
      addComm: calc.periodRows[i].addComm,
      broComm: calc.periodRows[i].broComm,
      cve: calc.periodRows[i].cve,
      hireAmt: calc.periodRows[i].hireAmt,
      hireFrom: toSqlDateTime(p.hireFrom),
      hireTo: toSqlDateTime(p.hireTo),
    })),
    offhireRows: keptOffhire,
    bunkerDelRows,
    bunkerRedelRows,
    bunkerOverRows,
    recoveries,
    prevStatements,
  };
}

/* -------------------------------------------------------------- save write */

const CHILD_TABLES = ['slave1', 'slave2', 'slave3', 'slave4', 'slave5', 'slave51', 'slave6', 'slave7', 'adj'];

async function insertRow(conn, table, row) {
  const cols = Object.keys(row);
  const [result] = await conn.query(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    cols.map((col) => row[col]),
  );
  return result;
}

/** insertInvoiceHireDetailsTC (FN:32647-33234): runs inside the caller's transaction on `conn`. */
export async function writeTcHireStatement(conn, built, ctx) {
  const { userId, comId, randomId, existing, vesselName, userName, creatorId, redirectTo, recentWork } = ctx;
  let invoiceId;
  if (!existing) {
    const result = await insertRow(conn, 'invoice_hiretc_master', {
      MCOMPANYID: COMPANY_ID,
      MODULEID: MODULE_ID,
      COMID: comId,
      RANDOMID: randomId,
      ...built.master,
      APPROVERS: built.approvers.join(','),
      CREATOR: userId,
      L_UPDATED_BY: userId,
    });
    invoiceId = result.insertId;
    await conn.query(`UPDATE invoice_hiretc_master SET L_UP_TIME = NOW() WHERE INVOICEID = ?`, [invoiceId]);
  } else {
    invoiceId = existing.INVOICEID;
    const sets = {
      ...built.master,
      APPROVERS: built.approvers.join(','),
      HIRE_FROM: built.hireFrom,
      HIRE_TO: built.hireTo,
      L_UPDATED_BY: userId,
    };
    const cols = Object.keys(sets);
    await conn.query(
      `UPDATE invoice_hiretc_master SET ${cols.map((c) => `${c} = ?`).join(', ')}, L_UP_TIME = NOW()
       WHERE INVOICEID = ?`,
      [...cols.map((c) => sets[c]), invoiceId],
    );
    for (const table of CHILD_TABLES) {
      await conn.query(`DELETE FROM invoice_hiretc_${table} WHERE INVOICEID = ?`, [invoiceId]);
    }
  }

  const line = (row, identify, extra = {}) => insertRow(conn, 'invoice_hiretc_slave1', {
    INVOICEID: invoiceId,
    DESCRIPTION: row.description,
    AMOUNT: row.amount,
    IDENTIFY: identify,
    PERIOD_ID: built.periodId,
    ...extra,
  });
  for (const row of built.addRows) await line(row, 'ADD', { ORC_ID: row.orcId || null });
  for (const row of built.subRows) await line(row, 'SUB', { ORC_ID: row.orcId || null });
  const adj = (row, identify) => insertRow(conn, 'invoice_hiretc_adj', {
    INVOICEID: invoiceId,
    DESCRIPTION: row.description,
    AMOUNT: row.amount,
    IDENTIFY: identify,
    ORC_ID: row.orcId,
    FIXTURE_NO: row.fixtureNo,
    VESSEL: row.vessel,
  });
  for (const row of built.adjAddRows) await adj(row, 'ADD');
  for (const row of built.adjSubRows) await adj(row, 'SUB');
  for (const period of built.periods) {
    await insertRow(conn, 'invoice_hiretc_slave3', {
      INVOICEID: invoiceId,
      RANDOMID: period.randomId,
      UTILISED_DAYS: period.utilisedDays,
      ADD_COMM: period.addComm,
      BROKERAGE_AMT: period.broComm,
      CVE_AMT: period.cve,
      HIRE_AMT: period.hireAmt,
      HIRE_FROM: period.hireFrom,
      HIRE_TO: period.hireTo,
    });
  }
  for (const row of built.holdRows) await line(row, 'HOLD_CLEANING');
  for (const row of built.surveyRows) await line(row, 'HIRE_SURVEY', { CHK_OWNER_ACC: row.chkOwnerAcc ? 1 : 0 });

  for (const row of built.offhireRows) {
    const result = await insertRow(conn, 'invoice_hiretc_slave5', {
      INVOICEID: invoiceId,
      OFFHIRE_REASON: row.reason,
      OFF_HIRE_FROM: toSqlDateTime(row.offFrom) || OFFHIRE_EPOCH,
      OFF_HIRE_TO: toSqlDateTime(row.offTo) || OFFHIRE_EPOCH,
      OFF_HIRE_PERCENT: num(row.percent),
      OFF_HIRE_DAYS: row.days,
      OF_HIRE_AMT: row.amount,
      OFF_HIRE_RATE: row.hireRate,
      PERIOD_ID: built.periodId,
    });
    for (const bunker of row.bunkers) {
      // A row without a grade still counts (Legacy); only skip a row with nothing in it.
      if (!bunker.bunkerId && !bunker.amount) continue;
      await insertRow(conn, 'invoice_hiretc_slave51', {
        INVOICE_SLAVE5ID: result.insertId,
        INVOICEID: invoiceId,
        BUNKERID: Number(bunker.bunkerId) || null,
        BUNKER_QTY: bunker.qty,
        BUNKER_PRICE: bunker.price,
        BUNKER_AMT: bunker.amount,
        PERIOD_ID: built.periodId,
      });
    }
  }
  const bunkerSets = [
    ['OVERCONSP', built.bunkerOverRows],
    ['DEL', built.bunkerDelRows],
    ['REDEL', built.bunkerRedelRows],
  ];
  for (const [identify, rows] of bunkerSets) {
    for (const row of rows) {
      await insertRow(conn, 'invoice_hiretc_slave2', {
        INVOICEID: invoiceId,
        BUNKERID: Number(row.bunkerId),
        BUNKER_QTY: row.qty,
        BUNKER_PRICE: row.price,
        BUNKER_AMT: row.amount,
        IDENTIFY: identify,
      });
    }
  }
  for (const row of built.recoveries) {
    await insertRow(conn, 'invoice_hiretc_slave6', {
      INVOICEID: invoiceId,
      VENDORID: row.vendorId,
      IDENTITY: Number(row.expenseTypeId) || 0,
      AMOUNT: String(row.amount),
      DESCRIPTION: row.description,
    });
  }
  for (const row of built.prevStatements) {
    await insertRow(conn, 'invoice_hiretc_slave7', {
      INVOICEID: invoiceId,
      PINVOICEID: Number(row.id),
      IDENTIFY: row.identify,
    });
  }

  await dbLogRecentWork(userId, recentWork(invoiceId), conn);
  await insertAlerts(conn, {
    invoiceId,
    status: built.status,
    invoiceNo: built.master.INVOICE_NO,
    invoiceType: built.master.INVOICE_TYPE,
    vesselName,
    creatorId: existing ? creatorId : userId,
    approvers: built.approvers,
    userId,
    userName,
    redirectTo: redirectTo(invoiceId),
  });
  return { invoiceId, comId, randomId };
}

/* ------------------------------------------------------------ list / load */

/** One saved (STATUS 5) statement as shown in the TC:3255-3395 list. */
async function loadSavedList(pool, { comId, estimate, mgmtUser }) {
  const [rows] = await pool.query(
    `SELECT m.*, l.CONTACT_PERSON AS UPDATED_BY_NAME
     FROM invoice_hiretc_master m
     LEFT JOIN login l ON l.LOGINID = m.L_UPDATED_BY
     WHERE m.COMID = ? AND m.MODULEID = ? AND m.MCOMPANYID = ? AND m.STATUS = 5
     ORDER BY m.INVOICE_DATE ASC, m.INVOICEID ASC`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  const ids = rows.map((row) => row.INVOICEID);
  const [slave3] = ids.length
    ? await pool.query(
      `SELECT INVOICEID, RANDOMID, UTILISED_DAYS, HIRE_FROM, HIRE_TO FROM invoice_hiretc_slave3
       WHERE INVOICEID IN (?) ORDER BY INVOICE_SLAVE3ID`,
      [ids],
    )
    : [[]];
  const rateOf = new Map(estimate.periods.map((p) => [p.randomId, p.rate]));
  return rows.map((row, index) => {
    const periods = slave3.filter((s) => s.INVOICEID === row.INVOICEID);
    const type = str(row.INVOICE_TYPE);
    return {
      invoiceId: String(row.INVOICEID),
      tcNo: estimate.tcNo,
      invoiceDate: fmtDate(row.INVOICE_DATE),
      invoiceType: type,
      invoiceTypeLabel: type === 'Interim-Period-Final' ? 'Period Interim-Final' : type,
      invoiceNo: str(row.INVOICE_NO),
      hireDays: days5(periods.reduce((sum, s) => sum + num(s.UTILISED_DAYS), 0)),
      periodLines: periods.map((s) => `${rateOf.get(str(s.RANDOMID)) ?? ''}(${fmtDateTime(s.HIRE_FROM)} - ${fmtDateTime(s.HIRE_TO)})`),
      amount: money2(row.BALANCE_TO_OWNER),
      upload: str(row.UPLOAD),
      uploadName: str(row.UPLOAD_NAME),
      pAmt: money2(row.P_AMT),
      pDate: fmtDate(row.P_DATE),
      paymentStatus: str(row.PAYMENT_STATUS),
      lastUpdatedBy: str(row.UPDATED_BY_NAME || row.L_UPDATED_BY),
      lastUpdatedAt: row.L_UP_TIME instanceof Date ? fmtDateTime(row.L_UP_TIME) : str(row.L_UP_TIME),
      canPayment: type !== 'Accrual' && type !== 'PFHS',
      canOpen: Boolean(mgmtUser) && index === rows.length - 1,
      canDelete: true,
    };
  });
}

async function loadInvoiceRows(pool, invoiceId) {
  const [slave1] = await pool.query(
    `SELECT ORC_ID, DESCRIPTION, AMOUNT, IDENTIFY, CHK_OWNER_ACC FROM invoice_hiretc_slave1
     WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE1ID`,
    [invoiceId],
  );
  const [adj] = await pool.query(
    `SELECT ORC_ID, FIXTURE_NO, VESSEL, DESCRIPTION, AMOUNT, IDENTIFY FROM invoice_hiretc_adj
     WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE1ID`,
    [invoiceId],
  );
  const [slave2] = await pool.query(
    `SELECT BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT, IDENTIFY FROM invoice_hiretc_slave2
     WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE2ID`,
    [invoiceId],
  );
  const [slave3] = await pool.query(
    `SELECT RANDOMID, UTILISED_DAYS, HIRE_AMT, ADD_COMM, BROKERAGE_AMT, CVE_AMT, HIRE_FROM, HIRE_TO
     FROM invoice_hiretc_slave3 WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE3ID`,
    [invoiceId],
  );
  const [slave5] = await pool.query(
    `SELECT INVOICE_SLAVE5ID, OFFHIRE_REASON, OFF_HIRE_FROM, OFF_HIRE_TO, OFF_HIRE_PERCENT, OFF_HIRE_DAYS,
            OF_HIRE_AMT, OFF_HIRE_RATE FROM invoice_hiretc_slave5 WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE5ID`,
    [invoiceId],
  );
  const [slave51] = await pool.query(
    `SELECT INVOICE_SLAVE5ID, BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT FROM invoice_hiretc_slave51
     WHERE INVOICEID = ? ORDER BY INV_SUB_SLAVEID`,
    [invoiceId],
  );
  const [slave6] = await pool.query(
    `SELECT VENDORID, IDENTITY, AMOUNT, DESCRIPTION FROM invoice_hiretc_slave6
     WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE6ID`,
    [invoiceId],
  );
  const [slave7] = await pool.query(
    `SELECT PINVOICEID, IDENTIFY FROM invoice_hiretc_slave7 WHERE INVOICEID = ? ORDER BY INV_SLAVEID`,
    [invoiceId],
  );
  const byIdentify = (id) => slave1.filter((r) => String(r.IDENTIFY).toUpperCase() === id);
  const bunkersOf = (id) => slave2.filter((r) => String(r.IDENTIFY).toUpperCase() === id).map(mapBunker);
  return {
    addRows: byIdentify('ADD').map(mapLine),
    subRows: byIdentify('SUB').map(mapLine),
    holdRows: byIdentify('HOLD_CLEANING').map(mapLine),
    surveyRows: byIdentify('HIRE_SURVEY').map(mapLine),
    adjAddRows: adj.filter((r) => String(r.IDENTIFY).toUpperCase() !== 'SUB').map(mapAdj),
    adjSubRows: adj.filter((r) => String(r.IDENTIFY).toUpperCase() === 'SUB').map(mapAdj),
    bunkerDelRows: bunkersOf('DEL'),
    bunkerRedelRows: bunkersOf('REDEL'),
    bunkerOverRows: bunkersOf('OVERCONSP'),
    periods: slave3.map((r) => ({
      randomId: str(r.RANDOMID),
      utilisedDays: days5(r.UTILISED_DAYS),
      hireAmt: money2(r.HIRE_AMT),
      addComm: money2(r.ADD_COMM),
      broComm: money2(r.BROKERAGE_AMT),
      cve: money2(r.CVE_AMT),
      hireFrom: fmtDateTime(r.HIRE_FROM),
      hireTo: fmtDateTime(r.HIRE_TO),
    })),
    offhireRows: slave5.map((r) => ({
      reason: str(r.OFFHIRE_REASON),
      offFrom: fmtDateTime(r.OFF_HIRE_FROM),
      offTo: fmtDateTime(r.OFF_HIRE_TO),
      percent: num(r.OFF_HIRE_PERCENT),
      days: days5(r.OFF_HIRE_DAYS),
      hireRate: num(r.OFF_HIRE_RATE),
      amount: money2(r.OF_HIRE_AMT),
      bunkers: slave51.filter((b) => b.INVOICE_SLAVE5ID === r.INVOICE_SLAVE5ID).map(mapBunker),
    })),
    recoveryRows: slave6.map((r) => ({
      vendorId: str(r.VENDORID),
      expenseTypeId: str(r.IDENTITY),
      amount: money2(r.AMOUNT),
      description: str(r.DESCRIPTION),
    })),
    linkRows: slave7.map((r) => ({ id: String(r.PINVOICEID), identify: str(r.IDENTIFY) })),
  };
}

async function loadBunkerGrades(pool) {
  const [rows] = await pool.query(
    `SELECT BUNKERGRADEID AS id, NAME AS name FROM bunker_grade_master WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => [[]]);
  return rows.map((row) => ({ id: String(row.id), name: row.name }));
}

async function loadFixtureOptions(pool) {
  const [tcRows] = await pool.query(
    `SELECT m.TC_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL AND m.TC_NO IS NOT NULL AND TRIM(m.TC_NO) != ''
     ORDER BY m.TCOUTID DESC LIMIT 200`,
  ).catch(() => [[]]);
  const [vcRows] = await pool.query(
    `SELECT m.VOYAGE_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL AND m.VOYAGE_NO IS NOT NULL AND TRIM(m.VOYAGE_NO) != ''
     ORDER BY m.FCAID DESC LIMIT 400`,
  ).catch(() => [[]]);
  const seen = new Set();
  const fixtures = [];
  const vessels = new Map();
  for (const row of [...tcRows, ...vcRows]) {
    const fixtureNo = str(row.fixtureNo);
    if (!fixtureNo || seen.has(fixtureNo)) continue;
    seen.add(fixtureNo);
    const vesselId = str(row.vesselId);
    const vesselName = str(row.vesselName);
    fixtures.push({ id: fixtureNo, name: fixtureNo, vesselId, vesselName });
    if (vesselId && !vessels.has(vesselId)) vessels.set(vesselId, { id: vesselId, name: vesselName || vesselId });
  }
  return { fixtures, vessels: [...vessels.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Approved statements that the new statement may deduct (TC:3079, TC:3120). */
async function loadPreviousStatements(pool, siblings) {
  const out = [];
  if (siblings.tcComIds.length) {
    const [rows] = await pool.query(
      `SELECT INVOICEID, INVOICE_NO, INVOICE_DATE, INVOICE_TYPE, P_AMT FROM invoice_hiretc_master
       WHERE COMID IN (?) AND MODULEID = ? AND MCOMPANYID = ? AND STATUS = 5
       ORDER BY INVOICE_DATE ASC, INVOICEID ASC`,
      [siblings.tcComIds, MODULE_ID, COMPANY_ID],
    );
    rows.forEach((row) => out.push({ identify: 'TC', row }));
  }
  if (siblings.vcComIds.length) {
    const [rows] = await pool.query(
      `SELECT INVOICEID, INVOICE_NO, INVOICE_DATE, INVOICE_TYPE, P_AMT FROM invoice_hire_master
       WHERE COMID IN (?) AND MODULEID = ? AND MCOMPANYID = ? AND STATUS = 5 AND IS_SHOW_TC = 1
       ORDER BY INVOICE_DATE ASC, INVOICEID ASC`,
      [siblings.vcComIds, MODULE_ID, COMPANY_ID],
    ).catch(() => [[]]);
    rows.forEach((row) => out.push({ identify: 'VC', row }));
  }
  return out.map(({ identify, row }) => ({
    key: `${identify}:${row.INVOICEID}`,
    invoiceId: String(row.INVOICEID),
    identify,
    invoiceNo: str(row.INVOICE_NO),
    invoiceType: str(row.INVOICE_TYPE),
    invoiceDate: fmtDate(row.INVOICE_DATE),
    pAmt: money2(row.P_AMT),
  }));
}

async function findInvoice(pool, where, params) {
  const [[row]] = await pool.query(
    `SELECT m.*, l.CONTACT_PERSON AS UPDATED_BY_NAME
     FROM invoice_hiretc_master m LEFT JOIN login l ON l.LOGINID = m.L_UPDATED_BY
     WHERE ${where} ORDER BY m.INVOICEID DESC LIMIT 1`,
    params,
  );
  return row || null;
}

const SCOPE = 'm.COMID = ? AND m.MODULEID = ? AND m.MCOMPANYID = ?';

/** Merge stored period rows over the estimate periods. */
function formPeriods(estimate, stored, { newMode }) {
  return estimate.periods.map((est) => {
    const hit = stored.find((s) => s.randomId === est.randomId);
    return {
      randomId: est.randomId,
      totalDays: est.totalDays,
      dailyRate: est.rate,
      ballastBonus: est.ballast,
      addCommPer: est.addCommPer,
      broCommPer: est.broCommPer,
      cveMonth: est.cveMonth,
      deliveryDate: est.deliveryDate,
      redeliveryDate: est.redeliveryDate,
      hireFrom: newMode || !hit ? est.deliveryDate : hit.hireFrom,
      hireTo: newMode ? '' : (hit?.hireTo || ''),
    };
  });
}

/**
 * GET form (TC:1-3395). `invoiceId` shows one saved statement read-only (no writes: Legacy's Open is a
 * separate explicit action). Without it: the open draft (STATUS < 5) or a new statement carried forward.
 */
export async function loadTcHireForm(pool, { comId, randomId, page = '1', invoiceId = '', userId = appContext.userId, mgmtUser }) {
  const estimate = await loadTcEstimate(pool, comId, randomId);
  const siblings = await loadPeriodSiblings(pool, comId, estimate.periodId);
  const auth = await getApprovalContext(pool, userId, { mgmtUser });

  const draft = await findInvoice(pool, `${SCOPE} AND m.STATUS < 5`, [comId, MODULE_ID, COMPANY_ID]);
  const latest = await findInvoice(pool, SCOPE, [comId, MODULE_ID, COMPANY_ID]);
  const approved = await findInvoice(pool, `${SCOPE} AND m.STATUS = 5`, [comId, MODULE_ID, COMPANY_ID]);

  let viewing = null;
  if (str(invoiceId)) {
    viewing = await findInvoice(pool, `m.INVOICEID = ? AND m.COMID = ?`, [invoiceId, comId]);
    if (!viewing) throw httpError('Hire statement not found.', 404);
  }
  const shown = viewing || draft;
  const recMode = Boolean(shown);
  const rep = shown || latest;
  const srcId = shown ? shown.INVOICEID : approved?.INVOICEID;
  const src = srcId ? await loadInvoiceRows(pool, srcId) : null;

  const prevStatements = await loadPreviousStatements(pool, siblings);
  const [repLinks] = rep
    ? await pool.query(`SELECT PINVOICEID, IDENTIFY FROM invoice_hiretc_slave7 WHERE INVOICEID = ?`, [rep.INVOICEID])
    : [[]];
  const linked = new Set(repLinks.map((r) => `${r.IDENTIFY}:${r.PINVOICEID}`));
  const prevForm = prevStatements.map((p) => ({
    ...p,
    checked: p.identify === 'VC'
      ? linked.has(p.key)
      : (recMode ? linked.has(p.key) : (linked.has(p.key) || p.invoiceType === 'FHS2' || p.invoiceType === 'Final')),
  }));

  const [repRecov] = rep
    ? await pool.query(
      `SELECT VENDORID, IDENTITY FROM invoice_hiretc_slave6 WHERE INVOICEID = ?`,
      [rep.INVOICEID],
    )
    : [[]];
  const [anyRecov] = await pool.query(
    `SELECT s.VENDORID, s.IDENTITY FROM invoice_hiretc_slave6 s
     INNER JOIN invoice_hiretc_master m ON m.INVOICEID = s.INVOICEID
     WHERE m.COMID = ?`,
    [comId],
  );
  const hasRecov = (list, r) => list.some((x) => str(x.VENDORID) === r.vendorId && str(x.IDENTITY) === r.expenseTypeId);
  const recoveryForm = estimate.recoveries.map((r) => ({
    ...r,
    checked: hasRecov(repRecov, r) || (!recMode && hasRecov(anyRecov, r)),
  }));

  const periods = formPeriods(estimate, src?.periods || [], { newMode: !recMode });

  // Off-hire source precedence (TC:2301-2700): statement rows, else the previous approved statement, else the estimate.
  let offhireRows = src?.offhireRows || [];
  if (!offhireRows.length && !recMode) {
    const [est4] = await pool.query(
      `SELECT TC_SLAVE4ID, OFFHIRE_REASON, OFF_HIRE_FROM, OFF_HIRE_TO, OFF_HIRE_DAYS, OFF_HIRE_RATE, OF_HIRE_AMT
       FROM chartering_tc_estimate_slave4 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE4ID`,
      [estimate.slave1.TC_SLAVE1ID],
    );
    const [est5] = await pool.query(
      `SELECT TC_SLAVE4ID, BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT FROM chartering_tc_estimate_slave5
       WHERE TC_SLAVE1ID = ? AND IS_OWNER_ACCOUNT = 1 ORDER BY TC_SALVE5ID`,
      [estimate.slave1.TC_SLAVE1ID],
    );
    offhireRows = est4.map((r) => ({
      reason: str(r.OFFHIRE_REASON),
      offFrom: fmtDateTime(r.OFF_HIRE_FROM),
      offTo: fmtDateTime(r.OFF_HIRE_TO),
      percent: 100,
      days: days5(r.OFF_HIRE_DAYS),
      hireRate: num(r.OFF_HIRE_RATE),
      amount: money2(r.OF_HIRE_AMT),
      bunkers: est5.filter((b) => b.TC_SLAVE4ID === r.TC_SLAVE4ID).map(mapBunker),
    }));
  }

  // DEL / REDEL bunkers: estimate when no statement exists yet (TC:2757-2900).
  let delRows = src?.bunkerDelRows || [];
  let redelRows = src?.bunkerRedelRows || [];
  if (!srcId) {
    const [est3] = await pool.query(
      `SELECT BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT, IDENTIFY FROM chartering_tc_estimate_slave3
       WHERE TC_SLAVE1ID = ? AND IDENTIFY IN ('DEL', 'REDEL') ORDER BY TC_SLAVE3ID`,
      [estimate.slave1.TC_SLAVE1ID],
    );
    delRows = est3.filter((r) => r.IDENTIFY === 'DEL').map(mapBunker);
    redelRows = est3.filter((r) => r.IDENTIFY === 'REDEL').map(mapBunker);
  }

  const keepFilled = (rows = []) => (recMode ? rows : rows.filter((r) => !isBlankLine(r)));
  const surveyRows = src?.surveyRows?.length ? src.surveyRows : [
    { orcId: '', description: 'Joint On-Hire Survey', amount: 0, chkOwnerAcc: false },
    { orcId: '', description: 'Joint Off-Hire Survey', amount: 0, chkOwnerAcc: false },
  ];

  // Adjustments come from the latest statement (rep), TC:1860/2188.
  const repRows = rep && rep.INVOICEID === srcId ? src : (rep ? await loadInvoiceRows(pool, rep.INVOICEID) : null);
  const adjAddRows = (repRows?.adjAddRows || []).filter((r) => recMode || !isBlankAdj(r));
  const adjSubRows = (repRows?.adjSubRows || []).filter((r) => recMode || !isBlankAdj(r));

  const status = shown ? Number(shown.STATUS) : null;
  const form = {
    invoiceId: shown ? String(shown.INVOICEID) : '',
    status,
    invoiceType: str(rep?.INVOICE_TYPE) || 'Interim',
    invoiceNo: recMode ? str(shown.INVOICE_NO) : await nextTcInvoiceNo(pool, { tcNo: estimate.tcNo, comId }),
    invoiceDate: recMode ? fmtDate(shown.INVOICE_DATE) : todayDmy(),
    // Legacy shows the latest statement's rate, blank on a first statement (invoice_hiretc.php:1685).
    exchangeRate: rep ? String(num(rep.EXCHANGE_RATE)) : '',
    exchangeDate: rep ? fmtDate(rep.EXCHANGE_DATE) : '',
    exchangeCurrency: str(rep?.CURRENCY) || 'USD',
    paymentTerms: str(rep?.PAYMENT_TERMS),
    description: str(rep?.DESCRIPTION),
    shipOwner: str(rep?.SHIP_OWNER),
    bankingId: rep?.VENDOR_SLAVEID ? String(rep.VENDOR_SLAVEID) : '',
    bankingDetailId: rep?.BANKINGDETAILID ? String(rep.BANKINGDETAILID) : '',
    paymentStatus: str(rep?.PAYMENT_STATUS) || 'payment_payable',
    // Legacy's <select multiple> can only post listed approvers, so drop carried-over ids that are not listed.
    selApprovers: parseApprovers(rep?.APPROVERS)
      .filter((id) => auth.approvers.some((row) => String(row.id) === id)),
    upload: recMode ? str(shown.UPLOAD) : '',
    uploadName: recMode ? str(shown.UPLOAD_NAME) : '',
    chkOffhire: rep ? Number(rep.CHK_OFFHIRE) === 1 : true,
    chkDelivery: Number(rep?.CHK_DELIVERY) === 1,
    chkRedelivery: Number(rep?.CHK_REDELIVERY) === 1,
    chkBallast: Number(rep?.CHK_BALLAST_BONUS) === 1,
    chkOverconsp: Number(rep?.CHK_OVERCONSP) === 1,
    periods,
    addRows: keepFilled(src?.addRows),
    subRows: keepFilled(src?.subRows),
    // Legacy starts Hold Cleaning with one "ILOHC" row when there is none to copy (invoice_hiretc.php:2957-2962).
    holdRows: keepFilled(src?.holdRows).length ? keepFilled(src?.holdRows) : [{ description: 'ILOHC', amount: '' }],
    surveyRows,
    adjAddRows,
    adjSubRows,
    offhireRows,
    bunkerDelRows: delRows,
    bunkerRedelRows: redelRows,
    bunkerOverRows: src?.bunkerOverRows || [],
    recoveries: recoveryForm,
    prevStatements: prevForm,
  };

  const readOnly = Boolean(viewing) || allowedStatuses(auth, status).size === 0;
  const owner = estimate.vendor;
  const vendorInternalId = owner?.VENDORID != null ? String(owner.VENDORID) : '';
  const [owners] = await pool.query(
    `SELECT CODE AS id, CONCAT(NAME, ' (', CODE, ')') AS name FROM vendor_master
     WHERE STATUS = 1 AND VENDOR_TYPEID = 11 AND MCOMPANYID = ? ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  const [orc] = await pool.query(
    `SELECT LASER_CODE AS id, NAME AS name FROM owner_related_cost_master WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => [[]]);
  const [companyBanking] = await pool.query(
    `SELECT BD_ID AS id, CONCAT(NAME, ' - ', BANK) AS name FROM banking_details WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => [[]]);
  const vendorBanking = vendorInternalId ? await dbGetVendorBanking(vendorInternalId).catch(() => []) : [];
  const fixtureOptions = await loadFixtureOptions(pool);
  const existingInvoices = await loadSavedList(pool, { comId, estimate, mgmtUser: auth.isMgmtUser });

  const stored = shown ? {
    finalAmt: money2(shown.FINAL_AMT),
    balanceToOwner: money2(shown.BALANCE_TO_OWNER),
    hireAmt: money2(shown.HIRE_AMT),
    cveAmt: money2(shown.CVE_AMT),
    addCommAmt: money2(shown.ADD_COMM_AMT),
    broCommAmt: money2(shown.BRO_COMM_AMT),
  } : null;

  return {
    comId: String(comId),
    randomId: estimate.randomId,
    page: String(page || '1'),
    tcoutId: estimate.tcoutId,
    periodId: estimate.periodId,
    tcNo: estimate.tcNo,
    vesselName: estimate.vesselName,
    vesselImoId: estimate.vesselImoId,
    cpDate: estimate.cpDate,
    cpNumber: estimate.cpNumber,
    deliveryPort: estimate.deliveryPort,
    redeliveryPort: estimate.redeliveryPort,
    deliveryDate: estimate.periods[0]?.deliveryDate || '',
    redeliveryDate: estimate.periods[0]?.redeliveryDate || '',
    estHireDays: estimate.estHireDays,
    hireRates: [...new Set(estimate.periods.map((p) => p.rate))],
    vendorId: estimate.ownerCode,
    vendorName: str(owner?.NAME),
    vendorAddress: [
      owner?.NAME,
      owner?.STREET_1,
      owner?.STREET_2,
      [owner?.CITY, owner?.COUNTRY, owner?.CITY_POSTAL_CODE].map(str).filter(Boolean).join(' '),
    ].map(str).filter(Boolean).join(', '),
    vendorInternalId,
    // Legacy hides the creation form once an approved Accrual statement exists (invoice_hiretc.php:3494-3507).
    accrualLocked: existingInvoices.some((r) => r.invoiceType === 'Accrual'),
    invoiceTypes: TC_INVOICE_TYPES,
    currencies: TC_CURRENCIES,
    owners: owners.map((row) => ({ id: String(row.id), name: row.name })),
    orcOptions: orc.map((row) => ({ id: str(row.id), name: row.name })),
    bunkerGrades: await loadBunkerGrades(pool),
    fixtures: fixtureOptions.fixtures,
    vessels: fixtureOptions.vessels,
    vendorBanking,
    companyBankingDetails: companyBanking.map((row) => ({ id: String(row.id), name: row.name })),
    approvers: auth.approvers,
    auth: {
      creator: auth.creator,
      approver1: auth.approver1,
      approver2: auth.approver2,
      hasApp1: auth.hasApp1,
      hasApp2: auth.hasApp2,
      isMgmtUser: auth.isMgmtUser,
      canPay: auth.canPay,
      sendForApprovalStatus: auth.sendForApprovalStatus,
    },
    hasApproved: Boolean(approved),
    viewingSaved: Boolean(viewing),
    readOnly,
    lastUpdatedBy: recMode ? str(shown.UPDATED_BY_NAME || shown.L_UPDATED_BY) : '',
    lastUpdatedAt: recMode ? fmtDateTime(shown.L_UP_TIME) : '',
    storedTotals: stored,
    recomputed: shown ? computeTcHireTotals(calcInputFromForm(form)) : null,
    existingInvoices,
    form,
  };
}

/* ------------------------------------------------------------ save (API) */

export async function saveTcHireStatement(payload = {}, { userId = appContext.userId, mgmtUser } = {}) {
  const pool = getPool();
  const comId = str(payload.comId || payload.comid);
  if (!comId) throw httpError('COMID is required.');
  const estimate = await loadTcEstimate(pool, comId, str(payload.randomId));

  const siblings = await loadPeriodSiblings(pool, comId, estimate.periodId);
  const prevLookup = new Map();
  for (const p of await loadPreviousStatements(pool, siblings)) prevLookup.set(p.key, { pAmt: p.pAmt });

  const invoiceId = str(payload.invoiceId);
  const draft = await findInvoice(pool, `${SCOPE} AND m.STATUS < 5`, [comId, MODULE_ID, COMPANY_ID]);
  let existing = null;
  if (invoiceId) {
    existing = await findInvoice(pool, `m.INVOICEID = ? AND m.COMID = ?`, [invoiceId, comId]);
    if (!existing) throw httpError('Hire statement not found.', 404);
    if (Number(existing.STATUS) === 5) throw httpError('An approved hire statement cannot be edited. Reopen it first.', 409);
  } else if (draft) {
    throw httpError('A draft hire statement already exists for this contract. Reload the page to continue it.', 409);
  }

  const auth = await getApprovalContext(pool, userId, { mgmtUser });
  const status = Number(payload.status ?? 0);
  const allowed = allowedStatuses(auth, existing ? Number(existing.STATUS) : null);
  if (!allowed.has(status)) throw httpError('You are not allowed to submit this hire statement in its current status.', 403);

  const built = buildTcHireSave(payload, { estimate, prevLookup, existing });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const page = str(payload.page || '1') || '1';
    const saved = await writeTcHireStatement(conn, built, {
      userId,
      comId,
      randomId: Number(estimate.randomId),
      existing,
      vesselName: estimate.vesselName,
      userName: auth.userName,
      creatorId: existing?.CREATOR,
      redirectTo: () => `./invoice_hiretc.php?comid=${encodeURIComponent(comId)}&page=${encodeURIComponent(page)}&randomid=${encodeURIComponent(estimate.randomId)}`,
      recentWork: () => (existing
        ? `${built.master.INVOICE_TYPE} TC Hire Statement (${built.master.INVOICE_NO}) Updated Successfully.`
        : `${built.master.INVOICE_TYPE} Hire Statement (${built.master.INVOICE_NO}) Created Successfully.`),
    });
    await conn.commit();
    return {
      msg: 0,
      invoiceId: saved.invoiceId,
      comId,
      status: built.status,
      invoiceNo: built.master.INVOICE_NO,
      finalAmt: built.master.FINAL_AMT,
      balanceToOwner: built.master.BALANCE_TO_OWNER,
      hireAmt: built.master.HIRE_AMT,
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/* ------------------------------------------------- payment / open / delete */

/** insertHirePaymentReceivedDetailsTC (FN:33236). Only mgmt users or PAY_ACCESS may record payments. */
export async function receiveTcHirePayment(invoiceId, body = {}, { userId = appContext.userId, mgmtUser } = {}) {
  const pool = getPool();
  const id = str(invoiceId);
  if (!id) throw httpError('Invoice id is required.');
  const auth = await getApprovalContext(pool, userId, { mgmtUser });
  if (!auth.canPay) throw httpError('You do not have payment rights for hire statements.', 403);
  const amount = money2(body.amount);
  if (!(amount > 0)) throw httpError('Payment amount is required.');
  const date = toSqlDate(body.paymentDate);
  if (!date) throw httpError('Payment date is required.');

  const [[row]] = await pool.query(
    `SELECT INVOICEID, STATUS, INVOICE_TYPE FROM invoice_hiretc_master
     WHERE INVOICEID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw httpError('Hire statement not found.', 404);
  if (Number(row.STATUS) !== 5) throw httpError('Payments can only be recorded on approved hire statements.', 409);
  if (['Accrual', 'PFHS'].includes(str(row.INVOICE_TYPE))) throw httpError('Payment is not available for this statement type.', 409);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE invoice_hiretc_master
       SET P_REMARKS = ?, P_AMT = ?, P_DATE = ?, ATTACHMENTS = ?, ATTACHMENTS_NAME = ?,
           PAYMENT_STATUS = 'payment_payable', ACC_USER = ?
       WHERE INVOICEID = ?`,
      [str(body.remarks), amount, date, str(body.upload), str(body.uploadName), userId, id],
    );
    await conn.query(
      `UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFY = ? AND IDENTIFYID = ?`,
      [ALERT_IDENTIFY, id],
    );
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { msg: 0, invoiceId: id, amount };
}

/** Open (TC:31-39): mgmt users only, only the last approved statement of the contract. */
export async function reopenTcHireStatement(invoiceId, { mgmtUser, userId = appContext.userId } = {}) {
  const pool = getPool();
  const id = str(invoiceId);
  if (!id) throw httpError('Invoice id is required.');
  const auth = await getApprovalContext(pool, userId, { mgmtUser });
  if (!auth.isMgmtUser) throw httpError('Only management users can open hire statements.', 403);
  const [[row]] = await pool.query(
    `SELECT INVOICEID, COMID, STATUS FROM invoice_hiretc_master
     WHERE INVOICEID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw httpError('Hire statement not found.', 404);
  if (Number(row.STATUS) !== 5) throw httpError('Only approved hire statements can be opened.', 409);
  const [[last]] = await pool.query(
    `SELECT INVOICEID FROM invoice_hiretc_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND STATUS = 5
     ORDER BY INVOICE_DATE DESC, INVOICEID DESC LIMIT 1`,
    [row.COMID, MODULE_ID, COMPANY_ID],
  );
  if (String(last?.INVOICEID) !== id) throw httpError('Only the last approved hire statement can be opened.', 409);
  // A second draft would hide this one: the form edits the latest draft (as Hire Invoice open refuses).
  const [[draft]] = await pool.query(
    `SELECT INVOICEID FROM invoice_hiretc_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND STATUS < 5 AND INVOICEID <> ? LIMIT 1`,
    [row.COMID, MODULE_ID, COMPANY_ID, id],
  );
  if (draft) throw httpError('A draft hire statement already exists for this contract.', 409);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFYID = ? AND IDENTIFY = ?`,
      [id, ALERT_IDENTIFY],
    );
    await conn.query(`UPDATE invoice_hiretc_master SET STATUS = 0, SYNC_STATUS = 0 WHERE INVOICEID = ?`, [id]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { msg: 0, invoiceId: id };
}

/** deleteHireInvoiceRecordsTC (FN:33284) plus the child rows and alerts Legacy leaves behind. */
export async function deleteTcHireStatementOn(conn, invoiceId, { userId, recentWork }) {
  const [[row]] = await conn.query(
    `SELECT INVOICEID, INVOICE_NO, INVOICE_TYPE FROM invoice_hiretc_master
     WHERE INVOICEID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
    [invoiceId, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw httpError('Hire statement not found.', 404);
  await dbLogRecentWork(userId, recentWork(row), conn);
  await conn.query(`DELETE FROM invoice_hiretc_master WHERE INVOICEID = ?`, [invoiceId]);
  for (const table of CHILD_TABLES) {
    await conn.query(`DELETE FROM invoice_hiretc_${table} WHERE INVOICEID = ?`, [invoiceId]);
  }
  await conn.query(`DELETE FROM alert_master WHERE IDENTIFY = ? AND IDENTIFYID = ?`, [ALERT_IDENTIFY, invoiceId]);
  return row;
}

export async function deleteTcHireStatement(invoiceId, { userId = appContext.userId } = {}) {
  const pool = getPool();
  const id = str(invoiceId);
  if (!id) throw httpError('Invoice id is required.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await deleteTcHireStatementOn(conn, id, {
      userId,
      recentWork: (row) => `${str(row.INVOICE_TYPE)} TC Hire Statement (${str(row.INVOICE_NO)}) deleted Successfully.`,
    });
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { msg: 3, invoiceId: id };
}

/* ------------------------------------------------------------------- PDFs */

async function loadBankingForPdf(pool, row) {
  if (num(row.BALANCE_TO_OWNER) < 0) {
    const [[bank]] = row.BANKINGDETAILID
      ? await pool.query(`SELECT * FROM banking_details WHERE BD_ID = ? LIMIT 1`, [row.BANKINGDETAILID])
      : [[null]];
    return bank ? { kind: 'company', bank } : null;
  }
  if (row.VENDOR_SLAVEID) {
    const [[slave]] = await pool.query(`SELECT * FROM vendor_master_slave WHERE SLAVEID = ? LIMIT 1`, [row.VENDOR_SLAVEID]);
    if (slave) return { kind: 'vendor', bank: slave };
  }
  return str(row.BANKING_DETAILS) ? { kind: 'text', text: str(row.BANKING_DETAILS) } : null;
}

/** Everything PDF case 70 (hire_invoice_pdfTC) prints for one statement. */
export async function getTcHireStatementForPdf(invoiceId) {
  const pool = getPool();
  const id = str(invoiceId);
  const [[row]] = await pool.query(
    `SELECT m.* FROM invoice_hiretc_master m WHERE m.INVOICEID = ? AND m.MODULEID = ? AND m.MCOMPANYID = ? LIMIT 1`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw httpError('Hire statement not found.', 404);
  const estimate = await loadTcEstimate(pool, row.COMID, str(row.RANDOMID));
  const rows = await loadInvoiceRows(pool, id);
  const [[owner]] = await pool.query(
    `SELECT NAME, STREET_1, STREET_2, CITY, COUNTRY, CITY_POSTAL_CODE, PHONE, FAX, EMAILID FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [str(row.SHIP_OWNER)],
  ).catch(() => [[null]]);
  const [grades] = await pool.query(`SELECT BUNKERGRADEID AS id, NAME AS name, BUNKERTYPE AS type FROM bunker_grade_master`);
  const gradeName = new Map(grades.map((g) => [String(g.id), g.name]));
  const gradeType = new Map(grades.map((g) => [String(g.id), str(g.type)]));

  // Previous statements: linked rows, else every earlier approved statement of the contract (PDF:27191).
  let previous = [];
  if (rows.linkRows.length) {
    for (const link of rows.linkRows) {
      const table = link.identify === 'VC' ? 'invoice_hire_master' : 'invoice_hiretc_master';
      const [[p]] = await pool.query(
        `SELECT INVOICE_NO, INVOICE_DATE, P_AMT FROM ${table} WHERE INVOICEID = ? LIMIT 1`,
        [link.id],
      ).catch(() => [[null]]);
      if (p) previous.push({ invoiceNo: str(p.INVOICE_NO), invoiceDate: fmtDate(p.INVOICE_DATE), pAmt: money2(p.P_AMT) });
    }
  } else {
    const [list] = await pool.query(
      `SELECT INVOICE_NO, INVOICE_DATE, P_AMT FROM invoice_hiretc_master
       WHERE COMID = ? AND STATUS = 5 AND INVOICEID != ? ORDER BY INVOICE_DATE, INVOICEID`,
      [row.COMID, id],
    );
    previous = list.map((p) => ({ invoiceNo: str(p.INVOICE_NO), invoiceDate: fmtDate(p.INVOICE_DATE), pAmt: money2(p.P_AMT) }));
  }
  return {
    invoiceId: id,
    row,
    estimate,
    owner: owner || null,
    banking: await loadBankingForPdf(pool, row),
    gradeName: (bunkerId) => gradeName.get(String(bunkerId)) || '',
    gradeType: (bunkerId) => gradeType.get(String(bunkerId)) || '',
    previous,
    ...rows,
  };
}

/** Case 84 (getTCProvisionalHireStatementPDF): aggregated over every statement of the trip. */
export async function getTcProvisionalForPdf(comId, randomId) {
  const pool = getPool();
  const estimate = await loadTcEstimate(pool, comId, str(randomId));
  const [statements] = await pool.query(
    `SELECT *
     FROM invoice_hiretc_master WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND STATUS = 5
     ORDER BY INVOICE_DATE, INVOICEID`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  const latest = statements[statements.length - 1];
  const rows = latest ? await loadInvoiceRows(pool, latest.INVOICEID) : null;
  const [est3] = await pool.query(
    `SELECT BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT, IDENTIFY FROM chartering_tc_estimate_slave3
     WHERE TC_SLAVE1ID = ? AND IDENTIFY IN ('DEL', 'REDEL') ORDER BY TC_SLAVE3ID`,
    [estimate.slave1.TC_SLAVE1ID],
  );
  const [grades] = await pool.query(`SELECT BUNKERGRADEID AS id, NAME AS name FROM bunker_grade_master`);
  return {
    estimate,
    owner: estimate.vendor,
    statements: statements.map((s) => ({
      invoiceId: String(s.INVOICEID),
      invoiceNo: str(s.INVOICE_NO),
      invoiceDate: fmtDate(s.INVOICE_DATE),
      invoiceType: str(s.INVOICE_TYPE),
      pAmt: money2(s.P_AMT),
      finalAmt: money2(s.FINAL_AMT),
      balance: money2(s.BALANCE_TO_OWNER),
      exchangeRate: num(s.EXCHANGE_RATE),
      currency: str(s.CURRENCY),
    })),
    latestRows: rows && {
      ...rows,
      ballast: Number(latest.CHK_BALLAST_BONUS) === 1 ? money2(latest.BALLAST_BONUS) : 0,
      cveAmt: money2(latest.CVE_AMT),
      addComm: money2(latest.ADD_COMM_AMT),
      broComm: money2(latest.BRO_COMM_AMT),
      deliveryChecked: Number(latest.CHK_DELIVERY) === 1,
      redeliveryChecked: Number(latest.CHK_REDELIVERY) === 1,
      offhireChecked: Number(latest.CHK_OFFHIRE) === 1,
    },
    delBunkers: est3.filter((r) => r.IDENTIFY === 'DEL').map(mapBunker),
    redelBunkers: est3.filter((r) => r.IDENTIFY === 'REDEL').map(mapBunker),
    gradeName: new Map(grades.map((g) => [String(g.id), g.name])),
  };
}
