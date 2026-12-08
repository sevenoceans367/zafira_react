import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { requireTcContractTypeSchema } from '../migrations/tcContractTypeMigration.js';
import { TC_PERIOD_EXT_COLUMN } from '../migrations/tcPeriodExtensionsMigration.js';
import {
  canonicalTcDateTime,
  roundToColumnScale,
  formatDateDMY,
  formatDateTimeDMY,
  groupOffHireBunkers,
  isBlankOffHireRow,
  mapCalcRow,
  normalizeContractType,
  normalizeTcPeriodExtensions,
  nullIfEmpty,
  offHireBunkerInserts,
  parseTcPeriodExtensions,
  splitTcPeriodExtensions,
  toDbDate,
  vendorCode,
} from './tcEstimateMappers.js';
import {
  dbLoadTcInExpenses,
  deleteTcItineraryRows,
  insertTcItineraryRows,
  loadTcItinerary,
  persistCostSheetTcIn,
  resolveCostSheetTcIn,
} from './tcEstimateDb.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

function bunkerIdentity(row = {}) {
  return String(row.IDENTITY ?? row.IDENTIFY ?? row.identity ?? '').trim().toUpperCase();
}

function mapBunkerRow(row) {
  return {
    bunkerId: row.BUNKERID != null ? String(row.BUNKERID) : '',
    amount: row.AMOUNT != null ? String(row.AMOUNT) : '',
    bunkerDate: formatDateDMY(row.BUNKER_DATE),
    qty: row.QTY != null ? String(row.QTY) : '',
    price: row.PRICE != null ? String(row.PRICE) : '',
    identity: bunkerIdentity(row),
  };
}

function randomId() {
  return String(Math.floor(10000 + Math.random() * 90000));
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

// DEL_RANGE_PORT, RE_DEL_RANGE, SEL_CHARTERER and slave1 CHARTERERS_EST are varchar(150).
const HEADER_TEXT_MAX = 150;
const INT_MAX = 2147483647;

function headerScalar(value, label) {
  if (value != null && typeof value !== 'string' && typeof value !== 'number') {
    throw badRequest(`${label} is not valid.`);
  }
  return nullIfEmpty(value);
}

function headerText(value, label) {
  const text = headerScalar(value, label);
  if (text != null && text.length > HEADER_TEXT_MAX) {
    throw badRequest(`${label} must be at most ${HEADER_TEXT_MAX} characters.`);
  }
  return text;
}

/** An int(11) id from a picker (PERIODID, CHARTERING_PIC, CHARTERING_PIC_1); empty saves NULL. */
function headerId(value, label) {
  const text = headerScalar(value, label);
  if (text != null && (!/^\d{1,10}$/.test(text) || Number(text) > INT_MAX)) {
    throw badRequest(`${label} is not valid.`);
  }
  return text;
}

/**
 * A date as the TC Recap save stores it (CP_DATE1 date, LAYCAN_FROM / LAYCAN_TO datetime): dd-mm-yyyy [HH:MM] or ISO,
 * empty as toDbDate's 1970 placeholder. A date that does not exist (31-02-2026) is refused instead of rolled over.
 */
function headerDate(value, label, withTime) {
  const text = headerScalar(value, label);
  if (text == null) return toDbDate('', withTime);
  const canonical = canonicalTcDateTime(text);
  if (!canonical) throw badRequest(`${label}: "${text}" is not a valid date.`);
  return toDbDate(canonical, withTime);
}

// Voyage terms: plain figures on the sheet row, DECIMAL(18,2) (16 whole digits), no TC recalculation uses them.
const VOYAGE_TERM_COLUMNS = {
  speedLaden: ['SPD_LADEN_TCCP', 'Speed Laden'],
  speedBallast: ['SPD_BLST_TCCP', 'Speed Ballast'],
  foConsLaden: ['FO_CONS_LDN_TCCP', 'FO Cons Laden'],
  doConsLaden: ['DO_CONS_LDN_TCCP', 'DO Cons Laden'],
  foConsBallast: ['FO_CONS_BLST_TCCP', 'FO Cons Ballast'],
  doConsBallast: ['DO_CONS_BLST_TCCP', 'DO Cons Ballast'],
  foConsLdg: ['FO_CONS_LDN2_TCCP', 'FO Cons Ldg'],
  doConsLdg: ['DO_CONS_LDN2_TCCP', 'DO Cons Ldg'],
  foConsDisch: ['FO_CONS_DISH_TCCP', 'FO Cons Disch'],
  doConsDisch: ['DO_CONS_DISH_TCCP', 'DO Cons Disch'],
  foConsIdle: ['FO_CONS_IDLE_TCCP', 'FO Cons Idle'],
  doConsIdle: ['DO_CONS_IDLE_TCCP', 'DO Cons Idle'],
  loadRate: ['LODE_RATE_TCCP', 'Load Rate'],
  dischRate: ['DISH_RATE_TCCP', 'Disch Rate'],
};

/**
 * Fields the TC Recap lets the user edit, editable on the worksheet too (owner rule, 9 Dec): any user, open sheet,
 * this sheet's row only, with the column the TC Recap save writes (tcEstimateDb masterPayload).
 */
const RECAP_TEXT_COLUMNS = {
  cpType: ['SEL_CP_TYPE', 'CP Type'],
  lawArbit: ['LAW_ARBITRA', 'Law / Arbitration'],
  broCommPayable: ['BRO_COMM_PAYABLE', 'Brokerage Paid By'],
  mastersName: ['MASTERS_NAME', "Master's Name"],
};
const RECAP_DECIMAL_COLUMNS = {
  windForce: ['WIND_FORCE_TCCP', 'Wind Force'],
  cpSpeed: ['CP_SPD_TCCP', 'CP Speed'],
};
const MORE_INFO_MAX = 65535;
// A Vessel pick's particulars (frontend VESSEL_PREFILL_KEYS), varchar(150) unless listed below.
const VESSEL_TEXT_COLUMNS = {
  vesselType: 'VESSEL_TYPE', flag: 'FLAG', flag1: 'FLAG_1', imoNo: 'IMO_NO', yearBuild: 'BUILT_YEAR1',
  summerDwt: 'SUMMER_DWT', dwtSummerCp: 'DWT_SUMMER_CP', summerDraft: 'SUMMER_DRAFT', loa1: 'LOA1', breadth: 'BREADTH',
  grossTonn: 'GROSS_TONN', netTonn: 'NET_TONN', tpc1: 'TPC1', grainCap: 'GRAIN_CAP1', baleCap: 'BALE_CAP1',
  cargoTankCap: 'CARGO_TANK_CAP', noOfGrades: 'NO_OF_GRADES', cargoPumpCap: 'CARGO_PUMP_CAP',
  totalSbtCap: 'TOTAL_SBT_CAP', buildYard: 'BUILD_YARD', classId: 'CLASS_ID', ownersPi: 'OWNERS_PI',
  callSign: 'CALL_SIGN', inmarsatTel: 'INMARSAT_TEL', inmarsatMail: 'INMARSAT_MAIL', keelTopMast: 'KEEL_TOP_MAST',
  waterlineTopMast: 'WTR_TOP_MAST_FB', portOfReg: 'PORT_OF_REG',
};
const VESSEL_DATE_COLUMNS = { lastSpSurvey: 'LAST_SP_SURVEY', lastDd: 'LAST_DD' };
const VESSEL_DECIMAL_COLUMNS = { bFullSpeedCp: 'B_FULL_SPEED_CP', lFullSpeedCp: 'L_FULL_SPEED_CP' };

/** The sheet columns a changed Vessel writes: its id, the business type and the particulars its pick refilled. */
function vesselWrites(vesselImoId, vessel) {
  const id = headerId(vesselImoId, 'Vessel');
  if (id == null || id === '0') throw badRequest('Select the Vessel.');
  const writes = { VESSEL_IMO_ID: id };
  const particulars = vessel && typeof vessel === 'object' ? vessel : {};
  if (particulars.businessTypeId !== undefined && String(particulars.businessTypeId).trim() !== '') {
    writes.ESTIMATE_TYPE = headerId(particulars.businessTypeId, 'Business Type');
  }
  for (const [key, column] of Object.entries(VESSEL_TEXT_COLUMNS)) {
    if (particulars[key] !== undefined) writes[column] = headerText(particulars[key], column);
  }
  for (const [key, column] of Object.entries(VESSEL_DATE_COLUMNS)) {
    if (particulars[key] !== undefined) writes[column] = headerDate(particulars[key], column, false);
  }
  for (const [key, column] of Object.entries(VESSEL_DECIMAL_COLUMNS)) {
    if (particulars[key] !== undefined) writes[column] = headerDecimal(particulars[key], column);
  }
  return writes;
}

/** A DECIMAL(18,2) figure rounded as the column stores it; empty saves NULL, as the TC Recap save does. */
function headerDecimal(value, label) {
  const text = headerScalar(value, label);
  if (text == null) return null;
  if (!isNumeric(text)) throw badRequest(`${label} must be a number.`);
  const rounded = roundToColumnScale(text, 2);
  if (rounded.replace('-', '').split('.')[0].length > 16) throw badRequest(`${label} is too large.`);
  return rounded;
}

/**
 * Header columns a worksheet save writes (updateTCCostSheetDetails F:25164-25176). Only posted keys are written,
 * so an older client keeps the stored values. Charterers, Chartering Team and Chartering PIC 1 are readonly unless
 * $_SESSION['iutype'] == 'mgmt_user' (updatecost_sheet_tc.php:231, :285, :300); for anyone else they stay as stored.
 * `sheet` goes on the sheet's master row; `allRows` on every master row of the TC (F:25172 CHARTERING_PIC,
 * F:25176 PERIODID; Legacy writes PERIODID nowhere else, so it reaches the sheet row this way too); `charterer`
 * (when written) also goes on each trip's CHARTERERS_EST; `operatorId` (Ops PIC) goes on the nomination's compare
 * row(s).
 *
 * CP Date, Laycan From / To and the voyage terms follow the Spot worksheet (any user, open sheet, this sheet's row
 * only), as the owner ruled; Bainbridge's TC worksheet shows none of them editable. Date, CP Type, Law / Arbitration,
 * Brokerage Paid By, Master's Name, Wind Force, CP Speed, More Info and the Vessel (with the particulars its pick
 * refills) follow the TC Recap, which lets the user edit them (owner rule, 9 Dec), on the same terms.
 */
export function worksheetHeaderWrites(header = {}, { mgmtUser = false } = {}) {
  const has = (key) => header[key] !== undefined;
  const sheet = {};
  const allRows = {};
  let charterer;
  let operatorId;
  if (has('delRangePort')) sheet.DEL_RANGE_PORT = headerText(header.delRangePort, 'Delivery Range / Port');
  if (has('reDelRange')) sheet.RE_DEL_RANGE = headerText(header.reDelRange, 'Redelivery Range');
  if (has('periodId')) allRows.PERIODID = headerId(header.periodId, 'Period Contract');
  if (has('cpDate')) sheet.CP_DATE1 = headerDate(header.cpDate, 'CP Date', false);
  if (has('laycanFrom')) sheet.LAYCAN_FROM = headerDate(header.laycanFrom, 'Laycan From', true);
  if (has('laycanTo')) sheet.LAYCAN_TO = headerDate(header.laycanTo, 'Laycan To', true);
  for (const [key, [column, label]] of Object.entries(VOYAGE_TERM_COLUMNS)) {
    if (has(key)) sheet[column] = headerDecimal(header[key], label);
  }
  if (has('tcDate')) sheet.TC_DATE = headerDate(header.tcDate, 'Date', false);
  for (const [key, [column, label]] of Object.entries(RECAP_TEXT_COLUMNS)) {
    if (has(key)) sheet[column] = headerText(header[key], label);
  }
  for (const [key, [column, label]] of Object.entries(RECAP_DECIMAL_COLUMNS)) {
    if (has(key)) sheet[column] = headerDecimal(header[key], label);
  }
  if (has('additInform')) {
    const text = headerScalar(header.additInform, 'More Info');
    if (text != null && text.length > MORE_INFO_MAX) throw badRequest('More Info is too long.');
    sheet.ADDIT_INFORM = text;
  }
  if (has('vesselImoId')) Object.assign(sheet, vesselWrites(header.vesselImoId, header.vessel));
  // Ops PIC (Operator) is required on the Bainbridge TC worksheet (updatecost_sheet_tc.php:337); any user sets it.
  if (has('operatorId')) {
    operatorId = headerId(header.operatorId, 'Operator');
    if (operatorId == null || operatorId === '0') throw badRequest('Select the Operator.');
  }
  if (mgmtUser) {
    if (has('charterer')) {
      charterer = headerText(header.charterer, 'Charterers');
      sheet.SEL_CHARTERER = charterer;
    }
    if (has('charteringPic1')) sheet.CHARTERING_PIC_1 = headerId(header.charteringPic1, 'Chartering PIC 1');
    if (has('charteringTeam')) allRows.CHARTERING_PIC = headerId(header.charteringTeam, 'Chartering Team');
  }
  return { sheet, allRows, charterer, ...(operatorId !== undefined ? { operatorId } : {}) };
}

/**
 * Ops PIC: Bainbridge saves the worksheet's Operator on the nomination's compare row(s) on both paths
 * (F:24804 new sheet, F:25182 update: UPDATE chartering_estimate_tc_compare SET OPERATOR WHERE COMID), as the Ops TC
 * grid's operator change does (opsTcDb dbUpdateOpsTcOperator). The id must be one the Operator list offers
 * (getUserListForOp: internal and management users).
 */
async function writeOpsPic(connection, comId, operatorId) {
  const [[user]] = await connection.query(
    `SELECT LOGINID FROM login WHERE LOGINID = ? AND USER_TYPE IN ('internal_user', 'mgmt_user') LIMIT 1`,
    [operatorId],
  );
  if (!user) throw badRequest('Operator is not an internal or management user.');
  const [result] = await connection.query(
    `UPDATE chartering_estimate_tc_compare
     SET OPERATOR = ?
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
    [operatorId, comId, MODULE_ID, COMPANY_ID],
  );
  if (!result?.affectedRows) {
    const error = new Error('Ops TC entry not found.');
    error.status = 404;
    throw error;
  }
}

/**
 * FINAL_STATUS for a worksheet save, as the Spot worksheet footer (CostSheetEstimatePage handleSubmit): Save posts
 * 0, Submit posts 1 and closes the sheet, Re-Open posts 0 with `reopen: true`. No status saves 0, as before.
 * `existing` is the sheet row read under a row lock in the save transaction. A closed sheet takes only an explicit
 * Re-Open, so a Save from a tab opened before the Submit cannot reopen it and overwrite the submitted figures; a
 * Re-Open of a sheet that is already open is refused for the same reason.
 */
export function resolveWorksheetStatus(posted, existing, reopen) {
  let status = 0;
  if (posted != null && posted !== '') {
    if (![0, 1, '0', '1'].includes(posted)) throw badRequest('Worksheet status must be 0 (Save) or 1 (Submit).');
    status = Number(posted);
  }
  if (reopen != null && typeof reopen !== 'boolean') throw badRequest('Re-open must be true or false.');
  const closed = Boolean(existing) && Number(existing.FINAL_STATUS) === 1;
  if (reopen) {
    if (status !== 0) throw badRequest('Re-open saves the worksheet with status 0 (Save).');
    if (!closed) throw badRequest('This TC Worksheet sheet is already open. Reload it before saving.');
    return 0;
  }
  if (closed && status === 1) throw badRequest('This TC Worksheet sheet is already closed.');
  if (closed) throw badRequest('This TC Worksheet sheet is closed. Re-open it first.');
  return status;
}

const isPlainObject = (value) => value != null && typeof value === 'object' && !Array.isArray(value);
const isScalar = (value) => value == null || typeof value === 'string' || typeof value === 'number';
// Strict mode rejects anything else in the DECIMAL / INT columns these rows are written to.
const isNumeric = (value) => value == null || value === ''
  || (typeof value === 'number' && Number.isFinite(value))
  || (typeof value === 'string' && /^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(value));
// Empty, the 1970 placeholder, or a date toDbDate can read (dd-mm-yyyy [HH:MM] or ISO).
const isParseableDate = (value) => !String(value ?? '').trim()
  || canonicalTcDateTime(value) !== ''
  || /^\s*(0?1-0?1-1970|1970-01-01)\b/.test(String(value));
// Column scale of each figure: slave8 HIRE_DAYS (12,5), HIRE_RATE (12,2), HIRE_AMT (18,2); slave3 OFF_DAYS (12,4),
// HIRE_RATE (12,2), OFF_HIRE (12,2); slave5 QTY (12,3), PRICE (12,2), AMOUNT (12,2).
const EXTENSION_ROW_FIELDS = {
  hirePeriods: { dates: ['delDate', 'reDelDate'], numbers: ['days', 'hireRate', 'amount', 'randomId'], scales: { days: 5, hireRate: 2, amount: 2 } },
  offHires: { dates: ['from', 'to'], numbers: ['days', 'hireRate', 'amount'], scales: { days: 4, hireRate: 2, amount: 2 } },
};
const BUNKER_SCALES = { qty: 3, price: 2, amount: 2 };

const roundFields = (row, scales) => {
  const next = { ...row };
  for (const [field, scale] of Object.entries(scales)) {
    if (row[field] != null && String(row[field]).trim() !== '') next[field] = roundToColumnScale(row[field], scale);
  }
  return next;
};

/**
 * An extension row as the save stores it: one date format, figures rounded to their column scale, the off-hire
 * reason trimmed. The JSON is written from the same row, so the reload (splitTcPeriodExtensions) matches it up.
 */
function storedExtensionRow(row, key) {
  const fields = EXTENSION_ROW_FIELDS[key];
  const next = roundFields(row, fields.scales);
  for (const field of fields.dates) next[field] = canonicalTcDateTime(row[field]);
  if (key === 'offHires') {
    next.reason = String(row.reason ?? '').trim();
    if (Array.isArray(row.bunkers)) next.bunkers = row.bunkers.map((bunker) => roundFields(bunker, BUNKER_SCALES));
  }
  return next;
}

/**
 * Add Period (Extension) blocks posted on the worksheet's first trip, in the shape the TC Recap save sends
 * (TcFixtureFormPage extensionPeriodsForSave): [{ terms: {...}, hirePeriods: [...], offHires: [{ ..., bunkers }] }].
 * Returns undefined when the trip has no `tcPeriodExtensions` key (the stored ones are kept); a malformed list is
 * refused with 400. Blank rows are dropped as on the TC Recap save (normalizeTcPeriodExtensions).
 */
export function postedTcPeriodExtensions(trip = {}) {
  const list = trip?.tcPeriodExtensions;
  if (list === undefined) return undefined;
  const fail = (where) => { throw badRequest(`Add Period (Extension) ${where} is not valid.`); };
  if (!Array.isArray(list)) fail('list');
  list.forEach((period, index) => {
    const at = `${index + 1}`;
    if (!isPlainObject(period)) fail(at);
    if (period.terms != null && (!isPlainObject(period.terms) || !Object.values(period.terms).every(isScalar))) {
      fail(`${at} terms`);
    }
    for (const [key, fields] of Object.entries(EXTENSION_ROW_FIELDS)) {
      const rows = period[key];
      if (rows == null) continue;
      if (!Array.isArray(rows)) fail(`${at} ${key}`);
      rows.forEach((row, rowIndex) => {
        const where = `${at} ${key} row ${rowIndex + 1}`;
        if (!isPlainObject(row)) fail(where);
        for (const field of fields.dates) {
          if (!isScalar(row[field])) fail(`${where} ${field}`);
          if (!isParseableDate(row[field])) {
            throw badRequest(`Add Period (Extension) ${where}: "${String(row[field]).trim()}" is not a valid date.`);
          }
        }
        if (!fields.numbers.every((f) => isNumeric(row[f]))) fail(where);
        if (key !== 'offHires' || row.bunkers == null) return;
        if (!Array.isArray(row.bunkers)) fail(`${where} bunkers`);
        for (const bunker of row.bunkers) {
          if (!isPlainObject(bunker) || !['bunkerId', 'qty', 'price', 'amount'].every((f) => isNumeric(bunker[f]))) {
            fail(`${where} bunkers`);
          }
        }
      });
    }
  });
  // The JSON and the rows are written from the same stored form, so the reload matches them up.
  return normalizeTcPeriodExtensions(list.map((period) => ({
    ...period,
    hirePeriods: (period.hirePeriods || []).map((row) => storedExtensionRow(row, 'hirePeriods')),
    offHires: (period.offHires || []).map((row) => storedExtensionRow(row, 'offHires')),
  })));
}

/** Columns Legacy writes on every master row of the TC (WHERE COMID), kept to this module and company. */
async function writeAllTcMasterRows(connection, comId, fields) {
  const cols = Object.keys(fields);
  if (!cols.length) return;
  await connection.query(
    `UPDATE chartering_estimate_tc_master
     SET ${cols.map((col) => `${col} = ?`).join(', ')}
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
    [...Object.values(fields), comId, MODULE_ID, COMPANY_ID],
  );
}

/**
 * The worksheet's name row (cost_sheettc_name_master). A sheet ID that is not this nomination's worksheet
 * is refused, so a load or save can never create or edit a version for a sheet that doesn't exist.
 */
async function requireSheetName(db, comId, costSheetId) {
  const [[row]] = await db.query(
    `SELECT COST_SHEETID, SHEET_NAME
     FROM cost_sheettc_name_master
     WHERE COST_SHEETID = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [costSheetId, comId, MODULE_ID, COMPANY_ID],
  );
  if (!row) {
    const error = new Error('TC cost sheet not found for this nomination.');
    error.status = 404;
    throw error;
  }
  return row.SHEET_NAME || '';
}

async function loadOperator(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT OPERATOR FROM chartering_estimate_tc_compare
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  ).catch(() => [[null]]);
  return row?.OPERATOR != null ? String(row.OPERATOR) : '';
}

/**
 * The sheet's Date. A sheet row keeps the 1970 placeholder TC_DATE it was created with and no screen sets it, so an
 * empty one shows the original TC row's Date (compare.TCOUTID, the row the TC Recap saves). Display only: the
 * worksheet Date is read-only and the save never writes TC_DATE.
 */
export async function loadSheetTcDate(pool, master, comId) {
  const own = formatDateDMY(master.TC_DATE);
  if (own || master.SHEET_NO == null) return own;
  const [[row]] = await pool.query(
    `SELECT m.TC_DATE FROM chartering_estimate_tc_compare c
     JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
     WHERE c.COMID = ? AND c.MODULEID = ? AND c.MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  ).catch(() => [[null]]);
  return formatDateDMY(row?.TC_DATE);
}

async function loadChartererName(pool, code) {
  if (!code) return '';
  const [[row]] = await pool.query(
    `SELECT NAME FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [code],
  ).catch(() => [[null]]);
  return row?.NAME || '';
}

async function loadCpTypeName(pool, id) {
  if (!id) return '';
  const [[row]] = await pool.query(
    `SELECT CONTRACT_TYPE FROM contract_type_master WHERE CONTRACTTYPEID = ? LIMIT 1`,
    [id],
  ).catch(() => [[null]]);
  return row?.CONTRACT_TYPE || '';
}

async function loadTripExtras(pool, slave1Id) {
  const empty = {
    otherIncome: [],
    otherExpenses: [],
    offHires: [],
    deliveryBunkers: [],
    redeliveryBunkers: [],
    hirePeriods: [],
  };
  if (!slave1Id) return empty;

  const [incomeRows] = await pool.query(
    `SELECT DESCRIPTION, OTHER_AMT, OTHER_EXP_VENDOR FROM chartering_estimate_tc_slave2
     WHERE TC_SLAVE1ID = ? AND STATUS = 1`,
    [slave1Id],
  ).catch(() => [[]]);
  const [expenseRows] = await pool.query(
    `SELECT EXPENSETYPEID, DESCRIPTION, CHK_ADDTTL, OTHER_AMT, OTHER_EXP_VENDOR FROM chartering_estimate_tc_slave2
     WHERE TC_SLAVE1ID = ? AND STATUS = 2`,
    [slave1Id],
  ).catch(() => [[]]);
  const [offHireRows] = await pool.query(
    `SELECT OFF_REASON, OFF_FROM, OFF_TO, OFF_DAYS, HIRE_RATE, OFF_HIRE
     FROM chartering_estimate_tc_slave3 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE3ID`,
    [slave1Id],
  ).catch(() => [[]]);
  const [bunkerRows] = await pool.query(
    `SELECT BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY
     FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ?`,
    [slave1Id],
  ).catch(() => [[]]);

  let hirePeriods = [];
  try {
    const [periodRows] = await pool.query(
      `SELECT DEL_DATE, RE_DEL_DATE, HIRE_DAYS, HIRE_RATE, HIRE_AMT, RANDOMID
       FROM chartering_estimate_tc_slave8 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE8ID`,
      [slave1Id],
    );
    hirePeriods = periodRows.map((r) => ({
      delDate: formatDateTimeDMY(r.DEL_DATE),
      reDelDate: formatDateTimeDMY(r.RE_DEL_DATE),
      days: r.HIRE_DAYS != null ? String(r.HIRE_DAYS) : '',
      hireRate: r.HIRE_RATE != null ? String(r.HIRE_RATE) : '',
      amount: r.HIRE_AMT != null ? String(r.HIRE_AMT) : '',
      randomId: r.RANDOMID != null ? String(r.RANDOMID) : '',
    }));
  } catch {
    hirePeriods = [];
  }

  // Revenue off-hire bunkers (slave5 OFF<n>, written by the fixture page) ride on their off-hire row, as on
  // the estimate calc, so the worksheet's Less Off Hire includes them and a save writes them back (TCO-36).
  const offHireBunkerByIndex = groupOffHireBunkers(bunkerRows);

  return {
    otherIncome: incomeRows.map((r) => ({
      description: r.DESCRIPTION ?? '',
      amount: r.OTHER_AMT != null ? String(r.OTHER_AMT) : '',
      vendor: vendorCode(r.OTHER_EXP_VENDOR),
    })),
    otherExpenses: expenseRows.map((r) => ({
      expenseTypeId: r.EXPENSETYPEID != null ? String(r.EXPENSETYPEID) : '',
      description: r.DESCRIPTION ?? '',
      addToTotal: Number(r.CHK_ADDTTL || 0) === 1,
      amount: r.OTHER_AMT != null ? String(r.OTHER_AMT) : '',
      vendor: vendorCode(r.OTHER_EXP_VENDOR),
    })),
    offHires: offHireRows.map((r, index) => ({
      reason: r.OFF_REASON ?? '',
      from: formatDateTimeDMY(r.OFF_FROM) || formatDateDMY(r.OFF_FROM),
      to: formatDateTimeDMY(r.OFF_TO) || formatDateDMY(r.OFF_TO),
      days: r.OFF_DAYS != null ? String(r.OFF_DAYS) : '',
      hireRate: r.HIRE_RATE != null ? String(r.HIRE_RATE) : '',
      amount: r.OFF_HIRE != null ? String(r.OFF_HIRE) : '',
      bunkers: offHireBunkerByIndex.get(index) || [],
    })).filter((row) => !isBlankOffHireRow(row)),
    deliveryBunkers: bunkerRows.filter((r) => bunkerIdentity(r) === 'DEL').map(mapBunkerRow),
    redeliveryBunkers: bunkerRows.filter((r) => bunkerIdentity(r) === 'REDEL').map(mapBunkerRow),
    hirePeriods,
  };
}

async function loadTrips(pool, master) {
  const [rows] = await pool.query(
    `SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? ORDER BY TC_SLAVE1ID ASC`,
    [master.TCOUTID],
  );
  const trips = [];
  for (const [index, row] of rows.entries()) {
    const calc = mapCalcRow(row);
    const extras = await loadTripExtras(pool, row.TC_SLAVE1ID);
    const itineraryFields = await loadTcItinerary(pool, row.TC_SLAVE1ID);
    if (!extras.hirePeriods.length && (calc.delDate || calc.reDelDate || calc.dailyGrossHire)) {
      // Legacy seeds DAILY_GROSS_HIRE_EST × EXCHANGE_RATE (cost_sheet_tc.php:368) because it has no
      // X-RATE step; here the row stays in hire currency and calcTcTotals applies X-RATE (PR #32).
      const hireRate = master.HIRE_FIX_PER != null && String(master.HIRE_FIX_PER).trim() !== ''
        ? String(master.HIRE_FIX_PER)
        : String(calc.dailyGrossHire || '');
      extras.hirePeriods = [{
        delDate: calc.delDate || '',
        reDelDate: calc.reDelDate || '',
        days: calc.tcDays || '',
        hireRate,
        amount: '',
        randomId: row.RANDOMID != null ? String(row.RANDOMID) : randomId(),
      }];
    }
    // Add Period (Extension) rows ride on the first trip after its own rows, as the TC Recap saves them.
    const split = index === 0
      ? splitTcPeriodExtensions(extras, master[TC_PERIOD_EXT_COLUMN])
      : { hirePeriods: extras.hirePeriods, offHires: extras.offHires, tcPeriodExtensions: [] };
    trips.push({
      ...calc,
      randomId: row.RANDOMID != null ? String(row.RANDOMID) : '',
      ...extras,
      ...itineraryFields,
      hirePeriods: split.hirePeriods,
      offHires: split.offHires,
      tcPeriodExtensions: split.tcPeriodExtensions,
      // TC-In section rides on the first trip (cost_sheet_tc.php TC In block, :947-1013).
      ...(index === 0 ? { tcInExpenses: await dbLoadTcInExpenses(pool, master, row) } : {}),
    });
  }
  return trips;
}

async function mapHeader(pool, master, comId) {
  let vesselName = '';
  if (master.VESSEL_IMO_ID) {
    const [[vessel]] = await pool.query(
      `SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1`,
      [master.VESSEL_IMO_ID],
    ).catch(() => [[null]]);
    vesselName = vessel?.VESSEL_NAME || '';
  }
  const [chartererName, cpTypeName, operatorId, tcDate] = await Promise.all([
    loadChartererName(pool, master.SEL_CHARTERER),
    loadCpTypeName(pool, master.SEL_CP_TYPE),
    loadOperator(pool, comId),
    loadSheetTcDate(pool, master, comId),
  ]);
  return {
    tcOutId: master.TCOUTID,
    comId: master.COMID != null ? String(master.COMID) : String(comId),
    vesselImoId: master.VESSEL_IMO_ID != null ? String(master.VESSEL_IMO_ID) : '',
    vesselName,
    vesselType: master.VESSEL_TYPE ?? '',
    flag: master.FLAG ?? '',
    tcDate,
    tcNo: master.TC_NO ?? '',
    cpDate: formatDateDMY(master.CP_DATE1),
    cpType: master.SEL_CP_TYPE != null ? String(master.SEL_CP_TYPE) : '',
    cpTypeName,
    charterer: master.SEL_CHARTERER != null ? String(master.SEL_CHARTERER) : '',
    chartererName,
    tripTc: master.TRIP_TC != null ? String(master.TRIP_TC) : '',
    period: master.PERIOD != null ? String(master.PERIOD) : '',
    noOfTrip: master.NO_OF_TRIP != null ? String(master.NO_OF_TRIP) : '',
    periodId: master.PERIODID != null ? String(master.PERIODID) : '',
    totalDays: master.TOTAL_DAYS != null ? String(master.TOTAL_DAYS) : '',
    totalEarning: master.TOTAL_EARNING != null ? String(master.TOTAL_EARNING) : '',
    finalStatus: master.FINAL_STATUS != null ? Number(master.FINAL_STATUS) : 0,
    operatorId,
    hireFixPer: master.HIRE_FIX_PER != null ? String(master.HIRE_FIX_PER) : '',
    addComm: master.ADD_COMM != null ? String(master.ADD_COMM) : '',
    brokerComm: master.BROKER_COMM != null ? String(master.BROKER_COMM) : '',
    exchangeRate: master.EXCHANGE_RATE != null ? String(master.EXCHANGE_RATE) : '1',
    cveMonth: master.CVE_MONTH != null ? String(master.CVE_MONTH) : '',
    contractType: normalizeContractType(master.CONTRACT_TYPE),
  };
}

/** `forUpdate` locks the row until the save transaction ends, so its FINAL_STATUS cannot change under the save. */
async function findSheetMaster(pool, comId, costSheetId, { forUpdate = false } = {}) {
  const [[row]] = await pool.query(
    `SELECT * FROM chartering_estimate_tc_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND SHEET_NO = ?
     ORDER BY TCOUTID DESC
     LIMIT 1${forUpdate ? '\n     FOR UPDATE' : ''}`,
    [comId, MODULE_ID, COMPANY_ID, costSheetId],
  );
  return row || null;
}

async function findLatestMaster(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT * FROM chartering_estimate_tc_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     ORDER BY TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  return row || null;
}

/** GET cost sheet — mode create | edit | closed. */
export async function dbGetTcCostSheet(comId, costSheetId) {
  if (!comId || !costSheetId) {
    const error = new Error('COMID and cost sheet id are required.');
    error.status = 400;
    throw error;
  }
  const pool = getPool();
  const sheetName = await requireSheetName(pool, comId, costSheetId);
  const sheetMaster = await findSheetMaster(pool, comId, costSheetId);

  let mode = 'create';
  let master = null;
  if (sheetMaster) {
    mode = Number(sheetMaster.FINAL_STATUS) === 1 ? 'closed' : 'edit';
    master = sheetMaster;
  } else {
    master = await findLatestMaster(pool, comId);
    if (!master) {
      const error = new Error('TC estimate not found for this nomination.');
      error.status = 404;
      throw error;
    }
  }

  const header = await mapHeader(pool, master, comId);
  const trips = await loadTrips(pool, master);

  let periodContracts = [];
  try {
    const [rows] = await pool.query(
      `SELECT PERIODID AS id, PERIOD_NAME AS name
       FROM period_contract_master
       WHERE MODULEID = ? AND MCOMPANYID = ? AND STATUS = 1
       ORDER BY PERIOD_NAME`,
      [MODULE_ID, COMPANY_ID],
    );
    periodContracts = rows.map((r) => ({ id: String(r.id), name: r.name }));
  } catch {
    periodContracts = [];
  }

  let bunkers = [];
  try {
    const [rows] = await pool.query(
      `SELECT BUNKERGRADEID AS id, NAME AS name FROM bunker_grade_master
       WHERE MODULEID = ? AND MCOMPANYID = ? ORDER BY NAME`,
      [MODULE_ID, COMPANY_ID],
    );
    bunkers = rows.map((r) => ({ id: String(r.id), name: r.name }));
  } catch {
    bunkers = [];
  }

  let expenseTypes = [];
  try {
    const [rows] = await pool.query(
      `SELECT EXPENSETYPEID AS id, EXPENSE_TYPE AS name FROM expense_type_master
       WHERE MODULEID = ? AND MCOMPANYID = ? ORDER BY EXPENSE_TYPE`,
      [MODULE_ID, COMPANY_ID],
    );
    expenseTypes = rows.map((r) => ({ id: String(r.id), name: r.name }));
  } catch {
    expenseTypes = [];
  }

  return {
    mode,
    sheetName,
    costSheetId: String(costSheetId),
    comId: String(comId),
    sourceTcOutId: mode === 'create' ? master.TCOUTID : null,
    tcOutId: mode === 'create' ? null : master.TCOUTID,
    header,
    trips: trips.length
      ? trips
      : [{ ...emptyTrip(header), tcInExpenses: await dbLoadTcInExpenses(pool, master, null) }],
    lookups: { periodContracts, bunkers, expenseTypes },
    // Both Legacy pages lock: cost_sheet_tc.php:826-842/:1512-1532 and updatecost_sheet_tc.php:836/:1636.
    vendorLocks: await loadVendorLocks(pool, comId),
  };
}

function emptyTrip(header = {}) {
  return {
    slave1Id: '',
    randomId: randomId(),
    delDate: '',
    reDelDate: '',
    tcDays: '',
    utilisationDays: '',
    dailyGrossHire: header.hireFixPer || '',
    exchangeCurrency: 'USD',
    exchangeRate: header.exchangeRate || '1',
    addCommPct: header.addComm || '',
    addCommAmt: '',
    brokerCommPct: header.brokerComm || '',
    brokerCommAmt: '',
    nettHire: '',
    nettRev: '',
    lessOffHire: '',
    cve: '',
    cveMonth: header.cveMonth || '',
    otherIncome: [],
    otherIncomeTotal: '',
    totalRev: '',
    totalExp: '',
    voyageEarn: '',
    profitPerDay: '',
    ballastBonus: '',
    bunkerDiffAmt: '',
    hirePeriods: [{ delDate: '', reDelDate: '', days: '', hireRate: '', amount: '', randomId: randomId() }],
    deliveryBunkers: [{ bunkerId: '', qty: '', price: '', amount: '', bunkerDate: '' }],
    redeliveryBunkers: [{ bunkerId: '', qty: '', price: '', amount: '', bunkerDate: '' }],
    offHires: [],
    otherExpenses: [],
  };
}

export async function replaceTripChildren(connection, slave1Id, trip = {}) {
  await connection.query('DELETE FROM chartering_estimate_tc_slave2 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  await connection.query('DELETE FROM chartering_estimate_tc_slave3 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  await connection.query('DELETE FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  // The hire period table is optional on old schemas; any other failure must roll the save back.
  await connection.query('DELETE FROM chartering_estimate_tc_slave8 WHERE TC_SLAVE1ID = ?', [slave1Id])
    .catch((error) => { if (!isMissingTable(error)) throw error; });

  // Replace only what the save sent: legs and expenses are independent.
  const itineraryParts = {
    legs: Object.hasOwn(trip, 'itinerary'),
    expenses: Object.hasOwn(trip, 'itineraryExpenses'),
  };
  if (itineraryParts.legs || itineraryParts.expenses) {
    await deleteTcItineraryRows(connection, slave1Id, itineraryParts);
    await insertTcItineraryRows(connection, slave1Id, trip, itineraryParts);
  }

  // Other income / expense rows carry their vendor (selOthIncVendor / selOthExpVendor, F:24936-24958).
  for (const row of trip.otherIncome || []) {
    if (!row.amount && !row.description) continue;
    await connection.query(
      `INSERT INTO chartering_estimate_tc_slave2
       (TC_SLAVE1ID, DESCRIPTION, OTHER_AMT, OTHER_EXP_VENDOR, STATUS) VALUES (?, ?, ?, ?, 1)`,
      [slave1Id, nullIfEmpty(row.description), nullIfEmpty(row.amount), nullIfEmpty(row.vendor)],
    );
  }
  for (const row of trip.otherExpenses || []) {
    if (!row.amount && !row.description && !row.expenseTypeId) continue;
    await connection.query(
      `INSERT INTO chartering_estimate_tc_slave2
       (TC_SLAVE1ID, EXPENSETYPEID, DESCRIPTION, CHK_ADDTTL, OTHER_AMT, OTHER_EXP_VENDOR, STATUS)
       VALUES (?, ?, ?, ?, ?, ?, 2)`,
      [
        slave1Id,
        nullIfEmpty(row.expenseTypeId),
        nullIfEmpty(row.description),
        row.addToTotal ? 1 : 0,
        nullIfEmpty(row.amount),
        nullIfEmpty(row.vendor),
      ],
    );
  }
  // Extension rows (first trip only) are written after the trip's own rows; the master JSON records them.
  const extensions = trip.tcPeriodExtensions || [];
  const savedOffHires = [...(trip.offHires || []), ...extensions.flatMap((p) => p.offHires || [])]
    .filter((row) => !isBlankOffHireRow(row));
  for (const row of savedOffHires) {
    await connection.query(
      `INSERT INTO chartering_estimate_tc_slave3
       (TC_SLAVE1ID, OFF_REASON, OFF_FROM, OFF_TO, OFF_DAYS, HIRE_RATE, OFF_HIRE)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        slave1Id,
        nullIfEmpty(row.reason),
        toDbDate(row.from, true),
        toDbDate(row.to, true),
        nullIfEmpty(row.days),
        nullIfEmpty(row.hireRate),
        nullIfEmpty(row.amount),
      ],
    );
  }

  const bunkers = [
    ...(trip.deliveryBunkers || []).map((r) => ({ ...r, identity: 'DEL' })),
    ...(trip.redeliveryBunkers || []).map((r) => ({ ...r, identity: 'REDEL' })),
    ...offHireBunkerInserts(savedOffHires),
  ];
  for (const row of bunkers) {
    if (!row.bunkerId && !row.qty) continue;
    const amount = row.amount != null && row.amount !== ''
      ? row.amount
      : String((Number(row.qty) || 0) * (Number(row.price) || 0));
    await connection.query(
      `INSERT INTO chartering_estimate_tc_slave5
       (TC_SLAVE1ID, BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        slave1Id,
        nullIfEmpty(row.bunkerId),
        nullIfEmpty(amount),
        toDbDate(row.bunkerDate),
        nullIfEmpty(row.qty),
        nullIfEmpty(row.price),
        row.identity,
      ],
    );
  }

  for (const row of [...(trip.hirePeriods || []), ...extensions.flatMap((p) => p.hirePeriods || [])]) {
    if (!row.delDate && !row.reDelDate && !row.hireRate && !row.days) continue;
    try {
      await connection.query(
        `INSERT INTO chartering_estimate_tc_slave8
         (TC_SLAVE1ID, DEL_DATE, RE_DEL_DATE, HIRE_DAYS, HIRE_RATE, HIRE_AMT, RANDOMID)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          slave1Id,
          toDbDate(row.delDate, true),
          toDbDate(row.reDelDate, true),
          nullIfEmpty(row.days),
          nullIfEmpty(row.hireRate),
          nullIfEmpty(row.amount),
          nullIfEmpty(row.randomId) || randomId(),
        ],
      );
    } catch (error) {
      // A rejected period (e.g. a non-numeric rate under strict mode) fails the save instead of committing
      // the sheet with the remaining periods dropped.
      if (isMissingTable(error)) break;
      throw error;
    }
  }
}

function isMissingTable(error) {
  return error?.code === 'ER_NO_SUCH_TABLE';
}

/**
 * slave1 columns of one worksheet trip. Legacy insert/updateTCCostSheetDetails (F:24891, F:25263) write the
 * charterer-side vendors and NET_HIRE_AMT with the estimate columns. Trip 1's TC In scalars come from
 * resolveCostSheetTcIn.
 */
export function tripSlave1Fields(trip, header = {}) {
  const firstHire = (trip.hirePeriods || [])[0] || {};
  return {
    NET_HIRE_AMT: nullIfEmpty(trip.nettHireInvoice),
    ADD_COMM_VENDOR: nullIfEmpty(trip.addCommVendor),
    BROKER_COMM_VENDOR: nullIfEmpty(trip.brokerCommVendor),
    TTL_REV_VENDOR: nullIfEmpty(trip.ttlRevVendor),
    TRIP_TC_EST: nullIfEmpty(header.tripTc),
    PERIOD_TC_EST: nullIfEmpty(header.period),
    NO_OF_TRIP_EST: nullIfEmpty(header.noOfTrip),
    DEL_DATE_EST: toDbDate(firstHire.delDate || trip.delDate, true),
    REDEL_DATE_EST: toDbDate(firstHire.reDelDate || trip.reDelDate, true),
    TC_DAYS_EST: nullIfEmpty(firstHire.days || trip.tcDays),
    UTILISATION_DAY_EST: nullIfEmpty(trip.utilisationDays),
    DAILY_GROSS_HIRE_EST: nullIfEmpty(trip.dailyGrossHire),
    EXCHANGE_CURRENCY: nullIfEmpty(trip.exchangeCurrency) || 'USD',
    EXCHANGE_RATE: nullIfEmpty(trip.exchangeRate) || '1',
    ADD_COMM_EST: nullIfEmpty(trip.addCommPct),
    ADD_COMM_CAL_EST: nullIfEmpty(trip.addCommAmt),
    BROKER_COMM_EST: nullIfEmpty(trip.brokerCommPct),
    BROKER_COMM_CAL_EST: nullIfEmpty(trip.brokerCommAmt),
    NETT_HIRE_EST: nullIfEmpty(trip.nettHire),
    NETT_REV_EST: nullIfEmpty(trip.nettRev),
    LESS_OFF_HIRE_EST: nullIfEmpty(trip.lessOffHire),
    CVE_EST: nullIfEmpty(trip.cve),
    CVE_MONTH: nullIfEmpty(trip.cveMonth),
    OTHER_INCOME_EST: nullIfEmpty(trip.otherIncomeTotal || sumAmounts(trip.otherIncome)),
    TOTAL_REV_EST: nullIfEmpty(trip.totalRev),
    TOTAL_EXP_EST: nullIfEmpty(trip.totalExp),
    VOYAGE_EARN_EST: nullIfEmpty(trip.voyageEarn),
    PROFIT_PER_DAY_EST: nullIfEmpty(trip.profitPerDay),
    BUNKER_DIFF_AMT: nullIfEmpty(trip.bunkerDiffAmt),
    BALLAST_BONUS_AMT: nullIfEmpty(trip.ballastBonus),
    RANDOMID: nullIfEmpty(trip.randomId) || randomId(),
  };
}

function sumAmounts(rows = []) {
  const total = (rows || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  return total ? total.toFixed(2) : '';
}

/** `newTripFields` go only on a trip row this save inserts. */
async function upsertTrip(connection, tcOutId, trip, header, extraFields = {}, newTripFields = {}) {
  let fields = { ...tripSlave1Fields(trip, header), ...extraFields };
  let slave1Id = trip.slave1Id ? Number(trip.slave1Id) : null;

  if (slave1Id) {
    const [[existing]] = await connection.query(
      `SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1
       WHERE TC_SLAVE1ID = ? AND TCOUTID = ? LIMIT 1`,
      [slave1Id, tcOutId],
    );
    if (!existing) slave1Id = null;
  }
  if (!slave1Id) fields = { ...fields, ...newTripFields };

  async function write(fieldMap) {
    const cols = Object.keys(fieldMap);
    try {
      if (!slave1Id) {
        const [result] = await connection.query(
          `INSERT INTO chartering_tc_estimate_slave1
           (TCOUTID, UPDATE_ON_DATE, ${cols.join(', ')})
           VALUES (?, NOW(), ${cols.map(() => '?').join(', ')})`,
          [tcOutId, ...Object.values(fieldMap)],
        );
        slave1Id = result.insertId;
      } else {
        const sets = cols.map((col) => `${col} = ?`).join(', ');
        await connection.query(
          `UPDATE chartering_tc_estimate_slave1
           SET ${sets}, UPDATE_ON_DATE = NOW()
           WHERE TC_SLAVE1ID = ? AND TCOUTID = ?`,
          [...Object.values(fieldMap), slave1Id, tcOutId],
        );
      }
    } catch (error) {
      const msg = String(error?.message || '');
      const unknown = msg.match(/Unknown column '([^']+)'/i);
      if (unknown && fieldMap[unknown[1]] !== undefined) {
        const next = { ...fieldMap };
        delete next[unknown[1]];
        return write(next);
      }
      throw error;
    }
  }

  await write(fields);
  await replaceTripChildren(connection, slave1Id, trip);
  return slave1Id;
}

/**
 * updatecost_sheet_tc.php:836-842 and :1636-1653: the hire income vendor locks once the latest TC hire invoice
 * has approvers, and the final hire-age vendor once the latest hire statement has (cost_sheet_tc.php locks the same
 * way on a new sheet). PHP `!= NULL` is loose, so only NULL or an empty APPROVERS leaves the picker open.
 */
async function loadVendorLocks(conn, comId) {
  const latestHasApprovers = async (table) => {
    try {
      const [[row]] = await conn.query(
        `SELECT APPROVERS FROM ${table} WHERE COMID = ? ORDER BY INVOICEID DESC LIMIT 1`,
        [comId],
      );
      // PHP `$row['APPROVERS'] != NULL`: only NULL or '' leaves the picker open.
      return row?.APPROVERS != null && String(row.APPROVERS) !== '';
    } catch {
      // Unknown approval state: keep the stored vendor rather than let it change.
      return true;
    }
  };
  return {
    hireIncome: await latestHasApprovers('invoice_tchire_master'),
    finalHireage: await latestHasApprovers('invoice_hiretc_master'),
  };
}

/**
 * A locked picker posts its stored value in Legacy; the server keeps the stored vendor whatever is posted.
 * The stored row is the posted trip's, or for the page's trip (the first) the sheet's first trip when the
 * posted id is missing or stale, so a bad id cannot slip past the lock.
 */
async function keepLockedVendors(connection, trip, locks, tcOutId, isFirstTrip) {
  if (!trip || (!locks.hireIncome && !locks.finalHireage)) return trip;
  const [[byId]] = trip.slave1Id
    ? await connection.query(
      `SELECT TTL_REV_VENDOR, TC_FINAL_HIERAGE_VENDOR FROM chartering_tc_estimate_slave1
       WHERE TC_SLAVE1ID = ? AND TCOUTID = ? LIMIT 1`,
      [trip.slave1Id, tcOutId],
    )
    : [[null]];
  const [[first]] = !byId && isFirstTrip
    ? await connection.query(
      `SELECT TTL_REV_VENDOR, TC_FINAL_HIERAGE_VENDOR FROM chartering_tc_estimate_slave1
       WHERE TCOUTID = ? ORDER BY TC_SLAVE1ID ASC LIMIT 1`,
      [tcOutId],
    )
    : [[null]];
  const prior = byId || first;
  if (!prior) return trip;
  const next = { ...trip };
  if (locks.hireIncome) next.ttlRevVendor = vendorCode(prior.TTL_REV_VENDOR);
  if (locks.finalHireage) {
    next.tcFinalVendor = vendorCode(prior.TC_FINAL_HIERAGE_VENDOR);
    // Applied after resolveCostSheetTcIn, whose recap fallback would otherwise fill a locked blank vendor.
    next.lockedFinalVendor = next.tcFinalVendor;
    if (next.tcInExpenses) next.tcInExpenses = { ...next.tcInExpenses, finalVendor: next.tcFinalVendor };
  }
  return next;
}

/**
 * Upsert sheet trips; the first carries the TC-In section, saved as dbSaveTcCalculation saves it
 * (contract type, slave1 TC_* columns, TC In child rows, Hire Recap JSON).
 */
async function saveTrips(connection, tcOutId, trips, header, contractType, newTripFields = {}) {
  const ids = [];
  for (const [index, trip] of trips.entries()) {
    if (index > 0) {
      ids.push(await upsertTrip(connection, tcOutId, trip, header, {}, newTripFields));
      continue;
    }
    const tcIn = await resolveCostSheetTcIn(connection, {
      tcOutId,
      priorSlave1Id: trip.slave1Id || null,
      contractType,
      hasTcInKey: Object.prototype.hasOwnProperty.call(trip, 'tcInExpenses'),
      tcInExpenses: trip.tcInExpenses,
      calc: trip,
    });
    if (trip.lockedFinalVendor !== undefined && tcIn.contractType === 'tcinout') {
      tcIn.fields.TC_FINAL_HIERAGE_VENDOR = nullIfEmpty(trip.lockedFinalVendor);
      if (tcIn.activeTcInExpenses) {
        tcIn.activeTcInExpenses = { ...tcIn.activeTcInExpenses, finalVendor: trip.lockedFinalVendor };
      }
    }
    const slave1Id = await upsertTrip(connection, tcOutId, trip, header, tcIn.fields, newTripFields);
    await persistCostSheetTcIn(connection, tcOutId, slave1Id, tcIn);
    ids.push(slave1Id);
  }
  return ids;
}

async function cloneMasterRow(connection, source, overrides = {}) {
  const skip = new Set(['TCOUTID']);
  const payload = {};
  for (const [key, value] of Object.entries(source)) {
    if (skip.has(key)) continue;
    payload[key] = value;
  }
  Object.assign(payload, overrides);
  const cols = Object.keys(payload);
  const [result] = await connection.query(
    `INSERT INTO chartering_estimate_tc_master (${cols.join(', ')})
     VALUES (${cols.map(() => '?').join(', ')})`,
    Object.values(payload),
  );
  return result.insertId;
}

/**
 * The posted trips must be the sheet's own (the trip-ID guard of #98, for the save). The first is the sheet's lowest
 * stored trip, which carries the TC-In section and the Add Period (Extension) rows; the others are stored trips of
 * the sheet, each once, or new trips without an id. On a new sheet the stored trips are the cloned estimate's.
 */
async function requireSheetTripIds(connection, tcOutId, trips) {
  if (!trips.length) return;
  const [rows] = await connection.query(
    `SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1
     WHERE TCOUTID = ?
     ORDER BY TC_SLAVE1ID ASC
     FOR UPDATE`,
    [tcOutId],
  );
  const stored = rows.map((row) => String(row.TC_SLAVE1ID));
  const idOf = (trip) => String(trip?.slave1Id ?? '').trim();
  if (idOf(trips[0]) !== (stored[0] ?? '')) {
    throw badRequest("The worksheet's first trip is not this sheet's first trip. Reload the sheet and try again.");
  }
  const seen = new Set();
  for (const trip of trips) {
    const id = idOf(trip);
    if (!id) continue;
    if (!stored.includes(id)) throw badRequest(`Trip ${id} is not a trip of this sheet.`);
    if (seen.has(id)) throw badRequest(`Trip ${id} is repeated.`);
    seen.add(id);
  }
}

/**
 * POST create or update cost sheet. `mgmtUser` is the requester's management flag (resolveRequestIsMgmtUser);
 * only a management user changes Charterers, Chartering Team and Chartering PIC 1.
 */
export async function dbSaveTcCostSheet(comId, costSheetId, body = {}, { mgmtUser = false, pool = getPool() } = {}) {
  if (!comId || !costSheetId) {
    const error = new Error('COMID and cost sheet id are required.');
    error.status = 400;
    throw error;
  }

  // Contract type is written as on the estimate save; refuse before any write if the column is absent.
  await requireTcContractTypeSchema(pool);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await requireSheetName(connection, comId, costSheetId);
    const existing = await findSheetMaster(connection, comId, costSheetId, { forUpdate: true });
    const finalStatus = resolveWorksheetStatus(body.finalStatus, existing, body.reopen);

    // Re-Open only reopens: the sheet keeps the figures it was submitted with, whatever the body carries (the
    // screen posts its loaded payload; a bare { finalStatus: 0, reopen: true } has none).
    if (body.reopen === true) {
      await connection.query(
        `UPDATE chartering_estimate_tc_master
         SET FINAL_STATUS = 0, FINAL_DATETIME = NOW(), UPDATE_ON_DATE = NOW()
         WHERE TCOUTID = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
        [existing.TCOUTID, comId, MODULE_ID, COMPANY_ID],
      );
      await connection.commit();
      return { msg: 0, tcOutId: existing.TCOUTID, costSheetId: String(costSheetId), comId: String(comId) };
    }

    const headerWrites = worksheetHeaderWrites(body.header || {}, { mgmtUser });
    const header = body.header || {};
    const totalDays = nullIfEmpty(header.totalDays);
    const totalEarning = nullIfEmpty(header.totalEarning);

    const source = existing || await findLatestMaster(connection, comId);
    if (!source) {
      const error = new Error('TC estimate not found for this nomination.');
      error.status = 404;
      throw error;
    }
    const postedTrips = Array.isArray(body.trips) ? body.trips : [];
    // Validated before any write; only the first trip carries extensions.
    const postedExtensions = postedTcPeriodExtensions(postedTrips[0]);
    await requireSheetTripIds(connection, source.TCOUTID, postedTrips);
    const locks = await loadVendorLocks(connection, comId);
    const trips = [];
    for (const [index, trip] of postedTrips.entries()) {
      trips.push(await keepLockedVendors(connection, trip, locks, source.TCOUTID, index === 0));
    }
    // Add Period (Extension): save the posted blocks (their rows follow the first trip's own rows, their terms go in
    // the master JSON, as the TC Recap saves them). Without the key, keep the sheet's (or, on a new sheet, the
    // estimate's) extensions and write their rows back.
    const extensions = postedExtensions ?? parseTcPeriodExtensions(source[TC_PERIOD_EXT_COLUMN]);
    trips.forEach((trip, index) => {
      trips[index] = { ...trip, tcPeriodExtensions: index === 0 ? extensions : [] };
    });
    // Master column Legacy writes on both paths besides the sheet totals (F:24795, F:25164); CONTRACT_TYPE is
    // written by resolveCostSheetTcIn.
    const masterExtras = {
      ...(header.ilohcUsd !== undefined ? { ILOHC_USD: nullIfEmpty(header.ilohcUsd) } : {}),
      ...headerWrites.sheet,
      ...(postedExtensions !== undefined
        ? { [TC_PERIOD_EXT_COLUMN]: postedExtensions.length ? JSON.stringify({ version: 1, periods: postedExtensions }) : null }
        : {}),
    };

    // A trip row this save inserts starts with the sheet's charterer: the one this save writes, else the stored master's
    // (the cloned estimate's on a first save). Stored trips keep theirs unless the charterer changes (below).
    const newTripFields = {
      CHARTERERS_EST: headerWrites.charterer !== undefined ? headerWrites.charterer : nullIfEmpty(source.SEL_CHARTERER),
    };

    let tcOutId;

    if (!existing) {
      tcOutId = await cloneMasterRow(connection, source, {
        SHEET_NO: costSheetId,
        FIXED: 1,
        FINAL_STATUS: finalStatus,
        FINAL_DATETIME: new Date(),
        TRIP_TC: nullIfEmpty(header.tripTc),
        PERIOD: nullIfEmpty(header.period),
        NO_OF_TRIP: nullIfEmpty(header.noOfTrip),
        TOTAL_DAYS: totalDays,
        TOTAL_EARNING: totalEarning,
        UPDATE_ON_DATE: new Date(),
        ...masterExtras,
      });
      await writeAllTcMasterRows(connection, comId, headerWrites.allRows);
      if (headerWrites.operatorId !== undefined) await writeOpsPic(connection, comId, headerWrites.operatorId);

      const [bunkerRows] = await connection.query(
        `SELECT BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY
         FROM chartering_estimate_tc_slave4 WHERE TCOUTID = ?`,
        [source.TCOUTID],
      ).catch(() => [[]]);
      for (const row of bunkerRows) {
        await connection.query(
          `INSERT INTO chartering_estimate_tc_slave4
           (TCOUTID, BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            tcOutId,
            row.BUNKERID,
            row.AMOUNT,
            row.BUNKER_DATE,
            row.QTY,
            row.PRICE,
            row.IDENTITY,
          ],
        );
      }

      await saveTrips(
        connection,
        tcOutId,
        trips.map((trip) => ({ ...trip, slave1Id: null })),
        header,
        body.contractType,
        newTripFields,
      );
    } else {
      tcOutId = existing.TCOUTID;
      const extraSets = Object.keys(masterExtras).map((col) => `${col} = ?,`).join(' ');
      await connection.query(
        `UPDATE chartering_estimate_tc_master
         SET FINAL_DATETIME = NOW(),
             TRIP_TC = ?,
             PERIOD = ?,
             NO_OF_TRIP = ?,
             FINAL_STATUS = ?,
             FIXED = 1,
             TOTAL_DAYS = ?,
             TOTAL_EARNING = ?,
             ${extraSets}
             UPDATE_ON_DATE = NOW()
         WHERE TCOUTID = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
        [
          nullIfEmpty(header.tripTc),
          nullIfEmpty(header.period),
          nullIfEmpty(header.noOfTrip),
          finalStatus,
          totalDays,
          totalEarning,
          ...Object.values(masterExtras),
          tcOutId,
          comId,
          MODULE_ID,
          COMPANY_ID,
        ],
      );
      await writeAllTcMasterRows(connection, comId, headerWrites.allRows);
      if (headerWrites.operatorId !== undefined) await writeOpsPic(connection, comId, headerWrites.operatorId);

      const keepIds = await saveTrips(connection, tcOutId, trips, header, body.contractType, newTripFields);

      if (keepIds.length) {
        const placeholders = keepIds.map(() => '?').join(',');
        const [oldRows] = await connection.query(
          `SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1
           WHERE TCOUTID = ? AND TC_SLAVE1ID NOT IN (${placeholders})`,
          [tcOutId, ...keepIds],
        );
        for (const row of oldRows) {
          await replaceTripChildren(connection, row.TC_SLAVE1ID, {});
          await deleteTcItineraryRows(connection, row.TC_SLAVE1ID);
          // Clear the removed trip's TC In child rows too.
          await persistCostSheetTcIn(connection, tcOutId, row.TC_SLAVE1ID, {
            dormantTcInExpenses: null,
            activeTcInExpenses: null,
          });
          await connection.query(
            'DELETE FROM chartering_tc_estimate_slave1 WHERE TC_SLAVE1ID = ?',
            [row.TC_SLAVE1ID],
          );
        }
      }
    }

    // Legacy writes the header Charterers on each trip (CHARTERERS_EST); every stored trip of the sheet gets it, so
    // the sheet row and its trips cannot disagree.
    if (headerWrites.charterer !== undefined) {
      await connection.query(
        'UPDATE chartering_tc_estimate_slave1 SET CHARTERERS_EST = ? WHERE TCOUTID = ?',
        [headerWrites.charterer, tcOutId],
      );
    }

    await connection.commit();
    return { msg: 0, tcOutId, costSheetId: String(costSheetId), comId: String(comId) };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
