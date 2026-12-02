import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { getLetterStore } from './agencyLetterStores.js';
import {
  getContractTypeLabel,
  getLatestCostSheetId as getLatestTcCostSheetId,
} from './paymentGridTcDb.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

function todayDmy() {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${now.getFullYear()}`;
}

/** Agent portal username: first 3 letters of agent name + "-" + DDMMYYYY (e.g. BAR-04092026). */
function generateAgentUsername(agentName, dateValue) {
  const letters = String(agentName || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  const prefix = letters.slice(0, 3);
  if (!prefix) return '';

  let day = '';
  let month = '';
  let year = '';
  const raw = String(dateValue || '').trim();
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})/);
  if (dmy) {
    day = String(dmy[1]).padStart(2, '0');
    month = String(dmy[2]).padStart(2, '0');
    year = dmy[3].length === 4 ? dmy[3] : `20${dmy[3]}`;
  } else {
    const date = dateValue instanceof Date ? dateValue : new Date(dateValue || Date.now());
    if (!Number.isNaN(date.getTime())) {
      day = String(date.getDate()).padStart(2, '0');
      month = String(date.getMonth() + 1).padStart(2, '0');
      year = String(date.getFullYear());
    }
  }
  if (!day || !month || !year) {
    const now = new Date();
    day = String(now.getDate()).padStart(2, '0');
    month = String(now.getMonth() + 1).padStart(2, '0');
    year = String(now.getFullYear());
  }
  return `${prefix}-${day}${month}${year}`;
}

function generateAgentPassword(length = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function blankDate(value, withTime = false) {
  if (!value) return '';
  const str = String(value);
  if (str.includes('1970-01-01')) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  if (
    date.getFullYear() === 1970
    && date.getMonth() === 0
    && date.getDate() === 1
  ) {
    return '';
  }
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  if (!withTime) return `${d}-${m}-${y}`;
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d}-${m}-${y} ${hh}:${mm}`;
}

function parseDmyDate(value, withTime = false) {
  const raw = String(value || '').trim();
  if (!raw) return withTime ? '1970-01-01 08:00:00' : '1970-01-01';
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if (!match) {
    const fallback = new Date(raw);
    if (Number.isNaN(fallback.getTime())) return withTime ? '1970-01-01 08:00:00' : '1970-01-01';
    return withTime
      ? fallback.toISOString().slice(0, 16).replace('T', ' ')
      : fallback.toISOString().slice(0, 10);
  }
  const [, dd, mm, yyyy, hh = '08', min = '00'] = match;
  const datePart = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  return withTime ? `${datePart} ${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}:00` : datePart;
}

function padAgencyNumber(value) {
  if (value == null || value === '') return '001';
  let code = String(value);
  while (code.length < 3) code = `0${code}`;
  return code;
}

/** MySQL DECIMAL/INT columns reject ''; use null for blank/invalid. */
function decimalOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function intOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(String(value).trim());
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function storedPortType(portType) {
  return String(portType || '').slice(0, 2);
}

/** PHP LPDP_*: Yes when port is OPA (LPOPA/DPOPA), otherwise No / blank. */
function resolveLpDpFlag(portType, payload = {}) {
  if (payload.lpDp != null && String(payload.lpDp).trim() !== '') {
    return String(payload.lpDp).trim();
  }
  const type = String(portType || '').toUpperCase();
  if (type.includes('OPA')) return 'Yes';
  return 'No';
}

const agencyLetterColumnsByTable = new Map();
async function getAgencyLetterColumns(connection, table) {
  if (!agencyLetterColumnsByTable.has(table)) {
    agencyLetterColumnsByTable.set(table, connection.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table],
    ).then(([rows]) => new Set(rows.map((row) => String(row.COLUMN_NAME || '').toUpperCase())))
      .catch((err) => {
        agencyLetterColumnsByTable.delete(table);
        throw err;
      }));
  }
  return agencyLetterColumnsByTable.get(table);
}

export async function agencyLetterHasColumn(connection, columnName, table = 'generate_agency_letter') {
  const cols = await getAgencyLetterColumns(connection, table);
  return cols.has(String(columnName || '').toUpperCase());
}

function hasValue(value) {
  if (value == null) return false;
  const str = String(value).trim();
  return str !== '' && str.toLowerCase() !== 'null';
}

async function getPortName(pool, portId) {
  if (!portId) return '';
  const [[row]] = await pool.query(
    'SELECT PortName FROM port_master WHERE PortId = ? LIMIT 1',
    [portId],
  );
  return row?.PortName || '';
}

async function countAgentLegs(pool, fcaId) {
  if (!fcaId) return 0;
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM freight_cost_estimete_slave1
     WHERE FCAID = ?
       AND (
         NULLIF(TRIM(PORT_COSTLP_VENDOR), '') IS NOT NULL
         OR NULLIF(TRIM(PORT_COSTDP_VENDOR), '') IS NOT NULL
         OR NULLIF(TRIM(PORT_COSTTP_VENDOR), '') IS NOT NULL
         OR NULLIF(TRIM(LP_OPA_VENDOR), '') IS NOT NULL
         OR NULLIF(TRIM(DP_OPA_VENDOR), '') IS NOT NULL
       )`,
    [fcaId],
  ).catch(async () => {
    const [[fallback]] = await pool.query(
      `SELECT COUNT(*) AS total FROM freight_cost_estimete_slave1 WHERE FCAID = ?`,
      [fcaId],
    );
    return [[fallback]];
  });
  return Number(row?.total || 0);
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (value == null) continue;
    const text = String(value).trim();
    if (text !== '') return text;
  }
  return '';
}

function parseGrtNrt(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return { grt: '', nrt: '' };
  const parts = raw.split(/[/|]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) return { grt: parts[0], nrt: parts[1] };
  return { grt: raw, nrt: '' };
}

function deriveNrtFromGrt(grt) {
  const num = Number(String(grt || '').replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return '';
  return (num * 0.7).toFixed(2);
}

/**
 * PDA particulars sources:
 * - BOA: Voyage Worksheet BEAM, else Operated Vessels Dimensions BEAM, else Fixed EXT_BREADTH
 * - MAX S.DRAFT: Fixed vessels Summer Draft (DRAFTM)
 * - DWT / GRT / NRT: Voyage Worksheet (DWT_SUMMER / GNRT), else vessel master
 */
async function loadAgencyLetterVessel(pool, vesselImoId, costSheetId = null) {
  const emptyVessel = {
    flag: '',
    classSoc: '',
    yearBuilt: '',
    builtWhere: '',
    imoNo: '',
    portOfRegistry: '',
    dwt: '',
    displacement: '',
    draft: '',
    tpc: '',
    cargoTankCapacity: '',
    cargoPumps: '',
    noOfGrades: '',
    grain: '',
    noh: '',
    noha: '',
    grt: '',
    nrt: '',
    panamaGt: '',
    suezGt: '',
    loa: '',
    lbp: '',
    breadth: '',
    depth: '',
    callSign: '',
    email: '',
    phone: '',
    telex: '',
    fax: '',
    businessTypeId: '',
  };

  let sheet = null;
  if (costSheetId) {
    const [[row]] = await pool.query(
      `SELECT BEAM, DWT_SUMMER, VESSEL_DWT, GNRT, LOA, VESSEL_IMO_ID
       FROM freight_cost_estimete_master
       WHERE FCAID = ?
       LIMIT 1`,
      [costSheetId],
    ).catch(() => [[null]]);
    sheet = row || null;
  }

  const resolvedImoId = vesselImoId || sheet?.VESSEL_IMO_ID;
  if (!resolvedImoId) {
    return { vesselName: '', vessel: emptyVessel };
  }

  const [[vim]] = await pool.query(
    `SELECT * FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1`,
    [resolvedImoId],
  ).catch(() => [[null]]);
  const vesselName = vim?.VESSEL_NAME || '';
  const businessTypeId = vim?.BUSINESSTYPEID != null ? String(vim.BUSINESSTYPEID) : '';

  const [[flagRow]] = await pool.query(
    'SELECT COUNTRY_NAME FROM country_master WHERE COUNTRYID = ? LIMIT 1',
    [vim?.FLAG],
  ).catch(() => [[null]]);

  let classSoc = '';
  if (vim?.CLA_SOC_ID) {
    const [[cls]] = await pool.query(
      'SELECT NAME FROM classification_soc_master WHERE CLA_SOC_ID = ? LIMIT 1',
      [vim.CLA_SOC_ID],
    ).catch(() => [[null]]);
    classSoc = cls?.NAME || '';
  }

  const [[vm1]] = await pool.query(
    'SELECT * FROM vessel_master_1 WHERE VESSEL_IMO_ID = ? LIMIT 1',
    [resolvedImoId],
  ).catch(() => [[null]]);
  const [[vmt]] = await pool.query(
    'SELECT * FROM vessel_master_tankers WHERE VESSEL_IMO_ID = ? LIMIT 1',
    [resolvedImoId],
  ).catch(() => [[null]]);
  const [[vm6]] = await pool.query(
    'SELECT * FROM vessel_master_6 WHERE VESSEL_IMO_ID = ? LIMIT 1',
    [resolvedImoId],
  ).catch(() => [[null]]);

  let portOfRegistry = '';
  const registryPortId = businessTypeId === '1' || businessTypeId === '2'
    ? (vmt?.REGISTRY_PORT || vm1?.PORT_ID)
    : (vm1?.PORT_ID || vmt?.REGISTRY_PORT);
  if (registryPortId) {
    const [[rp]] = await pool.query(
      'SELECT PortName FROM port_master WHERE PortId = ? LIMIT 1',
      [registryPortId],
    ).catch(() => [[null]]);
    portOfRegistry = rp?.PortName || '';
  }

  let builtCountry = '';
  if (vm1?.COUNTRY_ID) {
    const [[bc]] = await pool.query(
      'SELECT COUNTRY_NAME FROM country_master WHERE COUNTRYID = ? LIMIT 1',
      [vm1.COUNTRY_ID],
    ).catch(() => [[null]]);
    builtCountry = bc?.COUNTRY_NAME || '';
  }

  const isTankerOrGas = businessTypeId === '1' || businessTypeId === '2';
  const callSign = isTankerOrGas ? (vmt?.CALL_SIGN || '') : (vm6?.CALL_SIGN || vm1?.CALL_SIGN || '');
  const email = isTankerOrGas
    ? (vmt?.EMAIL_ADDRESS || '')
    : (vm6?.EMAIL_ADDRESS || vm1?.EMAIL_ADDRESS || '');
  const phone = isTankerOrGas ? (vmt?.PHONE_NO || '') : (vm6?.PHONE_NO || vm1?.PHONE_NO || '');
  const telex = isTankerOrGas
    ? (vmt?.TELEX_NO || '')
    : (vm6?.TELEX_NUMBER || vm1?.TELEX_NUMBER || '');
  const fax = isTankerOrGas ? (vmt?.FAXNO || '') : (vm6?.FAX_NUMBER || vm1?.FAX_NUMBER || '');
  const mmsi = isTankerOrGas ? (vmt?.MMSI_NUMBER || '') : (vm6?.MMSI_NUMBER || '');
  const inmarsat = isTankerOrGas ? (vmt?.INMARSAT_NUMBER || '') : (vm6?.INMARSAT_NUMBER || '');

  // BOA: worksheet Beam → Operated Dimensions Extreme breadth → Fixed Extreme Breadth
  const breadth = firstNonEmpty(sheet?.BEAM, vmt?.BEAM, vim?.EXT_BREADTH);
  // MAX S.DRAFT: Fixed / Voyage Summer Draft (DRAFTM). Operated FCENTER_MANIFOLD is bridge→manifold, not draft.
  const draft = firstNonEmpty(vim?.DRAFTM, vm1?.SUMMER_DRAFT, vmt?.SDRAFT_1);
  const dwt = firstNonEmpty(sheet?.DWT_SUMMER, sheet?.VESSEL_DWT, vim?.DWT);
  const sheetGrtNrt = parseGrtNrt(sheet?.GNRT);
  const masterGrtNrt = parseGrtNrt(vim?.GRT_NRT);
  const grt = firstNonEmpty(sheetGrtNrt.grt, masterGrtNrt.grt, vmt?.GROSS_TONNAGE);
  const nrt = firstNonEmpty(
    sheetGrtNrt.nrt,
    vim?.NRT,
    masterGrtNrt.nrt,
    vmt?.NET_TONNAGE,
    deriveNrtFromGrt(grt),
  );
  const loa = firstNonEmpty(sheet?.LOA, vim?.LOA);

  const vessel = {
    flag: flagRow?.COUNTRY_NAME || '',
    classSoc,
    yearBuilt: vim?.YEARBUILT ?? '',
    builtWhere: [
      String(builtCountry || '').toUpperCase(),
      String(vm1?.YARD_NAME || '').toUpperCase(),
    ].join('/'),
    imoNo: vim?.IMO_NO ?? '',
    portOfRegistry,
    dwt,
    displacement: vm1?.DISPLACEMENT ?? '',
    draft,
    tpc: firstNonEmpty(vm1?.SUMMER_3, vmt?.TPC_SUMMER),
    cargoTankCapacity: businessTypeId === '1'
      ? (vim?.GAS_TANK_CAPACITY ?? '')
      : (vim?.TANKER_CAPACITY ?? ''),
    cargoPumps: vim?.TANKER_CARGO_PUMP ?? '',
    noOfGrades: vim?.NO_OF_GRADE ?? '',
    grain: vim?.GRAIN ?? '',
    noh: vim?.NOH ?? '',
    noha: vim?.NOHA ?? '',
    grt,
    nrt,
    panamaGt: vm1?.GT_PANAMA ?? '',
    suezGt: vm1?.GT_SUEZ ?? '',
    loa,
    lbp: firstNonEmpty(vm1?.LBW, vmt?.LBP_LENGTH),
    breadth,
    depth: firstNonEmpty(vm1?.DEPTH_MODULE, vmt?.MODULER_DEPTH),
    callSign,
    email,
    phone,
    telex,
    fax,
    mmsi,
    inmarsat,
    businessTypeId,
  };

  return { vesselName, vessel };
}

async function getLatestCostSheetId(pool, comId) {
  const candidates = [];

  const [[compare]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimate_compare
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     ORDER BY COMID DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  ).catch(() => [[null]]);
  if (compare?.FCAID) candidates.push(compare.FCAID);

  const [[byModule]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimete_master
     WHERE COMID = ? AND MODULEID = ?
     ORDER BY FCAID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  ).catch(() => [[null]]);
  if (byModule?.FCAID) candidates.push(byModule.FCAID);

  const [[withSheet]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimete_master
     WHERE COMID = ? AND SHEET_NO IS NOT NULL
     ORDER BY FCAID DESC
     LIMIT 1`,
    [comId],
  ).catch(() => [[null]]);
  if (withSheet?.FCAID) candidates.push(withSheet.FCAID);

  const [[anyLatest]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimete_master
     WHERE COMID = ?
     ORDER BY FCAID DESC
     LIMIT 1`,
    [comId],
  ).catch(() => [[null]]);
  if (anyLatest?.FCAID) candidates.push(anyLatest.FCAID);

  const unique = [...new Set(candidates.filter(Boolean).map((id) => String(id)))];
  if (!unique.length) return null;

  let best = unique[0];
  let bestScore = -1;
  for (const fcaId of unique) {
    const score = await countAgentLegs(pool, fcaId);
    if (score > bestScore) {
      bestScore = score;
      best = fcaId;
    }
  }
  return best;
}

async function getVendorByCode(pool, code) {
  if (!code) return null;
  const [[row]] = await pool.query(
    `SELECT CODE, NAME, STREET_2, EMAILID
     FROM vendor_master
     WHERE CODE = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [code, COMPANY_ID],
  );
  return row || null;
}

async function getMaxAgencyNumber(pool, store) {
  const [[row]] = await pool.query(
    `SELECT MAX(USERNAMEID) + 1 AS USERNAMEID FROM ${store.letter}`,
  );
  return padAgencyNumber(row?.USERNAMEID);
}

async function getCargoDefaults(pool, comId, costSheetId) {
  let cargoDefault = '';
  let toleranceDefault = '';
  try {
    const [[sheet]] = await pool.query(
      `SELECT OPEN_CARGOID FROM freight_cost_estimete_master WHERE FCAID = ? LIMIT 1`,
      [costSheetId],
    );
    const openCargoId = sheet?.OPEN_CARGOID;
    if (!openCargoId) return { cargoDefault, toleranceDefault };

    const [[openCargo]] = await pool.query(
      `SELECT CARGO, TOLERANCE FROM open_cargo_master
       WHERE OPEN_CARGOID = ? AND MODULEID = ? AND MCOMPANYID = ?
       LIMIT 1`,
      [openCargoId, MODULE_ID, COMPANY_ID],
    );
    toleranceDefault = openCargo?.TOLERANCE || '';
    const cargoIds = String(openCargo?.CARGO || '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (cargoIds.length) {
      const placeholders = cargoIds.map(() => '?').join(',');
      const [materials] = await pool.query(
        `SELECT MATERIAL_TYPE FROM cargo_master WHERE MATERIALID IN (${placeholders})`,
        cargoIds,
      );
      cargoDefault = materials.map((row) => row.MATERIAL_TYPE).filter(Boolean).join(', ');
    }
  } catch {
    // optional defaults
  }
  return { cargoDefault, toleranceDefault };
}

function normalizePortKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function portsMatch(left, right) {
  const a = normalizePortKey(left);
  const b = normalizePortKey(right);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

async function loadNoonReportEtas(pool, imoNo) {
  const imo = String(imoNo || '').trim();
  if (!imo) return [];
  const queries = [
    `SELECT NEXT_PORT AS portName, ETA_NEXT_PORT AS eta, REPORTING_DATETIME_LT AS reportedAt
     FROM sa_noon_master
     WHERE IMO_NO = ? AND ETA_NEXT_PORT IS NOT NULL`,
    `SELECT NEXT_PORT AS portName, ETA_NEXT_PORT AS eta, REPORTING_DATETIME_LT AS reportedAt
     FROM sa_departure_master
     WHERE IMO_NO = ? AND ETA_NEXT_PORT IS NOT NULL`,
    `SELECT PORT_OF_ARRIVAL AS portName, ETA_NEXT_PORT AS eta, REPORTING_DATETIME_LT AS reportedAt
     FROM sa_arrival_master
     WHERE IMO_NO = ? AND ETA_NEXT_PORT IS NOT NULL`,
  ];
  const rows = [];
  for (const sql of queries) {
    try {
      const [result] = await pool.query(sql, [imo]);
      rows.push(...(result || []));
    } catch {
      // voyage report tables are optional
    }
  }
  return rows
    .map((row) => ({
      portName: row.portName || '',
      eta: blankDate(row.eta, true),
      reportedAt: row.reportedAt ? new Date(row.reportedAt).getTime() : 0,
    }))
    .filter((row) => row.eta)
    .sort((a, b) => b.reportedAt - a.reportedAt);
}

function etaFromNoonReports(reports, portName) {
  const match = (reports || []).find((row) => portsMatch(row.portName, portName));
  return match?.eta || '';
}

async function getEtaFixture(pool, comId, portType, portId, randomId) {
  try {
    const type = storedPortType(portType);
    if (type !== 'LP' && type !== 'DP') return '';
    const [rows] = await pool.query(
      `SELECT ENTITY_VALUE FROM checklist_loadport
       WHERE MODULEID = ? AND MCOMPANYID = ? AND COMID = ?
         AND ENTITY_NAME IN (
           'ETA 30 DAYS','ETA 25 DAYS','ETA 20 DAYS','ETA 15 DAYS','ETA 10 DAYS',
           'ETA 7 DAYS','ETA 5 DAYS','ETA 3 DAYS','ETA 2 DAYS','ETA 1 DAY'
         )
         AND PORT = ? AND PORTID = ? AND RANDOMID = ?
         ${type === 'DP' ? "AND ENTITY_VALUE != ''" : ''}
       ORDER BY CHKLIST_LPID DESC
       LIMIT 1`,
      [MODULE_ID, COMPANY_ID, comId, type, portId, randomId],
    );
    return blankDate(rows[0]?.ENTITY_VALUE, true);
  } catch {
    return '';
  }
}

async function loadLetterForPort(pool, store, { comId, portType, portId, randomId }) {
  const port = String(portType || '');
  const stored = storedPortType(port);
  const [rows] = await pool.query(
    `SELECT * FROM ${store.letter}
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
       AND PORT IN (?, ?) AND PORTID = ? AND RANDOMID = ?
     ORDER BY ${store.id} DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID, port, stored, portId, randomId],
  );
  const letter = rows[0] || null;
  if (!letter) return { letter: null, entities: [], bunkers: [], records: [] };

  const [entities] = await pool.query(
    `SELECT ENTITY AS entity, ENTITY_NAME AS name, EMAILID AS email
     FROM ${store.entities}
     WHERE ${store.id} = ?`,
    [letter[store.id]],
  );
  const [bunkers] = await pool.query(
    `SELECT GRADE AS grade, SUPPLIER AS supplier, PHYSICAL AS physical,
            QUANTITY AS quantity, BUNKERPORT AS bunkerPort
     FROM ${store.bunkers}
     WHERE ${store.id} = ?`,
    [letter[store.id]],
  );

  const [allRows] = await pool.query(
    `SELECT g.*, cm.COUNTRY_NAME AS countryName, pm.PortName AS portName, vm.NAME AS vendorName,
            COALESCE(NULLIF(l.CONTACT_PERSON, ''), l.USERNAME, '') AS savedByName
     FROM ${store.letter} g
     LEFT JOIN country_master cm ON cm.COUNTRYID = g.COUNTRY_ID
     LEFT JOIN port_master pm ON pm.PortId = g.PORTID
     LEFT JOIN vendor_master vm ON vm.CODE = g.VENDORID AND vm.MCOMPANYID = g.MCOMPANYID
     LEFT JOIN login l ON l.LOGINID = g.LOGINID
     WHERE g.COMID = ? AND g.MODULEID = ? AND g.MCOMPANYID = ?
       AND g.PORT IN (?, ?) AND g.PORTID = ? AND g.RANDOMID = ?
     ORDER BY g.${store.id} DESC`,
    [comId, MODULE_ID, COMPANY_ID, port, stored, portId, randomId],
  );

  return {
    letter: {
      genAgencyId: letter[store.id],
      date: blankDate(letter.DATE),
      qty: letter.QTY ?? '',
      countryId: letter.COUNTRY_ID != null ? String(letter.COUNTRY_ID) : '',
      countryName: '',
      username: letter.USERNAME ?? '',
      password: letter.PASSWORD ?? '',
      etaDate1: blankDate(letter.ETA_DATE1, true),
      masterName: letter.TERMO_OF_TOLERANCE ?? '',
      cargoDetails: letter.CARGO_PACKING_DESC ?? '',
      tolerance: letter.TOLERANCE_PERCENT_SUB ?? '',
      shipOwner: letter.SHIP_OWNER != null ? String(letter.SHIP_OWNER) : '',
      etaDate: blankDate(letter.ETA_DATE, true),
      bunkerSurveyor: letter.BUNKER_SURVEYOR ?? '',
      bunkerSurveyorCom: letter.BUNKER_SURVEYORCOM ?? '',
      status: Number(letter.STATUS || 0),
      vendorId: letter.VENDORID ?? '',
    },
    entities: entities.map((row) => ({
      entity: row.entity != null ? String(row.entity) : '',
      name: row.name ?? '',
      email: row.email ?? '',
    })),
    bunkers: bunkers.map((row) => ({
      bunkerPort: row.bunkerPort != null ? String(row.bunkerPort) : '',
      grade: row.grade ?? '',
      supplier: row.supplier ?? '',
      physical: row.physical ?? '',
      quantity: row.quantity ?? '',
    })),
    records: await Promise.all(allRows.map(async (row, index) => {
      let countryName = row.countryName || '';
      if (!countryName && row.COUNTRY_ID) {
        const [[c]] = await pool.query(
          'SELECT COUNTRY_NAME FROM country_master WHERE COUNTRYID = ? LIMIT 1',
          [row.COUNTRY_ID],
        );
        countryName = c?.COUNTRY_NAME || '';
      }
      return {
        index: index + 1,
        genAgencyId: row[store.id],
        countryName,
        portName: row.portName || '',
        cargoDetails: row.CARGO_PACKING_DESC ?? '',
        agentName: row.vendorName || '',
        date: blankDate(row.DATE),
        username: row.USERNAME ?? '',
        password: row.PASSWORD ?? '',
        portType: row.PORT ?? '',
        vendorId: row.VENDORID ?? '',
        randomId: row.RANDOMID ?? '',
        portId: row.PORTID ?? '',
        letterType: String(row.KIND_ATTN_TO || '').trim(),
        savedByName: String(row.savedByName || '').trim(),
      };
    })),
  };
}

export async function dbGetAgencyLetterLookups() {
  const pool = getPool();
  const [entityTypes] = await pool.query(
    `SELECT VENDOR_TYPEID AS id, NAME AS name
     FROM vendor_type_master
     WHERE STATUS = 1
     ORDER BY NAME`,
  ).catch(() => [[]]);
  const [countries] = await pool.query(
    `SELECT COUNTRYID AS id, COUNTRY_NAME AS name
     FROM country_master
     WHERE STATUS = 1
     ORDER BY COUNTRY_NAME`,
  ).catch(() => [[]]);
  const [shipOwners] = await pool.query(
    `SELECT CODE AS id, NAME AS name
     FROM vendor_master
     WHERE STATUS = 1 AND VENDOR_TYPEID = 11 AND MCOMPANYID = ?
     ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  const [ports] = await pool.query(
    `SELECT PortCode AS id, PortName AS name
     FROM port_master
     WHERE STATUS = 1
     ORDER BY PortName
     LIMIT 2000`,
  ).catch(() => [[]]);

  return {
    entityTypes: (entityTypes || []).map((row) => ({ id: String(row.id), name: row.name || '' })),
    countries: (countries || []).map((row) => ({ id: String(row.id), name: row.name || '' })),
    shipOwners: (shipOwners || []).map((row) => ({
      id: String(row.id),
      name: `${row.name || ''} (${row.id})`,
    })),
    ports: (ports || []).map((row) => ({ id: String(row.id), name: row.name || '' })),
  };
}

/**
 * One letter tab. Loaded tabs and the TC "Add port call" endpoint both build their Port
 * here, so entity / username / ETA defaults are computed in one place.
 */
export async function buildLetterPort(pool, store, { comId, noonReports }, candidate) {
  const portName = await getPortName(pool, candidate.portId);
  const vendor = await getVendorByCode(pool, candidate.agentCode);
  const detail = await loadLetterForPort(pool, store, {
    comId,
    portType: candidate.portType,
    portId: candidate.portId,
    randomId: candidate.randomId,
  });
  const etaFixture = await getEtaFixture(
    pool,
    comId,
    candidate.portType,
    candidate.portId,
    candidate.randomId,
  );
  const etaNoon = etaFromNoonReports(noonReports, portName);
  const agentDisplayName = vendor
    ? `${vendor.NAME} (${vendor.CODE})`
    : (candidate.agentCode ? String(candidate.agentCode) : 'No agent assigned on worksheet');
  const letterDate = detail?.letter?.date || todayDmy();
  const defaultUsername = vendor?.NAME
    ? generateAgentUsername(vendor.NAME, letterDate)
    : '';

  return {
    key: `${candidate.portType}-${candidate.portId}-${candidate.randomId}`,
    tabLabel: `${candidate.portType}-${portName || candidate.portId}`,
    portType: candidate.portType,
    portId: String(candidate.portId ?? ''),
    portName,
    randomId: String(candidate.randomId ?? ''),
    agentCode: String(candidate.agentCode ?? ''),
    agentName: agentDisplayName,
    qty: candidate.qty != null ? String(candidate.qty) : '',
    defaultEntityName: vendor?.STREET_2 || '',
    defaultEntityEmail: vendor?.EMAILID || '',
    etaFixture,
    etaNoon,
    defaultUsername,
    letter: detail.letter,
    entities: detail.entities.length
      ? detail.entities
      : [{ entity: '2', name: vendor?.STREET_2 || '', email: vendor?.EMAILID || '' }],
    bunkers: detail.bunkers.length
      ? detail.bunkers
      : [{ bunkerPort: '', grade: '', supplier: '', physical: '', quantity: '' }],
    records: detail.records,
    locked: Number(detail.letter?.status) === 2,
  };
}

/** Spot: header from the freight cost estimate, port candidates from its load / discharge legs. */
async function loadSpotVoyage(pool, store, comId) {
  const costSheetId = await getLatestCostSheetId(pool, comId);
  if (!costSheetId) {
    const error = new Error('No cost sheet found for this voyage.');
    error.status = 404;
    throw error;
  }

  const [[compare]] = await pool.query(
    `SELECT MESSAGE FROM freight_cost_estimate_compare
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );

  const [[sheet]] = await pool.query(
    `SELECT m.FCAID, m.VESSEL_IMO_ID, m.VOYAGE_NO, m.CP_DATE, m.SHEET_NO,
            m.FIXTURETYPEID, m.SEL_BUSI_TYPE, vim.VESSEL_NAME, vim.IMO_NO
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.FCAID = ?
     LIMIT 1`,
    [costSheetId],
  );

  let legs = [];
  try {
    const [rows] = await pool.query(
      `SELECT FROM_PORT, TO_PORT, RANDOMID, DP_OPA_VENDOR, LP_OPA_VENDOR,
              LOAD_PORT_QTY, DISC_PORT_QTY, PORT_COSTLP_VENDOR, PORT_COSTDP_VENDOR,
              PORT_COSTTP_VENDOR, PASSAGE_TYPE
       FROM freight_cost_estimete_slave1
       WHERE FCAID = ?
       ORDER BY FCA_SLAVEID ASC`,
      [costSheetId],
    );
    legs = rows;
  } catch {
    const [rows] = await pool.query(
      `SELECT FROM_PORT, TO_PORT, RANDOMID,
              LOAD_PORT_QTY, DISC_PORT_QTY, PORT_COSTLP_VENDOR, PORT_COSTDP_VENDOR,
              PORT_COSTTP_VENDOR
       FROM freight_cost_estimete_slave1
       WHERE FCAID = ?
       ORDER BY FCA_SLAVEID ASC`,
      [costSheetId],
    );
    legs = rows.map((row) => ({ ...row, LP_OPA_VENDOR: '', DP_OPA_VENDOR: '', PASSAGE_TYPE: null }));
  }

  const { cargoDefault, toleranceDefault } = await getCargoDefaults(pool, comId, costSheetId);
  const agencyNumber = await getMaxAgencyNumber(pool, store);
  const { vesselName: vesselNameFromParticulars, vessel } = await loadAgencyLetterVessel(
    pool,
    sheet?.VESSEL_IMO_ID,
    costSheetId,
  );

  const candidates = [];
  for (const leg of legs) {
    const fromName = await getPortName(pool, leg.FROM_PORT);
    if (String(fromName || '').trim().toUpperCase() === 'TBN') continue;

    const legCandidates = [];
    if (hasValue(leg.PORT_COSTLP_VENDOR)) {
      legCandidates.push({
        portType: 'LP',
        portId: leg.FROM_PORT,
        randomId: leg.RANDOMID,
        qty: leg.LOAD_PORT_QTY ?? '',
        agentCode: String(leg.PORT_COSTLP_VENDOR).trim(),
      });
    }
    if (hasValue(leg.PORT_COSTDP_VENDOR)) {
      legCandidates.push({
        portType: 'DP',
        portId: leg.TO_PORT,
        randomId: leg.RANDOMID,
        qty: leg.DISC_PORT_QTY ?? '',
        agentCode: String(leg.PORT_COSTDP_VENDOR).trim(),
      });
    }
    if (hasValue(leg.LP_OPA_VENDOR)) {
      legCandidates.push({
        portType: 'LPOPA',
        portId: leg.FROM_PORT,
        randomId: leg.RANDOMID,
        qty: leg.LOAD_PORT_QTY ?? '',
        agentCode: String(leg.LP_OPA_VENDOR).trim(),
      });
    }
    if (hasValue(leg.DP_OPA_VENDOR)) {
      legCandidates.push({
        portType: 'DPOPA',
        portId: leg.TO_PORT,
        randomId: leg.RANDOMID,
        qty: leg.DISC_PORT_QTY ?? '',
        agentCode: String(leg.DP_OPA_VENDOR).trim(),
      });
    }
    if (hasValue(leg.PORT_COSTTP_VENDOR)) {
      legCandidates.push({
        portType: 'TP',
        portId: leg.FROM_PORT,
        randomId: leg.RANDOMID,
        qty: 0,
        agentCode: String(leg.PORT_COSTTP_VENDOR).trim(),
      });
    }

    // Fallback: show LP/DP tabs from quantities when agent vendors are blank.
    if (!legCandidates.length) {
      if (Number(leg.LOAD_PORT_QTY) > 0 && leg.FROM_PORT) {
        legCandidates.push({
          portType: 'LP',
          portId: leg.FROM_PORT,
          randomId: leg.RANDOMID,
          qty: leg.LOAD_PORT_QTY ?? '',
          agentCode: '',
        });
      }
      if (Number(leg.DISC_PORT_QTY) > 0 && leg.TO_PORT) {
        legCandidates.push({
          portType: 'DP',
          portId: leg.TO_PORT,
          randomId: leg.RANDOMID,
          qty: leg.DISC_PORT_QTY ?? '',
          agentCode: '',
        });
      }
    }

    // Last resort: any non-TBN load/discharge port on the leg.
    if (!legCandidates.length) {
      if (leg.FROM_PORT) {
        legCandidates.push({
          portType: 'LP',
          portId: leg.FROM_PORT,
          randomId: leg.RANDOMID || `${leg.FROM_PORT}`,
          qty: leg.LOAD_PORT_QTY ?? '',
          agentCode: '',
        });
      }
      if (leg.TO_PORT && String(leg.TO_PORT) !== String(leg.FROM_PORT)) {
        legCandidates.push({
          portType: 'DP',
          portId: leg.TO_PORT,
          randomId: leg.RANDOMID || `${leg.TO_PORT}`,
          qty: leg.DISC_PORT_QTY ?? '',
          agentCode: '',
        });
      }
    }

    candidates.push(...legCandidates);
  }

  let worksheetId = '';
  const sheetNo = sheet?.SHEET_NO;
  if (sheetNo != null && sheetNo !== '' && Number(sheetNo) !== 0) {
    worksheetId = String(sheetNo);
  } else {
    const [[named]] = await pool.query(
      `SELECT COST_SHEETID FROM cost_sheet_name_master
       WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
       ORDER BY COST_SHEETID DESC
       LIMIT 1`,
      [comId, MODULE_ID, COMPANY_ID],
    ).catch(() => [[null]]);
    if (named?.COST_SHEETID) worksheetId = String(named.COST_SHEETID);
  }

  let cpDate = '';
  if (sheet?.CP_DATE) {
    const raw = sheet.CP_DATE instanceof Date ? sheet.CP_DATE : new Date(sheet.CP_DATE);
    if (!Number.isNaN(raw.getTime()) && raw.getFullYear() > 1970) {
      const d = String(raw.getDate()).padStart(2, '0');
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      const y = raw.getFullYear();
      cpDate = `${d}-${m}-${y}`;
    }
  }

  const fixtureTypeRaw = Number(sheet?.FIXTURETYPEID || sheet?.SEL_BUSI_TYPE || 0);

  return {
    imoNo: sheet?.IMO_NO,
    candidates,
    header: {
      costSheetId: String(costSheetId),
      worksheetId,
      voyageNo: sheet?.VOYAGE_NO ? String(sheet.VOYAGE_NO) : '',
      fixtureTypeId: fixtureTypeRaw ? String(fixtureTypeRaw) : '',
      cpDate,
      nomId: compare?.MESSAGE || '',
      vesselName: sheet?.VESSEL_NAME || vesselNameFromParticulars || '',
      vessel,
      cargoDefault,
      toleranceDefault,
      agencyNumber,
      legsCount: legs.length,
    },
  };
}

const TC_PORT_TYPE = 'TC';

async function getLatestTcMaster(pool, comId) {
  const [[master]] = await pool.query(
    `SELECT TCOUTID, TC_NO, VESSEL_IMO_ID, MASTERS_NAME, CP_DATE1, SEL_CHARTERER
     FROM chartering_estimate_tc_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     ORDER BY TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  return master || null;
}

async function getTcCompareMessage(pool, comId) {
  const [[compare]] = await pool.query(
    `SELECT MESSAGE FROM chartering_estimate_tc_compare
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  return compare?.MESSAGE || '';
}

/** TC: header from the latest TC estimate; tabs are the port calls already saved as letters. */
async function loadTcVoyage(pool, store, comId) {
  const master = await getLatestTcMaster(pool, comId);
  if (!master?.TCOUTID) {
    const error = new Error('TC estimate not found for this nomination.');
    error.status = 404;
    throw error;
  }

  const [[trip]] = await pool.query(
    `SELECT RANDOMID FROM chartering_tc_estimate_slave1
     WHERE TCOUTID = ?
     ORDER BY TC_SLAVE1ID ASC
     LIMIT 1`,
    [master.TCOUTID],
  );
  const [saved] = await pool.query(
    `SELECT PORTID, RANDOMID, VENDORID
     FROM ${store.letter}
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND PORT = ?
     GROUP BY PORTID, RANDOMID, VENDORID
     ORDER BY MIN(${store.id}) ASC`,
    [comId, MODULE_ID, COMPANY_ID, TC_PORT_TYPE],
  );

  const { vesselName, vessel } = await loadAgencyLetterVessel(pool, master.VESSEL_IMO_ID);
  const costSheetId = await getLatestTcCostSheetId(pool, comId);
  const agencyNumber = await getMaxAgencyNumber(pool, store);

  return {
    imoNo: vessel.imoNo,
    randomId: trip?.RANDOMID ?? '',
    candidates: saved.map((row) => ({
      portType: TC_PORT_TYPE,
      portId: row.PORTID,
      randomId: row.RANDOMID,
      qty: '',
      agentCode: String(row.VENDORID ?? '').trim(),
    })),
    header: {
      costSheetId,
      worksheetId: costSheetId,
      voyageNo: master.TC_NO ? String(master.TC_NO) : '',
      contractType: await getContractTypeLabel(pool, comId),
      cpDate: blankDate(master.CP_DATE1),
      nomId: await getTcCompareMessage(pool, comId),
      vesselName,
      vessel,
      mastersNameDefault: master.MASTERS_NAME || '',
      cargoDefault: '',
      toleranceDefault: '',
      agencyNumber,
      legsCount: 0,
    },
  };
}

/** TC has no legs: a port call is a port and an agent picked by hand, on the first trip. */
async function tcPortCall(pool, voyage, { portId, agentCode }) {
  const port = String(portId ?? '').trim();
  const agent = String(agentCode ?? '').trim();
  if (!port || !agent) {
    const error = new Error('Port and agent are required.');
    error.status = 400;
    throw error;
  }
  const [[found]] = await pool.query('SELECT PortId FROM port_master WHERE PortId = ? LIMIT 1', [port]);
  if (!found) {
    const error = new Error('Port not found.');
    error.status = 404;
    throw error;
  }
  if (!await getVendorByCode(pool, agent)) {
    const error = new Error('Agent not found.');
    error.status = 404;
    throw error;
  }
  return {
    portType: TC_PORT_TYPE,
    portId: found.PortId,
    randomId: voyage.randomId,
    qty: '',
    agentCode: agent,
  };
}

/** Agent picker for the TC "Add port call" control (ports use the type-ahead search). */
async function tcExtraLookups(pool) {
  const [agents] = await pool.query(
    `SELECT CODE AS id, NAME AS name FROM vendor_master
     WHERE STATUS = 1 AND MCOMPANYID = ?
     ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  return {
    agents: (agents || []).map((row) => ({ id: String(row.id), name: `${row.name || ''} (${row.id})` })),
  };
}

const VOYAGE_ADAPTERS = {
  spot: { load: loadSpotVoyage },
  tc: { load: loadTcVoyage, portCall: tcPortCall, extraLookups: tcExtraLookups },
};

export async function dbGetAgencyLetterForm(comId, profile = 'spot') {
  const pool = getPool();
  const store = getLetterStore(profile);
  if (!comId) {
    const error = new Error('COMID is required.');
    error.status = 400;
    throw error;
  }

  const adapter = VOYAGE_ADAPTERS[store.profile];
  const voyage = await adapter.load(pool, store, comId);
  const lookups = {
    ...await dbGetAgencyLetterLookups(),
    ...await adapter.extraLookups?.(pool),
  };
  const ctx = { comId, noonReports: await loadNoonReportEtas(pool, voyage.imoNo) };

  const ports = [];
  for (const candidate of voyage.candidates) {
    ports.push(await buildLetterPort(pool, store, ctx, candidate));
  }

  return {
    comId: String(comId),
    ...voyage.header,
    ports,
    lookups,
  };
}

/** TC "Add port call": the same Port object a loaded tab has, for a port and agent picked by hand. */
export async function dbGetAgencyLetterPort(profile, { comId, portId, agentCode }) {
  const pool = getPool();
  const store = getLetterStore(profile);
  if (!comId) {
    const error = new Error('COMID is required.');
    error.status = 400;
    throw error;
  }
  const adapter = VOYAGE_ADAPTERS[store.profile];
  if (!adapter.portCall) {
    const error = new Error('Port calls come from the cost sheet for this voyage.');
    error.status = 400;
    throw error;
  }
  const voyage = await adapter.load(pool, store, comId);
  const candidate = await adapter.portCall(pool, voyage, { portId, agentCode });
  const ctx = { comId, noonReports: await loadNoonReportEtas(pool, voyage.imoNo) };
  return buildLetterPort(pool, store, ctx, candidate);
}

/** One header row; the store decides the table and any columns beyond the shared Spot set. */
async function insertLetterRow(connection, store, payload, row) {
  const includeLpDp = store.lpDp && await agencyLetterHasColumn(connection, 'LP_DP', store.letter);
  const columns = {
    COMID: intOrNull(payload.comId),
    MODULEID: intOrNull(MODULE_ID),
    MCOMPANYID: intOrNull(COMPANY_ID),
    PORT: row.port,
    PORTID: intOrNull(payload.portId),
    DATE: row.date,
    VENDORID: payload.vendorId,
    KIND_ATTN_TO: row.kind,
    USERNAMEID: row.usernameId,
    USERNAME: row.username,
    PASSWORD: row.password,
    QTY: decimalOrNull(payload.qty),
    COUNTRY_ID: intOrNull(payload.countryId),
    VSL_CONTACT_DETAILS: '',
    VSL_DETAILS: '',
    VSL_ABOUT: '',
    SHIP_OWNER: payload.shipOwner || null,
    BS_SUPPLIER: '',
    BS_PHYSICAL: '',
    BS_FUEL_GR_SP: '',
    BS_QUANTITY: '',
    BS_DOLOR_APP: '',
    BA_ABOUT: '',
    BA_HSFO_QTY: '',
    BA_SUPPLIER_T_B_AD: '',
    BA_NECESSARY_GUID: '',
    BS_BUNKERING_PORT: '',
    TERMO_OF_TOLERANCE: payload.masterName || '',
    CARGO_PACKING_DESC: payload.cargoDetails || '',
    TOLERANCE_PERCENT_SUB: decimalOrNull(payload.tolerance),
    TOLERANCE_PERCENT_ADD: decimalOrNull(payload.toleranceAdd),
    RANDOMID: intOrNull(payload.randomId),
    STATUS: row.submitId,
    ETA_DATE: row.etaDate,
    BUNKER_SURVEYOR: payload.bunkerSurveyor || '',
    BUNKER_SURVEYORCOM: payload.bunkerSurveyorCom || '',
    LOGINID: intOrNull(appContext.userId) ?? 0,
    ETA_DATE1: row.etaDate1,
    ...(includeLpDp ? { LP_DP: resolveLpDpFlag(payload.portType, payload) } : {}),
    ...store.extraColumns(payload),
  };
  const names = Object.keys(columns);
  const [result] = await connection.query(
    `INSERT INTO ${store.letter} (${names.join(', ')})
     VALUES (${names.map(() => '?').join(', ')})`,
    names.map((name) => columns[name]),
  );
  return result.insertId;
}

/** Save one letter (header, entities, bunkers) for a store, on a connection the caller owns. */
export async function saveAgencyLetterOn(connection, store, payload = {}) {
  try {
    const comId = payload.comId;
    const portType = String(payload.portType || '');
    const port = storedPortType(portType);
    const portId = payload.portId;
    const randomId = payload.randomId;
    const vendorId = payload.vendorId;
    let username = String(payload.username || '').trim();
    const submitId = Number(payload.submitId) === 2 ? 2 : 1;
    const genAgencyId = payload.genAgencyId || null;

    if (!comId || !port || !portId || !randomId || !vendorId) {
      const error = new Error('Missing required port / agent details.');
      error.status = 400;
      throw error;
    }
    if (!payload.etaDate1) {
      const error = new Error('Please add ETA Date.');
      error.status = 400;
      throw error;
    }

    if (!username) {
      const vendor = await getVendorByCode(connection, vendorId);
      username = generateAgentUsername(vendor?.NAME || vendorId, payload.date || todayDmy());
    }
    if (!username) {
      const error = new Error('Unable to generate agent username.');
      error.status = 400;
      throw error;
    }

    await connection.beginTransaction();

    const letterType = String(payload.letterType || '').trim();
    const date = parseDmyDate(payload.date || todayDmy(), false);
    const etaDate1 = parseDmyDate(payload.etaDate1, true);
    const etaDate = parseDmyDate(payload.etaDate, true);
    const entities = Array.isArray(payload.entities) ? payload.entities : [];
    const bunkers = Array.isArray(payload.bunkers) ? payload.bunkers : [];
    let password = String(payload.password || '').trim();

    // Reuse existing agent-portal credentials for this port call when saving another letter type.
    if (!password || !username) {
      const [[priorCreds]] = await connection.query(
        `SELECT USERNAME, PASSWORD FROM ${store.letter}
         WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
           AND PORT = ? AND PORTID = ? AND RANDOMID = ?
           AND TRIM(IFNULL(USERNAME, '')) <> ''
           AND TRIM(IFNULL(PASSWORD, '')) <> ''
         ORDER BY ${store.id} DESC
         LIMIT 1`,
        [comId, MODULE_ID, COMPANY_ID, port, portId, randomId],
      );
      if (priorCreds) {
        if (!username) username = String(priorCreds.USERNAME || '').trim();
        if (!password) password = String(priorCreds.PASSWORD || '').trim();
      }
    }
    if (!password) password = generateAgentPassword();

    let savedId = genAgencyId;
    const newRow = (kind) => ({
      port, date, kind, username, password, submitId, etaDate, etaDate1,
    });

    if (letterType) {
      // One saved history item per letter type per port call (port + randomId).
      const [typeExisting] = await connection.query(
        `SELECT ${store.id} FROM ${store.letter}
         WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
           AND PORT = ? AND PORTID = ? AND RANDOMID = ?
           AND KIND_ATTN_TO = ?`,
        [comId, MODULE_ID, COMPANY_ID, port, portId, randomId, letterType],
      );
      if (typeExisting.length) {
        const error = new Error('This letter has already been saved for this port.');
        error.status = 409;
        error.msg = 3;
        throw error;
      }

      const usernameId = await getMaxAgencyNumber(connection, store);
      savedId = await insertLetterRow(connection, store, payload, { ...newRow(letterType), usernameId });
    } else {
      const [existing] = await connection.query(
        `SELECT ${store.id} FROM ${store.letter}
         WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
           AND PORT = ? AND PORTID = ? AND VENDORID = ?
           AND RANDOMID = ? AND USERNAME = ?`,
        [comId, MODULE_ID, COMPANY_ID, port, portId, vendorId, randomId, username],
      );

      if (!existing.length) {
        const usernameId = await getMaxAgencyNumber(connection, store);
        savedId = await insertLetterRow(connection, store, payload, { ...newRow(''), usernameId });
      } else if (genAgencyId) {
        const includeLpDp = store.lpDp && await agencyLetterHasColumn(connection, 'LP_DP', store.letter);
        const lpDpValue = resolveLpDpFlag(portType, payload);
        await connection.query(
          `UPDATE ${store.letter} SET
             DATE = ?, VENDORID = ?, USERNAME = ?, PASSWORD = ?, QTY = ?, COUNTRY_ID = ?,
             SHIP_OWNER = ?, TERMO_OF_TOLERANCE = ?, CARGO_PACKING_DESC = ?,
             TOLERANCE_PERCENT_SUB = ?, RANDOMID = ?, STATUS = ?, ETA_DATE = ?,
             BUNKER_SURVEYOR = ?, BUNKER_SURVEYORCOM = ?, ETA_DATE1 = ?
             ${includeLpDp ? ', LP_DP = ?' : ''}
           WHERE ${store.id} = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
             AND PORT = ? AND PORTID = ? AND VENDORID = ?`,
          [
            date, vendorId, username, password, decimalOrNull(payload.qty), intOrNull(payload.countryId),
            payload.shipOwner || null, payload.masterName || '', payload.cargoDetails || '',
            decimalOrNull(payload.tolerance), intOrNull(randomId), submitId, etaDate,
            payload.bunkerSurveyor || '', payload.bunkerSurveyorCom || '', etaDate1,
            ...(includeLpDp ? [lpDpValue] : []),
            genAgencyId, intOrNull(comId), intOrNull(MODULE_ID), intOrNull(COMPANY_ID),
            port, intOrNull(portId), vendorId,
          ],
        );
        await connection.query(`DELETE FROM ${store.entities} WHERE ${store.id} = ?`, [genAgencyId]);
        await connection.query(`DELETE FROM ${store.bunkers} WHERE ${store.id} = ?`, [genAgencyId]);
        savedId = genAgencyId;
      } else {
        const error = new Error('This agent already exists for this port.');
        error.status = 409;
        error.msg = 1;
        throw error;
      }
    }

    for (const entity of entities) {
      if (!entity?.entity || !entity?.name || !entity?.email) continue;
      await connection.query(
        `INSERT INTO ${store.entities} (${store.id}, ENTITY, ENTITY_NAME, EMAILID)
         VALUES (?, ?, ?, ?)`,
        [savedId, entity.entity, entity.name, entity.email],
      );
    }

    for (const bunker of bunkers) {
      if (!bunker?.grade || !bunker?.supplier || !bunker?.physical || !bunker?.quantity) continue;
      await connection.query(
        `INSERT INTO ${store.bunkers}
           (${store.id}, GRADE, SUPPLIER, PHYSICAL, QUANTITY, BUNKERPORT)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [savedId, bunker.grade, bunker.supplier, bunker.physical, bunker.quantity, bunker.bunkerPort || ''],
      );
    }

    await connection.commit();
    return { msg: 0, genAgencyId: savedId, submitId };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

export async function dbSaveAgencyLetter(payload = {}, profile = 'spot') {
  const store = getLetterStore(profile);
  const connection = await getPool().getConnection();
  try {
    return await saveAgencyLetterOn(connection, store, payload);
  } finally {
    connection.release();
  }
}

export async function deleteAgencyLetterOn(connection, store, genAgencyId) {
  try {
    await connection.beginTransaction();
    let lpCostId = null;
    if (store.loadPortCost) {
      try {
        const [[row]] = await connection.query(
          'SELECT LP_COST_ID FROM loadport_cost_master WHERE GEN_AGENCY_ID = ? LIMIT 1',
          [genAgencyId],
        );
        lpCostId = row?.LP_COST_ID || null;
      } catch {
        lpCostId = null;
      }
    }

    await connection.query(`DELETE FROM ${store.entities} WHERE ${store.id} = ?`, [genAgencyId]);
    await connection.query(`DELETE FROM ${store.bunkers} WHERE ${store.id} = ?`, [genAgencyId]);
    const [result] = await connection.query(
      `DELETE FROM ${store.letter} WHERE ${store.id} = ?`,
      [genAgencyId],
    );
    if (lpCostId) {
      await connection.query('DELETE FROM loadport_cost_slave WHERE LP_COST_ID = ?', [lpCostId]).catch(() => {});
      await connection.query('DELETE FROM loadport_cost_master WHERE LP_COST_ID = ?', [lpCostId]).catch(() => {});
    }
    if (!result.affectedRows) {
      const error = new Error('Agency letter not found.');
      error.status = 404;
      throw error;
    }
    await connection.commit();
    return { msg: 0 };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

export async function dbDeleteAgencyLetter(genAgencyId, profile = 'spot') {
  const store = getLetterStore(profile);
  const connection = await getPool().getConnection();
  try {
    return await deleteAgencyLetterOn(connection, store, genAgencyId);
  } finally {
    connection.release();
  }
}
/**
 * PHP getPortNameBasedOnCode: PortCode → "PortName(Country)".
 * React UI may store PortId — accept either.
 */
async function resolveBunkerPortLabel(pool, bunkerPort) {
  if (bunkerPort == null || bunkerPort === '') return '';
  const key = String(bunkerPort);
  const sql = `
    SELECT pm.PortName AS portName, cm.COUNTRY_NAME AS countryName
    FROM port_master pm
    LEFT JOIN country_master cm ON cm.COUNTRYID = pm.COUNTRY_NAME
    WHERE pm.PortCode = ? OR pm.PortId = ?
    LIMIT 1`;
  const [[row]] = await pool.query(sql, [key, key]).catch(() => [[null]]);
  if (!row?.portName) return key;
  return row.countryName ? `${row.portName}(${row.countryName})` : row.portName;
}

/** Spot: voyage facts for the letter PDFs come from the freight cost estimate and its legs. */
async function spotPdfVoyage(pool, letter) {
  const [[compare]] = await pool.query(
    `SELECT MESSAGE, VESSEL_IMO_ID, CARGO_ID, MATERIALID, QTY_VENDORID
     FROM freight_cost_estimate_compare
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [letter.COMID, letter.MODULEID || MODULE_ID, letter.MCOMPANYID || COMPANY_ID],
  ).catch(() => [[null]]);

  let chartererName = '';
  if (compare?.QTY_VENDORID) {
    const [[charterer]] = await pool.query(
      `SELECT NAME FROM vendor_master WHERE CODE = ? AND MCOMPANYID = ? LIMIT 1`,
      [compare.QTY_VENDORID, letter.MCOMPANYID || COMPANY_ID],
    ).catch(() => [[null]]);
    chartererName = charterer?.NAME || '';
  }

  // Port rotation for voyage instructions (LP / DP on latest cost sheet).
  let portRotation = [];
  let portsSummary = '';
  try {
    const costSheetId = await getLatestCostSheetId(pool, letter.COMID).catch(() => null);
    if (costSheetId) {
      const [legs] = await pool.query(
        `SELECT FROM_PORT, TO_PORT, RANDOMID, LOAD_PORT_QTY, DISC_PORT_QTY,
                PORT_COSTLP_VENDOR, PORT_COSTDP_VENDOR
         FROM freight_cost_estimete_slave1
         WHERE FCAID = ?
         ORDER BY FCA_SLAVEID ASC`,
        [costSheetId],
      ).catch(() => [[]]);
      const rotation = [];
      for (const leg of legs || []) {
        if (leg.FROM_PORT) {
          const name = await getPortName(pool, leg.FROM_PORT);
          if (String(name || '').trim().toUpperCase() !== 'TBN') {
            const vendor = await getVendorByCode(pool, leg.PORT_COSTLP_VENDOR);
            const eta = await getEtaFixture(pool, letter.COMID, 'LP', leg.FROM_PORT, leg.RANDOMID);
            rotation.push({
              port: name || String(leg.FROM_PORT),
              event: `Load Cargo${leg.LOAD_PORT_QTY ? ` (${leg.LOAD_PORT_QTY} MT)` : ''}`,
              eta: eta || '',
              agent: vendor?.NAME || '',
            });
          }
        }
        if (leg.TO_PORT && String(leg.TO_PORT) !== String(leg.FROM_PORT)) {
          const name = await getPortName(pool, leg.TO_PORT);
          if (String(name || '').trim().toUpperCase() !== 'TBN') {
            const vendor = await getVendorByCode(pool, leg.PORT_COSTDP_VENDOR);
            const eta = await getEtaFixture(pool, letter.COMID, 'DP', leg.TO_PORT, leg.RANDOMID);
            rotation.push({
              port: name || String(leg.TO_PORT),
              event: 'Discharge',
              eta: eta || '',
              agent: vendor?.NAME || '',
            });
          }
        }
      }
      portRotation = rotation;
      portsSummary = rotation.map((row) => row.port).filter(Boolean).join(' / ');
    }
  } catch {
    portRotation = [];
  }

  let vesselImoId = compare?.VESSEL_IMO_ID;
  let cargoIdFallback = compare?.CARGO_ID || '';
  let costSheetIdForVessel = null;
  if (!vesselImoId) {
    const costSheetId = await getLatestCostSheetId(pool, letter.COMID).catch(() => null);
    if (costSheetId) {
      costSheetIdForVessel = costSheetId;
      const [[sheet]] = await pool.query(
        `SELECT VESSEL_IMO_ID, CARGO_ID FROM freight_cost_estimete_master WHERE FCAID = ? LIMIT 1`,
        [costSheetId],
      ).catch(() => [[null]]);
      vesselImoId = sheet?.VESSEL_IMO_ID || vesselImoId;
      if (!cargoIdFallback && sheet?.CARGO_ID) cargoIdFallback = sheet.CARGO_ID;
    }
  } else {
    costSheetIdForVessel = await getLatestCostSheetId(pool, letter.COMID).catch(() => null);
  }

  const { vesselName, vessel } = await loadAgencyLetterVessel(pool, vesselImoId, costSheetIdForVessel);

  let cargoName = '';
  const cargoIds = String(cargoIdFallback || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (cargoIds.length) {
    const placeholders = cargoIds.map(() => '?').join(',');
    const [materials] = await pool.query(
      `SELECT MATERIAL_TYPE FROM cargo_master WHERE MATERIALID IN (${placeholders})`,
      cargoIds,
    ).catch(() => [[]]);
    cargoName = (materials || []).map((row) => row.MATERIAL_TYPE).filter(Boolean).join(', ');
  }

  return {
    nomId: compare?.MESSAGE || '',
    chartererName,
    cpDate: '',
    cargoName,
    portsSummary,
    portRotation,
    vesselName,
    vessel,
  };
}

/**
 * TC: voyage facts come from the TC estimate. The rotation is every port call saved for the
 * nomination, in the order they were added (as the page's tabs and preview show them); the
 * printed letter's own call carries that letter's ETA.
 */
export async function tcPdfVoyage(pool, letter, { portName, agentName }) {
  const store = getLetterStore('tc');
  const master = await getLatestTcMaster(pool, letter.COMID);
  const nomId = await getTcCompareMessage(pool, letter.COMID);
  const { vesselName, vessel } = await loadAgencyLetterVessel(pool, master?.VESSEL_IMO_ID);
  const charterer = await getVendorByCode(pool, master?.SEL_CHARTERER);
  const [calls] = await pool.query(
    `SELECT g.PORTID, g.VENDORID, MAX(g.ETA_DATE1) AS ETA, pm.PortName AS portName, vm.NAME AS agentName
     FROM ${store.letter} g
     LEFT JOIN port_master pm ON pm.PortId = g.PORTID
     LEFT JOIN vendor_master vm ON vm.CODE = g.VENDORID AND vm.MCOMPANYID = g.MCOMPANYID
     WHERE g.COMID = ? AND g.MODULEID = ? AND g.MCOMPANYID = ? AND g.PORT = ?
     GROUP BY g.PORTID, g.VENDORID, pm.PortName, vm.NAME
     ORDER BY MIN(g.${store.id}) ASC`,
    [letter.COMID, MODULE_ID, COMPANY_ID, TC_PORT_TYPE],
  );
  const isThisCall = (call) => String(call.PORTID) === String(letter.PORTID)
    && String(call.VENDORID) === String(letter.VENDORID);
  const portRotation = calls.length
    ? calls.map((call) => ({
      port: call.portName || '',
      event: 'Port call',
      eta: blankDate(isThisCall(call) ? letter.ETA_DATE1 : call.ETA, true),
      agent: call.agentName || '',
    }))
    : [{ port: portName, event: 'Port call', eta: blankDate(letter.ETA_DATE1, true), agent: agentName }];
  return {
    nomId,
    chartererName: charterer?.NAME || '',
    cpDate: blankDate(master?.CP_DATE1),
    cargoName: '',
    portsSummary: portRotation.map((row) => row.port).filter(Boolean).join(' / '),
    portRotation,
    vesselName,
    vessel,
  };
}

const PDF_VOYAGE_ADAPTERS = { spot: spotPdfVoyage, tc: tcPdfVoyage };

/**
 * Data for port-related letter PDFs (legacy allPdf.php id 2 / 51 / 63 / 65).
 */
export async function dbGetAgencyLetterForPdf(genAgencyId, opts = {}) {
  const pool = getPool();
  const store = getLetterStore(opts.profile);
  const id = Number(genAgencyId);
  if (!Number.isFinite(id) || id <= 0) {
    const error = new Error('Agency letter id is required.');
    error.status = 400;
    throw error;
  }

  const [[letter]] = await pool.query(
    `SELECT * FROM ${store.letter} WHERE ${store.id} = ? LIMIT 1`,
    [id],
  );
  if (!letter) {
    const error = new Error('Agency letter not found.');
    error.status = 404;
    throw error;
  }

  const agentCode = opts.agentCode || letter.VENDORID;
  const [[agent]] = await pool.query(
    `SELECT NAME, STREET_1, STREET_2, PHONE, EMAILID FROM vendor_master
     WHERE CODE = ? AND MCOMPANYID = ? LIMIT 1`,
    [agentCode, letter.MCOMPANYID || COMPANY_ID],
  ).catch(() => [[null]]);

  const [[port]] = await pool.query(
    `SELECT PortName FROM port_master WHERE PortId = ? LIMIT 1`,
    [letter.PORTID],
  ).catch(() => [[null]]);

  const [[company]] = await pool.query(
    `SELECT COMPANY_NAME, ADDRESS, PHONE_NO, EMAIL_ID, WEBSITE
     FROM company_master WHERE COMPANYID = ? LIMIT 1`,
    [letter.MCOMPANYID || COMPANY_ID],
  ).catch(async () => {
    const [[fallback]] = await pool.query(
      `SELECT COMPANY_NAME, ADDRESS, PHONE_NO, EMAIL_ID
       FROM company_master WHERE COMPANYID = ? LIMIT 1`,
      [letter.MCOMPANYID || COMPANY_ID],
    ).catch(() => [[null]]);
    return [[fallback]];
  });

  const [[user]] = await pool.query(
    `SELECT CONTACT_PERSON, USERNAME, MCOMPANYID
     FROM login WHERE LOGINID = ? LIMIT 1`,
    [letter.LOGINID],
  ).catch(() => [[null]]);

  let shipOwner = null;
  if (letter.SHIP_OWNER) {
    const [[row]] = await pool.query(
      `SELECT NAME, STREET_1, STREET_2, PHONE, EMAILID FROM vendor_master
       WHERE CODE = ? AND MCOMPANYID = ? LIMIT 1`,
      [letter.SHIP_OWNER, letter.MCOMPANYID || COMPANY_ID],
    ).catch(() => [[null]]);
    shipOwner = row || null;
  }

  const [entities] = await pool.query(
    `SELECT ENTITY, ENTITY_NAME, EMAILID
     FROM ${store.entities}
     WHERE ${store.id} = ?
     ORDER BY ${store.entitiesPk} ASC`,
    [id],
  ).catch(() => [[]]);

  const [bunkers] = await pool.query(
    `SELECT GRADE, SUPPLIER, PHYSICAL, QUANTITY, BUNKERPORT
     FROM ${store.bunkers}
     WHERE ${store.id} = ?
     ORDER BY ${store.bunkersPk} ASC`,
    [id],
  ).catch(() => [[]]);

  const bunkerRows = await Promise.all((bunkers || []).map(async (row) => ({
    grade: row.GRADE ?? '',
    supplier: row.SUPPLIER ?? '',
    physical: row.PHYSICAL ?? '',
    quantity: row.QUANTITY ?? '',
    bunkerPort: await resolveBunkerPortLabel(pool, row.BUNKERPORT),
  })));

  const bunkeringPort = bunkerRows.find((row) => row.bunkerPort)?.bunkerPort
    || (port?.PortName || '')
    || '';

  let countryName = '';
  if (letter.COUNTRYID) {
    const [[country]] = await pool.query(
      `SELECT COUNTRY_NAME FROM country_master WHERE COUNTRYID = ? LIMIT 1`,
      [letter.COUNTRYID],
    ).catch(() => [[null]]);
    countryName = country?.COUNTRY_NAME || '';
  }

  const {
    nomId, chartererName, cpDate, cargoName, portsSummary, portRotation, vesselName, vessel,
  } = await PDF_VOYAGE_ADAPTERS[store.profile](pool, letter, {
    portName: port?.PortName || opts.portName || '',
    agentName: agent?.NAME || '',
  });

  const agentAddressLines = String(agent?.STREET_1 || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  return {
    genAgencyId: id,
    comId: letter.COMID,
    portType: opts.portType || letter.PORT || '',
    portId: letter.PORTID,
    portName: port?.PortName || opts.portName || '',
    countryName,
    bunkeringPort,
    agentCode,
    agentName: agent?.NAME || '',
    agentEmail: agent?.EMAILID || '',
    agentAddressLines,
    agentStreet2: agent?.STREET_2 || '',
    username: letter.USERNAME ?? '',
    password: letter.PASSWORD ?? '',
    qty: letter.QTY ?? '',
    cargoName,
    cargoDetails: letter.CARGO_PACKING_DESC ?? '',
    tolerance: letter.TOLERANCE_PERCENT_SUB ?? '',
    masterName: letter.TERMO_OF_TOLERANCE ?? '',
    etaDate1: blankDate(letter.ETA_DATE1, true),
    etaDate: blankDate(letter.ETA_DATE, true) || '00:00',
    date: blankDate(letter.DATE),
    vesselName,
    vessel,
    nomId,
    chartererName,
    cpDate,
    portsSummary,
    portRotation,
    cargoSpecs: [
      { label: 'Cargo Grade', value: cargoName },
      {
        label: 'Quantity & Tolerance',
        value: [
          letter.QTY != null && letter.QTY !== '' ? `${letter.QTY} Metric Tons` : '',
          letter.TOLERANCE_PERCENT_SUB ? `(+/- ${letter.TOLERANCE_PERCENT_SUB})` : '',
        ].filter(Boolean).join(' '),
      },
      { label: 'Cargo Details', value: letter.CARGO_PACKING_DESC ?? '' },
    ].filter((row) => String(row.value || '').trim()),
    opsInstructions: [
      letter.CARGO_PACKING_DESC || '',
      letter.TERMO_OF_TOLERANCE ? `Terms / Master: ${letter.TERMO_OF_TOLERANCE}` : '',
    ].filter(Boolean),
    companyName: company?.COMPANY_NAME || '',
    companyAddress: company?.ADDRESS || '',
    companyPhone: company?.PHONE_NO || '',
    companyEmail: company?.EMAIL_ID || '',
    companyWebsite: company?.WEBSITE || process.env.COMPANY_WEBSITE || 'www.zafirast.com',
    agentLoginUrl: process.env.AGENT_LOGIN_URL
      || '/agent/login',
    contactPerson: user?.CONTACT_PERSON || user?.USERNAME || '',
    contactAddress: '',
    contactPhone: '',
    contactEmail: '',
    shipOwnerName: shipOwner?.NAME || '',
    shipOwnerAddress: shipOwner?.STREET_1 || '',
    shipOwnerPerson: shipOwner?.STREET_2 || '',
    shipOwnerPhone: shipOwner?.PHONE || '',
    shipOwnerEmail: shipOwner?.EMAILID || '',
    bunkerSurveyor: letter.BUNKER_SURVEYOR ?? '',
    bunkerSurveyorCom: letter.BUNKER_SURVEYORCOM ?? '',
    entities: (entities || []).map((row) => ({
      entity: row.ENTITY != null ? String(row.ENTITY) : '',
      name: row.ENTITY_NAME ?? '',
      email: row.EMAILID ?? '',
    })),
    bunkers: bunkerRows,
  };
}
