import { appContext, isMgmtUser } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';
import { getPortNames } from './freightInvoiceDb.js';
import { mapCombinedSoaPayableStatus } from './combinedSoaPayableDb.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

const approvalCols = (prefix) => Object.freeze({
  creator: `${prefix}_CHK_CRETR`,
  app1: `${prefix}_CHK_APP_1`,
  app2: `${prefix}_CHK_APP_2`,
  acc: `${prefix}_CHK_ACC`,
});

const APPROVAL_COLS = approvalCols('OTHER_PAYMENT');

const PORT_COST_TYPES = Object.freeze({
  'Load Port Costs': 'LP',
  'Discharge Port Costs': 'DP',
  'Transit Port Costs': 'TP',
});

/**
 * Legacy request_port_cost.php / insertRequestDetails: port-cost rows use the
 * FDA matrix once a submitted FDA exists for that port (getFDA > 0), else PDA;
 * every other cost type uses OTHER_PAYMENT.
 */
async function resolveApprovalCols(pool, { comId, nameKey, portId, randomId }) {
  const port = PORT_COST_TYPES[nameKey];
  if (!port) return APPROVAL_COLS;
  const [[fda]] = await pool.query(
    `SELECT TTL_ACTUAL_COST_USD
     FROM loadport_cost_master
     WHERE SUBMITID = 5 AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
       AND PORT = ? AND PORTID = ? AND RANDOMID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID, port, portId || '', randomId || ''],
  );
  return approvalCols(parseAmount(fda?.TTL_ACTUAL_COST_USD) > 0 ? 'FDA' : 'PDA');
}

async function saveRecentWork(poolOrConn, loginId, work) {
  if (!work) return;
  await poolOrConn.query(
    `INSERT INTO recent_work_master (LOGINID, WORK, WORK_DATE) VALUES (?, ?, NOW())`,
    [loginId || appContext.userId, work],
  );
}

/** Legacy saveRecentWork strings for insertRequestDetails (create vs update). */
function recentWorkText({ isNew, status, accountType, costDesc, paymentNo, userName }) {
  const head = `${accountType} ${costDesc}`;
  if (isNew) {
    if (status === 0) return `${head}  Payment (${paymentNo}) created successfully by ${userName}.`;
    if (status === 1) return `${head}  Payment (${paymentNo}) created successfully and send for approval by ${userName}.`;
    return '';
  }
  if (status === 0) return `${head} Payment (${paymentNo}) updated successfully by ${userName}.`;
  if (status === 1) return `${head} Payment (${paymentNo}) send for approval by ${userName}.`;
  if (status === 2 || status === 4) return `${head} Payment (${paymentNo}) send for review by ${userName}.`;
  if (status === 3 || status === 5) return `${head} Payment (${paymentNo}) approved by ${userName}.`;
  return '';
}

const CURRENCY_OPTIONS = [
  { id: 'EURO', name: 'EURO' },
  { id: 'USD', name: 'USD' },
  { id: 'AUD', name: 'AUD' },
  { id: 'GBP', name: 'GBP' },
  { id: 'INR', name: 'INR' },
  { id: 'AED', name: 'AED' },
  { id: 'JPY', name: 'JPY' },
  { id: 'SGD', name: 'SGD' },
  { id: 'ZAR', name: 'ZAR' },
];

const ACCOUNT_TYPES = [
  { id: 'Interim', name: 'Interim' },
  { id: 'Final', name: 'Final' },
];

function str(value) {
  if (value == null || value === '') return '';
  return String(value).trim();
}

function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function money2(value) {
  return Number(parseAmount(value).toFixed(2));
}

function parseDmyToSqlDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (match) {
    const [, dd, mm, yyyy] = match;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return null;
}

function blankDate(value) {
  const formatted = formatDateDMY(value);
  if (!formatted || formatted === '01-01-1970') return '';
  return formatted;
}

/**
 * id = nameId,nameKey,gradeId,vendorId,comId,amount[,port?,fdaRandom?]
 */
export function parseRequestPortCostId(csv) {
  const parts = String(csv || '').split(',');
  return {
    nameId: str(parts[0]),
    nameKey: str(parts[1]),
    gradeId: str(parts[2] || '0') || '0',
    vendorId: str(parts[3]),
    comId: str(parts[4]),
    amount: parseAmount(parts[5]),
    port: str(parts[6] || ''),
    fdaRandom: str(parts[7] || ''),
  };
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

function parseApprovers(value) {
  if (Array.isArray(value)) {
    return value.map((item) => str(item)).filter(Boolean);
  }
  if (typeof value === 'string' && value.trim()) {
    if (value.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.map((item) => str(item)).filter(Boolean);
      } catch {
        /* fall through */
      }
    }
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function parseLineRows(rows) {
  return parseJsonArray(rows)
    .map((row) => ({
      orcId: str(row.orcId || row.ORC_ID || ''),
      description: str(row.description || row.DESCRIPTION || ''),
      amount: parseAmount(row.amount ?? row.AMOUNT),
    }))
    .filter((row) => row.description || row.amount || row.orcId);
}

function parseAdjRows(rows) {
  return parseJsonArray(rows)
    .map((row) => ({
      orcId: str(row.orcId || row.ORC_ID || ''),
      fixtureNo: str(row.fixtureNo || row.FIXTURE_NO || ''),
      vessel: str(row.vessel || row.VESSEL || ''),
      description: str(row.description || row.DESCRIPTION || ''),
      amount: parseAmount(row.amount ?? row.AMOUNT),
    }))
    .filter((row) => row.description || row.amount || row.orcId || row.fixtureNo);
}

async function getVendorRow(pool, code) {
  if (!code) return null;
  // Legacy keys vendors by CODE; v5 worksheets can store the numeric VENDORID
  // on port-cost legs (the Contract Finance grid accepts both), so match either.
  const [[row]] = await pool.query(
    `SELECT CODE, NAME, VENDORID, STREET_1, CITY, COUNTRY, CITY_POSTAL_CODE, BANKING_DETAILS
     FROM vendor_master
     WHERE CODE = ? OR CAST(VENDORID AS CHAR) = ?
     ORDER BY (CODE = ?) DESC
     LIMIT 1`,
    [code, String(code), code],
  );
  return row || null;
}

/** Vendor banks for the form's Banking Details list (refetched after the vendor master is edited). */
export async function dbGetRequestPortCostVendorBanking(vendorId) {
  const pool = getPool();
  const vendor = await getVendorRow(pool, str(vendorId));
  return getVendorBankingByCode(pool, vendor?.CODE || str(vendorId));
}

/**
 * Legacy getVendorBankingDetails: vendor banks by vendor CODE; option value is
 * vendor_master_slave.RANDOMID (stored in request_master.VENDOR_SLAVEID),
 * label "NAME - ACCOUNTNO - IBAN_NO".
 */
async function getVendorBankingByCode(pool, code) {
  if (!code) return [];
  const [rows] = await pool.query(
    `SELECT s.RANDOMID, s.SLAVEID, s.NAME, s.ADDRESS, s.ACCOUNTNO, s.IBAN_NO, s.IBAN_REMARKS,
            s.BANK_NAME, s.BANK_ADDRESS, s.SWIFT_CODE, s.US_CORRES_BANK
     FROM vendor_master_slave s
     INNER JOIN vendor_master v ON v.VENDORID = s.VENDORID
     WHERE v.CODE = ?
     ORDER BY s.SLAVEID`,
    [code],
  ).catch(() => [[]]);
  return (rows || []).map((row) => ({
    id: str(row.RANDOMID) || str(row.SLAVEID),
    name: [row.NAME, row.ACCOUNTNO, row.IBAN_NO].map(str).filter(Boolean).join(' - ')
      || str(row.BANK_NAME)
      || `Bank ${row.SLAVEID}`,
    address: str(row.ADDRESS),
    accountNo: str(row.ACCOUNTNO),
    bank: str(row.BANK_NAME),
    bankAddress: str(row.BANK_ADDRESS),
    swiftCode: str(row.SWIFT_CODE),
    ibanNo: str(row.IBAN_NO),
    fedAba: str(row.IBAN_REMARKS),
    correspondentBankName: str(row.US_CORRES_BANK),
    correspondentBankAddress: '',
    correspondentAccountNo: '',
    correspondentSwiftCode: '',
  }));
}

async function getFixtureOptions(pool) {
  const [vcRows] = await pool.query(
    `SELECT m.VOYAGE_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL
       AND m.VOYAGE_NO IS NOT NULL
       AND TRIM(m.VOYAGE_NO) != ''
     ORDER BY m.FCAID DESC
     LIMIT 400`,
  ).catch(() => [[]]);

  const [tcRows] = await pool.query(
    `SELECT m.TC_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL
       AND m.TC_NO IS NOT NULL
       AND TRIM(m.TC_NO) != ''
     ORDER BY m.TCOUTID DESC
     LIMIT 200`,
  ).catch(() => [[]]);

  const seen = new Set();
  const fixtures = [];
  const vesselsById = new Map();

  for (const row of [...(tcRows || []), ...(vcRows || [])]) {
    const fixtureNo = str(row.fixtureNo);
    if (!fixtureNo || seen.has(fixtureNo)) continue;
    seen.add(fixtureNo);
    const vesselId = str(row.vesselId);
    const vesselName = str(row.vesselName);
    fixtures.push({
      id: fixtureNo,
      name: fixtureNo,
      vesselId,
      vesselName,
    });
    if (vesselId && !vesselsById.has(vesselId)) {
      vesselsById.set(vesselId, {
        id: vesselId,
        name: vesselName || vesselId,
      });
    }
  }

  return {
    fixtures,
    vessels: [...vesselsById.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function getUserAuthority(pool, userId, col) {
  if (!userId || !col) return 0;
  const [[row]] = await pool.query(
    `SELECT ${col} AS flag
     FROM approval_matrix
     WHERE MCOMPANYID = ? AND LOGINID = ?
     LIMIT 1`,
    [COMPANY_ID, userId],
  ).catch(() => [[null]]);
  return Number(row?.flag) === 1 ? 1 : 0;
}

async function getUsersWithAuthority(pool, col) {
  if (!col) return [];
  const [rows] = await pool.query(
    `SELECT am.LOGINID AS id
     FROM approval_matrix am
     INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${col} = 1 AND l.STATUS = 1`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  return (rows || []).map((row) => String(row.id));
}

async function getApproverContext(pool, userId, cols = APPROVAL_COLS) {

  const [approverRows] = await pool.query(
    `SELECT am.LOGINID AS id, l.CONTACT_PERSON AS name
     FROM approval_matrix am
     INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${cols.app1} = 1 AND l.STATUS = 1
     ORDER BY l.CONTACT_PERSON`,
    [COMPANY_ID],
  ).catch(() => [[]]);

  const [[matrixCounts]] = await pool.query(
    `SELECT
       SUM(CASE WHEN ${cols.app1} = 1 THEN 1 ELSE 0 END) AS app1,
       SUM(CASE WHEN ${cols.app2} = 1 THEN 1 ELSE 0 END) AS app2
     FROM approval_matrix
     WHERE MCOMPANYID = ?`,
    [COMPANY_ID],
  ).catch(() => [[{ app1: 0, app2: 0 }]]);

  const hasApp1 = Number(matrixCounts?.app1) > 0;
  const hasApp2 = Number(matrixCounts?.app2) > 0;
  let sendForApprovalStatus = 1;
  if (!hasApp1 && !hasApp2) sendForApprovalStatus = 5;
  else if (!hasApp1 && hasApp2) sendForApprovalStatus = 4;

  const [creator, approver1, approver2] = await Promise.all([
    getUserAuthority(pool, userId, cols.creator),
    getUserAuthority(pool, userId, cols.app1),
    getUserAuthority(pool, userId, cols.app2),
  ]);

  return {
    approvers: (approverRows || []).map((row) => ({
      id: String(row.id),
      name: row.name || String(row.id),
    })),
    sendForApprovalStatus,
    hasApp1,
    hasApp2,
    creator: creator === 1,
    approver1: approver1 === 1,
    approver2: approver2 === 1,
  };
}

/**
 * Legacy request_port_cost.php L1311-1366 shows each role only the buttons for its stage.
 * The server enforces the same table so a user cannot post a status the page would not offer:
 * - creator, new / 0 / 2: Submit to edit (0), Send for Approval (1, 4 when there is no
 *   Level 1, 5 when there are no approvers);
 * - Level 1, at 1 / 4: Send for Review (2), Submit & Approve (3, or 5 when there is no Level 2);
 * - Level 2, at 3: Send for Review (4, or 2 when there is no Level 1), Submit & Approve (5).
 * TBN vendors never get the Send / Approve button.
 */
export function allowedSaveStatuses({ currentStatus = null, auth = {}, vendorIsTbn = false } = {}) {
  const allowed = new Set();
  const stage = currentStatus == null ? null : Number(currentStatus);
  const canSend = !vendorIsTbn;
  if (auth.creator && (stage == null || stage === 0 || stage === 2)) {
    allowed.add(0);
    if (canSend) allowed.add(Number(auth.sendForApprovalStatus ?? 1));
  }
  if (auth.approver1 && (stage === 1 || stage === 4)) {
    allowed.add(2);
    if (canSend) allowed.add(auth.hasApp2 ? 3 : 5);
  }
  if (auth.approver2 && stage === 3) {
    allowed.add(auth.hasApp1 ? 4 : 2);
    if (canSend) allowed.add(5);
  }
  return allowed;
}

async function inactiveUserAlerts(poolOrConn, identify, identifyId) {
  if (!identify || !identifyId) return;
  await poolOrConn.query(
    `UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFY = ? AND IDENTIFYID = ?`,
    [identify, identifyId],
  ).catch(() => undefined);
}

async function saveUserAlerts(poolOrConn, {
  sentBy,
  sentTo,
  redirectTo,
  identify,
  comments,
  identifyId,
}) {
  if (!sentTo || !identifyId) return;
  await poolOrConn.query(
    `INSERT INTO alert_master
       (ADDEDBY, ADDONDATE, SENDTO, REDIRECTTO, SHOW_STATUS, IDENTIFY, COMMENTS, IDENTIFYID, MCOMPANYID)
     VALUES (?, NOW(), ?, ?, 1, ?, ?, ?, ?)`,
    [
      sentBy || appContext.userId,
      sentTo,
      redirectTo || '',
      identify,
      comments || '',
      identifyId,
      COMPANY_ID,
    ],
  ).catch(() => undefined);
}

async function getContactPerson(pool, loginId) {
  if (!loginId) return '';
  const [[row]] = await pool.query(
    `SELECT CONTACT_PERSON FROM login WHERE LOGINID = ? LIMIT 1`,
    [loginId],
  ).catch(() => [[null]]);
  return str(row?.CONTACT_PERSON);
}

/**
 * Legacy options.php getPaymentInvoicePaymentDetails(): only a management user or a user with
 * login.PAY_ACCESS = '1' may edit "Amount Paid" and submit the Paid Payment form.
 */
async function getPayAccess(pool, loginId, mgmtUser) {
  if (mgmtUser) return true;
  if (!loginId) return false;
  const [[row]] = await pool.query(
    `SELECT PAY_ACCESS FROM login WHERE LOGINID = ? LIMIT 1`,
    [loginId],
  ).catch(() => [[null]]);
  return str(row?.PAY_ACCESS) === '1';
}

function splitCsv(value) {
  return str(value).split(',').map((part) => part.trim()).filter(Boolean);
}

async function firePaymentAlerts(pool, {
  reqId,
  status,
  costDesc,
  paymentNo,
  vesselName,
  creatorLoginId,
  approvers,
  userId,
  redirectUrl,
  cols = APPROVAL_COLS,
}) {
  await inactiveUserAlerts(pool, 'PAYMENT', reqId);
  if (!(Number(status) >= 1) || !reqId) return;

  const currentUserName = (await getContactPerson(pool, userId)) || 'User';
  const label = `${costDesc || 'PAYMENT'} PAYMENT (${vesselName || '-'} - ${paymentNo || ''})`;

  let recipients = [];
  let comments = '';

  if (Number(status) === 1) {
    recipients = approvers.length
      ? approvers
      : await getUsersWithAuthority(pool, cols.app2);
    comments = `${currentUserName} sent ${label} for Level 1 Approval`;
  } else if (Number(status) === 2) {
    recipients = creatorLoginId ? [String(creatorLoginId)] : [];
    comments = `${currentUserName} sent ${label} for Review`;
  } else if (Number(status) === 4) {
    recipients = approvers.length
      ? approvers
      : await getUsersWithAuthority(pool, cols.app1);
    comments = `${currentUserName} sent ${label} for Review`;
  } else if (Number(status) === 3) {
    recipients = await getUsersWithAuthority(pool, cols.app2);
    comments = `${currentUserName} sent ${label} for Level 2 Approval`;
  } else if (Number(status) === 5) {
    await pool.query(
      `UPDATE request_master SET SYNC_STATUS = 1 WHERE REQ_ID = ?`,
      [reqId],
    ).catch(() => undefined);
    recipients = await getUsersWithAuthority(pool, cols.acc);
    comments = `${currentUserName} Approved ${label}.`;
  }

  for (const to of recipients) {
    await saveUserAlerts(pool, {
      sentBy: userId,
      sentTo: to,
      redirectTo: redirectUrl,
      identify: 'PAYMENT',
      comments,
      identifyId: reqId,
    });
  }
}

async function loadSlaveRows(pool, reqId) {
  if (!reqId) return { addRows: [], subRows: [] };
  const [rows] = await pool.query(
    `SELECT ORC_ID, DESCRIPTION, AMOUNT, IDENTIFY
     FROM request_master_slave
     WHERE REQ_ID = ?`,
    [reqId],
  ).catch(() => [[]]);
  const addRows = [];
  const subRows = [];
  for (const row of rows || []) {
    const mapped = {
      orcId: str(row.ORC_ID),
      description: str(row.DESCRIPTION),
      amount: money2(row.AMOUNT),
    };
    if (String(row.IDENTIFY).toUpperCase() === 'SUB') subRows.push(mapped);
    else addRows.push(mapped);
  }
  return { addRows, subRows };
}

async function loadAdjRows(pool, reqId) {
  if (!reqId) return { adjAddRows: [], adjSubRows: [] };
  const [rows] = await pool.query(
    `SELECT ORC_ID, FIXTURE_NO, VESSEL, DESCRIPTION, AMOUNT, IDENTIFY
     FROM request_adj_slave
     WHERE REQ_ID = ?`,
    [reqId],
  ).catch(() => [[]]);
  const adjAddRows = [];
  const adjSubRows = [];
  for (const row of rows || []) {
    const mapped = {
      orcId: str(row.ORC_ID),
      fixtureNo: str(row.FIXTURE_NO),
      vessel: str(row.VESSEL),
      description: str(row.DESCRIPTION),
      amount: money2(row.AMOUNT),
    };
    if (String(row.IDENTIFY).toUpperCase() === 'SUB') adjSubRows.push(mapped);
    else adjAddRows.push(mapped);
  }
  return { adjAddRows, adjSubRows };
}

function mapDraftRequest(row, lineRows, adjRows) {
  return {
    reqId: String(row.REQ_ID),
    status: Number(row.STATUS) || 0,
    accountType: str(row.ACCOUNT_TYPE),
    paymentNo: str(row.PAYMENT_NO),
    date: blankDate(row.DATE),
    cpDate: blankDate(row.CP_DATE),
    remarks: str(row.REMARKS),
    ttlOutstandings: money2(row.TTL_OUTSTANDINGS),
    balOutstandings: money2(row.BAL_OUTSTANDINGS),
    reqToPay: money2(row.REQ_TO_PAY),
    invoiceAmt: money2(row.INVOICE_AMT),
    invoiceDate: blankDate(row.INVOICE_DATE),
    netAmt: money2(row.NET_AMT),
    exchangeRate: str(row.EXCHANGE_RATE),
    exchangeDate: blankDate(row.EXCHANGE_DATE),
    exchangeCurrency: str(row.EXCHANGE_CURRENCY),
    bankingId: str(row.VENDOR_SLAVEID),
    paymentStatus: str(row.PAYMENT_STATUS) || 'payment_payable',
    accLCode: str(row.ACC_L_CODE),
    costDesc: str(row.COST_DESC),
    upload: str(row.UPLOAD),
    uploadName: str(row.UPLOAD_NAME),
    pAmt: money2(row.P_AMT),
    pDate: blankDate(row.P_DATE),
    pRemarks: str(row.P_REMARKS),
    pAmtEx: str(row.P_AMT_EX),
    attachments: str(row.ATTACHMENTS),
    attachmentsName: str(row.ATTACHMENTS_NAME),
    selApprovers: parseApprovers(row.APPROVERS),
    creator: str(row.CREATOR),
    rType: str(row.R_TYPE),
    pType: str(row.P_TYPE),
    addRows: lineRows.addRows,
    subRows: lineRows.subRows,
    adjAddRows: adjRows.adjAddRows,
    adjSubRows: adjRows.adjSubRows,
  };
}

async function findDraftRequest(pool, {
  reqId,
  comId,
  nameKey,
  nameId,
  gradeId,
  vendorId,
}) {
  if (reqId) {
    const [[row]] = await pool.query(
      `SELECT * FROM request_master WHERE REQ_ID = ? LIMIT 1`,
      [reqId],
    ).catch(() => [[null]]);
    return row || null;
  }

  const [[row]] = await pool.query(
    `SELECT * FROM request_master
     WHERE COMID = ?
       AND MODULEID = ?
       AND MCOMPANYID = ?
       AND LOGIN = 'INTERNAL_USER'
       AND NAME = ?
       AND NAME_ID = ?
       AND GRADEID = ?
       AND VENDOR = ?
       AND STATUS < 5
       AND (SOAID IS NULL OR SOAID = 0)
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID, nameKey, nameId, gradeId || '0', vendorId],
  ).catch(() => [[null]]);
  return row || null;
}

/**
 * Lines of this cost that sit in a Group Payment (combined SOA) still in approval.
 * Legacy request_port_cost.php loads such a row as the editable request; v5 shows it
 * read-only with a link to its SOA, because edits and approvals belong to the SOA page.
 */
async function loadGroupPaymentLines(pool, { comId, nameKey, nameId, gradeId, vendorId }) {
  const [rows] = await pool.query(
    `SELECT r.REQ_ID, r.SOAID, r.REQ_TO_PAY, a.SOA_NO, a.STATUS AS SOA_STATUS
     FROM request_master r
     INNER JOIN combined_soa_payable_master a ON a.SOAID = r.SOAID
     WHERE r.COMID = ?
       AND r.MODULEID = ?
       AND r.MCOMPANYID = ?
       AND r.LOGIN = 'INTERNAL_USER'
       AND r.NAME = ?
       AND r.NAME_ID = ?
       AND r.GRADEID = ?
       AND r.VENDOR = ?
       AND r.STATUS < 5
       AND r.SOAID > 0
     ORDER BY r.REQ_ID`,
    [comId, MODULE_ID, COMPANY_ID, nameKey, nameId, gradeId || '0', vendorId],
  ).catch(() => [[]]);
  return (rows || []).map((row) => ({
    reqId: String(row.REQ_ID),
    soaId: String(row.SOAID),
    soaNo: str(row.SOA_NO),
    statusLabel: mapCombinedSoaPayableStatus(row.SOA_STATUS).statusLabel,
    amount: money2(row.REQ_TO_PAY),
  }));
}

async function loadExistingRequests(pool, {
  comId,
  nameKey,
  nameId,
  gradeId,
  vendorId,
  voyageNo,
  vesselName,
  costDesc,
  mgmt,
}) {
  const [rows] = await pool.query(
    `SELECT r.*,
            (SELECT a.SOA_NO FROM combined_soa_payable_master a WHERE a.SOAID = r.SOAID LIMIT 1) AS SOA_NO,
            l.CONTACT_PERSON AS CREATOR_NAME,
            vm.NAME AS VENDOR_NAME
     FROM request_master r
     LEFT JOIN login l ON l.LOGINID = r.CREATOR
     LEFT JOIN vendor_master vm ON vm.CODE = r.VENDOR
     WHERE r.COMID = ?
       AND r.MODULEID = ?
       AND r.MCOMPANYID = ?
       AND r.LOGIN = 'INTERNAL_USER'
       AND r.NAME = ?
       AND r.NAME_ID = ?
       AND r.GRADEID = ?
       AND r.VENDOR = ?
       AND r.STATUS >= 5
     ORDER BY r.REQ_ID DESC`,
    [comId, MODULE_ID, COMPANY_ID, nameKey, nameId, gradeId || '0', vendorId],
  ).catch(() => [[]]);

  return (rows || []).map((row) => {
    const hold = str(row.PAYMENT_STATUS) === 'payment_hold';
    return {
      reqId: String(row.REQ_ID),
      status: Number(row.STATUS) || 0,
      fixtureNo: hold ? `${voyageNo || ''}(Accrual)` : (voyageNo || ''),
      vesselName: vesselName || '',
      costType: nameKey,
      costDesc: str(row.COST_DESC) || costDesc,
      soaNo: str(row.SOA_NO),
      accountType: str(row.ACCOUNT_TYPE),
      amount: money2(row.REQ_TO_PAY),
      paymentNo: str(row.PAYMENT_NO),
      date: blankDate(row.DATE),
      vendorName: str(row.VENDOR_NAME || row.VENDOR),
      paymentStatus: str(row.PAYMENT_STATUS),
      pAmt: str(row.P_AMT) === '' ? null : money2(row.P_AMT),
      pAmtEx: str(row.P_AMT_EX),
      pDate: blankDate(row.P_DATE),
      pRemarks: str(row.P_REMARKS),
      exchangeCurrency: str(row.EXCHANGE_CURRENCY),
      paymentAttachments: splitCsv(row.ATTACHMENTS).map((file, index) => ({
        file,
        name: splitCsv(row.ATTACHMENTS_NAME)[index] || file,
      })),
      creator: str(row.CREATOR_NAME || row.CREATOR),
      canDelete: Boolean(mgmt),
      canReopen: Boolean(mgmt),
      // Legacy shows "Paid Payment" on every approved row (it can be re-opened to correct it);
      // an accrual (payment_hold) shows a "Payment Hold" notice instead of the form.
      paymentHold: hold,
      canReceivePayment: true,
      canPdf: true,
    };
  });
}

async function loadPaidSummary(pool, {
  comId,
  nameKey,
  nameId,
  gradeId,
  vendorId,
  outstandingAmount,
}) {
  // Legacy "Amount Paid <PAYMENT_NO>" rows ($sql6): approved requests with a paid amount.
  const [rows] = await pool.query(
    `SELECT REQ_ID, PAYMENT_NO, REQ_TO_PAY, P_AMT
     FROM request_master
     WHERE COMID = ?
       AND MODULEID = ?
       AND MCOMPANYID = ?
       AND LOGIN = 'INTERNAL_USER'
       AND NAME = ?
       AND NAME_ID = ?
       AND GRADEID = ?
       AND VENDOR = ?
       AND STATUS = 5
       AND P_AMT IS NOT NULL
     ORDER BY REQ_ID`,
    [comId, MODULE_ID, COMPANY_ID, nameKey, nameId, gradeId || '0', vendorId],
  );

  let totalPaid = 0;
  const paidLines = (rows || []).map((row) => {
    totalPaid += parseAmount(row.P_AMT);
    return {
      reqId: String(row.REQ_ID),
      paymentNo: str(row.PAYMENT_NO),
      amount: money2(row.P_AMT),
    };
  });

  // An approved accrual (STATUS 5, payment_hold) closes the form in Legacy
  // (frm1 hidden when the history holds a status-5 Accrual row).
  const [[accrual]] = await pool.query(
    `SELECT REQ_ID
     FROM request_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND LOGIN = 'INTERNAL_USER'
       AND NAME = ? AND NAME_ID = ? AND GRADEID = ? AND VENDOR = ?
       AND STATUS = 5 AND PAYMENT_STATUS = 'payment_hold'
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID, nameKey, nameId, gradeId || '0', vendorId],
  );

  return {
    outstandingAmount: money2(outstandingAmount),
    totalPaid: money2(totalPaid),
    paidLines,
    paidCount: paidLines.length,
    accrualApproved: Boolean(accrual?.REQ_ID),
  };
}

async function deleteRequestSlaves(conn, reqId) {
  await conn.query(`DELETE FROM request_master_slave WHERE REQ_ID = ?`, [reqId]);
  await conn.query(`DELETE FROM request_adj_slave WHERE REQ_ID = ?`, [reqId]).catch(() => undefined);
}

async function insertRequestSlaves(conn, reqId, {
  addRows,
  subRows,
  adjAddRows,
  adjSubRows,
}) {
  for (const row of addRows) {
    await conn.query(
      `INSERT INTO request_master_slave (REQ_ID, ORC_ID, DESCRIPTION, AMOUNT, IDENTIFY)
       VALUES (?, ?, ?, ?, 'ADD')`,
      [reqId, row.orcId || null, row.description, row.amount],
    );
  }
  for (const row of subRows) {
    await conn.query(
      `INSERT INTO request_master_slave (REQ_ID, ORC_ID, DESCRIPTION, AMOUNT, IDENTIFY)
       VALUES (?, ?, ?, ?, 'SUB')`,
      [reqId, row.orcId || null, row.description, row.amount],
    );
  }
  for (const row of adjAddRows) {
    await conn.query(
      `INSERT INTO request_adj_slave
         (REQ_ID, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL)
       VALUES (?, ?, ?, 'ADD', ?, ?, ?)`,
      [reqId, row.description, row.amount, row.orcId || null, row.fixtureNo || null, row.vessel || null],
    );
  }
  for (const row of adjSubRows) {
    await conn.query(
      `INSERT INTO request_adj_slave
         (REQ_ID, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL)
       VALUES (?, ?, ?, 'SUB', ?, ?, ?)`,
      [reqId, row.description, row.amount, row.orcId || null, row.fixtureNo || null, row.vessel || null],
    );
  }
}

/**
 * Form context for Operational Costs (Others) / generic request payment.
 */
export async function dbGetRequestPortCostForm({
  id,
  name,
  page = '1',
  voyageNo = '',
  userId = appContext.userId,
  mgmtUser = isMgmtUser(),
} = {}) {
  const pool = getPool();
  const parsed = parseRequestPortCostId(id);
  const comId = parsed.comId;
  if (!comId) {
    throw Object.assign(new Error('COMID is required (id CSV part 5).'), { status: 400 });
  }
  if (!parsed.vendorId) {
    throw Object.assign(new Error('Vendor is required (id CSV part 4).'), { status: 400 });
  }

  const costDesc = str(name) || parsed.nameKey;
  const nameKey = parsed.nameKey;
  const nameId = parsed.nameId;
  const gradeId = parsed.gradeId || '0';
  const vendorId = parsed.vendorId;
  const outstandingAmount = money2(parsed.amount);

  const [[compare]] = await pool.query(
    `SELECT c.*, m.VOYAGE_NO AS MASTER_VOYAGE_NO, m.VESSEL_IMO_ID AS MASTER_VESSEL_IMO_ID,
            m.TRANS_DATE, m.CP_DATE AS MASTER_CP_DATE,
            vim.VESSEL_NAME
     FROM freight_cost_estimate_compare c
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE c.COMID = ? AND c.MODULEID = ?
     LIMIT 1`,
    [comId, MODULE_ID],
  ).catch(() => [[null]]);

  if (!compare?.COMID) {
    throw Object.assign(new Error('VC nomination not found.'), { status: 404 });
  }

  const [[latest]] = await pool.query(
    `SELECT FCAID, TRANS_DATE, CP_DATE, VESSEL_IMO_ID, VOYAGE_NO
     FROM freight_cost_estimete_master
     WHERE COMID = ? AND MODULEID = ?
     ORDER BY FCAID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  ).catch(() => [[null]]);

  const vendor = await getVendorRow(pool, vendorId);
  const vendorInternalId = vendor?.VENDORID != null ? String(vendor.VENDORID) : '';
  const voyage = str(voyageNo)
    || str(compare.MASTER_VOYAGE_NO)
    || str(latest?.VOYAGE_NO)
    || str(compare.MESSAGE);
  const vesselName = str(compare.VESSEL_NAME);
  const vesselImoId = str(compare.MASTER_VESSEL_IMO_ID || latest?.VESSEL_IMO_ID || compare.VESSEL_IMO_ID);
  const cpDate = blankDate(
    compare.TRANS_DATE
    || latest?.TRANS_DATE
    || compare.MASTER_CP_DATE
    || latest?.CP_DATE
    || compare.CP_DATE,
  );
  const nomMessage = str(compare.MESSAGE);

  // Legacy getOwnerRelatedCostListForTallyInvoice: option value is the ledger
  // code (LASER_CODE), stored in request_master_slave / request_adj_slave.ORC_ID.
  const [orcOptions] = await pool.query(
    `SELECT LASER_CODE AS id, NAME AS name
     FROM owner_related_cost_master
     WHERE STATUS = 1 AND LASER_CODE IS NOT NULL AND TRIM(LASER_CODE) <> ''
     ORDER BY NAME`,
  ).catch(() => [[]]);

  const [companyBankingDetails] = await pool.query(
    `SELECT BD_ID AS id, CONCAT(NAME, ' - ', BANK) AS name
     FROM banking_details
     WHERE STATUS = 1
     ORDER BY NAME`,
  ).catch(() => [[]]);

  const [accountLedgers] = await pool.query(
    `SELECT CODE AS id, CONCAT(NAME_OF_LEDGER, ' (', CODE, ')') AS name
     FROM account_ledger
     WHERE STATUS = 1
     ORDER BY NAME_OF_LEDGER`,
  ).catch(() => [[]]);

  const { fixtures, vessels } = await getFixtureOptions(pool);
  const approvalCols = await resolveApprovalCols(pool, {
    comId,
    nameKey,
    portId: gradeId,
    randomId: parsed.fdaRandom,
  });
  const approval = await getApproverContext(pool, userId, approvalCols);

  const vendorBanking = await getVendorBankingByCode(pool, vendor?.CODE || vendorId);
  const ports = await getPortNames(pool, latest?.FCAID || compare.FCAID)
    .catch(() => ({ loadPorts: '', dischargePorts: '' }));

  const draft = await findDraftRequest(pool, {
    comId,
    nameKey,
    nameId,
    gradeId,
    vendorId,
  });

  let currentRequest = null;
  if (draft) {
    const lineRows = await loadSlaveRows(pool, draft.REQ_ID);
    const adjRows = await loadAdjRows(pool, draft.REQ_ID);
    currentRequest = mapDraftRequest(draft, lineRows, adjRows);
  }

  const canPay = await getPayAccess(pool, userId, mgmtUser);

  const groupPaymentLines = await loadGroupPaymentLines(pool, {
    comId,
    nameKey,
    nameId,
    gradeId,
    vendorId,
  });

  const existingRequests = await loadExistingRequests(pool, {
    comId,
    nameKey,
    nameId,
    gradeId,
    vendorId,
    voyageNo: voyage,
    vesselName,
    costDesc,
    mgmt: Boolean(mgmtUser),
  });

  const paidSummary = await loadPaidSummary(pool, {
    comId,
    nameKey,
    nameId,
    gradeId,
    vendorId,
    outstandingAmount,
  });

  // New-request defaults follow Legacy request_port_cost.php: Account Type's first
  // option (Interim), blank invoice amount / X-rate / currency, no payment status.
  const defaults = {
    accountType: currentRequest?.accountType || 'Interim',
    paymentNo: currentRequest?.paymentNo || '',
    date: currentRequest?.date || '',
    cpDate: currentRequest?.cpDate || cpDate,
    remarks: currentRequest?.remarks || '',
    invoiceAmt: currentRequest?.invoiceAmt != null ? String(currentRequest.invoiceAmt) : '',
    invoiceDate: currentRequest?.invoiceDate || '',
    netAmt: currentRequest?.netAmt != null ? String(currentRequest.netAmt) : '',
    reqToPay: currentRequest?.reqToPay != null ? String(currentRequest.reqToPay) : '',
    ttlOutstandings: currentRequest?.ttlOutstandings != null
      ? String(currentRequest.ttlOutstandings)
      : '',
    balOutstandings: currentRequest?.balOutstandings != null
      ? String(currentRequest.balOutstandings)
      : '',
    exchangeRate: currentRequest?.exchangeRate || '',
    exchangeDate: currentRequest?.exchangeDate || '',
    exchangeCurrency: currentRequest?.exchangeCurrency || '',
    bankingId: currentRequest?.bankingId || '',
    paymentStatus: currentRequest?.paymentStatus || '',
    accLCode: currentRequest?.accLCode || '',
    selApprovers: currentRequest?.selApprovers || [],
    upload: currentRequest?.upload || '',
    uploadName: currentRequest?.uploadName || '',
  };

  return {
    id: id || '',
    page: String(page || '1'),
    nameId,
    nameKey,
    gradeId,
    comId,
    vendorId,
    vendorName: str(vendor?.NAME),
    // Legacy hides Send for Approval / Submit & Approve for "TBN…" vendors.
    vendorIsTbn: str(vendor?.NAME).slice(0, 3) === 'TBN',
    approvalMatrix: approvalCols.app1.replace(/_CHK_APP_1$/, ''),
    vendorInternalId,
    voyageNo: voyage,
    vesselName,
    vesselImoId,
    nomMessage,
    cpDate,
    costDesc,
    outstandingAmount,
    port: parsed.port,
    loadPorts: ports.loadPorts,
    dischargePorts: ports.dischargePorts,
    accountTypes: ACCOUNT_TYPES,
    currencies: CURRENCY_OPTIONS,
    orcOptions: (orcOptions || []).map((row) => ({
      id: String(row.id),
      name: row.name,
    })),
    fixtures,
    vessels,
    vendorBanking,
    companyBankingDetails: (companyBankingDetails || []).map((row) => ({
      id: String(row.id),
      name: row.name,
    })),
    accountLedgers: (accountLedgers || []).map((row) => ({
      id: String(row.id),
      name: row.name,
    })),
    approvers: approval.approvers,
    sendForApprovalStatus: approval.sendForApprovalStatus,
    auth: {
      creator: approval.creator,
      approver1: approval.approver1,
      approver2: approval.approver2,
      isMgmtUser: Boolean(mgmtUser),
      canPay,
      sendForApprovalStatus: approval.sendForApprovalStatus,
      hasApp1: approval.hasApp1,
      hasApp2: approval.hasApp2,
    },
    paidSummary,
    existingRequests,
    groupPaymentLines,
    currentRequest,
    defaults,
  };
}

export async function dbSaveRequestPortCost(payload = {}, { userId = appContext.userId } = {}) {
  const pool = getPool();
  const parsed = parseRequestPortCostId(payload.id || payload.idCsv);
  const comId = str(payload.comId || parsed.comId);
  const nameKey = str(payload.nameKey || parsed.nameKey);
  const nameId = str(payload.nameId || parsed.nameId);
  const gradeId = str(payload.gradeId || payload.grade_id_test || parsed.gradeId || '0') || '0';
  const vendorId = str(payload.vendorId || payload.txtVendor || parsed.vendorId);
  const port = str(payload.port || parsed.port);
  const costDesc = str(payload.costDesc || payload.name || nameKey);

  if (!comId) throw Object.assign(new Error('COMID is required.'), { status: 400 });
  if (!vendorId) throw Object.assign(new Error('Vendor is required.'), { status: 400 });
  if (!nameKey) throw Object.assign(new Error('NAME (nameKey) is required.'), { status: 400 });

  const accountType = str(payload.accountType || payload.selAType || 'Final') || 'Final';
  const paymentNo = str(payload.paymentNo || payload.txtAccNO);
  const dateSql = parseDmyToSqlDate(payload.date || payload.txtDate) || '1970-01-01';
  const cpDateSql = parseDmyToSqlDate(payload.cpDate || payload.txtCP_Date) || '1970-01-01';
  const invoiceDateSql = parseDmyToSqlDate(payload.invoiceDate || payload.txtI_Date) || '1970-01-01';
  const exchangeDateSql = parseDmyToSqlDate(payload.exchangeDate || payload.txtExchangeDate) || '1970-01-01';
  const remarks = str(payload.remarks || payload.txtRemarks);
  const ttlOutstandings = money2(payload.ttlOutstandings ?? payload.txtTtl_Outs ?? parsed.amount);
  const balOutstandings = money2(payload.balOutstandings ?? payload.txtBal_Outs ?? parsed.amount);
  const reqToPay = money2(payload.reqToPay ?? payload.txtROP_3 ?? payload.txtROP);
  const invoiceAmt = money2(payload.invoiceAmt ?? payload.txtV_I_Amt ?? parsed.amount);
  const netAmt = money2(payload.netAmt ?? payload.txtNET);
  // EXCHANGE_RATE is DECIMAL(12,5); Legacy stores the rate unrounded (back-solved to 5 dp).
  const exchangeRate = Number(parseAmount(payload.exchangeRate ?? payload.txtExchangeRate ?? 1).toFixed(5));
  // Legacy saves the selected currency as-is (blank when none is chosen).
  const exchangeCurrency = str(payload.exchangeCurrency || payload.selExchangeCurrency);
  const bankingId = str(payload.bankingId || payload.selBankingID);
  const paymentStatus = str(payload.paymentStatus || payload.payment_status);
  const accLCode = str(payload.accLCode || payload.selAccountLedgre);
  const upload = str(payload.upload || payload.UPLOAD || payload.attachment || '');
  const uploadName = str(payload.uploadName || payload.UPLOAD_NAME || payload.attachmentName || '');
  const rType = str(payload.rType || payload.rdoQty);
  const pType = str(payload.pType || payload.txtROP_1);

  const status = Number(payload.status ?? payload.txtStatus ?? 0);
  if (!Number.isFinite(status) || status < 0) {
    throw Object.assign(new Error('Invalid status.'), { status: 400 });
  }

  let approvers = parseApprovers(payload.selApprovers || payload.approvers);
  if (status === 1 && !approvers.length) {
    throw Object.assign(new Error('Please select Level 1 Approvers first.'), { status: 400 });
  }

  const addRows = parseLineRows(payload.addRows);
  const subRows = parseLineRows(payload.subRows);
  const adjAddRows = parseAdjRows(payload.adjAddRows);
  const adjSubRows = parseAdjRows(payload.adjSubRows);

  // Legacy getCompareEstimateData(comid, 'VESSEL_IMO_ID'): latest estimate master row.
  const [[estimate]] = await pool.query(
    `SELECT m.VESSEL_IMO_ID, vim.VESSEL_NAME
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.FCAID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );

  const vesselImoId = str(payload.vesselImoId || estimate?.VESSEL_IMO_ID);
  const vesselName = str(estimate?.VESSEL_NAME);

  const vendor = await getVendorRow(pool, vendorId);
  const bankingDetailsText = str(vendor?.BANKING_DETAILS);

  const existing = await findDraftRequest(pool, {
    reqId: str(payload.reqId || payload.txtPaymentID),
    comId,
    nameKey,
    nameId,
    gradeId,
    vendorId,
  });

  if (Number(existing?.SOAID) > 0) {
    throw Object.assign(
      new Error('This payment line is part of a Group Payment; edit and approve it on its Group Payments page.'),
      { status: 409 },
    );
  }

  const { accrualApproved } = await loadPaidSummary(pool, {
    comId, nameKey, nameId, gradeId, vendorId, outstandingAmount: parsed.amount,
  });
  if (accrualApproved) {
    throw Object.assign(
      new Error('An approved accrual already exists for this cost; no further payment can be raised here.'),
      { status: 409 },
    );
  }

  // The Payment Status toggle is only shown to creators and Level 2 approvers;
  // keep the stored value when another role submits.
  const savedPaymentStatus = paymentStatus || str(existing?.PAYMENT_STATUS);

  const approvalCols = await resolveApprovalCols(pool, {
    comId,
    nameKey,
    portId: gradeId,
    randomId: parsed.fdaRandom,
  });
  const userName = (await getContactPerson(pool, userId)) || 'User';

  // A request is edited only while it is open (Legacy loads STATUS < 5) and only for its own cost row.
  if (existing && (Number(existing.STATUS) >= 5
    || str(existing.COMID) !== comId
    || str(existing.NAME) !== nameKey
    || str(existing.VENDOR) !== vendorId)) {
    throw Object.assign(new Error('This payment request can no longer be changed here.'), { status: 409 });
  }
  const roleAuth = await getApproverContext(pool, userId, approvalCols);
  const allowedStatuses = allowedSaveStatuses({
    currentStatus: existing ? Number(existing.STATUS) : null,
    auth: roleAuth,
    vendorIsTbn: str(vendor?.NAME).slice(0, 3) === 'TBN',
  });
  if (!allowedStatuses.has(status)) {
    throw Object.assign(
      new Error('You do not have access to save this payment at its current stage.'),
      { status: 403 },
    );
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    let reqId;
    let creatorLoginId = userId;

    if (!existing) {
      const [result] = await connection.query(
        `INSERT INTO request_master (
           COMID, MODULEID, MCOMPANYID, LOGIN, NAME, NAME_ID, GRADEID, VENDOR, PORT,
           ACCOUNT_TYPE, PAYMENT_NO, DATE, REMARKS, TTL_OUTSTANDINGS, BAL_OUTSTANDINGS,
           REQ_TO_PAY, STATUS, CP_DATE, REQUESTED, VESSELID, R_TYPE, P_TYPE,
           INVOICE_AMT, INVOICE_DATE, NET_AMT, UPLOAD, UPLOAD_NAME, APPROVERS, CREATOR,
           EXCHANGE_RATE, EXCHANGE_DATE, EXCHANGE_CURRENCY, BANKING_DETAILS, VENDOR_SLAVEID,
           PAYMENT_STATUS, ACC_L_CODE, COST_DESC
         ) VALUES (
           ?, ?, ?, 'INTERNAL_USER', ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?, ?,
           ?, ?, ?, '0', ?, ?, ?,
           ?, ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?,
           ?, ?, ?
         )`,
        [
          comId,
          MODULE_ID,
          COMPANY_ID,
          nameKey,
          nameId,
          gradeId,
          vendorId,
          port,
          accountType,
          paymentNo,
          dateSql,
          remarks,
          ttlOutstandings,
          balOutstandings,
          reqToPay,
          status,
          cpDateSql,
          vesselImoId || null,
          rType || null,
          pType || null,
          invoiceAmt,
          invoiceDateSql,
          netAmt,
          upload,
          uploadName,
          approvers.join(','),
          userId,
          exchangeRate,
          exchangeDateSql,
          exchangeCurrency,
          bankingDetailsText,
          bankingId || null,
          savedPaymentStatus,
          accLCode || null,
          costDesc,
        ],
      );
      reqId = result.insertId;
    } else {
      reqId = existing.REQ_ID;
      creatorLoginId = existing.CREATOR || userId;
      if (!(status === 0 || status === 1)) {
        approvers = parseApprovers(existing.APPROVERS);
      }

      await connection.query(
        `UPDATE request_master SET
           NAME = ?, NAME_ID = ?, GRADEID = ?, VENDOR = ?, PORT = ?,
           ACCOUNT_TYPE = ?, PAYMENT_NO = ?, DATE = ?, REMARKS = ?,
           TTL_OUTSTANDINGS = ?, BAL_OUTSTANDINGS = ?, REQ_TO_PAY = ?, STATUS = ?,
           CP_DATE = ?, REQUESTED = '0', VESSELID = ?, R_TYPE = ?, P_TYPE = ?,
           INVOICE_AMT = ?, INVOICE_DATE = ?, NET_AMT = ?, UPLOAD = ?, UPLOAD_NAME = ?,
           APPROVERS = ?, EXCHANGE_RATE = ?, EXCHANGE_DATE = ?, EXCHANGE_CURRENCY = ?,
           BANKING_DETAILS = ?, VENDOR_SLAVEID = ?, ACC_L_CODE = ?, PAYMENT_STATUS = ?,
           COST_DESC = ?
         WHERE REQ_ID = ?`,
        [
          nameKey,
          nameId,
          gradeId,
          vendorId,
          port,
          accountType,
          paymentNo,
          dateSql,
          remarks,
          ttlOutstandings,
          balOutstandings,
          reqToPay,
          status,
          cpDateSql,
          vesselImoId || existing.VESSELID || null,
          rType || null,
          pType || null,
          invoiceAmt,
          invoiceDateSql,
          netAmt,
          upload,
          uploadName,
          approvers.join(','),
          exchangeRate,
          exchangeDateSql,
          exchangeCurrency,
          bankingDetailsText,
          bankingId || null,
          accLCode || null,
          savedPaymentStatus,
          costDesc,
          reqId,
        ],
      );

      await deleteRequestSlaves(connection, reqId);
    }

    await insertRequestSlaves(connection, reqId, {
      addRows,
      subRows,
      adjAddRows,
      adjSubRows,
    });

    await saveRecentWork(connection, userId, recentWorkText({
      isNew: !existing,
      status,
      accountType,
      costDesc,
      paymentNo,
      userName,
    }));

    await connection.commit();

    const page = str(payload.page || '1') || '1';
    const idCsv = str(payload.id || payload.idCsv)
      || [nameId, nameKey, gradeId, vendorId, comId, parsed.amount || invoiceAmt].join(',');
    const redirectUrl = `./request_port_cost.php?id=${encodeURIComponent(idCsv)}&page=${encodeURIComponent(page)}&name=${encodeURIComponent(costDesc)}`;

    await firePaymentAlerts(pool, {
      reqId,
      status,
      costDesc,
      paymentNo,
      vesselName,
      creatorLoginId,
      approvers,
      userId,
      redirectUrl,
      cols: approvalCols,
    });

    return {
      msg: 0,
      reqId,
      comId,
      nameKey,
      costDesc,
      status,
      netAmt,
      reqToPay,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbReceiveRequestPortCostPayment(
  reqId,
  {
    amount,
    paymentDate,
    remarks = '',
    amountEx = '',
    upload = '',
    uploadName = '',
    costDesc = '',
    name = '',
  } = {},
  userId = appContext.userId,
  { mgmtUser = isMgmtUser() } = {},
) {
  const pool = getPool();
  const id = str(reqId);
  if (!id) throw Object.assign(new Error('Request id is required.'), { status: 400 });

  // Legacy shows the Submit button only to management users or PAY_ACCESS = '1'.
  if (!(await getPayAccess(pool, userId, mgmtUser))) {
    throw Object.assign(new Error('You do not have access to record payments.'), { status: 403 });
  }

  // Amount Paid may be negative: a recovery request (Net < 0) is "paid" with its negative
  // Requested to Pay/Recover, which Legacy pre-fills.
  if (str(amount) === '' || !Number.isFinite(Number(String(amount).replace(/,/g, '')))) {
    throw Object.assign(new Error('Amount Paid is required.'), { status: 400 });
  }
  const total = money2(amount);
  const sqlDate = parseDmyToSqlDate(paymentDate);
  if (!sqlDate) {
    throw Object.assign(new Error('Payment date is required.'), { status: 400 });
  }
  const totalEx = str(amountEx) === '' ? null : money2(amountEx);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Legacy lists Paid Payment only on approved rows (STATUS >= 5) and refuses accruals
    // (getPaymentInvoicePaymentDetails: PAYMENT_STATUS != 'payment_hold').
    const [[row]] = await connection.query(
      `SELECT REQ_ID, STATUS, PAYMENT_STATUS, ACCOUNT_TYPE, COST_DESC, PAYMENT_NO
       FROM request_master
       WHERE REQ_ID = ? AND MODULEID = ? AND MCOMPANYID = ? AND LOGIN = 'INTERNAL_USER'
       LIMIT 1
       FOR UPDATE`,
      [id, MODULE_ID, COMPANY_ID],
    );
    if (!row) throw Object.assign(new Error('Request not found.'), { status: 404 });
    if (Number(row.STATUS) < 5) {
      throw Object.assign(new Error('Only approved payments can be marked as paid.'), { status: 409 });
    }
    if (str(row.PAYMENT_STATUS) === 'payment_hold') {
      throw Object.assign(new Error('Payment Hold: an accrual cannot be marked as paid.'), { status: 409 });
    }

    const nextCostDesc = str(costDesc || name) || str(row.COST_DESC);
    await connection.query(
      `UPDATE request_master
       SET P_REMARKS = ?, P_AMT = ?, P_AMT_EX = ?, P_DATE = ?,
           ATTACHMENTS = ?, ATTACHMENTS_NAME = ?, ACC_USER = ?, COST_DESC = ?
       WHERE REQ_ID = ?`,
      [
        str(remarks),
        total,
        totalEx,
        sqlDate,
        str(upload),
        str(uploadName),
        userId,
        nextCostDesc,
        id,
      ],
    );

    await inactiveUserAlerts(connection, 'PAYMENT', id);
    const userName = (await getContactPerson(connection, userId)) || 'User';
    await saveRecentWork(
      connection,
      userId,
      `${str(row.ACCOUNT_TYPE)} ${nextCostDesc} Payment (${str(row.PAYMENT_NO)}) payment received by ${userName}.`,
    );
    await connection.commit();
  } catch (err) {
    await connection.rollback().catch(() => undefined);
    throw err;
  } finally {
    connection.release();
  }

  return { msg: 3, reqId: id, amount: total };
}

export async function dbDeleteRequestPortCost(reqId) {
  const pool = getPool();
  const id = str(reqId);
  if (!id) throw Object.assign(new Error('Request id is required.'), { status: 400 });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[row]] = await connection.query(
      `SELECT REQ_ID FROM request_master
       WHERE REQ_ID = ? AND MODULEID = ? AND MCOMPANYID = ?
       LIMIT 1`,
      [id, MODULE_ID, COMPANY_ID],
    );
    if (!row) {
      throw Object.assign(new Error('Request not found.'), { status: 404 });
    }

    await connection.query(`DELETE FROM request_master_slave WHERE REQ_ID = ?`, [id]);
    await connection.query(`DELETE FROM request_adj_slave WHERE REQ_ID = ?`, [id]).catch(() => undefined);
    await connection.query(
      `DELETE FROM request_master WHERE REQ_ID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [id, MODULE_ID, COMPANY_ID],
    );
    await connection.query(
      `DELETE FROM alert_master WHERE IDENTIFYID = ? AND IDENTIFY = 'PAYMENT'`,
      [id],
    ).catch(() => undefined);
    await connection.commit();
    return { msg: 2, reqId: id };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbReopenRequestPortCost(reqId) {
  const pool = getPool();
  const id = str(reqId);
  if (!id) throw Object.assign(new Error('Request id is required.'), { status: 400 });

  let result;
  try {
    [result] = await pool.query(
      `UPDATE request_master
       SET STATUS = 0, SYNC_STATUS = 0, PAYMENT_STATUS = ''
       WHERE REQ_ID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [id, MODULE_ID, COMPANY_ID],
    );
  } catch {
    [result] = await pool.query(
      `UPDATE request_master
       SET STATUS = 0, PAYMENT_STATUS = ''
       WHERE REQ_ID = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [id, MODULE_ID, COMPANY_ID],
    );
  }
  if (!result.affectedRows) {
    throw Object.assign(new Error('Request not found.'), { status: 404 });
  }
  await inactiveUserAlerts(pool, 'PAYMENT', id);
  return { msg: 0, reqId: id };
}


/**
 * Data for the payment PDF — Bainbridge Legacy allPdf.php req_pdf() (id=6).
 * Legacy passes name = "<NAME> : <cost desc>" and vendorid = the id CSV vendor.
 */
export async function dbGetRequestPortCostForPdf(reqId) {
  const pool = getPool();
  const id = str(reqId);
  if (!id) throw Object.assign(new Error('Request id is required.'), { status: 400 });

  const [[row]] = await pool.query(
    `SELECT * FROM request_master WHERE REQ_ID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw Object.assign(new Error('Request not found.'), { status: 404 });

  const comId = str(row.COMID);
  const [[estimate]] = await pool.query(
    `SELECT m.VOYAGE_NO, vim.VESSEL_NAME
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.FCAID DESC LIMIT 1`,
    [comId, MODULE_ID],
  );
  const [[compare]] = await pool.query(
    `SELECT MESSAGE FROM freight_cost_estimate_compare WHERE COMID = ? AND MODULEID = ? LIMIT 1`,
    [comId, MODULE_ID],
  );
  const vendor = await getVendorRow(pool, row.VENDOR);

  // Company letterhead: vendor_master row of freight_invoice_master.SHIP_OWNER.
  const [[owner]] = await pool.query(
    `SELECT vm.NAME, vm.PHONE, vm.EMAILID, vm.FOOTER_DETAILS
     FROM freight_invoice_master fi
     INNER JOIN vendor_master vm ON vm.CODE = fi.SHIP_OWNER
     WHERE fi.COMID = ? LIMIT 1`,
    [comId],
  ).catch(() => [[null]]);

  // Every request for the same cost/vendor in REQ_ID order; Legacy prints
  // "Amount Paid i" (REQ_TO_PAY) for each one before this request.
  const [siblings] = await pool.query(
    `SELECT REQ_ID, STATUS, VENDOR, PAYMENT_NO, REQ_TO_PAY
     FROM request_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND LOGIN = 'INTERNAL_USER'
       AND NAME = ? AND NAME_ID = ? AND GRADEID = ? AND VENDOR = ?
     ORDER BY REQ_ID`,
    [comId, MODULE_ID, COMPANY_ID, row.NAME, row.NAME_ID, row.GRADEID, row.VENDOR],
  );
  const before = siblings.filter((s) => Number(s.REQ_ID) < Number(row.REQ_ID));

  const [slaves] = await pool.query(
    `SELECT DESCRIPTION, AMOUNT, IDENTIFY FROM request_master_slave
     WHERE REQ_ID = ? AND AMOUNT > 0 ORDER BY REQUEST_SLAVE1ID`,
    [id],
  );
  const [adjs] = await pool.query(
    `SELECT a.DESCRIPTION, a.AMOUNT, a.IDENTIFY, vim.VESSEL_NAME
     FROM request_adj_slave a
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = a.VESSEL
     WHERE a.REQ_ID = ? AND a.AMOUNT > 0 ORDER BY a.REQUEST_SLAVE1ID`,
    [id],
  );

  let bank = null;
  if (parseAmount(row.NET_AMT) < 0) {
    const [[company]] = await pool.query(
      `SELECT * FROM banking_details WHERE BD_ID = ? LIMIT 1`,
      [row.VENDOR_SLAVEID || 0],
    );
    if (company) {
      bank = {
        kind: 'company',
        lines: [
          `ACCOUNT NAME : ${str(company.NAME)}`,
          `ADDRESS : ${str(company.ADDRESS)}`,
          ...(str(company.AC_NO) ? [`ACCOUNT NO. : ${str(company.AC_NO)}`] : []),
          `BANK NAME : ${str(company.BANK)}`,
          `BANK ADDRESS : ${str(company.B_ADDRESS)}`,
          `SWIFT CODE : ${str(company.BANK_SWIFT_CODE)}`,
          ...(str(company.IFSC) ? [`IFSC : ${str(company.IFSC)}`] : []),
          ...(str(company.IBAN_NO) ? [`IBAN NO. : ${str(company.IBAN_NO)}`] : []),
        ],
      };
    }
  } else if (str(row.VENDOR_SLAVEID)) {
    const [[vb]] = await pool.query(
      `SELECT s.NAME, s.ADDRESS, s.ACCOUNTNO, s.IBAN_NO, s.IBAN_REMARKS, s.BANK_NAME,
              s.BANK_ADDRESS, s.SWIFT_CODE, s.US_CORRES_BANK
       FROM vendor_master_slave s
       INNER JOIN vendor_master vm ON vm.VENDORID = s.VENDORID
       WHERE vm.CODE = ? AND s.RANDOMID = ? LIMIT 1`,
      [vendor?.CODE || row.VENDOR, row.VENDOR_SLAVEID],
    );
    bank = {
      kind: 'vendor',
      lines: [
        `Beneficiary Name : ${str(vb?.NAME)}`,
        `Beneficiary Address : ${str(vb?.ADDRESS)}`,
        `Beneficiary Account No : ${str(vb?.ACCOUNTNO)}`,
        `IBAN No : ${str(vb?.IBAN_NO)}`,
        `IBAN Remarks : ${str(vb?.IBAN_REMARKS)}`,
        `Beneficiary Bank Name : ${str(vb?.BANK_NAME)}`,
        `Beneficiary Bank Address : ${str(vb?.BANK_ADDRESS)}`,
        `Beneficiary Bank Swift Code : ${str(vb?.SWIFT_CODE)}`,
        `US Corresponding Bank : ${str(vb?.US_CORRES_BANK)}`,
      ],
    };
  } else {
    const text = str(row.BANKING_DETAILS) || str(vendor?.BANKING_DETAILS);
    bank = { kind: 'text', lines: text ? [text] : [] };
  }

  const vendorNameFor = async (code) => str((await getVendorRow(pool, code))?.NAME);
  const pendingEarlier = [];
  for (const s of before.filter((r) => Number(r.STATUS) === 1)) {
    pendingEarlier.push({
      vendorName: await vendorNameFor(s.VENDOR),
      paymentNo: str(s.PAYMENT_NO),
      reqToPay: str(s.REQ_TO_PAY),
    });
  }

  const voyageNo = str(estimate?.VOYAGE_NO);
  return {
    reqId: String(row.REQ_ID),
    costType: str(row.NAME),
    costDesc: str(row.COST_DESC),
    accountType: str(row.ACCOUNT_TYPE),
    paymentNo: str(row.PAYMENT_NO),
    cpDate: blankDate(row.CP_DATE),
    date: row.DATE,
    invoiceDate: row.INVOICE_DATE,
    nomId: str(compare?.MESSAGE),
    vesselName: str(estimate?.VESSEL_NAME),
    vendorName: str(vendor?.NAME),
    remarks: str(row.REMARKS),
    voyageNo,
    invoiceAmt: row.INVOICE_AMT,
    exchangeRate: row.EXCHANGE_RATE,
    exchangeDate: row.EXCHANGE_DATE,
    exchangeCurrency: str(row.EXCHANGE_CURRENCY),
    balOutstandings: str(row.BAL_OUTSTANDINGS),
    reqToPay: row.REQ_TO_PAY,
    paidBefore: before.map((s) => s.REQ_TO_PAY),
    adjAdd: adjs.filter((a) => a.IDENTIFY === 'ADD').map((a) => ({ description: `${str(a.VESSEL_NAME)}-${str(a.DESCRIPTION)}`, amount: str(a.AMOUNT) })),
    adjSub: adjs.filter((a) => a.IDENTIFY === 'SUB').map((a) => ({ description: `${str(a.VESSEL_NAME)}-${str(a.DESCRIPTION)}`, amount: str(a.AMOUNT) })),
    add: slaves.filter((s) => s.IDENTIFY === 'ADD').map((s) => ({ description: str(s.DESCRIPTION), amount: str(s.AMOUNT) })),
    sub: slaves.filter((s) => s.IDENTIFY === 'SUB').map((s) => ({ description: str(s.DESCRIPTION), amount: str(s.AMOUNT) })),
    bank,
    pendingEarlier,
    company: {
      footer: str(owner?.FOOTER_DETAILS),
      phone: str(owner?.PHONE),
      email: str(owner?.EMAILID),
    },
  };
}
