import { appContext, isMgmtUser } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';
import { dbLogRecentWork } from './userAlertsDb.js';
import {
  CURRENCIES,
  INV_TYPES,
  PAYMENT_STATUS,
  PAYMENT_TYPES,
  PAYMENT_TYPE_LABELS,
  PAYMENT_ADVICE_STORE as STORE,
} from './tcPaymentAdviceStore.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;
const APPROVAL = STORE.approval;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function str(value) {
  if (value == null) return '';
  return String(value).trim();
}

export function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

export function money2(value) {
  return Number(parseAmount(value).toFixed(2));
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function localYmd(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** dd-mm-yyyy (or yyyy-mm-dd) to yyyy-mm-dd. Blank becomes Legacy's 1970-01-01 (date('Y-m-d', strtotime(''))). */
export function parseDmyToSqlDate(value) {
  const raw = str(value);
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return '1970-01-01';
}

function blankDate(value) {
  return formatDateDMY(value) || '';
}

/** d-m-Y H:i as Legacy prints the slave8 delivery dates. */
function dmyHm(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 1971) return '';
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** d-M-Y, the saved list's Statement Date format. */
function dMonY(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 1971) return '';
  return `${pad(date.getDate())}-${MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}

function dateTimeText(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 1971) return '';
  return `${localYmd(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function parseList(value) {
  if (Array.isArray(value)) return value.map(str).filter(Boolean);
  const text = str(value);
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(str).filter(Boolean);
    } catch { /* fall through to comma split */ }
  }
  return text.split(',').map((item) => item.trim()).filter(Boolean);
}

function parseRows(value) {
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

/** Legacy shows the Account Ledger only when the short description contains test/Test/TEST (P:966). */
export function showsAccountLedger(desc) {
  return /test/i.test(String(desc || ''));
}

/**
 * Slave1 line rows. Legacy writes a line only when its amount is above zero (F:35415-35440)
 * yet saves the screen total, which counts negative lines. The port keeps every non-zero line,
 * so the saved lines add up to the saved Final Amount.
 */
export function normalizeLineRows(rows) {
  return parseRows(rows)
    .map((row) => ({
      orcId: str(row.orcId ?? row.ORC_ID),
      description: str(row.description ?? row.DESCRIPTION),
      amount: parseAmount(row.amount ?? row.AMOUNT),
    }))
    .filter((row) => row.amount !== 0);
}

/**
 * Adjustment rows. Legacy saves the blank default row of every section (F:35444-35470);
 * the port drops rows with no content at all.
 */
export function normalizeAdjRows(rows) {
  return parseRows(rows)
    .map((row) => ({
      orcId: str(row.orcId ?? row.ORC_ID),
      fixtureNo: str(row.fixtureNo ?? row.FIXTURE_NO),
      vessel: str(row.vessel ?? row.VESSEL),
      description: str(row.description ?? row.DESCRIPTION),
      amount: parseAmount(row.amount ?? row.AMOUNT),
    }))
    .filter((row) => row.orcId || row.fixtureNo || row.vessel || row.description || row.amount);
}

/**
 * getAmtForPayment (P:525-595), on the server.
 * Balance = invoiced - sum(paid); Final = Balance + Other Add + Add Adj - Less Adj - Other Less.
 * Each section sum is rounded to 2 decimals before it is added, as Legacy's .toFixed(2) (P:567-571).
 */
export function computeTotals({ invoicedAmt, paidTotal = 0, addRows = [], subRows = [], adjAddRows = [], adjSubRows = [] }) {
  const sum = (rows) => money2(rows.reduce((total, row) => total + parseAmount(row.amount), 0));
  const balance = parseAmount(invoicedAmt) - parseAmount(paidTotal);
  const final = balance + sum(addRows) + sum(adjAddRows) - sum(adjSubRows) - sum(subRows);
  return {
    invoiced: money2(invoicedAmt),
    paid: money2(paidTotal),
    balance: money2(balance),
    final: money2(final),
  };
}

/** Which statuses a user may post, following the button table at P:1594-1635. */
export function allowedSaveStatuses({ creator, approver1, approver2, hasApp1, hasApp2, draftStatus }) {
  const hasDraft = draftStatus != null && Number.isFinite(Number(draftStatus));
  const status = hasDraft ? Number(draftStatus) : null;
  if (creator && (!hasDraft || status === 0 || status === 2)) {
    return new Set([0, hasApp1 ? 1 : (hasApp2 ? 4 : 5)]);
  }
  if ((status === 1 || status === 4) && approver1) {
    return new Set([2, hasApp2 ? 3 : 5]);
  }
  if (status === 3 && approver2) {
    return new Set([hasApp1 ? 4 : 2, 5]);
  }
  return new Set();
}

export function paymentTypeLabel(type) {
  return PAYMENT_TYPE_LABELS[type] || str(type);
}

// ---------------------------------------------------------------------------
// approvals and alerts (same statements as Legacy getUserAuthority, getUsersWithAuthority,
// inactiveUserAlerts, saveUserAlerts)
// ---------------------------------------------------------------------------

async function getUserAuthority(db, userId, col) {
  if (!userId || !col) return false;
  const [[row]] = await db.query(
    `SELECT ${col} AS flag FROM approval_matrix WHERE MCOMPANYID = ? AND LOGINID = ? LIMIT 1`,
    [COMPANY_ID, userId],
  ).catch(() => [[null]]);
  return Number(row?.flag) === 1;
}

async function getUsersWithAuthority(db, col) {
  const [rows] = await db.query(
    `SELECT am.LOGINID AS id
     FROM approval_matrix am
     INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${col} = 1 AND l.STATUS = 1`,
    [COMPANY_ID],
  ).catch(() => [[]]);
  return (rows || []).map((row) => String(row.id));
}

async function getApprovalContext(db, userId) {
  const [creator, approver1, approver2, app1Users, app2Users] = await Promise.all([
    getUserAuthority(db, userId, APPROVAL.creator),
    getUserAuthority(db, userId, APPROVAL.app1),
    getUserAuthority(db, userId, APPROVAL.app2),
    getUsersWithAuthority(db, APPROVAL.app1),
    getUsersWithAuthority(db, APPROVAL.app2),
  ]);
  const hasApp1 = app1Users.length > 0;
  const hasApp2 = app2Users.length > 0;
  return {
    creator,
    approver1,
    approver2,
    hasApp1,
    hasApp2,
    sendForApprovalStatus: hasApp1 ? 1 : (hasApp2 ? 4 : 5),
  };
}

/** Paid entry is gated by login.PAY_ACCESS or a management user (O:26489). */
async function getPayAccess(db, userId) {
  if (!userId) return false;
  const [[row]] = await db.query(
    `SELECT PAY_ACCESS FROM login WHERE LOGINID = ? LIMIT 1`,
    [userId],
  ).catch(() => [[null]]);
  return String(row?.PAY_ACCESS ?? '') === '1';
}

async function inactiveUserAlerts(db, identifyId) {
  if (!identifyId) return;
  await db.query(
    `UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFY = ? AND IDENTIFYID = ?`,
    [STORE.alertIdentify, identifyId],
  ).catch(() => undefined);
}

async function saveUserAlert(db, { sentBy, sentTo, redirectTo, comments, identifyId }) {
  if (!sentTo || !identifyId) return;
  await db.query(
    `INSERT INTO alert_master
       (ADDEDBY, ADDONDATE, SENDTO, REDIRECTTO, SHOW_STATUS, IDENTIFY, COMMENTS, IDENTIFYID, MCOMPANYID)
     VALUES (?, NOW(), ?, ?, 1, ?, ?, ?, ?)`,
    [sentBy || appContext.userId, sentTo, redirectTo || '', STORE.alertIdentify, comments || '', identifyId, COMPANY_ID],
  ).catch(() => undefined);
}

async function contactPerson(db, loginId) {
  if (!loginId) return '';
  const [[row]] = await db.query(
    `SELECT CONTACT_PERSON FROM login WHERE LOGINID = ? LIMIT 1`,
    [loginId],
  ).catch(() => [[null]]);
  return str(row?.CONTACT_PERSON);
}

/** F:35586-35660. Runs after the save commits, as in Legacy. */
async function firePaymentAdviceAlerts(db, {
  paymentId, status, invType, vesselName, poNo, userId, creatorLoginId, approvers, redirectTo,
}) {
  await inactiveUserAlerts(db, paymentId);
  if (!paymentId || !(Number(status) >= 1)) return;

  const userName = (await contactPerson(db, userId)) || 'User';
  const label = `${invType} (${vesselName || ''} - ${poNo || ''})`;
  let recipients = [];
  let comments = '';

  if (status === 1) {
    recipients = approvers.length ? approvers : await getUsersWithAuthority(db, APPROVAL.app2);
    comments = `${userName} sent ${label} for Level 1 Approval`;
  } else if (status === 2) {
    recipients = creatorLoginId ? [String(creatorLoginId)] : [];
    comments = `${userName} sent ${label} for Review`;
  } else if (status === 4) {
    recipients = approvers;
    comments = `${userName} sent ${label} for Review`;
  } else if (status === 3) {
    recipients = await getUsersWithAuthority(db, APPROVAL.app2);
    comments = `${userName} sent ${label} for Level 2 Approval`;
  } else if (status === 5) {
    recipients = await getUsersWithAuthority(db, APPROVAL.acc);
    comments = `${userName} Approved ${label}`;
  }

  for (const sentTo of recipients) {
    await saveUserAlert(db, { sentBy: userId, sentTo, redirectTo, comments, identifyId: paymentId });
  }
}

// ---------------------------------------------------------------------------
// trip and nomination context (P:48-49, 854, 1050)
// ---------------------------------------------------------------------------

async function loadTripContext(db, comId, randomId) {
  const [[master]] = await db.query(
    `SELECT m.TCOUTID, m.TC_NO, m.VESSEL_IMO_ID, m.CP_DATE1, m.DEL_RANGE_PORT, m.RE_DEL_RANGE,
            vim.VESSEL_NAME
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  ).catch(() => [[null]]);

  let slave1 = null;
  let slave8 = null;
  if (master?.TCOUTID && randomId !== '') {
    [[slave1]] = await db.query(
      `SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? AND RANDOMID = ? LIMIT 1`,
      [master.TCOUTID, randomId],
    ).catch(() => [[null]]);
    if (slave1?.TC_SLAVE1ID) {
      [[slave8]] = await db.query(
        `SELECT DEL_DATE, RE_DEL_DATE FROM chartering_estimate_tc_slave8 WHERE TC_SLAVE1ID = ? LIMIT 1`,
        [slave1.TC_SLAVE1ID],
      ).catch(() => [[null]]);
    }
  }

  return {
    found: Boolean(master?.TCOUTID),
    tcOutId: master?.TCOUTID || null,
    tcNo: str(master?.TC_NO),
    vesselImoId: master?.VESSEL_IMO_ID || null,
    vesselName: str(master?.VESSEL_NAME),
    cpDate: blankDate(master?.CP_DATE1),
    delPort: str(master?.DEL_RANGE_PORT),
    reDelPort: str(master?.RE_DEL_RANGE),
    // Owner side Broker advices carry the slave2 randomid, so no slave1 row matches (Legacy shows 1970 there).
    hasTrip: Boolean(slave1),
    ownerVendorCode: str(slave1?.TC_FINAL_HIERAGE_VENDOR),
    delDate: dmyHm(slave8?.DEL_DATE),
    reDelDate: dmyHm(slave8?.RE_DEL_DATE),
  };
}

async function loadVendor(db, code) {
  if (!code) return null;
  const [[row]] = await db.query(
    `SELECT VENDORID, CODE, NAME, STREET_1, STREET_2, CITY, COUNTRY, CITY_POSTAL_CODE, PHONE, FAX, EMAILID,
            FOOTER_DETAILS, BANKING_DETAILS
     FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [code],
  ).catch(() => [[null]]);
  return row || null;
}

function vendorAddressLines(vendor) {
  if (!vendor) return [];
  const lines = [str(vendor.NAME), str(vendor.STREET_1), str(vendor.STREET_2)];
  lines.push([str(vendor.CITY), str(vendor.COUNTRY), str(vendor.CITY_POSTAL_CODE)].filter(Boolean).join(' '));
  return lines.filter(Boolean);
}

// ---------------------------------------------------------------------------
// rows of this advice key (draft, paid rows, saved list)
// ---------------------------------------------------------------------------

function keyParams(key) {
  return [
    key.comId, MODULE_ID, COMPANY_ID, key.randomId, key.vendor, key.invType, key.desc,
  ];
}

const KEY_WHERE = `COMID = ? AND MODULEID = ? AND MCOMPANYID = ? AND RANDOMID = ?
       AND VENDOR = ? AND INV_IDENTITY = ? AND SHORT_DESC = ?`;

/** Run `build(withDescId)` with the DESCID predicate and, when it finds nothing, again without it (P:861-871). */
async function withDescIdRetry(db, key, sqlTail, build) {
  const first = await build(
    `SELECT m.*, (SELECT CONTACT_PERSON FROM login WHERE login.LOGINID = m.L_UPDATED_BY) AS LUPNAME
     FROM ${STORE.master} m WHERE ${KEY_WHERE} AND DESCID = ? ${sqlTail}`,
    [...keyParams(key), key.descId],
  );
  if (first.length) return first;
  return build(
    `SELECT m.*, (SELECT CONTACT_PERSON FROM login WHERE login.LOGINID = m.L_UPDATED_BY) AS LUPNAME
     FROM ${STORE.master} m WHERE ${KEY_WHERE} ${sqlTail}`,
    keyParams(key),
  );
}

async function findDraft(db, key) {
  const rows = await withDescIdRetry(db, key, 'AND STATUS < 5 ORDER BY PAYMENTID', async (sql, params) => {
    const [result] = await db.query(sql, params).catch(() => [[]]);
    return result || [];
  });
  return rows[0] || null;
}

async function findPaidRows(db, key) {
  return withDescIdRetry(db, key, 'AND P_AMT IS NOT NULL ORDER BY PAYMENTID', async (sql, params) => {
    const [result] = await db.query(sql, params).catch(() => [[]]);
    return result || [];
  });
}

async function findSavedRows(db, key) {
  return withDescIdRetry(db, key, 'AND STATUS = 5 ORDER BY PAYMENTID', async (sql, params) => {
    const [result] = await db.query(sql, params).catch(() => [[]]);
    return result || [];
  });
}

async function loadChildRows(db, paymentId) {
  const empty = { addRows: [], subRows: [], adjAddRows: [], adjSubRows: [] };
  if (!paymentId) return empty;
  const [lines] = await db.query(
    `SELECT ORC_ID, DESCRIPTION, AMOUNT, IDENTIFY FROM ${STORE.lines} WHERE ${STORE.linesFk} = ? ORDER BY INVOICE_SLAVE1ID`,
    [paymentId],
  ).catch(() => [[]]);
  const [adj] = await db.query(
    `SELECT ORC_ID, FIXTURE_NO, VESSEL, DESCRIPTION, AMOUNT, IDENTIFY FROM ${STORE.adj} WHERE ${STORE.adjFk} = ? ORDER BY INVOICE_SLAVE1ID`,
    [paymentId],
  ).catch(() => [[]]);
  const isSub = (row) => String(row.IDENTIFY).toUpperCase() === 'SUB';
  const mapLine = (row) => ({ orcId: str(row.ORC_ID), description: str(row.DESCRIPTION), amount: money2(row.AMOUNT) });
  const mapAdj = (row) => ({
    orcId: str(row.ORC_ID),
    fixtureNo: str(row.FIXTURE_NO),
    vessel: str(row.VESSEL),
    description: str(row.DESCRIPTION),
    amount: money2(row.AMOUNT),
  });
  return {
    addRows: (lines || []).filter((row) => !isSub(row)).map(mapLine),
    subRows: (lines || []).filter(isSub).map(mapLine),
    adjAddRows: (adj || []).filter((row) => !isSub(row)).map(mapAdj),
    adjSubRows: (adj || []).filter(isSub).map(mapAdj),
  };
}

function mapMaster(row, children) {
  return {
    paymentId: String(row.PAYMENTID),
    status: Number(row.STATUS) || 0,
    paymentType: str(row.INVOICE_TYPE),
    poNo: str(row.INVOICE_NO),
    poDate: blankDate(row.INVOICE_DATE),
    incomInvoiceNo: str(row.INCOM_INVOICE_NO),
    incomInvoiceDate: blankDate(row.INCOM_INVOICE_DATE),
    invoicedAmt: str(row.INVOICED_AMT),
    exchangeRate: row.EXCHANGE_RATE == null ? '' : String(Number(row.EXCHANGE_RATE)),
    exchangeCurrency: str(row.EXCHANGE_CURRENCY),
    paymentTerms: str(row.PAYMENT_TERMS),
    description: str(row.DESCRIPTION),
    shipOwner: str(row.SHIP_OWNER),
    atten: str(row.ATTEN),
    accountLedger: str(row.ACC_L_CODE),
    vendorBankId: row.VENDOR_SLAVEID ? String(row.VENDOR_SLAVEID) : '',
    companyBankId: row.BANKINGID ? String(row.BANKINGID) : '',
    paymentStatus: str(row.PAYMENT_STATUS),
    selApprovers: parseList(row.APPROVERS),
    creator: str(row.CREATOR),
    upload: str(row.UPLOAD),
    uploadName: str(row.UPLOAD_NAME),
    finalAmount: money2(row.FINAL_AMOUNT),
    lastUpdatedBy: str(row.LUPNAME),
    lastUpdatedAt: dateTimeText(row.L_UP_TIME),
    ...children,
  };
}

// ---------------------------------------------------------------------------
// option lists
// ---------------------------------------------------------------------------

async function loadOptions(db, { vendor, desc }) {
  const [shipOwners] = await db.query(
    `SELECT CODE AS id, CONCAT(NAME, ' ( ', CODE, ' )') AS name
     FROM vendor_master
     WHERE STATUS = 1 AND VENDOR_TYPEID IN (11) AND MCOMPANYID = ?
     ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => [[]]);

  const [companyBanking] = await db.query(
    `SELECT BD_ID AS id, CONCAT(NAME, ' - ', BANK) AS name
     FROM banking_details WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => [[]]);

  const [vendorBanking] = await db.query(
    `SELECT s.RANDOMID AS id, CONCAT(s.NAME, ' - ', s.ACCOUNTNO, ' - ', s.IBAN_NO) AS name
     FROM vendor_master_slave s
     INNER JOIN vendor_master v ON v.VENDORID = s.VENDORID
     WHERE v.CODE = ?
     ORDER BY s.SLAVEID`,
    [vendor],
  ).catch(() => [[]]);

  const [accountLedgers] = showsAccountLedger(desc)
    ? await db.query(
      `SELECT CODE AS id, CONCAT(NAME_OF_LEDGER, ' (', CODE, ')') AS name
       FROM account_ledger WHERE STATUS = 1 ORDER BY NAME_OF_LEDGER`,
    ).catch(() => [[]])
    : [[]];

  const [orcOptions] = await db.query(
    `SELECT LASER_CODE AS id, NAME AS name
     FROM owner_related_cost_master WHERE STATUS = 1 ORDER BY NAME`,
  ).catch(() => [[]]);

  const [tcFixtures] = await db.query(
    `SELECT m.TC_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL AND m.TC_NO IS NOT NULL AND TRIM(m.TC_NO) != ''
     ORDER BY m.TCOUTID DESC`,
  ).catch(() => [[]]);
  const [vcFixtures] = await db.query(
    `SELECT m.VOYAGE_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL AND m.VOYAGE_NO IS NOT NULL AND TRIM(m.VOYAGE_NO) != ''
     ORDER BY m.FCAID DESC`,
  ).catch(() => [[]]);

  const seen = new Set();
  const fixtures = [];
  const vessels = new Map();
  for (const row of [...(tcFixtures || []), ...(vcFixtures || [])]) {
    const fixtureNo = str(row.fixtureNo);
    if (!fixtureNo || seen.has(fixtureNo)) continue;
    seen.add(fixtureNo);
    const vesselId = str(row.vesselId);
    const vesselName = str(row.vesselName);
    fixtures.push({ id: fixtureNo, name: fixtureNo, vesselId, vesselName });
    if (vesselId && !vessels.has(vesselId)) vessels.set(vesselId, { id: vesselId, name: vesselName || vesselId });
  }

  const [approvers] = await db.query(
    `SELECT l.LOGINID AS id, l.CONTACT_PERSON AS name
     FROM approval_matrix am
     INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${APPROVAL.app1} = 1 AND l.STATUS = 1
     ORDER BY l.CONTACT_PERSON`,
    [COMPANY_ID],
  ).catch(() => [[]]);

  const idName = (rows) => (rows || []).map((row) => ({ id: String(row.id), name: str(row.name) }));
  return {
    shipOwners: idName(shipOwners),
    companyBanking: idName(companyBanking),
    vendorBanking: idName(vendorBanking),
    accountLedgers: idName(accountLedgers),
    orcOptions: idName(orcOptions),
    fixtures,
    vessels: [...vessels.values()].sort((a, b) => a.name.localeCompare(b.name)),
    approvers: idName(approvers).map((row) => ({ id: row.id, name: row.name || row.id })),
  };
}

// ---------------------------------------------------------------------------
// form
// ---------------------------------------------------------------------------

function normalizeKey(params) {
  return {
    comId: str(params.comId),
    randomId: str(params.randomId),
    vendor: str(params.vendorId ?? params.vendor),
    invType: str(params.invType).replace(/'/g, ''),
    desc: str(params.desc),
    descId: str(params.descId),
  };
}

function assertKey(key) {
  if (!key.comId) throw httpError(400, 'COMID is required.');
  if (!key.vendor) throw httpError(400, 'Vendor is required.');
  if (!INV_TYPES.includes(key.invType)) throw httpError(400, `Unknown payment type "${key.invType}".`);
}

function mapPaidRow(row) {
  return {
    paymentId: String(row.PAYMENTID),
    incomInvoiceNo: str(row.INCOM_INVOICE_NO),
    pAmt: money2(row.P_AMT),
  };
}

function mapSavedPayment(row, { canEditPaid }) {
  const hold = str(row.PAYMENT_STATUS) === PAYMENT_STATUS.hold;
  const currency = str(row.EXCHANGE_CURRENCY);
  const today = new Date();
  return {
    paymentId: String(row.PAYMENTID),
    statementDate: dMonY(row.INVOICE_DATE),
    statementNo: '',
    type: paymentTypeLabel(row.INVOICE_TYPE),
    paymentNo: `${str(row.INVOICE_NO)}${hold ? ' (Accrual)' : ''}`,
    amount: money2(row.FINAL_AMOUNT),
    paymentStatus: str(row.PAYMENT_STATUS),
    upload: str(row.UPLOAD),
    uploadName: str(row.UPLOAD_NAME),
    lastUpdatedBy: str(row.LUPNAME),
    lastUpdatedAt: dateTimeText(row.L_UP_TIME),
    pAmt: row.P_AMT == null ? null : money2(row.P_AMT),
    // Payment Actioned modal (O:26489): hold rows have no paid entry.
    paid: {
      hold,
      canEdit: !hold && canEditPaid,
      amountToPay: money2(row.FINAL_AMOUNT),
      date: blankDate(row.P_DATE) || `${pad(today.getDate())}-${pad(today.getMonth() + 1)}-${today.getFullYear()}`,
      remarks: str(row.P_REMARKS),
      amount: row.P_AMT == null ? '' : String(money2(row.P_AMT)),
      showAmountEx: currency !== 'USD' && currency !== '',
      currency,
      amountEx: row.P_AMT_EX == null ? '' : String(row.P_AMT_EX),
      attachments: str(row.ATTACHMENTS),
      attachmentsName: str(row.ATTACHMENTS_NAME),
    },
  };
}

export async function dbGetTcPaymentAdviceForm(params = {}) {
  const db = getPool();
  const key = normalizeKey(params);
  assertKey(key);
  const userId = params.userId ?? appContext.userId;
  const mgmtUser = params.mgmtUser ?? isMgmtUser();

  const trip = await loadTripContext(db, key.comId, key.randomId);
  if (!trip.found) throw httpError(404, 'TC estimate not found for this nomination.');

  const vendor = await loadVendor(db, key.vendor);
  const options = await loadOptions(db, key);
  const approval = await getApprovalContext(db, userId);
  const payAccess = await getPayAccess(db, userId);

  const draftRow = await findDraft(db, key);
  const current = draftRow ? mapMaster(draftRow, await loadChildRows(db, draftRow.PAYMENTID)) : null;
  const paidRows = (await findPaidRows(db, key)).map(mapPaidRow);
  const saved = await findSavedRows(db, key);

  const [requestRows] = await db.query(
    `SELECT a.*, b.SOA_NO
     FROM request_mastertc a
     LEFT JOIN combined_soa_payable_master_tc b ON b.SOAID = a.SOAID
     WHERE a.COMID = ? AND a.MODULEID = ? AND a.MCOMPANYID = ? AND a.VENDOR = ? AND a.STATUS = 5
     ORDER BY a.REQ_ID`,
    [key.comId, MODULE_ID, COMPANY_ID, key.vendor],
  ).catch(() => [[]]);

  const canEditPaid = Boolean(mgmtUser || payAccess);
  return {
    comId: key.comId,
    page: str(params.page) || '1',
    randomId: key.randomId,
    vendorId: key.vendor,
    vendorName: str(vendor?.NAME),
    vendorAddress: vendorAddressLines(vendor),
    invType: key.invType,
    heading: key.invType.toUpperCase(),
    desc: key.desc,
    descId: key.descId,
    tcNo: trip.tcNo,
    vesselName: trip.vesselName,
    cpDate: trip.cpDate,
    delPort: trip.delPort,
    reDelPort: trip.reDelPort,
    delDate: trip.delDate,
    reDelDate: trip.reDelDate,
    hasTrip: trip.hasTrip,
    showAccountLedger: showsAccountLedger(key.desc),
    paymentTypes: PAYMENT_TYPES,
    currencies: CURRENCIES,
    ...options,
    auth: {
      ...approval,
      isMgmtUser: Boolean(mgmtUser),
      payAccess,
      canEditPaid,
    },
    current,
    paidRows,
    savedPayments: saved.map((row) => mapSavedPayment(row, { canEditPaid })),
    requestRows: (requestRows || []).map((row) => ({
      reqId: String(row.REQ_ID),
      date: dMonY(row.DATE),
      paymentNo: str(row.PAYMENT_NO),
      type: 'Final',
      soaNo: str(row.SOA_NO),
      amount: money2(row.TTL_OUTSTANDINGS),
      netAmt: money2(row.NET_AMT),
      pAmt: row.P_AMT == null ? null : money2(row.P_AMT),
      pDate: blankDate(row.P_DATE),
      pRemarks: str(row.P_REMARKS),
      attachments: str(row.ATTACHMENTS),
      attachmentsName: str(row.ATTACHMENTS_NAME),
      upload: str(row.UPLOAD),
      uploadName: str(row.UPLOAD_NAME),
      hold: str(row.PAYMENT_STATUS) === 'payment_hold',
    })),
  };
}

// ---------------------------------------------------------------------------
// save (F:35331-35666)
// ---------------------------------------------------------------------------

function legacyRedirect(payload, key) {
  const q = (value) => encodeURIComponent(value ?? '');
  return `./payment_otherstc.php?comid=${q(key.comId)}&page=${q(str(payload.page) || '1')}&randomid=${q(key.randomId)}`
    + `&vendor=${q(key.vendor)}&amount=${q(str(payload.amount))}&desc=${q(key.desc)}&invtype=${q(key.invType)}&descId=${q(key.descId)}`;
}

function validateSavePayload(p, key, status) {
  if (key.randomId === '') throw httpError(400, 'randomid is required.');
  if (!str(p.shipOwner)) throw httpError(400, 'Please select Payment Made By.');
  if (!str(p.paymentType)) throw httpError(400, 'Please select Payment Type.');
  if (!str(p.atten)) throw httpError(400, 'Please enter Attn.');
  if (!str(p.poNo)) throw httpError(400, 'Please enter PO No.');
  if (!str(p.poDate)) throw httpError(400, 'Please enter PO Date.');
  if (!str(p.incomInvoiceNo)) throw httpError(400, 'Please enter Incoming Invoice No.');
  if (!str(p.invoicedAmt)) throw httpError(400, 'Please enter Invoiced Amount.');
  if (!(parseAmount(p.exchangeRate) > 0)) throw httpError(400, 'Please enter an Exchange Rate above zero.');
  if (!str(p.paymentTerms)) throw httpError(400, 'Please enter Payment Terms.');
  if (!str(p.paymentStatus)) throw httpError(400, 'Please select Payment Hold or Payment Payable.');
  if (![PAYMENT_STATUS.hold, PAYMENT_STATUS.payable].includes(str(p.paymentStatus))) {
    throw httpError(400, 'Invalid payment status.');
  }
  if (showsAccountLedger(key.desc) && !str(p.accountLedger)) throw httpError(400, 'Please select Account Ledger.');
  if (status === 1 && !parseList(p.selApprovers).length) {
    throw httpError(400, 'Please select Level 1 Approvers first.');
  }
}

async function insertChildRows(db, paymentId, { addRows, subRows, adjAddRows, adjSubRows }) {
  for (const [rows, identify] of [[addRows, 'ADD'], [subRows, 'SUB']]) {
    for (const row of rows) {
      await db.query(
        `INSERT INTO ${STORE.lines} (${STORE.linesFk}, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID) VALUES (?, ?, ?, ?, ?)`,
        [paymentId, row.description, row.amount, identify, row.orcId],
      );
    }
  }
  for (const [rows, identify] of [[adjAddRows, 'ADD'], [adjSubRows, 'SUB']]) {
    for (const row of rows) {
      await db.query(
        `INSERT INTO ${STORE.adj} (${STORE.adjFk}, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, row.description, row.amount, identify, row.orcId, row.fixtureNo, row.vessel],
      );
    }
  }
}

/**
 * Save on a connection (or any object with query/beginTransaction/commit/rollback).
 * Master and children commit together; alerts follow after the commit, as in Legacy.
 */
export async function saveTcPaymentAdviceOn(db, payload = {}, { userId = appContext.userId } = {}) {
  const key = normalizeKey(payload);
  assertKey(key);
  const status = Number(payload.status ?? 0);
  if (!Number.isInteger(status) || status < 0 || status > 5) throw httpError(400, 'Invalid status.');
  validateSavePayload(payload, key, status);

  const trip = await loadTripContext(db, key.comId, key.randomId);
  if (!trip.found) throw httpError(404, 'TC estimate not found for this nomination.');

  let existing = null;
  const requestedId = str(payload.paymentId);
  if (requestedId) {
    [[existing]] = await db.query(
      `SELECT * FROM ${STORE.master} WHERE ${STORE.id} = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
      [requestedId, key.comId, MODULE_ID, COMPANY_ID],
    );
    if (!existing) throw httpError(404, 'Payment advice not found.');
    if (Number(existing.STATUS) >= 5) throw httpError(409, 'This payment advice is already approved. Reopen it to edit.');
  } else {
    existing = await findDraft(db, key);
  }

  const approval = await getApprovalContext(db, userId);
  const allowed = allowedSaveStatuses({ ...approval, draftStatus: existing ? existing.STATUS : null });
  if (!allowed.has(status)) {
    throw httpError(403, 'You are not allowed to save this payment advice with that action.');
  }

  const vendor = await loadVendor(db, trip.ownerVendorCode);
  const bankingDetails = str(vendor?.BANKING_DETAILS);

  const addRows = normalizeLineRows(payload.addRows);
  const subRows = normalizeLineRows(payload.subRows);
  const adjAddRows = normalizeAdjRows(payload.adjAddRows);
  const adjSubRows = normalizeAdjRows(payload.adjSubRows);

  const paidRows = await findPaidRows(db, key);
  const paidTotal = paidRows.reduce((sum, row) => sum + parseAmount(row.P_AMT), 0);
  const totals = computeTotals({ invoicedAmt: payload.invoicedAmt, paidTotal, addRows, subRows, adjAddRows, adjSubRows });

  const posted = parseList(payload.selApprovers);
  const approvers = existing && !(status === 0 || status === 1)
    ? parseList(existing.APPROVERS)
    : posted;

  const row = {
    paymentType: str(payload.paymentType),
    poNo: str(payload.poNo),
    poDate: parseDmyToSqlDate(payload.poDate),
    // Validated without grouping commas, so store that number (EXCHANGE_RATE is DECIMAL; '1,000' fails strict mode).
    exchangeRate: String(parseAmount(payload.exchangeRate)),
    exchangeCurrency: str(payload.exchangeCurrency),
    paymentTerms: str(payload.paymentTerms),
    description: str(payload.description),
    incomInvoiceNo: str(payload.incomInvoiceNo),
    incomInvoiceDate: parseDmyToSqlDate(payload.incomInvoiceDate),
    amount: totals.invoiced,
    finalAmount: totals.final,
    shipOwner: str(payload.shipOwner),
    atten: str(payload.atten),
    invoicedAmt: str(payload.invoicedAmt),
    upload: str(payload.upload),
    uploadName: str(payload.uploadName),
    vendorSlaveId: str(payload.vendorBankId) || null,
    // Legacy: selBankingID1 is saved only when the final amount is negative (F:35358).
    bankingId: totals.final < 0 ? (Number.parseInt(payload.companyBankId, 10) || 0) : 0,
    paymentStatus: str(payload.paymentStatus),
    accLCode: showsAccountLedger(key.desc) ? str(payload.accountLedger) : '',
  };

  await db.beginTransaction();
  let paymentId;
  let creatorLoginId = userId;
  try {
    if (!existing) {
      const [result] = await db.query(
        `INSERT INTO ${STORE.master}
           (MODULEID, MCOMPANYID, COMID, INVOICE_TYPE, INVOICE_NO, INVOICE_DATE, EXCHANGE_RATE, EXCHANGE_CURRENCY,
            PAYMENT_TERMS, DESCRIPTION, INCOM_INVOICE_NO, AMOUNT, FINAL_AMOUNT, STATUS, SHIP_OWNER, ATTEN, RANDOMID,
            INCOM_INVOICE_DATE, VENDOR, INV_IDENTITY, SHORT_DESC, INVOICED_AMT, APPROVERS, CREATOR, UPLOAD, UPLOAD_NAME,
            BANKING_DETAILS, VENDOR_SLAVEID, PAYMENT_STATUS, ACC_L_CODE, DESCID, L_UPDATED_BY, L_UP_TIME, BANKINGID)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          MODULE_ID, COMPANY_ID, key.comId, row.paymentType, row.poNo, row.poDate, row.exchangeRate, row.exchangeCurrency,
          row.paymentTerms, row.description, row.incomInvoiceNo, row.amount, row.finalAmount, status, row.shipOwner, row.atten,
          key.randomId, row.incomInvoiceDate, key.vendor, key.invType, key.desc, row.invoicedAmt, approvers.join(','), userId,
          row.upload, row.uploadName, bankingDetails, row.vendorSlaveId, row.paymentStatus, row.accLCode, key.descId, userId,
          row.bankingId,
        ],
      );
      paymentId = result.insertId;
    } else {
      paymentId = existing.PAYMENTID;
      creatorLoginId = existing.CREATOR || userId;
      await db.query(
        `UPDATE ${STORE.master} SET
           INVOICE_TYPE = ?, INVOICE_NO = ?, INVOICE_DATE = ?, EXCHANGE_RATE = ?, EXCHANGE_CURRENCY = ?, PAYMENT_TERMS = ?,
           DESCRIPTION = ?, INCOM_INVOICE_NO = ?, INCOM_INVOICE_DATE = ?, AMOUNT = ?, FINAL_AMOUNT = ?, STATUS = ?,
           SHIP_OWNER = ?, ATTEN = ?, VENDOR = ?, INV_IDENTITY = ?, SHORT_DESC = ?, INVOICED_AMT = ?, APPROVERS = ?,
           UPLOAD = ?, UPLOAD_NAME = ?, BANKING_DETAILS = ?, VENDOR_SLAVEID = ?, PAYMENT_STATUS = ?, ACC_L_CODE = ?,
           DESCID = ?, L_UPDATED_BY = ?, L_UP_TIME = NOW(), BANKINGID = ?
         WHERE ${STORE.id} = ?`,
        [
          row.paymentType, row.poNo, row.poDate, row.exchangeRate, row.exchangeCurrency, row.paymentTerms,
          row.description, row.incomInvoiceNo, row.incomInvoiceDate, row.amount, row.finalAmount, status,
          row.shipOwner, row.atten, key.vendor, key.invType, key.desc, row.invoicedAmt, approvers.join(','),
          row.upload, row.uploadName, bankingDetails, row.vendorSlaveId, row.paymentStatus, row.accLCode,
          key.descId, userId, row.bankingId, paymentId,
        ],
      );
      await db.query(`DELETE FROM ${STORE.lines} WHERE ${STORE.linesFk} = ?`, [paymentId]);
      await db.query(`DELETE FROM ${STORE.adj} WHERE ${STORE.adjFk} = ?`, [paymentId]);
    }

    await insertChildRows(db, paymentId, { addRows, subRows, adjAddRows, adjSubRows });
    // Approval and its accounting sync flag commit together (as Hire Statement does).
    if (status === 5) await db.query(`UPDATE ${STORE.master} SET SYNC_STATUS = 1 WHERE ${STORE.id} = ?`, [paymentId]);
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  }

  const verb = existing ? 'Updated' : 'Created';
  await dbLogRecentWork(userId, `${row.paymentType} TC Other Payment (${row.poNo}) ${verb} Successfully.`, db);

  await firePaymentAdviceAlerts(db, {
    paymentId,
    status,
    invType: key.invType,
    vesselName: trip.vesselName,
    poNo: row.poNo,
    userId,
    creatorLoginId,
    approvers: posted,
    redirectTo: legacyRedirect(payload, key),
  });

  return {
    msg: 0,
    paymentId: String(paymentId),
    status,
    created: !existing,
    totals,
  };
}

export async function dbSaveTcPaymentAdvice(payload = {}, options = {}) {
  const conn = await getPool().getConnection();
  try {
    return await saveTcPaymentAdviceOn(conn, payload, options);
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------------------
// paid entry, reopen, delete (F:35688-35734, P:35-43, F:35668-35686)
// ---------------------------------------------------------------------------

export async function receiveTcPaymentAdvicePaymentOn(db, paymentId, body = {}, { userId = appContext.userId, mgmtUser = false } = {}) {
  const id = str(paymentId);
  if (!id) throw httpError(400, 'Payment advice id is required.');
  if (!(mgmtUser || await getPayAccess(db, userId))) {
    throw httpError(403, 'You do not have access to enter payments.');
  }

  const [[row]] = await db.query(
    `SELECT PAYMENTID, STATUS, PAYMENT_STATUS FROM ${STORE.master}
     WHERE ${STORE.id} = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw httpError(404, 'Payment advice not found.');
  if (Number(row.STATUS) !== 5) throw httpError(409, 'Payment can be entered only on an approved payment advice.');
  if (str(row.PAYMENT_STATUS) === PAYMENT_STATUS.hold) {
    throw httpError(409, 'This advice is on Payment Hold (Accrual); no payment can be entered.');
  }

  const rawAmount = str(body.amount);
  if (!rawAmount || !Number.isFinite(Number(rawAmount.replace(/,/g, '')))) {
    throw httpError(400, 'Amount Paid(USD) is required.');
  }
  if (!str(body.paymentDate)) throw httpError(400, 'Date is required.');
  if (!str(body.remarks)) throw httpError(400, 'Remarks are required.');
  const amountEx = str(body.amountEx);

  await db.beginTransaction();
  try {
    // One payment per advice: the paid fields are overwritten (F:35728).
    await db.query(
      `UPDATE ${STORE.master}
       SET P_REMARKS = ?, P_AMT = ?, P_DATE = ?, ATTACHMENTS = ?, P_AMT_EX = ?, ATTACHMENTS_NAME = ?, ACC_USER = ?
       WHERE ${STORE.id} = ?`,
      [
        str(body.remarks),
        money2(rawAmount),
        parseDmyToSqlDate(body.paymentDate),
        str(body.upload),
        amountEx ? parseAmount(amountEx) : null,
        str(body.uploadName),
        userId,
        id,
      ],
    );
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  }
  await inactiveUserAlerts(db, id);
  return { msg: 3, paymentId: id, amount: money2(rawAmount) };
}

export async function dbReceiveTcPaymentAdvicePayment(paymentId, body, options) {
  const conn = await getPool().getConnection();
  try {
    return await receiveTcPaymentAdvicePaymentOn(conn, paymentId, body, options);
  } finally {
    conn.release();
  }
}

export async function dbReopenTcPaymentAdvice(paymentId) {
  const db = getPool();
  const id = str(paymentId);
  if (!id) throw httpError(400, 'Payment advice id is required.');
  const [result] = await db.query(
    `UPDATE ${STORE.master} SET STATUS = 0, SYNC_STATUS = 0, PAYMENT_STATUS = ''
     WHERE ${STORE.id} = ? AND MODULEID = ? AND MCOMPANYID = ?`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!result.affectedRows) throw httpError(404, 'Payment advice not found.');
  // Legacy filters this update by IDENTIFYID only; the port also filters by IDENTIFY.
  await inactiveUserAlerts(db, id);
  return { msg: 0, paymentId: id };
}

/** Legacy deletes only the master (its slave1 DELETE is invalid SQL and adj/alerts are never touched). */
export async function deleteTcPaymentAdviceOn(db, paymentId) {
  const id = str(paymentId);
  if (!id) throw httpError(400, 'Payment advice id is required.');
  await db.beginTransaction();
  try {
    const [[row]] = await db.query(
      `SELECT ${STORE.id} FROM ${STORE.master} WHERE ${STORE.id} = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
      [id, MODULE_ID, COMPANY_ID],
    );
    if (!row) throw httpError(404, 'Payment advice not found.');
    await db.query(`DELETE FROM ${STORE.lines} WHERE ${STORE.linesFk} = ?`, [id]);
    await db.query(`DELETE FROM ${STORE.adj} WHERE ${STORE.adjFk} = ?`, [id]);
    await db.query(`DELETE FROM alert_master WHERE IDENTIFY = ? AND IDENTIFYID = ?`, [STORE.alertIdentify, id]);
    await db.query(
      `DELETE FROM ${STORE.master} WHERE ${STORE.id} = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [id, MODULE_ID, COMPANY_ID],
    );
    await db.commit();
    return { msg: 2, paymentId: id };
  } catch (error) {
    await db.rollback();
    throw error;
  }
}

export async function dbDeleteTcPaymentAdvice(paymentId) {
  const conn = await getPool().getConnection();
  try {
    return await deleteTcPaymentAdviceOn(conn, paymentId);
  } finally {
    conn.release();
  }
}

// ---------------------------------------------------------------------------
// PDF 79 data (A:13358-13794)
// ---------------------------------------------------------------------------

async function loadBankBlock(db, row) {
  const vendorBank = async () => {
    const [[bank]] = await db.query(
      `SELECT s.* FROM vendor_master_slave s
       INNER JOIN vendor_master v ON v.VENDORID = s.VENDORID
       WHERE s.RANDOMID = ? AND v.CODE = ? LIMIT 1`,
      [row.VENDOR_SLAVEID, row.VENDOR],
    ).catch(() => [[null]]);
    return bank ? [
      ['Beneficiary Name', bank.NAME], ['Beneficiary Address', bank.ADDRESS], ['Beneficiary Account No', bank.ACCOUNTNO],
      ['IBAN No', bank.IBAN_NO], ['IBAN Remarks', bank.IBAN_REMARKS], ['Beneficiary Bank Name', bank.BANK_NAME],
      ['Beneficiary Bank Address', bank.BANK_ADDRESS], ['Beneficiary Bank Swift Code', bank.SWIFT_CODE],
      ['US Corresponding Bank', bank.US_CORRES_BANK],
    ].map(([label, value]) => ({ label, value: str(value) })) : [];
  };
  const companyBank = async () => {
    const [[bank]] = await db.query(
      `SELECT * FROM banking_details WHERE BD_ID = ? LIMIT 1`,
      [row.BANKINGID],
    ).catch(() => [[null]]);
    // Legacy reads ACCOUNTNO/IBAN_REMARKS/US_CORRES_BANK, which banking_details does not have; AC_NO is the account.
    return bank ? [
      ['Beneficiary Name', bank.NAME], ['Beneficiary Address', bank.ADDRESS], ['Beneficiary Account No', bank.AC_NO],
      ['IBAN No', bank.IBAN_NO], ['IBAN Remarks', ''], ['Beneficiary Bank Name', bank.BANK],
      ['Beneficiary Bank Address', bank.B_ADDRESS], ['Beneficiary Bank Swift Code', bank.BANK_SWIFT_CODE],
      ['US Corresponding Bank', ''],
    ].map(([label, value]) => ({ label, value: str(value) })) : [];
  };

  if (row.VENDOR_SLAVEID) {
    return { rows: row.BANKINGID ? await companyBank() : await vendorBank(), text: '' };
  }
  if (!str(row.BANKING_DETAILS)) {
    if (row.BANKINGID) return { rows: await companyBank(), text: '' };
    const vendor = await loadVendor(db, row.VENDOR);
    return { rows: [], text: str(vendor?.BANKING_DETAILS) };
  }
  if (row.BANKINGID) return { rows: await companyBank(), text: '' };
  return { rows: [], text: str(row.BANKING_DETAILS) };
}

export async function dbGetTcPaymentAdviceForPdf(paymentId) {
  const db = getPool();
  const id = str(paymentId);
  if (!id) throw httpError(400, 'Payment advice id is required.');
  const [[row]] = await db.query(
    `SELECT * FROM ${STORE.master} WHERE ${STORE.id} = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!row) throw httpError(404, 'Payment advice not found.');

  const trip = await loadTripContext(db, row.COMID, '');
  const payee = await loadVendor(db, row.VENDOR);
  const owner = await loadVendor(db, row.SHIP_OWNER);
  const [[slaveAddress]] = payee?.VENDORID
    ? await db.query(
      `SELECT ADDRESS FROM vendor_master_slave WHERE VENDORID = ? ORDER BY SLAVEID LIMIT 1`,
      [payee.VENDORID],
    ).catch(() => [[null]])
    : [[null]];

  const paidKey = {
    comId: row.COMID, randomId: str(row.RANDOMID), vendor: str(row.VENDOR), invType: str(row.INV_IDENTITY), desc: str(row.SHORT_DESC),
  };
  // A:13513-13523: same COMID, RANDOMID, VENDOR, INV_IDENTITY, SHORT_DESC; any status, no DESCID.
  const [paidRows] = await db.query(
    `SELECT INCOM_INVOICE_NO, P_AMT FROM ${STORE.master}
     WHERE ${KEY_WHERE} AND P_AMT IS NOT NULL ORDER BY PAYMENTID`,
    keyParams(paidKey),
  ).catch(() => [[]]);

  const children = await loadChildRows(db, row.PAYMENTID);
  const vesselNameOf = async (fixtureVessel) => {
    const code = str(fixtureVessel);
    if (!code) return '';
    const [[vessel]] = await db.query(
      `SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1`,
      [code],
    ).catch(() => [[null]]);
    return str(vessel?.VESSEL_NAME) || code;
  };
  const withVessel = async (rows) => Promise.all(rows.map(async (r) => ({ ...r, vesselName: await vesselNameOf(r.vessel) })));

  const bank = str(row.INVOICE_TYPE) === 'PFHS' ? null : await loadBankBlock(db, row);
  const ownerCity = [str(owner?.CITY), [str(owner?.COUNTRY), str(owner?.CITY_POSTAL_CODE)].filter(Boolean).join(' ')]
    .filter(Boolean).join(', ');

  return {
    paymentId: String(row.PAYMENTID),
    invType: str(row.INV_IDENTITY),
    paymentType: str(row.INVOICE_TYPE),
    poNo: str(row.INVOICE_NO),
    poDate: blankDate(row.INVOICE_DATE),
    incomInvoiceNo: str(row.INCOM_INVOICE_NO),
    incomInvoiceDate: blankDate(row.INCOM_INVOICE_DATE),
    cpDate: trip.cpDate,
    vesselName: trip.vesselName,
    shortDesc: str(row.SHORT_DESC),
    description: str(row.DESCRIPTION),
    paymentTerms: str(row.PAYMENT_TERMS),
    amount: money2(row.AMOUNT),
    finalAmount: money2(row.FINAL_AMOUNT),
    exchangeRate: parseAmount(row.EXCHANGE_RATE),
    exchangeCurrency: str(row.EXCHANGE_CURRENCY),
    payeeName: str(payee?.NAME),
    payeeAddress: str(slaveAddress?.ADDRESS),
    ownerName: str(owner?.NAME),
    ownerStreet: str(owner?.STREET_1),
    ownerCity,
    ownerFooter: str(owner?.FOOTER_DETAILS),
    ownerPhone: str(owner?.PHONE),
    ownerFax: str(owner?.FAX),
    ownerEmail: str(owner?.EMAILID),
    paidRows: (paidRows || []).map((p) => ({ incomInvoiceNo: str(p.INCOM_INVOICE_NO), amount: money2(p.P_AMT) })),
    addAdjRows: await withVessel(children.adjAddRows),
    addRows: children.addRows,
    lessAdjRows: await withVessel(children.adjSubRows),
    lessRows: children.subRows,
    bank,
  };
}
