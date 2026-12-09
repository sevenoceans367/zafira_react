import { appContext, isMgmtUser } from '../config.js';
import { getPool } from '../db.js';
import { dbGetVendorBanking } from './genericFinancesDb.js';
import { dbLogRecentWork } from './userAlertsDb.js';

/**
 * TC Hire Invoice (receivable from the charterer), ported from Bainbridge Legacy
 * internal-user/dryout/hireinvoicetc.php. Tables invoice_tchire_*.
 */

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

const IDENTIFY = 'HIRE INVOICE';
const EPOCH = '1970-01-01 08:00:00';
const APPROVAL_COLS = Object.freeze({
  creator: 'HIRE_INVOICE_CHK_CRETR',
  app1: 'HIRE_INVOICE_CHK_APP_1',
  app2: 'HIRE_INVOICE_CHK_APP_2',
  acc: 'HIRE_INVOICE_CHK_ACC',
});

export const INVOICE_TYPES = [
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
];

const CURRENCIES = ['EURO', 'USD', 'AUD', 'GBP', 'INR', 'AED', 'JPY', 'SGD', 'ZAR'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ------------------------------------------------------------------ helpers */

export function str(value) {
  if (value == null || value === '') return '';
  return String(value).trim();
}

export function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

/** Legacy JS Math.round(x*100)/100. */
export function r2(value) {
  return Math.round(parseAmount(value) * 100) / 100;
}

/** Legacy JS parseFloat(x).toFixed(2) as a number. */
export function fx2(value) {
  return Number(parseAmount(value).toFixed(2));
}

export function fx5(value) {
  return Number(parseAmount(value).toFixed(5));
}

function parseChk(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on' ? 1 : 0;
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 'dd-mm-yyyy[ hh:mm]' or 'yyyy-mm-dd[ hh:mm[:ss]]' to parts, or null. */
function parseParts(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  let m = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { y: +m[3], mo: +m[2], d: +m[1], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  return null;
}

export function toSqlDate(value) {
  const p = parseParts(value);
  if (!p || p.y < 1971) return null;
  return `${p.y}-${pad2(p.mo)}-${pad2(p.d)}`;
}

export function toSqlDateTime(value) {
  const p = parseParts(value);
  if (!p || p.y < 1971) return null;
  return `${p.y}-${pad2(p.mo)}-${pad2(p.d)} ${pad2(p.h)}:${pad2(p.mi)}:${pad2(p.s)}`;
}

function sqlDateTimeOrEpoch(value) {
  return toSqlDateTime(value) || EPOCH;
}

/** Date | string -> { y, mo, d, h, mi } in the server's local clock, or null for blank/epoch. */
function partsOf(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime()) || value.getFullYear() < 1971) return null;
    return {
      y: value.getFullYear(), mo: value.getMonth() + 1, d: value.getDate(), h: value.getHours(), mi: value.getMinutes(),
    };
  }
  const p = parseParts(value);
  if (!p || p.y < 1971) return null;
  return p;
}

export function fmtDate(value) {
  const p = partsOf(value);
  return p ? `${pad2(p.d)}-${pad2(p.mo)}-${p.y}` : '';
}

export function fmtDateTime(value) {
  const p = partsOf(value);
  return p ? `${pad2(p.d)}-${pad2(p.mo)}-${p.y} ${pad2(p.h)}:${pad2(p.mi)}` : '';
}

/** dd-Mon-yyyy as PHP date('d-M-Y'). */
export function fmtDateMon(value) {
  const p = partsOf(value);
  return p ? `${pad2(p.d)}-${MONTHS[p.mo - 1]}-${p.y}` : '';
}

/** Legacy getTimeDiff: (to-from)/86400000 fixed to 5 places, 0 when either side is missing. */
export function timeDiff(to, from) {
  const a = parseParts(from);
  const b = parseParts(to);
  if (!a || !b) return 0;
  const ta = Date.UTC(a.y, a.mo - 1, a.d, a.h, a.mi, 0);
  const tb = Date.UTC(b.y, b.mo - 1, b.d, b.h, b.mi, 0);
  const days = Number(((tb - ta) / 86400000).toFixed(5));
  return Number.isFinite(days) ? days : 0;
}

/* ------------------------------------------------------- calculation engine */

function sumAmounts(rows, pick = (row) => row.amount) {
  return (rows || []).reduce((sum, row) => sum + parseAmount(pick(row)), 0);
}

function bunkerAmounts(rows) {
  return (rows || []).map((row) => {
    if (!str(row.bunkerId)) return { ...row, qty: '', price: '', amount: 0 };
    return { ...row, amount: fx2(parseAmount(row.qty) * parseAmount(row.price)) };
  });
}

/**
 * Legacy getFullClaculation (hireinvoicetc.php:749-1325), server-side.
 * Returns the same numbers the Legacy page writes into its read-only fields.
 */
export function computeHireInvoiceTotals(input = {}) {
  const periods = (input.periods || []).map((p) => ({ ...p }));
  const bunkerDel = bunkerAmounts(input.bunkerDelRows);
  const bunkerRedel = bunkerAmounts(input.bunkerRedelRows);
  const bunkerOver = bunkerAmounts(input.bunkerOverRows);

  const chkOffhire = Boolean(input.chkOffhire);
  const offRows = (input.offhireRows || []).map((row) => {
    const hasFrom = Boolean(str(row.offFrom));
    const hasTo = Boolean(str(row.offTo));
    const percent = hasFrom ? parseAmount(row.percent) : 100;
    let days;
    let eff;
    if (hasFrom && hasTo) {
      const diff = timeDiff(row.offTo, row.offFrom);
      eff = (diff * percent) / 100;
      days = fx5(eff);
    } else {
      days = parseAmount(row.days);
      eff = (days * percent) / 100;
    }
    const bunkers = bunkerAmounts(row.bunkers);
    const rawBunkerAmt = (row.bunkers || []).reduce(
      (sum, b) => sum + parseAmount(b.qty) * parseAmount(b.price),
      0,
    );
    return {
      ...row, percent, days, eff, rate: parseAmount(row.rate), bunkers, rawBunkerAmt, amount: 0, matched: false,
    };
  });

  let nettHire = 0;
  let delDaysForCve = 0;
  let ownersBunker = 0;
  const periodOut = periods.map((p) => {
    const rate = parseAmount(p.rate);
    let offhiredays = 0;
    let bunkerForPeriod = 0;
    if (chkOffhire) {
      for (const row of offRows) {
        if (rate === row.rate && row.days > 0) {
          offhiredays += row.eff;
          row.amount = fx2(row.eff * row.rate);
          row.matched = true;
        }
        bunkerForPeriod += row.rawBunkerAmt;
      }
    }
    ownersBunker = bunkerForPeriod;
    const days = timeDiff(p.to, p.from) - offhiredays;
    delDaysForCve += days;
    const hire = rate * days;
    nettHire += hire;
    return { ...p, rate, invDays: fx5(days), invHire: fx2(hire) };
  });

  const totalHire = fx2(nettHire);
  const ballast = parseAmount(input.ballastBonus);
  if (input.chkBallastBonus) nettHire += Number(ballast.toFixed(2));

  const cveAmt = (parseAmount(input.cveMonth) / 30) * delDaysForCve;
  const addrAmt = (nettHire * parseAmount(input.addrCommPer)) / 100;
  const broAmt = (nettHire * parseAmount(input.broCommPer)) / 100;

  // Previous Adjustment (PA0001) rows, replicating the Legacy loop literally.
  let flag = 0;
  let preAdd = 0;
  let previousAdjustment = 0;
  for (const row of input.adjAddRows || []) {
    if (str(row.orcId) === 'PA0001') {
      preAdd += parseAmount(row.amount);
      previousAdjustment = preAdd;
      flag = 1;
    } else {
      preAdd = 0;
    }
  }
  const addAdjSum = Number(sumAmounts(input.adjAddRows).toFixed(2));
  const addadj = addAdjSum - preAdd;
  let preLess = 0;
  for (const row of input.adjSubRows || []) {
    if (str(row.orcId) === 'PA0001') {
      preLess += parseAmount(row.amount);
      previousAdjustment = preAdd - preLess;
      flag = 1;
    } else {
      preLess = 0;
    }
  }
  const lessAdjSum = Number(sumAmounts(input.adjSubRows).toFixed(2));
  const lessadj = lessAdjSum - preLess;

  let otheradd = Number(sumAmounts(input.addRows).toFixed(2)) + cveAmt;
  let otherless = Number(sumAmounts(input.subRows).toFixed(2));
  const holdTotal = Number(sumAmounts(input.holdRows).toFixed(2));
  for (const row of input.surveyRows || []) {
    const amt = parseAmount(row.amount);
    if (row.chkOwnerAcc) otheradd += amt;
    else otherless += amt;
  }
  otheradd += holdTotal;
  if (input.chkDelivery) otheradd += sumAmounts(bunkerDel);
  if (input.chkRedelivery) otherless += sumAmounts(bunkerRedel);
  if (input.chkOverconsp) otherless += sumAmounts(bunkerOver);
  otherless += addrAmt;
  otherless += broAmt;

  const finalamt = r2(nettHire) + r2(otheradd) + r2(addadj) - r2(otherless) - r2(ownersBunker) - r2(lessadj);
  const finalAmount = r2(finalamt);
  const totalTcHire = parseAmount(input.totalTcHire);
  const balanceToOwner = fx2(totalTcHire - finalamt - parseAmount(input.prevUsdAmt));

  const tax = input.tax || {};
  const taxApplicable = Number(tax.applicable) === 1;
  const gst = Number(tax.type) !== 2;
  const pct = (key) => parseAmount(tax[key]);
  const sgstAmt = (finalamt * pct('sgst')) / 100;
  const cgstAmt = (finalamt * pct('cgst')) / 100;
  const igstAmt = (finalamt * pct('igst')) / 100;
  const vatAmt = (finalamt * pct('vat')) / 100;

  const afterPrev = finalamt - parseAmount(input.prevPAmt);
  let netPayable = afterPrev;
  if (taxApplicable) netPayable = gst ? afterPrev + sgstAmt + cgstAmt + igstAmt : afterPrev + vatAmt;
  netPayable = fx2(netPayable);

  return {
    periods: periodOut,
    offhireRows: offRows.map((row) => ({
      reason: row.reason,
      offFrom: row.offFrom,
      offTo: row.offTo,
      percent: row.percent,
      days: row.days,
      rate: row.rate,
      amount: row.amount,
      bunkers: row.bunkers,
    })),
    bunkerDelRows: bunkerDel,
    bunkerRedelRows: bunkerRedel,
    bunkerOverRows: bunkerOver,
    totalHire,
    cveAmount: fx2(cveAmt),
    addrCommAmount: fx2(addrAmt),
    broCommAmount: fx2(broAmt),
    finalAmount,
    balanceToOwner,
    sgstAmount: fx2(sgstAmt),
    cgstAmount: fx2(cgstAmt),
    igstAmount: fx2(igstAmt),
    vatAmount: fx2(vatAmt),
    netPayable,
    hasPreviousAdjustment: flag === 1,
    previousAdjustment: flag === 1 ? previousAdjustment : 0,
    payableAfterPreviousAdjustment: flag === 1 ? fx2(netPayable + previousAdjustment) : null,
    ownersBunkerAmount: r2(ownersBunker),
  };
}

/* ----------------------------------------------------------- row parsers */

function parseLineRows(rows) {
  return parseJsonArray(rows).map((row) => ({
    orcId: str(row.orcId ?? row.ORC_ID),
    description: str(row.description ?? row.DESCRIPTION),
    amount: parseAmount(row.amount ?? row.AMOUNT),
    chkOwnerAcc: parseChk(row.chkOwnerAcc ?? row.CHK_OWNER_ACC),
  }));
}

function parseAdjRows(rows) {
  return parseJsonArray(rows).map((row) => ({
    orcId: str(row.orcId ?? row.ORC_ID),
    fixtureNo: str(row.fixtureNo ?? row.FIXTURE_NO),
    vessel: str(row.vessel ?? row.VESSEL),
    description: str(row.description ?? row.DESCRIPTION),
    amountRaw: str(row.amount ?? row.AMOUNT),
    amount: parseAmount(row.amount ?? row.AMOUNT),
  }));
}

function parseBunkerRows(rows) {
  return parseJsonArray(rows).map((row) => ({
    bunkerId: str(row.bunkerId ?? row.BUNKERID),
    qty: str(row.qty ?? row.BUNKER_QTY),
    price: str(row.price ?? row.BUNKER_PRICE),
  }));
}

function parseOffhireRows(rows) {
  return parseJsonArray(rows).map((row) => ({
    reason: str(row.reason ?? row.OFF_REASON),
    offFrom: str(row.offFrom ?? row.OFF_FROM),
    offTo: str(row.offTo ?? row.OFF_TO),
    percent: str(row.percent ?? row.OFF_HIRE_PERCENT),
    days: str(row.days ?? row.OFF_DAYS),
    rate: str(row.rate ?? row.hireRate ?? row.HIRE_RATE),
    bunkers: parseBunkerRows(row.bunkers),
  }));
}

function parseHireRows(rows) {
  return parseJsonArray(rows).map((row) => ({
    randomId: str(row.randomId ?? row.RANDOMID),
    tcSlave1Id: str(row.tcSlave1Id ?? row.TC_SLAVE1ID),
    rate: str(row.rate ?? row.HIRE_RATE),
    from: str(row.from ?? row.hireFrom),
    to: str(row.to ?? row.hireTo),
  }));
}

function parseApprovers(value) {
  if (Array.isArray(value)) return value.map(str).filter(Boolean);
  const text = str(value);
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(str).filter(Boolean);
    } catch {
      /* fall through */
    }
  }
  return text.split(',').map((s) => s.trim()).filter(Boolean);
}

/* --------------------------------------------------------------- DB loads */

async function q(db, sql, params = []) {
  const [rows] = await db.query(sql, params);
  return rows;
}

async function q1(db, sql, params = []) {
  const rows = await q(db, sql, params);
  return rows?.[0] || null;
}

/** Latest cost sheet + trip row + hire period rows (H:46-55, 2168-2175, 2564-2673). */
export async function loadTcInvoiceContext(db, { comId, randomId }) {
  const master = await q1(
    db,
    `SELECT TCOUTID, COMID, VESSEL_IMO_ID, TC_NO, CP_DATE1, DEL_RANGE_PORT, RE_DEL_RANGE
     FROM chartering_estimate_tc_master
     WHERE COMID = ? AND MODULEID = ?
     ORDER BY TCOUTID DESC LIMIT 1`,
    [comId, MODULE_ID],
  );
  if (!master) throw fail('TC nomination not found.', 404);

  const vessel = await q1(
    db,
    'SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1',
    [master.VESSEL_IMO_ID],
  );
  let trip = null;
  if (randomId) {
    trip = await q1(
      db,
      'SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? AND RANDOMID = ? LIMIT 1',
      [master.TCOUTID, randomId],
    );
  }
  if (!trip) {
    trip = await q1(
      db,
      'SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? ORDER BY TC_SLAVE1ID LIMIT 1',
      [master.TCOUTID],
    );
  }
  if (!trip) throw fail('TC cost sheet trip row not found.', 404);

  const firstSlave1 = await q1(
    db,
    'SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? ORDER BY TC_SLAVE1ID LIMIT 1',
    [master.TCOUTID],
  );
  const hireSlave1Id = firstSlave1?.TC_SLAVE1ID ?? trip.TC_SLAVE1ID;
  const slave8 = await q(
    db,
    'SELECT * FROM chartering_estimate_tc_slave8 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE8ID',
    [hireSlave1Id],
  );
  const latest8 = slave8.length ? slave8[slave8.length - 1] : null;

  const charterer = await q1(
    db,
    `SELECT CODE, NAME, VENDORID, STREET_1, STREET_2, CITY, COUNTRY, CITY_POSTAL_CODE
     FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [trip.TTL_REV_VENDOR],
  );

  const exRate = parseAmount(trip.EXCHANGE_RATE) || 1;
  return {
    comId: String(comId),
    tcOutId: String(master.TCOUTID),
    tcNo: str(master.TC_NO),
    vesselImoId: str(master.VESSEL_IMO_ID),
    vesselName: str(vessel?.VESSEL_NAME),
    cpDate: fmtDate(master.CP_DATE1),
    delPort: str(master.DEL_RANGE_PORT),
    redelPort: str(master.RE_DEL_RANGE),
    randomId: String(trip.RANDOMID),
    tcSlave1Id: String(trip.TC_SLAVE1ID),
    hireSlave1Id: String(hireSlave1Id),
    chartererCode: str(trip.TTL_REV_VENDOR),
    charterer: charterer
      ? {
        code: str(charterer.CODE),
        vendorId: str(charterer.VENDORID),
        name: str(charterer.NAME),
        address: [charterer.NAME, charterer.STREET_1, charterer.STREET_2, charterer.CITY, charterer.COUNTRY,
          charterer.CITY_POSTAL_CODE].map(str).filter(Boolean).join(', '),
        manualDefault: [charterer.NAME, charterer.STREET_1, charterer.CITY, charterer.COUNTRY,
          charterer.CITY_POSTAL_CODE].map(str).filter(Boolean).join(' '),
      }
      : null,
    currency: str(trip.EXCHANGE_CURRENCY) || 'USD',
    estExchangeRate: parseAmount(trip.EXCHANGE_RATE),
    estDailyHire: parseAmount(trip.DAILY_GROSS_HIRE_EST),
    ballastBonus: parseAmount(trip.BALLAST_BONUS_AMT),
    totalTcHire: Number((parseAmount(trip.NETT_REV_EST) / exRate).toFixed(2)),
    deliveryDate: fmtDateTime(latest8?.DEL_DATE),
    redeliveryDate: fmtDateTime(latest8?.RE_DEL_DATE),
    hirePeriods: slave8.map((row) => ({
      randomId: str(row.RANDOMID),
      tcSlave1Id: str(row.TC_SLAVE1ID),
      totalDays: fx5(row.HIRE_DAYS),
      rate: parseAmount(row.HIRE_RATE),
      from: fmtDateTime(row.DEL_DATE),
      estTo: fmtDateTime(row.RE_DEL_DATE),
    })),
  };
}

/** Legacy getInvoiceNumber for TCHIREINCOME (F:47231). */
export async function nextInvoiceNumber(db, tcNo, comId) {
  const last = await q1(
    db,
    `SELECT INVOICE_NO FROM invoice_tchire_master
     WHERE COMID = ? AND INVOICE_TYPE != 'PFHS' ORDER BY INVOICEID DESC LIMIT 1`,
    [comId],
  );
  if (!last) return `${tcNo}H1`;
  const part = String(last.INVOICE_NO || '').split('H')[1];
  const n = Number.parseInt(part ?? '', 10);
  return `${tcNo}H${(Number.isFinite(n) ? n : 0) + 1}`;
}

async function getUserAuthority(db, userId, col) {
  if (!userId || !col) return 0;
  const row = await q1(
    db,
    `SELECT ${col} AS flag FROM approval_matrix WHERE MCOMPANYID = ? AND LOGINID = ? LIMIT 1`,
    [COMPANY_ID, userId],
  ).catch(() => null);
  return Number(row?.flag) === 1 ? 1 : 0;
}

async function getUsersWithAuthority(db, col) {
  const rows = await q(
    db,
    `SELECT am.LOGINID AS id FROM approval_matrix am
     INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${col} = 1 AND l.STATUS = 1`,
    [COMPANY_ID],
  ).catch(() => []);
  return rows.map((row) => String(row.id));
}

export async function getApprovalContext(db, userId) {
  const cols = APPROVAL_COLS;
  const approvers = await q(
    db,
    `SELECT am.LOGINID AS id, l.CONTACT_PERSON AS name
     FROM approval_matrix am INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${cols.app1} = 1 AND l.STATUS = 1
     ORDER BY l.CONTACT_PERSON`,
    [COMPANY_ID],
  ).catch(() => []);
  const app1Users = await getUsersWithAuthority(db, cols.app1);
  const app2Users = await getUsersWithAuthority(db, cols.app2);
  const hasApp1 = app1Users.length > 0;
  const hasApp2 = app2Users.length > 0;
  let sendForApprovalStatus = 1;
  if (!hasApp1 && !hasApp2) sendForApprovalStatus = 5;
  else if (!hasApp1 && hasApp2) sendForApprovalStatus = 4;
  const [creator, approver1, approver2] = await Promise.all([
    getUserAuthority(db, userId, cols.creator),
    getUserAuthority(db, userId, cols.app1),
    getUserAuthority(db, userId, cols.app2),
  ]);
  return {
    approvers: approvers.map((row) => ({ id: String(row.id), name: row.name || String(row.id) })),
    sendForApprovalStatus,
    hasApp1,
    hasApp2,
    creator: creator === 1,
    approver1: approver1 === 1,
    approver2: approver2 === 1,
  };
}

/** Statuses the given user may save the invoice with (Legacy buttons, H:4093-4120). */
export function allowedStatuses(draftStatus, auth) {
  const status = draftStatus == null ? null : Number(draftStatus);
  if ((status == null || status === 0 || status === 2) && auth.creator) {
    return [0, auth.sendForApprovalStatus];
  }
  if ((status === 1 || status === 4) && auth.approver1) return [2, auth.hasApp2 ? 3 : 5];
  if (status === 3 && auth.approver2) return [auth.hasApp1 ? 4 : 2, 5];
  return [];
}

function costValue(row, rule) {
  if (rule === 'os') return str(row.CURRENCY_KEY) || str(row.LASER_CODE);
  if (rule === 'zr') return str(row.TAX_CODE) || str(row.LASER_CODE);
  return str(row.LASER_CODE);
}

/** Cost type option value rule (F:23101-23190, H:2860-2880). */
export function costRule(tcNo, delPort, redelPort) {
  if (!String(tcNo || '').includes('U')) return 'laser';
  const delUae = String(delPort || '').includes('UAE');
  const redelUae = String(redelPort || '').includes('UAE');
  if (delUae && redelUae) return 'laser';
  if (delUae || redelUae) return 'zr';
  return 'os';
}

async function loadOptions(db, ctx) {
  const rule = costRule(ctx.tcNo, ctx.delPort, ctx.redelPort);
  const orc = await q(
    db,
    `SELECT NAME, LASER_CODE, TAX_CODE, CURRENCY_KEY FROM owner_related_cost_master
     WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => []);
  const owners = await q(
    db,
    `SELECT CODE AS id, CONCAT(NAME, ' ( ', CODE, ' )') AS name FROM vendor_master
     WHERE STATUS = 1 AND VENDOR_TYPEID IN (11) AND MCOMPANYID = ? ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => []);
  const companyBanks = await q(
    db,
    `SELECT BD_ID, NAME, ADDRESS, AC_NO, BANK, BANK_SWIFT_CODE, IBAN_NO, FED_ABA, C_BANK_NAME, C_SWIFT_CODE,
            B_ADDRESS, B_ACNO, CORRES_ADDRESS, IFSC
     FROM banking_details WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => []);
  const grades = await q(
    db,
    'SELECT BUNKERGRADEID AS id, NAME AS name FROM bunker_grade_master WHERE STATUS = 1 ORDER BY NAME',
  ).catch(() => []);
  const vc = await q(
    db,
    `SELECT m.VOYAGE_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL AND m.VOYAGE_NO IS NOT NULL AND TRIM(m.VOYAGE_NO) != ''
     ORDER BY m.FCAID DESC LIMIT 400`,
  ).catch(() => []);
  const tc = await q(
    db,
    `SELECT m.TC_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL AND m.TC_NO IS NOT NULL AND TRIM(m.TC_NO) != ''
     ORDER BY m.TCOUTID DESC LIMIT 200`,
  ).catch(() => []);
  const seen = new Set();
  const fixtures = [];
  for (const row of [...vc, ...tc]) {
    const no = str(row.fixtureNo);
    if (!no || seen.has(no)) continue;
    seen.add(no);
    fixtures.push({ id: no, name: no, vesselId: str(row.vesselId), vesselName: str(row.vesselName) });
  }
  let vendorBanks = [];
  if (ctx.charterer?.vendorId) vendorBanks = await dbGetVendorBanking(ctx.charterer.vendorId).catch(() => []);
  return {
    costOptions: orc.map((row) => ({ value: costValue(row, rule), name: str(row.NAME) })),
    owners: owners.map((row) => ({ id: str(row.id), name: str(row.name) })),
    companyBanks: companyBanks.map((row) => ({
      id: String(row.BD_ID),
      name: `${str(row.NAME)} - ${str(row.BANK)}`,
      address: str(row.ADDRESS),
      accountNo: str(row.AC_NO),
      bank: str(row.BANK),
      bankAddress: str(row.B_ADDRESS),
      swiftCode: str(row.BANK_SWIFT_CODE),
      ibanNo: str(row.IBAN_NO),
      fedAba: str(row.FED_ABA),
      ifsc: str(row.IFSC),
      correspondentBankName: str(row.C_BANK_NAME),
      correspondentAddress: str(row.CORRES_ADDRESS),
      correspondentAccountNo: str(row.B_ACNO),
      correspondentSwiftCode: str(row.C_SWIFT_CODE),
    })),
    vendorBanks,
    bunkerGrades: grades.map((row) => ({ id: String(row.id), name: str(row.name) })),
    fixtures,
    invoiceTypes: INVOICE_TYPES,
    currencies: CURRENCIES.map((id) => ({ id, name: id })),
  };
}

/* ------------------------------------------------------- invoice -> model */

function lineModel(row) {
  return {
    orcId: str(row.ORC_ID),
    description: str(row.DESCRIPTION),
    amount: fx2(row.AMOUNT),
    chkOwnerAcc: Number(row.CHK_OWNER_ACC) === 1,
  };
}

function bunkerModel(row) {
  return {
    bunkerId: str(row.BUNKERID),
    qty: str(parseAmount(row.BUNKER_QTY ?? row.QTY) || ''),
    price: str(parseAmount(row.BUNKER_PRICE ?? row.PRICE) || ''),
    amount: fx2(row.BUNKER_AMT ?? row.AMOUNT),
  };
}

function offhireBunkerModel(row) {
  return {
    bunkerId: str(row.BUNKERID),
    qty: str(parseAmount(row.BUNKER_QTY) || ''),
    price: str(parseAmount(row.BUNKER_PRICE) || ''),
    amount: fx2(row.BUNKER_AMT),
  };
}

async function loadInvoiceChildren(db, invoiceId) {
  const [slave1, adj, slave2, slave4, slave41, salve, slave8] = await Promise.all([
    q(db, 'SELECT * FROM invoice_tchire_slave1 WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE1ID', [invoiceId]),
    q(db, 'SELECT * FROM invoice_tchire_adj WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE1ID', [invoiceId]),
    q(db, 'SELECT * FROM invoice_tchire_slave2 WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE2ID', [invoiceId]),
    q(db, 'SELECT * FROM invoice_tchire_slave4 WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE4ID', [invoiceId]),
    q(db, 'SELECT * FROM invoice_tchire_slave41 WHERE INVOICEID = ? ORDER BY INV_SUB_SLAVEID', [invoiceId]),
    q(db, 'SELECT * FROM invoice_tchire_hire_salve WHERE INV_ID = ? ORDER BY ID', [invoiceId]),
    q(db, 'SELECT * FROM invoice_tchire_slave8 WHERE INVOICEID = ? ORDER BY INV_SLAVEID', [invoiceId]),
  ]);
  return { slave1, adj, slave2, slave4, slave41, salve, slave8 };
}

function childrenToModel(children, periods) {
  const byIdentify = (id) => children.slave1.filter((r) => String(r.IDENTIFY).toUpperCase() === id).map(lineModel);
  const adjRows = (id) => children.adj
    .filter((r) => String(r.IDENTIFY).toUpperCase() === id)
    .map((r) => ({
      orcId: str(r.ORC_ID),
      fixtureNo: str(r.FIXTURE_NO),
      vessel: str(r.VESSEL),
      description: str(r.DESCRIPTION),
      amount: fx2(r.AMOUNT),
    }));
  const bunkers = (id) => children.slave2
    .filter((r) => String(r.IDENTIFY).toUpperCase() === id).map(bunkerModel);
  const offhireRows = children.slave4.map((row) => ({
    reason: str(row.OFF_REASON),
    offFrom: fmtDateTime(row.OFF_FROM),
    offTo: fmtDateTime(row.OFF_TO),
    percent: str(parseAmount(row.OFF_HIRE_PERCENT)),
    days: str(fx5(row.OFF_DAYS)),
    rate: str(parseAmount(row.HIRE_RATE)),
    amount: fx2(row.OFF_HIRE),
    bunkers: children.slave41
      .filter((b) => String(b.INVOICE_SLAVE4ID) === String(row.INVOICE_SLAVE4ID))
      .map(offhireBunkerModel),
  }));
  const hireRows = periods.map((period) => {
    const salve = children.salve.find((s) => str(s.RANDOMID) === period.randomId);
    return {
      ...period,
      to: salve ? fmtDateTime(salve.RE_DEL_DATE) : '',
      invDays: salve ? fx5(salve.HIRE_DAYS) : 0,
      invHire: salve ? fx2(salve.HIRE_AMT) : 0,
      savedFrom: salve ? fmtDateTime(salve.DEL_DATE) : '',
      savedRate: salve ? parseAmount(salve.HIRE_RATE) : null,
    };
  });
  return {
    addRows: byIdentify('ADD'),
    subRows: byIdentify('SUB'),
    holdRows: byIdentify('HOLD_CLEANING'),
    surveyRows: byIdentify('HIRE_SURVEY'),
    adjAddRows: adjRows('ADD'),
    adjSubRows: adjRows('SUB'),
    bunkerDelRows: bunkers('DEL'),
    bunkerRedelRows: bunkers('REDEL'),
    bunkerOverRows: bunkers('OVERCONSP'),
    offhireRows,
    hireRows,
    receipts: children.slave8.map((r) => ({
      date: fmtDate(r.RECVD_DATE),
      remarks: str(r.RECVD_REMARKS),
      amount: fx2(r.RECVD_AMOUNT),
    })),
  };
}

function masterToModel(row, children, periods) {
  const kids = childrenToModel(children, periods);
  return {
    invoiceId: String(row.INVOICEID),
    status: Number(row.STATUS) || 0,
    invoiceType: str(row.INVOICE_TYPE),
    invoiceNo: str(row.INVOICE_NO),
    invoiceDate: fmtDate(row.INVOICE_DATE),
    dueDate: fmtDate(row.DUE_DATE),
    attn: str(row.ATTEN),
    exchangeRate: str(row.EXCHANGE_RATE) === '' ? '' : String(parseAmount(row.EXCHANGE_RATE)),
    exchangeDate: fmtDate(row.EXCHANGE_DATE),
    exchangeCurrency: str(row.EXCHANGE_CURRENCY),
    paymentTerms: str(row.PAYMENT_TERMS),
    description: str(row.DESCRIPTION),
    shipOwner: str(row.SHIP_OWNER),
    manualVendorName: str(row.MANUAL_VENDOR_NAME),
    bankingId: row.BANKINGID ? String(row.BANKINGID) : '',
    vendorBank: row.VENDOR_BANK ? String(row.VENDOR_BANK) : '',
    upload: str(row.UPLOAD),
    uploadName: str(row.UPLOAD_NAME),
    cveMonth: str(parseAmount(row.CVE_MONTH) || (row.CVE_MONTH == null ? '' : 0)),
    chkBallastBonus: Number(row.CHK_BALLAST_BONUS) === 1,
    addrCommPer: str(parseAmount(row.ADDRESS_COMMISSION)),
    broCommPer: str(parseAmount(row.BROKER_COMMISSION)),
    chkOffhire: Number(row.IS_OFFHIRE) === 1,
    chkDelivery: Number(row.IS_DELIVERYBUNKERS) === 1,
    chkRedelivery: Number(row.IS_REDELIVERYBUNKERS) === 1,
    chkOverconsp: Number(row.CHK_OVERCONSP) === 1,
    tax: {
      applicable: Number(row.RDOTAXAPPLICABLE) === 1 ? 1 : 2,
      type: Number(row.RDOVATGST) === 2 ? 2 : 1,
      sgst: str(parseAmount(row.SGST_PERCENT)),
      cgst: str(parseAmount(row.CGST_PERCENT)),
      igst: str(parseAmount(row.IGST_PERCENT)),
      vat: str(parseAmount(row.VAT_PERCENT)),
    },
    paymentStatus: str(row.PAYMENT_STATUS) || 'payment_payable',
    selApprovers: parseApprovers(row.APPROVERS),
    creator: str(row.CREATOR),
    lastUpdatedBy: str(row.LUPNAME || row.L_UPDATED_BY),
    lastUpdatedAt: row.L_UP_TIME ? fmtDateTime(row.L_UP_TIME) : '',
    ...kids,
    stored: {
      totalHire: fx2(row.HIRE_INV_AMT),
      cveAmount: fx2(row.CVE_AMOUNT),
      addrCommAmount: fx2(row.ADDRESS_COMMISSION_AMOUNT),
      broCommAmount: fx2(row.BROKER_COMMISSION_AMOUNT),
      finalAmount: fx2(row.FINAL_AMOUNT),
      balanceToOwner: fx2(row.BALANCE_TO_OWNER),
      sgstAmount: fx2(row.SGST_PERCENT_AMOUNT),
      cgstAmount: fx2(row.CGST_PERCENT_AMOUNT),
      igstAmount: fx2(row.IGST_PERCENT_AMOUNT),
      vatAmount: fx2(row.VAT_PERCENT_AMOUNT),
      netPayable: fx2(row.NET_PAYABLE_TAX),
      pAmt: fx2(row.P_AMT),
    },
  };
}

/** Hire days cell of the saved list (H:4195-4225). */
function hireDaysCell(row, salveRows) {
  const hasDays = parseAmount(row.HIRE_DAYS) !== 0;
  if (!hasDays) {
    const total = salveRows.reduce((s, r) => s + parseAmount(r.HIRE_DAYS), 0);
    const ranges = salveRows
      .filter((r) => fmtDate(r.DEL_DATE) && fmtDate(r.RE_DEL_DATE))
      .map((r) => `${parseAmount(r.HIRE_DAYS)}(${fmtDateTime(r.DEL_DATE)} - ${fmtDateTime(r.RE_DEL_DATE)})`);
    return { total: fx5(total), ranges };
  }
  const ranges = fmtDate(row.HIRE_FROM_DATE) && fmtDate(row.HIRE_TO_DATE)
    ? [`(${fmtDateTime(row.HIRE_FROM_DATE)} - ${fmtDateTime(row.HIRE_TO_DATE)})`]
    : [];
  return { total: fx5(row.HIRE_DAYS), ranges };
}

async function loadSavedList(db, { comId, randomId, tcNo, mgmt }) {
  const rows = await q(
    db,
    `SELECT * FROM invoice_tchire_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS >= 5
     ORDER BY INVOICE_DATE, INVOICEID`,
    [comId, MODULE_ID, COMPANY_ID, randomId],
  );
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const salve = await q(
      db,
      'SELECT * FROM invoice_tchire_hire_salve WHERE INV_ID = ? ORDER BY ID',
      [row.INVOICEID],
    );
    const slave8 = await q(
      db,
      'SELECT * FROM invoice_tchire_slave8 WHERE INVOICEID = ? ORDER BY INV_SLAVEID',
      [row.INVOICEID],
    );
    const type = str(row.INVOICE_TYPE);
    const status = Number(row.STATUS);
    const net = parseAmount(row.NET_PAYABLE_TAX);
    const files = str(row.UPLOAD).split(',');
    const names = str(row.UPLOAD_NAME).split(',');
    out.push({
      invoiceId: String(row.INVOICEID),
      index: i + 1,
      status,
      tcNo,
      invoiceDate: fmtDateMon(row.INVOICE_DATE),
      invoiceType: type === 'Interim-Period-Final' ? 'Period Interim-Final' : type,
      rawInvoiceType: type,
      dueDate: fmtDateMon(row.DUE_DATE),
      invoiceNo: str(row.INVOICE_NO),
      hireDays: hireDaysCell(row, salve),
      amount: fx2(net),
      usdAmount: fx2(net * parseAmount(row.EXCHANGE_RATE)),
      pAmt: fx2(row.P_AMT),
      pRemarks: str(row.P_REMARKS),
      attachments: str(row.ATTACHMENTS) ? str(row.ATTACHMENTS).split(',').map((file, n) => ({
        file,
        name: str(row.ATTACHMENTS_NAME).split(',')[n] || file,
      })) : [],
      receipts: slave8.map((r) => ({
        date: fmtDate(r.RECVD_DATE),
        remarks: str(r.RECVD_REMARKS),
        amount: fx2(r.RECVD_AMOUNT),
      })),
      upload: files.map((file, n) => ({ file, name: names[n] || file })).filter((f) => f.file),
      canReceivePayment: status === 5 && type !== 'Accrual' && type !== 'PFHS',
      paymentLabel: net < 0 ? 'Payment Actioned' : 'Payment Received',
      canOpen: Boolean(mgmt) && status === 5 && i === rows.length - 1,
      canDelete: Boolean(mgmt) && status === 5,
      canCancel: status === 5,
      cancelled: status !== 5,
    });
  }
  return out;
}

function defaultsFromContext(ctx, prev, prevChildren) {
  return {
    base: prev ? childrenToModel(prevChildren, ctx.hirePeriods) : null,
    cveMonth: prev ? str(parseAmount(prev.CVE_MONTH) || (prev.CVE_MONTH == null ? '' : 0)) : '',
    addrCommPer: prev ? str(parseAmount(prev.ADDRESS_COMMISSION)) : '',
    broCommPer: prev ? str(parseAmount(prev.BROKER_COMMISSION)) : '',
  };
}

/**
 * Form model for a new invoice, with Legacy carry-forward from the newest approved invoice
 * (CVE, commissions, add/less others, hold, survey, bunkers, off-hire) and estimate defaults.
 */
async function newInvoiceModel(db, ctx, prev, prevChildren) {
  const d = defaultsFromContext(ctx, prev, prevChildren);
  const base = d.base;
  const estDel = await q(
    db,
    `SELECT BUNKERID, AMOUNT, QTY, PRICE FROM chartering_estimate_tc_slave5
     WHERE TC_SLAVE1ID = ? AND IDENTITY = 'DEL'`,
    [ctx.tcSlave1Id],
  ).catch(() => []);
  const estRedel = await q(
    db,
    `SELECT BUNKERID, AMOUNT, QTY, PRICE FROM chartering_estimate_tc_slave5
     WHERE TC_SLAVE1ID = ? AND IDENTITY = 'REDEL'`,
    [ctx.tcSlave1Id],
  ).catch(() => []);
  const estOff = await q(
    db,
    'SELECT * FROM chartering_estimate_tc_slave3 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE3ID',
    [ctx.tcSlave1Id],
  ).catch(() => []);
  const estOffBunkers = await q(
    db,
    'SELECT * FROM chartering_estimate_tc_slave7 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE7ID',
    [ctx.tcSlave1Id],
  ).catch(() => []);

  const noPrev = !prev;
  const offhireRows = base?.offhireRows?.length
    ? base.offhireRows
    : noPrev && estOff.length
      ? estOff.map((row) => ({
        reason: str(row.OFF_REASON),
        offFrom: fmtDateTime(row.OFF_FROM),
        offTo: fmtDateTime(row.OFF_TO),
        percent: '100',
        days: str(fx5(row.OFF_DAYS) || ''),
        rate: str(parseAmount(row.HIRE_RATE)),
        amount: 0,
        bunkers: estOffBunkers
          .filter((b) => String(b.TC_SLAVE3ID) === String(row.TC_SLAVE3ID))
          .map(offhireBunkerModel),
      }))
      : [];

  return {
    invoiceId: '',
    status: null,
    invoiceType: '',
    invoiceNo: ctx.tcNo,
    invoiceDate: '',
    dueDate: '',
    attn: '',
    exchangeRate: '',
    exchangeDate: '',
    exchangeCurrency: '',
    paymentTerms: '',
    description: '',
    shipOwner: '',
    manualVendorName: ctx.charterer?.manualDefault || '',
    bankingId: '',
    vendorBank: '',
    upload: str(prev?.UPLOAD),
    uploadName: str(prev?.UPLOAD_NAME),
    cveMonth: d.cveMonth,
    chkBallastBonus: false,
    addrCommPer: d.addrCommPer,
    broCommPer: d.broCommPer,
    chkOffhire: false,
    chkDelivery: false,
    chkRedelivery: false,
    chkOverconsp: false,
    tax: { applicable: 1, type: 1, sgst: '', cgst: '', igst: '', vat: '' },
    paymentStatus: '',
    selApprovers: [],
    creator: '',
    lastUpdatedBy: '',
    lastUpdatedAt: '',
    addRows: base?.addRows || [],
    subRows: base?.subRows || [],
    holdRows: base?.holdRows?.length ? base.holdRows : [{ orcId: '', description: 'ILOHC', amount: 0, chkOwnerAcc: false }],
    surveyRows: base?.surveyRows?.length
      ? base.surveyRows
      : [
        { orcId: '', description: 'Joint On-Hire Survey', amount: 0, chkOwnerAcc: false },
        { orcId: '', description: 'Joint Off-Hire Survey', amount: 0, chkOwnerAcc: false },
      ],
    adjAddRows: [],
    adjSubRows: [],
    bunkerDelRows: noPrev ? estDel.map(bunkerModel) : (base?.bunkerDelRows || []),
    bunkerRedelRows: noPrev ? estRedel.map(bunkerModel) : (base?.bunkerRedelRows || []),
    bunkerOverRows: base?.bunkerOverRows || [],
    offhireRows,
    hireRows: ctx.hirePeriods.map((p) => ({
      ...p, to: '', invDays: 0, invHire: 0,
    })),
    receipts: [],
    stored: null,
  };
}

function totalsInput(ctx, model, prevSums) {
  return {
    totalTcHire: ctx.totalTcHire,
    periods: (model.hireRows || []).map((row) => ({
      randomId: row.randomId,
      tcSlave1Id: row.tcSlave1Id,
      rate: row.rate,
      from: row.from,
      to: row.to,
    })),
    chkOffhire: model.chkOffhire,
    offhireRows: model.offhireRows,
    chkBallastBonus: model.chkBallastBonus,
    ballastBonus: ctx.ballastBonus,
    cveMonth: model.cveMonth,
    addrCommPer: model.addrCommPer,
    broCommPer: model.broCommPer,
    addRows: model.addRows,
    subRows: model.subRows,
    adjAddRows: model.adjAddRows,
    adjSubRows: model.adjSubRows,
    holdRows: model.holdRows,
    surveyRows: model.surveyRows,
    chkDelivery: model.chkDelivery,
    chkRedelivery: model.chkRedelivery,
    chkOverconsp: model.chkOverconsp,
    bunkerDelRows: model.bunkerDelRows,
    bunkerRedelRows: model.bunkerRedelRows,
    bunkerOverRows: model.bunkerOverRows,
    tax: model.tax,
    prevPAmt: prevSums.pAmt,
    prevUsdAmt: prevSums.usdAmt,
  };
}

async function loadPrevSums(db, { comId, randomId }) {
  const rows = await q(
    db,
    `SELECT NET_PAYABLE_TAX, EXCHANGE_RATE, P_AMT FROM invoice_tchire_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS >= 5`,
    [comId, MODULE_ID, COMPANY_ID, randomId],
  );
  return {
    pAmt: rows.reduce((s, r) => s + parseAmount(r.P_AMT), 0),
    usdAmt: rows.reduce((s, r) => s + fx2(parseAmount(r.NET_PAYABLE_TAX) * parseAmount(r.EXCHANGE_RATE)), 0),
  };
}

/** Live preview of every read-only Legacy field for the form state the browser sends. */
/** The hire periods always come from the estimate; the browser only supplies Hire To. */
function applyEstimatePeriods(ctx, model) {
  const sent = model.hireRows;
  model.hireRows = ctx.hirePeriods.map((period, i) => ({
    randomId: period.randomId,
    tcSlave1Id: period.tcSlave1Id,
    rate: period.rate,
    from: period.from,
    to: sent.find((r) => r.randomId === period.randomId)?.to ?? sent[i]?.to ?? '',
  }));
}

export async function dbCalcTcHireInvoice(payload = {}, { pool = getPool() } = {}) {
  const comId = str(payload.comId || payload.comid);
  if (!comId) throw fail('COMID is required.');
  const ctx = await loadTcInvoiceContext(pool, { comId, randomId: str(payload.randomId || payload.randomid) });
  const model = normaliseModel(payload);
  applyEstimatePeriods(ctx, model);
  const prevSums = await loadPrevSums(pool, { comId, randomId: ctx.randomId });
  return computeHireInvoiceTotals(totalsInput(ctx, model, prevSums));
}

export async function dbGetTcHireInvoiceForm({
  comId,
  randomId = '',
  page = '1',
  invoiceId = '',
  userId = appContext.userId,
  mgmtUser = isMgmtUser(),
  pool = getPool(),
} = {}) {
  const com = str(comId);
  if (!com) throw fail('COMID is required.');
  const ctx = await loadTcInvoiceContext(pool, { comId: com, randomId: str(randomId) });
  const options = await loadOptions(pool, ctx);
  const auth = await getApprovalContext(pool, userId);
  const generatedInvoiceNo = await nextInvoiceNumber(pool, ctx.tcNo, com);

  const draft = await q1(
    pool,
    `SELECT m.*, (SELECT CONTACT_PERSON FROM login WHERE login.LOGINID = m.L_UPDATED_BY) AS LUPNAME
     FROM invoice_tchire_master m
     WHERE m.COMID = ? AND m.MODULEID = ? AND m.MCOMPANYID = ? AND m.RANDOMID = ? AND m.STATUS < 5
     ORDER BY m.INVOICEID LIMIT 1`,
    [com, MODULE_ID, COMPANY_ID, ctx.randomId],
  );
  const prev = await q1(
    pool,
    `SELECT * FROM invoice_tchire_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS = 5
     ORDER BY INVOICEID DESC LIMIT 1`,
    [com, MODULE_ID, COMPANY_ID, ctx.randomId],
  );

  let model;
  if (draft) {
    const children = await loadInvoiceChildren(pool, draft.INVOICEID);
    model = masterToModel(draft, children, ctx.hirePeriods);
    if (!model.manualVendorName) model.manualVendorName = ctx.charterer?.manualDefault || '';
  } else {
    const prevChildren = prev ? await loadInvoiceChildren(pool, prev.INVOICEID) : null;
    model = await newInvoiceModel(pool, ctx, prev, prevChildren);
  }

  const prevSums = await loadPrevSums(pool, { comId: com, randomId: ctx.randomId });
  const totals = computeHireInvoiceTotals(totalsInput(ctx, model, prevSums));
  const existingInvoices = await loadSavedList(pool, {
    comId: com, randomId: ctx.randomId, tcNo: ctx.tcNo, mgmt: mgmtUser,
  });

  // Read-only view of a saved (approved or cancelled) invoice: stored values, no writes.
  let view = null;
  if (invoiceId) {
    const row = await q1(
      pool,
      `SELECT m.*, (SELECT CONTACT_PERSON FROM login WHERE login.LOGINID = m.L_UPDATED_BY) AS LUPNAME
       FROM invoice_tchire_master m
       WHERE m.INVOICEID = ? AND m.COMID = ? AND m.MODULEID = ? AND m.MCOMPANYID = ?`,
      [invoiceId, com, MODULE_ID, COMPANY_ID],
    );
    if (!row) throw fail('Hire invoice not found.', 404);
    const children = await loadInvoiceChildren(pool, row.INVOICEID);
    view = masterToModel(row, children, ctx.hirePeriods);
    view.totals = {
      totalHire: view.stored.totalHire,
      cveAmount: view.stored.cveAmount,
      addrCommAmount: view.stored.addrCommAmount,
      broCommAmount: view.stored.broCommAmount,
      finalAmount: view.stored.finalAmount,
      balanceToOwner: view.stored.balanceToOwner,
      sgstAmount: view.stored.sgstAmount,
      cgstAmount: view.stored.cgstAmount,
      igstAmount: view.stored.igstAmount,
      vatAmount: view.stored.vatAmount,
      netPayable: view.stored.netPayable,
    };
  }

  const status = draft ? Number(draft.STATUS) : null;
  const accrualLocked = existingInvoices.some((r) => r.status === 5 && r.rawInvoiceType === 'Accrual');
  return {
    page: String(page || '1'),
    comId: com,
    randomId: ctx.randomId,
    tcOutId: ctx.tcOutId,
    tcSlave1Id: ctx.tcSlave1Id,
    tcNo: ctx.tcNo,
    vesselName: ctx.vesselName,
    vesselImoId: ctx.vesselImoId,
    cpDate: ctx.cpDate,
    delPort: ctx.delPort,
    redelPort: ctx.redelPort,
    deliveryDate: ctx.deliveryDate,
    redeliveryDate: ctx.redeliveryDate,
    charterer: ctx.charterer,
    currency: ctx.currency,
    totalTcHire: ctx.totalTcHire,
    ballastBonus: ctx.ballastBonus,
    estExchangeRate: ctx.estExchangeRate,
    estDailyHire: ctx.estDailyHire,
    generatedInvoiceNo,
    offhireRateOptions: [...new Set(ctx.hirePeriods.map((p) => p.rate))],
    ...options,
    approvers: auth.approvers,
    auth: {
      creator: auth.creator,
      approver1: auth.approver1,
      approver2: auth.approver2,
      isMgmtUser: Boolean(mgmtUser),
      hasApp1: auth.hasApp1,
      hasApp2: auth.hasApp2,
      sendForApprovalStatus: auth.sendForApprovalStatus,
    },
    allowedStatuses: allowedStatuses(status, auth),
    hasDraft: Boolean(draft),
    accrualLocked,
    current: model,
    totals,
    existingInvoices,
    view,
  };
}

/* ------------------------------------------------------------------ save */

function normaliseModel(payload) {
  let tax = payload.tax;
  if (typeof tax === 'string') { try { tax = JSON.parse(tax); } catch { tax = {}; } }
  tax = tax && typeof tax === 'object' ? tax : {};
  return {
    invoiceId: str(payload.invoiceId || payload.txtInID),
    invoiceType: str(payload.invoiceType),
    invoiceNo: str(payload.invoiceNo),
    invoiceDate: str(payload.invoiceDate),
    dueDate: str(payload.dueDate),
    attn: str(payload.attn),
    exchangeRate: str(payload.exchangeRate),
    exchangeDate: str(payload.exchangeDate),
    exchangeCurrency: str(payload.exchangeCurrency),
    paymentTerms: str(payload.paymentTerms),
    description: str(payload.description),
    shipOwner: str(payload.shipOwner),
    manualVendorName: str(payload.manualVendorName),
    bankingId: str(payload.bankingId),
    vendorBank: str(payload.vendorBank),
    upload: str(payload.upload),
    uploadName: str(payload.uploadName),
    cveMonth: str(payload.cveMonth),
    chkBallastBonus: parseChk(payload.chkBallastBonus) === 1,
    addrCommPer: str(payload.addrCommPer),
    broCommPer: str(payload.broCommPer),
    chkOffhire: parseChk(payload.chkOffhire) === 1,
    chkDelivery: parseChk(payload.chkDelivery) === 1,
    chkRedelivery: parseChk(payload.chkRedelivery) === 1,
    chkOverconsp: parseChk(payload.chkOverconsp) === 1,
    tax: {
      applicable: Number(tax.applicable) === 2 ? 2 : 1,
      type: Number(tax.type) === 2 ? 2 : 1,
      sgst: str(tax.sgst), cgst: str(tax.cgst), igst: str(tax.igst), vat: str(tax.vat),
    },
    paymentStatus: str(payload.paymentStatus),
    selApprovers: parseApprovers(payload.selApprovers),
    addRows: parseLineRows(payload.addRows),
    subRows: parseLineRows(payload.subRows),
    holdRows: parseLineRows(payload.holdRows),
    surveyRows: parseLineRows(payload.surveyRows),
    adjAddRows: parseAdjRows(payload.adjAddRows),
    adjSubRows: parseAdjRows(payload.adjSubRows),
    bunkerDelRows: parseBunkerRows(payload.bunkerDelRows),
    bunkerRedelRows: parseBunkerRows(payload.bunkerRedelRows),
    bunkerOverRows: parseBunkerRows(payload.bunkerOverRows),
    offhireRows: parseOffhireRows(payload.offhireRows),
    hireRows: parseHireRows(payload.hireRows),
  };
}

async function getContactPerson(db, loginId) {
  if (!loginId) return '';
  const row = await q1(db, 'SELECT CONTACT_PERSON FROM login WHERE LOGINID = ? LIMIT 1', [loginId]).catch(() => null);
  return str(row?.CONTACT_PERSON);
}

export async function inactiveUserAlerts(db, identifyId) {
  if (!identifyId) return;
  await db.query(
    'UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFY = ? AND IDENTIFYID = ?',
    [IDENTIFY, identifyId],
  ).catch(() => undefined);
}

async function saveUserAlert(db, {
  sentBy, sentTo, redirectTo, comments, identifyId,
}) {
  if (!sentTo || !identifyId) return;
  await db.query(
    `INSERT INTO alert_master
       (ADDEDBY, ADDONDATE, SENDTO, REDIRECTTO, SHOW_STATUS, IDENTIFY, COMMENTS, IDENTIFYID, MCOMPANYID)
     VALUES (?, NOW(), ?, ?, 1, ?, ?, ?, ?)`,
    [sentBy || appContext.userId, sentTo, redirectTo || '', IDENTIFY, comments || '', identifyId, COMPANY_ID],
  ).catch(() => undefined);
}

async function fireAlerts(db, {
  invoiceId, status, invoiceNo, invoiceType, vesselName, creatorLoginId, approvers, userId, redirectTo,
}) {
  await inactiveUserAlerts(db, invoiceId);
  if (!(Number(status) >= 1) || !invoiceId) return;
  if (str(invoiceType) === 'PFHS' && Number(status) === 5) return;
  const user = (await getContactPerson(db, userId)) || 'User';
  const label = `${IDENTIFY} (${vesselName || '-'} - ${invoiceNo || ''})`;
  let recipients = [];
  let comments = '';
  if (Number(status) === 1) {
    recipients = approvers.length ? approvers : await getUsersWithAuthority(db, APPROVAL_COLS.app2);
    comments = `${user} sent ${label} for Level 1 Approval`;
  } else if (Number(status) === 2) {
    recipients = creatorLoginId ? [String(creatorLoginId)] : [];
    comments = `${user} sent ${label} for Review`;
  } else if (Number(status) === 4) {
    recipients = approvers.length ? approvers : await getUsersWithAuthority(db, APPROVAL_COLS.app1);
    comments = `${user} sent ${label} for Review`;
  } else if (Number(status) === 3) {
    recipients = await getUsersWithAuthority(db, APPROVAL_COLS.app2);
    comments = `${user} sent ${label} for Level 2 Approval`;
  } else if (Number(status) === 5) {
    recipients = await getUsersWithAuthority(db, APPROVAL_COLS.acc);
    comments = `${user} Approved ${label}`;
  }
  for (const to of recipients) {
    // eslint-disable-next-line no-await-in-loop
    await saveUserAlert(db, {
      sentBy: userId, sentTo: to, redirectTo, comments, identifyId: invoiceId,
    });
  }
}

function validateModel(model, status) {
  if (!model.shipOwner) throw fail('Invoicing Company is required.');
  if (!model.invoiceType) throw fail('Invoice Type is required.');
  if (!model.invoiceNo) throw fail('Invoice Number is required.');
  if (!toSqlDate(model.invoiceDate)) throw fail('Invoice Date is required.');
  if (!toSqlDate(model.dueDate)) throw fail('Due Date is required.');
  if (!model.exchangeRate) throw fail('Exchange Rate is required.');
  if (!toSqlDate(model.exchangeDate)) throw fail('Exchange Date is required.');
  if (!model.exchangeCurrency) throw fail('Exchange To Currency is required.');
  if (!model.paymentTerms) throw fail('Payment Terms are required.');
  if (!model.attn) throw fail('Attn is required.');
  if (!model.hireRows.length || !toSqlDateTime(model.hireRows[0].to)) throw fail('Hire To is required.');
  if (!['payment_hold', 'payment_payable'].includes(model.paymentStatus)) {
    throw fail('Please select Invoice Hold or Invoice Payable.');
  }
  for (const rows of [model.adjAddRows, model.adjSubRows]) {
    for (const row of rows) {
      const any = row.orcId || row.fixtureNo || row.vessel || row.description || row.amountRaw;
      if (any && !(row.orcId && row.fixtureNo && row.vessel && row.amountRaw)) {
        throw fail('Please select all the fields in Adjustment');
      }
    }
  }
  for (const rows of [model.addRows, model.subRows]) {
    for (const row of rows) {
      if (row.amount > 0 && !row.orcId) throw fail('Please Select Cost Type');
    }
  }
  if (Number(status) === 1 && !model.selApprovers.length) {
    throw fail('Please select Level 1 Approvers first.');
  }
}

async function insertChildren(conn, invoiceId, ctx, model, totals) {
  // Legacy invoice_tchire_slave5 / hire_salve, one row per estimate hire period.
  for (let i = 0; i < totals.periods.length; i += 1) {
    const p = totals.periods[i];
    const from = model.hireRows[i]?.from || ctx.hirePeriods[i]?.from || '';
    // eslint-disable-next-line no-await-in-loop
    await conn.query(
      `INSERT INTO invoice_tchire_slave5
         (INVOICEID, RANDOMID, UTILISED_DAYS, HIRE_AMT, HIRE_RATE, HIRE_FROM, HIRE_TO)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [invoiceId, p.randomId || null, p.invDays, p.invHire, p.rate, sqlDateTimeOrEpoch(from), sqlDateTimeOrEpoch(p.to)],
    );
    // eslint-disable-next-line no-await-in-loop
    await conn.query(
      `INSERT INTO invoice_tchire_hire_salve
         (TC_SLAVE1ID, DEL_DATE, RE_DEL_DATE, HIRE_DAYS, HIRE_AMT, RANDOMID, HIRE_RATE, INV_ID)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.tcSlave1Id || ctx.hireSlave1Id, sqlDateTimeOrEpoch(from), sqlDateTimeOrEpoch(p.to),
        p.invDays, p.invHire, p.randomId || null, p.rate, invoiceId,
      ],
    );
  }

  const line = async (row, identify, withOrc, withOwner) => {
    await conn.query(
      `INSERT INTO invoice_tchire_slave1 (INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, CHK_OWNER_ACC)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [invoiceId, row.description, row.amount, identify, withOrc ? (row.orcId || null) : null, withOwner ? (row.chkOwnerAcc ? 1 : 0) : 0],
    );
  };
  for (const row of model.addRows) if (row.amount > 0) await line(row, 'ADD', true, false);
  for (const row of model.subRows) if (row.amount > 0) await line(row, 'SUB', true, false);
  for (const row of model.holdRows) if (row.description || row.amount) await line(row, 'HOLD_CLEANING', false, false);
  for (const row of model.surveyRows) if (row.description || row.amount) await line(row, 'HIRE_SURVEY', false, true);

  const adj = async (rows, identify) => {
    for (const row of rows) {
      if (!(row.orcId || row.fixtureNo || row.vessel || row.description || row.amountRaw)) continue;
      await conn.query(
        `INSERT INTO invoice_tchire_adj (INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [invoiceId, row.description, row.amount, identify, row.orcId || null, row.fixtureNo || null, row.vessel || null],
      );
    }
  };
  await adj(model.adjAddRows, 'ADD');
  await adj(model.adjSubRows, 'SUB');

  if (model.chkOffhire) {
    for (const row of totals.offhireRows) {
      if (!row.reason) continue;
      // eslint-disable-next-line no-await-in-loop
      const [res] = await conn.query(
        `INSERT INTO invoice_tchire_slave4
           (INVOICEID, OFF_REASON, OFF_FROM, OFF_TO, OFF_HIRE_PERCENT, OFF_DAYS, OFF_HIRE, HIRE_RATE)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId, row.reason, sqlDateTimeOrEpoch(row.offFrom), sqlDateTimeOrEpoch(row.offTo),
          row.percent, row.days, row.amount, row.rate,
        ],
      );
      const slave4Id = res?.insertId;
      for (const b of row.bunkers) {
        if (!b.bunkerId || !b.amount) continue;
        // eslint-disable-next-line no-await-in-loop
        await conn.query(
          `INSERT INTO invoice_tchire_slave41
             (INVOICE_SLAVE4ID, INVOICEID, BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [slave4Id, invoiceId, b.bunkerId, parseAmount(b.qty), parseAmount(b.price), b.amount],
        );
      }
    }
  }

  const bunkers = async (rows, identify) => {
    for (const row of rows) {
      if (!row.bunkerId) continue;
      await conn.query(
        `INSERT INTO invoice_tchire_slave2
           (INVOICEID, BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT, IDENTIFY)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [invoiceId, row.bunkerId, parseAmount(row.qty), parseAmount(row.price), row.amount, identify],
      );
    }
  };
  await bunkers(totals.bunkerOverRows, 'OVERCONSP');
  await bunkers(totals.bunkerDelRows, 'DEL');
  await bunkers(totals.bunkerRedelRows, 'REDEL');
}

const CHILD_TABLES = [
  ['invoice_tchire_slave1', 'INVOICEID'],
  ['invoice_tchire_slave2', 'INVOICEID'],
  ['invoice_tchire_slave3', 'INVOICEID'],
  ['invoice_tchire_slave4', 'INVOICEID'],
  ['invoice_tchire_slave41', 'INVOICEID'],
  ['invoice_tchire_slave5', 'INVOICEID'],
  ['invoice_tchire_adj', 'INVOICEID'],
  ['invoice_tchire_hire_salve', 'INV_ID'],
];

/** Save re-writes the Legacy children; delete (all) also removes slave3 and the receipts. */
async function deleteChildren(conn, invoiceId, { all = false } = {}) {
  for (const [table, col] of CHILD_TABLES) {
    if (!all && table === 'invoice_tchire_slave3') continue;
    // eslint-disable-next-line no-await-in-loop
    await conn.query(`DELETE FROM ${table} WHERE ${col} = ?`, [invoiceId]);
  }
  if (all) await conn.query('DELETE FROM invoice_tchire_slave8 WHERE INVOICEID = ?', [invoiceId]);
}

export async function dbSaveTcHireInvoice(payload = {}, { userId = appContext.userId, pool = getPool() } = {}) {
  const comId = str(payload.comId || payload.comid);
  if (!comId) throw fail('COMID is required.');
  const status = Number(payload.status ?? payload.txtStatus ?? 0);
  if (!Number.isInteger(status) || status < 0 || status > 5) throw fail('Invalid status.');

  const ctx = await loadTcInvoiceContext(pool, { comId, randomId: str(payload.randomId || payload.randomid) });
  const model = normaliseModel(payload);
  applyEstimatePeriods(ctx, model);
  validateModel(model, status);

  const existing = model.invoiceId
    ? await q1(pool, 'SELECT * FROM invoice_tchire_master WHERE INVOICEID = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?',
      [model.invoiceId, comId, MODULE_ID, COMPANY_ID])
    : null;
  if (model.invoiceId && !existing) throw fail('Hire invoice not found.', 404);
  if (existing && Number(existing.STATUS) >= 5) throw fail('An approved hire invoice cannot be edited. Reopen it first.', 409);
  if (existing && str(existing.RANDOMID) !== ctx.randomId) throw fail('Hire invoice belongs to another trip.', 409);
  if (!existing) {
    const other = await q1(
      pool,
      `SELECT INVOICEID FROM invoice_tchire_master
       WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS < 5 LIMIT 1`,
      [comId, MODULE_ID, COMPANY_ID, ctx.randomId],
    );
    if (other) throw fail('A draft hire invoice already exists for this trip. Reload the page.', 409);
    const locked = await q1(
      pool,
      `SELECT INVOICEID FROM invoice_tchire_master
       WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS = 5 AND INVOICE_TYPE = 'Accrual' LIMIT 1`,
      [comId, MODULE_ID, COMPANY_ID, ctx.randomId],
    );
    if (locked) throw fail('An approved Accrual invoice exists; hire invoices cannot be created.', 409);
  }

  const auth = await getApprovalContext(pool, userId);
  const allowed = allowedStatuses(existing ? existing.STATUS : null, auth);
  if (!allowed.includes(status)) throw fail('You are not allowed to save this hire invoice with that status.', 403);

  const prevSums = await loadPrevSums(pool, { comId, randomId: ctx.randomId });
  const totals = computeHireInvoiceTotals(totalsInput(ctx, model, prevSums));
  const tax = model.tax;
  const approvers = model.selApprovers.join(',');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const common = [
      model.invoiceType, model.invoiceNo, toSqlDate(model.invoiceDate), parseAmount(model.exchangeRate),
      model.exchangeCurrency, model.paymentTerms, model.description, parseAmount(model.bankingId) || 0,
      toSqlDate(model.dueDate), '1970-01-01 00:00:00', '1970-01-01 00:00:00', 0,
      totals.totalHire, totals.balanceToOwner, totals.finalAmount, status, model.shipOwner, model.attn,
      ctx.randomId, toSqlDate(model.exchangeDate),
      ctx.estExchangeRate, ctx.currency, ctx.estDailyHire,
      parseAmount(model.cveMonth), totals.cveAmount,
      parseAmount(model.addrCommPer), totals.addrCommAmount, parseAmount(model.broCommPer), totals.broCommAmount,
      model.chkOffhire ? 1 : 0, 0, 0, model.chkDelivery ? 1 : 0, model.chkRedelivery ? 1 : 0,
      tax.applicable, tax.type,
      parseAmount(tax.sgst), parseAmount(tax.cgst), parseAmount(tax.igst), parseAmount(tax.vat),
      totals.netPayable, totals.sgstAmount, totals.cgstAmount, totals.igstAmount, totals.vatAmount,
      model.upload, model.uploadName, model.chkBallastBonus ? 1 : 0, model.chkOverconsp ? 1 : 0,
      model.manualVendorName, model.paymentStatus, parseAmount(model.vendorBank) || 0, userId,
    ];
    const cols = [
      'INVOICE_TYPE', 'INVOICE_NO', 'INVOICE_DATE', 'EXCHANGE_RATE', 'EXCHANGE_CURRENCY', 'PAYMENT_TERMS',
      'DESCRIPTION', 'BANKINGID', 'DUE_DATE', 'HIRE_FROM_DATE', 'HIRE_TO_DATE', 'HIRE_DAYS', 'HIRE_INV_AMT',
      'BALANCE_TO_OWNER', 'FINAL_AMOUNT', 'STATUS', 'SHIP_OWNER', 'ATTEN', 'RANDOMID', 'EXCHANGE_DATE',
      'OLD_EXCHANGE_RATE', 'OLD_EXCHANGE_CURRENCY', 'OLD_DAILY_HIRE_RATE', 'CVE_MONTH', 'CVE_AMOUNT',
      'ADDRESS_COMMISSION', 'ADDRESS_COMMISSION_AMOUNT', 'BROKER_COMMISSION', 'BROKER_COMMISSION_AMOUNT',
      'IS_OFFHIRE', 'CVE_OFFHIRE_MONTH', 'CVE_OFFHIRE_AMOUNT', 'IS_DELIVERYBUNKERS', 'IS_REDELIVERYBUNKERS',
      'RDOTAXAPPLICABLE', 'RDOVATGST', 'SGST_PERCENT', 'CGST_PERCENT', 'IGST_PERCENT', 'VAT_PERCENT',
      'NET_PAYABLE_TAX', 'SGST_PERCENT_AMOUNT', 'CGST_PERCENT_AMOUNT', 'IGST_PERCENT_AMOUNT',
      'VAT_PERCENT_AMOUNT', 'UPLOAD', 'UPLOAD_NAME', 'CHK_BALLAST_BONUS', 'CHK_OVERCONSP',
      'MANUAL_VENDOR_NAME', 'PAYMENT_STATUS', 'VENDOR_BANK', 'L_UPDATED_BY',
    ];
    let invoiceId;
    let creatorLoginId = userId;
    if (!existing) {
      const [res] = await conn.query(
        `INSERT INTO invoice_tchire_master
           (MODULEID, MCOMPANYID, COMID, ${cols.join(', ')}, APPROVERS, CREATOR, L_UP_TIME)
         VALUES (?, ?, ?, ${cols.map(() => '?').join(', ')}, ?, ?, NOW())`,
        [MODULE_ID, COMPANY_ID, comId, ...common, approvers, userId],
      );
      invoiceId = res.insertId;
    } else {
      invoiceId = existing.INVOICEID;
      creatorLoginId = existing.CREATOR;
      const keepApprovers = Number(status) === 0 || Number(status) === 1;
      await conn.query(
        `UPDATE invoice_tchire_master SET ${cols.map((c) => `${c} = ?`).join(', ')}
           ${keepApprovers ? ', APPROVERS = ?' : ''}, L_UP_TIME = NOW()
         WHERE INVOICEID = ?`,
        [...common, ...(keepApprovers ? [approvers] : []), invoiceId],
      );
      await deleteChildren(conn, invoiceId);
    }
    await insertChildren(conn, invoiceId, ctx, model, totals);
    // Approval and its accounting sync flag commit together (as Hire Statement does).
    if (status === 5) await conn.query('UPDATE invoice_tchire_master SET SYNC_STATUS = 1 WHERE INVOICEID = ?', [invoiceId]);
    await conn.commit();

    const redirectTo = `./hireinvoicetc.php?comid=${encodeURIComponent(comId)}&page=${encodeURIComponent(str(payload.page) || '1')}&randomid=${encodeURIComponent(ctx.randomId)}`;
    await dbLogRecentWork(
      userId,
      `${model.invoiceType} Hire Invoice (${model.invoiceNo}) ${existing ? 'Updated' : 'Created'} Successfully.`,
      pool,
    );
    await fireAlerts(pool, {
      invoiceId,
      status,
      invoiceNo: model.invoiceNo,
      invoiceType: model.invoiceType,
      vesselName: ctx.vesselName,
      creatorLoginId,
      approvers: model.selApprovers,
      userId,
      redirectTo,
    });
    return {
      msg: 0,
      invoiceId: String(invoiceId),
      comId,
      randomId: ctx.randomId,
      status,
      invoiceNo: model.invoiceNo,
      totals: {
        totalHire: totals.totalHire,
        finalAmount: totals.finalAmount,
        balanceToOwner: totals.balanceToOwner,
        netPayable: totals.netPayable,
      },
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/* ------------------------------------------- receipts / reopen / delete / cancel */

async function loadInvoiceRow(db, invoiceId) {
  const id = str(invoiceId);
  if (!id) throw fail('Invoice id is required.');
  const row = await q1(
    db,
    'SELECT * FROM invoice_tchire_master WHERE INVOICEID = ? AND MODULEID = ? AND MCOMPANYID = ?',
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw fail('Hire invoice not found.', 404);
  return row;
}

/** inserttcHirePaymentReceivedDetails (F:25628): multi-row receipts in invoice_tchire_slave8. */
export async function dbReceiveTcHireInvoicePayment(
  invoiceId,
  { remarks = '', rows = [], attachments = '', attachmentNames = '' } = {},
  { userId = appContext.userId, pool = getPool() } = {},
) {
  const row = await loadInvoiceRow(pool, invoiceId);
  if (Number(row.STATUS) !== 5 || ['Accrual', 'PFHS'].includes(str(row.INVOICE_TYPE))) {
    throw fail('Payment can be recorded only on an approved invoice (not Accrual/PFHS).', 409);
  }
  const posted = parseJsonArray(rows).map((r) => ({
    date: toSqlDate(r.date ?? r.RECVD_DATE),
    remarks: str(r.remarks ?? r.RECVD_REMARKS),
    amount: fx2(parseAmount(r.amount ?? r.RECVD_AMOUNT)),
  }));
  // A half-filled receipt is refused rather than dropped, so the saved total is the one the user saw.
  const partial = posted.findIndex((r) => (r.date || r.amount !== 0) && !(r.date && r.amount !== 0));
  if (partial >= 0) throw fail(`Enter both a payment date and an amount on row ${partial + 1}, or remove it.`);
  const lines = posted.filter((r) => r.date && r.amount !== 0);
  if (!lines.length) throw fail('Enter at least one payment date and amount.');
  const total = fx2(lines.reduce((s, r) => s + r.amount, 0));

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE invoice_tchire_master
       SET P_REMARKS = ?, P_AMT = ?, ATTACHMENTS = ?, ATTACHMENTS_NAME = ?,
           PAYMENT_STATUS = 'payment_payable', ACC_USER = ?, NEW_PAY_FLAG = 1
       WHERE INVOICEID = ?`,
      [str(remarks), total, str(attachments), str(attachmentNames), userId, row.INVOICEID],
    );
    await conn.query('DELETE FROM invoice_tchire_slave8 WHERE INVOICEID = ?', [row.INVOICEID]);
    for (const r of lines) {
      // eslint-disable-next-line no-await-in-loop
      await conn.query(
        'INSERT INTO invoice_tchire_slave8 (INVOICEID, RECVD_DATE, RECVD_REMARKS, RECVD_AMOUNT) VALUES (?, ?, ?, ?)',
        [row.INVOICEID, r.date, r.remarks, r.amount],
      );
    }
    await conn.commit();
    await inactiveUserAlerts(pool, row.INVOICEID);
    return { msg: 3, invoiceId: String(row.INVOICEID), pAmt: total };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/** Reopen (H:30-39): back to draft. Management users only; the newest approved row only. */
export async function dbReopenTcHireInvoice(invoiceId, { pool = getPool() } = {}) {
  const row = await loadInvoiceRow(pool, invoiceId);
  if (Number(row.STATUS) !== 5) throw fail('Only an approved invoice can be reopened.', 409);
  const newer = await q1(
    pool,
    `SELECT INVOICEID FROM invoice_tchire_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS >= 5
       AND (INVOICE_DATE > ? OR (INVOICE_DATE = ? AND INVOICEID > ?)) LIMIT 1`,
    [row.COMID, MODULE_ID, COMPANY_ID, row.RANDOMID, row.INVOICE_DATE, row.INVOICE_DATE, row.INVOICEID],
  );
  if (newer) throw fail('Only the last invoice of the list can be reopened.', 409);
  const draft = await q1(
    pool,
    `SELECT INVOICEID FROM invoice_tchire_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ? AND STATUS < 5 LIMIT 1`,
    [row.COMID, MODULE_ID, COMPANY_ID, row.RANDOMID],
  );
  if (draft) throw fail('A draft hire invoice already exists for this trip.', 409);
  await inactiveUserAlerts(pool, row.INVOICEID);
  await pool.query('UPDATE invoice_tchire_master SET STATUS = 0, SYNC_STATUS = 0 WHERE INVOICEID = ?', [row.INVOICEID]);
  return { msg: 0, invoiceId: String(row.INVOICEID), comId: String(row.COMID), randomId: String(row.RANDOMID) };
}

/** deleteHireInvoiceTcRecords (F:42084) plus the child tables Legacy orphans (adj, hire_salve, slave8). */
export async function dbDeleteTcHireInvoice(invoiceId, { userId = appContext.userId, pool = getPool() } = {}) {
  const row = await loadInvoiceRow(pool, invoiceId);
  if (![5, 8].includes(Number(row.STATUS))) throw fail('Only an approved or cancelled invoice can be deleted.', 409);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await deleteChildren(conn, row.INVOICEID, { all: true });
    await conn.query('DELETE FROM invoice_tchire_master WHERE INVOICEID = ?', [row.INVOICEID]);
    await conn.query('DELETE FROM alert_master WHERE IDENTIFYID = ? AND IDENTIFY = ?', [row.INVOICEID, IDENTIFY]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  await dbLogRecentWork(userId, `${str(row.INVOICE_TYPE)} Hire Invoice Tc (${str(row.INVOICE_NO)}) deleted Successfully.`, pool);
  return { msg: 4, invoiceId: String(row.INVOICEID), comId: String(row.COMID) };
}

const CREDIT_COLUMNS = [
  'COMID', 'MODULEID', 'MCOMPANYID', 'INVOICE_DATE', 'INVOICE_NO', 'EXCHANGE_RATE', 'EXCHANGE_CURRENCY',
  'PAYMENT_TERMS', 'DESCRIPTION', 'BANKINGID', 'DUE_DATE', 'HIRE_FROM_DATE', 'HIRE_TO_DATE', 'HIRE_DAYS',
  'HIRE_INV_AMT', 'BALANCE_TO_OWNER', 'FINAL_AMOUNT', 'SHIP_OWNER', 'ATTEN', 'RANDOMID', 'EXCHANGE_DATE',
  'P_DATE', 'P_AMT', 'P_REMARKS', 'ATTACHMENTS', 'ATTACHMENTS_NAME', 'OLD_EXCHANGE_RATE',
  'OLD_EXCHANGE_CURRENCY', 'OLD_DAILY_HIRE_RATE', 'CVE_MONTH', 'CVE_AMOUNT', 'ADDRESS_COMMISSION',
  'ADDRESS_COMMISSION_AMOUNT', 'BROKER_COMMISSION', 'BROKER_COMMISSION_AMOUNT', 'IS_OFFHIRE',
  'CVE_OFFHIRE_MONTH', 'CVE_OFFHIRE_AMOUNT', 'IS_DELIVERYBUNKERS', 'IS_REDELIVERYBUNKERS',
  'RDOTAXAPPLICABLE', 'RDOVATGST', 'SGST_PERCENT', 'CGST_PERCENT', 'IGST_PERCENT', 'VAT_PERCENT',
  'NET_PAYABLE_TAX', 'SGST_PERCENT_AMOUNT', 'CGST_PERCENT_AMOUNT', 'IGST_PERCENT_AMOUNT',
  'VAT_PERCENT_AMOUNT', 'APPROVERS', 'CREATOR', 'UPLOAD', 'UPLOAD_NAME', 'CHK_BALLAST_BONUS', 'CHK_OVERCONSP',
];

/** getDeleteTCHireInvoice (O:28515): Credit copy (STATUS 8) plus original to STATUS 8; children copied too. */
export async function dbCancelTcHireInvoice(invoiceId, { userId = appContext.userId, pool = getPool() } = {}) {
  const row = await loadInvoiceRow(pool, invoiceId);
  if (Number(row.STATUS) !== 5) throw fail('Only an approved invoice can be cancelled.', 409);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [res] = await conn.query(
      `INSERT INTO invoice_tchire_master (${CREDIT_COLUMNS.join(', ')}, INVOICE_TYPE, STATUS)
       SELECT ${CREDIT_COLUMNS.join(', ')}, 'Credit', 8 FROM invoice_tchire_master WHERE INVOICEID = ?`,
      [row.INVOICEID],
    );
    const newId = res.insertId;
    const copy = (table, columns, fk = 'INVOICEID') => conn.query(
      `INSERT INTO ${table} (${fk}, ${columns.join(', ')})
       SELECT ?, ${columns.join(', ')} FROM ${table} WHERE ${fk} = ?`,
      [newId, row.INVOICEID],
    );
    await copy('invoice_tchire_slave1', ['DESCRIPTION', 'AMOUNT', 'IDENTIFY', 'CHK_OWNER_ACC', 'ORC_ID']);
    await copy('invoice_tchire_slave2', ['BUNKERID', 'BUNKER_QTY', 'BUNKER_PRICE', 'BUNKER_PER', 'BUNKER_AMT', 'IDENTIFY', 'BUNKER_PER_AMT']);
    await copy('invoice_tchire_slave3', ['OFFHIRE_REASON', 'FROM_OFF_DATE', 'TO_OFF_DATE', 'OFFHIRE_DAYS']);
    await copy('invoice_tchire_slave5', ['RANDOMID', 'UTILISED_DAYS', 'HIRE_RATE', 'HIRE_AMT', 'HIRE_FROM', 'HIRE_TO']);
    await copy('invoice_tchire_adj', ['DESCRIPTION', 'AMOUNT', 'IDENTIFY', 'ORC_ID', 'FIXTURE_NO', 'VESSEL']);
    await copy('invoice_tchire_slave8', ['RECVD_DATE', 'RECVD_REMARKS', 'RECVD_AMOUNT']);
    await copy('invoice_tchire_hire_salve', ['TC_SLAVE1ID', 'DEL_DATE', 'RE_DEL_DATE', 'HIRE_DAYS', 'HIRE_AMT', 'RANDOMID', 'HIRE_RATE'], 'INV_ID');
    const slave4 = await q(conn, 'SELECT * FROM invoice_tchire_slave4 WHERE INVOICEID = ? ORDER BY INVOICE_SLAVE4ID', [row.INVOICEID]);
    for (const s4 of slave4) {
      // eslint-disable-next-line no-await-in-loop
      const [r4] = await conn.query(
        `INSERT INTO invoice_tchire_slave4
           (INVOICEID, OFF_REASON, OFF_FROM, OFF_TO, OFF_HIRE_PERCENT, OFF_DAYS, OFF_HIRE, HIRE_RATE)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId, s4.OFF_REASON, s4.OFF_FROM, s4.OFF_TO, s4.OFF_HIRE_PERCENT, s4.OFF_DAYS, s4.OFF_HIRE, s4.HIRE_RATE],
      );
      // eslint-disable-next-line no-await-in-loop
      await conn.query(
        `INSERT INTO invoice_tchire_slave41 (INVOICE_SLAVE4ID, INVOICEID, BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT)
         SELECT ?, ?, BUNKERID, BUNKER_QTY, BUNKER_PRICE, BUNKER_AMT FROM invoice_tchire_slave41
         WHERE INVOICEID = ? AND INVOICE_SLAVE4ID = ?`,
        [r4.insertId, newId, row.INVOICEID, s4.INVOICE_SLAVE4ID],
      );
    }
    await conn.query('UPDATE invoice_tchire_master SET STATUS = 8 WHERE INVOICEID = ?', [row.INVOICEID]);
    await conn.commit();
    await dbLogRecentWork(userId, `${str(row.INVOICE_TYPE)} Hire Invoice (${str(row.INVOICE_NO)}) Cancelled Successfully.`, pool);
    return { msg: 2, invoiceId: String(row.INVOICEID), creditInvoiceId: String(newId), comId: String(row.COMID) };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------- PDF */

/** Everything create_tc_hire_invoice_pdf() prints (P:22429-25584). */
export async function dbGetTcHireInvoiceForPdf(invoiceId, { pool = getPool() } = {}) {
  const row = await loadInvoiceRow(pool, invoiceId);
  const ctx = await loadTcInvoiceContext(pool, { comId: row.COMID, randomId: str(row.RANDOMID) });
  const children = await loadInvoiceChildren(pool, row.INVOICEID);
  const owner = await q1(
    pool,
    `SELECT NAME, STREET_1, CITY, COUNTRY, CITY_POSTAL_CODE, EMAILID, PHONE, VAT_NUMBER, FAX, FOOTER_DETAILS
     FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [row.SHIP_OWNER],
  ).catch(() => null);
  let bank = null;
  if (parseAmount(row.NET_PAYABLE_TAX) < 0) {
    bank = (await q(
      pool,
      `SELECT * FROM vendor_master_slave WHERE SLAVEID = ? LIMIT 1`,
      [row.VENDOR_BANK],
    ).catch(() => []))[0] || null;
    if (bank) {
      bank = {
        kind: 'vendor',
        rows: [
          ['BENEFICIARY NAME', bank.NAME], ['BENEFICIARY BANK', bank.BANK_NAME], ['ADDRESS', bank.BANK_ADDRESS],
          ['ACCOUNT NUMBER', bank.ACCOUNTNO], ['SWIFT CODE', bank.SWIFT_CODE], ['IBAN No.', bank.IBAN_NO],
        ],
      };
    }
  } else {
    const b = await q1(pool, 'SELECT * FROM banking_details WHERE BD_ID = ? LIMIT 1', [row.BANKINGID]).catch(() => null);
    if (b) {
      bank = {
        kind: 'company',
        rows: [
          ['BENEFICIARY NAME', b.NAME], ['BENEFICIARY BANK', b.BANK], ['ADDRESS', b.B_ADDRESS],
          ['ACCOUNT NUMBER', b.AC_NO], ['SWIFT CODE', b.BANK_SWIFT_CODE], ['IBAN No.', b.IBAN_NO],
          ['IFSC No.', b.IFSC],
        ],
      };
    }
  }
  const earlier = await q(
    pool,
    `SELECT INVOICEID, INVOICE_NO, P_DATE, P_AMT, NEW_PAY_FLAG FROM invoice_tchire_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND STATUS = 5 AND INVOICEID < ?
     ORDER BY INVOICE_DATE, INVOICEID`,
    [row.COMID, MODULE_ID, COMPANY_ID, row.INVOICEID],
  );
  const payments = [];
  for (const e of earlier) {
    if (Number(e.NEW_PAY_FLAG) === 1) {
      // eslint-disable-next-line no-await-in-loop
      const recs = await q(pool, 'SELECT * FROM invoice_tchire_slave8 WHERE INVOICEID = ? ORDER BY INV_SLAVEID', [e.INVOICEID]);
      for (const r of recs) {
        payments.push({ label: `${str(e.INVOICE_NO)} - ${fmtDate(r.RECVD_DATE)}`, amount: fx2(r.RECVD_AMOUNT) });
      }
    } else {
      payments.push({ label: `${str(e.INVOICE_NO)} - ${fmtDate(e.P_DATE)}`, amount: fx2(e.P_AMT) });
    }
  }
  const charStreet = await q1(pool, 'SELECT STREET_1 FROM vendor_master WHERE CODE = ? LIMIT 1', [ctx.chartererCode]).catch(() => null);
  const earlierPAmt = earlier.reduce((sum, e) => sum + parseAmount(e.P_AMT), 0);
  const model = masterToModel(row, children, ctx.hirePeriods);
  const grades = await q(pool, 'SELECT BUNKERGRADEID, NAME FROM bunker_grade_master').catch(() => []);
  const gradeName = (id) => str(grades.find((g) => String(g.BUNKERGRADEID) === String(id))?.NAME) || str(id);
  const vesselNames = {};
  for (const a of children.adj) {
    const key = str(a.VESSEL);
    if (key && !(key in vesselNames)) {
      // eslint-disable-next-line no-await-in-loop
      const v = await q1(pool, 'SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1', [key]).catch(() => null);
      vesselNames[key] = str(v?.VESSEL_NAME) || key;
    }
  }
  return {
    row: {
      invoiceNo: str(row.INVOICE_NO),
      invoiceType: str(row.INVOICE_TYPE),
      invoiceDate: row.INVOICE_DATE,
      manualVendorName: str(row.MANUAL_VENDOR_NAME),
      currency: str(row.OLD_EXCHANGE_CURRENCY) || ctx.currency || 'USD',
      oldDailyHire: parseAmount(row.OLD_DAILY_HIRE_RATE),
      netPayable: fx2(row.NET_PAYABLE_TAX),
      finalAmount: fx2(row.FINAL_AMOUNT),
      cveMonth: parseAmount(row.CVE_MONTH),
      cveAmount: fx2(row.CVE_AMOUNT),
      addrPer: parseAmount(row.ADDRESS_COMMISSION),
      addrAmount: fx2(row.ADDRESS_COMMISSION_AMOUNT),
      broPer: parseAmount(row.BROKER_COMMISSION),
      broAmount: fx2(row.BROKER_COMMISSION_AMOUNT),
      chkBallastBonus: Number(row.CHK_BALLAST_BONUS) === 1,
      pAmt: fx2(row.P_AMT),
    },
    ctx,
    chartererStreet: str(charStreet?.STREET_1),
    owner,
    bank,
    payments,
    earlierPAmt,
    model,
    children,
    gradeName,
    vesselNames,
  };
}
