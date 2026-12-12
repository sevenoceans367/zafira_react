import { appContext } from '../config.js';
import { getPool } from '../db.js';
import {
  ESTIMATE_TYPE_LABELS,
  formatDateDMY,
  getCargoQuantity,
  getFreightLabel,
  mapCompareRow,
  mapListRow,
  parsePeriodDate,
} from './estimateListMappers.js';
import { badRequest, ensureEstimateNoColumn, lockWritableCoa } from './estimateDetailDb.js';

const SLAVE_TABLES = [
  'freight_cost_estimete_slave1',
  'freight_cost_estimete_slave2',
  'freight_cost_estimete_slave3',
  'freight_cost_estimete_slave4',
  'freight_cost_estimete_slave8',
  'freight_cost_estimete_slave9',
  'freight_cost_estimete_slave10',
  'freight_cost_estimete_slave11',
  'freight_cost_estimete_slave12',
  'freight_cost_estimete_slave13',
  'freight_cost_estimete_slave14',
  'freight_cost_estimete_slave15',
  'freight_cost_estimete_slave16',
  'freight_cost_estimete_slave17',
];

async function getInsertableColumns(connection, tableName) {
  const [rows] = await connection.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
       AND EXTRA NOT LIKE '%auto_increment%'
     ORDER BY ORDINAL_POSITION`,
    [tableName],
  );
  return rows.map((row) => row.COLUMN_NAME);
}

async function copySlaveRows(connection, tableName, sourceId, targetId) {
  const columns = await getInsertableColumns(connection, tableName);
  const dataColumns = columns.filter((column) => column !== 'FCAID');
  if (!dataColumns.length) return;

  const selectCols = dataColumns.map((column) => `\`${column}\``).join(', ');
  const insertCols = ['`FCAID`', ...dataColumns.map((column) => `\`${column}\``)].join(', ');

  await connection.query(
    `INSERT INTO \`${tableName}\` (${insertCols})
     SELECT ?, ${selectCols} FROM \`${tableName}\` WHERE FCAID = ?`,
    [targetId, sourceId],
  );
}

async function loadPortLegs(fcaIds) {
  if (!fcaIds.length) return {};

  const pool = getPool();
  const placeholders = fcaIds.map(() => '?').join(',');
  const [legs] = await pool.query(
    `SELECT s.FCAID, s.FROM_PORT, s.TO_PORT, s.LOAD_PORT_QTY, s.DISC_PORT_QTY, s.PASSAGE_TYPE,
            fp.PortName AS FROM_PORT_NAME, fp.COUNTRY_KEY AS FROM_COUNTRY,
            tp.PortName AS TO_PORT_NAME, tp.COUNTRY_KEY AS TO_COUNTRY
     FROM freight_cost_estimete_slave1 s
     LEFT JOIN port_master fp ON fp.PortId = s.FROM_PORT
     LEFT JOIN port_master tp ON tp.PortId = s.TO_PORT
     WHERE s.FCAID IN (${placeholders})`,
    fcaIds,
  );

  const grouped = {};
  for (const leg of legs) {
    const key = String(leg.FCAID);
    if (!grouped[key]) {
      grouped[key] = { load: [], discharge: [], ballast: [] };
    }

    const fromLabel = leg.FROM_PORT_NAME
      ? `${leg.FROM_PORT_NAME} (${leg.FROM_COUNTRY || ''})`
      : '';
    const toLabel = leg.TO_PORT_NAME
      ? `${leg.TO_PORT_NAME} (${leg.TO_COUNTRY || ''})`
      : '';

    if (Number(leg.LOAD_PORT_QTY) > 0 && fromLabel) {
      grouped[key].load.push(fromLabel);
    }
    if (Number(leg.DISC_PORT_QTY) > 0 && toLabel) {
      grouped[key].discharge.push(toLabel);
    }
    if (Number(leg.PASSAGE_TYPE) === 1 && fromLabel) {
      grouped[key].ballast.push(fromLabel);
    }
  }

  return grouped;
}

async function enrichDryCargoQuantity(rows) {
  const pool = getPool();
  const dryRows = rows.filter(
    (row) => Number(row.ESTIMATE_TYPE) === 3 && Number(row.QTY_TYPE_RADIO) !== 1,
  );
  const tankerRows = rows.filter((row) => Number(row.ESTIMATE_TYPE) === 2);
  if (!dryRows.length && !tankerRows.length) return rows;

  let next = rows;

  if (dryRows.length) {
    const ids = dryRows.map((row) => row.FCAID);
    const placeholders = ids.map(() => '?').join(',');
    const [sums] = await pool.query(
      `SELECT FCAID, SUM(QUANTITY) AS sumQty, SUM(GROSS_FREIGHT) AS sumFreight
       FROM freight_cost_estimete_slave7
       WHERE FCAID IN (${placeholders})
       GROUP BY FCAID`,
      ids,
    );

    const sumById = Object.fromEntries(
      sums.map((row) => [String(row.FCAID), row]),
    );

    next = next.map((row) => {
      if (Number(row.ESTIMATE_TYPE) === 3 && Number(row.QTY_TYPE_RADIO) !== 1) {
        const extra = sumById[String(row.FCAID)];
        return {
          ...row,
          // Keep null when no slave7 rows so list can fall back to master QUANTITY
          slave7SumQty: extra?.sumQty != null ? Number(extra.sumQty) : null,
          slave7SumFreight: extra?.sumFreight != null ? Number(extra.sumFreight) : null,
        };
      }
      return row;
    });
  }

  // World Scale: Total Cargo Qty lives on slave12 (MIN + OVE / TOTAL_QTY), not always TANK_QUANTITY.
  if (tankerRows.length) {
    const ids = tankerRows.map((row) => row.FCAID);
    const placeholders = ids.map(() => '?').join(',');
    const [sums] = await pool.query(
      `SELECT FCAID,
              SUM(COALESCE(TOTAL_QTY, 0)) AS sumTotalQty,
              SUM(COALESCE(MIN_CARGO_QTY, 0) + COALESCE(OVE_CARGO_QTY, 0)) AS sumMinOveQty
       FROM freight_cost_estimete_slave12
       WHERE FCAID IN (${placeholders})
       GROUP BY FCAID`,
      ids,
    );
    const sumById = Object.fromEntries(
      sums.map((row) => [String(row.FCAID), row]),
    );
    next = next.map((row) => {
      if (Number(row.ESTIMATE_TYPE) !== 2) return row;
      const extra = sumById[String(row.FCAID)];
      if (!extra) return row;
      const fromTotal = Number(extra.sumTotalQty || 0);
      const fromParts = Number(extra.sumMinOveQty || 0);
      const slave12SumQty = fromTotal > 0 ? fromTotal : fromParts;
      return {
        ...row,
        slave12SumQty: slave12SumQty > 0 ? slave12SumQty : null,
      };
    });
  }

  return next;
}

function formatSentAt(value) {
  if (value == null || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()) || date.getFullYear() <= 1970) return '';
  return date.toISOString();
}

function normalizeMasterRow(row) {
  return {
    fcaId: String(row.FCAID),
    estimateType: Number(row.ESTIMATE_TYPE),
    vesselName: row.VESSEL_NAME || '',
    vesselType: row.VESSEL_TYPE || '',
    voyageName: row.VOYAGE_NAME || '',
    voyageNo: row.VOYAGE_NO != null ? String(row.VOYAGE_NO) : '',
    estimateNo: Number(row.ESTIMATE_NO) > 0 ? Number(row.ESTIMATE_NO) : 1,
    transDate: row.TRANS_DATE,
    dwt: row.DWT ?? '',
    totalDays: Number(row.TOTAL_DAYS || 0),
    gasQuantity: Number(row.GAS_QUANTITY || 0),
    tankQuantity: Number(row.TANK_QUANTITY || 0),
    // Tanker Cargo Qty (MT) — PHP/React lumpsum qty column
    wsQty: Number(row.WS_QTY || 0),
    quantity: Number(row.QUANTITY || 0),
    blQtyFreight: Number(row.BL_QTY_FREIGHT || 0),
    qtyTypeRadio: Number(row.QTY_TYPE_RADIO || 1),
    dailyEarning: row.DAILY_EARNING,
    netDailyEarning: row.NET_DAILY_EARNING,
    dailyVesselOperationExp: row.DAILY_VESSEL_OPERATION_EXP,
    profitLoss: row.PROFIT_LOSS,
    liveProfitLoss: row.liveProfitLoss ?? '',
    charteringPicName: row.CHARTERING_PIC_NAME || '',
    ifBenchmark: Number(row.IF_BENCHMARK || 0),
    fixtureTypeId: row.FIXTURETYPEID,
    selBusiType: row.SEL_BUSI_TYPE,
    comid: row.COMID ? String(row.COMID) : '',
    fixed: Number(row.FIXED) === 1,
    sentAt: formatSentAt(row.FINAL_DATETIME),
    gasMarket: Number(row.GAS_MARKET || 0),
    gasBaseRate: row.GAS_BASE_RATE,
    gasLumsum: row.GAS_LUMSUM,
    tankerRadioSingleDis: Number(row.TANKER_RADIO_SINGLE_DIS || 1),
    chkLumpsum: Number(row.CHK_LUMPSUM || 0),
    lumpsumAmt: row.LUMPSUMAMT,
    freightGross: row.FREIGHT_GROSS,
    minWs: row.MIN_WS,
    slave10Sum: row.slave10Sum,
    slave7SumQty: row.slave7SumQty,
    slave7SumFreight: row.slave7SumFreight,
    slave12SumQty: row.slave12SumQty,
  };
}

function hasPnlValue(value) {
  if (value == null) return false;
  const text = String(value).trim();
  return text !== '' && text.toLowerCase() !== 'null';
}

/** Latest Spot Ops worksheet P&L per COMID (ACTUAL_PL, else PROFIT_LOSS). */
async function loadLivePnlByComId(comIds = []) {
  const unique = [...new Set(comIds.map((id) => String(id || '').trim()).filter((id) => id && id !== '0'))];
  if (!unique.length) return {};

  const pool = getPool();
  let rows;
  try {
    [rows] = await pool.query(
      `SELECT m.COMID, m.ACTUAL_PL, m.PROFIT_LOSS, m.SHEET_NO, m.FCAID
       FROM freight_cost_estimete_master m
       WHERE m.MODULEID = ?
         AND m.MCOMPANYID = ?
         AND m.COMID IN (${unique.map(() => '?').join(',')})
         AND m.SHEET_NO IS NOT NULL
         AND m.SHEET_NO != ''
         AND m.SHEET_NO != 0
       ORDER BY m.COMID,
                CAST(m.SHEET_NO AS UNSIGNED) DESC,
                m.FCAID DESC`,
      [appContext.moduleId, appContext.companyId, ...unique],
    );
  } catch {
    [rows] = await pool.query(
      `SELECT m.COMID, m.PROFIT_LOSS, m.SHEET_NO, m.FCAID
       FROM freight_cost_estimete_master m
       WHERE m.MODULEID = ?
         AND m.MCOMPANYID = ?
         AND m.COMID IN (${unique.map(() => '?').join(',')})
         AND m.SHEET_NO IS NOT NULL
         AND m.SHEET_NO != ''
         AND m.SHEET_NO != 0
       ORDER BY m.COMID,
                CAST(m.SHEET_NO AS UNSIGNED) DESC,
                m.FCAID DESC`,
      [appContext.moduleId, appContext.companyId, ...unique],
    );
  }

  const byCom = {};
  for (const row of rows || []) {
    const key = String(row.COMID);
    if (Object.prototype.hasOwnProperty.call(byCom, key)) continue;
    const live = hasPnlValue(row.ACTUAL_PL) ? row.ACTUAL_PL : row.PROFIT_LOSS;
    byCom[key] = hasPnlValue(live) ? live : '';
  }
  return byCom;
}

function buildPeriodFilter(periodFrom, periodTo) {
  const from = parsePeriodDate(periodFrom);
  const to = parsePeriodDate(periodTo);
  if (!from && !to) {
    return { sql: '', params: [] };
  }
  if (from && to) {
    return {
      sql: ' AND DATE(m.TRANS_DATE) >= ? AND DATE(m.TRANS_DATE) <= ?',
      params: [from, to],
    };
  }
  if (from) {
    return { sql: ' AND DATE(m.TRANS_DATE) >= ?', params: [from] };
  }
  return { sql: ' AND DATE(m.TRANS_DATE) <= ?', params: [to] };
}

async function fetchMasterRows(selBType, fcaIds = null, { excludeSentToChart = false, periodFrom, periodTo } = {}) {
  const pool = getPool();
  await ensureEstimateNoColumn(pool);
  const params = [appContext.moduleId, appContext.companyId, selBType];
  let idFilter = '';
  const comidFilter = excludeSentToChart
    ? ` AND (m.COMID IS NULL OR m.COMID = '' OR m.COMID = 0)`
    : '';
  const periodFilter = buildPeriodFilter(periodFrom, periodTo);

  if (fcaIds?.length) {
    idFilter = ` AND m.FCAID IN (${fcaIds.map(() => '?').join(',')})`;
  }

  const [rows] = await pool.query(
    `SELECT m.FCAID, m.VESSEL_IMO_ID, m.VOYAGE_NAME, m.VOYAGE_NO, m.ESTIMATE_NO, m.VESSEL_TYPE, m.FREIGHT_GROSS,
            m.TOTAL_DAYS, m.QUANTITY, m.BL_QTY_FREIGHT, m.DAILY_EARNING, m.NET_DAILY_EARNING,
            m.DAILY_VESSEL_OPERATION_EXP,
            m.PROFIT_LOSS, m.TRANS_DATE, m.QTY_TYPE_RADIO, m.ESTIMATE_TYPE,
            m.FIXTURETYPEID, m.SEL_BUSI_TYPE,
            m.GAS_QUANTITY, m.TANK_QUANTITY, m.WS_QTY, m.IF_BENCHMARK, m.COMID, m.FIXED,
            m.FINAL_DATETIME,
            m.GAS_MARKET, m.GAS_BASE_RATE, m.GAS_LUMSUM, m.TANKER_RADIO_SINGLE_DIS,
            m.CHK_LUMPSUM, m.LUMPSUMAMT,
            v.VESSEL_NAME, v.DWT,
            l.CONTACT_PERSON AS CHARTERING_PIC_NAME,
            ws.MIN_WS
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     LEFT JOIN login l ON l.LOGINID = m.CHARTERING_PIC
     LEFT JOIN (
       SELECT FCAID, MIN_WS FROM freight_cost_estimete_slave12
     ) ws ON ws.FCAID = m.FCAID
     WHERE m.MODULEID = ?
       AND m.MCOMPANYID = ?
       AND m.ESTIMATE_TYPE = ?
       AND m.COAID IS NULL
       AND (m.FIXED = 0 OR m.FIXED = 1)
       ${comidFilter}
       ${periodFilter.sql}
       ${idFilter}
     ORDER BY m.FCAID DESC`,
    [...params, ...periodFilter.params, ...(fcaIds ?? [])],
  );

  return enrichDryCargoQuantity(rows);
}

async function fetchEstimateStats(selBType, { periodFrom, periodTo } = {}) {
  const pool = getPool();
  const periodFilter = buildPeriodFilter(periodFrom, periodTo);
  const [rows] = await pool.query(
    `SELECT
       COUNT(*) AS vesselsOnWater,
       SUM(CASE WHEN (m.COMID IS NULL OR m.COMID = '' OR m.COMID = 0) THEN 1 ELSE 0 END) AS vesselsInSubs,
       SUM(CASE WHEN (m.COMID IS NULL OR m.COMID = '' OR m.COMID = 0) THEN COALESCE(m.PROFIT_LOSS, 0) ELSE 0 END) AS openTradePl,
       SUM(CASE WHEN (m.COMID IS NOT NULL AND m.COMID != '' AND m.COMID != 0) THEN COALESCE(m.PROFIT_LOSS, 0) ELSE 0 END) AS tradesInOperationsPl
     FROM freight_cost_estimete_master m
     WHERE m.MODULEID = ?
       AND m.MCOMPANYID = ?
       AND m.ESTIMATE_TYPE = ?
       AND m.COAID IS NULL
       AND m.FIXED = 0
       ${periodFilter.sql}`,
    [appContext.moduleId, appContext.companyId, selBType, ...periodFilter.params],
  );

  const row = rows[0] ?? {};
  return {
    openTrade: Number(row.openTradePl ?? 0) / 1000,
    vesselsInSubs: Number(row.vesselsInSubs ?? 0),
    tradesInOperations: Number(row.tradesInOperationsPl ?? 0) / 1000,
    vesselsOnWater: Number(row.vesselsOnWater ?? 0),
  };
}

export async function dbGetEstimateList({ selBType, periodFrom, periodTo }) {
  if (!selBType) {
    return {
      estimateType: null,
      businessType: '',
      rows: [],
      stats: {
        openTrade: 0,
        vesselsInSubs: 0,
        tradesInOperations: 0,
        vesselsOnWater: 0,
      },
    };
  }

  const periodOptions = { periodFrom, periodTo };
  const [masterRows, stats] = await Promise.all([
    fetchMasterRows(selBType, null, periodOptions),
    fetchEstimateStats(selBType, periodOptions),
  ]);
  const fcaIds = masterRows.map((row) => row.FCAID);
  const portLegs = await loadPortLegs(fcaIds);

  const livePnlByCom = await loadLivePnlByComId(
    masterRows.map((row) => row.COMID).filter(Boolean),
  );
  const normalized = masterRows.map((row) => normalizeMasterRow({
    ...row,
    liveProfitLoss: livePnlByCom[String(row.COMID)] ?? '',
  }));
  const lockedVoyages = await fetchVoyagesWithSentSibling(
    normalized.map((row) => row.voyageNo).filter(Boolean),
  );
  const rows = normalized.map((row, index) => mapListRow(row, index, portLegs, {
    voyageLocked: lockedVoyages.has(String(row.voyageNo || '').trim()),
  }));

  return {
    estimateType: Number(selBType),
    businessType: selBType,
    rows,
    stats,
  };
}

/** Voyages where any sibling estimate was already sent to Ops / decision chart. */
async function fetchVoyagesWithSentSibling(voyageNos = []) {
  const unique = [...new Set(voyageNos.map((v) => String(v || '').trim()).filter(Boolean))];
  if (!unique.length) return new Set();
  const pool = getPool();
  await ensureEstimateNoColumn(pool);
  const [rows] = await pool.query(
    `SELECT DISTINCT VOYAGE_NO
     FROM freight_cost_estimete_master
     WHERE MODULEID = ?
       AND MCOMPANYID = ?
       AND VOYAGE_NO IN (${unique.map(() => '?').join(',')})
       AND (
         (COMID IS NOT NULL AND COMID != '' AND COMID != 0)
         OR FIXED = 1
       )`,
    [appContext.moduleId, appContext.companyId, ...unique],
  );
  return new Set(rows.map((row) => String(row.VOYAGE_NO || '').trim()).filter(Boolean));
}

export async function dbDeleteEstimate(id) {
  const pool = getPool();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [[estimate]] = await connection.query(
      `SELECT COAID FROM freight_cost_estimete_master
       WHERE FCAID = ? AND MODULEID = ? AND MCOMPANYID = ?
       FOR UPDATE`,
      [id, appContext.moduleId, appContext.companyId],
    );
    if (!estimate) {
      await connection.rollback();
      return null;
    }
    await lockWritableCoa(connection, estimate.COAID);

    const tables = SLAVE_TABLES;

    for (const table of tables) {
      await connection.query(`DELETE FROM ${table} WHERE FCAID = ?`, [id]);
    }

    const [result] = await connection.query(
      'DELETE FROM freight_cost_estimete_master WHERE FCAID = ?',
      [id],
    );

    if (result.affectedRows === 0) {
      await connection.rollback();
      return null;
    }

    await connection.commit();
    return { msg: 2 };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbReplicateEstimate(id) {
  const pool = getPool();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [sourceRows] = await connection.query(
      'SELECT * FROM freight_cost_estimete_master WHERE FCAID = ?',
      [id],
    );
    if (!sourceRows.length) {
      await connection.rollback();
      return null;
    }

    const source = sourceRows[0];
    const columns = await getInsertableColumns(connection, 'freight_cost_estimete_master');
    const dataColumns = columns.filter((column) => column !== 'FCAID');
    const values = dataColumns.map((column) => {
      switch (column) {
        case 'COMID':
        case 'COAID':
          return null;
        case 'FIXED':
          return '0';
        case 'VOYAGE_NO':
          return '';
        case 'VOYAGE_NAME':
          return source.VOYAGE_NAME ? `${source.VOYAGE_NAME} (Copy)` : '';
        case 'ADD_ON_DATE':
        case 'TRANS_DATE':
          return new Date();
        default:
          return source[column];
      }
    });

    const insertCols = dataColumns.map((column) => `\`${column}\``).join(', ');
    const placeholders = dataColumns.map(() => '?').join(', ');
    const [insertResult] = await connection.query(
      `INSERT INTO freight_cost_estimete_master (${insertCols}) VALUES (${placeholders})`,
      values,
    );

    const newId = insertResult.insertId;

    for (const table of SLAVE_TABLES) {
      await copySlaveRows(connection, table, id, newId);
    }

    await connection.commit();
    return { msg: 0, newId: String(newId) };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbGetCompareEstimates(ids) {
  const idList = ids.map(String);
  const pool = getPool();

  const [rows] = await pool.query(
    `SELECT m.*, v.VESSEL_NAME, v.DWT, ws.MIN_WS
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     LEFT JOIN (
       SELECT FCAID, MIN_WS FROM freight_cost_estimete_slave12
     ) ws ON ws.FCAID = m.FCAID
     WHERE m.FCAID IN (${idList.map(() => '?').join(',')})
     ORDER BY m.FCAID DESC`,
    idList,
  );

  const enriched = await enrichDryCargoQuantity(rows);
  const portLegs = await loadPortLegs(idList);
  const normalized = enriched.map(normalizeMasterRow);

  return {
    businessType: normalized[0]?.estimateType ?? null,
    count: normalized.length,
    fixtures: normalized.map((row, index) => mapCompareRow(row, index, portLegs)),
  };
}

export async function dbSendEstimateToOps(id, { userId } = {}) {
  return dbSubmitDecisionChart({
    selection: {
      id: String(id),
      remarks: 'Sent to Operations',
    },
  }, { userId });
}

/**
 * userId = the logged-in user who sends the fixture. It is saved as the sender (USERID)
 * and as the Ops operator (OPERATOR); Ops can change the operator on the Ops grid.
 */
export async function dbSubmitDecisionChart({ selection }, { userId = appContext.userId } = {}) {
  const { id, remarks } = selection ?? {};
  if (!id || !remarks?.trim()) {
    throw new Error('Please select one Fixture and fill remarks');
  }

  const pool = getPool();
  const connection = await pool.getConnection();
  const year = new Date().getFullYear();

  try {
    await connection.beginTransaction();

    const [[estimate]] = await connection.query(
      `SELECT COMID, COAID FROM freight_cost_estimete_master
       WHERE FCAID = ? AND MODULEID = ? AND MCOMPANYID = ?
       FOR UPDATE`,
      [id, appContext.moduleId, appContext.companyId],
    );
    if (!estimate) {
      await connection.rollback();
      return null;
    }
    if (Number(estimate.COMID)) {
      throw badRequest('This estimate has already been sent to Ops.');
    }
    if (Number(estimate.COAID)) {
      throw badRequest('This is a COA voyage. Send it from Running COAs.');
    }

    // Legacy Spot Ops (functions_internal_user_dryout.inc.php:20805) never writes COAAID, even when the
    // estimate's COA/Spot is COA. COA Ops rows come only from the COA voyage flow (saveCoaVoyageLink).
    const [maxRows] = await connection.query(
      `SELECT (MAX(MESSAGE_NO) + 1) AS MESSAGE_NO
       FROM freight_cost_estimate_compare
       WHERE YEAR(ADD_ON_DATE) = ? AND MCOMPANYID = ? AND COAAID IS NULL`,
      [year, appContext.companyId],
    );

    let messageNo = maxRows[0]?.MESSAGE_NO;
    if (!messageNo) {
      messageNo = 1;
    }
    const padded = String(messageNo).padStart(3, '0');
    const yearSuffix = String(year).slice(-2);
    const message = `${yearSuffix}-${padded}`;

    const [compareResult] = await connection.query(
      `INSERT INTO freight_cost_estimate_compare
        (FCAID, FINAL_ID, MESSAGE_NO, USERID, REMARKS, ADD_ON_DATE, MESSAGE, MODULEID, MCOMPANYID, OPERATOR, STATUS)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?, 1)`,
      [id, id, padded, userId, remarks, message, appContext.moduleId, appContext.companyId, userId],
    );

    // Ops VC / In Ops requires FIXED=1 (same as COA nominate / fixture finalise).
    // COMID alone only marks the estimate as on the decision chart.
    await connection.query(
      `UPDATE freight_cost_estimete_master
       SET COMID = ?, FIXED = 1, FINAL_DATETIME = NOW(), FINAL_STATUS = 1
       WHERE FCAID = ?`,
      [compareResult.insertId, id],
    );

    await connection.commit();

    return {
      msg: 0,
      message,
      messageNo: padded,
      redirect: '/internal-user/sopf/decisionchart_list',
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
