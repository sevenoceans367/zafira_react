import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { agencyLetterHasColumn } from './agencyLetterDb.js';
import { loadSofRecord } from './sofDb.js';
import { lockSofLaytimeNomination } from './sofLaytimeNomination.js';
import { laytimeRateUnitFromEstimateType } from './laytimeRateUnit.js';
import { assertLaytimeSaveVersion, laytimeSaveVersion, loadLaytimeNegotiations, prepareLaytimeNegotiations, saveLaytimeNegotiations } from './laytimeNegotiationDb.js';
import { getLaytimeNegotiationMigrationState } from '../migrations/laytimeNegotiationMigration.js';
import {
  calculateLaytimeForSave,
  durationForPersist,
  isNamedTankerEntity,
  mergeTankerEntityRows,
  pickOrdinaryNominationLetter,
  validateTankerLaytimePayload,
} from './laytimeTankerValidation.js';
import { laytimeBillingBlock, laytimeModeConflict, REVERSIBLE_SUCCESSOR_REQUIRED, TANKER_OWN_ALLOWANCE_REQUIRED } from './laytimeOptions.js';
import { calcDryLaytimeAllowed, calcTankerLaytimeAllowed, recomputePortDraft, weightedDeductionHours } from './laytimeCalculations.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

function negotiationActorId(user) {
  if (!user || !['internal_user', 'mgmt_user', 'rm_user'].includes(user.userType) || String(user.companyId) !== String(COMPANY_ID)
    || (user.moduleId != null && String(user.moduleId) !== String(MODULE_ID))) return null;
  const id = Number(user.id);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

function blankDateTime(value) {
  if (!value) return '';
  const raw = String(value);
  if (raw.startsWith('0000-00-00') || raw.includes('1970-01-01')) return '';
  if (!(value instanceof Date)) {
    const dmy = raw.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::\d{1,2})?)?$/);
    if (dmy) {
      const [, dd, mm, yyyy, hh = '00', min = '00'] = dmy;
      if (Number(yyyy) <= 1970) return '';
      return `${dd.padStart(2, '0')}-${mm.padStart(2, '0')}-${yyyy} ${hh.padStart(2, '0')}:${min.padStart(2, '0')}`;
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()) || date.getFullYear() <= 1970) {
    // Already stored as display string (dd-mm-yyyy hh:mm)
    const dmy = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/);
    if (dmy) return raw.trim();
    return '';
  }
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d}-${m}-${y} ${hh}:${mm}`;
}

function parseDmyDateTime(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if (!match) {
    const fallback = new Date(raw);
    if (Number.isNaN(fallback.getTime())) return null;
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}-${String(fallback.getDate()).padStart(2, '0')} ${String(fallback.getHours()).padStart(2, '0')}:${String(fallback.getMinutes()).padStart(2, '0')}:00`;
  }
  const [, dd, mm, yyyy, hh = '00', min = '00'] = match;
  return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')} ${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;
}

function str(value) {
  if (value == null) return '';
  return String(value);
}

function strOrNull(value) {
  const s = String(value ?? '').trim();
  return s === '' ? null : s;
}

function numOrNull(value) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function hasValue(value) {
  if (value == null) return false;
  const s = String(value).trim();
  return s !== '' && s.toLowerCase() !== 'null';
}

export function normalizeKeepAttachments(keepFiles, keepFileNames = null) {
  if (!Array.isArray(keepFiles)) return { files: null, names: null };
  const files = [];
  const names = [];
  keepFiles.forEach((entry, index) => {
    const file = String(entry && typeof entry === 'object' ? entry.file ?? '' : entry ?? '').trim();
    if (!file) return;
    const explicitName = Array.isArray(keepFileNames) ? String(keepFileNames[index] ?? '').trim() : '';
    const objectName = entry && typeof entry === 'object' ? String(entry.name ?? '').trim() : '';
    files.push(file);
    names.push(explicitName || objectName || file);
  });
  return { files, names };
}

export function mergeLaytimeAttachments(keepFiles, keepFileNames, uploads = []) {
  const kept = normalizeKeepAttachments(keepFiles, keepFileNames);
  const added = normalizeKeepAttachments(uploads.map(({ filename, originalname }) => ({
    file: filename, name: originalname,
  })));
  if (!added.files.length) return kept;
  return {
    files: [...(kept.files || []), ...added.files],
    names: [...(kept.names || []), ...added.names],
  };
}

export function resolveLaytimeAttachments(existing, { keepFiles, keepFileNames, attachmentUploads } = {}) {
  if (!Array.isArray(keepFiles) && attachmentUploads?.length) {
    keepFiles = str(existing?.ATTACHMENTS || '').split(',');
    keepFileNames = str(existing?.ATTACHMENTS_NAME || '').split(',');
  }
  const { files, names } = mergeLaytimeAttachments(keepFiles, keepFileNames, attachmentUploads);
  return {
    attachments: files?.join(',') ?? str(existing?.ATTACHMENTS || ''),
    attachmentNames: names?.join(',') ?? str(existing?.ATTACHMENTS_NAME || ''),
  };
}

function isEmptyDateTime(value) {
  if (value == null) return true;
  const raw = String(value).trim();
  if (!raw || raw.startsWith('0000-00-00') || raw.includes('1970-01-01')) return true;
  return blankDateTime(value) === '' && !/^\d{1,2}-\d{1,2}-\d{4}/.test(raw);
}

function flag01(value, defaultValue = '0') {
  if (value == null || value === '') return defaultValue;
  return Number(value) === 1 || value === true || value === '1' ? '1' : '0';
}

function parseApprovers(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseUploads(attachments, attachmentNames) {
  const files = String(attachments || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const names = String(attachmentNames || '')
    .split(',')
    .map((part) => part.trim());
  return files.map((file, index) => ({
    file,
    name: names[index] || file,
  }));
}

async function getPortName(pool, portId) {
  if (!portId) return '';
  const [[row]] = await pool.query(
    `SELECT PortName, COUNTRY_KEY FROM port_master WHERE PortId = ? LIMIT 1`,
    [portId],
  ).catch(() => [[null]]);
  if (!row?.PortName) return '';
  return row.COUNTRY_KEY ? `${row.PortName} (${row.COUNTRY_KEY})` : row.PortName;
}

async function getCountryName(pool, countryId) {
  if (!hasValue(countryId)) return '';
  const [[row]] = await pool.query(
    `SELECT COUNTRY_NAME FROM country_master WHERE COUNTRYID = ? LIMIT 1`,
    [countryId],
  ).catch(() => [[null]]);
  return row?.COUNTRY_NAME || '';
}

export async function getLatestCostSheetId(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimete_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     ORDER BY FCAID DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  return row?.FCAID || null;
}

/** Same FCAID resolution as GET laytime form: latest sheet, else compare.FCAID. */
export async function resolveLaytimeFcaId(pool, comId) {
  const latest = await getLatestCostSheetId(pool, comId);
  if (latest) return latest;
  const [[compare]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimate_compare
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  ).catch(() => [[null]]);
  return compare?.FCAID || null;
}

async function loadVesselParticulars(pool, fcaId) {
  const [[row]] = await pool.query(
    `SELECT m.ESTIMATE_TYPE,
            vim.VESSEL_NAME, vim.YEARBUILT, vim.GRT_NRT, vim.NRT, vim.FLAG, vim.DWT, vim.LOA,
            vim.CARGO_GEAR, vim.HATCH_SIZE, vim.TANKER_CARGO_PUMP, vim.TANKER_PUMP_MAINCAP
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.FCAID = ?
     LIMIT 1`,
    [fcaId],
  ).catch(() => [[null]]);

  const estimateType = row?.ESTIMATE_TYPE != null ? Number(row.ESTIMATE_TYPE) : null;
  const isTanker = estimateType === 2;
  const flagName = await getCountryName(pool, row?.FLAG);
  const grt = str(row?.GRT_NRT);
  const nrt = str(row?.NRT);

  return {
    vesselName: str(row?.VESSEL_NAME),
    built: str(row?.YEARBUILT),
    grtNrt: (grt || nrt) ? `${grt}/${nrt}` : '',
    flag: flagName,
    dwt: str(row?.DWT),
    loaBeam: str(row?.LOA),
    estimateType,
    gearLabel: isTanker ? 'NO. OF CARGO PUMP(Main)' : 'GEAR/GRABS',
    gearValue: isTanker ? str(row?.TANKER_CARGO_PUMP) : str(row?.CARGO_GEAR),
    hatchLabel: isTanker ? 'CARGO PUMP MAIN CAP(CBM/Hr)' : 'HATCH/HOLD',
    hatchValue: isTanker ? str(row?.TANKER_PUMP_MAINCAP) : str(row?.HATCH_SIZE),
  };
}

/** LP/DP ports from laden cost-sheet legs, with agency-letter fallbacks when no costs exist. */
async function loadPortTabs(pool, fcaId, comId = null, isDry = false) {
  const optionalColumns = ['DEMMRATELP', 'DEMMRATEDP', ...(isDry ? ['LOAD_PORT_RATE', 'DISC_PORT_RATE'] : [])];
  const legSql = (columns) => `SELECT FROM_PORT, TO_PORT, RANDOMID, LOAD_PORT_QTY, DISC_PORT_QTY,
            PORT_COSTLP_VENDOR, PORT_COSTDP_VENDOR, PORT_COSTTP_VENDOR,
            LOAD_PORT_COST, DISC_PORT_COST, TRANSIT_PORT_COST, PASSAGE_TYPE${columns.map((name) => `, ${name}`).join('')}
     FROM freight_cost_estimete_slave1
     WHERE FCAID = ?
     ORDER BY FCA_SLAVEID ASC`;
  let legs;
  try {
    [legs] = await pool.query(legSql(optionalColumns), [fcaId]);
  } catch (err) {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
    const [columns] = await pool.query('SHOW COLUMNS FROM freight_cost_estimete_slave1');
    const available = new Set(columns.map(({ Field }) => Field.toUpperCase()));
    [legs] = await pool.query(legSql(optionalColumns.filter((name) => available.has(name))), [fcaId]);
  }

  const tabs = [];
  const tabIndexByKey = new Map();

  const pushTab = (tab) => {
    if (!tab?.portId) return;
    const key = `${tab.portType}-${tab.portId}-${tab.randomId}`;
    const existingIdx = tabIndexByKey.get(key);
    if (existingIdx != null) {
      const existing = tabs[existingIdx];
      // Prefer a later nonblank nominated vendor over an earlier blank (do not drop it).
      if (!String(existing.agentVendorCode || '').trim() && String(tab.agentVendorCode || '').trim()) {
        existing.agentVendorCode = tab.agentVendorCode;
      }
      return;
    }
    tabIndexByKey.set(key, tabs.length);
    tabs.push(tab);
  };

  const isTbnName = (name) => {
    const n = String(name || '').trim().toUpperCase();
    return !n || n === 'TBN' || n.startsWith('TBN ');
  };

  for (const leg of legs || []) {
    const fromName = await getPortName(pool, leg.FROM_PORT);
    const toName = await getPortName(pool, leg.TO_PORT);
    const fromIsTbn = isTbnName(fromName);
    const toIsTbn = isTbnName(toName);

    const laden = Number(leg.PASSAGE_TYPE) === 2;
    const hasLp = laden && (hasValue(leg.PORT_COSTLP_VENDOR)
      || Number(leg.LOAD_PORT_COST) > 0
      || Number(leg.LOAD_PORT_QTY) > 0);
    const hasDp = laden && (hasValue(leg.PORT_COSTDP_VENDOR)
      || Number(leg.DISC_PORT_COST) > 0
      || Number(leg.DISC_PORT_QTY) > 0);

    if (!fromIsTbn && hasLp) {
      pushTab({
        portType: 'LP',
        portId: str(leg.FROM_PORT),
        randomId: resolvePortRandomId(leg.RANDOMID, leg.FROM_PORT),
        portName: fromName,
        // Nominated agent vendor (Legacy nominate_agent.php PORT_COSTLP_VENDOR).
        agentVendorCode: str(leg.PORT_COSTLP_VENDOR),
        defaults: {
          loadedQty: leg.LOAD_PORT_QTY != null && leg.LOAD_PORT_QTY !== ''
            ? String(leg.LOAD_PORT_QTY)
            : '',
          demurrageRate: Number(leg.DEMMRATELP) > 0 ? String(leg.DEMMRATELP) : '',
          ...(isDry ? { loadedRate: str(leg.LOAD_PORT_RATE) } : {}),
        },
      });
    }

    if (!toIsTbn && hasDp) {
      pushTab({
        portType: 'DP',
        portId: str(leg.TO_PORT),
        randomId: resolvePortRandomId(leg.RANDOMID, leg.TO_PORT),
        portName: toName,
        agentVendorCode: str(leg.PORT_COSTDP_VENDOR),
        defaults: {
          loadedQty: leg.DISC_PORT_QTY != null && leg.DISC_PORT_QTY !== ''
            ? String(leg.DISC_PORT_QTY)
            : '',
          demurrageRate: Number(leg.DEMMRATEDP) > 0 ? String(leg.DEMMRATEDP) : '',
          ...(isDry ? { loadedRate: str(leg.DISC_PORT_RATE) } : {}),
        },
      });
    }

    if (hasValue(leg.PORT_COSTTP_VENDOR) || Number(leg.TRANSIT_PORT_COST) > 0) {
      const transitPort = hasValue(leg.FROM_PORT) ? leg.FROM_PORT : leg.TO_PORT;
      const transitName = hasValue(leg.FROM_PORT) ? fromName : toName;
      pushTab({
        portType: 'TP', portId: str(transitPort),
        randomId: resolvePortRandomId(leg.RANDOMID, transitPort),
        portName: transitName, agentVendorCode: str(leg.PORT_COSTTP_VENDOR), defaults: {},
      });
    }
  }

  // Last resort: any non-TBN from/to on a leg (agency-letter style), only if
  // the laden pass found no tabs at all.
  if (tabs.length === 0) {
    for (const leg of legs || []) {
      const fromName = await getPortName(pool, leg.FROM_PORT);
      const toName = await getPortName(pool, leg.TO_PORT);
      const fromIsTbn = isTbnName(fromName);
      const toIsTbn = isTbnName(toName);
      const hasLp = hasValue(leg.PORT_COSTLP_VENDOR)
        || Number(leg.LOAD_PORT_COST) > 0
        || Number(leg.LOAD_PORT_QTY) > 0;
      const hasDp = hasValue(leg.PORT_COSTDP_VENDOR)
        || Number(leg.DISC_PORT_COST) > 0
        || Number(leg.DISC_PORT_QTY) > 0;
      if (!hasLp && !hasDp) {
        if (!fromIsTbn && hasValue(leg.FROM_PORT)) {
          pushTab({
            portType: 'LP',
            portId: str(leg.FROM_PORT),
            randomId: resolvePortRandomId(leg.RANDOMID, leg.FROM_PORT),
            portName: fromName || str(leg.FROM_PORT),
            defaults: {
              loadedQty: leg.LOAD_PORT_QTY != null && leg.LOAD_PORT_QTY !== ''
                ? String(leg.LOAD_PORT_QTY)
                : '',
              demurrageRate: Number(leg.DEMMRATELP) > 0 ? String(leg.DEMMRATELP) : '',
              ...(isDry ? { loadedRate: str(leg.LOAD_PORT_RATE) } : {}),
            },
          });
        }
        if (
          !toIsTbn
          && hasValue(leg.TO_PORT)
          && String(leg.TO_PORT) !== String(leg.FROM_PORT)
        ) {
          pushTab({
            portType: 'DP',
            portId: str(leg.TO_PORT),
            randomId: resolvePortRandomId(leg.RANDOMID, leg.TO_PORT),
            portName: toName || str(leg.TO_PORT),
            defaults: {
              loadedQty: leg.DISC_PORT_QTY != null && leg.DISC_PORT_QTY !== ''
                ? String(leg.DISC_PORT_QTY)
                : '',
              demurrageRate: Number(leg.DEMMRATEDP) > 0 ? String(leg.DEMMRATEDP) : '',
              ...(isDry ? { loadedRate: str(leg.DISC_PORT_RATE) } : {}),
            },
          });
        }
      }
    }
  }

  for (const tab of tabs) tab.worksheetCall = true;
  // Keep tabs for ports already saved on this nomination (laytime / SOF).
  if (comId) {
    const [laytimeRows] = await pool.query(
      `SELECT PORT, PORTID, RANDOMID
       FROM laytime_master
       WHERE COMID = ? AND LOGIN = 'INTERNAL_USER'
         AND MODULEID = ? AND MCOMPANYID = ?
         AND PORT IN ('LP', 'DP', 'TP')
       ORDER BY LAYTIME_ID ASC`,
      [comId, MODULE_ID, COMPANY_ID],
    );

    for (const row of laytimeRows || []) {
      const portName = await getPortName(pool, row.PORTID);
      pushTab({
        portType: str(row.PORT),
        portId: str(row.PORTID),
        randomId: resolvePortRandomId(row.RANDOMID, row.PORTID),
        portName: portName || str(row.PORTID),
        defaults: { loadedQty: '' },
      });
    }

    const [sofRows] = await pool.query(
      `SELECT PORT, PORTID, RANDOMID
       FROM sof_master
       WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
         AND PORT IN ('LP', 'DP', 'TP')
       ORDER BY SOFID ASC`,
      [comId, MODULE_ID, COMPANY_ID],
    );

    for (const row of sofRows || []) {
      const portName = await getPortName(pool, row.PORTID);
      pushTab({
        portType: str(row.PORT),
        portId: str(row.PORTID),
        randomId: resolvePortRandomId(row.RANDOMID, row.PORTID),
        portName: portName || str(row.PORTID),
        defaults: { loadedQty: '' },
      });
    }
  }

  return tabs;
}

function cargoWorksheetCalls(tabs) {
  return tabs.filter((tab) => tab.worksheetCall && ['LP', 'DP'].includes(tab.portType));
}

function worksheetCallIndex(calls, current) {
  return calls.findIndex((tab) => tab.portType === current.portType
    && tab.portId === current.portId && tab.randomId === current.randomId);
}

export function previousCargoWorksheetCall(tabs, current) {
  const calls = cargoWorksheetCalls(tabs);
  return calls[worksheetCallIndex(calls, current) - 1];
}

function hasReversibleSuccessor(tabs, current) {
  const calls = cargoWorksheetCalls(tabs);
  const index = worksheetCallIndex(calls, current);
  return index >= 0 && index < calls.length - 1;
}

const usesReversibleCarry = (record) => Number(record?.REVERSIBLE ?? record?.REVERSIABLE) === 1;

// Tanker own allowance without a new column. Legacy stores only the pooled
// LAYTIME_ALLOWED, so own hours are reconstructed as pooled minus the incoming
// reversible carry — and only when that reconstruction is provably current.
// Unprovable states leave own blank and Save/Close require explicit input
// (422) instead of guessing: a stored pooled below the incoming carry predates
// the carry (S2); a predecessor re-saved after this port settled makes the
// stored pooled predate the current carry (S1, proven by child-row save
// order); a non-first call with no carry at all may hide a removed
// zero-counted carry (S3). First calls have no predecessor, so pooled is own.
export async function isCarryStale(db, laytimeId, predecessorLaytimeId) {
  if (!laytimeId || !predecessorLaytimeId) return false;
  const [[mine]] = await db.query(
    `SELECT (SELECT MAX(LAYTIME_LP_SLAVEID) FROM laytime_slave WHERE LAYTIME_ID = ?) AS slave,
            (SELECT MAX(LAYTIME_LP_SLAVEID) FROM laytime_slave1 WHERE LAYTIME_ID = ?) AS slave1`,
    [laytimeId, laytimeId]);
  const [[prev]] = await db.query(
    `SELECT (SELECT MAX(LAYTIME_LP_SLAVEID) FROM laytime_slave WHERE LAYTIME_ID = ?) AS slave,
            (SELECT MAX(LAYTIME_LP_SLAVEID) FROM laytime_slave1 WHERE LAYTIME_ID = ?) AS slave1`,
    [predecessorLaytimeId, predecessorLaytimeId]);
  if (mine?.slave == null && mine?.slave1 == null) return true;
  const newer = (a, b) => a != null && b != null && Number(a) > Number(b);
  return newer(prev?.slave, mine?.slave) || newer(prev?.slave1, mine?.slave1);
}

export function tankerOwnAllowance(record, carry, { firstCall = false, carryStale = false } = {}) {
  if (carry.predecessorLaytimeId || carry.carryError) {
    const pooled = str(record?.LAYTIME_ALLOWED).trim();
    const extra = str(carry.laytimeAllowedExtra).trim();
    if (pooled && extra && Number.isFinite(Number(pooled)) && Number.isFinite(Number(extra))) {
      if (Number(pooled) < Number(extra)) return '';
      if (carryStale) return '';
      return (Number(pooled) - Number(extra)).toFixed(4);
    }
    return '';
  }
  if (firstCall) return str(record?.LAYTIME_ALLOWED);
  return '';
}

export function reversibleCarryFromRecord(record, incoming = {}, activities = [], { isDry, deductions = [] } = {}) {
  if (!usesReversibleCarry(record)) return {};
  if (laytimeModeConflict(record.DETENTION, '1')) {
    return { carryError: 'A preceding reversible port also has Detention on. Resolve its mode before calculating this port.' };
  }
  if (incoming.carryError) return incoming;
  const laytimeAllowedExtra = str(record.LAYTIME_ALLOWED);
  const actualLaytimeExtra = str(record.ACTUAL_LAYTIME);
  if (![laytimeAllowedExtra, actualLaytimeExtra].every((v) => v.trim() && Number.isFinite(Number(v)))) {
    return { carryError: 'Save the preceding reversible port with valid allowance and actual time before calculating this port.' };
  }
  if (Number(record.SUBMITID) !== 5) {
    const expected = isDry ? calcDryLaytimeAllowed({
      loadedQty: record.LOADED_QTY, loadedRate: record.LOADED_RATE, turnTimeToAdd: record.TURN_TIME_TO_ADD,
      laytimeAllowedExtra: incoming.laytimeAllowedExtra,
    }) : calcTankerLaytimeAllowed(tankerOwnAllowance(record, incoming, { firstCall: !incoming.predecessorLaytimeId }), incoming.laytimeAllowedExtra);
    if (!expected && !isDry && incoming.predecessorLaytimeId) {
      return { carryError: 'Enter and save the preceding reversible port’s own allowance before calculating this port.' };
    }
    if (expected && Number(expected) !== Number(laytimeAllowedExtra)) {
      return { carryError: 'The preceding reversible port has a stale allowance. Recalculate and save that port first.' };
    }
    if (activities.length) {
      const actual = recomputePortDraft({ activities, actualLaytimeExtra: incoming.actualLaytimeExtra }, isDry ? 'days' : 'hours',
        { dryLaytime: isDry, editor: true, deductFromActual: false }).actualLaytime;
      if (Number(actual) !== Number(actualLaytimeExtra)) {
        return { carryError: 'The preceding reversible port has stale actual time. Recalculate and save that port first.' };
      }
    }
  }
  const deductionHoursExtra = (incoming.deductionHoursExtra || 0) + weightedDeductionHours(deductions);
  return {
    laytimeAllowedExtra, actualLaytimeExtra, predecessorLaytimeId: str(record.LAYTIME_ID),
    ...(deductionHoursExtra !== 0 && { deductionHoursExtra }),
  };
}

// Resolve explicitly saved predecessors in worksheet order. An ordinary port ends the chain.
async function readReversibleCarry(tabs, current, { readRecord, readActivities, readDeductions, isDry }) {
  const chain = [];
  for (let previous = previousCargoWorksheetCall(tabs, current); previous; previous = previousCargoWorksheetCall(tabs, previous)) {
    const record = await readRecord(previous);
    if (!usesReversibleCarry(record)) break;
    chain.push({ record, previous });
  }
  let carry = {};
  for (const { record, previous } of chain.reverse()) {
    if (carry.carryError) break;
    const activities = Number(record.SUBMITID) === 5 ? [] : await readActivities(previous, record);
    const deductions = await readDeductions(previous, record);
    carry = reversibleCarryFromRecord(record, carry, activities, { isDry, deductions });
  }
  return !carry.carryError && chain.some(({ record }) => Number(record.SUBMITID) !== 5)
    ? { ...carry, hasOpenPredecessor: true }
    : carry;
}

// Call only under the nomination lock. Without carry provenance on old rows,
// a closed successor on the chain must be reopened before changing its inputs.
async function assertNoClosedSuccessor(tabs, current, readRecord) {
  const calls = cargoWorksheetCalls(tabs);
  const index = worksheetCallIndex(calls, current);
  if (index < 0) return;
  for (const next of calls.slice(index + 1)) {
    const record = await readRecord(next);
    if (Number(record?.SUBMITID) === 5) {
      throw Object.assign(new Error('A downstream Laytime port is closed. Reopen that port before changing or reopening its reversible predecessor.'), { status: 409 });
    }
    if (!usesReversibleCarry(record)) break;
  }
}

async function loadNominationLaytimeTabs(connection, fcaId, comId, isDry, nomination) {
  const tabs = await loadPortTabs(connection, fcaId, comId, isDry);
  if (!tabs.some((tab) => tab.worksheetCall) && nomination.FCAID && String(fcaId) !== String(nomination.FCAID)) {
    const nominatedTabs = await loadPortTabs(connection, nomination.FCAID, comId, isDry);
    if (nominatedTabs.some((tab) => tab.worksheetCall)) return nominatedTabs;
  }
  return tabs;
}

async function loadLaytimeRecord(pool, comId, portType, portId, randomId, forUpdate = false) {
  const [[row]] = await pool.query(
    `SELECT *, CAST(LAYTIME_ID AS CHAR) AS resolvedLaytimeId FROM laytime_master
     WHERE COMID = ? AND LOGIN = 'INTERNAL_USER'
       AND MODULEID = ? AND MCOMPANYID = ?
       AND PORT = ? AND PORTID = ? AND COALESCE(RANDOMID, PORTID) = ?
     ORDER BY RANDOMID IS NULL, LAYTIME_ID LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [comId, MODULE_ID, COMPANY_ID, portType, portId, randomId],
  );
  if (!row) return null;
  const { resolvedLaytimeId, ...record } = row;
  return { ...record, LAYTIME_ID: resolvedLaytimeId };
}

function emptyActivity() {
  return {
    activity: '',
    start: '',
    end: '',
    duration: '',
    ltCounts: false,
    ltNoCounts: false,
    ltPartial: '',
    cumulative: '',
    sofLoadPortId: '',
    notes: '',
  };
}

function emptyDeduction() {
  return {
    activity: '',
    start: '',
    end: '',
    duration: '',
    ltPartial: '',
    cumulative: '',
    notes: '',
  };
}

async function loadActivities(pool, laytimeId, sofId, { usesEditor = false, tanker = false, isDry = false, hasSofRange = true } = {}) {
  const editor = Boolean(usesEditor || tanker || isDry);
  if (laytimeId) {
    const [rows] = await pool.query(
      `SELECT * FROM laytime_slave WHERE LAYTIME_ID = ?${isDry ? ' ORDER BY LAYTIME_LP_SLAVEID' : ''}`,
      [laytimeId],
    );
    if (rows?.length) {
      return rows.map((row) => ({
        activity: str(row.ACTIVITYID ?? row.ACTIVITY),
        start: blankDateTime(row.START_DATETIME),
        end: blankDateTime(row.FINISH_DATETIME),
        duration: str(row.DURATION),
        ltCounts: Number(row.LT_C) === 1,
        ltNoCounts: Number(row.LT_NC) === 1,
        ltPartial: str(row.LT_PARTIAL),
        cumulative: str(row.CUMMULATIVE_TIME),
        sofLoadPortId: row.SOFLOADPORTID == null ? '' : String(row.SOFLOADPORTID),
        notes: str(row.NOTES),
      }));
    }
  }

  if (!sofId) return [emptyActivity()];

  // A saved SOF Activity list takes precedence over Key Operations ranges.
  const [legacyRows] = await pool.query(
    `SELECT ACTIVITYID, START_DATETIME, FINISH_DATETIME, DURATION,
            LAY_TIME_COUNT, PORT_TIME_COUNT, NOTES
     FROM sof_slave WHERE SOFID = ? AND GROUP_NAME = '1' ORDER BY SOF_SLAVEID ASC`,
    [sofId],
  );
  if (legacyRows?.length) return legacyRows.map((row) => ({
    activity: str(row.ACTIVITYID), start: blankDateTime(row.START_DATETIME), end: blankDateTime(row.FINISH_DATETIME),
    duration: str(row.DURATION), ltCounts: Number(row.LAY_TIME_COUNT) === 1, ltNoCounts: Number(row.PORT_TIME_COUNT) === 1,
    ltPartial: '', cumulative: '', sofLoadPortId: String(sofId), notes: str(row.NOTES),
  }));

  if (!hasSofRange) return [emptyActivity()];
  const [sofRows] = await pool.query(
    `SELECT ACTIVITY, ACTIVITYDATETIME, ACTIVITYDATETIMETO FROM sof_slave_6
     WHERE SOFID = ?
       AND ACTIVITYDATETIME IS NOT NULL
       AND CAST(ACTIVITYDATETIME AS CHAR) NOT LIKE '0000-00-00%'
       AND ACTIVITYDATETIMETO IS NOT NULL
       AND CAST(ACTIVITYDATETIMETO AS CHAR) NOT LIKE '0000-00-00%'
     ORDER BY ACTIVITYDATETIME ASC`,
    [sofId],
  );

  if (!sofRows?.length) return [emptyActivity()];
  return sofRows.map((row) => ({
    ...emptyActivity(),
    activity: str(row.ACTIVITY),
    start: blankDateTime(row.ACTIVITYDATETIME),
    end: blankDateTime(row.ACTIVITYDATETIMETO),
    ltCounts: false,
    ltPartial: '',
    ...(editor ? { sofLoadPortId: String(sofId) } : {}),
  }));
}

async function loadDeductions(pool, laytimeId) {
  if (!laytimeId) return [emptyDeduction()];
  const [rows] = await pool.query(
    `SELECT * FROM laytime_slave1 WHERE LAYTIME_ID = ?`,
    [laytimeId],
  );
  if (!rows?.length) return [emptyDeduction()];
  return rows.map((row) => ({
    activity: str(row.ACTIVITYID ?? row.ACTIVITY),
    start: blankDateTime(row.START_DATETIME),
    end: blankDateTime(row.FINISH_DATETIME),
    duration: str(row.DURATION),
    ltPartial: str(row.LT_PARTIAL),
    cumulative: str(row.CUMMULATIVE_TIME),
    notes: str(row.NOTES),
  }));
}

function displayTankerEntityDate(value) {
  const raw = str(value).trim();
  if (/^0000-00-00(?: 00:00:00)?$/.test(raw)) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}):\d{2})?$/.exec(raw);
  if (!match) return raw;
  const [, year, month, day, time = '00:00'] = match;
  return `${day}-${month}-${year} ${time}`;
}

async function loadEntityRows(pool, laytimeId, sofId, { usesEditor = false, tanker = false, hasSofRange = true } = {}) {
  const editor = Boolean(usesEditor || tanker);
  let savedRows = [];
  if (laytimeId) {
    const [rows] = await pool.query(editor
      ? 'SELECT ENTITY_NAME, ENTITY_VALUE FROM laytime_slave2 WHERE LAYTIME_ID = ? ORDER BY LAYTIME_SLAVEID ASC'
      : 'SELECT * FROM laytime_slave2 WHERE LAYTIME_ID = ?',
    [laytimeId]);
    savedRows = rows.map(({ ENTITY_NAME: name, ENTITY_VALUE: value }) => ({
      name: str(name),
      value: editor
        ? (isNamedTankerEntity(name) ? displayTankerEntityDate(value) : value)
        : blankDateTime(value) || str(value),
    }));
  }
  if (!sofId || (!editor && savedRows.length)) return savedRows;

  const [sofRows] = await pool.query(
    `SELECT ACTIVITY, ACTIVITYDATETIME FROM sof_slave_6
     WHERE SOFID = ?
       AND ACTIVITYDATETIME IS NOT NULL
       AND CAST(ACTIVITYDATETIME AS CHAR) NOT LIKE '0000-00-00%'
       ${hasSofRange ? `AND (ACTIVITYDATETIMETO IS NULL
                           OR CAST(ACTIVITYDATETIMETO AS CHAR) = ''
                           OR CAST(ACTIVITYDATETIMETO AS CHAR) LIKE '0000-00-00%')` : ''}
     ORDER BY ACTIVITYDATETIME ASC`,
    [sofId],
  );
  const pointEvents = sofRows.map(({ ACTIVITY, ACTIVITYDATETIME }) => {
    const name = str(ACTIVITY);
    const date = blankDateTime(ACTIVITYDATETIME);
    return { name, value: editor && !isNamedTankerEntity(name) ? parseDmyDateTime(date) : date };
  });
  if (!editor) return pointEvents;

  const [rows] = await pool.query(
    `SELECT ENTITY_NAME, ENTITY_VALUE FROM sof_slave_3 WHERE SOFID = ? ORDER BY SOF_SLAVEID ASC`,
    [sofId],
  );
  const slave3Rows = rows.map(({ ENTITY_NAME, ENTITY_VALUE }) => ({
    name: str(ENTITY_NAME),
    value: displayTankerEntityDate(ENTITY_VALUE),
  }));
  return mergeTankerEntityRows(savedRows, pointEvents, slave3Rows);
}

export function deriveMilestonesFromSofRows(keyOpRows = [], cargoRows = []) {
  const findDate = (pattern) => {
    const row = keyOpRows.find(({ ACTIVITY = '' }) => pattern.test(String(ACTIVITY).trim()));
    return blankDateTime(row?.ACTIVITYDATETIME);
  };
  const firstPilot = keyOpRows.find(({ ACTIVITY = '' }) => /^pilot\s+on\s*board$/i.test(String(ACTIVITY).trim()));
  const cargo = cargoRows.find((row) => /^(cargo loaded|cargo discharged)$/i.test(String(row?.ACTIVITY || '').trim())
    && (Number(row?.SHIPFIGURE) > 0 || Number(row?.BLFIGURE) > 0));
  const shipFigure = Number(cargo?.SHIPFIGURE) > 0 ? str(cargo.SHIPFIGURE) : '';
  const blFigure = Number(cargo?.BLFIGURE) > 0 ? str(cargo.BLFIGURE) : '';
  return {
    vesselArrived: findDate(/^eosp$/i),
    norTendered: findDate(/^nor\s+tendered$/i),
    pilotOnBoard: blankDateTime(firstPilot?.ACTIVITYDATETIME),
    loadCommenced: findDate(/^commenced\s+cargo\s+operations$/i),
    loadCompleted: findDate(/^completed\s+cargo\s+operations$/i),
    vesselSailed: findDate(/^(full\s+away\s+on\s+passage|faop)$/i),
    stowageQty: shipFigure || blFigure,
  };
}

export async function loadSofDerivedMilestones(pool, sofId) {
  if (!sofId) return deriveMilestonesFromSofRows();
  const [[keyOpRows], [cargoRows]] = await Promise.all([
    pool.query(
      `SELECT ACTIVITY, ACTIVITYDATETIME FROM sof_slave_6 WHERE SOFID = ? ORDER BY SLAVEID ASC`,
      [sofId],
    ),
    pool.query(
      `SELECT ACTIVITY, SHIPFIGURE, BLFIGURE FROM sof_slave_7 WHERE SOFID = ? ORDER BY SLAVEID ASC`,
      [sofId],
    ),
  ]);
  return deriveMilestonesFromSofRows(keyOpRows || [], cargoRows || []);
}

function pickNonBlank(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text && text.toLowerCase() !== 'null') return text;
  }
  return '';
}

function pickDate(recordValue, sofValue, derivedValue) {
  const rawRecord = String(recordValue ?? '').trim();
  const recordDate = blankDateTime(recordValue);
  const recordFallback = rawRecord && rawRecord !== '0' && rawRecord.toLowerCase() !== 'null'
    && !rawRecord.startsWith('0000-00-00')
    && !rawRecord.includes('1970-01-01')
    ? rawRecord
    : '';
  return recordDate || recordFallback || blankDateTime(sofValue) || blankDateTime(derivedValue);
}

export function mapMasterFields(record, sof, defaults = {}, sofDerived = {}) {
  const hasLaytime = Boolean(record);
  return {
    terminal: pickNonBlank(record?.TERMINAL, sof?.TERMINAL),
    stowageQty: pickNonBlank(record?.STOWAGE_QTY, sof?.VA_1, sofDerived.stowageQty),
    vesselArrived: pickDate(record?.VESSEL_ARRIVED, sof?.VAPS_1 === '0' ? '' : sof?.VAPS_1, sofDerived.vesselArrived),
    norTendered: pickDate(record?.NOR_TENDERED, sof?.NT_1, sofDerived.norTendered),
    norAccepted: blankDateTime(record?.NOR_ACCEPTED) || str(record?.NOR_ACCEPTED),
    startCounting: blankDateTime(record?.START_COUNTING) || str(record?.START_COUNTING),
    pilotOnBoard: pickDate(record?.PILOT_ON_BOARD, sof?.PBFB_1, sofDerived.pilotOnBoard),
    loadCommenced: pickDate(record?.LOAD_DIS_COMMENCED, sof?.LC, sofDerived.loadCommenced),
    loadCompleted: pickDate(record?.LOAD_DIS_COMPLETED, sof?.LC1, sofDerived.loadCompleted),
    vesselSailed: pickDate(record?.VESSEL_SAILED, sof?.VS, sofDerived.vesselSailed),
    loadedQty: hasLaytime && record.LOADED_QTY != null && record.LOADED_QTY !== ''
      ? str(record.LOADED_QTY)
      : str(defaults.loadedQty || ''),
    loadedRate: hasLaytime && record.LOADED_RATE != null && record.LOADED_RATE !== ''
      ? str(record.LOADED_RATE)
      : str(defaults.loadedRate || ''),
    laytimeAllowed: str(record?.LAYTIME_ALLOWED),
    actualLaytime: str(record?.ACTUAL_LAYTIME),
    turnTime: str(record?.TURN_TIME),
    turnTimeToAdd: str(record?.TURN_TIME_TO_ADD),
    timeToDemurrage: str(record?.TIME_TO_DEMURRAGE),
    demurrageRate: hasLaytime && record.DEMURRAGE_RATE != null && record.DEMURRAGE_RATE !== ''
      ? str(record.DEMURRAGE_RATE)
      : str(defaults.demurrageRate || ''),
    ttlDemurrage: str(record?.TTL_DEMURRAGE),
    ttlDemurrageManual: str(record?.TTL_DEMURRAGE_MANUAL),
    timeToDespatch: str(record?.TIME_TO_DESPATCH),
    despatchRate: hasLaytime ? str(record.DESPATCH_RATE) : '',
    ttlDespatch: str(record?.TTL_DESPATCH),
    ttlDespatchManual: str(record?.TTL_DESPATCH_MANUAL),
    totalDaysAtPort: str(record?.TOTAL_DAYS_AT_PORT),
    loadedTerms: str(record?.LOADED_TERMS),
    remarks: str(record?.REMARKS),
    reversible: flag01(record?.REVERSIBLE ?? record?.REVERSIABLE, '0'),
    detention: flag01(record?.DETENTION, '0'),
    laytimeApplicable: hasLaytime
      ? flag01(record.APPLICABLE_STATUS ?? record.LAYTIME_APPLICABLE, '1')
      : '1',
    portNameManual: str(
      record?.PORT_NAME_MANUAL
      ?? record?.port_name_manual
      ?? '',
    ),
    approvers: parseApprovers(record?.APPROVERS),
    uploads: parseUploads(record?.ATTACHMENTS, record?.ATTACHMENTS_NAME),
  };
}

function entityValueForDb(value) {
  const parsed = parseDmyDateTime(value);
  if (parsed) return parsed;
  const s = String(value ?? '').trim();
  return s === '' ? null : s;
}

export async function replaceActivities(connection, laytimeId, activities, { failClosed = false } = {}) {
  await connection.query(`DELETE FROM laytime_slave WHERE LAYTIME_ID = ?`, [laytimeId]);
  for (const row of activities || []) {
    const activity = String(row.activity || '').trim();
    const start = parseDmyDateTime(row.start);
    const end = parseDmyDateTime(row.end);
    const notes = String(row.notes || '').trim();
    if (!activity && !start && !end && !notes) continue;
    // Tanker: derive DURATION from dates when present (blank/stale client duration must not win).
    const duration = failClosed ? durationForPersist(row) : str(row.duration);
    const fullParams = [
      laytimeId,
      strOrNull(row.sofLoadPortId),
      activity,
      start,
      end,
      duration,
      row.ltCounts ? 1 : 0,
      row.ltNoCounts ? 1 : 0,
      strOrNull(row.ltPartial),
      str(row.cumulative),
      notes,
    ];
    try {
      await connection.query(
        `INSERT INTO laytime_slave
          (LAYTIME_ID, SOFLOADPORTID, ACTIVITYID, START_DATETIME, FINISH_DATETIME, DURATION, LT_C, LT_NC, LT_PARTIAL, CUMMULATIVE_TIME, NOTES)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        fullParams,
      );
    } catch (err) {
      // Tanker: fail closed — never drop LT_C/LT_NC/LT_PARTIAL/CUMMULATIVE_TIME/SOFLOADPORTID.
      if (failClosed || err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
      await connection.query(
        `INSERT INTO laytime_slave
          (LAYTIME_ID, ACTIVITYID, START_DATETIME, FINISH_DATETIME, DURATION, NOTES)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [laytimeId, activity, start, end, duration, notes],
      );
    }
  }
}

export async function replaceDeductions(connection, laytimeId, deductions, { failClosed = false } = {}) {
  await connection.query(`DELETE FROM laytime_slave1 WHERE LAYTIME_ID = ?`, [laytimeId]);
  for (const row of deductions || []) {
    const activity = String(row.activity || '').trim();
    const start = parseDmyDateTime(row.start);
    const end = parseDmyDateTime(row.end);
    const notes = String(row.notes || '').trim();
    if (!activity && !start && !end && !notes) continue;
    const duration = failClosed ? durationForPersist(row) : str(row.duration);
    try {
      await connection.query(
        `INSERT INTO laytime_slave1
          (LAYTIME_ID, ACTIVITYID, START_DATETIME, FINISH_DATETIME, DURATION, LT_PARTIAL, CUMMULATIVE_TIME, NOTES)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          laytimeId,
          activity,
          start,
          end,
          duration,
          strOrNull(row.ltPartial),
          str(row.cumulative),
          notes,
        ],
      );
    } catch (err) {
      // Tanker: fail closed — never drop LT_PARTIAL/CUMMULATIVE_TIME.
      if (failClosed || err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
      await connection.query(
        `INSERT INTO laytime_slave1
          (LAYTIME_ID, ACTIVITYID, START_DATETIME, FINISH_DATETIME, DURATION, NOTES)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [laytimeId, activity, start, end, duration, notes],
      );
    }
  }
}

async function replaceEntityRows(connection, laytimeId, entityRows, usesEditor) {
  await connection.query(`DELETE FROM laytime_slave2 WHERE LAYTIME_ID = ?`, [laytimeId]);
  for (const row of entityRows || []) {
    const name = usesEditor ? str(row.name) : str(row.name).trim();
    const value = usesEditor
      ? (isNamedTankerEntity(name) ? parseDmyDateTime(row.value) : row.value ?? null)
      : entityValueForDb(row.value);
    if (!name && value == null) continue;
    await connection.query(
      `INSERT INTO laytime_slave2 (LAYTIME_ID, ENTITY_NAME, ENTITY_VALUE) VALUES (?, ?, ?)`,
      [laytimeId, name, value],
    );
  }
}

/**
 * Worksheet Multiple cargo rows can store a vendor ID; legacy rows use codes.
 */
async function vendorNameByCode(pool, code, companyId = COMPANY_ID, allowVendorId = false) {
  const raw = String(code ?? '').trim();
  if (!raw) return '';
  const vendorId = allowVendorId && /^[1-9]\d{0,14}$/.test(raw) ? raw : null;
  try {
    const [[vendor]] = await pool.query(
      `SELECT NAME FROM vendor_master WHERE MCOMPANYID = ? AND (CODE = ? OR VENDORID = ?)
       ORDER BY (VENDORID = ?) DESC, VENDORID LIMIT 1`,
      [companyId, raw, vendorId, vendorId],
    );
    return String(vendor?.NAME || '').trim();
  } catch (err) {
    console.warn('[laytime] vendor_master lookup failed for CODE=', raw, err?.message || err);
    return '';
  }
}

/**
 * Port Agent name for Laytime editor:
 * 1) Ordinary Agency Nomination letter (not OPA via LP_DP='Yes', not pda/bunker/voyage)
 * 2) Leg nominated PORT_COSTLP/DP_VENDOR, company-scoped
 */
async function resolvePortAgentName(pool, hasLpDp, {
  comId, portType, portId, randomId, legVendorCode,
}) {
  try {
    const lpDpSelect = hasLpDp ? ', g.LP_DP' : '';
    const [letters] = await pool.query(
      `SELECT g.VENDORID, g.KIND_ATTN_TO, g.PORT${lpDpSelect}, vm.NAME AS vendorName
       FROM generate_agency_letter g
       LEFT JOIN vendor_master vm
         ON vm.CODE = g.VENDORID AND vm.MCOMPANYID = g.MCOMPANYID
       WHERE g.COMID = ? AND g.MODULEID = ? AND g.MCOMPANYID = ?
         AND g.PORT = ? AND g.PORTID = ? AND g.RANDOMID = ?
         AND NULLIF(TRIM(g.VENDORID), '') IS NOT NULL
       ORDER BY g.GEN_AGENCY_ID DESC`,
      [comId, MODULE_ID, COMPANY_ID, portType, portId, randomId],
    );
    const picked = pickOrdinaryNominationLetter(letters || [], { hasLpDp });
    if (picked) {
      const name = String(picked.vendorName || '').trim();
      if (name) return name;
      console.warn(
        '[laytime] nomination letter VENDORID present but vendor_master join empty CODE=',
        String(picked.VENDORID || '').trim(),
      );
    }
  } catch (err) {
    console.warn('[laytime] agency letter agent lookup failed', err?.message || err);
  }

  return vendorNameByCode(pool, legVendorCode, COMPANY_ID);
}

/**
 * Legacy laytime_calculation.php ~94–147 charterer enrichment (read-only).
 * Fun175=COAID, Fun158=ESTIMATE_TYPE, Fun228=TANKER_RADIO_SINGLE_DIS.
 */
async function resolveLaytimeCharterer(pool, master, fcaId, isDry) {
  try {
    if (Number(master?.COAID)) {
      const [[coa]] = await pool.query(
        `SELECT CHARTERER FROM coa_master WHERE COAID = ? AND MCOMPANYID = ? LIMIT 1`,
        [master.COAID, COMPANY_ID],
      );
      return vendorNameByCode(pool, coa?.CHARTERER);
    }

    if (isDry) return vendorNameByCode(pool, master?.LUMP_VENDOR || master?.FGFF_VENDORID);

    const singleDischarge = Number(master?.TANKER_RADIO_SINGLE_DIS) === 1;
    if (singleDischarge && Number(master?.CHK_LUMPSUM) === 1) {
      return vendorNameByCode(pool, master.LUMP_VENDOR);
    }
    const [rows] = await pool.query(singleDischarge
      ? 'SELECT CUSTOMER AS code FROM freight_cost_estimete_slave12 WHERE FCAID = ?'
      : `SELECT DISTINCT SHIPPER_CHARTER AS code FROM freight_cost_estimete_slave10
         WHERE FCAID = ? AND STATUS IN (1, 2)`,
    [fcaId]);
    const names = await Promise.all(rows.map(({ code }) => vendorNameByCode(pool, code, COMPANY_ID, !singleDischarge)));
    return [...new Set(names.filter(Boolean))].join(', ');
  } catch (err) {
    console.warn('[laytime] Charterer lookup failed', err?.message || err);
    return '';
  }
}

async function loadLaytimeApprovers(pool) {
  const [rows] = await pool.query(
    `SELECT DISTINCT l.LOGINID AS id, l.CONTACT_PERSON AS name
     FROM approval_matrix am
     JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.LAYTIME_CHK_APP_1 = 1 AND l.STATUS = 1
     ORDER BY name, id`,
    [COMPANY_ID],
  );
  return rows;
}

async function loadLaytimeAuthority(db, actorId) {
  if (!actorId) return {};
  const [[authority]] = await db.query(
    `SELECT LAYTIME_CHK_CRETR, LAYTIME_CHK_APP_1, LAYTIME_CHK_APP_2, LAYTIME_CHK_OPEN
     FROM approval_matrix WHERE MCOMPANYID = ? AND LOGINID = ? LIMIT 1`,
    [COMPANY_ID, actorId],
  );
  return authority || {};
}

function canEditLaytime(authority, submitId) {
  if (submitId === 0 || submitId === 2) return Number(authority.LAYTIME_CHK_CRETR) === 1;
  if (submitId === 1 || submitId === 4) return Number(authority.LAYTIME_CHK_APP_1) === 1;
  if (submitId === 3) return Number(authority.LAYTIME_CHK_APP_2) === 1;
  return false;
}

/**
 * PHP laytime_calculation.php — Ops VC Laytime form.
 */
export async function dbGetLaytimeForm(comId, user) {
  const pool = getPool();
  const actorId = negotiationActorId(user);
  if (!actorId) return readLaytimeForm(pool, comId);
  const connection = await pool.getConnection();
  try {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY');
    const form = await readLaytimeForm(connection, comId, actorId);
    await connection.commit();
    return form;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function readLaytimeForm(pool, comId, actorId) {
  if (!comId) {
    const error = new Error('COMID is required.');
    error.status = 400;
    throw error;
  }

  const [[compare]] = await pool.query(
    `SELECT c.COMID, c.MESSAGE, c.FCAID, c.MCOMPANYID, m.VESSEL_IMO_ID, vim.VESSEL_NAME
     FROM freight_cost_estimate_compare c
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE c.COMID = ? AND c.MODULEID = ? AND c.MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );

  if (!compare?.COMID) {
    const error = new Error('VC nomination not found.');
    error.status = 404;
    throw error;
  }

  const fcaId = await resolveLaytimeFcaId(pool, comId) || compare.FCAID;
  const vesselParticulars = await loadVesselParticulars(pool, fcaId);
  const tanker = Number(vesselParticulars.estimateType) === 2;
  const isDry = Number(vesselParticulars.estimateType) === 3;
  const editor = tanker || isDry;
  const authority = editor ? await loadLaytimeAuthority(pool, actorId) : {};
  const canReadNegotiations = Boolean(actorId) && editor && getLaytimeNegotiationMigrationState() === 'ready';
  const [[master]] = await pool.query(
    `SELECT VOYAGE_NO, CARGO_ID, FCAID, VESSEL_IMO_ID, CP_DATE, SHEET_NO,
            FIXTURETYPEID, SEL_BUSI_TYPE
            ${tanker ? ', LUMP_VENDOR, CHK_LUMPSUM, COAID, TANKER_RADIO_SINGLE_DIS' : ''}
            ${isDry ? ', COAID, FGFF_VENDORID, LUMP_VENDOR' : ''}
     FROM freight_cost_estimete_master
     WHERE FCAID = ?
     LIMIT 1`,
    [fcaId],
  );

  let cargo = [];
  if (master?.CARGO_ID) {
    const ids = String(master.CARGO_ID)
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part && part !== '0');
    if (ids.length) {
      const [cargoRows] = await pool.query(
        `SELECT MATERIAL_TYPE FROM cargo_master WHERE MATERIALID IN (?)`,
        [ids],
      ).catch(() => [[]]);
      cargo = (cargoRows || []).map((row) => row.MATERIAL_TYPE).filter(Boolean);
    }
  }

  const vesselName = compare.VESSEL_NAME || '';
  const voyageNo = master?.VOYAGE_NO || '';
  let costSheetId = '';
  const sheetNo = master?.SHEET_NO;
  if (sheetNo != null && sheetNo !== '' && Number(sheetNo) !== 0) {
    costSheetId = String(sheetNo);
  } else {
    const [[named]] = await pool.query(
      `SELECT COST_SHEETID FROM cost_sheet_name_master
       WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
       ORDER BY COST_SHEETID DESC
       LIMIT 1`,
      [comId, MODULE_ID, COMPANY_ID],
    ).catch(() => [[null]]);
    if (named?.COST_SHEETID) costSheetId = String(named.COST_SHEETID);
  }
  let cpDate = '';
  if (master?.CP_DATE) {
    const raw = master.CP_DATE instanceof Date ? master.CP_DATE : new Date(master.CP_DATE);
    if (!Number.isNaN(raw.getTime()) && raw.getFullYear() > 1970) {
      const d = String(raw.getDate()).padStart(2, '0');
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      const y = raw.getFullYear();
      cpDate = `${d}-${m}-${y}`;
    }
  }
  const portTabs = await loadNominationLaytimeTabs(pool, fcaId, comId, isDry, compare);

  const [rangeColumns] = portTabs.length
    ? await pool.query("SHOW COLUMNS FROM sof_slave_6 LIKE 'ACTIVITYDATETIMETO'")
    : [[]];
  const sources = { usesEditor: editor, tanker, isDry, hasSofRange: rangeColumns.length > 0 };
  const hasLpDp = editor && portTabs.length > 0 && await agencyLetterHasColumn(pool, 'LP_DP');
  const ports = [];
  const records = new Map();
  const activitiesByTab = new Map();
  const deductionsByTab = new Map();
  for (const tab of portTabs) {
    const record = await loadLaytimeRecord(pool, comId, tab.portType, tab.portId, tab.randomId);
    records.set(tab, record);
    const sof = await loadSofRecord(pool, comId, tab.portType, tab.portId, tab.randomId);
    const laytimeId = record?.LAYTIME_ID || null;
    const sofId = sof?.SOFID ?? null;
    const submitId = record?.SUBMITID != null ? Number(record.SUBMITID) : 0;
    const locked = submitId === 5;
    const canEdit = editor ? canEditLaytime(authority, submitId) : !locked;
    const sofDerived = await loadSofDerivedMilestones(pool, sofId);
    const fields = mapMasterFields(record, sof, tab.defaults, sofDerived);
    const activities = await loadActivities(pool, laytimeId, sofId, sources);
    const deductions = await loadDeductions(pool, laytimeId);
    if (editor) {
      activitiesByTab.set(tab, activities);
      deductionsByTab.set(tab, deductions);
    }
    const entityRows = await loadEntityRows(pool, laytimeId, sofId, sources);
    const operation = tab.portType === 'LP' ? 'Loading' : tab.portType === 'DP' ? 'Discharging' : 'Transit';
    const agent = editor
      ? { agentName: await resolvePortAgentName(pool, hasLpDp, {
        comId,
        portType: tab.portType,
        portId: tab.portId,
        randomId: tab.randomId,
        legVendorCode: tab.agentVendorCode,
      }) }
      : {};

    const carry = editor ? await readReversibleCarry(portTabs, tab, {
      readRecord: (previous) => records.get(previous),
      readActivities: (previous) => activitiesByTab.get(previous),
      readDeductions: (previous) => deductionsByTab.get(previous),
      isDry,
    }) : {};
    const firstCargoCall = worksheetCallIndex(cargoWorksheetCalls(portTabs), tab) < 1;
    const carryStale = tanker && Boolean(carry.predecessorLaytimeId && laytimeId)
      && await isCarryStale(pool, laytimeId, carry.predecessorLaytimeId);
    if (tanker) fields.laytimeAllowedOwn = tankerOwnAllowance(record, carry, { firstCall: firstCargoCall, carryStale });
    if (editor && !locked && !laytimeBillingBlock({ ...fields, ...carry })) {
      fields.laytimeAllowed = isDry ? calcDryLaytimeAllowed({ ...fields, ...carry })
        : (calcTankerLaytimeAllowed(fields.laytimeAllowedOwn, carry.laytimeAllowedExtra) || str(record?.LAYTIME_ALLOWED));
    }

    ports.push({
      ...carry,
      ...(editor && { reversibleAvailable: hasReversibleSuccessor(portTabs, tab) }),
      ...(editor && tanker && { firstCargoCall }),
      key: `${tab.portType}-${tab.portId}-${tab.randomId}`,
      tabLabel: `${tab.portType}-${tab.portName}`,
      portType: tab.portType,
      portId: tab.portId,
      portName: tab.portName,
      randomId: tab.randomId,
      operation,
      laytimeId: laytimeId != null ? String(laytimeId) : '',
      sofId: sofId != null ? String(sofId) : '',
      submitId,
      locked,
      canEdit,
      ...agent,
      ...fields,
      activities,
      deductions,
      entityRows,
      ...(editor && canEdit ? { saveVersion: await laytimeSaveVersion(pool, record, { sof, carry }) } : {}),
      ...(canReadNegotiations ? { negotiations: await loadLaytimeNegotiations(pool, laytimeId) } : {}),
    });
  }

  const fixtureTypeRaw = Number(master?.FIXTURETYPEID || master?.SEL_BUSI_TYPE || 0);
  // Same Fun158 contract as sofDb. Unknown estimateType fails closed (null)
  // — do not guess days vs hours for ambiguous records.
  const rateUnit = laytimeRateUnitFromEstimateType(vesselParticulars?.estimateType);
  const estimateType = vesselParticulars?.estimateType ?? null;

  let editorDetails = {};
  let approverOptions = [];
  if (editor) {
    const [[operator]] = await pool.query(
      `SELECT l.CONTACT_PERSON FROM freight_cost_estimate_compare c
       JOIN login l ON l.LOGINID = c.OPERATOR
       WHERE c.COMID = ? AND c.MODULEID = ? AND c.MCOMPANYID = ? LIMIT 1`,
      [comId, MODULE_ID, COMPANY_ID],
    );
    editorDetails = {
      operatorName: str(operator?.CONTACT_PERSON).trim(),
      charterer: await resolveLaytimeCharterer(pool, master, fcaId, isDry),
    };
    approverOptions = await loadLaytimeApprovers(pool);
  }

  return {
    comId: String(comId),
    fcaId: fcaId != null ? String(fcaId) : '',
    costSheetId,
    voyageNo,
    vesselName,
    fixtureTypeId: fixtureTypeRaw ? String(fixtureTypeRaw) : '',
    // Estimate type selects the editor and rate unit.
    estimateType,
    cpDate,
    message: compare.MESSAGE || '',
    cargo,
    currency: 'USD',
    vesselParticulars,
    ...editorDetails,
    rateUnit,
    // Fun158 estimate type is the unit basis; historical day-mode tanker writes
    // are not auto-converted (no blanket ×24). Unknown type → rateUnit null.
    allowanceUnitBasis: rateUnit ? 'fun158-estimateType' : null,
    canOpen: !editor || Number(authority.LAYTIME_CHK_OPEN) === 1,
    approverOptions,
    ports,
  };
}

async function upsertLaytimeMaster(connection, {
  existing,
  comId,
  portType,
  portId,
  randomId,
  submitId,
  sofId,
  fields,
  attachments,
  attachmentNames,
  userId,
}) {
  const paramsCore = [
    fields.terminal,
    fields.stowageQty,
    fields.vesselArrived,
    fields.norTendered,
    fields.norAccepted,
    fields.startCounting,
    fields.pilotOnBoard,
    fields.loadCommenced,
    fields.loadCompleted,
    fields.vesselSailed,
    fields.loadedQty,
    fields.loadedRate,
    fields.laytimeAllowed,
    fields.actualLaytime,
    fields.turnTime,
    fields.turnTimeToAdd,
    fields.timeToDemurrage,
    fields.demurrageRate,
    fields.ttlDemurrage,
    fields.ttlDemurrageManual,
    fields.timeToDespatch,
    fields.despatchRate,
    fields.ttlDespatch,
    fields.ttlDespatchManual,
    fields.totalDaysAtPort,
    fields.loadedTerms,
    fields.remarks,
    fields.reversible,
    fields.detention,
    fields.laytimeApplicable,
    fields.portNameManual,
    fields.approvers,
    attachments,
    attachmentNames,
    sofId,
    submitId,
  ];

  if (existing?.LAYTIME_ID) {
    const laytimeId = existing.LAYTIME_ID;
    await connection.query(
      `UPDATE laytime_master SET
         TERMINAL = ?, STOWAGE_QTY = ?, VESSEL_ARRIVED = ?, NOR_TENDERED = ?,
         NOR_ACCEPTED = ?, START_COUNTING = ?, PILOT_ON_BOARD = ?,
         LOAD_DIS_COMMENCED = ?, LOAD_DIS_COMPLETED = ?, VESSEL_SAILED = ?,
         LOADED_QTY = ?, LOADED_RATE = ?, LAYTIME_ALLOWED = ?, ACTUAL_LAYTIME = ?,
         TURN_TIME = ?, TURN_TIME_TO_ADD = ?,
         TIME_TO_DEMURRAGE = ?, DEMURRAGE_RATE = ?, TTL_DEMURRAGE = ?, TTL_DEMURRAGE_MANUAL = ?,
         TIME_TO_DESPATCH = ?, DESPATCH_RATE = ?, TTL_DESPATCH = ?, TTL_DESPATCH_MANUAL = ?,
         TOTAL_DAYS_AT_PORT = ?, LOADED_TERMS = ?, REMARKS = ?,
         REVERSIBLE = ?, DETENTION = ?, APPLICABLE_STATUS = ?, PORT_NAME_MANUAL = ?,
         APPROVERS = ?, ATTACHMENTS = ?, ATTACHMENTS_NAME = ?, SOF_LOADPORTID = ?, SUBMITID = ?
       WHERE LAYTIME_ID = ?`,
      [...paramsCore, laytimeId],
    ).catch(async (err) => {
      if (err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
      await connection.query(
        `UPDATE laytime_master SET
           TERMINAL = ?, STOWAGE_QTY = ?, VESSEL_ARRIVED = ?, NOR_TENDERED = ?,
           NOR_ACCEPTED = ?, START_COUNTING = ?, PILOT_ON_BOARD = ?,
           LOAD_DIS_COMMENCED = ?, LOAD_DIS_COMPLETED = ?, VESSEL_SAILED = ?,
           LOADED_QTY = ?, LOADED_RATE = ?, LAYTIME_ALLOWED = ?, ACTUAL_LAYTIME = ?,
           TURN_TIME = ?, TURN_TIME_TO_ADD = ?,
           TIME_TO_DEMURRAGE = ?, DEMURRAGE_RATE = ?, TTL_DEMURRAGE = ?, TTL_DEMURRAGE_MANUAL = ?,
           TIME_TO_DESPATCH = ?, DESPATCH_RATE = ?, TTL_DESPATCH = ?, TTL_DESPATCH_MANUAL = ?,
           TOTAL_DAYS_AT_PORT = ?, LOADED_TERMS = ?, REMARKS = ?,
           REVERSIBLE = ?, DETENTION = ?, APPROVERS = ?, ATTACHMENTS = ?, SUBMITID = ?
         WHERE LAYTIME_ID = ?`,
        [
          fields.terminal, fields.stowageQty, fields.vesselArrived, fields.norTendered,
          fields.norAccepted, fields.startCounting, fields.pilotOnBoard,
          fields.loadCommenced, fields.loadCompleted, fields.vesselSailed,
          fields.loadedQty, fields.loadedRate, fields.laytimeAllowed, fields.actualLaytime,
          fields.turnTime, fields.turnTimeToAdd,
          fields.timeToDemurrage, fields.demurrageRate, fields.ttlDemurrage, fields.ttlDemurrageManual,
          fields.timeToDespatch, fields.despatchRate, fields.ttlDespatch, fields.ttlDespatchManual,
          fields.totalDaysAtPort, fields.loadedTerms, fields.remarks,
          fields.reversible, fields.detention, fields.approvers, attachments, submitId,
          laytimeId,
        ],
      );
    });
    return laytimeId;
  }

  await connection.query(
    `INSERT INTO laytime_master (
       COMID, LOGIN, LOGINID, MODULEID, MCOMPANYID, PORT, PORTID, RANDOMID,
       TERMINAL, STOWAGE_QTY, VESSEL_ARRIVED, NOR_TENDERED, NOR_ACCEPTED, START_COUNTING,
       PILOT_ON_BOARD, LOAD_DIS_COMMENCED, LOAD_DIS_COMPLETED, VESSEL_SAILED,
       LOADED_QTY, LOADED_RATE, LAYTIME_ALLOWED, ACTUAL_LAYTIME, TURN_TIME, TURN_TIME_TO_ADD,
       TIME_TO_DEMURRAGE, DEMURRAGE_RATE, TTL_DEMURRAGE, TTL_DEMURRAGE_MANUAL,
       TIME_TO_DESPATCH, DESPATCH_RATE, TTL_DESPATCH, TTL_DESPATCH_MANUAL,
       TOTAL_DAYS_AT_PORT, LOADED_TERMS, REMARKS,
       REVERSIBLE, DETENTION, APPLICABLE_STATUS, PORT_NAME_MANUAL,
       APPROVERS, ATTACHMENTS, ATTACHMENTS_NAME, SOF_LOADPORTID, SUBMITID
     ) VALUES (
       ?, 'INTERNAL_USER', ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?, ?, ?
     )`,
    [
      comId, userId, MODULE_ID, COMPANY_ID, portType, portId, randomId,
      ...paramsCore,
    ],
  ).catch(async (err) => {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
    return connection.query(
    `INSERT INTO laytime_master (
       COMID, LOGIN, LOGINID, MODULEID, MCOMPANYID, PORT, PORTID, RANDOMID,
       TERMINAL, STOWAGE_QTY, VESSEL_ARRIVED, NOR_TENDERED, NOR_ACCEPTED, START_COUNTING,
       PILOT_ON_BOARD, LOAD_DIS_COMMENCED, LOAD_DIS_COMPLETED, VESSEL_SAILED,
       LOADED_QTY, LOADED_RATE, LAYTIME_ALLOWED, ACTUAL_LAYTIME, TURN_TIME, TURN_TIME_TO_ADD,
       TIME_TO_DEMURRAGE, DEMURRAGE_RATE, TTL_DEMURRAGE, TTL_DEMURRAGE_MANUAL,
       TIME_TO_DESPATCH, DESPATCH_RATE, TTL_DESPATCH, TTL_DESPATCH_MANUAL,
       TOTAL_DAYS_AT_PORT, LOADED_TERMS, REMARKS,
       REVERSIBLE, DETENTION, APPROVERS, ATTACHMENTS, SUBMITID
     ) VALUES (
       ?, 'INTERNAL_USER', ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?, ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?, ?,
       ?, ?, ?,
       ?, ?, ?, ?, ?
     )`,
    [
      comId, userId, MODULE_ID, COMPANY_ID, portType, portId, randomId,
      fields.terminal, fields.stowageQty, fields.vesselArrived, fields.norTendered,
      fields.norAccepted, fields.startCounting, fields.pilotOnBoard,
      fields.loadCommenced, fields.loadCompleted, fields.vesselSailed,
      fields.loadedQty, fields.loadedRate, fields.laytimeAllowed, fields.actualLaytime,
      fields.turnTime, fields.turnTimeToAdd,
      fields.timeToDemurrage, fields.demurrageRate, fields.ttlDemurrage, fields.ttlDemurrageManual,
      fields.timeToDespatch, fields.despatchRate, fields.ttlDespatch, fields.ttlDespatchManual,
      fields.totalDaysAtPort, fields.loadedTerms, fields.remarks,
      fields.reversible, fields.detention, fields.approvers, attachments, submitId,
    ],
    );
  });

  const [[row]] = await connection.query('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS laytimeId');
  return row.laytimeId === '0' ? null : row.laytimeId;
}

/**
 * PHP updationLaytimeRecords / openLaytimeRecords — upsert master + replace slaves.
 */
export async function dbSaveLaytime(payload = {}, user) {
  const pool = getPool();
  const comId = payload.comId || payload.comid;
  const portType = str(payload.portType || payload.port);
  const portId = str(payload.portId || payload.portid);
  const randomId = str(payload.randomId ?? payload.randomid);
  const action = String(payload.action ?? 'save').toLowerCase();
  const requestedSubmitId = payload.submitId ?? payload.submitid ?? 0;

  if (!comId || !portType || !portId || !randomId) {
    const error = new Error('comId, portType, portId and randomId are required.');
    error.status = 400;
    throw error;
  }

  let negotiations;
  const userId = negotiationActorId(user);
  const expectedVersion = payload.expectedLaytimeVersion;
  if (expectedVersion !== undefined && (typeof expectedVersion !== 'string' || !/^[a-f0-9]{64}$/.test(expectedVersion))) {
    throw Object.assign(new Error('Invalid Laytime version. Reload before saving.'), { status: 400 });
  }
  if (payload.negotiations !== undefined) {
    if (!userId) throw Object.assign(new Error('An authorized internal user is required to save negotiations.'), { status: user ? 403 : 401 });
    if (action === 'open') throw Object.assign(new Error('Reopen Laytime before saving negotiations.'), { status: 400 });
    negotiations = prepareLaytimeNegotiations(payload.negotiations);
  }

  // Fail closed for every write path (including Open): unknown Fun158 estimate type
  // must not persist blanked allowance/financials or wipe child rows.
  const fcaId = await resolveLaytimeFcaId(pool, comId);
  const particulars = fcaId ? await loadVesselParticulars(pool, fcaId) : { estimateType: null };
  if (laytimeRateUnitFromEstimateType(particulars.estimateType) == null) {
    const error = new Error(
      'Laytime unit unknown (missing vessel estimate type). Save/Open rejected to preserve existing allowance values.',
    );
    error.status = 409;
    throw error;
  }

  const dryLaytime = Number(particulars.estimateType) === 3;
  const usesEditor = Number(particulars.estimateType) === 2 || dryLaytime;
  if (usesEditor && !userId) {
    throw Object.assign(new Error('An authorized internal user is required to change Laytime.'), { status: user ? 403 : 401 });
  }
  if (usesEditor) {
    if ((payload.action != null && typeof payload.action !== 'string') || !['save', 'open'].includes(action)) {
      throw Object.assign(new Error('Unsupported Laytime action.'), { status: 400 });
    }
    // The editor offers Save, Send for Approval, and Close. Legacy approval stages
    // still determine who can edit an existing record.
    if (action === 'save' && ![0, 1, 5, '0', '1', '5'].includes(requestedSubmitId)) {
      throw Object.assign(new Error('Use Save, Send for Approval, or Close Laytime.'), { status: 400 });
    }
  }
  const submitId = action === 'open' ? 0 : Number(requestedSubmitId);
  if (negotiations && !usesEditor) {
    throw Object.assign(new Error('Negotiations are available for Tanker and Dry Laytime.'), { status: 400 });
  }
  if (negotiations && getLaytimeNegotiationMigrationState() !== 'ready') {
    throw Object.assign(new Error('Negotiation storage is unavailable.'), { status: 503 });
  }
  // Open is status-only: clear SUBMITID lock without rewriting fields or children.
  if (action === 'open') {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const nomination = await lockSofLaytimeNomination(connection, comId, MODULE_ID, COMPANY_ID);
      if (usesEditor && Number((await loadLaytimeAuthority(connection, userId)).LAYTIME_CHK_OPEN) !== 1) {
        throw Object.assign(new Error('You do not have permission to reopen Laytime.'), { status: 403 });
      }
      const existing = await loadLaytimeRecord(connection, comId, portType, portId, randomId, true);
      if (!existing?.LAYTIME_ID) {
        const error = new Error('Laytime record not found to open.');
        error.status = 404;
        throw error;
      }
      if (usesEditor && Number(existing.SUBMITID) !== 5) {
        throw Object.assign(new Error('Only closed Laytime can be reopened.'), { status: 409 });
      }
      if (usesEditor && usesReversibleCarry(existing)) {
        const tabs = await loadNominationLaytimeTabs(connection, fcaId, comId, dryLaytime, nomination);
        await assertNoClosedSuccessor(tabs, { portType, portId, randomId }, (next) =>
          loadLaytimeRecord(connection, comId, next.portType, next.portId, next.randomId, true));
      }
      await connection.query(
        `UPDATE laytime_master SET SUBMITID = 0 WHERE LAYTIME_ID = ?`,
        [existing.LAYTIME_ID],
      );
      await connection.commit();
      return {
        msg: 2,
        laytimeId: String(existing.LAYTIME_ID),
        submitId: 0,
        closed: false,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  const approvers = Array.isArray(payload.approvers)
    ? payload.approvers.map(str).filter(Boolean).join(',')
    : str(payload.approvers);

  const fields = {
    terminal: str(payload.terminal),
    stowageQty: strOrNull(payload.stowageQty),
    vesselArrived: strOrNull(payload.vesselArrived),
    norTendered: strOrNull(payload.norTendered),
    norAccepted: strOrNull(payload.norAccepted),
    startCounting: strOrNull(payload.startCounting),
    pilotOnBoard: strOrNull(payload.pilotOnBoard),
    loadCommenced: strOrNull(payload.loadCommenced),
    loadCompleted: strOrNull(payload.loadCompleted),
    vesselSailed: strOrNull(payload.vesselSailed),
    loadedQty: strOrNull(payload.loadedQty),
    loadedRate: strOrNull(payload.loadedRate),
    laytimeAllowed: strOrNull(payload.laytimeAllowed),
    actualLaytime: strOrNull(payload.actualLaytime),
    turnTime: strOrNull(payload.turnTime),
    turnTimeToAdd: strOrNull(payload.turnTimeToAdd),
    timeToDemurrage: strOrNull(payload.timeToDemurrage),
    demurrageRate: strOrNull(payload.demurrageRate),
    ttlDemurrage: strOrNull(payload.ttlDemurrage),
    ttlDemurrageManual: strOrNull(payload.ttlDemurrageManual),
    timeToDespatch: strOrNull(payload.timeToDespatch),
    despatchRate: strOrNull(payload.despatchRate),
    ttlDespatch: strOrNull(payload.ttlDespatch),
    ttlDespatchManual: strOrNull(payload.ttlDespatchManual),
    totalDaysAtPort: strOrNull(payload.totalDaysAtPort),
    loadedTerms: strOrNull(payload.loadedTerms),
    remarks: str(payload.remarks),
    reversible: flag01(payload.reversible, '0'),
    detention: flag01(payload.detention, '0'),
    laytimeApplicable: flag01(payload.laytimeApplicable, '1'),
    portNameManual: str(payload.portNameManual),
    approvers,
  };

  let activities = payload.activities || [];
  let deductions = payload.deductions || [];
  const entityRows = payload.entityRows || [];

  if (usesEditor) {
    const check = validateTankerLaytimePayload({
      ...payload,
      ...fields,
      activities,
      deductions,
      submitId,
      approvers: payload.approvers,
    }, { dryLaytime });
    if (!check.ok) {
      const error = new Error(check.message || 'Invalid Laytime payload.');
      error.status = 400;
      throw error;
    }
    if (submitId === 1) {
      const eligible = new Set((await loadLaytimeApprovers(pool)).map(({ id }) => String(id)));
      if (parseApprovers(approvers).some((id) => !eligible.has(id))) {
        const error = new Error('Choose an eligible Laytime approver.');
        error.status = 400;
        throw error;
      }
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const nomination = await lockSofLaytimeNomination(connection, comId, MODULE_ID, COMPANY_ID);
    const sof = await loadSofRecord(connection, comId, portType, portId, randomId);
    const sofId = sof?.SOFID ?? null;
    const existing = await loadLaytimeRecord(connection, comId, portType, portId, randomId, true);

    if (existing && Number(existing.SUBMITID) === 5) {
      const error = new Error('This Laytime is locked (Submit & Close).');
      error.status = 400;
      throw error;
    }
    if (usesEditor) {
      if (!canEditLaytime(await loadLaytimeAuthority(connection, userId), Number(existing?.SUBMITID ?? 0))) {
        throw Object.assign(new Error('You do not have permission to change Laytime at its current approval stage.'), { status: 403 });
      }
      if (!expectedVersion) {
        throw Object.assign(new Error('Laytime version required. Reload before saving.'), { status: 409 });
      }
    }

    let tabs;
    if (usesEditor) {
      tabs = await loadNominationLaytimeTabs(connection, fcaId, comId, dryLaytime, nomination);
      if (!existing && !tabs.some((tab) => tab.portType === portType && tab.portId === portId && tab.randomId === randomId)) {
        throw Object.assign(new Error('Laytime port call not found.'), { status: 404 });
      }
    }

    if (usesEditor) {
      const current = { portType, portId, randomId };
      const readRecord = (tab) => loadLaytimeRecord(connection, comId, tab.portType, tab.portId, tab.randomId, true);
      const carry = await readReversibleCarry(tabs, current, {
        isDry: dryLaytime,
        readRecord,
        readActivities: async (previous, record) => {
          const linkedSof = await loadSofRecord(connection, comId, previous.portType, previous.portId, previous.randomId);
          return loadActivities(connection, record.LAYTIME_ID, linkedSof?.SOFID, { usesEditor: true, isDry: dryLaytime });
        },
        readDeductions: (_previous, record) => loadDeductions(connection, record.LAYTIME_ID),
      });
      await assertLaytimeSaveVersion(connection, expectedVersion, existing, { sof, carry });
      if (fields.reversible === '1' && !hasReversibleSuccessor(tabs, current)) {
        throw Object.assign(new Error(REVERSIBLE_SUCCESSOR_REQUIRED), { status: 422 });
      }
      if (!dryLaytime) {
        const explicitOwn = Object.hasOwn(payload, 'laytimeAllowedOwn') ? str(payload.laytimeAllowedOwn).trim() : '';
        if (explicitOwn) {
          fields.laytimeAllowedOwn = strOrNull(payload.laytimeAllowedOwn);
        } else if (carry.predecessorLaytimeId || carry.carryError) {
          if (carry.predecessorLaytimeId && await isCarryStale(connection, existing?.LAYTIME_ID, carry.predecessorLaytimeId)) {
            throw Object.assign(new Error(TANKER_OWN_ALLOWANCE_REQUIRED), { status: 422, field: 'laytimeAllowed' });
          }
          fields.laytimeAllowedOwn = tankerOwnAllowance(existing, carry, { firstCall: false });
        } else if (worksheetCallIndex(cargoWorksheetCalls(tabs), current) < 1) {
          fields.laytimeAllowedOwn = fields.laytimeAllowed;
        } else {
          throw Object.assign(new Error(TANKER_OWN_ALLOWANCE_REQUIRED), { status: 422, field: 'laytimeAllowed' });
        }
      }
      if (fields.detention === '1') {
        if (!Object.hasOwn(payload, 'ttlDespatchManual')) fields.ttlDespatchManual = strOrNull(existing?.TTL_DESPATCH_MANUAL);
        if (!Object.hasOwn(payload, 'ttlDemurrageManual')) fields.ttlDemurrageManual = strOrNull(existing?.TTL_DEMURRAGE_MANUAL);
      }
      const calculated = calculateLaytimeForSave(fields, activities, deductions, dryLaytime ? 'days' : 'hours', { ...carry, dryLaytime });
      if (submitId === 5 && carry.hasOpenPredecessor) {
        throw Object.assign(new Error('Close every preceding reversible Laytime port in this chain before closing this port.'), { status: 409 });
      }
      if (usesReversibleCarry(existing) || fields.reversible === '1') {
        await assertNoClosedSuccessor(tabs, current, readRecord);
      }
      ({ activities, deductions } = calculated);
      for (const key of ['laytimeAllowed', 'actualLaytime', 'timeToDemurrage', 'timeToDespatch', 'ttlDemurrage', 'ttlDespatch']) {
        fields[key] = calculated[key];
      }
    }

    const { attachments, attachmentNames } = resolveLaytimeAttachments(existing, payload);

    const laytimeId = await upsertLaytimeMaster(connection, {
      existing,
      comId,
      portType,
      portId,
      randomId,
      submitId,
      sofId,
      fields,
      attachments,
      attachmentNames,
      userId: usesEditor ? userId : appContext.userId || 0,
    });

    if (!laytimeId) {
      const error = new Error('Failed to save laytime record.');
      error.status = 500;
      throw error;
    }

    await replaceActivities(connection, laytimeId, activities, { failClosed: usesEditor });
    await replaceDeductions(connection, laytimeId, deductions, { failClosed: usesEditor });
    await replaceEntityRows(connection, laytimeId, entityRows, usesEditor);
    if (negotiations) await saveLaytimeNegotiations(connection, laytimeId, userId, negotiations);

    await connection.commit();
    return {
      msg: 0,
      laytimeId: String(laytimeId),
      submitId,
      closed: submitId === 5,
    };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

export function resolvePortRandomId(randomId, fallbackPortId) {
  return randomId != null && String(randomId).trim() !== '' ? String(randomId).trim() : str(fallbackPortId);
}

export { isEmptyDateTime, blankDateTime, parseDmyDateTime, loadActivities, loadEntityRows, loadPortTabs, upsertLaytimeMaster };
