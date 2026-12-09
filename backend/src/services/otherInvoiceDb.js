import { appContext, isMgmtUser } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';
import { dbGetBankingDetail, dbGetVendorBanking } from './genericFinancesDb.js';
import { dbLogRecentWork } from './userAlertsDb.js';
import { getOtherInvoiceStore } from './otherInvoiceStores.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

export { dbGetBankingDetail };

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

/** d-m-Y of a DB date, printing the 1970 empty-date sentinel as it is (Legacy date('d-m-Y')). */
function legacyDmy(value) {
  if (!value) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return `${String(value.getDate()).padStart(2, '0')}-${String(value.getMonth() + 1).padStart(2, '0')}-${value.getFullYear()}`;
  }
  const m = String(value).match(/^(d{4})-(d{2})-(d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function blankDate(value) {
  const formatted = formatDateDMY(value);
  if (!formatted || formatted === '01-01-1970') return '';
  return formatted;
}

/**
 * id = comId,fcaId,vendorId,amount,pTypeHint
 * Demurrage LP/DP: pTypeHint = Demurrage/Dispatch(LP|DP)
 * Other Income: pTypeHint = Other Income
 */
export function parseOtherInvoiceId(csv) {
  const parts = String(csv || '').split(',');
  return {
    comId: str(parts[0]),
    fcaId: str(parts[1]),
    vendorId: str(parts[2]),
    amount: parseAmount(parts[3]),
    pTypeHint: str(parts[4]),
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

function truthyChecked(row) {
  if (row == null) return false;
  if (typeof row === 'object') {
    const v = row.checked ?? row.selected ?? row.chk;
    if (v === true || v === 1 || v === '1' || v === 'true') return true;
    if (v === false || v === 0 || v === '0' || v === 'false') return false;
    return Boolean(row.vendorId || row.VENDORID || row.VENDOR || row.port || row.PORT || row.randomId || row.RANDOMID);
  }
  return false;
}

function isOtherIncomeContext({ name = '', pTypeHint = '' } = {}) {
  return /other\s*income/i.test(pTypeHint) || /other\s*income/i.test(name);
}

function isDemurrageContext({ name = '', portType = '', pTypeHint = '' } = {}) {
  if (isOtherIncomeContext({ name, pTypeHint })) return false;
  const pt = str(portType).toUpperCase();
  if (pt === 'LP' || pt === 'DP') return true;
  return /demurrage/i.test(name) || /demurrage/i.test(pTypeHint);
}

function normalizeInvType(store, invType) {
  const raw = str(invType);
  // Spot falls back to Interim; TC requires a choice (the save then rejects the blank).
  if (!raw) return store.required.includes('invType') ? '' : 'Interim';
  const key = raw.toLowerCase();
  const hit = store.invTypes.find((t) => t.id.toLowerCase() === key || t.name.toLowerCase() === key);
  return hit ? hit.id : raw;
}

function invTypeLabel(store, value) {
  const raw = str(value);
  return store.invTypes.find((t) => t.id === raw)?.name || raw;
}

async function getVendorRow(pool, code) {
  if (!code) return null;
  const [[row]] = await pool.query(
    `SELECT CODE, NAME, VENDORID, STREET_1, STREET_2, CITY, COUNTRY, CITY_POSTAL_CODE
     FROM vendor_master
     WHERE CODE = ?
     LIMIT 1`,
    [code],
  ).catch(() => [[null]]);
  return row || null;
}

async function getPortName(pool, portId) {
  if (!portId) return '';
  const [[row]] = await pool.query(
    `SELECT PortName FROM port_master WHERE PortId = ? LIMIT 1`,
    [portId],
  ).catch(() => [[null]]);
  return str(row?.PortName);
}

async function getPortNames(pool, fcaId) {
  const [legs] = await pool.query(
    `SELECT FROM_PORT, TO_PORT, LOAD_PORT_QTY, DISC_PORT_QTY
     FROM freight_cost_estimete_slave1
     WHERE FCAID = ?
     ORDER BY FCA_SLAVEID`,
    [fcaId],
  ).catch(() => [[]]);

  const load = [];
  const disc = [];
  for (const leg of legs || []) {
    if (Number(leg.LOAD_PORT_QTY) > 0 && leg.FROM_PORT) {
      const name = await getPortName(pool, leg.FROM_PORT);
      if (name) load.push(name);
    }
    if (Number(leg.DISC_PORT_QTY) > 0 && (leg.TO_PORT || leg.FROM_PORT)) {
      const name = await getPortName(pool, leg.TO_PORT || leg.FROM_PORT);
      if (name) disc.push(name);
    }
  }
  return {
    loadPorts: [...new Set(load)].join(', '),
    dischargePorts: [...new Set(disc)].join(', '),
  };
}

async function getFixtureOptions(pool, limits = { vc: 400, tc: 200 }) {
  const vcLimit = limits?.vc ? ` LIMIT ${Number(limits.vc)}` : '';
  const tcLimit = limits?.tc ? ` LIMIT ${Number(limits.tc)}` : '';
  const [vcRows] = await pool.query(
    `SELECT m.VOYAGE_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL
       AND m.VOYAGE_NO IS NOT NULL
       AND TRIM(m.VOYAGE_NO) != ''
     ORDER BY m.FCAID DESC${vcLimit}`,
  ).catch(() => [[]]);

  const [tcRows] = await pool.query(
    `SELECT m.TC_NO AS fixtureNo, m.VESSEL_IMO_ID AS vesselId, vim.VESSEL_NAME AS vesselName
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SHEET_NO IS NOT NULL
       AND m.TC_NO IS NOT NULL
       AND TRIM(m.TC_NO) != ''
     ORDER BY m.TCOUTID DESC${tcLimit}`,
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

async function getApproverContext(pool, userId, cols) {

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
 * Legacy otherinvoicetc.php readonlytextbox (otc:346-368): an IGST rate zeroes SGST and CGST,
 * and an SGST or CGST rate zeroes IGST. IGST is checked first, so it wins when both are set.
 */
function legacyGstPercents({ sgstPercent, cgstPercent, igstPercent }) {
  if (igstPercent > 0) return { sgstPercent: 0, cgstPercent: 0, igstPercent };
  if (sgstPercent > 0 || cgstPercent > 0) return { sgstPercent, cgstPercent, igstPercent: 0 };
  return { sgstPercent, cgstPercent, igstPercent };
}

function computePayable({
  grossAmt,
  clubTotal,
  addTotal,
  subTotal,
  taxApplicable,
  gstVat,
  sgstPercent,
  cgstPercent,
  igstPercent,
  vatPercent,
  legacyTax = false,
}) {
  if (legacyTax) {
    // otc:599-640: tax on the unrounded final amount, payable rounded once at the end.
    const gst = legacyGstPercents({ sgstPercent, cgstPercent, igstPercent });
    const finalAmt = grossAmt + clubTotal + addTotal - subTotal;
    const sgst = (finalAmt * gst.sgstPercent) / 100;
    const cgst = (finalAmt * gst.cgstPercent) / 100;
    const igst = (finalAmt * gst.igstPercent) / 100;
    const vat = (finalAmt * vatPercent) / 100;
    let payable = finalAmt;
    if (Number(taxApplicable) === 1) payable = Number(gstVat) === 1 ? finalAmt + sgst + cgst + igst : finalAmt + vat;
    return {
      netPayable: money2(finalAmt),
      netPayableTax: money2(payable),
      sgstAmount: money2(sgst),
      cgstAmount: money2(cgst),
      igstAmount: money2(igst),
      vatAmount: money2(vat),
      ...gst,
    };
  }

  const netPayable = money2(grossAmt + clubTotal + addTotal - subTotal);
  const sgstAmount = money2((netPayable * sgstPercent) / 100);
  const cgstAmount = money2((netPayable * cgstPercent) / 100);
  const igstAmount = money2((netPayable * igstPercent) / 100);
  const vatAmount = money2((netPayable * vatPercent) / 100);

  let netPayableTax = netPayable;
  if (Number(taxApplicable) === 1) {
    if (Number(gstVat) === 1) {
      netPayableTax = money2(netPayable + sgstAmount + cgstAmount + igstAmount);
    } else {
      netPayableTax = money2(netPayable + vatAmount);
    }
  }

  return {
    netPayable,
    netPayableTax,
    sgstAmount,
    cgstAmount,
    igstAmount,
    vatAmount,
  };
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

async function fireOtherInvoiceAlerts(pool, store, {
  invoiceId,
  status,
  pType,
  invoiceNo,
  vesselName,
  creatorLoginId,
  approvers,
  userId,
  redirectUrl,
}) {
  await inactiveUserAlerts(pool, store.alertIdentify, invoiceId);
  if (!(Number(status) >= 1) || !invoiceId) return;

  const cols = store.approval;
  const currentUserName = (await getContactPerson(pool, userId)) || 'User';
  const label = `${pType || 'OTHER INVOICE'} (${vesselName || '-'} - ${invoiceNo || ''})`;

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
    recipients = await getUsersWithAuthority(pool, cols.acc);
    comments = `${currentUserName} Approved ${label}`;
  }

  for (const to of recipients) {
    await saveUserAlerts(pool, {
      sentBy: userId,
      sentTo: to,
      redirectTo: redirectUrl,
      identify: store.alertIdentify,
      comments,
      identifyId: invoiceId,
    });
  }
}

async function loadSlaveLineRows(pool, store, invoiceId) {
  if (!invoiceId) return { addRows: [], subRows: [] };
  const { table, pk, cost } = store.lines;
  const [rows] = await pool.query(
    `SELECT DESCRIPTION, AMOUNT, IDENTIFY${cost ? ', ORC_ID' : ''}
     FROM ${table}
     WHERE INVOICEID = ?${pk ? ` ORDER BY ${pk}` : ''}`,
    [invoiceId],
  ).catch(() => [[]]);
  const addRows = [];
  const subRows = [];
  for (const row of rows || []) {
    const mapped = {
      description: str(row.DESCRIPTION),
      amount: money2(row.AMOUNT),
      ...(cost ? { costType: str(row.ORC_ID) } : {}),
    };
    if (String(row.IDENTIFY).toUpperCase() === 'SUB') subRows.push(mapped);
    else addRows.push(mapped);
  }
  return { addRows, subRows };
}

async function loadDemurrageClubRows(pool, {
  comId,
  fcaId,
  vendorId,
  portType,
  randomId,
  portId,
  draftInvoiceId,
}) {
  const [legs] = await pool.query(
    `SELECT *
     FROM freight_cost_estimete_slave1
     WHERE FCAID = ?
     ORDER BY FCA_SLAVEID`,
    [fcaId],
  ).catch(() => [[]]);

  const currentPortType = str(portType).toUpperCase();
  const currentRandomId = str(randomId);
  const currentPortId = str(portId);
  const out = [];
  let idx = 0;

  for (const leg of legs || []) {
    const legRandomId = str(leg.RANDOMID);
    const fromPort = str(leg.FROM_PORT);
    const toPort = str(leg.TO_PORT);

    const skipLpCurrent = currentPortType === 'LP'
      && currentPortId === fromPort
      && currentRandomId === legRandomId;
    if (
      leg.IS_SHOW_DDCLP == null
      && str(leg.DDCLP_VENDOR) === vendorId
      && !skipLpCurrent
    ) {
      idx += 1;
      const checked = await isDemurrageClubbed(pool, {
        comId,
        vendorId,
        randomId: legRandomId,
        port: 'LP',
        portId: fromPort,
        draftInvoiceId,
      });
      const portName = await getPortName(pool, fromPort);
      out.push({
        id: `lp-${idx}`,
        port: 'LP',
        portId: fromPort,
        portLabel: `Load Port ${portName || fromPort}`,
        randomId: legRandomId,
        vendorId: str(leg.DDCLP_VENDOR),
        amount: money2(leg.DDCLP_NETCOST),
        checked,
      });
    }

    const skipDpCurrent = currentPortType === 'DP'
      && currentPortId === toPort
      && currentRandomId === legRandomId;
    if (
      leg.IS_SHOW_DDCDP == null
      && str(leg.DDCDP_VENDOR) === vendorId
      && !skipDpCurrent
    ) {
      idx += 1;
      const checked = await isDemurrageClubbed(pool, {
        comId,
        vendorId,
        randomId: legRandomId,
        port: 'DP',
        portId: toPort,
        draftInvoiceId,
      });
      const portName = await getPortName(pool, toPort);
      out.push({
        id: `dp-${idx}`,
        port: 'DP',
        portId: toPort,
        portLabel: `Discharge Port ${portName || toPort}`,
        randomId: legRandomId,
        vendorId: str(leg.DDCDP_VENDOR),
        amount: money2(leg.DDCDP_NETCOST),
        checked,
      });
    }
  }

  return out;
}

async function isDemurrageClubbed(pool, {
  comId,
  vendorId,
  randomId,
  port,
  portId,
  draftInvoiceId,
}) {
  if (draftInvoiceId) {
    const [[row]] = await pool.query(
      `SELECT COUNT(*) AS cnt
       FROM other_invoice_slave1
       WHERE INVOICEID = ?
         AND VENDORID = ?
         AND RANDOMID = ?
         AND PORT = ?
         AND PORTID = ?`,
      [draftInvoiceId, vendorId, randomId || '0', port, portId],
    ).catch(() => [[{ cnt: 0 }]]);
    return Number(row?.cnt) > 0;
  }

  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS cnt
     FROM other_invoice_slave1 s
     INNER JOIN other_invoice_master m ON m.INVOICEID = s.INVOICEID
     WHERE s.VENDORID = ?
       AND m.COMID = ?
       AND s.RANDOMID = ?
       AND s.PORT = ?
       AND s.PORTID = ?`,
    [vendorId, comId, randomId || '0', port, portId],
  ).catch(() => [[{ cnt: 0 }]]);
  return Number(row?.cnt) > 0;
}

async function loadOtherIncomeClubRows(pool, {
  comId,
  fcaId,
  vendorId,
  randomId,
  draftInvoiceId,
}) {
  const [rows] = await pool.query(
    `SELECT FCA_SLAVE3ID, IDENTY_ID, RAW_AMOUNT, RANDOMID, VENDORID
     FROM freight_cost_estimete_slave3
     WHERE FCAID = ?
       AND IDENTIFY = 'OTHERINCOME'
       AND RAW_AMOUNT > 0
       AND VENDORID = ?
       AND (? = '' OR RANDOMID != ?)
     ORDER BY FCA_SLAVE3ID`,
    [fcaId, vendorId, randomId || '', randomId || ''],
  ).catch(() => [[]]);

  const out = [];
  let idx = 0;
  for (const row of rows || []) {
    idx += 1;
    const rId = str(row.RANDOMID);
    let checked = false;
    if (draftInvoiceId) {
      const [[hit]] = await pool.query(
        `SELECT COUNT(*) AS cnt
         FROM other_invoice_slave1
         WHERE INVOICEID = ? AND VENDORID = ? AND RANDOMID = ?`,
        [draftInvoiceId, vendorId, rId],
      ).catch(() => [[{ cnt: 0 }]]);
      checked = Number(hit?.cnt) > 0;
    } else {
      const [[hit]] = await pool.query(
        `SELECT COUNT(*) AS cnt
         FROM other_invoice_slave1 s
         INNER JOIN other_invoice_master m ON m.INVOICEID = s.INVOICEID
         WHERE s.VENDORID = ? AND m.COMID = ? AND s.RANDOMID = ?`,
        [vendorId, comId, rId],
      ).catch(() => [[{ cnt: 0 }]]);
      checked = Number(hit?.cnt) > 0;
    }
    out.push({
      id: String(idx),
      slave3Id: str(row.FCA_SLAVE3ID),
      identityId: str(row.IDENTY_ID),
      portLabel: str(row.IDENTY_ID) || `Other Income ${idx}`,
      amount: money2(row.RAW_AMOUNT),
      randomId: rId,
      vendorId: str(row.VENDORID),
      checked,
    });
  }
  return out;
}

const KEY_VALUE = {
  VENDOR: 'vendorId',
  P_TYPE: 'ident',
  INV_IDENTITY: 'ident',
  RANDOMID: 'randomId',
  SHORT_DESC: 'shortDesc',
};

/** Draft / list key: column -> value, from the store's draftKey and the request context. */
function draftKeyValues(store, ctx) {
  return store.draftKey.map((col) => [col, str(ctx[KEY_VALUE[col]])]);
}

function tidyDecimal(value) {
  const n = Number(value);
  return Number.isFinite(n) && n !== 0 ? String(n) : '';
}

function mapDraftInvoice(store, row, lineRows, adjRows) {
  const c = store.cols;
  const noType = store.required.includes('invType');
  return {
    invoiceId: String(row.INVOICEID),
    status: Number(row.STATUS) || 0,
    invType: str(row[c.invType]) || (noType ? '' : 'Interim'),
    shipOwner: str(row.SHIP_OWNER),
    invoiceNo: str(row[c.invoiceNo]),
    invoiceDate: blankDate(row[c.date]),
    dueDate: blankDate(row.DUE_DATE),
    exchangeDate: blankDate(row.EXCHANGE_DATE),
    ...(c.cpDate ? { cpDate: blankDate(row[c.cpDate]) } : {}),
    exchangeRate: str(row.EXCHANGE_RATE || ''),
    exchangeCurrency: str(row.EXCHANGE_CURRENCY || 'USD'),
    paymentTerms: str(row.PAYMENT_TERMS),
    remarks: str(row[c.remarks]),
    atten: str(row.ATTEN),
    ...(c.manualVendor ? { manualVendorName: str(row[c.manualVendor]) } : {}),
    grossAmt: str(row[c.gross] || ''),
    taxApplicable: str(row.RDOTAXAPPLICABLE || '2'),
    gstVat: str(row.RDOVATGST || '1'),
    sgstPercent: str(row.SGST_PERCENT || ''),
    cgstPercent: str(row.CGST_PERCENT || ''),
    igstPercent: str(row.IGST_PERCENT || ''),
    vatPercent: str(row.VAT_PERCENT || ''),
    ...(c.paymentStatus ? { paymentStatus: str(row[c.paymentStatus] || 'payment_payable') } : {}),
    nob: str(row[c.bank] || ''),
    upload: str(row.UPLOAD || ''),
    uploadName: str(row.UPLOAD_NAME || ''),
    selApprovers: parseApprovers(row.APPROVERS),
    addRows: lineRows.addRows,
    subRows: lineRows.subRows,
    ...(store.adj ? { addAdjRows: adjRows.addAdjRows, lessAdjRows: adjRows.lessAdjRows } : {}),
    netPayable: money2(row[c.net]),
    netPayableTax: money2(row.NET_PAYABLE_TAX),
  };
}

async function loadAdjRows(pool, store, invoiceId) {
  const out = { addAdjRows: [], lessAdjRows: [] };
  if (!store.adj || !invoiceId) return out;
  const [rows] = await pool.query(
    `SELECT DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL
     FROM ${store.adj.table}
     WHERE INVOICEID = ?
     ORDER BY ${store.adj.pk}`,
    [invoiceId],
  ).catch(() => [[]]);
  for (const row of rows || []) {
    const mapped = {
      costType: str(row.ORC_ID),
      fixtureNo: str(row.FIXTURE_NO),
      vessel: str(row.VESSEL),
      description: str(row.DESCRIPTION),
      amount: money2(row.AMOUNT),
    };
    if (String(row.IDENTIFY).toUpperCase() === 'SUB') out.lessAdjRows.push(mapped);
    else out.addAdjRows.push(mapped);
  }
  return out;
}

async function findDraftInvoice(pool, store, { invoiceId, comId, key }) {
  if (invoiceId) {
    const [[row]] = await pool.query(
      `SELECT * FROM ${store.master} WHERE ${store.id} = ? LIMIT 1`,
      [invoiceId],
    ).catch(() => [[null]]);
    return row || null;
  }

  const pairs = draftKeyValues(store, key);
  const [[row]] = await pool.query(
    `SELECT * FROM ${store.master}
     WHERE COMID = ?
       AND MODULEID = ?
       AND MCOMPANYID = ?
       ${pairs.map(([col]) => `AND ${col} = ?`).join('\n       ')}
       AND STATUS < 5
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID, ...pairs.map(([, value]) => value)],
  ).catch(() => [[null]]);
  return row || null;
}

/** Per-family overrides of one row of the saved invoices list. */
const LIST_ROW = {
  // The payment window posts back the attachments it keeps, so it needs the saved list.
  spot: (store, row) => ({
    attachments: str(row.ATTACHMENTS),
    attachmentsName: str(row.ATTACHMENTS_NAME),
  }),
  tc: (store, row, { status }) => ({
    invoiceType: invTypeLabel(store, row.INVOICE_TYPE),
    shortDesc: str(row.SHORT_DESC),
    amount: money2(row.FINAL_AMOUNT),
    remarks: str(row.P_REMARKS),
    attachments: str(row.ATTACHMENTS),
    attachmentsName: str(row.ATTACHMENTS_NAME),
    cancelled: status === 8,
  }),
};

async function loadExistingInvoices(pool, store, {
  comId,
  voyageNo,
  vesselName,
  mgmt,
  key,
}) {
  const pairs = store.listScope === 'draftKey' ? draftKeyValues(store, key) : [];
  const [rows] = await pool.query(
    `SELECT m.*,
            vm.NAME AS VENDOR_NAME
     FROM ${store.master} m
     LEFT JOIN vendor_master vm ON vm.CODE = m.VENDOR
     WHERE m.COMID = ?
       AND m.MODULEID = ?
       AND m.MCOMPANYID = ?
       ${pairs.map(([col]) => `AND m.${col} = ?`).join('\n       ')}
       AND m.STATUS >= 5
     ORDER BY ${store.listOrder}`,
    [comId, MODULE_ID, COMPANY_ID, ...pairs.map(([, value]) => value)],
  ).catch(() => [[]]);

  const c = store.cols;
  return (rows || []).map((row) => {
    const status = Number(row.STATUS) || 0;
    const paid = parseAmount(row.P_AMT);
    return {
      invoiceId: String(row.INVOICEID),
      voyageNo: voyageNo || '',
      vesselName: vesselName || '',
      invoiceType: str(row[c.ident] || row[c.invType]),
      invType: str(row[c.invType]),
      invoiceNo: str(row[c.invoiceNo]),
      chartererName: str(row.VENDOR_NAME || row.VENDOR),
      amount: money2(row.NET_PAYABLE_TAX || row[c.net]),
      remarks: str(row[c.remarks]),
      status,
      paymentStatus: str(row.PAYMENT_STATUS),
      pAmt: money2(row.P_AMT),
      pDate: blankDate(row.P_DATE),
      canReceivePayment: status === 5 && (store.receipt.repeatable || paid <= 0),
      canCancel: Boolean(mgmt) && status === 5,
      canReopen: Boolean(store.reopen) && Boolean(mgmt) && status >= 5 && status !== 8,
      canDelete: Boolean(store.hardDelete) && Boolean(mgmt),
      canPdf: true,
      ...LIST_ROW[store.profile](store, row, { paid, status }),
    };
  });
}

function approvalDefaults(approval, mgmtUser) {
  return {
    approvers: approval.approvers,
    sendForApprovalStatus: approval.sendForApprovalStatus,
    auth: {
      creator: approval.creator,
      approver1: approval.approver1,
      approver2: approval.approver2,
      isMgmtUser: Boolean(mgmtUser),
      sendForApprovalStatus: approval.sendForApprovalStatus,
      hasApp1: approval.hasApp1,
      hasApp2: approval.hasApp2,
    },
  };
}

/**
 * Spot context adapter: PHP invoice_others.php form context, Demurrage LP/DP + Other Income.
 */
async function loadSpotContext(pool, store, {
  id,
  name,
  amountTitle,
  page = '1',
  portType,
  randomId,
  portId,
  voyageNo = '',
  userId = appContext.userId,
  mgmtUser = isMgmtUser(),
} = {}) {
  const parsed = parseOtherInvoiceId(id);
  const resolvedComId = str(parsed.comId);
  if (!resolvedComId) {
    throw Object.assign(new Error('COMID is required.'), { status: 400 });
  }

  const pType = str(name) || str(parsed.pTypeHint) || 'Other Invoice';
  const otherIncome = isOtherIncomeContext({ name: pType, pTypeHint: parsed.pTypeHint });
  const demurrage = isDemurrageContext({
    name: pType,
    pTypeHint: parsed.pTypeHint,
    portType,
  });

  const [[compare]] = await pool.query(
    `SELECT c.*, m.VOYAGE_NO AS MASTER_VOYAGE_NO, m.VESSEL_IMO_ID AS MASTER_VESSEL_IMO_ID,
            m.TRANS_DATE, m.COAID, vim.VESSEL_NAME
     FROM freight_cost_estimate_compare c
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE c.COMID = ? AND c.MODULEID = ?
     LIMIT 1`,
    [resolvedComId, MODULE_ID],
  );

  if (!compare?.COMID) {
    throw Object.assign(new Error('VC nomination not found.'), { status: 404 });
  }

  const [[latest]] = await pool.query(
    `SELECT FCAID FROM freight_cost_estimete_master
     WHERE COMID = ? AND MODULEID = ?
     ORDER BY FCAID DESC
     LIMIT 1`,
    [resolvedComId, MODULE_ID],
  );
  const fcaId = parsed.fcaId || latest?.FCAID || compare.FCAID;
  const [[master]] = await pool.query(
    `SELECT * FROM freight_cost_estimete_master WHERE FCAID = ? LIMIT 1`,
    [fcaId],
  );

  const vendorId = parsed.vendorId;
  const vendor = await getVendorRow(pool, vendorId);
  const ports = await getPortNames(pool, fcaId);
  const outstandingAmount = money2(parsed.amount);

  const vendorAddressParts = [
    vendor?.NAME,
    vendor?.STREET_1,
    vendor?.CITY,
    vendor?.COUNTRY,
    vendor?.CITY_POSTAL_CODE,
  ].map(str).filter(Boolean);

  const [owners] = await pool.query(
    `SELECT CODE AS id, CONCAT(NAME, ' (', CODE, ')') AS name
     FROM vendor_master
     WHERE STATUS = 1 AND VENDOR_TYPEID = 11 AND MCOMPANYID = ?
     ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => [[]]);

  const [orcOptions] = await pool.query(
    `SELECT OWNER_RCOSTID AS id, NAME AS name
     FROM owner_related_cost_master
     ORDER BY NAME`,
  ).catch(() => [[]]);

  const [bankingDetails] = await pool.query(
    `SELECT BD_ID AS id, CONCAT(NAME, ' - ', BANK) AS name
     FROM banking_details
     WHERE STATUS = 1
     ORDER BY NAME`,
  ).catch(() => [[]]);

  let vendorBanking = [];
  if (vendor?.VENDORID) {
    vendorBanking = await dbGetVendorBanking(vendor.VENDORID).catch(() => []);
  }

  const { fixtures, vessels } = await getFixtureOptions(pool, store.fixtureLimits);
  const approval = await getApproverContext(pool, userId, store.approval);

  let currency = 'USD';
  const coaId = master?.COAID || compare.COAID;
  if (coaId) {
    const [[coa]] = await pool.query(
      `SELECT CURRENCY FROM coa_master WHERE COAID = ? LIMIT 1`,
      [coaId],
    ).catch(() => [[null]]);
    if (coa?.CURRENCY) currency = str(coa.CURRENCY);
  }

  const voyage = str(voyageNo)
    || str(compare.MASTER_VOYAGE_NO)
    || str(master?.VOYAGE_NO)
    || str(compare.MESSAGE);
  const vesselName = str(compare.VESSEL_NAME);
  const cpDate = blankDate(compare.TRANS_DATE || master?.TRANS_DATE);

  const key = { vendorId, ident: pType };
  const draft = await findDraftInvoice(pool, store, { comId: resolvedComId, key });
  const draftId = draft?.INVOICEID || null;

  let demurrageClubRows = [];
  let otherIncomeClubRows = [];
  if (otherIncome) {
    otherIncomeClubRows = await loadOtherIncomeClubRows(pool, {
      comId: resolvedComId,
      fcaId,
      vendorId,
      randomId: str(randomId),
      draftInvoiceId: draftId,
    });
  } else if (demurrage) {
    demurrageClubRows = await loadDemurrageClubRows(pool, {
      comId: resolvedComId,
      fcaId,
      vendorId,
      portType,
      randomId: str(randomId),
      portId: str(portId),
      draftInvoiceId: draftId,
    });
  }

  let currentRequest = null;
  if (draft) {
    const lineRows = await loadSlaveLineRows(pool, store, draft.INVOICEID);
    currentRequest = mapDraftInvoice(store, draft, lineRows, { addAdjRows: [], lessAdjRows: [] });
  }

  const existingInvoices = await loadExistingInvoices(pool, store, {
    comId: resolvedComId,
    voyageNo: voyage,
    vesselName,
    mgmt: Boolean(mgmtUser),
    key,
  });

  const defaults = {
    shipOwner: currentRequest?.shipOwner || '',
    invType: currentRequest?.invType || 'Interim',
    manualVendorName: currentRequest?.manualVendorName || vendorAddressParts.join(' '),
    atten: currentRequest?.atten || '',
    invoiceNo: currentRequest?.invoiceNo || '',
    invoiceDate: currentRequest?.invoiceDate || '',
    dueDate: currentRequest?.dueDate || '',
    cpDate: currentRequest?.cpDate || cpDate,
    exchangeCurrency: currentRequest?.exchangeCurrency || currency || 'USD',
    exchangeRate: currentRequest?.exchangeRate || '1',
    exchangeDate: currentRequest?.exchangeDate || '',
    paymentTerms: currentRequest?.paymentTerms || '',
    remarks: currentRequest?.remarks || '',
    grossAmt: currentRequest?.grossAmt || (outstandingAmount ? String(outstandingAmount) : ''),
    taxApplicable: currentRequest?.taxApplicable || '2',
    gstVat: currentRequest?.gstVat || '1',
    sgstPercent: currentRequest?.sgstPercent || '',
    cgstPercent: currentRequest?.cgstPercent || '',
    igstPercent: currentRequest?.igstPercent || '',
    vatPercent: currentRequest?.vatPercent || '',
    paymentStatus: currentRequest?.paymentStatus || 'payment_payable',
    nob: currentRequest?.nob || '',
    selApprovers: currentRequest?.selApprovers || [],
    upload: currentRequest?.upload || '',
    uploadName: currentRequest?.uploadName || '',
  };

  const { approvers, sendForApprovalStatus, auth } = approvalDefaults(approval, mgmtUser);
  return {
    comId: resolvedComId,
    fcaId: String(fcaId || ''),
    invoiceIdCsv: id || '',
    pType,
    pTypeHint: parsed.pTypeHint,
    amountTitle: str(amountTitle) || pType,
    page: String(page || '1'),
    portType: str(portType).toUpperCase(),
    randomId: str(randomId),
    portId: str(portId),
    isOtherIncome: otherIncome,
    isDemurrage: demurrage,
    voyageNo: voyage,
    vesselName,
    vesselImoId: str(compare.MASTER_VESSEL_IMO_ID || master?.VESSEL_IMO_ID),
    cpDate,
    vendorId,
    vendorName: str(vendor?.NAME),
    vendorAddress: vendorAddressParts.join(', '),
    vendorInternalId: vendor?.VENDORID != null ? String(vendor.VENDORID) : '',
    loadPorts: ports.loadPorts,
    dischargePorts: ports.dischargePorts,
    currency,
    outstandingAmount,
    invTypes: store.invTypes,
    currencies: store.currencies,
    owners: (owners || []).map((row) => ({ id: String(row.id), name: row.name })),
    orcOptions: (orcOptions || []).map((row) => ({
      id: String(row.id),
      name: row.name,
    })),
    fixtures,
    vessels,
    bankingDetails: (bankingDetails || []).map((row) => ({
      id: String(row.id),
      name: row.name,
    })),
    vendorBanking,
    demurrageClubRows,
    otherIncomeClubRows,
    existingInvoices,
    currentRequest,
    currentInvoice: currentRequest,
    approvers,
    sendForApprovalStatus,
    auth,
    defaults,
  };
}

/**
 * TC context adapter: PHP otherinvoicetc.php. The worksheet is the latest TC estimate of the
 * nomination plus the trip row; the vendor, amount, description and invoice identity come from
 * the Contract Finance link (Legacy trusts them as URL parameters).
 */
async function loadTcContext(pool, store, {
  comId,
  page = '1',
  randomId,
  vendorId,
  amount,
  desc,
  invType,
  userId = appContext.userId,
  mgmtUser = isMgmtUser(),
} = {}) {
  const resolvedComId = str(comId);
  if (!resolvedComId) {
    throw Object.assign(new Error('COMID is required.'), { status: 400 });
  }
  const ident = str(invType).replace(/'/g, '');
  const shortDesc = str(desc);
  const trip = str(randomId);
  const vendorCode = str(vendorId);

  const [[master]] = await pool.query(
    `SELECT m.TCOUTID, m.TC_NO, m.VESSEL_IMO_ID, m.CP_DATE1, m.DEL_RANGE_PORT, m.RE_DEL_RANGE,
            vim.VESSEL_NAME
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [resolvedComId, MODULE_ID],
  );
  if (!master?.TCOUTID) {
    throw Object.assign(new Error('TC nomination not found.'), { status: 404 });
  }

  const [[tripRow]] = await pool.query(
    `SELECT DEL_DATE_EST, REDEL_DATE_EST
     FROM chartering_tc_estimate_slave1
     WHERE TCOUTID = ? AND RANDOMID = ?
     LIMIT 1`,
    [master.TCOUTID, trip],
  ).catch(() => [[null]]);

  const vendor = await getVendorRow(pool, vendorCode);
  const grossAmount = money2(amount);

  const [owners] = await pool.query(
    `SELECT CODE AS id, CONCAT(NAME, ' (', CODE, ')') AS name
     FROM vendor_master
     WHERE STATUS = 1 AND VENDOR_TYPEID = 11 AND MCOMPANYID = ?
     ORDER BY NAME`,
    [COMPANY_ID],
  ).catch(() => [[]]);

  // Cost types are stored by ledger code (LASER_CODE); the ones without a code cannot be saved.
  const [orcOptions] = await pool.query(
    `SELECT ${store.costOptionValue} AS id, NAME AS name
     FROM owner_related_cost_master
     WHERE STATUS = 1 AND ${store.costOptionValue} IS NOT NULL AND TRIM(${store.costOptionValue}) <> ''
     ORDER BY NAME`,
  ).catch(() => [[]]);

  const [bankingDetails] = await pool.query(
    `SELECT BD_ID AS id, CONCAT(NAME, ' - ', BANK) AS name
     FROM banking_details
     WHERE STATUS = 1
     ORDER BY NAME`,
  ).catch(() => [[]]);

  const { fixtures, vessels } = await getFixtureOptions(pool, store.fixtureLimits);
  const approval = await getApproverContext(pool, userId, store.approval);

  const key = { vendorId: vendorCode, ident, randomId: trip, shortDesc };
  const draft = await findDraftInvoice(pool, store, { comId: resolvedComId, key });

  let currentRequest = null;
  if (draft) {
    const lineRows = await loadSlaveLineRows(pool, store, draft.INVOICEID);
    const adjRows = await loadAdjRows(pool, store, draft.INVOICEID);
    currentRequest = mapDraftInvoice(store, draft, lineRows, adjRows);
    for (const field of ['exchangeRate', 'sgstPercent', 'cgstPercent', 'igstPercent', 'vatPercent']) {
      currentRequest[field] = tidyDecimal(currentRequest[field]);
    }
    // The gross is always the one on the Contract Finance link (Legacy txtInvAmt).
    if (grossAmount) currentRequest.grossAmt = grossAmount.toFixed(2);
  }

  const existingInvoices = await loadExistingInvoices(pool, store, {
    comId: resolvedComId,
    voyageNo: str(master.TC_NO),
    vesselName: str(master.VESSEL_NAME),
    mgmt: Boolean(mgmtUser),
    key,
  });

  const defaults = {
    shipOwner: currentRequest?.shipOwner || '',
    invType: currentRequest?.invType || '',
    atten: currentRequest?.atten || '',
    invoiceNo: currentRequest?.invoiceNo || '',
    invoiceDate: currentRequest?.invoiceDate || '',
    dueDate: currentRequest?.dueDate || '',
    exchangeCurrency: currentRequest?.exchangeCurrency || '',
    exchangeRate: currentRequest?.exchangeRate || '',
    exchangeDate: currentRequest?.exchangeDate || '',
    paymentTerms: currentRequest?.paymentTerms || '',
    remarks: currentRequest?.remarks || '',
    grossAmt: grossAmount ? grossAmount.toFixed(2) : '',
    // Legacy: a new invoice starts as GST applicable.
    taxApplicable: currentRequest?.taxApplicable || '1',
    gstVat: currentRequest?.gstVat || '1',
    sgstPercent: currentRequest?.sgstPercent || '',
    cgstPercent: currentRequest?.cgstPercent || '',
    igstPercent: currentRequest?.igstPercent || '',
    vatPercent: currentRequest?.vatPercent || '',
    nob: currentRequest?.nob || '',
    selApprovers: currentRequest?.selApprovers || [],
    upload: currentRequest?.upload || '',
    uploadName: currentRequest?.uploadName || '',
  };

  const vendorLines = [
    str(vendor?.NAME),
    str(vendor?.STREET_1),
    str(vendor?.STREET_2),
    [vendor?.CITY, vendor?.COUNTRY, vendor?.CITY_POSTAL_CODE].map(str).filter(Boolean).join(' '),
  ].filter(Boolean);

  const { approvers, sendForApprovalStatus, auth } = approvalDefaults(approval, mgmtUser);
  return {
    profile: store.profile,
    comId: resolvedComId,
    page: String(page || '1'),
    randomId: trip,
    pType: ident,
    amountTitle: shortDesc,
    shortDesc,
    voyageNo: str(master.TC_NO),
    tcNo: str(master.TC_NO),
    vesselName: str(master.VESSEL_NAME),
    vesselImoId: str(master.VESSEL_IMO_ID),
    cpDate: legacyDmy(master.CP_DATE1),
    delivery: str(master.DEL_RANGE_PORT),
    redelivery: str(master.RE_DEL_RANGE),
    // Legacy prints the 1970 empty-date sentinel as it is.
    delDate: legacyDmy(tripRow?.DEL_DATE_EST),
    reDelDate: legacyDmy(tripRow?.REDEL_DATE_EST),
    vendorId: vendorCode,
    vendorName: str(vendor?.NAME),
    vendorAddress: vendorLines.slice(1).join(', '),
    vendorAddressLines: vendorLines.slice(1),
    currency: 'USD',
    outstandingAmount: grossAmount,
    invTypes: store.invTypes,
    currencies: store.currencies,
    owners: (owners || []).map((row) => ({ id: String(row.id), name: row.name })),
    orcOptions: (orcOptions || []).map((row) => ({ id: String(row.id), name: row.name })),
    fixtures,
    vessels,
    bankingDetails: (bankingDetails || []).map((row) => ({ id: String(row.id), name: row.name })),
    existingInvoices,
    currentRequest,
    currentInvoice: currentRequest,
    approvers,
    sendForApprovalStatus,
    auth,
    defaults,
  };
}

/**
 * Per-family pieces of a save that depend on the worksheet: context validation, the vessel in
 * alert texts, the alert redirect and the recent-work line.
 */
const SAVE_CONTEXT = {
  spot: {
    read: (payload, parsed) => ({
      fcaId: str(payload.fcaId || parsed.fcaId),
      vendorId: str(payload.vendorId || parsed.vendorId),
      ident: str(payload.pType || payload.name) || str(parsed.pTypeHint) || 'Other Invoice',
      randomId: '',
      shortDesc: '',
    }),
    validate: (ctx) => {
      if (!ctx.vendorId) throw Object.assign(new Error('Vendor is required.'), { status: 400 });
      if (!ctx.fcaId) throw Object.assign(new Error('Cost sheet (FCAID) is required.'), { status: 400 });
    },
    vesselName: async (pool, comId) => {
      const [[vesselRow]] = await pool.query(
        `SELECT vim.VESSEL_NAME
         FROM freight_cost_estimate_compare c
         LEFT JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
         LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
         WHERE c.COMID = ? AND c.MODULEID = ?
         LIMIT 1`,
        [comId, MODULE_ID],
      ).catch(() => [[null]]);
      return str(vesselRow?.VESSEL_NAME);
    },
    redirectUrl: (store, payload, ctx) => {
      const page = str(payload.page || '1') || '1';
      return `./${store.redirect}?id=${encodeURIComponent(payload.id || payload.invoiceIdCsv || '')}&page=${encodeURIComponent(page)}&name=${encodeURIComponent(ctx.ident)}&amounttitle=${encodeURIComponent(str(payload.amountTitle || ''))}&randomid=${encodeURIComponent(str(payload.randomId || ''))}`;
    },
    recentWork: (v) => `Other Invoice (${v.invoiceNo || v.invoiceId}) saved successfully.`,
  },
  tc: {
    read: (payload) => ({
      fcaId: '',
      vendorId: str(payload.vendorId || payload.vendor),
      ident: str(payload.pType || payload.invtype).replace(/'/g, ''),
      randomId: str(payload.randomId || payload.randomid),
      shortDesc: str(payload.shortDesc || payload.desc),
    }),
    validate: (ctx) => {
      if (!ctx.vendorId) throw Object.assign(new Error('Vendor is required.'), { status: 400 });
      if (!ctx.randomId) throw Object.assign(new Error('Trip (RANDOMID) is required.'), { status: 400 });
      if (!ctx.ident) throw Object.assign(new Error('Invoice identity is required.'), { status: 400 });
    },
    vesselName: async (pool, comId) => {
      const [[row]] = await pool.query(
        `SELECT vim.VESSEL_NAME
         FROM chartering_estimate_tc_master m
         LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
         WHERE m.COMID = ? AND m.MODULEID = ?
         ORDER BY m.TCOUTID DESC
         LIMIT 1`,
        [comId, MODULE_ID],
      ).catch(() => [[null]]);
      return str(row?.VESSEL_NAME);
    },
    redirectUrl: (store, payload, ctx) => {
      const q = (v) => encodeURIComponent(str(v));
      return `./${store.redirect}?comid=${q(payload.comId)}&page=${q(payload.page || '1')}&randomid=${q(ctx.randomId)}&vendor=${q(ctx.vendorId)}&amount=${q(payload.grossAmt)}&desc=${q(ctx.shortDesc)}&invtype=${q(ctx.ident)}`;
    },
    recentWork: (v, isNew, store) => `${invTypeLabel(store, v.invType)} ${v.ident} (${v.invoiceNo}) ${isNew ? 'Created' : 'Updated'} Successfully.`,
  },
};

export async function dbGetOtherInvoiceForm(params = {}, profile = 'spot') {
  const store = getOtherInvoiceStore(profile);
  return CONTEXT[store.profile].load(getPool(), store, params);
}

const CONTEXT = {
  spot: { load: loadSpotContext },
  tc: { load: loadTcContext },
};

function parseLineRows(store, rows) {
  const { cost, amountOnly } = store.lines;
  return parseJsonArray(rows)
    .map((row) => ({
      description: str(row.description || row.DESCRIPTION || ''),
      amount: parseAmount(row.amount ?? row.AMOUNT),
      ...(cost ? { costType: str(row.costType || row.orcId || row.ORC_ID || '') } : {}),
    }))
    .filter((row) => (amountOnly ? row.amount !== 0 : (row.description || row.amount)));
}

/** Adjustment rows: a row with neither an amount nor a description is blank and is not saved. */
function parseAdjRows(rows) {
  return parseJsonArray(rows)
    .map((row) => ({
      costType: str(row.costType || row.orcId || row.ORC_ID || ''),
      fixtureNo: str(row.fixtureNo || row.FIXTURE_NO || ''),
      vessel: str(row.vessel || row.vesselId || row.VESSEL || ''),
      description: str(row.description || row.DESCRIPTION || ''),
      amount: parseAmount(row.amount ?? row.AMOUNT),
    }))
    .filter((row) => row.description || row.amount);
}

function parseDemClubRows(rows) {
  return parseJsonArray(rows)
    .filter((row) => truthyChecked(row) || row.port || row.PORT)
    .map((row) => ({
      port: str(row.port || row.PORT || ''),
      portId: str(row.portId || row.PORTID || ''),
      randomId: str(row.randomId || row.RANDOMID || '0') || '0',
      vendorId: str(row.vendorId || row.VENDORID || ''),
      amount: parseAmount(row.amount ?? row.DEM_AMT),
      checked: truthyChecked(row) || true,
    }))
    .filter((row) => row.port && row.portId && row.checked);
}

function parseOtherIncomeClubSaveRows(rows) {
  return parseJsonArray(rows)
    .filter((row) => truthyChecked(row) || row.randomId || row.RANDOMID)
    .map((row) => ({
      vendorId: str(row.vendorId || row.VENDORID || ''),
      randomId: str(row.randomId || row.RANDOMID || '0') || '0',
      amount: parseAmount(row.amount ?? row.DEM_AMT ?? row.RAW_AMOUNT),
      checked: truthyChecked(row) || true,
    }))
    .filter((row) => row.vendorId && row.checked);
}

async function deleteInvoiceSlaves(conn, store, invoiceId) {
  await conn.query(`DELETE FROM ${store.lines.table} WHERE INVOICEID = ?`, [invoiceId]);
  if (store.clubs) await conn.query(`DELETE FROM ${store.clubs.table} WHERE INVOICEID = ?`, [invoiceId]);
  if (store.adj) await conn.query(`DELETE FROM ${store.adj.table} WHERE INVOICEID = ?`, [invoiceId]);
}

async function insertInvoiceSlaves(conn, store, invoiceId, {
  addRows,
  subRows,
  demClubRows,
  otherIncomeClubRows,
  addAdjRows,
  lessAdjRows,
}) {
  const { table, cost } = store.lines;
  const lineSql = `INSERT INTO ${table} (INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY${cost ? ', ORC_ID' : ''})
       VALUES (?, ?, ?, ?${cost ? ', ?' : ''})`;
  for (const [rows, identify] of [[addRows, 'ADD'], [subRows, 'SUB']]) {
    for (const row of rows) {
      await conn.query(lineSql, [
        invoiceId, row.description, row.amount, identify, ...(cost ? [row.costType] : []),
      ]);
    }
  }
  if (store.clubs) {
    for (const row of demClubRows) {
      await conn.query(
        `INSERT INTO ${store.clubs.table} (INVOICEID, VENDORID, DEM_AMT, RANDOMID, PORT, PORTID)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [invoiceId, row.vendorId, row.amount, row.randomId, row.port, row.portId],
      );
    }
    for (const row of otherIncomeClubRows) {
      await conn.query(
        `INSERT INTO ${store.clubs.table} (INVOICEID, VENDORID, DEM_AMT, RANDOMID)
         VALUES (?, ?, ?, ?)`,
        [invoiceId, row.vendorId, row.amount, row.randomId],
      );
    }
  }
  if (store.adj) {
    for (const [rows, identify] of [[addAdjRows, 'ADD'], [lessAdjRows, 'SUB']]) {
      for (const row of rows) {
        await conn.query(
          `INSERT INTO ${store.adj.table}
             (INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [invoiceId, row.description, row.amount, identify, row.costType, row.fixtureNo, row.vessel],
        );
      }
    }
  }
}

const REQUIRED_LABELS = {
  shipOwner: 'Invoicing Company',
  invoiceNo: 'Invoice Number',
  invoiceDate: 'Invoice Date',
  invType: 'Invoice Type',
  atten: 'Attn',
  exchangeRate: 'Exchange Rate',
  exchangeDate: 'Exchange Date',
  exchangeCurrency: 'Exchange To Currency',
  paymentTerms: 'Payment Terms',
  bank: 'Banking Details',
};

/** The header columns of one invoice, named from the store. Shared by insert and update. */
function masterColumns(store, v) {
  const c = store.cols;
  return {
    [c.date]: v.invoiceDate,
    [c.invType]: v.invType,
    [c.bank]: v.bank || null,
    STATUS: v.status,
    [c.invoiceNo]: v.invoiceNo,
    VENDOR: v.vendorId,
    [c.gross]: v.grossAmt,
    [c.remarks]: v.remarks,
    PAYMENT_TERMS: v.paymentTerms,
    EXCHANGE_CURRENCY: v.exchangeCurrency,
    EXCHANGE_RATE: v.exchangeRate,
    [c.net]: v.netPayable,
    [c.ident]: v.ident,
    ATTEN: v.atten,
    DUE_DATE: v.dueDate || '1970-01-01',
    EXCHANGE_DATE: v.exchangeDate || '1970-01-01',
    SHIP_OWNER: v.shipOwner,
    RDOTAXAPPLICABLE: v.taxApplicable,
    RDOVATGST: v.gstVat,
    SGST_PERCENT: v.sgstPercent,
    CGST_PERCENT: v.cgstPercent,
    IGST_PERCENT: v.igstPercent,
    VAT_PERCENT: v.vatPercent,
    NET_PAYABLE_TAX: v.netPayableTax,
    SGST_PERCENT_AMOUNT: v.sgstAmount,
    CGST_PERCENT_AMOUNT: v.cgstAmount,
    IGST_PERCENT_AMOUNT: v.igstAmount,
    VAT_PERCENT_AMOUNT: v.vatAmount,
    APPROVERS: v.approvers.join(','),
    UPLOAD: v.upload,
    UPLOAD_NAME: v.uploadName,
    ...store.extraColumns(v),
  };
}

/**
 * Upsert the invoice header and its child rows (PHP insertOtherInvoiceDetails /
 * insertTCInvoiceOthersDetails). `pool` needs query() and getConnection().
 */
export async function saveOtherInvoiceOn(pool, store, payload = {}, { userId = appContext.userId } = {}) {
  const parsed = parseOtherInvoiceId(payload.id || payload.invoiceIdCsv);
  const adapter = SAVE_CONTEXT[store.profile];
  const comId = str(payload.comId || parsed.comId);
  const invType = normalizeInvType(store, payload.invType || payload.iType || payload.selIType || 'Interim');
  const ctx = adapter.read(payload, parsed);
  const { vendorId, fcaId, ident } = ctx;

  if (!comId) throw Object.assign(new Error('COMID is required.'), { status: 400 });
  adapter.validate(ctx);

  const shipOwner = str(payload.shipOwner || payload.selFromOwner);
  const invoiceNo = str(payload.invoiceNo || payload.txtDNote || payload.txtInvNo);
  const invoiceDate = parseDmyToSqlDate(payload.invoiceDate || payload.txtDate);
  const dueDate = parseDmyToSqlDate(payload.dueDate || payload.txtDueDate);
  const exchangeDate = parseDmyToSqlDate(payload.exchangeDate || payload.txtExchangeDate);
  const cpDate = parseDmyToSqlDate(payload.cpDate || payload.txtCP_Date) || '1970-01-01';
  const grossAmt = parseAmount(payload.grossAmt || payload.txtInvAmount || parsed.amount);

  const addRows = parseLineRows(store, payload.addRows);
  const subRows = parseLineRows(store, payload.subRows);
  const addAdjRows = store.adj ? parseAdjRows(payload.adjAddRows || payload.addAdjRows) : [];
  const lessAdjRows = store.adj ? parseAdjRows(payload.adjSubRows || payload.lessAdjRows) : [];
  const demClubRows = store.clubs ? parseDemClubRows(payload.demurrageClubRows || payload.demurrageRows) : [];
  const otherIncomeClubRows = store.clubs
    ? parseOtherIncomeClubSaveRows(payload.otherIncomeClubRows || payload.otherIncomeRows)
    : [];

  const clubTotal = money2(
    demClubRows.reduce((sum, row) => sum + row.amount, 0)
    + otherIncomeClubRows.reduce((sum, row) => sum + row.amount, 0),
  );
  // The adjustments fold into the add / less sums (Legacy getFullClaculation, otc:599-640).
  const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0);
  const addTotal = store.adj ? money2(sum(addRows)) + money2(sum(addAdjRows)) : sum(addRows);
  const subTotal = store.adj ? money2(sum(subRows)) + money2(sum(lessAdjRows)) : sum(subRows);

  const taxApplicable = Number(payload.taxApplicable || payload.rdoTaxApplicable || 2) || 2;
  const gstVat = Number(payload.gstVat || payload.rdoGSTVAT || 1) || 1;
  const postedGst = {
    sgstPercent: parseAmount(payload.sgstPercent || payload.txtSGST),
    cgstPercent: parseAmount(payload.cgstPercent || payload.txtCGST),
    igstPercent: parseAmount(payload.igstPercent || payload.txtIGST),
  };
  const { sgstPercent, cgstPercent, igstPercent } = store.legacyTax ? legacyGstPercents(postedGst) : postedGst;
  const vatPercent = parseAmount(payload.vatPercent || payload.txtVAT);

  const computed = computePayable({
    grossAmt,
    clubTotal,
    addTotal,
    subTotal,
    taxApplicable,
    gstVat,
    sgstPercent,
    cgstPercent,
    igstPercent,
    vatPercent,
    legacyTax: Boolean(store.legacyTax),
  });

  const trust = !store.serverTotals;
  const netPayable = trust && payload.netPayable != null && payload.netPayable !== ''
    ? money2(payload.netPayable || payload.txtNetAmtPayable)
    : computed.netPayable;
  const netPayableTax = trust && payload.netPayableTax != null && payload.netPayableTax !== ''
    ? money2(payload.netPayableTax || payload.txtAmtPayableWithTax)
    : computed.netPayableTax;
  const posted = (value, own) => (trust && value != null ? money2(value) : own);
  const sgstAmount = posted(payload.sgstAmount, computed.sgstAmount);
  const cgstAmount = posted(payload.cgstAmount, computed.cgstAmount);
  const igstAmount = posted(payload.igstAmount, computed.igstAmount);
  const vatAmount = posted(payload.vatAmount, computed.vatAmount);

  const present = {
    shipOwner,
    invoiceNo,
    invoiceDate,
    invType,
    atten: str(payload.atten || payload.txtAttenName),
    exchangeRate: str(payload.exchangeRate ?? payload.txtExchangeRate),
    exchangeDate,
    exchangeCurrency: str(payload.exchangeCurrency || payload.selExchangeCurrency),
    paymentTerms: str(payload.paymentTerms || payload.txtPaymentTerms),
    bank: str(payload.nob || payload.selNOB || payload.bank),
  };
  for (const field of store.required) {
    if (!present[field]) {
      throw Object.assign(new Error(`${REQUIRED_LABELS[field]} is required.`), { status: 400 });
    }
  }

  const status = Number(payload.status ?? payload.txtStatus ?? 0);
  if (!Number.isFinite(status) || status < 0) {
    throw Object.assign(new Error('Invalid status.'), { status: 400 });
  }

  let approvers = parseApprovers(payload.selApprovers || payload.approvers);
  if (status === 1 && !approvers.length) {
    throw Object.assign(new Error('Please select Level 1 Approvers first.'), { status: 400 });
  }

  const paymentStatus = str(payload.paymentStatus || payload.payment_status || 'payment_payable')
    || 'payment_payable';
  const nob = str(payload.nob || payload.selNOB);
  const upload = str(payload.upload || payload.UPLOAD || payload.attachment || '');
  const uploadName = str(payload.uploadName || payload.UPLOAD_NAME || payload.attachmentName || '');
  const remarks = str(payload.remarks || payload.description || payload.txtDesc);
  const atten = str(payload.atten || payload.txtAttenName);
  const paymentTerms = str(payload.paymentTerms || payload.txtPaymentTerms);
  const exchangeCurrency = str(payload.exchangeCurrency || payload.selExchangeCurrency || 'USD') || 'USD';
  const exchangeRate = parseAmount(payload.exchangeRate || payload.txtExchangeRate || 1);
  const manualVendorName = str(payload.manualVendorName || payload.txtManualVendorName);

  let existingRow = await findDraftInvoice(pool, store, {
    invoiceId: str(payload.invoiceId || payload.txtInvoiceid),
    comId,
    key: ctx,
  });

  if (!existingRow && store.fallbackByInvoiceNo) {
    const draftKey = str(payload.draftInvoiceNo || payload.txtDNote1);
    if (draftKey) {
      const [[byMsg]] = await pool.query(
        `SELECT * FROM ${store.master}
         WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
           AND VENDOR = ? AND ${store.cols.invoiceNo} = ? AND ${store.cols.ident} = ?
         LIMIT 1`,
        [comId, MODULE_ID, COMPANY_ID, vendorId, draftKey, ident],
      ).catch(() => [[null]]);
      existingRow = byMsg || null;
    }
  }

  if (existingRow && store.lockApproved && Number(existingRow.STATUS) >= 5) {
    throw Object.assign(new Error('This invoice is already approved and can no longer be edited.'), { status: 409 });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    let invoiceId;
    let creatorLoginId = userId;

    if (!existingRow) {
      const row = {
        COMID: comId,
        MODULEID: MODULE_ID,
        MCOMPANYID: COMPANY_ID,
        ...masterColumns(store, {
          invoiceDate, invType, bank: nob, status, invoiceNo, vendorId, grossAmt, remarks, paymentTerms,
          exchangeCurrency, exchangeRate, netPayable, ident, atten, dueDate, exchangeDate, shipOwner,
          taxApplicable, gstVat, sgstPercent, cgstPercent, igstPercent, vatPercent, netPayableTax,
          sgstAmount, cgstAmount, igstAmount, vatAmount, approvers, upload, uploadName,
          cpDate, fcaId, paymentStatus, manualVendorName, shortDesc: ctx.shortDesc,
        }),
        CREATOR: userId,
        ...store.insertColumns({ randomId: ctx.randomId }),
      };
      const names = Object.keys(row);
      const [result] = await connection.query(
        `INSERT INTO ${store.master} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
        names.map((name) => row[name]),
      );
      invoiceId = result.insertId;
    } else {
      invoiceId = existingRow[store.id];
      creatorLoginId = existingRow.CREATOR || userId;
      if (!(status === 0 || status === 1)) {
        approvers = parseApprovers(existingRow.APPROVERS);
      }

      const row = masterColumns(store, {
        invoiceDate, invType, bank: nob, status, invoiceNo, vendorId, grossAmt, remarks, paymentTerms,
        exchangeCurrency, exchangeRate, netPayable, ident, atten, dueDate, exchangeDate, shipOwner,
        taxApplicable, gstVat, sgstPercent, cgstPercent, igstPercent, vatPercent, netPayableTax,
        sgstAmount, cgstAmount, igstAmount, vatAmount, approvers, upload, uploadName,
        cpDate: cpDate || existingRow.CPDATE || '1970-01-01',
        fcaId: fcaId || existingRow.FCAID,
        paymentStatus, manualVendorName, shortDesc: ctx.shortDesc,
      });
      const names = Object.keys(row);
      await connection.query(
        `UPDATE ${store.master} SET ${names.map((name) => `${name} = ?`).join(', ')} WHERE ${store.id} = ?`,
        [...names.map((name) => row[name]), invoiceId],
      );

      await deleteInvoiceSlaves(connection, store, invoiceId);
    }

    await insertInvoiceSlaves(connection, store, invoiceId, {
      addRows,
      subRows,
      demClubRows,
      otherIncomeClubRows,
      addAdjRows,
      lessAdjRows,
    });

    await connection.commit();

    const vesselName = await adapter.vesselName(pool, comId);
    const redirectUrl = adapter.redirectUrl(store, payload, ctx);

    await fireOtherInvoiceAlerts(pool, store, {
      invoiceId,
      status,
      pType: ident,
      invoiceNo,
      vesselName,
      creatorLoginId,
      approvers,
      userId,
      redirectUrl,
    });
    await dbLogRecentWork(userId, adapter.recentWork({ invoiceNo, invoiceId, invType, ident }, !existingRow, store));

    return {
      msg: 0,
      invoiceId,
      comId,
      invType,
      pType: ident,
      status,
      netPayable,
      netPayableTax,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbSaveOtherInvoice(payload = {}, options = {}, profile = 'spot') {
  return saveOtherInvoiceOn(getPool(), getOtherInvoiceStore(profile), payload, options);
}

export async function receiveOtherInvoicePaymentOn(pool, store, invoiceId, {
  amount,
  paymentDate,
  remarks = '',
  upload = '',
  uploadName = '',
} = {}, userId = appContext.userId) {
  const id = str(invoiceId);
  if (!id) throw Object.assign(new Error('Invoice id is required.'), { status: 400 });

  const total = money2(amount);
  if (!(total > 0)) {
    throw Object.assign(new Error('Payment amount is required.'), { status: 400 });
  }
  const sqlDate = parseDmyToSqlDate(paymentDate);
  if (!sqlDate) {
    throw Object.assign(new Error('Payment date is required.'), { status: 400 });
  }
  if (store.receipt.remarksRequired && !str(remarks)) {
    throw Object.assign(new Error('Payment remarks are required.'), { status: 400 });
  }

  const [result] = await pool.query(
    `UPDATE ${store.master}
     SET P_REMARKS = ?, P_AMT = ?, P_DATE = ?,
         ATTACHMENTS = ?, ATTACHMENTS_NAME = ?, ACC_USER = ?${store.receipt.setPaymentStatus ? ",\n         PAYMENT_STATUS = 'payment_payable'" : ''}
     WHERE ${store.id} = ? AND MODULEID = ? AND MCOMPANYID = ? AND ${store.receipt.statusSql}`,
    [
      str(remarks),
      total,
      sqlDate,
      str(upload),
      str(uploadName),
      userId,
      id,
      MODULE_ID,
      COMPANY_ID,
    ],
  );
  if (!result.affectedRows) {
    throw Object.assign(new Error('Invoice not found or cancelled.'), { status: 404 });
  }

  await inactiveUserAlerts(pool, store.alertIdentify, id);
  return { msg: 3, invoiceId: id, amount: total };
}

export async function dbReceiveOtherInvoicePayment(invoiceId, body = {}, userId = appContext.userId, profile = 'spot') {
  return receiveOtherInvoicePaymentOn(getPool(), getOtherInvoiceStore(profile), invoiceId, body, userId);
}

/** Cancel: STATUS 8 on the original and a STATUS 8 Credit copy of it (deleteOtherTCInvoiceRecords). */
export async function cancelOtherInvoiceOn(pool, store, invoiceId, userId = appContext.userId) {
  const id = str(invoiceId);
  if (!id) throw Object.assign(new Error('Invoice id is required.'), { status: 400 });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[row]] = await connection.query(
      `SELECT * FROM ${store.master} WHERE ${store.id} = ? LIMIT 1`,
      [id],
    );
    if (!row) {
      throw Object.assign(new Error('Invoice not found.'), { status: 404 });
    }
    if (Number(row.STATUS) === 8) {
      throw Object.assign(new Error('Invoice already cancelled.'), { status: 400 });
    }
    if (store.cancel.requireStatus != null && Number(row.STATUS) !== store.cancel.requireStatus) {
      throw Object.assign(new Error('Only approved invoices can be cancelled.'), { status: 400 });
    }

    const copy = { ...Object.fromEntries(store.cancel.copyColumns.map((col) => [col, row[col]])),
      [store.cols.invType]: 'Credit',
      STATUS: 8 };
    const names = Object.keys(copy);
    const [insertResult] = await connection.query(
      `INSERT INTO ${store.master} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
      names.map((name) => copy[name]),
    );

    const creditId = insertResult.insertId;
    const { table, cost } = store.lines;
    const [slaves] = await connection.query(
      `SELECT DESCRIPTION, AMOUNT, IDENTIFY${cost ? ', ORC_ID' : ''} FROM ${table} WHERE INVOICEID = ?`,
      [id],
    );
    for (const slave of slaves || []) {
      await connection.query(
        `INSERT INTO ${table} (INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY${cost ? ', ORC_ID' : ''})
         VALUES (?, ?, ?, ?${cost ? ', ?' : ''})`,
        [creditId, slave.DESCRIPTION, slave.AMOUNT, slave.IDENTIFY, ...(cost ? [slave.ORC_ID] : [])],
      );
    }
    if (store.adj && store.cancel.copyAdj) {
      const [adjRows] = await connection.query(
        `SELECT DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL
         FROM ${store.adj.table} WHERE INVOICEID = ? ORDER BY ${store.adj.pk}`,
        [id],
      );
      for (const adj of adjRows || []) {
        await connection.query(
          `INSERT INTO ${store.adj.table}
             (INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID, FIXTURE_NO, VESSEL)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [creditId, adj.DESCRIPTION, adj.AMOUNT, adj.IDENTIFY, adj.ORC_ID, adj.FIXTURE_NO, adj.VESSEL],
        );
      }
    }

    await connection.query(
      `UPDATE ${store.master} SET STATUS = 8 WHERE ${store.id} = ?`,
      [id],
    );
    await inactiveUserAlerts(connection, store.alertIdentify, id);
    await connection.commit();
    return { msg: 2, invoiceId: id, creditInvoiceId: creditId, comId: row.COMID, userId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function dbCancelOtherInvoice(invoiceId, userId = appContext.userId, profile = 'spot') {
  return cancelOtherInvoiceOn(getPool(), getOtherInvoiceStore(profile), invoiceId, userId);
}

function requireOperation(store, enabled, what) {
  if (!enabled) {
    throw Object.assign(new Error(`${what} is not available for ${store.profile} other invoices.`), { status: 404 });
  }
}

export async function dbReopenOtherInvoice(invoiceId, profile = 'spot') {
  const store = getOtherInvoiceStore(profile);
  requireOperation(store, store.reopen, 'Reopen');
  const pool = getPool();
  const id = str(invoiceId);
  if (!id) throw Object.assign(new Error('Invoice id is required.'), { status: 400 });

  const [result] = await pool.query(
    `UPDATE ${store.master}
     SET STATUS = 0, PAYMENT_STATUS = ''
     WHERE ${store.id} = ? AND MODULEID = ? AND MCOMPANYID = ?`,
    [id, MODULE_ID, COMPANY_ID],
  );
  if (!result.affectedRows) {
    throw Object.assign(new Error('Invoice not found.'), { status: 404 });
  }
  await inactiveUserAlerts(pool, store.alertIdentify, id);
  return { msg: 0, invoiceId: id };
}

export async function dbDeleteOtherInvoice(invoiceId, profile = 'spot') {
  const store = getOtherInvoiceStore(profile);
  requireOperation(store, store.hardDelete, 'Delete');
  const pool = getPool();
  const id = str(invoiceId);
  if (!id) throw Object.assign(new Error('Invoice id is required.'), { status: 400 });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query(
      `DELETE FROM ${store.master} WHERE ${store.id} = ? AND MODULEID = ? AND MCOMPANYID = ?`,
      [id, MODULE_ID, COMPANY_ID],
    );
    if (!result.affectedRows) {
      throw Object.assign(new Error('Invoice not found.'), { status: 404 });
    }
    await connection.query(`DELETE FROM ${store.lines.table} WHERE INVOICEID = ?`, [id]);
    await connection.query(`DELETE FROM ${store.clubs.table} WHERE INVOICEID = ?`, [id]);
    await connection.query(
      `DELETE FROM alert_master WHERE IDENTIFYID = ? AND IDENTIFY = ?`,
      [id, store.alertIdentify],
    ).catch(() => undefined);
    await connection.commit();
    return { msg: 2, invoiceId: id };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function dbGetSpotOtherInvoiceForPdf(pool, store, id) {
  const [[row]] = await pool.query(
    `SELECT m.*,
            vm.NAME AS VENDOR_NAME,
            vm.STREET_1, vm.CITY, vm.COUNTRY, vm.CITY_POSTAL_CODE,
            owner.NAME AS OWNER_NAME,
            vim.VESSEL_NAME, est.VOYAGE_NO
     FROM other_invoice_master m
     LEFT JOIN vendor_master vm ON vm.CODE = m.VENDOR
     LEFT JOIN vendor_master owner ON owner.CODE = m.SHIP_OWNER
     LEFT JOIN freight_cost_estimete_master est ON est.FCAID = m.FCAID
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = est.VESSEL_IMO_ID
     WHERE m.INVOICEID = ?
     LIMIT 1`,
    [id],
  );
  if (!row) {
    throw Object.assign(new Error('Invoice not found.'), { status: 404 });
  }

  const [addRows] = await pool.query(
    `SELECT DESCRIPTION, AMOUNT FROM other_invoice_slave WHERE INVOICEID = ? AND IDENTIFY = 'ADD'`,
    [id],
  ).catch(() => [[]]);
  const [subRows] = await pool.query(
    `SELECT DESCRIPTION, AMOUNT FROM other_invoice_slave WHERE INVOICEID = ? AND IDENTIFY = 'SUB'`,
    [id],
  ).catch(() => [[]]);
  const [clubRows] = await pool.query(
    `SELECT VENDORID, DEM_AMT, RANDOMID, PORT, PORTID
     FROM other_invoice_slave1
     WHERE INVOICEID = ?`,
    [id],
  ).catch(() => [[]]);

  return {
    invoiceId: String(row.INVOICEID),
    invoiceNo: str(row.MESSAGE),
    invoiceDate: blankDate(row.DATE),
    dueDate: blankDate(row.DUE_DATE),
    cpDate: blankDate(row.CPDATE),
    invType: str(row.I_TYPE),
    pType: str(row.P_TYPE),
    vendorName: str(row.VENDOR_NAME || row.VENDOR),
    vendorAddress: [row.STREET_1, row.CITY, row.COUNTRY, row.CITY_POSTAL_CODE].map(str).filter(Boolean).join(', '),
    ownerName: str(row.OWNER_NAME || row.SHIP_OWNER),
    vesselName: str(row.VESSEL_NAME),
    voyageNo: str(row.VOYAGE_NO),
    currency: str(row.EXCHANGE_CURRENCY || 'USD'),
    grossAmt: money2(row.GROSS_AMT),
    netPayable: money2(row.NET_PAYABLE),
    netPayableTax: money2(row.NET_PAYABLE_TAX),
    sgst: money2(row.SGST_PERCENT_AMOUNT),
    cgst: money2(row.CGST_PERCENT_AMOUNT),
    igst: money2(row.IGST_PERCENT_AMOUNT),
    vat: money2(row.VAT_PERCENT_AMOUNT),
    taxApplicable: Number(row.RDOTAXAPPLICABLE),
    gstVat: Number(row.RDOVATGST),
    remarks: str(row.REMARKS),
    paymentTerms: str(row.PAYMENT_TERMS),
    addRows: (addRows || []).map((r) => ({ description: str(r.DESCRIPTION), amount: money2(r.AMOUNT) })),
    subRows: (subRows || []).map((r) => ({ description: str(r.DESCRIPTION), amount: money2(r.AMOUNT) })),
    clubRows: (clubRows || []).map((r) => ({
      vendorId: str(r.VENDORID),
      amount: money2(r.DEM_AMT),
      randomId: str(r.RANDOMID),
      port: str(r.PORT),
      portId: str(r.PORTID),
    })),
  };
}

const PDF_VENDOR_COLUMNS = 'NAME, CODE, STREET_1, STREET_2, CITY, COUNTRY, CITY_POSTAL_CODE, VAT_NUMBER, PHONE, EMAILID, VENDOR_LOGO';

/** Everything PDF 68 (create_tc_other_invoice_pdf) prints. */
async function dbGetTcOtherInvoiceForPdf(pool, store, id) {
  const [[row]] = await pool.query(
    `SELECT * FROM ${store.master} WHERE ${store.id} = ? LIMIT 1`,
    [id],
  );
  if (!row) {
    throw Object.assign(new Error('Invoice not found.'), { status: 404 });
  }

  const [[tcMaster]] = await pool.query(
    `SELECT m.TC_NO, m.CP_DATE1, vim.VESSEL_NAME
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [row.COMID, MODULE_ID],
  ).catch(() => [[null]]);
  const [[vendor]] = await pool.query(
    `SELECT ${PDF_VENDOR_COLUMNS} FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [row.VENDOR],
  ).catch(() => [[null]]);
  const [[owner]] = await pool.query(
    `SELECT ${PDF_VENDOR_COLUMNS} FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [row.SHIP_OWNER],
  ).catch(() => [[null]]);
  const [[bank]] = await pool.query(
    `SELECT NAME, BANK, B_ADDRESS, AC_NO, BANK_SWIFT_CODE, IBAN_NO, IFSC FROM banking_details WHERE BD_ID = ? LIMIT 1`,
    [row.BANKINGID],
  ).catch(() => [[null]]);

  const vesselNameOf = async (imoId) => {
    if (!imoId) return '';
    const [[v]] = await pool.query(
      `SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1`,
      [imoId],
    ).catch(() => [[null]]);
    return str(v?.VESSEL_NAME);
  };

  const lines = await loadSlaveLineRows(pool, store, id);
  const adj = await loadAdjRows(pool, store, id);
  const withVessel = async (rows) => Promise.all(rows.map(async (r) => ({
    ...r,
    vesselName: await vesselNameOf(r.vessel),
  })));

  return {
    invoiceId: String(row.INVOICEID),
    invoiceNo: str(row.INVOICE_NO),
    invoiceType: str(row.INVOICE_TYPE),
    identity: str(row.INV_IDENTITY),
    shortDesc: str(row.SHORT_DESC),
    description: str(row.DESCRIPTION),
    tcNo: str(tcMaster?.TC_NO),
    cpDate: tcMaster?.CP_DATE1 ? formatDateDMY(tcMaster.CP_DATE1) : '',
    vesselName: str(tcMaster?.VESSEL_NAME),
    invoiceDate: formatDateDMY(row.INVOICE_DATE),
    dueDate: formatDateDMY(row.DUE_DATE),
    paymentTerms: str(row.PAYMENT_TERMS),
    amount: money2(row.AMOUNT),
    finalAmount: money2(row.FINAL_AMOUNT),
    netPayableTax: money2(row.NET_PAYABLE_TAX),
    exchangeRate: Number(row.EXCHANGE_RATE) || 0,
    exchangeCurrency: str(row.EXCHANGE_CURRENCY),
    taxApplicable: Number(row.RDOTAXAPPLICABLE),
    gstVat: Number(row.RDOVATGST),
    sgstPercent: parseAmount(row.SGST_PERCENT),
    cgstPercent: parseAmount(row.CGST_PERCENT),
    igstPercent: parseAmount(row.IGST_PERCENT),
    vatPercent: parseAmount(row.VAT_PERCENT),
    sgstAmount: money2(row.SGST_PERCENT_AMOUNT),
    cgstAmount: money2(row.CGST_PERCENT_AMOUNT),
    igstAmount: money2(row.IGST_PERCENT_AMOUNT),
    vatAmount: money2(row.VAT_PERCENT_AMOUNT),
    vendor: vendor || {},
    owner: owner || {},
    bank: bank || {},
    addRows: lines.addRows,
    subRows: lines.subRows,
    addAdjRows: await withVessel(adj.addAdjRows),
    lessAdjRows: await withVessel(adj.lessAdjRows),
  };
}

export async function dbGetOtherInvoiceForPdf(invoiceId, profile = 'spot') {
  const store = getOtherInvoiceStore(profile);
  const pool = getPool();
  const id = str(invoiceId);
  if (!id) throw Object.assign(new Error('Invoice id is required.'), { status: 400 });
  return store.pdf === 'tc'
    ? dbGetTcOtherInvoiceForPdf(pool, store, id)
    : dbGetSpotOtherInvoiceForPdf(pool, store, id);
}

export { computePayable, legacyGstPercents };
