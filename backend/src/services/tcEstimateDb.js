import { appContext } from '../config.js';
import { getPool } from '../db.js';
import {
  formatDateDMY,
  formatDateTimeDMY,
  groupOffHireBunkers,
  isBlankOffHireRow,
  mapCalcRow,
  mapTcDetail,
  mapTcListRow,
  offHireBunkerInserts,
  computeTcListStats,
  nullIfEmpty,
  normalizeContractType,
  resolveContractTypeForWrite,
  parsePeriodDate,
  tcDateForSave,
  toDbDate,
  todayDbDate,
  calcTcTotals,
  normalizeTcPeriodExtensions,
  parseTcPeriodExtensions,
  splitTcPeriodExtensions,
  tcExtensionCalcInputs,
  isTcSentToOps,
  resolveActiveTcInHireage,
  computeVoyageExpenseTotal,
  sumChartererOtherIncome,
  isAuthoritativeTcInEdit,
  isNonRetainedTcInRecap,
  resolveTcInExpensesForWrite,
  shouldPreserveStoredDormantJson,
  mapOtherIncomeRow,
  vendorCode,
  withCanonicalTcInFinalHireage,
} from './tcEstimateMappers.js';
import {
  isTcContractTypeSchemaReady,
  probeTcContractTypeColumn,
  requireTcContractTypeSchema,
} from '../migrations/tcContractTypeMigration.js';
import { TC_PERIOD_EXT_COLUMN } from '../migrations/tcPeriodExtensionsMigration.js';

function isMissingTableError(error) {
  return error?.code === 'ER_NO_SUCH_TABLE'
    || /doesn't exist|Unknown table/i.test(String(error?.message || ''));
}

function isMissingColumnError(error) {
  return error?.code === 'ER_BAD_FIELD_ERROR'
    || /Unknown column/i.test(String(error?.message || ''));
}

/** Soft-skip only truly optional itinerary/period tables (slave8–10). */
async function queryOptionalItinerary(connection, sql, params = []) {
  try {
    return await connection.query(sql, params);
  } catch (error) {
    if (isMissingTableError(error) || isMissingColumnError(error)) return null;
    throw error;
  }
}

/**
 * Itinerary legs (slave9) and itinerary expenses (slave10) of one trip. A missing table or column reads as
 * empty, as before; any other SQL error is thrown, so a failed read can never be saved back as an empty
 * itinerary that deletes the stored rows.
 */
export async function loadTcItinerary(connection, slave1Id) {
  const readOptional = async (sql) => {
    try {
      const [rows] = await connection.query(sql, [slave1Id]);
      return rows;
    } catch (error) {
      if (isMissingTableError(error) || isMissingColumnError(error)) return [];
      throw error;
    }
  };

  const itinerary = { from: {}, to: {} };
  const itinRows = await readOptional(
    `SELECT ITINERARYTYPE, ITINERARYFROMTO, ITINERARYDATE, ITINERARYNOTES
     FROM chartering_estimate_tc_slave9 WHERE TC_SLAVE1ID = ?`,
  );
  for (const row of itinRows) {
    const mapped = {
      place: row.ITINERARYFROMTO ?? '',
      date: formatDateDMY(row.ITINERARYDATE),
      notes: row.ITINERARYNOTES ?? '',
    };
    if (String(row.ITINERARYTYPE).toUpperCase() === 'TO') itinerary.to = mapped;
    else itinerary.from = mapped;
  }

  const expRows = await readOptional(
    `SELECT EXPENSETYPE, EXPENSEDESC, EXPENSEAMOUNT, EXPENSENOTES
     FROM chartering_estimate_tc_slave10 WHERE TC_SLAVE1ID = ?`,
  );
  const itineraryExpenses = expRows.map((r) => ({
    expenseType: r.EXPENSETYPE ?? '',
    description: r.EXPENSEDESC ?? '',
    amount: r.EXPENSEAMOUNT != null ? String(r.EXPENSEAMOUNT) : '',
    notes: r.EXPENSENOTES ?? '',
  }));
  return { itinerary, itineraryExpenses };
}

const ALL_ITINERARY_PARTS = { legs: true, expenses: true };

/** Delete a trip's itinerary legs and/or expenses (`parts`), so a save only replaces what it sent. */
export async function deleteTcItineraryRows(connection, slave1Id, parts = ALL_ITINERARY_PARTS) {
  if (parts.legs) {
    await queryOptionalItinerary(connection, 'DELETE FROM chartering_estimate_tc_slave9 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  }
  if (parts.expenses) {
    await queryOptionalItinerary(connection, 'DELETE FROM chartering_estimate_tc_slave10 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  }
}

export async function insertTcItineraryRows(connection, slave1Id, body, parts = ALL_ITINERARY_PARTS) {
  if (parts.legs) {
    const itinerary = body.itinerary || {};
    for (const [type, key] of [['FROM', 'from'], ['TO', 'to']]) {
      const row = itinerary[key] || {};
      if (!row.place && !row.date && !row.notes) continue;
      const inserted = await queryOptionalItinerary(
        connection,
        `INSERT INTO chartering_estimate_tc_slave9
         (TC_SLAVE1ID, ITINERARYTYPE, ITINERARYFROMTO, ITINERARYDATE, ITINERARYNOTES)
         VALUES (?, ?, ?, ?, ?)`,
        [
          slave1Id,
          type,
          nullIfEmpty(row.place),
          toDbDate(row.date),
          nullIfEmpty(row.notes),
        ],
      );
      if (inserted == null) break;
    }
  }

  if (parts.expenses) {
    for (const row of body.itineraryExpenses || []) {
      // A row with only Notes is still a row the user entered.
      if (!row.amount && !row.description && !row.expenseType && !row.notes) continue;
      const inserted = await queryOptionalItinerary(
        connection,
        `INSERT INTO chartering_estimate_tc_slave10
         (TC_SLAVE1ID, EXPENSETYPE, EXPENSEDESC, EXPENSEAMOUNT, EXPENSENOTES)
         VALUES (?, ?, ?, ?, ?)`,
        [
          slave1Id,
          nullIfEmpty(row.expenseType),
          nullIfEmpty(row.description),
          nullIfEmpty(row.amount),
          nullIfEmpty(row.notes),
        ],
      );
      if (inserted == null) break;
    }
  }
}

const optionalSchemaProbeCache = new Map();

async function tableExists(connection, tableName) {
  if (optionalSchemaProbeCache.has(tableName)) return optionalSchemaProbeCache.get(tableName);
  const [rows] = await connection.query(
    `SELECT 1 AS ok FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1`,
    [tableName],
  );
  const exists = rows.length > 0;
  optionalSchemaProbeCache.set(tableName, exists);
  return exists;
}

export { resolveContractTypeForWrite };

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

let tcEstimateNoColumnReady = false;
let tcAttachmentColumnsReady = false;
let tcInRecapJsonColumnReady = false;

async function ensureTcEstimateNoColumn(pool) {
  if (tcEstimateNoColumnReady) return true;
  try {
    const [cols] = await pool.query(
      `SHOW COLUMNS FROM chartering_estimate_tc_master LIKE 'ESTIMATE_NO'`,
    );
    if (!cols.length) {
      await pool.query(
        `ALTER TABLE chartering_estimate_tc_master
         ADD COLUMN ESTIMATE_NO INT NOT NULL DEFAULT 1`,
      );
    }
    tcEstimateNoColumnReady = true;
    return true;
  } catch (error) {
    console.warn('[tcEstimateDb] Could not ensure ESTIMATE_NO column:', error.message);
    return false;
  }
}

async function ensureTcAttachmentColumns(pool) {
  if (tcAttachmentColumnsReady) return true;
  try {
    const [cols] = await pool.query(
      `SHOW COLUMNS FROM chartering_estimate_tc_master LIKE 'ATTACHMENT'`,
    );
    if (!cols.length) {
      await pool.query(
        `ALTER TABLE chartering_estimate_tc_master
         ADD COLUMN ATTACHMENT TEXT NULL,
         ADD COLUMN ATTACHMENT_NAME TEXT NULL`,
      );
    }
    tcAttachmentColumnsReady = true;
    return true;
  } catch (error) {
    console.warn('[tcEstimateDb] Could not ensure ATTACHMENT columns:', error.message);
    return false;
  }
}

/** Read-only probe — never ALTER. Boot migration owns DDL. */
async function probeTcInRecapJsonColumn(pool) {
  if (tcInRecapJsonColumnReady) return true;
  try {
    const [cols] = await pool.query(
      `SHOW COLUMNS FROM chartering_estimate_tc_master LIKE 'TC_IN_RECAP_JSON'`,
    );
    if (cols.length) {
      tcInRecapJsonColumnReady = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Read-only: true if CONTRACT_TYPE is available (no DDL). */
export async function ensureTcContractTypeColumn(pool) {
  if (isTcContractTypeSchemaReady()) return true;
  return probeTcContractTypeColumn(pool);
}

function serializeTcInRecapJson(tcInExpenses) {
  if (tcInExpenses == null) return null;
  try {
    return JSON.stringify(tcInExpenses);
  } catch {
    return null;
  }
}

function parseTcInRecapJson(raw) {
  if (raw == null || raw === '') return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function readStoredTcPeriodExtensions(connection, tcOutId) {
  try {
    const [[row]] = await connection.query(
      `SELECT ${TC_PERIOD_EXT_COLUMN} AS ext FROM chartering_estimate_tc_master
       WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [tcOutId, MODULE_ID, COMPANY_ID],
    );
    return parseTcPeriodExtensions(row?.ext);
  } catch (error) {
    if (isMissingColumnError(error)) return [];
    throw error;
  }
}

/** Add Period (Extension) terms and rows; NULL when the TC has none. Fails closed if the column is missing. */
async function persistTcPeriodExtensions(connection, tcOutId, extensions) {
  const json = extensions.length ? JSON.stringify({ version: 1, periods: extensions }) : null;
  try {
    await connection.query(
      `UPDATE chartering_estimate_tc_master
       SET ${TC_PERIOD_EXT_COLUMN} = ?
       WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [json, tcOutId, MODULE_ID, COMPANY_ID],
    );
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    if (json != null) {
      throw new Error(`${TC_PERIOD_EXT_COLUMN} column unavailable — boot migration required to save Add Period (Extension).`);
    }
  }
}

/** Persist Hire Recap JSON — no DDL (ALTER would implicitly commit the txn). */
async function persistTcInRecapJson(connectionOrPool, tcOutId, tcInExpenses) {
  const json = serializeTcInRecapJson(tcInExpenses);
  if (json == null && tcInExpenses !== null) return false;
  try {
    await connectionOrPool.query(
      `UPDATE chartering_estimate_tc_master
       SET TC_IN_RECAP_JSON = ?
       WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [json, tcOutId, MODULE_ID, COMPANY_ID],
    );
    return true;
  } catch (error) {
    if (isMissingColumnError(error)) return false;
    throw error;
  }
}

function splitCsv(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function resolveAttachmentFields(body = {}, upload = {}) {
  const keepFiles = body.keepAttachment != null
    ? splitCsv(body.keepAttachment)
    : body.attachment != null
      ? splitCsv(body.attachment)
      : null;
  const keepNames = body.keepAttachmentName != null
    ? splitCsv(body.keepAttachmentName)
    : body.attachmentName != null
      ? splitCsv(body.attachmentName)
      : null;
  const nextFiles = splitCsv(upload.attachment);
  const nextNames = splitCsv(upload.attachmentName);

  if (keepFiles == null && !nextFiles.length) {
    return null;
  }

  const files = [...(keepFiles || []), ...nextFiles];
  const names = [...(keepNames || []), ...nextNames];
  return {
    ATTACHMENT: files.join(',') || null,
    ATTACHMENT_NAME: names.join(',') || null,
  };
}

function masterPayload(body = {}) {
  return {
    ESTIMATE_TYPE: nullIfEmpty(body.businessTypeId) || '2',
    FIXTURE_TYPE: nullIfEmpty(body.fixtureType),
    VESSEL_IMO_ID: nullIfEmpty(body.vesselImoId),
    VESSEL_TYPE: nullIfEmpty(body.vesselType),
    FLAG: nullIfEmpty(body.flag),
    TC_NO: nullIfEmpty(body.tcNo),
    CP_DATE1: toDbDate(body.cpDate),
    SEL_CP_TYPE: nullIfEmpty(body.cpType),
    SEL_CHARTERER: nullIfEmpty(body.charterer),
    SEL_CHAR_OPER: nullIfEmpty(body.charOperation),
    CHARTERING_PIC: nullIfEmpty(body.charteringTeam),
    CHARTERING_PIC_1: nullIfEmpty(body.charteringPic1),
    CHARTERING_PIC_2: nullIfEmpty(body.charteringPic2),
    LAW_ARBITRA: nullIfEmpty(body.lawArbit),
    CHAR_OPER_ADD: nullIfEmpty(body.charOperAdd),
    BUILD_YARD: nullIfEmpty(body.buildYard),
    BUILT_YEAR1: nullIfEmpty(body.yearBuild),
    FLAG_1: nullIfEmpty(body.flag1),
    PORT_OF_REG: nullIfEmpty(body.portOfReg),
    IMO_NO: nullIfEmpty(body.imoNo),
    CLASS_ID: nullIfEmpty(body.classId),
    LAST_SP_SURVEY: toDbDate(body.lastSpSurvey),
    LAST_DD: toDbDate(body.lastDd),
    OWNERS_PI: nullIfEmpty(body.ownersPi),
    MASTERS_NAME: nullIfEmpty(body.mastersName),
    CALL_SIGN: nullIfEmpty(body.callSign),
    INMARSAT_TEL: nullIfEmpty(body.inmarsatTel),
    INMARSAT_MAIL: nullIfEmpty(body.inmarsatMail),
    LOA1: nullIfEmpty(body.loa1),
    BREADTH: nullIfEmpty(body.breadth),
    SUMMER_DWT: nullIfEmpty(body.summerDwt),
    SUMMER_DRAFT: nullIfEmpty(body.summerDraft),
    TPC1: nullIfEmpty(body.tpc1),
    GROSS_TONN: nullIfEmpty(body.grossTonn),
    NET_TONN: nullIfEmpty(body.netTonn),
    CARGO_TANK_CAP: nullIfEmpty(body.cargoTankCap),
    NO_OF_GRADES: nullIfEmpty(body.noOfGrades),
    CARGO_PUMP_CAP: nullIfEmpty(body.cargoPumpCap),
    TOTAL_SBT_CAP: nullIfEmpty(body.totalSbtCap),
    SUEZ_GRT: nullIfEmpty(body.suezGrt),
    SUEZ_NRT: nullIfEmpty(body.suezNrt),
    PANAMA_NRT: nullIfEmpty(body.panamaNrt),
    GRAIN_CAP1: nullIfEmpty(body.grainCap),
    BALE_CAP1: nullIfEmpty(body.baleCap),
    CRANES: nullIfEmpty(body.cranes),
    GRABS: nullIfEmpty(body.grabs),
    KEEL_TOP_MAST: nullIfEmpty(body.keelTopMast),
    WTR_TOP_MAST_FB: nullIfEmpty(body.waterlineTopMast),
    DEL_RANGE_PORT: nullIfEmpty(body.delRangePort),
    DUR_FIX_PER: nullIfEmpty(body.durFixPer),
    TRIP_TC: nullIfEmpty(body.tripTc),
    PERIOD: nullIfEmpty(body.period),
    NO_OF_TRIP: nullIfEmpty(body.noOfTrip),
    DEL_DATE: toDbDate(body.delDate, true),
    RE_DEL_DATE: toDbDate(body.reDelDate, true),
    DUR_OPT_PER: nullIfEmpty(body.durOptPer),
    COMM_OPT_PER: nullIfEmpty(body.commOptPer),
    LAYCAN_FROM: toDbDate(body.laycanFrom, true),
    LAYCAN_TO: toDbDate(body.laycanTo, true),
    LAYCAN_NARR: nullIfEmpty(body.laycanNarr),
    RE_DEL_RANGE: nullIfEmpty(body.reDelRange),
    HIRE_FIX_PER: nullIfEmpty(body.hireFixPer),
    EXCHANGE_CURRENCY: nullIfEmpty(body.exchangeCurrency) || 'USD',
    EXCHANGE_RATE: nullIfEmpty(body.exchangeRate) || '1',
    HIRE_OPT_PER: nullIfEmpty(body.hireOptPer),
    FUEL_SPECS: nullIfEmpty(body.fuelSpecs),
    CVE_MONTH: nullIfEmpty(body.cveMonth),
    SUP_CARGO_MEAL: nullIfEmpty(body.supercargoMeals),
    HOLD_CLEAN_INTER: nullIfEmpty(body.holdCleanInter),
    ILOHC_USD: nullIfEmpty(body.ilohcUsd),
    ILOHC_REMARKS: nullIfEmpty(body.ilohcRemarks),
    BRO_COMM_PAYABLE: nullIfEmpty(body.broCommPayable),
    ADD_COMM: nullIfEmpty(body.addComm),
    BROKER_COMM: nullIfEmpty(body.brokerComm),
    OWNERS_BANK_DET: nullIfEmpty(body.ownersBankDet),
    DOC_CREAT_BY: nullIfEmpty(body.docCreatBy),
    ADDIT_INFORM: nullIfEmpty(body.additInform),
    DWT_SUMMER_CP: nullIfEmpty(body.dwtSummerCp),
    DWT_TROPICAL_CP: nullIfEmpty(body.dwtTropicalCp),
    GRAIN_CAP_CP: nullIfEmpty(body.grainCapCp),
    BALE_CAP_CP: nullIfEmpty(body.baleCapCp),
    SF_CP: nullIfEmpty(body.sfCp),
    LOADABLE_CP: nullIfEmpty(body.loadableCp),
    GRT_NRT_CP: nullIfEmpty(body.grtNrtCp),
    LOA_CP: nullIfEmpty(body.loaCp),
    GEAR_CP: nullIfEmpty(body.gearCp),
    BUILT_YEAR_CP: nullIfEmpty(body.builtYearCp),
    BEAM_CP: nullIfEmpty(body.beamCp),
    TPC_CP: nullIfEmpty(body.tpcCp),
    B_FULL_SPEED_CP: nullIfEmpty(body.bFullSpeedCp),
    L_FULL_SPEED_CP: nullIfEmpty(body.lFullSpeedCp),
    WIND_FORCE_TCCP: nullIfEmpty(body.windForce),
    SPD_LADEN_TCCP: nullIfEmpty(body.speedLaden),
    SPD_BLST_TCCP: nullIfEmpty(body.speedBallast),
    CP_SPD_TCCP: nullIfEmpty(body.cpSpeed),
    FO_CONS_LDN_TCCP: nullIfEmpty(body.foConsLaden),
    DO_CONS_LDN_TCCP: nullIfEmpty(body.doConsLaden),
    FO_CONS_BLST_TCCP: nullIfEmpty(body.foConsBallast),
    DO_CONS_BLST_TCCP: nullIfEmpty(body.doConsBallast),
    FO_CONS_LDN2_TCCP: nullIfEmpty(body.foConsLdg),
    DO_CONS_LDN2_TCCP: nullIfEmpty(body.doConsLdg),
    FO_CONS_DISH_TCCP: nullIfEmpty(body.foConsDisch),
    DO_CONS_DISH_TCCP: nullIfEmpty(body.doConsDisch),
    FO_CONS_IDLE_TCCP: nullIfEmpty(body.foConsIdle),
    DO_CONS_IDLE_TCCP: nullIfEmpty(body.doConsIdle),
    LODE_RATE_TCCP: nullIfEmpty(body.loadRate),
    DISH_RATE_TCCP: nullIfEmpty(body.dischRate),
    BALTIC_ROUTE: nullIfEmpty(body.balticRoute),
    BALTIC_DATE: toDbDate(body.balticDate),
    BALTIC_RATE: nullIfEmpty(body.balticRate),
    PERIODID: nullIfEmpty(body.periodId),
  };
}

function withEstimateNo(payload, body = {}, include = false) {
  if (!include) return payload;
  const estimateNo = Number(body.estimateNo);
  return {
    ...payload,
    ESTIMATE_NO: Number.isFinite(estimateNo) && estimateNo > 0 ? Math.floor(estimateNo) : 1,
  };
}

export async function dbNextTcEstimateNo(tcNo) {
  const value = String(tcNo || '').trim();
  if (!value) return 1;
  const pool = getPool();
  const hasColumn = await ensureTcEstimateNoColumn(pool);
  if (hasColumn) {
    const [rows] = await pool.query(
      `SELECT MAX(ESTIMATE_NO) AS maxEst
       FROM chartering_estimate_tc_master
       WHERE MODULEID = ? AND MCOMPANYID = ? AND TC_NO = ? AND SHEET_NO IS NULL`,
      [MODULE_ID, COMPANY_ID, value],
    );
    const maxEst = Number(rows[0]?.maxEst);
    if (!Number.isFinite(maxEst) || maxEst < 1) return 1;
    return maxEst + 1;
  }
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS cnt
     FROM chartering_estimate_tc_master
     WHERE MODULEID = ? AND MCOMPANYID = ? AND TC_NO = ? AND SHEET_NO IS NULL`,
    [MODULE_ID, COMPANY_ID, value],
  );
  const count = Number(rows[0]?.cnt) || 0;
  return count + 1;
}

function bunkerIdentity(row = {}) {
  return String(row.IDENTITY ?? row.IDENTIFY ?? row.identity ?? '').trim().toUpperCase();
}

function mapBunkerRow(row) {
  const qty = row.QTY ?? row.BUNKER_QTY;
  const price = row.PRICE ?? row.BUNKER_PRICE;
  const amount = row.AMOUNT ?? row.BUNKER_AMT;
  return {
    bunkerId: row.BUNKERID != null ? String(row.BUNKERID) : '',
    amount: amount != null ? String(amount) : '',
    bunkerDate: formatDateDMY(row.BUNKER_DATE),
    qty: qty != null ? String(qty) : '',
    price: price != null ? String(price) : '',
    identity: bunkerIdentity(row),
  };
}

/** Legacy TC In slave3 may use QTY/PRICE/AMOUNT or BUNKER_QTY/BUNKER_PRICE/BUNKER_AMT. */
async function detectTcInBunkerColumnStyle(connection) {
  const cacheKey = 'tc_in_slave3_bunker_style';
  if (optionalSchemaProbeCache.has(cacheKey)) return optionalSchemaProbeCache.get(cacheKey);
  try {
    const [cols] = await connection.query('SHOW COLUMNS FROM chartering_tc_estimate_slave3');
    const names = new Set(cols.map((c) => String(c.Field || '').toUpperCase()));
    const style = names.has('BUNKER_QTY') ? 'bunker_prefixed' : 'plain';
    optionalSchemaProbeCache.set(cacheKey, style);
    return style;
  } catch {
    optionalSchemaProbeCache.set(cacheKey, 'plain');
    return 'plain';
  }
}

async function replaceMasterBunkers(connection, tcOutId, deliveryBunkers = [], redeliveryBunkers = []) {
  await connection.query('DELETE FROM chartering_estimate_tc_slave4 WHERE TCOUTID = ?', [tcOutId]);
  const rows = [
    ...deliveryBunkers.map((row) => ({ ...row, identity: 'DEL' })),
    ...redeliveryBunkers.map((row) => ({ ...row, identity: 'REDEL' })),
  ];
  for (const row of rows) {
    if (!row.bunkerId && !row.qty) continue;
    await connection.query(
      `INSERT INTO chartering_estimate_tc_slave4
       (TCOUTID, BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        tcOutId,
        nullIfEmpty(row.bunkerId),
        nullIfEmpty(row.amount),
        toDbDate(row.bunkerDate),
        nullIfEmpty(row.qty),
        nullIfEmpty(row.price),
        row.identity,
      ],
    );
  }
}

async function loadMasterBunkers(pool, tcOutId) {
  const [rows] = await pool.query(
    `SELECT BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY
     FROM chartering_estimate_tc_slave4 WHERE TCOUTID = ?`,
    [tcOutId],
  );
  return {
    deliveryBunkers: rows.filter((r) => bunkerIdentity(r) === 'DEL').map(mapBunkerRow),
    redeliveryBunkers: rows.filter((r) => bunkerIdentity(r) === 'REDEL').map(mapBunkerRow),
  };
}

function strCons(value) {
  return value != null && String(value).trim() !== '' ? String(value) : '';
}

function mapTcSlave6Row(row) {
  return {
    bunkerId: row.BUNKERID != null ? String(row.BUNKERID) : '',
    bunkerName: row.BUNKER_NAME || '',
    balSecaFs: strCons(row.FO_BALAST_ATSEA_SECA_CONSP_FS),
    ladSecaFs: strCons(row.FO_LADEN_ATSEA_SECA_CONSP_FS),
    balNonSecaFs: strCons(row.FO_BALAST_ATSEA_NONSECA_CONSP_FS),
    ladNonSecaFs: strCons(row.FO_LADEN_ATSEA_NONSECA_CONSP_FS),
    balSecaSs: strCons(row.FO_BALAST_ATSEA_SECA_CONSP_SS),
    ladSecaSs: strCons(row.FO_LADEN_ATSEA_SECA_CONSP_SS),
    balNonSecaSs: strCons(row.FO_BALAST_ATSEA_NONSECA_CONSP_SS),
    ladNonSecaSs: strCons(row.FO_LADEN_ATSEA_NONSECA_CONSP_SS),
    balSecaMes: strCons(row.FO_BALAST_ATSEA_SECA_CONSP_MES),
    ladSecaMes: strCons(row.FO_LADEN_ATSEA_SECA_CONSP_MES),
    balNonSecaMes: strCons(row.FO_BALAST_ATSEA_NONSECA_CONSP_MES),
    ladNonSecaMes: strCons(row.FO_LADEN_ATSEA_NONSECA_CONSP_MES),
    inPortSecaWorking: strCons(row.FO_INPORT_SECA_CONSP_WORKING),
    inPortNonSecaWorking: strCons(row.FO_INPORT_NONSECA_CONSP_WORKING),
    inPortSecaIdle: strCons(row.FO_INPORT_SECA_CONSP_IDLE),
    inPortNonSecaIdle: strCons(row.FO_INPORT_NONSECA_CONSP_IDLE),
    inPortSecaOther: strCons(row.FO_INPORT_SECA_CONSP_OTHER),
    inPortNonSecaOther: strCons(row.FO_INPORT_NONSECA_CONSP_OTHER),
  };
}

/** PHP chartering_estimate_tc_slave6 — FO/DO commercial consumption for fixture note tab 2. */
async function loadTcSlave6Consumptions(pool, tcOutId) {
  try {
    const [rows] = await pool.query(
      `SELECT s6.*, bg.NAME AS BUNKER_NAME
       FROM chartering_estimate_tc_slave6 s6
       LEFT JOIN bunker_grade_master bg ON bg.BUNKERGRADEID = s6.BUNKERID
       WHERE s6.TCOUTID = ?`,
      [tcOutId],
    );
    const mapped = rows.map(mapTcSlave6Row);
    return {
      foConsumptions: rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => String(row.IDENTIFY || '').toUpperCase() === 'FO')
        .map(({ index }) => mapped[index]),
      doConsumptions: rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => String(row.IDENTIFY || '').toUpperCase() === 'DO')
        .map(({ index }) => mapped[index]),
    };
  } catch {
    return { foConsumptions: [], doConsumptions: [] };
  }
}

async function loadCalcExtras(pool, slave1Id) {
  if (!slave1Id) {
    return {
      otherIncome: [],
      otherExpenses: [],
      offHires: [],
      calcBunkersDel: [],
      calcBunkersRedel: [],
      hirePeriods: [],
      itinerary: { from: {}, to: {} },
      itineraryExpenses: [],
      tcInExpenses: null,
    };
  }
  const [incomeRows] = await pool.query(
    `SELECT DESCRIPTION, OTHER_AMT, OTHER_EXP_VENDOR FROM chartering_estimate_tc_slave2
     WHERE TC_SLAVE1ID = ? AND STATUS = 1`,
    [slave1Id],
  );
  const [expenseRows] = await pool.query(
    `SELECT EXPENSETYPEID, DESCRIPTION, CHK_ADDTTL, OTHER_AMT, OTHER_EXP_VENDOR FROM chartering_estimate_tc_slave2
     WHERE TC_SLAVE1ID = ? AND STATUS = 2`,
    [slave1Id],
  );
  const [offHireRows] = await pool.query(
    `SELECT OFF_REASON, OFF_FROM, OFF_TO, OFF_DAYS, HIRE_RATE, OFF_HIRE
     FROM chartering_estimate_tc_slave3 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE3ID`,
    [slave1Id],
  );
  const [bunkerRows] = await pool.query(
    `SELECT BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTITY
     FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ?`,
    [slave1Id],
  );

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

  const { itinerary, itineraryExpenses } = await loadTcItinerary(pool, slave1Id);

  let tcInExpenses = null;
  // Required TC In child reads: missing table → empty; other SQL errors propagate (fail-closed snapshot).
  {
    const hasHireTable = await tableExists(pool, 'chartering_tc_estimate_slave2');
    const hasBunkerTable = await tableExists(pool, 'chartering_tc_estimate_slave3');
    const hasOffHireTable = await tableExists(pool, 'chartering_tc_estimate_slave4');
    let tcInHires = [];
    let tcInBunkerRows = [];
    let tcInOffRows = [];
    if (hasHireTable) {
      const [rows] = await pool.query(
        `SELECT RANDOMID, TC_DELIVERY_DATE, TC_REDELIVERY_DATE, TC_RATE, TD_DAYS, HIERAGE,
                BALLAST_BONUS, GROSS_HIERAGE, ADD_COMM, ADD_COMM_AMT, ADD_COMM_VENDOR,
                BROKERAGE_COMM, BROKERAGE_COMM_AMT, BRO_COMM_VENDOR, NET_HIERAGE, CVE_MONTH, CVE_AMOUNT
         FROM chartering_tc_estimate_slave2 WHERE TC_SLAVE1ID = ?`,
        [slave1Id],
      );
      tcInHires = rows;
    }
    if (hasBunkerTable) {
      const bunkerStyle = await detectTcInBunkerColumnStyle(pool);
      if (bunkerStyle === 'bunker_prefixed') {
        const [rows] = await pool.query(
          `SELECT BUNKERID, BUNKER_AMT AS AMOUNT, BUNKER_DATE, BUNKER_QTY AS QTY,
                  BUNKER_PRICE AS PRICE, IDENTIFY
           FROM chartering_tc_estimate_slave3 WHERE TC_SLAVE1ID = ?`,
          [slave1Id],
        );
        tcInBunkerRows = rows;
      } else {
        try {
          const [rows] = await pool.query(
            `SELECT BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTIFY
             FROM chartering_tc_estimate_slave3 WHERE TC_SLAVE1ID = ?`,
            [slave1Id],
          );
          tcInBunkerRows = rows;
        } catch (error) {
          // Some Legacy DBs omit AMOUNT on slave3 — qty*price still works.
          if (!isMissingColumnError(error)) throw error;
          const [rows] = await pool.query(
            `SELECT BUNKERID, BUNKER_DATE, QTY, PRICE, IDENTIFY
             FROM chartering_tc_estimate_slave3 WHERE TC_SLAVE1ID = ?`,
            [slave1Id],
          );
          tcInBunkerRows = rows;
        }
      }
    }
    if (hasOffHireTable) {
      const [rows] = await pool.query(
        `SELECT OFFHIRE_REASON, OFF_HIRE_FROM, OFF_HIRE_TO, OFF_HIRE_DAYS, OFF_HIRE_RATE, OF_HIRE_AMT, RANDOMID
         FROM chartering_tc_estimate_slave4 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE4ID`,
        [slave1Id],
      );
      tcInOffRows = rows;
    }

    if (tcInHires.length || tcInBunkerRows.length || tcInOffRows.length) {
      tcInExpenses = {
        hires: tcInHires.map((r) => ({
          randomId: r.RANDOMID != null ? String(r.RANDOMID) : '',
          deliveryDate: formatDateTimeDMY(r.TC_DELIVERY_DATE),
          redeliveryDate: formatDateTimeDMY(r.TC_REDELIVERY_DATE),
          voyageDays: r.TD_DAYS != null ? String(r.TD_DAYS) : '',
          dailyHire: r.TC_RATE != null ? String(r.TC_RATE) : '',
          hireage: r.HIERAGE != null ? String(r.HIERAGE) : '',
          ballastBonus: r.BALLAST_BONUS != null ? String(r.BALLAST_BONUS) : '',
          grossHireage: r.GROSS_HIERAGE != null ? String(r.GROSS_HIERAGE) : '',
          addCommPct: r.ADD_COMM != null ? String(r.ADD_COMM) : '',
          addCommAmt: r.ADD_COMM_AMT != null ? String(r.ADD_COMM_AMT) : '',
          addCommVendor: vendorCode(r.ADD_COMM_VENDOR),
          brokerCommPct: r.BROKERAGE_COMM != null ? String(r.BROKERAGE_COMM) : '',
          brokerCommAmt: r.BROKERAGE_COMM_AMT != null ? String(r.BROKERAGE_COMM_AMT) : '',
          brokerVendor: vendorCode(r.BRO_COMM_VENDOR),
          nettHireage: r.NET_HIERAGE != null ? String(r.NET_HIERAGE) : '',
          cveMonth: r.CVE_MONTH != null ? String(r.CVE_MONTH) : '',
          cveAmt: r.CVE_AMOUNT != null ? String(r.CVE_AMOUNT) : '',
        })),
        deliveryBunkers: tcInBunkerRows.filter((r) => bunkerIdentity(r) === 'DEL').map(mapBunkerRow),
        redeliveryBunkers: tcInBunkerRows.filter((r) => bunkerIdentity(r) === 'REDEL').map(mapBunkerRow),
        // Empty rows stored dated 1970 before TC-25 was fixed are not shown; the next save deletes them.
        offHires: tcInOffRows.map((r) => ({
          reason: r.OFFHIRE_REASON ?? '',
          from: formatDateTimeDMY(r.OFF_HIRE_FROM),
          to: formatDateTimeDMY(r.OFF_HIRE_TO),
          days: r.OFF_HIRE_DAYS != null ? String(r.OFF_HIRE_DAYS) : '',
          hireRate: r.OFF_HIRE_RATE != null ? String(r.OFF_HIRE_RATE) : '',
          amount: r.OF_HIRE_AMT != null ? String(r.OF_HIRE_AMT) : '',
          randomId: r.RANDOMID != null ? String(r.RANDOMID) : '',
        })).filter((row) => !isBlankOffHireRow(row)),
      };
    }
  }

  const offHireBunkerByIndex = groupOffHireBunkers(bunkerRows);

  return {
    otherIncome: incomeRows.map((r) => mapOtherIncomeRow(r)),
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
    calcBunkersDel: bunkerRows.filter((r) => bunkerIdentity(r) === 'DEL').map(mapBunkerRow),
    calcBunkersRedel: bunkerRows.filter((r) => bunkerIdentity(r) === 'REDEL').map(mapBunkerRow),
    hirePeriods,
    itinerary,
    itineraryExpenses,
    tcInExpenses,
  };
}

export async function dbGetTcLookups() {
  const pool = getPool();
  const [[fixtureTypes], [cpTypes], [charterers], [vendors], [lawArbit], [bunkers], [expenseTypes], [ownerRelatedCosts], [routes], [periods], [vessels], [charteringPics]] = await Promise.all([
    pool.query(`SELECT FIXTURETYPEID AS id, FIXTURE_TYPE AS name FROM fixture_type_master
      WHERE MODULEID = ? AND MCOMPANYID = ? ORDER BY FIXTURE_TYPE`, [MODULE_ID, COMPANY_ID]).catch(() => [[]]),
    // PHP getContractTypeList(): contract_type_master.CONTRACTTYPEID
    pool.query(`SELECT CONTRACTTYPEID AS id, CONTRACT_TYPE AS name FROM contract_type_master
      WHERE STATUS = 1 ORDER BY CONTRACT_TYPE`).catch(() => [[]]),
    // PHP getVendorListNewUpdate(): vendor CODE is stored in SEL_CHARTERER
    pool.query(`SELECT CODE AS id, CONCAT(NAME, ' ( ', CODE, ' )') AS name,
        TRIM(BOTH ', ' FROM CONCAT_WS(', ',
          NULLIF(TRIM(STREET_1), ''),
          NULLIF(TRIM(STREET_2), ''),
          NULLIF(TRIM(CITY), ''),
          NULLIF(TRIM(COUNTRY), ''),
          NULLIF(TRIM(CITY_POSTAL_CODE), '')
        )) AS address
      FROM vendor_master WHERE STATUS = 1 AND MCOMPANYID = ?
      ORDER BY NAME LIMIT 1000`, [COMPANY_ID]).catch(() => [[]]),
    // PHP getVendorListNewForCOA('7,11,10,12') for Charterers Operations (SEL_CHAR_OPER)
    pool.query(`SELECT CODE AS id, CONCAT(NAME, ' ( ', CODE, ' )') AS name
      FROM vendor_master
      WHERE STATUS = 1 AND MCOMPANYID = ? AND VENDOR_TYPEID IN (7, 11, 10, 12)
      ORDER BY NAME LIMIT 1000`, [COMPANY_ID]).catch(() => [[]]),
    // PHP getLawArbitrationList(): lawarbitration_master_list.LAWARBITRA_ID
    pool.query(`SELECT LAWARBITRA_ID AS id, LAW_ARBITRATION AS name FROM lawarbitration_master_list
      WHERE STATUS = 1 ORDER BY LAW_ARBITRATION`).catch(() => [[]]),
    pool.query(`SELECT BUNKERGRADEID AS id, NAME AS name FROM bunker_grade_master
      WHERE STATUS = 1
      ORDER BY CASE
        WHEN UPPER(REPLACE(NAME, ' ', '')) LIKE '%VLSFO%' THEN 0
        WHEN UPPER(REPLACE(NAME, ' ', '')) LIKE '%VLS%'
          AND UPPER(REPLACE(NAME, ' ', '')) NOT LIKE '%HSFO%' THEN 0
        ELSE 1
      END, NAME`).catch(() => [[]]),
    pool.query(`SELECT EXPENSETYPEID AS id, EXPENSE_TYPE AS name, DESCRIPTION AS description
      FROM expense_type_master
      WHERE MODULEID = ? AND MCOMPANYID = ? AND STATUS = 1
      ORDER BY EXPENSE_TYPE`, [MODULE_ID, COMPANY_ID]).catch(() => [[]]),
    // PHP #selOwRel / getOwnerRelatedCostListForTallyInvoice(): value=LASER_CODE, label=NAME,
    // every STATUS=1 cost (a cost without a code is offered with an empty value).
    pool.query(`SELECT OWNER_RCOSTID AS costId, LASER_CODE AS code, NAME AS name
      FROM owner_related_cost_master
      WHERE STATUS = 1
      ORDER BY NAME, OWNER_RCOSTID`).catch(() => [[]]),
    pool.query(`SELECT ROUTEID AS id, ROUTE_NAME AS name FROM baltic_route_master
      WHERE MODULEID = ? AND MCOMPANYID = ? ORDER BY ROUTE_NAME`, [MODULE_ID, COMPANY_ID]).catch(() => [[]]),
    pool.query(
      `SELECT pcm.PERIODID AS id,
              COALESCE(NULLIF(TRIM(pcm.PERIOD_CONTRACT), ''), NULLIF(TRIM(pcm.CONTRACT_ID), ''), CAST(pcm.PERIODID AS CHAR)) AS name,
              pcm.CONTRACT_ID AS contractId,
              vim.VESSEL_NAME AS vesselName,
              pcm.DELIVERY_DATE AS deliveryDate,
              pcm.RE_DEL_MAX_DATE AS reDelMaxDate,
              pcm.PERIOD_MIN AS periodMin,
              pcm.PERIOD_MAX AS periodMax,
              pcm.PERIOD_TYPE AS periodType,
              (SELECT vm.NAME FROM vendor_master vm
               WHERE vm.CODE = pcm.OWN_BUSINESS_ACCOUNT LIMIT 1) AS chartererName
       FROM period_contract_master pcm
       LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = pcm.VESSEL_IMO_ID
       WHERE pcm.MODULEID = ? AND pcm.MCOMPANYID = ?
       ORDER BY pcm.PERIODID DESC LIMIT 200`,
      [MODULE_ID, COMPANY_ID],
    ).catch(() => [[]]),
    pool.query(`SELECT VESSEL_IMO_ID AS id, VESSEL_NAME AS name, BUSINESSTYPEID AS businessTypeId
      FROM vessel_imo_master WHERE MODULEID = ? AND MCOMPANYID = ? AND STATUS = 1
      ORDER BY VESSEL_NAME LIMIT 500`, [MODULE_ID, COMPANY_ID]).catch(() => [[]]),
    pool.query(`SELECT LOGINID AS id, CONTACT_PERSON AS name
      FROM login
      WHERE STATUS = 1 AND USER_TYPE IN ('internal_user', 'mgmt_user') AND LOGINID != 126
      ORDER BY CONTACT_PERSON`).catch(() => [[]]),
  ]);

  let bankingDetails = [];
  try {
    const [banks] = await pool.query(
      `SELECT BD_ID AS id, CONCAT(NAME, ' - ', BANK) AS name
       FROM banking_details WHERE STATUS = 1 ORDER BY NAME`,
    );
    bankingDetails = banks.map((r) => ({ id: String(r.id), name: r.name }));
  } catch {
    bankingDetails = [];
  }

  return {
    fixtureTypes: fixtureTypes.map((r) => ({ id: String(r.id), name: r.name })),
    cpTypes: cpTypes.map((r) => ({ id: String(r.id), name: r.name })),
    charterers: charterers.map((r) => ({
      id: String(r.id),
      name: r.name,
      address: String(r.address || '').trim(),
    })),
    vendors: vendors.map((r) => ({ id: String(r.id), name: r.name })),
    lawArbitration: lawArbit.map((r) => ({ id: String(r.id), name: r.name })),
    bunkers: bunkers.map((r) => ({ id: String(r.id), name: r.name })),
    expenseTypes: expenseTypes.map((r) => ({
      id: String(r.id),
      name: r.name,
      description: String(r.description || '').trim(),
    })),
    // TC Expenses "Expense Desc." + Pre-TC "Expense Description" = owner_related_cost_master.
    ownerRelatedCosts: ownerRelatedCosts
      .filter((r) => String(r.code ?? '').trim() !== '')
      .map((r) => ({
        id: String(r.code).trim(),
        name: r.name,
      })),
    // Edit TC Recap > TC Expenses "Expense Desc.": Legacy's full list, one option per cost.
    ownerRelatedCostList: ownerRelatedCosts.map((r) => ({
      costId: String(r.costId),
      code: String(r.code ?? '').trim(),
      name: r.name,
    })),
    balticRoutes: routes.map((r) => ({ id: String(r.id), name: r.name })),
    periodContracts: periods.map((r) => {
      const delivery = r.deliveryDate ? formatDateDMY(r.deliveryDate) : '';
      const reDel = r.reDelMaxDate ? formatDateDMY(r.reDelMaxDate) : '';
      const periodSpan = [r.periodMin, r.periodMax].filter((v) => v != null && v !== '').join('-');
      const periodLabel = periodSpan
        ? `${periodSpan}${r.periodType ? ` ${r.periodType}` : ''}`.trim()
        : '';
      const dateSpan = delivery && reDel ? `${delivery} → ${reDel}` : (delivery || reDel || '');
      const subtitle = [r.vesselName, r.chartererName, periodLabel, dateSpan]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' · ');
      return {
        id: String(r.id),
        name: r.name || r.contractId || String(r.id),
        contractId: r.contractId != null ? String(r.contractId) : '',
        vesselName: r.vesselName || '',
        chartererName: r.chartererName || '',
        subtitle,
      };
    }),
    // Bainbridge getCountyListForChartering (functions_internal_user_dryout.inc.php:34844) has 9 teams; v5 listed 4,
    // so a TC saved with another team showed no name and a pick overwrote it. The 4 keep their v5 names and order;
    // the other 5 follow with the Bainbridge labels.
    charteringTeams: [
      { id: '6', name: 'Atlantic' },
      { id: '8', name: 'Pacific' },
      { id: '4', name: 'Southeast Asia' },
      { id: '1', name: 'India' },
      { id: '2', name: 'Fareast' },
      { id: '3', name: 'Indian Ocean' },
      { id: '5', name: 'HANDY & STEEL' },
      { id: '7', name: 'Tankers' },
      { id: '9', name: 'BH Cape Holdings' },
    ],
    charteringPics: charteringPics.map((r) => ({ id: String(r.id), name: r.name })),
    vessels: vessels.map((r) => ({
      id: String(r.id),
      name: r.name,
      businessTypeId: r.businessTypeId != null ? String(r.businessTypeId) : '',
    })),
    bankingDetails,
    payableBy: [
      { id: 'Charterer', name: 'Charterer' },
      { id: 'Owner', name: 'Owner' },
    ],
    currencies: [
      { id: 'USD', name: 'USD' },
      { id: 'EURO', name: 'EURO' },
      { id: 'GBP', name: 'GBP' },
      { id: 'JPY', name: 'JPY' },
    ],
  };
}

export async function dbListTcEstimates({
  selBType = '2',
  periodFrom = '',
  periodTo = '',
  search = '',
  page = 1,
  pageSize = 10,
} = {}) {
  const pool = getPool();
  const hasTcInRecapJson = await probeTcInRecapJsonColumn(pool);
  const hasContractType = await ensureTcContractTypeColumn(pool);
  const params = [COMPANY_ID, selBType || '2'];
  let where = `
    chartering_estimate_tc_master.MCOMPANYID = ?
    AND vessel_imo_master.BUSINESSTYPEID = ?
    AND chartering_estimate_tc_master.SHEET_NO IS NULL
  `;

  const fromDate = parsePeriodDate(periodFrom);
  const toDate = parsePeriodDate(periodTo);
  if (fromDate) {
    where += ' AND DATE(chartering_estimate_tc_master.CP_DATE1) >= ?';
    params.push(fromDate);
  }
  if (toDate) {
    where += ' AND DATE(chartering_estimate_tc_master.CP_DATE1) <= ?';
    params.push(toDate);
  }
  if (search) {
    where += ` AND (
      vessel_imo_master.VESSEL_NAME LIKE ?
      OR chartering_estimate_tc_master.TC_NO LIKE ?
      OR chartering_estimate_tc_master.DEL_RANGE_PORT LIKE ?
      OR chartering_estimate_tc_master.RE_DEL_RANGE LIKE ?
    )`;
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }

  const countSql = `
    SELECT COUNT(*) AS total
    FROM chartering_estimate_tc_master
    INNER JOIN vessel_imo_master
      ON vessel_imo_master.VESSEL_IMO_ID = chartering_estimate_tc_master.VESSEL_IMO_ID
    WHERE ${where}
  `;
  const [[countRow]] = await pool.query(countSql, params);
  const recordsTotal = Number(countRow?.total || 0);
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 10));
  const offset = (safePage - 1) * safeSize;

  const hasTcInSelect = hasTcInRecapJson
    ? `CASE
             WHEN chartering_estimate_tc_master.TC_IN_RECAP_JSON IS NOT NULL
               AND TRIM(chartering_estimate_tc_master.TC_IN_RECAP_JSON) <> ''
             THEN 1 ELSE 0
           END AS HAS_TC_IN,`
    : '0 AS HAS_TC_IN,';
  const contractTypeSelect = hasContractType
    ? 'chartering_estimate_tc_master.CONTRACT_TYPE,'
    : 'NULL AS CONTRACT_TYPE,';

  const listSql = `
    SELECT TCOUTID,
           chartering_estimate_tc_master.VESSEL_TYPE,
           chartering_estimate_tc_master.EXCHANGE_RATE,
           chartering_estimate_tc_master.COMID,
           chartering_estimate_tc_master.PERIODID,
           ${contractTypeSelect}
           ${hasTcInSelect}
           vessel_imo_master.VESSEL_NAME,
           (SELECT SUM(TC_DAYS_EST) FROM chartering_tc_estimate_slave1
            WHERE chartering_tc_estimate_slave1.TCOUTID = chartering_estimate_tc_master.TCOUTID) AS TC_DAYS_EST,
           (SELECT SUM(TOTAL_REV_EST) FROM chartering_tc_estimate_slave1
            WHERE chartering_tc_estimate_slave1.TCOUTID = chartering_estimate_tc_master.TCOUTID) AS TOTAL_REV_EST,
           TC_NO, CP_DATE1, DWT_SUMMER_CP, DEL_RANGE_PORT, RE_DEL_RANGE, HIRE_FIX_PER
    FROM chartering_estimate_tc_master
    INNER JOIN vessel_imo_master
      ON vessel_imo_master.VESSEL_IMO_ID = chartering_estimate_tc_master.VESSEL_IMO_ID
    WHERE ${where}
    ORDER BY TCOUTID DESC
    LIMIT ? OFFSET ?
  `;
  const [rows] = await pool.query(listSql, [...params, safeSize, offset]);

  const statsSql = `
    SELECT
      chartering_estimate_tc_master.COMID,
      (SELECT SUM(TOTAL_REV_EST) FROM chartering_tc_estimate_slave1
       WHERE chartering_tc_estimate_slave1.TCOUTID = chartering_estimate_tc_master.TCOUTID) AS TOTAL_REV_EST
    FROM chartering_estimate_tc_master
    INNER JOIN vessel_imo_master
      ON vessel_imo_master.VESSEL_IMO_ID = chartering_estimate_tc_master.VESSEL_IMO_ID
    WHERE ${where}
  `;
  const [statRows] = await pool.query(statsSql, params);

  return {
    businessType: String(selBType || '2'),
    records: rows.map((row, index) => mapTcListRow(row, offset + index)),
    recordsTotal,
    page: safePage,
    pageSize: safeSize,
    stats: computeTcListStats(statRows),
  };
}

/**
 * Period-contract TC In seed (php/options.php?id=103 / loadPeriodDetails).
 * Used when calculate page has PERIODID but no saved chartering_tc_estimate_slave2 rows.
 */
export async function dbGetPeriodTcInDetails(periodId) {
  const pool = getPool();
  const id = String(periodId || '').trim();
  if (!id) return null;

  const [[period]] = await pool.query(
    `SELECT PERIODID, ADD_COMM, VESSEL_IMO_ID
     FROM period_contract_master WHERE PERIODID = ? LIMIT 1`,
    [id],
  ).catch(() => [[null]]);
  if (!period) return null;

  const isBlankDt = (value) => {
    if (!value) return true;
    const str = String(value);
    return str.startsWith('0000-00-00') || str.startsWith('1970-01-01');
  };

  const [hireRows] = await pool.query(
    `SELECT HIRE_FROM, HIRE_TO, HIRE_RATE, HIRE_DAYS
     FROM period_contract_master_slave4 WHERE PERIODID = ? ORDER BY PERIOD_SLAVEID ASC`,
    [id],
  ).catch(() => [[]]);

  const [bunkerRows] = await pool.query(
    `SELECT BUNKERGRADEID, BUNKER_DATE, BUNKER_QTY, BUNKER_AMT, BUNKER_PRICE, IDENTITY
     FROM period_contract_master_slave1 WHERE PERIODID = ? ORDER BY PERIOD_SLAVEID ASC`,
    [id],
  ).catch(() => [[]]);

  const [offHireRows] = await pool.query(
    `SELECT PERIOD_SLAVEID, OFF_REASON, OFF_FROM, OFF_TO,
            OFF_HIRE_DAYS, HIRE_RATE, OFF_HIRE
     FROM period_contract_master_slave2 WHERE PERIODID = ? ORDER BY PERIOD_SLAVEID ASC`,
    [id],
  ).catch(() => [[]]);

  const offHires = [];
  let bunkerOnOwner = 0;
  for (const row of offHireRows) {
    const [bunkers] = await pool.query(
      `SELECT BUNKERID, BUNKERQTY, BUNKERPRICE, BUNKERAMT, CHK_OWNER_ACCOUNT
       FROM period_contract_master_slave21
       WHERE PERIODID = ? AND PERIOD_SLAVEID = ?
       ORDER BY PERIOD_SUB_SLAVEID ASC`,
      [id, row.PERIOD_SLAVEID],
    ).catch(() => [[]]);
    const mappedBunkers = bunkers.map((b) => {
      const qty = Number(b.BUNKERQTY) || 0;
      const price = Number(b.BUNKERPRICE) || 0;
      const amount = Number(b.BUNKERAMT) || qty * price;
      const onOwner = String(b.CHK_OWNER_ACCOUNT) === '1';
      if (onOwner) bunkerOnOwner += amount;
      return {
        bunkerId: b.BUNKERID != null ? String(b.BUNKERID) : '',
        qty: b.BUNKERQTY != null ? String(b.BUNKERQTY) : '',
        price: b.BUNKERPRICE != null ? String(b.BUNKERPRICE) : '',
        amount: amount ? amount.toFixed(2) : '',
        onOwner,
      };
    });
    offHires.push({
      reason: row.OFF_REASON || '',
      from: isBlankDt(row.OFF_FROM) ? '' : formatDateTimeDMY(row.OFF_FROM),
      to: isBlankDt(row.OFF_TO) ? '' : formatDateTimeDMY(row.OFF_TO),
      days: row.OFF_HIRE_DAYS != null ? String(row.OFF_HIRE_DAYS) : '',
      hireRate: row.HIRE_RATE != null ? String(row.HIRE_RATE) : '',
      amount: row.OFF_HIRE != null ? String(row.OFF_HIRE) : '',
      bunkers: mappedBunkers,
    });
  }

  const mapBunker = (row) => ({
    bunkerId: row.BUNKERGRADEID != null ? String(row.BUNKERGRADEID) : '',
    bunkerDate: isBlankDt(row.BUNKER_DATE) ? '' : formatDateDMY(row.BUNKER_DATE),
    qty: row.BUNKER_QTY != null ? String(row.BUNKER_QTY) : '',
    price: row.BUNKER_PRICE != null ? String(row.BUNKER_PRICE) : '',
    amount: row.BUNKER_AMT != null ? String(row.BUNKER_AMT) : '',
  });

  const addComm = period.ADD_COMM != null ? String(period.ADD_COMM) : '';
  const hires = hireRows.map((row) => ({
    deliveryDate: isBlankDt(row.HIRE_FROM) ? '' : formatDateTimeDMY(row.HIRE_FROM),
    redeliveryDate: isBlankDt(row.HIRE_TO) ? '' : formatDateTimeDMY(row.HIRE_TO),
    voyageDays: row.HIRE_DAYS != null ? String(row.HIRE_DAYS) : '',
    dailyHire: row.HIRE_RATE != null ? String(row.HIRE_RATE) : '',
    addCommPct: addComm,
  }));

  return {
    periodId: id,
    hires: hires.length ? hires : [],
    deliveryBunkers: bunkerRows.filter((r) => String(r.IDENTITY || '').toUpperCase() === 'DEL').map(mapBunker),
    redeliveryBunkers: bunkerRows.filter((r) => String(r.IDENTITY || '').toUpperCase() === 'REDEL').map(mapBunker),
    offHires,
    bunkerOnOwner: bunkerOnOwner ? bunkerOnOwner.toFixed(2) : '',
  };
}

/**
 * One TC version for the TC Recap / calculate pages, which show its newest trip. `slave1Id` picks a trip
 * instead: the TC Ops worksheet edits and saves its first trip, so it must load that same trip's figures.
 */
export async function dbGetTcEstimate(tcOutId, { slave1Id = '' } = {}) {
  const pool = getPool();
  await probeTcInRecapJsonColumn(pool);
  await ensureTcContractTypeColumn(pool); // probe only — no DDL on read
  const [rows] = await pool.query(
    `SELECT * FROM chartering_estimate_tc_master
     WHERE MODULEID = ? AND MCOMPANYID = ? AND TCOUTID = ? LIMIT 1`,
    [MODULE_ID, COMPANY_ID, tcOutId],
  );
  if (!rows[0]) return null;

  let vesselName = '';
  if (rows[0].VESSEL_IMO_ID) {
    try {
      const [[vessel]] = await pool.query(
        `SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1`,
        [rows[0].VESSEL_IMO_ID],
      );
      vesselName = vessel?.VESSEL_NAME || '';
    } catch {
      vesselName = '';
    }
  }

  const bunkers = await loadMasterBunkers(pool, tcOutId);
  const consumptions = await loadTcSlave6Consumptions(pool, tcOutId);
  const [calcRows] = slave1Id
    ? await pool.query(
      `SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? AND TC_SLAVE1ID = ? LIMIT 1`,
      [tcOutId, slave1Id],
    )
    : await pool.query(
      `SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? ORDER BY TC_SLAVE1ID DESC LIMIT 1`,
      [tcOutId],
    );
  if (slave1Id && !calcRows[0]) {
    // Never fall back to another trip: the caller would show, then save, the wrong trip's figures.
    const error = new Error('TC trip not found on this estimate.');
    error.status = 404;
    throw error;
  }
  const calc = mapCalcRow(calcRows[0] || null);
  const extras = await loadCalcExtras(pool, calcRows[0]?.TC_SLAVE1ID);
  const split = splitTcPeriodExtensions(
    { hirePeriods: extras.hirePeriods, offHires: extras.offHires },
    rows[0][TC_PERIOD_EXT_COLUMN],
  );
  // Fixture note always uses slave4. Calc page uses slave5 when present (PHP $num != 0), else slave4.
  const detail = mapTcDetail(rows[0], {
    vesselName,
    deliveryBunkers: bunkers.deliveryBunkers,
    redeliveryBunkers: bunkers.redeliveryBunkers,
    foConsumptions: consumptions.foConsumptions,
    doConsumptions: consumptions.doConsumptions,
    calc: {
      ...calc,
      deliveryBunkers: extras.calcBunkersDel,
      redeliveryBunkers: extras.calcBunkersRedel,
      ilohcAmt: calc.ilohcAmt || (rows[0].ILOHC_USD != null ? String(rows[0].ILOHC_USD) : ''),
      cveMonth: calc.cveMonth || (rows[0].CVE_MONTH != null ? String(rows[0].CVE_MONTH) : ''),
    },
    otherIncome: extras.otherIncome,
    otherExpenses: extras.otherExpenses,
    offHires: split.offHires,
    hirePeriods: split.hirePeriods,
    itinerary: extras.itinerary,
    itineraryExpenses: extras.itineraryExpenses,
    tcInExpenses: storedTcInExpenses(rows[0], calc, extras.tcInExpenses),
  });
  return { ...detail, tcPeriodExtensions: split.tcPeriodExtensions };
}

/** Stored Hire Recap: JSON snapshot first, else relational TC In slaves + slave1 TC_* scalars. */
function storedTcInExpenses(master, calc, slaveTcIn) {
  const fromJson = parseTcInRecapJson(master.TC_IN_RECAP_JSON);
  const fromSlaves = slaveTcIn
    ? {
        ...slaveTcIn,
        cpDate: calc.tcCpDate || formatDateDMY(master.CP_DATE1),
        contractRef: calc.tcCpNumber || master.TC_NO || '',
        deliveryPort: calc.tcDeliveryPort || master.DEL_RANGE_PORT || '',
        redeliveryPort: calc.tcRedeliveryPort || master.RE_DEL_RANGE || '',
        offHireCveMonth: calc.tcOffHireCveMonth || '',
        offHireCveAmt: calc.tcOffHireCveAmt || '',
        bunkerOnOwner: calc.tcBunkerOnOwner || '',
        lessOffHire: calc.tcLessOffHire || '',
        ilohc: calc.tcIlohc || '',
        awrpCost: calc.awrpCost || '',
        finalHireage: calc.tcFinalHireage || '',
        finalVendor: calc.tcFinalVendor || '',
      }
    : null;
  if (fromJson) {
    return {
      ...(fromSlaves || {}),
      ...fromJson,
      // Prefer JSON hire/bunker/off-hire when present; keep calc scalars as fallback.
      finalHireage: fromJson.finalHireage ?? fromSlaves?.finalHireage ?? calc.tcFinalHireage ?? '',
      finalVendor: fromJson.finalVendor ?? fromSlaves?.finalVendor ?? calc.tcFinalVendor ?? '',
    };
  }
  return fromSlaves;
}

/** TC Cost Sheet GET: the TC-In section of a master + trip slave1, read as dbGetTcEstimate does. */
export async function dbLoadTcInExpenses(pool, master, slave1Row = null) {
  if (!master) return null;
  const extras = await loadCalcExtras(pool, slave1Row?.TC_SLAVE1ID);
  return storedTcInExpenses(master, mapCalcRow(slave1Row || null), extras.tcInExpenses);
}

export async function dbCreateTcEstimate(body = {}, upload = {}) {
  const pool = getPool();
  const hasEstimateNo = await ensureTcEstimateNoColumn(pool);
  const hasAttachments = await ensureTcAttachmentColumns(pool);
  if (!(await probeTcInRecapJsonColumn(pool))) {
    const err = new Error('TC_IN_RECAP_JSON column unavailable — boot migration required.');
    err.status = 503;
    throw err;
  }
  await requireTcContractTypeSchema(pool);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let payload = withEstimateNo(masterPayload(body), body, hasEstimateNo);
    // Draft create always starts as tcout. Calculate sets authoritative mode + children atomically.
    // Date defaults to today, as Bainbridge addtcestimate.php:155 does.
    payload = {
      ...payload,
      TC_DATE: tcDateForSave(body.tcDate) ?? todayDbDate(),
      CONTRACT_TYPE: 'tcout',
    };
    if (hasAttachments) {
      const attachmentFields = resolveAttachmentFields(body, upload);
      if (attachmentFields) {
        payload = { ...payload, ...attachmentFields };
      }
    }
    const columns = Object.keys(payload);
    const values = Object.values(payload);
    const [result] = await connection.query(
      `INSERT INTO chartering_estimate_tc_master
       (MODULEID, MCOMPANYID, UPDATE_ON_DATE, ${columns.join(', ')})
       VALUES (?, ?, NOW(), ${columns.map(() => '?').join(', ')})`,
      [MODULE_ID, COMPANY_ID, ...values],
    );
    const tcOutId = result.insertId;
    await replaceMasterBunkers(
      connection,
      tcOutId,
      body.deliveryBunkers || [],
      body.redeliveryBunkers || [],
    );
    await connection.commit();
    return { msg: 0, tcOutId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbUpdateTcEstimate(tcOutId, body = {}, upload = {}) {
  const pool = getPool();
  await requireTcContractTypeSchema(pool);
  const hasEstimateNo = await ensureTcEstimateNoColumn(pool);
  const hasAttachments = await ensureTcAttachmentColumns(pool);
  // CONTRACT_TYPE + TC_IN_RECAP_JSON are intentionally NOT written here.
  // Fixture save always follows with calculate; mode/JSON/finance/children must
  // commit in one calculate transaction so a failed calc cannot leave mode flipped.
  // Stale baseContractType is checked under the master-row lock before any mutation.
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.query(
      hasAttachments
        ? `SELECT TCOUTID, ATTACHMENT, ATTACHMENT_NAME, CONTRACT_TYPE
           FROM chartering_estimate_tc_master
           WHERE MODULEID = ? AND MCOMPANYID = ? AND TCOUTID = ?
           LIMIT 1
           FOR UPDATE`
        : `SELECT TCOUTID, CONTRACT_TYPE
           FROM chartering_estimate_tc_master
           WHERE MODULEID = ? AND MCOMPANYID = ? AND TCOUTID = ?
           LIMIT 1
           FOR UPDATE`,
      [MODULE_ID, COMPANY_ID, tcOutId],
    );
    if (!existing[0]) {
      await connection.rollback();
      return null;
    }
    if (
      body.baseContractType != null
      && String(body.baseContractType).trim() !== ''
    ) {
      const base = normalizeContractType(body.baseContractType);
      const current = normalizeContractType(existing[0].CONTRACT_TYPE);
      if (base && current && base !== current) {
        const err = new Error(
          `Contract type changed since load (was ${base}, now ${current}). Reload and retry.`,
        );
        err.status = 409;
        throw err;
      }
    }
    let payload = withEstimateNo(masterPayload(body), body, hasEstimateNo);
    // Date is editable on Edit (Bainbridge updatetcestimate.php:151); a save without one keeps the stored date.
    const tcDate = tcDateForSave(body.tcDate);
    if (tcDate) payload = { ...payload, TC_DATE: tcDate };
    if (hasAttachments) {
      const attachmentFields = resolveAttachmentFields(
        {
          ...body,
          keepAttachment: body.keepAttachment != null
            ? body.keepAttachment
            : (existing[0].ATTACHMENT || ''),
          keepAttachmentName: body.keepAttachmentName != null
            ? body.keepAttachmentName
            : (existing[0].ATTACHMENT_NAME || ''),
        },
        upload,
      );
      if (attachmentFields) {
        payload = { ...payload, ...attachmentFields };
      }
    }
    const sets = Object.keys(payload).map((col) => `${col} = ?`).join(', ');
    await connection.query(
      `UPDATE chartering_estimate_tc_master
       SET ${sets}, UPDATE_ON_DATE = NOW()
       WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [...Object.values(payload), tcOutId, MODULE_ID, COMPANY_ID],
    );
    await replaceMasterBunkers(
      connection,
      tcOutId,
      body.deliveryBunkers || [],
      body.redeliveryBunkers || [],
    );
    await connection.commit();
    return { msg: 0, tcOutId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function replaceCalcChildren(connection, slave1Id, body = {}) {
  // Add Period (Extension) rows are saved after Period 1's rows, so Legacy screens and hire invoices see them.
  const extensions = normalizeTcPeriodExtensions(body.tcPeriodExtensions);
  const replaceIncome = Object.prototype.hasOwnProperty.call(body, 'otherIncome');
  const replaceExpenses = Object.prototype.hasOwnProperty.call(body, 'otherExpenses');
  const replaceOffHires = Object.prototype.hasOwnProperty.call(body, 'offHires');
  const replaceTcIn = Object.prototype.hasOwnProperty.call(body, 'tcInExpenses');
  const hasHirePeriods = Object.prototype.hasOwnProperty.call(body, 'hirePeriods')
    || Object.prototype.hasOwnProperty.call(body.calc || {}, 'hirePeriods');
  const hasItinerary = Object.prototype.hasOwnProperty.call(body, 'itinerary')
    || Object.prototype.hasOwnProperty.call(body, 'itineraryExpenses');

  // STATUS-scoped deletes so income-only / expense-only payloads cannot wipe the other.
  if (replaceIncome) {
    await connection.query(
      'DELETE FROM chartering_estimate_tc_slave2 WHERE TC_SLAVE1ID = ? AND STATUS = 1',
      [slave1Id],
    );
  }
  if (replaceExpenses) {
    await connection.query(
      'DELETE FROM chartering_estimate_tc_slave2 WHERE TC_SLAVE1ID = ? AND STATUS = 2',
      [slave1Id],
    );
  }
  if (replaceOffHires) {
    await connection.query('DELETE FROM chartering_estimate_tc_slave3 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  }
  // Rebuild calc bunkers only when calc bunker grids or off-hire bunkers are in the payload.
  const replaceCalcBunkers = replaceOffHires
    || Object.prototype.hasOwnProperty.call(body, 'deliveryBunkers')
    || Object.prototype.hasOwnProperty.call(body.calc || {}, 'deliveryBunkers')
    || Object.prototype.hasOwnProperty.call(body, 'redeliveryBunkers')
    || Object.prototype.hasOwnProperty.call(body.calc || {}, 'redeliveryBunkers');
  if (replaceCalcBunkers) {
    // OFF<n> rows belong to the off-hire rows: keep them unless the off-hire rows are rewritten too.
    await connection.query(
      replaceOffHires
        ? 'DELETE FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ?'
        : "DELETE FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ? AND COALESCE(IDENTITY, '') NOT LIKE 'OFF%'",
      [slave1Id],
    );
  }
  // Optional itinerary/period tables — soft-skip only when table/column missing.
  if (hasHirePeriods) {
    await queryOptionalItinerary(connection, 'DELETE FROM chartering_estimate_tc_slave8 WHERE TC_SLAVE1ID = ?', [slave1Id]);
  }
  if (hasItinerary) {
    await deleteTcItineraryRows(connection, slave1Id);
  }

  // Required TC In child tables when present in schema: never silently skip writes.
  const hasTcInHireTable = await tableExists(connection, 'chartering_tc_estimate_slave2');
  const hasTcInBunkerTable = await tableExists(connection, 'chartering_tc_estimate_slave3');
  const hasTcInOffHireTable = await tableExists(connection, 'chartering_tc_estimate_slave4');
  if (replaceTcIn) {
    if (hasTcInHireTable) {
      await connection.query('DELETE FROM chartering_tc_estimate_slave2 WHERE TC_SLAVE1ID = ?', [slave1Id]);
    }
    if (hasTcInBunkerTable) {
      await connection.query('DELETE FROM chartering_tc_estimate_slave3 WHERE TC_SLAVE1ID = ?', [slave1Id]);
    }
    if (hasTcInOffHireTable) {
      await connection.query('DELETE FROM chartering_tc_estimate_slave4 WHERE TC_SLAVE1ID = ?', [slave1Id]);
    }
  }
  if (await tableExists(connection, 'chartering_tc_estimate_slave5')) {
    await connection.query('DELETE FROM chartering_tc_estimate_slave5 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
  }

  if (replaceIncome) {
    // Legacy parity: STATUS=1 rows are undifferentiated revenue (no ACCOUNT_TYPE discriminator).
    for (const row of body.otherIncome || []) {
      if (!row.amount && !row.description) continue;
      await connection.query(
        `INSERT INTO chartering_estimate_tc_slave2
         (TC_SLAVE1ID, DESCRIPTION, OTHER_AMT, STATUS) VALUES (?, ?, ?, 1)`,
        [slave1Id, nullIfEmpty(row.description), nullIfEmpty(row.amount)],
      );
    }
  }
  if (replaceExpenses) {
    // DESCRIPTION = owner-related cost code, EXPENSETYPEID = expense type, OTHER_EXP_VENDOR = vendor
    // (Legacy selExpOwnerRelated / selExpenseType / selOthExpVendor, functions_internal_user_dryout.inc.php:25306).
    for (const row of body.otherExpenses || []) {
      if (!row.amount && !row.description) continue;
      await connection.query(
        `INSERT INTO chartering_estimate_tc_slave2
         (TC_SLAVE1ID, EXPENSETYPEID, DESCRIPTION, CHK_ADDTTL, OTHER_AMT, OTHER_EXP_VENDOR, STATUS)
         VALUES (?, ?, ?, ?, ?, ?, 2)`,
        [
          slave1Id,
          nullIfEmpty(row.expenseTypeId),
          nullIfEmpty(row.description),
          (row.addToTotal === true || row.addToTotal === 1) ? 1 : 0,
          nullIfEmpty(row.amount),
          nullIfEmpty(row.vendor),
        ],
      );
    }
  }
  // OFF<n> bunker rows are numbered by the saved off-hire rows, which is how the loaders read them back.
  // Extension off-hire rows follow Period 1's, from the same filtered list the extension JSON records.
  const savedOffHires = [...(body.offHires || []), ...extensions.flatMap((p) => p.offHires)]
    .filter((row) => !isBlankOffHireRow(row));
  if (replaceOffHires) {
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
  }

  if (replaceCalcBunkers) {
    const offHireBunkerRows = replaceOffHires ? offHireBunkerInserts(savedOffHires) : [];
    const calcBunkers = [
      ...(body.calc?.deliveryBunkers || body.deliveryBunkers || []).map((r) => ({ ...r, identity: 'DEL' })),
      ...(body.calc?.redeliveryBunkers || body.redeliveryBunkers || []).map((r) => ({ ...r, identity: 'REDEL' })),
      ...offHireBunkerRows,
    ];
    for (const row of calcBunkers) {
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
  }

  if (hasHirePeriods) {
    const hirePeriods = [
      ...(body.hirePeriods || body.calc?.hirePeriods || []),
      ...extensions.flatMap((p) => p.hirePeriods),
    ];
    let skipHirePeriods = false;
    for (const row of hirePeriods) {
      if (skipHirePeriods) break;
      if (!row.delDate && !row.reDelDate && !row.hireRate) continue;
      const inserted = await queryOptionalItinerary(
        connection,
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
          nullIfEmpty(row.randomId) || String(Math.floor(10000 + Math.random() * 90000)),
        ],
      );
      if (inserted == null) {
        // Without slave8 the extension rows would be counted and recorded in the JSON but not stored.
        if (extensions.some((p) => p.hirePeriods.length)) {
          throw new Error('chartering_estimate_tc_slave8 is unavailable; Add Period (Extension) trips cannot be saved.');
        }
        skipHirePeriods = true;
      }
    }
  }

  if (hasItinerary) {
    await insertTcItineraryRows(connection, slave1Id, body);
  }

  if (replaceTcIn) {
    const tcIn = body.tcInExpenses || {};
    // Extension legs carry their period's terms (Legacy legs have their own AD Comm, brokerage, CVE, ballast).
    const tcInExtensions = (tcIn.periods || []).slice(1);
    if (hasTcInHireTable) {
      for (const row of [...(tcIn.hires || []), ...tcInExtensions.flatMap((p) => p.hires || [])]) {
        if (!row.deliveryDate && !row.redeliveryDate && !row.dailyHire) continue;
        await connection.query(
          `INSERT INTO chartering_tc_estimate_slave2
           (TC_SLAVE1ID, RANDOMID, TC_DELIVERY_DATE, TC_REDELIVERY_DATE, TC_RATE, TD_DAYS,
            HIERAGE, BALLAST_BONUS, GROSS_HIERAGE, ADD_COMM, ADD_COMM_AMT, ADD_COMM_VENDOR,
            BROKERAGE_COMM, BROKERAGE_COMM_AMT, BRO_COMM_VENDOR, NET_HIERAGE, CVE_MONTH, CVE_AMOUNT)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            slave1Id,
            nullIfEmpty(row.randomId) || String(Math.floor(10000 + Math.random() * 90000)),
            toDbDate(row.deliveryDate, true),
            toDbDate(row.redeliveryDate, true),
            nullIfEmpty(row.dailyHire),
            nullIfEmpty(row.voyageDays),
            nullIfEmpty(row.hireage),
            nullIfEmpty(row.ballastBonus),
            nullIfEmpty(row.grossHireage),
            nullIfEmpty(row.addCommPct),
            nullIfEmpty(row.addCommAmt),
            nullIfEmpty(row.addCommVendor),
            nullIfEmpty(row.brokerCommPct),
            nullIfEmpty(row.brokerCommAmt),
            nullIfEmpty(row.brokerVendor),
            nullIfEmpty(row.nettHireage),
            nullIfEmpty(row.cveMonth),
            nullIfEmpty(row.cveAmt),
          ],
        );
      }
    }

    if (hasTcInBunkerTable) {
      const bunkerStyle = await detectTcInBunkerColumnStyle(connection);
      let tcInBunkerHasAmount = bunkerStyle === 'bunker_prefixed';
      if (bunkerStyle !== 'bunker_prefixed') {
        try {
          const [cols] = await connection.query(
            `SHOW COLUMNS FROM chartering_tc_estimate_slave3 LIKE 'AMOUNT'`,
          );
          tcInBunkerHasAmount = cols.length > 0;
        } catch {
          tcInBunkerHasAmount = false;
        }
      }
      const tcInBunkers = [
        ...(tcIn.deliveryBunkers || []).map((r) => ({ ...r, identity: 'DEL' })),
        ...(tcIn.redeliveryBunkers || []).map((r) => ({ ...r, identity: 'REDEL' })),
      ];
      for (const row of tcInBunkers) {
        if (!row.bunkerId && !row.qty) continue;
        const amount = nullIfEmpty(
          row.amount || String((Number(row.qty) || 0) * (Number(row.price) || 0)),
        );
        if (bunkerStyle === 'bunker_prefixed') {
          await connection.query(
            `INSERT INTO chartering_tc_estimate_slave3
             (TC_SLAVE1ID, BUNKERID, BUNKER_AMT, BUNKER_DATE, BUNKER_QTY, BUNKER_PRICE, IDENTIFY)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              slave1Id,
              nullIfEmpty(row.bunkerId),
              amount,
              toDbDate(row.bunkerDate),
              nullIfEmpty(row.qty),
              nullIfEmpty(row.price),
              row.identity,
            ],
          );
        } else if (tcInBunkerHasAmount) {
          await connection.query(
            `INSERT INTO chartering_tc_estimate_slave3
             (TC_SLAVE1ID, BUNKERID, AMOUNT, BUNKER_DATE, QTY, PRICE, IDENTIFY)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              slave1Id,
              nullIfEmpty(row.bunkerId),
              amount,
              toDbDate(row.bunkerDate),
              nullIfEmpty(row.qty),
              nullIfEmpty(row.price),
              row.identity,
            ],
          );
        } else {
          await connection.query(
            `INSERT INTO chartering_tc_estimate_slave3
             (TC_SLAVE1ID, BUNKERID, BUNKER_DATE, QTY, PRICE, IDENTIFY)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              slave1Id,
              nullIfEmpty(row.bunkerId),
              toDbDate(row.bunkerDate),
              nullIfEmpty(row.qty),
              nullIfEmpty(row.price),
              row.identity,
            ],
          );
        }
      }
    }

    if (hasTcInOffHireTable) {
      for (const row of [...(tcIn.offHires || []), ...tcInExtensions.flatMap((p) => p.offHires || [])]) {
        if (isBlankOffHireRow(row)) continue;
        await connection.query(
          `INSERT INTO chartering_tc_estimate_slave4
           (TC_SLAVE1ID, OFFHIRE_REASON, OFF_HIRE_FROM, OFF_HIRE_TO, OFF_HIRE_DAYS, OFF_HIRE_RATE, OF_HIRE_AMT, RANDOMID)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            slave1Id,
            nullIfEmpty(row.reason),
            toDbDate(row.from, true),
            toDbDate(row.to, true),
            nullIfEmpty(row.days),
            nullIfEmpty(row.hireRate),
            nullIfEmpty(row.amount),
            nullIfEmpty(row.randomId) || String(Math.floor(10000 + Math.random() * 90000)),
          ],
        );
      }
    }
  }
}

/** Relational-only Hire Recap: TC In slaves + the prior slave1 TC_* scalars. */
async function loadRelationalTcIn(connection, slave1Id, priorSlave1) {
  if (!slave1Id) return null;
  const extras = await loadCalcExtras(connection, slave1Id);
  if (!extras?.tcInExpenses) return null;
  return {
    ...extras.tcInExpenses,
    finalHireage: extras.tcInExpenses.finalHireage
      || (priorSlave1?.TC_FINAL_HIERAGE != null ? String(priorSlave1.TC_FINAL_HIERAGE) : ''),
    finalVendor: extras.tcInExpenses.finalVendor
      || (priorSlave1?.TC_FINAL_HIERAGE_VENDOR != null ? String(priorSlave1.TC_FINAL_HIERAGE_VENDOR) : ''),
    offHireCveMonth: priorSlave1?.TC_CVE_MONTH_OFFHIRE != null ? String(priorSlave1.TC_CVE_MONTH_OFFHIRE) : '',
    offHireCveAmt: priorSlave1?.TC_CVE_AMOUNT_OFFHIRE != null ? String(priorSlave1.TC_CVE_AMOUNT_OFFHIRE) : '',
    bunkerOnOwner: priorSlave1?.TC_BUNKERS_ON_OWNER != null ? String(priorSlave1.TC_BUNKERS_ON_OWNER) : '',
    lessOffHire: priorSlave1?.TC_OFF_HIRE != null ? String(priorSlave1.TC_OFF_HIRE) : '',
    ilohc: priorSlave1?.TXT_ILOHC_TC != null ? String(priorSlave1.TXT_ILOHC_TC) : '',
    awrpCost: priorSlave1?.AWRPCOST != null ? String(priorSlave1.AWRPCOST) : '',
  };
}

/**
 * TC Cost Sheet TC-In section (Legacy insertTCCostSheetDetails,
 * functions_internal_user_dryout.inc.php:24891): same contract-type, Hire Recap and canonical
 * hireage rules as dbSaveTcCalculation. Call inside the cost-sheet transaction before the trip
 * slave1 write; returns the slave1 TC_* columns and the recap to persist afterwards.
 */
export async function resolveCostSheetTcIn(connection, {
  tcOutId,
  priorSlave1Id = null,
  contractType,
  hasTcInKey = false,
  tcInExpenses,
  calc = {},
} = {}) {
  const [masters] = await connection.query(
    `SELECT CONTRACT_TYPE, TC_IN_RECAP_JSON
     FROM chartering_estimate_tc_master
     WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1
     FOR UPDATE`,
    [tcOutId, MODULE_ID, COMPANY_ID],
  );
  const master = masters[0] || {};
  const mode = resolveContractTypeForWrite({ contractType }, master.CONTRACT_TYPE);
  const isTcInOut = mode === 'tcinout';
  await connection.query(
    `UPDATE chartering_estimate_tc_master
     SET CONTRACT_TYPE = ?
     WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
    [mode, tcOutId, MODULE_ID, COMPANY_ID],
  );

  const dormantJson = parseTcInRecapJson(master.TC_IN_RECAP_JSON);
  const preserveDormant = shouldPreserveStoredDormantJson({
    priorMode: normalizeContractType(master.CONTRACT_TYPE),
    bodyHasTcInKey: hasTcInKey,
    dormantJson,
  });
  let priorSlave1 = null;
  if (priorSlave1Id) {
    const [rows] = await connection.query(
      `SELECT * FROM chartering_tc_estimate_slave1 WHERE TC_SLAVE1ID = ? AND TCOUTID = ? LIMIT 1`,
      [priorSlave1Id, tcOutId],
    );
    priorSlave1 = rows[0] || null;
  }
  const relationalTcIn = await loadRelationalTcIn(connection, priorSlave1?.TC_SLAVE1ID, priorSlave1);
  const snapshotSource = dormantJson || relationalTcIn;

  const authoritativeEdit = isTcInOut && hasTcInKey && isAuthoritativeTcInEdit(tcInExpenses);
  const resolved = isTcInOut
    ? resolveTcInExpensesForWrite({
      bodyTcIn: hasTcInKey ? tcInExpenses : undefined,
      dormantJson: snapshotSource,
    })
    : null;
  const ignoreBodyFinalHireage = hasTcInKey && (
    tcInExpenses?.recapSource === 'synthetic'
    || (!authoritativeEdit && isNonRetainedTcInRecap(tcInExpenses))
  );
  const retainedSnapshot = snapshotSource && !isNonRetainedTcInRecap(snapshotSource)
    ? snapshotSource
    : null;
  const hireage = resolveActiveTcInHireage({
    isTcInOut,
    bodyFinalHireage: tcInExpenses?.finalHireage,
    ignoreBodyFinalHireage,
    calcFinalHireage: calc.tcFinalHireage,
    jsonFinalHireage: retainedSnapshot?.finalHireage,
    tcInExpenses: resolved,
    authoritativeEdit,
  });

  let dormant = null;
  if (!isTcInOut && !preserveDormant) {
    const candidate = hasTcInKey && isAuthoritativeTcInEdit(tcInExpenses)
      ? tcInExpenses
      : resolveTcInExpensesForWrite({
        bodyTcIn: hasTcInKey ? tcInExpenses : undefined,
        dormantJson: snapshotSource,
      });
    if (candidate != null && !isNonRetainedTcInRecap(candidate)) {
      dormant = withCanonicalTcInFinalHireage(candidate);
    }
  }

  // Columns the Legacy cost-sheet slave1 INSERT writes (:24891); it has no AWRPCOST.
  const pick = (calcKey, recapKey) => (isTcInOut ? nullIfEmpty(calc[calcKey] || resolved?.[recapKey]) : null);
  return {
    contractType: mode,
    fields: {
      TC_CP_DATE: toDbDate(calc.tcCpDate || resolved?.cpDate),
      TC_PORT_DELIVERY: nullIfEmpty(calc.tcDeliveryPort),
      TC_PORT_REDELIVERY: nullIfEmpty(calc.tcRedeliveryPort),
      TC_CP_NUMBER: nullIfEmpty(calc.tcCpNumber),
      TC_FINAL_HIERAGE: isTcInOut ? String(hireage) : '0',
      TC_FINAL_HIERAGE_VENDOR: pick('tcFinalVendor', 'finalVendor'),
      TC_CVE_MONTH_OFFHIRE: pick('tcOffHireCveMonth', 'offHireCveMonth'),
      TC_CVE_AMOUNT_OFFHIRE: pick('tcOffHireCveAmt', 'offHireCveAmt'),
      TC_BUNKERS_ON_OWNER: pick('tcBunkerOnOwner', 'bunkerOnOwner'),
      TC_OFF_HIRE: pick('tcLessOffHire', 'lessOffHire'),
      TXT_ILOHC_TC: pick('tcIlohc', 'ilohc'),
    },
    activeTcInExpenses: isTcInOut ? withCanonicalTcInFinalHireage(resolved, hireage) : null,
    dormantTcInExpenses: dormant,
  };
}

/** After the trip slave1 write: TC In child rows (:25035-25130) and the Hire Recap JSON. */
export async function persistCostSheetTcIn(connection, tcOutId, slave1Id, resolved) {
  if (resolved.dormantTcInExpenses != null) {
    const ok = await persistTcInRecapJson(connection, tcOutId, resolved.dormantTcInExpenses);
    if (!ok) throw new Error('Failed to persist dormant TC In Hire Recap JSON before deactivating.');
  }
  // TC Out passes null, which clears the TC In child rows as the estimate save does.
  await replaceCalcChildren(connection, slave1Id, { tcInExpenses: resolved.activeTcInExpenses });
  if (resolved.activeTcInExpenses != null) {
    const ok = await persistTcInRecapJson(connection, tcOutId, resolved.activeTcInExpenses);
    if (!ok) throw new Error('Failed to persist TC In Hire Recap JSON.');
  }
}

export async function dbSaveTcCalculation(tcOutId, body = {}) {
  const pool = getPool();
  await requireTcContractTypeSchema(pool);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Lock master row for atomic mode + financial transition.
    const [masters] = await connection.query(
      `SELECT TCOUTID, HIRE_FIX_PER, EXCHANGE_RATE, ADD_COMM, BROKER_COMM, CONTRACT_TYPE, PERIODID,
              TC_IN_RECAP_JSON
       FROM chartering_estimate_tc_master
       WHERE MODULEID = ? AND MCOMPANYID = ? AND TCOUTID = ?
       LIMIT 1
       FOR UPDATE`,
      [MODULE_ID, COMPANY_ID, tcOutId],
    );
    if (!masters[0]) {
      await connection.rollback();
      return null;
    }

    const contractType = resolveContractTypeForWrite(
      { contractType: body.contractType },
      masters[0].CONTRACT_TYPE,
    );
    const isTcInOut = contractType === 'tcinout';
    await connection.query(
      `UPDATE chartering_estimate_tc_master
       SET CONTRACT_TYPE = ?
       WHERE TCOUTID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [contractType, tcOutId, MODULE_ID, COMPANY_ID],
    );

    const calcInput = { ...(body.calc || body) };
    if (!calcInput.dailyGrossHire) {
      const rate = Number(masters[0].EXCHANGE_RATE);
      const exchange = Number.isFinite(rate) && rate !== 0 ? rate : 1;
      calcInput.dailyGrossHire = String(Number(masters[0].HIRE_FIX_PER || 0) * exchange);
    }
    if (calcInput.addCommPct == null || calcInput.addCommPct === '') {
      calcInput.addCommPct = masters[0].ADD_COMM != null ? String(masters[0].ADD_COMM) : '0';
    }
    if (calcInput.brokerCommPct == null || calcInput.brokerCommPct === '') {
      calcInput.brokerCommPct = masters[0].BROKER_COMM != null ? String(masters[0].BROKER_COMM) : '0';
    }
    if (!calcInput.hirePeriods?.length && body.hirePeriods?.length) {
      calcInput.hirePeriods = body.hirePeriods;
    }
    if (!calcInput.offHires?.length && body.offHires?.length) {
      calcInput.offHires = body.offHires;
    }
    // Only the TC Recap page edits extensions. Any other save (Calculate page, a stale tab) keeps the stored ones,
    // and their rows are written back after the body's rows.
    const bodyHasExtensions = Object.prototype.hasOwnProperty.call(body, 'tcPeriodExtensions');
    const extensions = bodyHasExtensions
      ? normalizeTcPeriodExtensions(body.tcPeriodExtensions)
      : await readStoredTcPeriodExtensions(connection, tcOutId);
    calcInput.extensionPeriods = tcExtensionCalcInputs(extensions);
    // Optimistic concurrency: reject stale Calculate saves that would flip a newer mode.
    if (
      body.baseContractType != null
      && String(body.baseContractType).trim() !== ''
    ) {
      const base = normalizeContractType(body.baseContractType);
      const current = normalizeContractType(masters[0].CONTRACT_TYPE);
      if (base && current && base !== current) {
        const err = new Error(
          `Contract type changed since load (was ${base}, now ${current}). Reload and retry.`,
        );
        err.status = 409;
        throw err;
      }
    }

    const priorMode = normalizeContractType(masters[0].CONTRACT_TYPE);
    const dormantJson = parseTcInRecapJson(masters[0].TC_IN_RECAP_JSON);
    const bodyHasTcInKey = Object.prototype.hasOwnProperty.call(body, 'tcInExpenses');
    const preserveDormant = shouldPreserveStoredDormantJson({
      priorMode,
      bodyHasTcInKey,
      dormantJson,
    });

    const [existing] = await connection.query(
      `SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? LIMIT 1`,
      [tcOutId],
    );
    let slave1Id = existing[0]?.TC_SLAVE1ID;
    const priorSlave1 = existing[0] || null;

    // Hydrate relational-only recap before any child replacement (active or deactivate).
    const relationalTcIn = await loadRelationalTcIn(connection, slave1Id, priorSlave1);
    const snapshotSource = dormantJson || relationalTcIn;

    const authoritativeEdit = isTcInOut && bodyHasTcInKey && isAuthoritativeTcInEdit(body.tcInExpenses);
    let resolvedTcInExpenses = null;
    if (isTcInOut) {
      resolvedTcInExpenses = resolveTcInExpensesForWrite({
        bodyTcIn: bodyHasTcInKey ? body.tcInExpenses : undefined,
        dormantJson: snapshotSource,
      });
    }
    // Rejected synthetic / phantom body must not feed hireage via raw scalar.
    const ignoreBodyFinalHireage = bodyHasTcInKey && (
      body.tcInExpenses?.recapSource === 'synthetic'
      || (!authoritativeEdit && isNonRetainedTcInRecap(body.tcInExpenses))
    );
    const retainedSnapshot = snapshotSource && !isNonRetainedTcInRecap(snapshotSource)
      ? snapshotSource
      : null;

    // Effective expense/income arrays: omitted keys keep stored rows for totals.
    let effectiveOtherIncome = Array.isArray(body.otherIncome) ? body.otherIncome : null;
    let effectiveOtherExpenses = Array.isArray(body.otherExpenses) ? body.otherExpenses : null;
    if ((effectiveOtherIncome == null || effectiveOtherExpenses == null) && slave1Id) {
      const extrasForTotals = await loadCalcExtras(connection, slave1Id);
      if (effectiveOtherIncome == null) effectiveOtherIncome = extrasForTotals.otherIncome || [];
      if (effectiveOtherExpenses == null) effectiveOtherExpenses = extrasForTotals.otherExpenses || [];
    }
    effectiveOtherIncome = effectiveOtherIncome || [];
    effectiveOtherExpenses = effectiveOtherExpenses || [];

    calcInput.otherIncome = sumChartererOtherIncome(effectiveOtherIncome);

    const activeTcInHireage = resolveActiveTcInHireage({
      isTcInOut,
      bodyFinalHireage: body.tcInExpenses?.finalHireage,
      ignoreBodyFinalHireage,
      calcFinalHireage: calcInput.tcFinalHireage,
      jsonFinalHireage: retainedSnapshot?.finalHireage,
      // Do not fall back to phantom snapshotSource when resolve returned null.
      tcInExpenses: resolvedTcInExpenses,
      authoritativeEdit,
    });
    calcInput.tcFinalHireage = String(activeTcInHireage);
    calcInput.totalExp = String(computeVoyageExpenseTotal(
      effectiveOtherExpenses,
      effectiveOtherIncome,
      activeTcInHireage,
    ));

    const totals = calcTcTotals(calcInput);
    const merged = { ...calcInput, ...totals, totalExp: calcInput.totalExp, tcFinalHireage: calcInput.tcFinalHireage };
    const firstPeriod = (merged.hirePeriods || [])[0] || {};
    const fields = {
      TRIP_TC_EST: nullIfEmpty(merged.tripTc),
      PERIOD_TC_EST: nullIfEmpty(merged.period),
      NO_OF_TRIP_EST: nullIfEmpty(merged.noOfTrip),
      CP_DATE_EST: toDbDate(merged.cpDate),
      CP_TYPE_EST: nullIfEmpty(merged.cpType),
      CHARTERERS_EST: nullIfEmpty(merged.charterers),
      DEL_DATE_EST: toDbDate(firstPeriod.delDate || merged.delDate, true),
      REDEL_DATE_EST: toDbDate(firstPeriod.reDelDate || merged.reDelDate, true),
      DEL_HFO_MT_EST: nullIfEmpty(merged.delHfoMt),
      DEL_HFO_USD_EST: nullIfEmpty(merged.delHfoUsd),
      DEL_MGO_MT_EST: nullIfEmpty(merged.delMgoMt),
      DEL_MGO_USD_EST: nullIfEmpty(merged.delMgoUsd),
      REDEL_HFO_MT_EST: nullIfEmpty(merged.reDelHfoMt),
      REDEL_HFO_USD_EST: nullIfEmpty(merged.reDelHfoUsd),
      REDEL_MGO_MT_EST: nullIfEmpty(merged.reDelMgoMt),
      REDEL_MGO_USD_EST: nullIfEmpty(merged.reDelMgoUsd),
      DEL_HFO_AMT: nullIfEmpty(merged.delHfoAmt),
      DEL_MDO_AMT: nullIfEmpty(merged.delMdoAmt),
      REDEL_HFO_AMT: nullIfEmpty(merged.reDelHfoAmt),
      REDEL_MDO_AMT: nullIfEmpty(merged.reDelMdoAmt),
      BUNKER_DIFF_AMT: nullIfEmpty(merged.bunkerDiffAmt),
      TC_DAYS_EST: nullIfEmpty(merged.tcDays),
      UTILISATION_DAY_EST: nullIfEmpty(merged.utilisationDays),
      DAILY_GROSS_HIRE_EST: nullIfEmpty(merged.dailyGrossHire),
      ADD_COMM_EST: nullIfEmpty(merged.addCommPct),
      ADD_COMM_CAL_EST: nullIfEmpty(merged.addCommAmt),
      BROKER_COMM_EST: nullIfEmpty(merged.brokerCommPct),
      BROKER_COMM_CAL_EST: nullIfEmpty(merged.brokerCommAmt),
      NETT_HIRE_EST: nullIfEmpty(merged.nettHire),
      NETT_REV_EST: nullIfEmpty(merged.nettRev),
      LESS_OFF_HIRE_EST: nullIfEmpty(merged.lessOffHire),
      CVE_EST: nullIfEmpty(merged.cve),
      CVE_MONTH: nullIfEmpty(merged.cveMonth),
      OTHER_INCOME_EST: nullIfEmpty(merged.otherIncome),
      TOTAL_REV_EST: nullIfEmpty(merged.totalRev),
      TOTAL_EXP_EST: nullIfEmpty(merged.totalExp),
      VOYAGE_EARN_EST: nullIfEmpty(merged.voyageEarn),
      PROFIT_PER_DAY_EST: nullIfEmpty(merged.profitPerDay),
      EXCHANGE_CURRENCY: nullIfEmpty(merged.exchangeCurrency) || 'USD',
      EXCHANGE_RATE: nullIfEmpty(merged.exchangeRate) || '1',
      TC_PORT_DELIVERY: nullIfEmpty(merged.tcDeliveryPort),
      TC_PORT_REDELIVERY: nullIfEmpty(merged.tcRedeliveryPort),
      TC_CP_NUMBER: nullIfEmpty(merged.tcCpNumber),
      TC_CP_DATE: toDbDate(merged.tcCpDate || resolvedTcInExpenses?.cpDate),
      // Hire-currency input (Legacy txtBallastBonus); totals.ballastBonus is X-RATE converted.
      BALLAST_BONUS_AMT: nullIfEmpty(calcInput.ballastBonus ?? calcInput.ballastBonusAmt),
      NET_HIRE_AMT: nullIfEmpty(merged.nettHireInvoice),
      TC_FINAL_HIERAGE: isTcInOut
        ? nullIfEmpty(merged.tcFinalHireage || resolvedTcInExpenses?.finalHireage)
        : '0',
      TC_FINAL_HIERAGE_VENDOR: isTcInOut
        ? nullIfEmpty(merged.tcFinalVendor || resolvedTcInExpenses?.finalVendor)
        : null,
      TC_CVE_MONTH_OFFHIRE: isTcInOut
        ? nullIfEmpty(merged.tcOffHireCveMonth || resolvedTcInExpenses?.offHireCveMonth)
        : null,
      TC_CVE_AMOUNT_OFFHIRE: isTcInOut
        ? nullIfEmpty(merged.tcOffHireCveAmt || resolvedTcInExpenses?.offHireCveAmt)
        : null,
      TC_BUNKERS_ON_OWNER: isTcInOut
        ? nullIfEmpty(merged.tcBunkerOnOwner || resolvedTcInExpenses?.bunkerOnOwner)
        : null,
      TC_OFF_HIRE: isTcInOut
        ? nullIfEmpty(merged.tcLessOffHire || resolvedTcInExpenses?.lessOffHire)
        : null,
      TXT_ILOHC_TC: isTcInOut
        ? nullIfEmpty(merged.tcIlohc || resolvedTcInExpenses?.ilohc)
        : null,
      AWRPCOST: isTcInOut
        ? nullIfEmpty(merged.awrpCost || resolvedTcInExpenses?.awrpCost)
        : null,
    };

    const optionalCalcCols = new Set([
      'CVE_MONTH',
      'BALLAST_BONUS_AMT',
      'NET_HIRE_AMT',
      'TC_FINAL_HIERAGE',
      'TC_FINAL_HIERAGE_VENDOR',
      'TC_CVE_MONTH_OFFHIRE',
      'TC_CVE_AMOUNT_OFFHIRE',
      'TC_BUNKERS_ON_OWNER',
      'TC_OFF_HIRE',
      'TXT_ILOHC_TC',
      'AWRPCOST',
      'TC_CP_DATE',
    ]);
    async function upsertSlave1(fieldMap) {
      const cols = Object.keys(fieldMap);
      try {
        if (!slave1Id) {
          const [insertResult] = await connection.query(
            `INSERT INTO chartering_tc_estimate_slave1
             (TCOUTID, UPDATE_ON_DATE, ${cols.join(', ')})
             VALUES (?, NOW(), ${cols.map(() => '?').join(', ')})`,
            [tcOutId, ...Object.values(fieldMap)],
          );
          slave1Id = insertResult.insertId;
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
        if (unknown && optionalCalcCols.has(unknown[1]) && fieldMap[unknown[1]] !== undefined) {
          const next = { ...fieldMap };
          delete next[unknown[1]];
          return upsertSlave1(next);
        }
        throw error;
      }
    }

    // Deactivate → dormant JSON. Repeated TC Out with omitted recap keeps stored JSON verbatim.
    if (!isTcInOut && !preserveDormant) {
      let dormantTcIn = null;
      if (bodyHasTcInKey && isAuthoritativeTcInEdit(body.tcInExpenses)) {
        dormantTcIn = body.tcInExpenses;
      } else {
        dormantTcIn = resolveTcInExpensesForWrite({
          bodyTcIn: bodyHasTcInKey ? body.tcInExpenses : undefined,
          dormantJson: snapshotSource,
        });
      }
      // Do not canonicalize date/rate phantoms into a signalful finalHireage snapshot.
      if (dormantTcIn != null && !isNonRetainedTcInRecap(dormantTcIn)) {
        const dormantCanonical = withCanonicalTcInFinalHireage(dormantTcIn);
        const ok = await persistTcInRecapJson(connection, tcOutId, dormantCanonical);
        if (!ok) throw new Error('Failed to persist dormant TC In Hire Recap JSON before deactivating.');
      }
    }

    await upsertSlave1(fields);

    // Keep dormant Hire Recap JSON when TC Out; on TC In/Out restore children from resolved payload.
    const activeTcInExpenses = isTcInOut
      ? withCanonicalTcInFinalHireage(resolvedTcInExpenses, activeTcInHireage)
      : null;
    const childBody = {
      ...body,
      tcPeriodExtensions: extensions,
      hirePeriods: body.hirePeriods || merged.hirePeriods,
      calc: {
        ...(body.calc || {}),
        deliveryBunkers: body.calc?.deliveryBunkers || body.deliveryBunkers,
        redeliveryBunkers: body.calc?.redeliveryBunkers || body.redeliveryBunkers,
        hirePeriods: body.hirePeriods || merged.hirePeriods,
      },
    };
    if (Array.isArray(body.otherIncome)) childBody.otherIncome = body.otherIncome;
    else delete childBody.otherIncome;
    if (Array.isArray(body.otherExpenses)) childBody.otherExpenses = body.otherExpenses;
    else delete childBody.otherExpenses;
    // Always pass tcInExpenses key so replace knows to clear/rebuild (or clear under tcout).
    childBody.tcInExpenses = activeTcInExpenses;
    await replaceCalcChildren(connection, slave1Id, childBody);
    if (bodyHasExtensions) {
      await persistTcPeriodExtensions(connection, tcOutId, extensions);
    }
    if (isTcInOut && activeTcInExpenses != null) {
      const ok = await persistTcInRecapJson(connection, tcOutId, activeTcInExpenses);
      if (!ok) throw new Error('Failed to persist TC In Hire Recap JSON.');
    }
    await connection.commit();
    return { msg: 0, tcOutId, slave1Id, calc: merged, contractType };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbDeleteTcEstimate(tcOutId) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [masters] = await connection.query(
      `SELECT TCOUTID FROM chartering_estimate_tc_master
       WHERE MODULEID = ? AND MCOMPANYID = ? AND TCOUTID = ? LIMIT 1`,
      [MODULE_ID, COMPANY_ID, tcOutId],
    );
    if (!masters[0]) {
      await connection.rollback();
      return null;
    }

    const [calcRows] = await connection.query(
      `SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ?`,
      [tcOutId],
    );
    for (const row of calcRows) {
      const slave1Id = row.TC_SLAVE1ID;
      await connection.query('DELETE FROM chartering_estimate_tc_slave2 WHERE TC_SLAVE1ID = ?', [slave1Id]);
      await connection.query('DELETE FROM chartering_estimate_tc_slave3 WHERE TC_SLAVE1ID = ?', [slave1Id]);
      await connection.query('DELETE FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ?', [slave1Id]);
      await connection.query('DELETE FROM chartering_estimate_tc_slave8 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
      await connection.query('DELETE FROM chartering_estimate_tc_slave9 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
      await connection.query('DELETE FROM chartering_estimate_tc_slave10 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
      await connection.query('DELETE FROM chartering_tc_estimate_slave2 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
      await connection.query('DELETE FROM chartering_tc_estimate_slave3 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
      await connection.query('DELETE FROM chartering_tc_estimate_slave4 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
      await connection.query('DELETE FROM chartering_tc_estimate_slave5 WHERE TC_SLAVE1ID = ?', [slave1Id]).catch(() => {});
    }

    await connection.query('DELETE FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ?', [tcOutId]);
    await connection.query('DELETE FROM chartering_estimate_tc_slave1 WHERE TCOUTID = ?', [tcOutId]).catch(() => {});
    await connection.query('DELETE FROM chartering_estimate_tc_slave2 WHERE TCOUTID = ?', [tcOutId]).catch(() => {});
    await connection.query('DELETE FROM chartering_estimate_tc_slave3 WHERE TCOUTID = ?', [tcOutId]).catch(() => {});
    await connection.query('DELETE FROM chartering_estimate_tc_slave4 WHERE TCOUTID = ?', [tcOutId]);
    await connection.query('DELETE FROM chartering_estimate_tc_slave5 WHERE TCOUTID = ?', [tcOutId]).catch(() => {});
    await connection.query('DELETE FROM chartering_estimate_tc_slave6 WHERE TCOUTID = ?', [tcOutId]).catch(() => {});
    await connection.query('DELETE FROM chartering_estimate_tc_master WHERE TCOUTID = ?', [tcOutId]);
    await connection.commit();
    return { msg: 2 };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbGetTcCompareEstimates(ids = []) {
  const idList = (Array.isArray(ids) ? ids : String(ids).split(','))
    .map((id) => String(id).trim())
    .filter(Boolean);
  if (!idList.length) return { count: 0, fixtures: [] };

  const pool = getPool();
  const placeholders = idList.map(() => '?').join(',');
  const [rows] = await pool.query(
    `SELECT TCOUTID,
            vessel_imo_master.VESSEL_NAME,
            chartering_estimate_tc_master.VESSEL_TYPE,
            chartering_estimate_tc_master.EXCHANGE_RATE,
            (SELECT SUM(TC_DAYS_EST) FROM chartering_tc_estimate_slave1
             WHERE chartering_tc_estimate_slave1.TCOUTID = chartering_estimate_tc_master.TCOUTID) AS TC_DAYS_EST,
            (SELECT SUM(TOTAL_REV_EST) FROM chartering_tc_estimate_slave1
             WHERE chartering_tc_estimate_slave1.TCOUTID = chartering_estimate_tc_master.TCOUTID) AS TOTAL_REV_EST,
            TC_NO, CP_DATE1, DWT_SUMMER_CP, DEL_RANGE_PORT, RE_DEL_RANGE, HIRE_FIX_PER, COMID, FIXED
     FROM chartering_estimate_tc_master
     INNER JOIN vessel_imo_master
       ON vessel_imo_master.VESSEL_IMO_ID = chartering_estimate_tc_master.VESSEL_IMO_ID
     WHERE MODULEID = ? AND chartering_estimate_tc_master.MCOMPANYID = ?
       AND TCOUTID IN (${placeholders})
     ORDER BY TCOUTID DESC`,
    [MODULE_ID, COMPANY_ID, ...idList],
  );

  return {
    count: rows.length,
    fixtures: rows.map((row, index) => ({
      ...mapTcListRow(row, index),
      status: Number(row.FIXED) === 1 ? 'Finalised' : 'Not Fixed',
      remarks: '',
    })),
  };
}

export async function dbGetTcDecisionChartDetails(message) {
  const chartMessage = String(message || '').trim();
  if (!chartMessage) {
    const error = new Error('Decision chart is required.');
    error.status = 400;
    throw error;
  }

  const pool = getPool();
  const [compareRows] = await pool.query(
    `SELECT TCOUTID, FINAL_ID, REMARKS
     FROM chartering_estimate_tc_compare
     WHERE MODULEID = ? AND MCOMPANYID = ? AND MESSAGE = ?
     ORDER BY COMID`,
    [MODULE_ID, COMPANY_ID, chartMessage],
  );
  if (!compareRows.length) return null;

  const details = await dbGetTcCompareEstimates(compareRows.map((row) => row.TCOUTID));
  const compareById = new Map(compareRows.map((row) => [String(row.TCOUTID), row]));
  return {
    message: chartMessage,
    fixtures: details.fixtures.map((fixture) => {
      const comparison = compareById.get(String(fixture.tcOutId)) || {};
      return {
        ...fixture,
        remarks: comparison.REMARKS ?? '',
        isFinal: String(comparison.FINAL_ID || '') === String(fixture.tcOutId),
      };
    }),
  };
}

async function nextMessageNo(connection) {
  const year = new Date().getFullYear();
  const [[row]] = await connection.query(
    `SELECT MAX(MESSAGE_NO) AS MESSAGE_NO
     FROM chartering_estimate_tc_compare
     WHERE YEAR(ADD_ON_DATE) = ?`,
    [year],
  );
  let next = row?.MESSAGE_NO != null ? Number(row.MESSAGE_NO) + 1 : 1;
  if (!Number.isFinite(next) || next < 1) next = 1;
  return String(next).padStart(3, '0');
}

export async function dbSubmitTcDecisionChart({ finalId, candidates = [] } = {}, { userId = appContext.userId } = {}) {
  if (!finalId) {
    const error = new Error('Final selection is required.');
    error.status = 400;
    throw error;
  }
  const rows = Array.isArray(candidates) ? candidates : [];
  if (!rows.length) {
    const error = new Error('At least one candidate is required.');
    error.status = 400;
    throw error;
  }

  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const messageNo = await nextMessageNo(connection);
    const yearSuffix = String(new Date().getFullYear()).slice(-2);
    const message = `${yearSuffix}-${messageNo}`;

    for (const candidate of rows) {
      const tcOutId = candidate.tcOutId || candidate.id;
      const isFinal = String(tcOutId) === String(finalId);
      await connection.query(
        `INSERT INTO chartering_estimate_tc_compare
         (TCOUTID, FINAL_ID, MESSAGE_NO, USERID, REMARKS, ADD_ON_DATE, MESSAGE, MODULEID, MCOMPANYID)
         VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, ?)`,
        [
          tcOutId,
          isFinal ? finalId : '',
          messageNo,
          userId,
          nullIfEmpty(candidate.remarks) || '',
          message,
          MODULE_ID,
          COMPANY_ID,
        ],
      );
      if (isFinal) {
        const [[comRow]] = await connection.query(
          `SELECT MAX(COMID) AS MAX
           FROM chartering_estimate_tc_compare
           WHERE MESSAGE = ? AND FINAL_ID != ''`,
          [message],
        );
        await connection.query(
          `UPDATE chartering_estimate_tc_master SET COMID = ? WHERE TCOUTID = ?`,
          [comRow.MAX, tcOutId],
        );
      }
    }

    await connection.commit();
    return { msg: 0, message, messageNo };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Send TC fixture(s) straight to TC Ops (skip Finalised / Decision Chart).
 * Creates compare Nom, sets FIXED=1, OPERATOR=logged-in user, STATUS=1.
 */
export async function dbSendTcEstimatesToOps(tcOutIds = [], { userId = appContext.userId } = {}) {
  const ids = [...new Set(
    (Array.isArray(tcOutIds) ? tcOutIds : [tcOutIds])
      .map((id) => String(id || '').trim())
      .filter(Boolean),
  )];
  if (!ids.length) {
    const error = new Error('Please select at least one Fixture');
    error.status = 400;
    throw error;
  }

  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const fixtures = [];

    for (const tcOutId of ids) {
      const [[master]] = await connection.query(
        `SELECT TCOUTID, COMID, FIXED
         FROM chartering_estimate_tc_master
         WHERE TCOUTID = ?
           AND MODULEID = ?
           AND MCOMPANYID = ?`,
        [tcOutId, MODULE_ID, COMPANY_ID],
      );
      if (!master) {
        const error = new Error(`Fixture ${tcOutId} was not found.`);
        error.status = 404;
        throw error;
      }
      if (Number(master.FIXED) === 1 || isTcSentToOps(master.COMID)) {
        const error = new Error(`Fixture ${tcOutId} was already sent to Ops.`);
        error.status = 400;
        throw error;
      }

      const messageNo = await nextMessageNo(connection);
      const yearSuffix = String(new Date().getFullYear()).slice(-2);
      const message = `${yearSuffix}-${messageNo}`;

      const [insertResult] = await connection.query(
        `INSERT INTO chartering_estimate_tc_compare
         (TCOUTID, FINAL_ID, MESSAGE_NO, USERID, REMARKS, ADD_ON_DATE, MESSAGE, MODULEID, MCOMPANYID, OPERATOR, STATUS)
         VALUES (?, ?, ?, ?, '', NOW(), ?, ?, ?, ?, 1)`,
        [
          tcOutId,
          tcOutId,
          messageNo,
          userId,
          message,
          MODULE_ID,
          COMPANY_ID,
          userId,
        ],
      );

      const comId = insertResult.insertId;
      await connection.query(
        `UPDATE chartering_estimate_tc_master
         SET COMID = ?, FIXED = '1', FINAL_DATETIME = NOW(), FINAL_STATUS = 1
         WHERE TCOUTID = ?
           AND MODULEID = ?
           AND MCOMPANYID = ?`,
        [comId, tcOutId, MODULE_ID, COMPANY_ID],
      );

      fixtures.push({ tcOutId, comId, message, messageNo });
    }

    await connection.commit();
    return { msg: 0, fixtures };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbListTcDecisionCharts({ page = 1, pageSize = 10, search = '' } = {}) {
  const pool = getPool();
  const params = [MODULE_ID, COMPANY_ID];
  let where = `MODULEID = ? AND MCOMPANYID = ? AND FINAL_ID != ''`;
  if (search) {
    where += ` AND (
      MESSAGE LIKE ?
      OR MESSAGE_NO LIKE ?
      OR TC_NO LIKE ?
      OR VESSEL_NAME LIKE ?
      OR CONTACT_PERSON LIKE ?
      OR DEL_RANGE_PORT LIKE ?
      OR ADD_ON_DATE LIKE ?
    )`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like, like);
  }

  const baseFrom = `
    FROM (
      SELECT
        c.COMID,
        c.MESSAGE,
        c.MESSAGE_NO,
        c.USERID,
        c.ADD_ON_DATE,
        c.TCOUTID AS TCOUTIDD,
        c.MCOMPANYID,
        c.MODULEID,
        c.FINAL_ID,
        (SELECT CONTACT_PERSON FROM login WHERE login.LOGINID = c.USERID LIMIT 1) AS CONTACT_PERSON,
        (SELECT CONCAT(IFNULL(m.DEL_RANGE_PORT, ''), ' / ', IFNULL(m.RE_DEL_RANGE, ''))
         FROM chartering_estimate_tc_master m
         WHERE m.TCOUTID = c.TCOUTID
         LIMIT 1) AS DEL_RANGE_PORT,
        (SELECT m.TC_NO FROM chartering_estimate_tc_master m WHERE m.TCOUTID = c.TCOUTID LIMIT 1) AS TC_NO,
        (SELECT v.VESSEL_NAME
         FROM vessel_imo_master v
         INNER JOIN chartering_estimate_tc_master m ON m.VESSEL_IMO_ID = v.VESSEL_IMO_ID
         WHERE m.TCOUTID = c.TCOUTID
         LIMIT 1) AS VESSEL_NAME
      FROM chartering_estimate_tc_compare c
    ) AS chartList
  `;

  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total ${baseFrom} WHERE ${where}`,
    params,
  );
  const recordsTotal = Number(countRow?.total || 0);
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 10));
  const offset = (safePage - 1) * safeSize;

  const [rows] = await pool.query(
    `SELECT MESSAGE, MESSAGE_NO, ADD_ON_DATE, FINAL_ID, TCOUTIDD, TC_NO, VESSEL_NAME,
            DEL_RANGE_PORT, CONTACT_PERSON
     ${baseFrom}
     WHERE ${where}
     ORDER BY ADD_ON_DATE DESC, COMID DESC
     LIMIT ? OFFSET ?`,
    [...params, safeSize, offset],
  );

  const records = rows.map((row, index) => ({
    index: offset + index + 1,
    message: row.MESSAGE ?? '',
    messageNo: row.MESSAGE_NO != null ? String(row.MESSAGE_NO) : '',
    tcOutId: row.TCOUTIDD ?? row.FINAL_ID,
    tcNo: row.TC_NO ?? '',
    vesselName: row.VESSEL_NAME ?? '',
    ports: row.DEL_RANGE_PORT ?? '/',
    addOnDate: formatDateDMY(row.ADD_ON_DATE),
    addedBy: row.CONTACT_PERSON || '',
    finalId: row.FINAL_ID,
  }));

  return { records, recordsTotal, page: safePage, pageSize: safeSize };
}
