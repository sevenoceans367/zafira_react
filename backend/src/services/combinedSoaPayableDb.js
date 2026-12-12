/**
 * SOC > Group Payments (Legacy "Combined SOA Payable"), Spot and TC.
 *
 * Canonical source: Bainbridge Legacy PHP.
 * - Lists: internal-user/dryout/combined_payable_soa.php, combined_payable_soa_tc.php
 * - Spot cost lines: the inline queries in addcombinedpayablesoa.php (active path, not options.php 111)
 * - TC cost lines: options.php getCombinedSOAPayableDataTC() (case 114)
 * - Save: functions_internal_user_dryout.inc.php createCombinedSOAPayable(), createCombinedSOAPayableTC(),
 *   updateCombinedSOAPayable(), updateCombinedSOAPayableTC()
 * - Detail: updatecombinedpayablesoa.php / updatecombinedpayablesoa_tc.php
 */
import fs from 'fs';
import path from 'path';
import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { attachmentPublicUrl } from '../utils/attachmentUrl.js';
import { attachmentDir } from '../utils/ticketAttachments.js';

const MODULE_ID = process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

const AUTH_COLS = Object.freeze({
  creator: 'SOA_CHK_CRETR',
  app1: 'SOA_CHK_APP_1',
  app2: 'SOA_CHK_APP_2',
  acc: 'SOA_CHK_ACC',
});

export const VARIANTS = Object.freeze({
  spot: Object.freeze({
    key: 'spot',
    masterTable: 'combined_soa_payable_master',
    requestTable: 'request_master',
    identify: 'COMBINED SOA PAYABLE',
    soaPrefix: 'SOA',
    legacyPage: 'updatecombinedpayablesoa.php',
  }),
  tc: Object.freeze({
    key: 'tc',
    masterTable: 'combined_soa_payable_master_tc',
    requestTable: 'request_mastertc',
    identify: 'COMBINED SOA PAYABLE TC',
    soaPrefix: 'SOA-TC',
    legacyPage: 'updatecombinedpayablesoa_tc.php',
  }),
});

const STATUS_LABELS = {
  0: 'Submit to Edit',
  1: 'Level 1 Approval Pending',
  2: 'Sent for Review To Creator',
  3: 'Level 2 Approval Pending',
  4: 'Sent for Review To Approver 1',
  5: 'Pending for Payment',
};

/** Legacy getCurrencyList(): a fixed array in Bainbridge (there is no currency master behind it). */
export const CURRENCY_OPTIONS = Object.freeze([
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

/** The Legacy list plus an older SOA's stored code when it is not in the list (e.g. 'EUR'). */
export function currencyOptionsWith(storedCurrency) {
  const options = CURRENCY_OPTIONS.map((c) => ({ ...c }));
  const code = String(storedCurrency ?? '').trim();
  if (code && !options.some((c) => c.id === code)) options.push({ id: code, name: code });
  return options;
}

/** Legacy getBusinessTypeList1(): used when business_type_master has no active rows. */
const BUSINESS_TYPE_FALLBACK = Object.freeze([
  { id: '1', name: 'Gas' },
  { id: '2', name: 'Tanker' },
  { id: '3', name: 'Dry Cargo' },
]);

const PAYMENT_STATUSES = new Set(['payment_hold', 'payment_payable']);
const TC_OSB_DESC = 'Owner side Broker';

// ---------------------------------------------------------------------------
// Pure helpers (unit tested)
// ---------------------------------------------------------------------------

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** 'spot' | 'vc' | '' → 'spot'; 'tc' → 'tc'; anything else → null. */
export function normalizeVariant(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === '' || v === 'spot' || v === 'vc') return 'spot';
  if (v === 'tc') return 'tc';
  return null;
}

export function detailPath(variant, soaId) {
  return `/internal-user/vc/group-payments/${variant}/${soaId}`;
}

function str(value) {
  if (value == null) return '';
  return String(value).trim();
}

/** Number or 0; strips thousands separators. */
export function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

/** Legacy getCheckNullVal / getCheckNullValue: '', NaN, Infinity → 0. */
export function checkNullVal(value) {
  const raw = String(value ?? '').replace(/,/g, '').trim();
  if (raw === '' || raw === 'NaN' || raw === 'Infinity') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

export function isNumeric(value) {
  const raw = String(value ?? '').replace(/,/g, '').trim();
  return raw !== '' && Number.isFinite(Number(raw));
}

/** Largest absolute values the DECIMAL columns accept: amounts decimal(16,2), rates decimal(12,5). */
const MAX_AMOUNT = 99999999999999.99;
const MAX_RATE = 9999999.99999;
/** request_master(tc).UPLOAD / PAYMENT_NO are varchar(500). */
const MAX_UPLOAD_CHARS = 500;
const MAX_PAYMENT_NO_CHARS = 500;
const CURRENCY_IDS = new Set(CURRENCY_OPTIONS.map((c) => c.id));

function checkAmount(errors, value, label, { allowBlank = true } = {}) {
  if (!str(value)) {
    if (!allowBlank) errors.push(`${label} is required.`);
    return;
  }
  if (!isNumeric(value)) errors.push(`${label} must be a number.`);
  else if (Math.abs(parseAmount(value)) > MAX_AMOUNT) errors.push(`${label} is too large.`);
}

/**
 * Shared header checks: currency from the Legacy list, rate 0..MAX_RATE (blank is stored as 0, Legacy).
 * An older SOA may hold a code outside today's list (e.g. 'EUR'); it may be kept unchanged.
 */
function checkExchange(errors, payload, { storedCurrency = '' } = {}) {
  const currency = str(payload.selExchangeCurrency);
  if (!currency) errors.push('Exchange Currency is required.');
  else if (!CURRENCY_IDS.has(currency) && currency !== str(storedCurrency)) {
    errors.push('Exchange Currency is not in the list.');
  }
  if (str(payload.txtExchangeDate) && !parseDmyToSql(payload.txtExchangeDate)) {
    errors.push('Exchange Date must be dd-mm-yyyy.');
  }
  if (str(payload.txtExchangeRate)) {
    if (!isNumeric(payload.txtExchangeRate)) errors.push('Exchange Rate must be a number.');
    else if (parseAmount(payload.txtExchangeRate) < 0) errors.push('Exchange Rate cannot be negative.');
    else if (parseAmount(payload.txtExchangeRate) > MAX_RATE) errors.push('Exchange Rate is too large.');
  }
}

/** Display names are stored comma-separated (Legacy), so a comma inside a name would shift the list. */
export function safeUploadName(name) {
  return String(name ?? '').replace(/,/g, ' ').trim() || 'file';
}

/**
 * dd-mm-yyyy (the form format) or yyyy-mm-dd → yyyy-mm-dd; empty or invalid → null.
 * Legacy turns an empty date into 1970-01-01; v5 stores NULL (strict mode, decided).
 */
export function parseDmyToSql(value) {
  const raw = str(value);
  if (!raw) return null;
  let y;
  let m;
  let d;
  let match = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) {
    [, d, m, y] = match;
  } else {
    match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!match) return null;
    [, y, m, d] = match;
  }
  const yi = Number(y);
  const mi = Number(m);
  const di = Number(d);
  const date = new Date(Date.UTC(yi, mi - 1, di));
  if (date.getUTCFullYear() !== yi || date.getUTCMonth() !== mi - 1 || date.getUTCDate() !== di) return null;
  return `${y}-${String(mi).padStart(2, '0')}-${String(di).padStart(2, '0')}`;
}

/** DATE/varchar value → yyyy-mm-dd or null (zero / 1970 dates → null). */
export function toSqlDateOrNull(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime()) || value.getFullYear() < 1971) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const raw = str(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match || raw.startsWith('0000') || raw.startsWith('1970-01-01')) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** Date → dd-mm-yyyy; empty, zero and 1970-01-01 → '' (Legacy hides 01-01-1970). */
export function formatDmy(value) {
  const sql = toSqlDateOrNull(value);
  if (!sql) return '';
  const [y, m, d] = sql.split('-');
  return `${d}-${m}-${y}`;
}

export function mapCombinedSoaPayableStatus(status) {
  const code = Number(status);
  const label = STATUS_LABELS[code] || 'Paid';
  let tone = 'success';
  if (code === 1 || code === 3) tone = 'warning';
  else if (label !== 'Paid') tone = 'danger';
  return { statusCode: code, statusLabel: label, statusTone: tone };
}

/**
 * Legacy getMessageNumberForCombinedSOAPayable(TC): serial padded to 4 digits
 * (longer serials are kept as is), suffixed with the current year.
 */
export function formatSoaNumber(variant, serial, year) {
  const prefix = variant === 'tc' ? VARIANTS.tc.soaPrefix : VARIANTS.spot.soaPrefix;
  const s = String(serial);
  return `${prefix}-${s.length <= 4 ? s.padStart(4, '0') : s}-${year}`;
}

/** MAX(SOA_SERIAL_NO) + 1 for the year, 1 when the year has none. */
export function nextSoaSerial(maxSerial) {
  const n = Number(maxSerial);
  return Number.isFinite(n) && maxSerial != null ? n + 1 : 1;
}

/**
 * Buttons on updatecombinedpayablesoa(_tc).php. First matching branch wins:
 * 1. status 0/2 and creator: Submit to edit (0), Send for Approval (5 / 4 / 1)
 * 2. status 1/4 and Level 1: Send for Review (2), Submit & Approve (5 without Level 2 users, else 3)
 * 3. status 3 and Level 2: Send for Review (2 without Level 1 users, else 4), Submit & Approve (5)
 * 4. status 5 and accounts: Approve (6, Paid)
 * 5. otherwise read-only.
 * Note: Legacy tests empty(getUsersWithAuthority()), which is never empty (explode of NULL gives ['']),
 * so its "no approvers" branches never fire. The plan ports the intended rule (count of users).
 * Deviation: with Level 2 users but no Level 1 users, Legacy's branch sends to 4 (Sent for Review To
 * Approver 1), which no one can act on. v5 sends straight to Level 2 (3) instead.
 */
export function resolveWorkflowActions({ status, auth = {}, hasApp1 = true, hasApp2 = true } = {}) {
  const stage = Number(status);
  if ((stage === 0 || stage === 2) && auth.creator) {
    let send = 1;
    if (!hasApp1 && !hasApp2) send = 5;
    else if (!hasApp1 && hasApp2) send = 3;
    return [
      { status: 0, label: 'Submit to edit', tone: 'primary' },
      { status: send, label: 'Send for Approval', tone: 'warning' },
    ];
  }
  if ((stage === 1 || stage === 4) && auth.approver1) {
    return [
      { status: 2, label: 'Send for Review', tone: 'primary' },
      { status: hasApp2 ? 3 : 5, label: 'Submit & Approve', tone: 'warning' },
    ];
  }
  if (stage === 3 && auth.approver2) {
    return [
      { status: hasApp1 ? 4 : 2, label: 'Send for Review', tone: 'primary' },
      { status: 5, label: 'Submit & Approve', tone: 'warning' },
    ];
  }
  if (stage === 5 && auth.accounts) {
    return [{ status: 6, label: 'Approve', tone: 'warning' }];
  }
  return [];
}

export function splitCsv(value) {
  return str(value).split(',').map((part) => part.trim()).filter(Boolean);
}

export function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (value != null && typeof value === 'object') return null;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return [];
}

/**
 * keepAttachments field: undefined = not sent (caller keeps every stored file); otherwise it must be
 * a JSON array of stored file names (or { file } objects). null, blank text, non-arrays and bad
 * entries return null so the caller answers 400 instead of clearing links.
 */
export function parseKeepList(value) {
  if (value === undefined) return undefined;
  let list = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;
  const files = [];
  for (const entry of list) {
    const file = typeof entry === 'string' ? entry : (entry && typeof entry === 'object' ? entry.file : null);
    if (typeof file !== 'string' || !file.trim()) return null;
    files.push(file.trim());
  }
  return files;
}

/** Stored "a,b" + names "x,y" → [{file,name,url}]. */
export function mapAttachments(files, names) {
  const fileList = String(files ?? '').split(',').map((f) => f.trim());
  const nameList = String(names ?? '').split(',').map((n) => n.trim());
  const out = [];
  fileList.forEach((file, index) => {
    if (!file) return;
    out.push({ file, name: nameList[index] || file, url: attachmentPublicUrl(file) });
  });
  return out;
}

/**
 * Keep the stored attachments whose file name is in `keep`, then append the new uploads.
 * Returns the comma lists Legacy stores in UPLOAD / UPLOAD_NAME (or ATTACHMENTS / ATTACHMENTS_NAME).
 */
export function mergeAttachments({ storedFiles = '', storedNames = '', keep = [], uploaded = [] } = {}) {
  const keepSet = new Set((keep || []).map((k) => str(typeof k === 'object' ? k?.file : k)).filter(Boolean));
  const kept = mapAttachments(storedFiles, storedNames).filter((a) => keepSet.has(a.file));
  const files = [...kept.map((a) => a.file), ...uploaded.map((f) => f.filename)];
  const names = [...kept.map((a) => a.name), ...uploaded.map((f) => safeUploadName(f.originalname))];
  return { files: files.join(','), names: names.join(',') };
}

/** Port name as getPortNameBasedOnIDForCoa(): "PortName (COUNTRY_KEY)". */
export function formatPortName(portName, countryKey) {
  return `${portName ?? ''} (${countryKey ?? ''})`;
}

/** TC slave2 EXPENSETYPEID label (options.php 114). */
export function tcExpenseTypeLabel(expenseTypeId) {
  const n = Number(expenseTypeId);
  if (n === 1) return 'Charterer';
  if (n === 2) return 'Shipowner';
  return 'Technical';
}

function amountString(value) {
  if (value == null) return '';
  return String(value).trim();
}

/** Identity of a cost line, used to match a submitted line to the server's own list. */
export function costLineIdentity(variant, line = {}) {
  if (variant === 'tc') {
    return ['tc', str(line.comId), str(line.tcSlave), str(line.mainTcSlave), str(line.descId)].join('|');
  }
  return [
    'spot',
    str(line.comId),
    str(line.costType),
    str(line.nameId),
    str(line.gradeId),
    str(line.port),
    str(line.vendor),
  ].join('|');
}

/**
 * Spot add-page rows (addcombinedpayablesoa.php) from the query results, in Legacy order:
 * bunkers, brokerage, ORC, OSB, then per port-cost row LP, LP-OPA, DP-OPA, DP, TP/BP.
 */
export function buildSpotCostLines({
  vendorCode,
  bunkers = [],
  brokerage = [],
  orc = [],
  osb = [],
  ports = [],
} = {}) {
  const lines = [];
  const push = (line) => {
    lines.push({
      key: `L${lines.length + 1}`,
      tcSlave: '',
      mainTcSlave: '',
      descId: '',
      ...line,
    });
  };
  const base = (row) => ({
    comId: str(row.COMID),
    voyageNo: str(row.VOYAGE_NO),
    vessel: str(row.VESSEL_NAME),
  });

  for (const row of bunkers) {
    push({
      ...base(row),
      costDesc: `${row.GRADE_NAME ?? ''} Nett`,
      costType: 'Bunkers Nett Supply',
      nameId: '2',
      gradeId: str(row.BUNKERGRADEID),
      accountType: 'Final',
      port: '',
      vendor: str(row.VENDORID),
      estimated: amountString(row.COST),
    });
  }
  for (const row of brokerage) {
    push({
      ...base(row),
      costDesc: 'Brokerage Commission',
      // Legacy shows "Bunkers Nett Supply" as the visible type here but stores
      // "Operational Costs (Others)"; v5 shows the stored NAME (decided).
      costType: 'Operational Costs (Others)',
      nameId: '3',
      gradeId: '0',
      accountType: 'Final',
      port: '',
      vendor: str(row.VENDORID),
      estimated: amountString(row.BROKAGE_AMT),
    });
  }
  for (const row of orc) {
    push({
      ...base(row),
      costDesc: str(row.ORC_NAME),
      costType: 'Operational Costs',
      nameId: '3',
      gradeId: str(row.RANDOMID),
      accountType: 'Final',
      port: '',
      vendor: str(row.VENDORID),
      estimated: amountString(row.RAW_AMOUNT),
    });
  }
  for (const row of osb) {
    push({
      ...base(row),
      costDesc: 'OSB',
      costType: 'Owners Side brokerage',
      nameId: '13',
      gradeId: '1771',
      accountType: 'Interim',
      port: '',
      vendor: str(row.SEL_BROK_VEN),
      estimated: amountString(row.HIERAGE_BROKER_AMT),
    });
  }
  for (const row of ports) {
    const fromPort = formatPortName(row.FROM_PORT_NAME, row.FROM_PORT_COUNTRY);
    const toPort = formatPortName(row.TO_PORT_NAME, row.TO_PORT_COUNTRY);
    if (parseAmount(row.LOAD_PORT_COST) > 0 && str(row.PORT_COSTLP_VENDOR) === vendorCode) {
      push({
        ...base(row),
        costDesc: fromPort,
        costType: 'Load Port Costs',
        nameId: '5',
        gradeId: str(row.FROM_PORT),
        accountType: 'Final',
        port: 'Load',
        vendor: str(row.PORT_COSTLP_VENDOR),
        estimated: amountString(row.LOAD_PORT_COST),
      });
    }
    if (str(row.LP_OPA_VENDOR) === vendorCode) {
      push({
        ...base(row),
        costDesc: `${fromPort}-OPA`,
        costType: 'OPA FEE',
        nameId: '5',
        gradeId: str(row.FROM_PORT),
        accountType: 'Final',
        port: 'Load',
        vendor: str(row.LP_OPA_VENDOR),
        estimated: '',
      });
    }
    if (str(row.DP_OPA_VENDOR) === vendorCode) {
      push({
        ...base(row),
        costDesc: `${toPort}-OPA`,
        costType: 'OPA FEE',
        nameId: '5',
        gradeId: str(row.TO_PORT),
        accountType: 'Final',
        port: 'Discharge',
        vendor: str(row.DP_OPA_VENDOR),
        estimated: '',
      });
    }
    if (parseAmount(row.DISC_PORT_COST) > 0 && str(row.PORT_COSTDP_VENDOR) === vendorCode) {
      push({
        ...base(row),
        costDesc: toPort,
        costType: 'Discharge Port Costs',
        nameId: '5',
        gradeId: str(row.TO_PORT),
        accountType: 'Final',
        port: 'Discharge',
        vendor: str(row.PORT_COSTDP_VENDOR),
        estimated: amountString(row.DISC_PORT_COST),
      });
    }
    if (parseAmount(row.TRANSIT_PORT_COST) > 0 && str(row.PORT_COSTTP_VENDOR) === vendorCode) {
      const bunkering = str(row.CHK_MAND) === 'BP';
      push({
        ...base(row),
        costDesc: fromPort,
        costType: bunkering ? 'Bunkering Port Costs' : 'Transit Port Costs',
        nameId: '5',
        gradeId: str(row.FROM_PORT),
        accountType: 'Final',
        port: bunkering ? 'Bunkering' : 'Transit',
        vendor: str(row.PORT_COSTTP_VENDOR),
        estimated: amountString(row.TRANSIT_PORT_COST),
      });
    }
  }
  return lines;
}

/** One TC line (options.php 114): other expense (slave2) or OSB (tc_estimate_slave2). */
export function buildTcCostLine({ index, compare, expense, osb }) {
  const common = {
    key: `L${index}`,
    comId: str(compare.COMID),
    voyageNo: str(compare.TC_NO),
    vessel: str(compare.VESSEL_NAME),
    nameId: '',
    gradeId: '',
    accountType: '',
    port: '',
  };
  if (osb) {
    return {
      ...common,
      costDesc: TC_OSB_DESC,
      costType: 'OSB',
      vendor: str(osb.BRO_COMM_VENDOR),
      estimated: amountString(osb.BROKERAGE_COMM_AMT),
      tcSlave: str(osb.TC_SLAVE),
      mainTcSlave: str(osb.MAIN_TC_SLAVE),
      descId: TC_OSB_DESC,
    };
  }
  return {
    ...common,
    costDesc: str(expense.DESCRIPTION),
    costType: tcExpenseTypeLabel(expense.EXPENSETYPEID),
    vendor: str(expense.OTHER_EXP_VENDOR),
    estimated: amountString(expense.OTHER_AMT),
    tcSlave: str(expense.TC_SLAVE),
    mainTcSlave: str(expense.MAIN_TC_SLAVE),
    descId: str(expense.DESCRIPTION),
  };
}

/**
 * Create-form validation (addcombinedpayablesoa(_tc).php getSelect + jQuery validate):
 * vendor, Payment/SOA date and banking required; at least one line; each selected line
 * needs Payment No, Actual Amount and Remarks.
 */
export function validateCreatePayload(payload = {}) {
  const errors = [];
  if (!str(payload.selVendor)) errors.push('Vendor is required.');
  if (!str(payload.txtPaymentDate)) errors.push('Payment/SOA Date is required.');
  else if (!parseDmyToSql(payload.txtPaymentDate)) errors.push('Payment/SOA Date must be dd-mm-yyyy.');
  checkExchange(errors, payload);
  if (!str(payload.selBankingDetails)) errors.push('Banking Details are required.');
  if (!Array.isArray(payload.lines)) {
    errors.push('Cost lines are malformed.');
    return errors;
  }
  const lines = payload.lines;
  if (!lines.length) errors.push('Please select at least one record.');
  lines.forEach((line, i) => {
    const n = i + 1;
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      errors.push(`Line ${n} is malformed.`);
      return;
    }
    if (!str(line.comId)) errors.push(`Line ${n}: voyage reference is missing.`);
    if (!str(line.paymentNo)) errors.push(`Line ${n}: Payment No is required.`);
    else if (str(line.paymentNo).length > MAX_PAYMENT_NO_CHARS) errors.push(`Line ${n}: Payment No is too long.`);
    checkAmount(errors, line.actual, `Line ${n}: Actual Amount`, { allowBlank: false });
    checkAmount(errors, line.invoiceAmount, `Line ${n}: Vendor Invoice Amount`);
    if (str(line.invoiceDate) && !parseDmyToSql(line.invoiceDate)) {
      errors.push(`Line ${n}: Vendor Invoice Date must be dd-mm-yyyy.`);
    }
    if (!str(line.remarks)) errors.push(`Line ${n}: Remarks are required.`);
  });
  return errors;
}

/** Update-form validation (updatecombinedpayablesoa.php): date + banking required, approvers for Level 1. */
export function validateUpdatePayload(payload = {}, { targetStatus, paymentStatus, storedCurrency = '' } = {}) {
  const errors = [];
  if (!str(payload.txtPaymentDate)) errors.push('Payment/SOA Date is required.');
  else if (!parseDmyToSql(payload.txtPaymentDate)) errors.push('Payment/SOA Date must be dd-mm-yyyy.');
  checkExchange(errors, payload, { storedCurrency });
  if (!str(payload.selBankingDetails)) errors.push('Banking Details are required.');
  if (!PAYMENT_STATUSES.has(str(paymentStatus))) {
    errors.push('Please choose Payment Hold or Payment Payable.');
  }
  if (Number(targetStatus) === 1 && !(payload.approvers || []).length) {
    errors.push('Please select Level 1 Approvers first.');
  }
  if (!Array.isArray(payload.lines ?? [])) {
    errors.push('Cost lines are malformed.');
    return errors;
  }
  const seenReq = new Set();
  for (const [i, line] of (payload.lines || []).entries()) {
    const n = i + 1;
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      errors.push(`Line ${n} is malformed.`);
      continue;
    }
    // One entry per request row: a second entry would silently win and orphan the first one's files.
    if (seenReq.has(str(line.reqId))) errors.push(`Line ${n} repeats cost line ${str(line.reqId)}.`);
    seenReq.add(str(line.reqId));
    if (str(line.paymentNo).length > MAX_PAYMENT_NO_CHARS) errors.push(`Line ${n}: Payment No is too long.`);
    checkAmount(errors, line.actual, `Line ${n}: Actual Amount`);
    checkAmount(errors, line.invoiceAmount, `Line ${n}: Vendor Invoice Amount`);
    if (str(line.invoiceDate) && !parseDmyToSql(line.invoiceDate)) {
      errors.push(`Line ${n}: Vendor Invoice Date must be dd-mm-yyyy.`);
    }
  }
  return errors;
}

/** Recent-work text exactly as Legacy saveRecentWork(). */
export function recentWorkText(variant, action, soaNo) {
  if (action === 'create') {
    return variant === 'tc'
      ? `Combined SOA TC (${soaNo}) Payable Created Successfully.`
      : `Combined SOA (${soaNo}) Payable Created Successfully.`;
  }
  return variant === 'tc'
    ? `Combined SOA Payable TC (${soaNo}) Updated Successfully.`
    : `Combined SOA Payable (${soaNo}) Updated Successfully.`;
}

/** Alert recipients + comment for a target status (updateCombinedSOAPayable). */
export function buildAlertPlan({
  variant,
  targetStatus,
  soaNo,
  vendorName,
  userName,
  creatorId,
  approvers = [],
  app2Users = [],
  accUsers = [],
}) {
  const identify = VARIANTS[variant].identify;
  const subject = `${identify} (${soaNo} for ${vendorName})`;
  const status = Number(targetStatus);
  let recipients = [];
  let comments = '';
  if (status === 1) {
    recipients = approvers.length ? approvers : app2Users;
    comments = `${userName} sent ${subject} for Level 1 Approval`;
  } else if (status === 2) {
    recipients = creatorId ? [String(creatorId)] : [];
    comments = `${userName} sent ${subject} for Review`;
  } else if (status === 4) {
    recipients = approvers;
    comments = `${userName} sent ${subject} for Review`;
  } else if (status === 3) {
    recipients = app2Users;
    comments = `${userName} sent ${subject} for Level 2 Approval`;
  } else if (status === 5) {
    recipients = accUsers;
    comments = `${userName} Approved ${subject}`;
  }
  return {
    identify,
    comments,
    recipients: [...new Set(recipients.map((r) => str(r)).filter(Boolean))],
  };
}

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

function requirePool() {
  const pool = getPool();
  if (!pool) throw httpError(503, 'Group Payments need the database; it is not configured.');
  return pool;
}

/** Legacy getUserAuthority(): 1 only when the approval_matrix flag is 1. Errors propagate (fail closed). */
async function getUserAuthority(db, userId, col) {
  if (!userId) return false;
  const [[row]] = await db.query(
    `SELECT ${col} AS flag FROM approval_matrix WHERE MCOMPANYID = ? AND LOGINID = ? LIMIT 1`,
    [COMPANY_ID, userId],
  );
  return Number(row?.flag) === 1;
}

/** Legacy getUsersWithAuthority(): every LOGINID in approval_matrix with the flag. */
async function getUsersWithAuthority(db, col) {
  const [rows] = await db.query(
    `SELECT LOGINID FROM approval_matrix WHERE MCOMPANYID = ? AND ${col} = 1 ORDER BY LOGINID`,
    [COMPANY_ID],
  );
  return rows.map((row) => String(row.LOGINID));
}

async function getAuthContext(db, userId) {
  const [creator, approver1, approver2, accounts, app1Users, app2Users] = await Promise.all([
    getUserAuthority(db, userId, AUTH_COLS.creator),
    getUserAuthority(db, userId, AUTH_COLS.app1),
    getUserAuthority(db, userId, AUTH_COLS.app2),
    getUserAuthority(db, userId, AUTH_COLS.acc),
    getUsersWithAuthority(db, AUTH_COLS.app1),
    getUsersWithAuthority(db, AUTH_COLS.app2),
  ]);
  return {
    auth: { creator, approver1, approver2, accounts },
    hasApp1: app1Users.length > 0,
    hasApp2: app2Users.length > 0,
    app2Users,
  };
}

/** Legacy getApproverListBasedOnApprovalMatrix('SOA_CHK_APP_1'): active logins with Level 1. */
async function getApproverOptions(db) {
  const [rows] = await db.query(
    `SELECT l.LOGINID, l.CONTACT_PERSON
     FROM approval_matrix am
     INNER JOIN login l ON l.LOGINID = am.LOGINID
     WHERE am.MCOMPANYID = ? AND am.${AUTH_COLS.app1} = 1 AND l.STATUS = 1
     ORDER BY l.LOGINID`,
    [COMPANY_ID],
  );
  return rows.map((row) => ({ id: String(row.LOGINID), name: str(row.CONTACT_PERSON) || String(row.LOGINID) }));
}

async function getContactPerson(db, loginId) {
  if (!loginId) return '';
  const [[row]] = await db.query('SELECT CONTACT_PERSON FROM login WHERE LOGINID = ? LIMIT 1', [loginId]);
  return str(row?.CONTACT_PERSON);
}

/** Legacy getBankingDetailsDataWithJsonVendor(): vendor_master_slave rows for a vendor CODE. */
async function getVendorBanking(db, vendorCode) {
  if (!vendorCode) return [];
  const [rows] = await db.query(
    `SELECT s.RANDOMID, s.SLAVEID, s.NAME, s.ADDRESS, s.ACCOUNTNO, s.IBAN_NO, s.IBAN_REMARKS,
            s.BANK_NAME, s.BANK_ADDRESS, s.SWIFT_CODE, s.US_CORRES_BANK
     FROM vendor_master_slave s
     INNER JOIN vendor_master v ON v.VENDORID = s.VENDORID
     WHERE v.CODE = ?
     ORDER BY s.SLAVEID`,
    [vendorCode],
  );
  return rows.map((row) => ({
    id: str(row.RANDOMID),
    label: `${row.NAME ?? ''} - ${row.ACCOUNTNO ?? ''} - ${row.IBAN_NO ?? ''}`,
    name: str(row.NAME),
    address: str(row.ADDRESS),
    accountNo: str(row.ACCOUNTNO),
    ibanNo: str(row.IBAN_NO),
    ibanRemarks: str(row.IBAN_REMARKS),
    bankName: str(row.BANK_NAME),
    bankAddress: str(row.BANK_ADDRESS),
    swiftCode: str(row.SWIFT_CODE),
    usCorresBank: str(row.US_CORRES_BANK),
  }));
}

async function getVendorRow(db, code) {
  const [[row]] = await db.query(
    'SELECT CODE, NAME, BANKING_DETAILS FROM vendor_master WHERE CODE = ? AND MCOMPANYID = ? LIMIT 1',
    [code, COMPANY_ID],
  );
  return row || null;
}

/** Legacy getCompareEstimateData(COMID, field): latest freight_cost_estimete_master row for the COMID. */
async function getCompareEstimate(db, comId) {
  const [[row]] = await db.query(
    `SELECT m.FCAID, m.VOYAGE_NO, m.VESSEL_IMO_ID, m.TRANS_DATE, m.HIERAGE_BROKER_AMT, v.VESSEL_NAME
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.FCAID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );
  return row || null;
}

/** Legacy getLatestCostSheetIDTC + chartering_estimate_tc_master row. */
async function getLatestTcEstimate(db, comId) {
  const [[row]] = await db.query(
    `SELECT m.TCOUTID, m.TC_NO, m.VESSEL_IMO_ID, v.VESSEL_NAME
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );
  return row || null;
}

async function saveRecentWork(db, loginId, work) {
  await db.query(
    'INSERT INTO recent_work_master (LOGINID, WORK, WORK_DATE) VALUES (?, ?, NOW())',
    [loginId, work],
  );
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

const STATUS_CASE = (col) => `CASE
  WHEN ${col} = 0 THEN 'Submit to Edit'
  WHEN ${col} = 1 THEN 'Level 1 Approval Pending'
  WHEN ${col} = 2 THEN 'Sent for Review To Creator'
  WHEN ${col} = 3 THEN 'Level 2 Approval Pending'
  WHEN ${col} = 4 THEN 'Sent for Review To Approver 1'
  WHEN ${col} = 5 THEN 'Pending for Payment'
  ELSE 'Paid'
END`;

/** combined_payable_soa.php main query (voyages = DISTINCT VOYAGE_NO over every estimate of the COMIDs). */
const SPOT_LIST_SQL = `
  SELECT 'spot' AS VARIANT, a.SOAID, a.SOA_NO, a.SOA_DATE, a.STATUS, a.VENDOR,
         b.NAME AS VENDOR_NAME, c.CONTACT_PERSON AS CREATOR_NAME,
         rm_amt.SOA_AMOUNT, rm_voy.VOYAGE_NOS
  FROM combined_soa_payable_master a
  LEFT JOIN vendor_master b ON b.CODE = a.VENDOR
  LEFT JOIN login c ON c.LOGINID = a.CREATOR
  LEFT JOIN (
    SELECT SOAID, SUM(TTL_OUTSTANDINGS) AS SOA_AMOUNT FROM request_master GROUP BY SOAID
  ) rm_amt ON rm_amt.SOAID = a.SOAID
  LEFT JOIN (
    SELECT rm.SOAID, GROUP_CONCAT(DISTINCT fcem.VOYAGE_NO SEPARATOR ', ') AS VOYAGE_NOS
    FROM request_master rm
    JOIN freight_cost_estimete_master fcem ON fcem.COMID = rm.COMID
    GROUP BY rm.SOAID
  ) rm_voy ON rm_voy.SOAID = a.SOAID`;

/** combined_payable_soa_tc.php (voyages = latest TC_NO per request row, not distinct). */
const TC_LIST_SQL = `
  SELECT 'tc' AS VARIANT, a.SOAID, a.SOA_NO, a.SOA_DATE, a.STATUS, a.VENDOR,
         (SELECT b.NAME FROM vendor_master b WHERE b.CODE = a.VENDOR LIMIT 1) AS VENDOR_NAME,
         (SELECT c.CONTACT_PERSON FROM login c WHERE c.LOGINID = a.CREATOR LIMIT 1) AS CREATOR_NAME,
         (SELECT SUM(r.TTL_OUTSTANDINGS) FROM request_mastertc r WHERE r.SOAID = a.SOAID) AS SOA_AMOUNT,
         (SELECT GROUP_CONCAT(IFNULL((
             SELECT t.TC_NO FROM chartering_estimate_tc_master t
             WHERE t.COMID = r.COMID ORDER BY t.TCOUTID DESC LIMIT 1), '')
           ORDER BY r.REQ_ID SEPARATOR ', ')
          FROM request_mastertc r WHERE r.SOAID = a.SOAID) AS VOYAGE_NOS
  FROM combined_soa_payable_master_tc a`;

function listOrder(variant) {
  if (variant === 'tc') return 'ORDER BY x.SOAID ASC';
  if (variant === 'spot') return 'ORDER BY x.SOAID DESC';
  return "ORDER BY x.SOA_DATE DESC, x.SOAID DESC, x.VARIANT ASC";
}

export async function dbListCombinedSoaPayable({
  variant = 'spot',
  search = '',
  year = '',
  page = 1,
  pageSize = 50,
  mgmtUser = false,
} = {}) {
  const pool = requirePool();
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.max(1, Math.min(500, Number(pageSize) || 50));
  const offset = (safePage - 1) * safeSize;

  let source;
  if (variant === 'tc') source = TC_LIST_SQL;
  else if (variant === 'all') source = `${SPOT_LIST_SQL} UNION ALL ${TC_LIST_SQL}`;
  else source = SPOT_LIST_SQL;

  const conditions = ['1=1'];
  const params = [];
  const yearNum = Number(year);
  if (str(year) && Number.isInteger(yearNum)) {
    conditions.push('YEAR(x.SOA_DATE) = ?');
    params.push(yearNum);
  }
  const term = str(search);
  if (term) {
    const like = `%${term}%`;
    conditions.push(`(
      x.SOA_NO LIKE ?
      OR DATE_FORMAT(x.SOA_DATE, '%d-%m-%Y') LIKE ?
      OR x.VENDOR_NAME LIKE ?
      OR CAST(IFNULL(x.SOA_AMOUNT, 0) AS CHAR) LIKE ?
      OR x.CREATOR_NAME LIKE ?
      OR x.VOYAGE_NOS LIKE ?
      OR ${STATUS_CASE('x.STATUS')} LIKE ?
    )`);
    params.push(like, like, like, like, like, like, like);
  }
  const where = conditions.join(' AND ');

  const [[countRow]] = await pool.query(
    `SELECT COUNT(*) AS total FROM (${source}) x WHERE ${where}`,
    params,
  );
  const [rows] = await pool.query(
    `SELECT x.* FROM (${source}) x WHERE ${where} ${listOrder(variant)} LIMIT ? OFFSET ?`,
    [...params, safeSize, offset],
  );
  const [yearRows] = await pool.query(
    `SELECT DISTINCT y FROM (
       SELECT YEAR(SOA_DATE) AS y FROM combined_soa_payable_master
       UNION SELECT YEAR(SOA_DATE) AS y FROM combined_soa_payable_master_tc
     ) years WHERE y IS NOT NULL ORDER BY y DESC`,
  );

  const records = rows.map((row, index) => {
    const status = mapCombinedSoaPayableStatus(row.STATUS);
    const rowVariant = row.VARIANT === 'tc' ? 'tc' : 'spot';
    return {
      index: offset + index + 1,
      variant: rowVariant,
      soaId: Number(row.SOAID),
      soaNo: str(row.SOA_NO),
      soaDate: formatDmy(row.SOA_DATE),
      vendor: str(row.VENDOR_NAME),
      vendorCode: str(row.VENDOR),
      // Legacy prints 0 when the SOA has no request rows (SUM is NULL); "0.00" is shown as is.
      soaAmount: row.SOA_AMOUNT != null ? String(row.SOA_AMOUNT) : '0',
      creator: str(row.CREATOR_NAME),
      voyageNumbers: row.VOYAGE_NOS == null ? '' : String(row.VOYAGE_NOS),
      statusCode: status.statusCode,
      statusLabel: status.statusLabel,
      statusTone: status.statusTone,
      canReopen: Boolean(mgmtUser) && status.statusCode !== 0,
      detailPath: detailPath(rowVariant, row.SOAID),
    };
  });

  return {
    records,
    recordsTotal: Number(countRow?.total || 0),
    page: safePage,
    pageSize: safeSize,
    years: yearRows.map((r) => Number(r.y)),
  };
}

export async function dbGetCombinedSoaPayableCreatorAccess(userId) {
  const pool = requirePool();
  try {
    return await getUserAuthority(pool, userId, AUTH_COLS.creator);
  } catch (error) {
    console.error('combinedSoaPayable creator check failed', error);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

/** Legacy getYearList() (Spot, freight estimates) / getYearListTC() (TC estimates) + current year. */
async function getYearOptions(db, variant) {
  const sql = variant === 'tc'
    ? `SELECT DISTINCT YEAR(UPDATE_ON_DATE) AS y FROM chartering_estimate_tc_master
       WHERE UPDATE_ON_DATE IS NOT NULL ORDER BY y DESC`
    : `SELECT DISTINCT YEAR(ADD_ON_DATE) AS y FROM freight_cost_estimete_master
       WHERE ADD_ON_DATE IS NOT NULL ORDER BY y DESC`;
  const [rows] = await db.query(sql);
  const years = rows.map((r) => Number(r.y)).filter((y) => Number.isInteger(y) && y > 0);
  const current = new Date().getFullYear();
  if (!years.includes(current)) years.push(current);
  return years;
}

async function getBusinessTypes(db) {
  const [rows] = await db.query(
    'SELECT BUSINESSTYPEID, NAME FROM business_type_master WHERE STATUS = 1 ORDER BY NAME',
  );
  if (!rows.length) return BUSINESS_TYPE_FALLBACK.map((t) => ({ ...t }));
  return rows.map((row) => ({ id: String(row.BUSINESSTYPEID), name: str(row.NAME) }));
}

export async function dbGetGroupPaymentLookups({ variant = 'spot', userId } = {}) {
  const pool = requirePool();
  const [vendorRows] = await pool.query(
    'SELECT VENDORID, NAME, CODE FROM vendor_master WHERE STATUS = 1 AND MCOMPANYID = ? ORDER BY NAME',
    [COMPANY_ID],
  );
  const [years, businessTypes, canCreate] = await Promise.all([
    getYearOptions(pool, variant),
    variant === 'tc' ? getBusinessTypes(pool) : Promise.resolve([]),
    dbGetCombinedSoaPayableCreatorAccess(userId),
  ]);
  return {
    variant,
    vendors: vendorRows.map((row) => ({
      id: str(row.CODE),
      name: `${row.NAME ?? ''} ( ${row.CODE ?? ''} )`,
      // Masters > Vendor edit id, for Create Banking Details when the vendor has no bank accounts.
      vendorId: str(row.VENDORID),
    })),
    currencies: CURRENCY_OPTIONS.map((c) => ({ ...c })),
    years,
    businessTypes,
    canCreate,
    defaults: { exchangeCurrency: 'USD', exchangeRate: '1', year: new Date().getFullYear() },
  };
}

// ---------------------------------------------------------------------------
// Cost lines
// ---------------------------------------------------------------------------

/** FCAID IN (SELECT MAX(FCAID) ... year(ADD_ON_DATE)=? GROUP BY COMID), shared by every Spot query. */
const LATEST_FCAID_FOR_YEAR = `FCAID IN (
  SELECT MAX(FCAID) FROM freight_cost_estimete_master WHERE YEAR(ADD_ON_DATE) = ? GROUP BY COMID)`;

async function loadSpotCostLines(db, vendorCode, year) {
  const [bunkers] = await db.query(
    `SELECT s.COST, s.VENDORID, s.BUNKERGRADEID, m.COMID, m.VOYAGE_NO, v.VESSEL_NAME, g.NAME AS GRADE_NAME
     FROM freight_cost_estimete_slave8 s
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = s.FCAID
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     LEFT JOIN bunker_grade_master g ON g.BUNKERGRADEID = s.BUNKERGRADEID AND g.MODULEID = ? AND g.MCOMPANYID = ?
     WHERE s.IDENTIFY = 'SUPPLY' AND s.VENDORID = ?
       AND (SELECT COUNT(*) FROM request_master r
            WHERE r.NAME = 'Bunkers Nett Supply' AND r.NAME_ID = '2'
              AND r.GRADEID = s.BUNKERGRADEID AND r.VENDOR = s.VENDORID AND r.COMID = m.COMID) = 0
       AND s.VENDORID != '' AND s.${LATEST_FCAID_FOR_YEAR}`,
    [MODULE_ID, COMPANY_ID, vendorCode, year],
  );
  const [brokerage] = await db.query(
    `SELECT s.BROKAGE_AMT, s.VENDORID, m.COMID, m.VOYAGE_NO, v.VESSEL_NAME
     FROM freight_cost_estimete_slave4 s
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = s.FCAID
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE s.VENDORID = ?
       AND (SELECT COUNT(*) FROM request_master r
            WHERE r.NAME = 'Operational Costs (Others)' AND r.NAME_ID = '3'
              AND r.GRADEID = 0 AND r.VENDOR = s.VENDORID AND r.COMID = m.COMID) = 0
       AND s.VENDORID != '' AND s.${LATEST_FCAID_FOR_YEAR}`,
    [vendorCode, year],
  );
  const [orc] = await db.query(
    `SELECT s.RAW_AMOUNT, s.VENDORID, s.RANDOMID, s.IDENTY_ID, m.COMID, m.VOYAGE_NO, v.VESSEL_NAME,
            o.NAME AS ORC_NAME
     FROM freight_cost_estimete_slave3 s
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = s.FCAID
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     LEFT JOIN owner_related_cost_master o ON o.OWNER_RCOSTID = s.IDENTY_ID AND o.MODULEID = ?
     WHERE s.IDENTIFY = 'ORC' AND s.VENDORID = ?
       AND (SELECT COUNT(*) FROM request_master r
            WHERE r.NAME = 'Operational Costs' AND r.NAME_ID = '3'
              AND r.GRADEID = s.RANDOMID AND r.VENDOR = s.VENDORID AND r.COMID = m.COMID) = 0
       AND s.VENDORID != '' AND s.${LATEST_FCAID_FOR_YEAR}`,
    [MODULE_ID, vendorCode, year],
  );
  // OSB and port costs have no "already requested" exclusion in Legacy; ported as is.
  const [osb] = await db.query(
    `SELECT m.SEL_BROK_VEN, m.COMID, m.HIERAGE_BROKER_AMT, m.VESSEL_IMO_ID, m.VOYAGE_NO, v.VESSEL_NAME
     FROM freight_cost_estimete_master m
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.SEL_BROK_VEN = ? AND m.SEL_BROK_VEN != '' AND m.${LATEST_FCAID_FOR_YEAR}`,
    [vendorCode, year],
  );
  const [ports] = await db.query(
    `SELECT s.RANDOMID, s.FROM_PORT, s.CHK_MAND, s.LOAD_PORT_COST, s.PORT_COSTLP_VENDOR, s.TO_PORT,
            s.DISC_PORT_COST, s.PORT_COSTDP_VENDOR, s.TRANSIT_PORT_COST, s.PORT_COSTTP_VENDOR,
            s.LP_OPA_VENDOR, s.DP_OPA_VENDOR, m.COMID, m.VOYAGE_NO, v.VESSEL_NAME,
            fp.PortName AS FROM_PORT_NAME, fp.COUNTRY_KEY AS FROM_PORT_COUNTRY,
            tp.PortName AS TO_PORT_NAME, tp.COUNTRY_KEY AS TO_PORT_COUNTRY
     FROM freight_cost_estimete_slave1 s
     LEFT JOIN freight_cost_estimete_master m ON m.FCAID = s.FCAID
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     LEFT JOIN port_master fp ON fp.PortId = s.FROM_PORT
     LEFT JOIN port_master tp ON tp.PortId = s.TO_PORT
     WHERE (s.PORT_COSTLP_VENDOR = ? OR s.PORT_COSTDP_VENDOR = ? OR s.PORT_COSTTP_VENDOR = ?
            OR s.LP_OPA_VENDOR = ? OR s.DP_OPA_VENDOR = ?)
       AND (s.PORT_COSTLP_VENDOR != '' OR s.PORT_COSTDP_VENDOR != '' OR s.PORT_COSTTP_VENDOR != ''
            OR s.LP_OPA_VENDOR != '' OR s.DP_OPA_VENDOR != ' ')
       AND s.${LATEST_FCAID_FOR_YEAR}`,
    [vendorCode, vendorCode, vendorCode, vendorCode, vendorCode, year],
  );
  return buildSpotCostLines({ vendorCode, bunkers, brokerage, orc, osb, ports });
}

/** options.php getCombinedSOAPayableDataTC(): fixed, final TC estimates of the business type. */
async function loadTcCostLines(db, vendorCode, businessType) {
  const [compares] = await db.query(
    `SELECT c.COMID, m.VESSEL_IMO_ID
     FROM chartering_estimate_tc_compare c
     INNER JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
     WHERE c.MODULEID = ? AND c.MCOMPANYID = ? AND c.FINAL_ID != '' AND m.FIXED = 1
       AND m.ESTIMATE_TYPE = ?`,
    [MODULE_ID, COMPANY_ID, str(businessType)],
  );
  const lines = [];
  for (const compare of compares) {
    const latest = await getLatestTcEstimate(db, compare.COMID);
    const [[vessel]] = await db.query(
      'SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1',
      [compare.VESSEL_IMO_ID],
    );
    const ctx = { COMID: compare.COMID, TC_NO: latest?.TC_NO, VESSEL_NAME: vessel?.VESSEL_NAME };
    const tcOutId = latest?.TCOUTID ?? null;
    const [expenses] = await db.query(
      `SELECT s2.EXPENSETYPEID, s2.DESCRIPTION, s2.OTHER_AMT, s2.TC_SLAVE1ID AS TC_SLAVE,
              s2.TC_SLAVE2ID AS MAIN_TC_SLAVE, s2.OTHER_EXP_VENDOR
       FROM chartering_tc_estimate_slave1 s1
       INNER JOIN chartering_estimate_tc_slave2 s2 ON s2.TC_SLAVE1ID = s1.TC_SLAVE1ID
       WHERE s1.TCOUTID = ? AND s2.STATUS = 2 AND s2.OTHER_EXP_VENDOR = ?`,
      [tcOutId, vendorCode],
    );
    for (const expense of expenses) {
      lines.push(buildTcCostLine({ index: lines.length + 1, compare: ctx, expense }));
    }
    const [osbRows] = await db.query(
      `SELECT s2.TC_SLAVE1ID AS TC_SLAVE, s2.TC_SLAVE2ID AS MAIN_TC_SLAVE, s2.BRO_COMM_VENDOR,
              s2.BROKERAGE_COMM_AMT
       FROM chartering_tc_estimate_slave1 s1
       INNER JOIN chartering_tc_estimate_slave2 s2 ON s2.TC_SLAVE1ID = s1.TC_SLAVE1ID
       WHERE s1.TCOUTID = ? AND s2.BRO_COMM_VENDOR = ?`,
      [tcOutId, vendorCode],
    );
    for (const osb of osbRows) {
      lines.push(buildTcCostLine({ index: lines.length + 1, compare: ctx, osb }));
    }
  }
  return lines;
}

export async function dbListGroupPaymentCostLines({
  variant = 'spot',
  selVendor = '',
  selYear = '',
  businessType = '',
  db = null,
} = {}) {
  // Create passes its locked connection so the check does not borrow a second pool connection.
  const pool = db || requirePool();
  const vendorCode = str(selVendor);
  if (!vendorCode) return { records: [], banking: [], variant };
  const banking = await getVendorBanking(pool, vendorCode);
  let records;
  if (variant === 'tc') {
    // Legacy reads the business type from the session; with none chosen the query matches nothing.
    records = str(businessType) ? await loadTcCostLines(pool, vendorCode, businessType) : [];
  } else {
    const year = Number(selYear) || new Date().getFullYear();
    records = await loadSpotCostLines(pool, vendorCode, year);
  }
  return { records, banking, variant };
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

function filesForField(files, field) {
  if (!field) return [];
  return (files || []).filter((f) => f.fieldname === field || f.fieldname === `${field}[]`);
}

export async function dbCreateCombinedSoaPayable({ variant = 'spot', body = {}, files = [], userId } = {}) {
  const pool = requirePool();
  if (!(await getUserAuthority(pool, userId, AUTH_COLS.creator))) {
    throw httpError(403, 'You do not have rights to create Group Payments.');
  }
  const lines = parseJsonArray(body.lines);
  if (lines === null) throw httpError(400, 'Lines must be a JSON array.');
  const payload = { ...body, lines };
  const errors = validateCreatePayload(payload);
  if (errors.length) throw httpError(400, errors.join(' '));

  const vendorCode = str(body.selVendor);
  const vendor = await getVendorRow(pool, vendorCode);
  if (!vendor) throw httpError(400, 'Vendor not found.');
  const banking = await getVendorBanking(pool, vendorCode);
  const bankingId = str(body.selBankingDetails);
  if (!banking.some((b) => b.id === bankingId)) {
    throw httpError(400, 'Banking Details do not belong to this vendor.');
  }

  // One create at a time: the availability check, the SOA number and the inserts run under a
  // named lock, so two submits of the same line cannot both pass the check. Creates queue inside
  // this process first, so waiting creates do not hold pool connections.
  return runCreateExclusive(async () => {
    const requestKey = str(body.requestKey);
    const fingerprint = createFingerprint({ variant, userId, body });
    const replay = requestKey ? recentCreates.get(requestKey) : null;
    if (replay) {
      // Same Add form submitted again (double click, retry after a lost response). The first
      // submit stored its own copies of the files; this request's copies are not needed.
      if (replay.fingerprint === fingerprint) {
        removeUploadedFiles(files);
        return replay.result;
      }
      throw httpError(409, `This form was already saved as ${replay.result.soaNo}. Open the list to see it.`);
    }

    const conn = await pool.getConnection();
    let locked = false;
    let connBroken = false;
    try {
      const [[lockRow]] = await conn.query('SELECT GET_LOCK(?, 15) AS got', [CREATE_LOCK]);
      locked = Number(lockRow?.got) === 1;
      if (!locked) throw httpError(503, 'Another group payment is being saved; please try again.');
      const result = await createUnderLock({ conn, variant, body, files, userId, lines, vendor, vendorCode, bankingId });
      if (requestKey) rememberCreate(requestKey, { fingerprint, result });
      return result;
    } catch (error) {
      if (error?.connBroken) connBroken = true;
      throw error;
    } finally {
      if (locked) {
        try {
          const [[released]] = await conn.query('SELECT RELEASE_LOCK(?) AS ok', [CREATE_LOCK]);
          if (Number(released?.ok) !== 1) connBroken = true;
        } catch {
          connBroken = true;
        }
      }
      releaseOrDestroy(conn, connBroken);
    }
  });
}

const CREATE_LOCK = 'zafira_group_payment_create';
const MAX_QUEUED_CREATES = 20;
let createQueue = Promise.resolve();
let queuedCreates = 0;

function runCreateExclusive(task) {
  if (queuedCreates >= MAX_QUEUED_CREATES) {
    return Promise.reject(httpError(503, 'Too many group payments are being saved; please try again.'));
  }
  queuedCreates += 1;
  const run = createQueue.then(task, task).finally(() => { queuedCreates -= 1; });
  createQueue = run.catch(() => undefined);
  return run;
}

/**
 * Replay protection for the Add form: the page sends one requestKey per form. A repeat of the same
 * key returns the first result instead of a second SOA. Kept in memory for a day (single API
 * process); a new form gets a new key, so a deliberate second payment still goes through.
 */
const recentCreates = new Map();
const RECENT_CREATE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RECENT_CREATES = 500;

function rememberCreate(key, entry) {
  const now = Date.now();
  for (const [k, v] of recentCreates) {
    if (now - v.at > RECENT_CREATE_TTL_MS || recentCreates.size >= MAX_RECENT_CREATES) recentCreates.delete(k);
    else break;
  }
  recentCreates.set(key, { ...entry, at: now });
}

export function createFingerprint({ variant, userId, body = {} }) {
  const { requestKey, ...rest } = body;
  const keys = Object.keys(rest).sort();
  return JSON.stringify([variant, String(userId ?? ''), keys.map((k) => [k, rest[k]])]);
}

/** Roll back; false when the connection's state is unknown (then destroy, don't pool it). */
async function rollbackQuietly(conn) {
  try {
    await conn.rollback();
    return true;
  } catch {
    return false;
  }
}

function releaseOrDestroy(conn, broken) {
  if (broken) {
    try {
      conn.destroy();
    } catch {
      /* already gone */
    }
    return;
  }
  conn.release();
}

async function createUnderLock({ conn, variant, body, files, userId, lines, vendor, vendorCode, bankingId }) {
  // Server-side copy of the add grid: a submitted line must still be offered (not already
  // requested elsewhere); its hidden fields (NAME, NAME_ID, GRADEID, PORT, ...) come from here.
  const available = (await dbListGroupPaymentCostLines({
    variant,
    selVendor: vendorCode,
    selYear: body.selYear,
    businessType: body.businessType,
    db: conn,
  })).records;
  const availableById = new Map();
  for (const line of available) {
    const id = costLineIdentity(variant, line);
    if (!availableById.has(id)) availableById.set(id, []);
    availableById.get(id).push(line);
  }
  const resolved = lines.map((line, i) => {
    const match = availableById.get(costLineIdentity(variant, line))?.shift();
    if (!match) {
      throw httpError(409, `Line ${i + 1} (${str(line.voyageNo)} ${str(line.costDesc)}) is no longer available for this vendor; reload the cost lines.`);
    }
    return { server: match, input: line };
  });

  const cfg = VARIANTS[variant];
  const soaDate = parseDmyToSql(body.txtPaymentDate);
  const exchangeDate = parseDmyToSql(body.txtExchangeDate);
  const exchangeRate = checkNullVal(body.txtExchangeRate);
  const exchangeCurrency = str(body.selExchangeCurrency);
  const remarks = str(body.txtRemarks);
  const header = mergeAttachments({ uploaded: filesForField(files, 'attach_file') });
  const year = new Date().getFullYear();
  for (const [i, { input }] of resolved.entries()) {
    const lineFiles = mergeAttachments({ uploaded: filesForField(files, str(input.fileField)) });
    if (lineFiles.files.length > MAX_UPLOAD_CHARS) {
      throw httpError(400, `Line ${i + 1}: too many attachments; attach fewer files.`);
    }
  }

  try {
    await conn.beginTransaction();
    // Legacy scans YEAR(SOA_DATE) but stamps the current year on the number, so a back-dated SOA
    // drops out of the scan and its number can be issued again. v5 scans the numbers issued for
    // the year instead (same prefix, padding and serial column).
    const [[serialRow]] = await conn.query(
      `SELECT MAX(SOA_SERIAL_NO) AS maxSerial FROM ${cfg.masterTable} WHERE SOA_NO LIKE ? FOR UPDATE`,
      [`${cfg.soaPrefix}-%-${year}`],
    );
    const serial = nextSoaSerial(serialRow?.maxSerial);
    const soaNo = formatSoaNumber(variant, serial, year);

    const [masterResult] = await conn.query(
      `INSERT INTO ${cfg.masterTable}
         (SOA_DATE, SOA_NO, SOA_SERIAL_NO, UPLOAD, UPLOAD_NAME, CREATOR, REMARKS, STATUS,
          EXCHANGE_CURRENCY, EXCHANGE_DATE, EXCHANGE_RATE, BANKING_ID, VENDOR)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      [soaDate, soaNo, serial, header.files, header.names, userId, remarks,
        exchangeCurrency, exchangeDate, exchangeRate, bankingId, vendorCode],
    );
    const soaId = masterResult.insertId;
    const bankingDetails = str(vendor.BANKING_DETAILS);
    // File names this create stores; any other upload in the request is deleted after commit.
    const boundFiles = new Set(splitCsv(header.files));

    for (const { server, input } of resolved) {
      // Spot: Legacy getCompareEstimateData() reads the latest freight estimate for the COMID.
      // TC: Legacy runs the same Spot lookup with a TC COMID, which can pick up an unrelated Spot
      // voyage. Bainbridge's stored TC rows carry no CP date and VESSELID 0, so TC writes that.
      const compare = variant === 'tc' ? null : await getCompareEstimate(conn, server.comId);
      const lineFiles = mergeAttachments({ uploaded: filesForField(files, str(input.fileField)) });
      splitCsv(lineFiles.files).forEach((f) => boundFiles.add(f));
      const actual = checkNullVal(input.actual);
      const columns = [
        'COMID', 'MODULEID', 'MCOMPANYID', 'LOGIN', 'NAME', 'NAME_ID', 'GRADEID', 'VENDOR', 'PORT',
        'ACCOUNT_TYPE', 'PAYMENT_NO', 'DATE', 'REMARKS', 'TTL_OUTSTANDINGS', 'BAL_OUTSTANDINGS',
        'REQ_TO_PAY', 'STATUS', 'CP_DATE', 'REQUESTED', 'VESSELID', 'INVOICE_AMT', 'INVOICE_DATE',
        'NET_AMT', 'UPLOAD', 'UPLOAD_NAME', 'APPROVERS', 'CREATOR', 'EXCHANGE_RATE', 'EXCHANGE_DATE',
        'EXCHANGE_CURRENCY', 'BANKING_DETAILS', 'VENDOR_SLAVEID', 'SOAID', 'ATTACHMENTS',
        'ATTACHMENTS_NAME',
      ];
      const values = [
        server.comId, MODULE_ID, COMPANY_ID, 'INTERNAL_USER',
        variant === 'tc' ? '' : server.costType,
        server.nameId,
        // TC posts no GRADEID; Legacy's '' lands as 0 in the INT column.
        server.gradeId === '' ? 0 : server.gradeId,
        vendorCode, server.port, server.accountType, str(input.paymentNo), soaDate, str(input.remarks),
        actual, actual, actual, 0,
        toSqlDateOrNull(compare?.TRANS_DATE), 0,
        variant === 'tc' ? 0 : (compare?.VESSEL_IMO_ID ?? null),
        checkNullVal(input.invoiceAmount), parseDmyToSql(input.invoiceDate), actual,
        lineFiles.files, lineFiles.names, '', userId,
        exchangeRate, exchangeDate, exchangeCurrency, bankingDetails, bankingId, soaId,
        lineFiles.files, lineFiles.names,
      ];
      if (variant === 'tc') {
        columns.push('TC_SLAVE', 'MAIN_TC_SLAVE', 'DESCID');
        values.push(server.tcSlave || null, server.mainTcSlave || null, server.descId);
      }
      await conn.query(
        `INSERT INTO ${cfg.requestTable} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        values,
      );
    }

    await saveRecentWork(conn, userId, recentWorkText(variant, 'create', soaNo));
    await conn.commit();
    settleUploads(files, boundFiles);
    return { soaId, soaNo, variant };
  } catch (error) {
    if (!(await rollbackQuietly(conn)) && error && typeof error === 'object') error.connBroken = true;
    throw error;
  }
}

/** Delete multer uploads that were not stored on any row (failed or unbound files). */
/**
 * After a commit: mark the uploads the saved rows reference (so no later error path deletes them)
 * and delete the rest of the request's uploads.
 */
export function settleUploads(files = [], boundFiles = new Set()) {
  const unbound = [];
  for (const file of files || []) {
    if (boundFiles.has(file?.filename)) file.committed = true;
    else unbound.push(file);
  }
  removeUploadedFiles(unbound);
}

export function removeUploadedFiles(files = []) {
  for (const file of files || []) {
    if (file?.committed) continue;
    const target = file?.path || (file?.filename ? path.join(attachmentDir, file.filename) : '');
    if (!target || path.dirname(path.resolve(target)) !== path.resolve(attachmentDir)) continue;
    fs.unlink(target, () => {});
  }
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

async function loadMaster(db, variant, soaId, { forUpdate = false } = {}) {
  const cfg = VARIANTS[variant];
  const [[row]] = await db.query(
    `SELECT * FROM ${cfg.masterTable} WHERE SOAID = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [soaId],
  );
  return row || null;
}

/**
 * Spot line view as updatecombinedpayablesoa.php: estimate and cost desc recomputed per NAME_ID / NAME
 * from the latest estimate of the COMID (getCompareEstimateData FCAID).
 */
async function describeSpotLine(db, row) {
  const compare = await getCompareEstimate(db, row.COMID);
  const fcaid = compare?.FCAID ?? null;
  const vendor = str(row.VENDOR);
  const grade = row.GRADEID;
  const name = str(row.NAME);
  const nameId = Number(row.NAME_ID);
  let costDesc = '';
  let estimated = '';
  const one = async (sql, params) => {
    const [[r]] = await db.query(sql, params);
    return r || null;
  };
  const portName = async (portId) => {
    const p = await one('SELECT PortName, COUNTRY_KEY FROM port_master WHERE PortId = ? LIMIT 1', [portId]);
    return formatPortName(p?.PortName, p?.COUNTRY_KEY);
  };

  if (nameId === 2) {
    const g = await one(
      'SELECT NAME FROM bunker_grade_master WHERE BUNKERGRADEID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1',
      [grade, MODULE_ID, COMPANY_ID],
    );
    costDesc = `${g?.NAME ?? ''} Nett`;
    const r = await one(
      `SELECT COST FROM freight_cost_estimete_slave8
       WHERE FCAID = ? AND IDENTIFY = 'SUPPLY' AND BUNKERGRADEID = ? AND VENDORID = ? LIMIT 1`,
      [fcaid, grade, vendor],
    );
    estimated = amountString(r?.COST);
  } else if (nameId === 3 && name === 'Operational Costs (Others)') {
    costDesc = 'Brokerage Commission';
    const r = await one(
      'SELECT BROKAGE_AMT FROM freight_cost_estimete_slave4 WHERE FCAID = ? AND VENDORID = ? LIMIT 1',
      [fcaid, vendor],
    );
    estimated = amountString(r?.BROKAGE_AMT);
  } else if (nameId === 3 && name === 'Operational Costs') {
    const r = await one(
      `SELECT RAW_AMOUNT, IDENTY_ID FROM freight_cost_estimete_slave3
       WHERE FCAID = ? AND VENDORID = ? AND RANDOMID = ? LIMIT 1`,
      [fcaid, vendor, grade],
    );
    estimated = amountString(r?.RAW_AMOUNT);
    const o = await one(
      'SELECT NAME FROM owner_related_cost_master WHERE OWNER_RCOSTID = ? AND MODULEID = ? LIMIT 1',
      [r?.IDENTY_ID ?? null, MODULE_ID],
    );
    costDesc = str(o?.NAME);
  } else if (nameId === 5 && name === 'Load Port Costs') {
    const r = await one(
      `SELECT LOAD_PORT_COST, FROM_PORT FROM freight_cost_estimete_slave1
       WHERE FCAID = ? AND PORT_COSTLP_VENDOR = ? AND FROM_PORT = ? LIMIT 1`,
      [fcaid, vendor, grade],
    );
    estimated = amountString(r?.LOAD_PORT_COST);
    costDesc = await portName(r?.FROM_PORT ?? null);
  } else if (nameId === 5 && name === 'Discharge Port Costs') {
    const r = await one(
      `SELECT DISC_PORT_COST, TO_PORT FROM freight_cost_estimete_slave1
       WHERE FCAID = ? AND PORT_COSTDP_VENDOR = ? AND TO_PORT = ? LIMIT 1`,
      [fcaid, vendor, grade],
    );
    estimated = amountString(r?.DISC_PORT_COST);
    costDesc = await portName(r?.TO_PORT ?? null);
  } else if (nameId === 5 && (name === 'Transit Port Costs' || name === 'Bunkering Port Costs')) {
    const r = await one(
      `SELECT TRANSIT_PORT_COST, FROM_PORT FROM freight_cost_estimete_slave1
       WHERE FCAID = ? AND PORT_COSTTP_VENDOR = ? AND FROM_PORT = ? LIMIT 1`,
      [fcaid, vendor, grade],
    );
    estimated = amountString(r?.TRANSIT_PORT_COST);
    costDesc = await portName(r?.FROM_PORT ?? null);
  } else if (nameId === 5 && name === 'OPA FEE') {
    // Legacy runs the LP lookup then the DP lookup and keeps the second, so a load-port OPA line
    // showed " ()-OPA". v5 uses the row's stored PORT role (Load / Discharge) to pick the lookup.
    const isLoad = str(row.PORT).toLowerCase() === 'load';
    const r = isLoad
      ? await one(
        `SELECT FROM_PORT AS PORTID FROM freight_cost_estimete_slave1
         WHERE FCAID = ? AND LP_OPA_VENDOR = ? AND FROM_PORT = ? LIMIT 1`,
        [fcaid, vendor, grade],
      )
      : await one(
        `SELECT TO_PORT AS PORTID FROM freight_cost_estimete_slave1
         WHERE FCAID = ? AND DP_OPA_VENDOR = ? AND TO_PORT = ? LIMIT 1`,
        [fcaid, vendor, grade],
      );
    estimated = '0';
    costDesc = `${await portName(r?.PORTID ?? null)}-OPA`;
  } else if (nameId === 13) {
    costDesc = 'Owners Side brokerage';
    const r = await one('SELECT HIERAGE_BROKER_AMT FROM freight_cost_estimete_master WHERE FCAID = ? LIMIT 1', [fcaid]);
    estimated = amountString(r?.HIERAGE_BROKER_AMT);
  }

  return {
    voyageNo: str(compare?.VOYAGE_NO),
    vessel: str(compare?.VESSEL_NAME),
    costDesc,
    costType: name,
    estimated,
  };
}

/**
 * TC line view as updatecombinedpayablesoa_tc.php: latest TC_NO / vessel for the COMID and the
 * slave2 expense by MAIN_TC_SLAVE. OSB lines store a chartering_tc_estimate_slave2 id in
 * MAIN_TC_SLAVE, which Legacy looks up in the wrong table; v5 reads the OSB row instead.
 */
async function describeTcLine(db, row) {
  const latest = await getLatestTcEstimate(db, row.COMID);
  const base = { voyageNo: str(latest?.TC_NO), vessel: str(latest?.VESSEL_NAME) };
  // Match the stored parent (TC_SLAVE) as well as the child id, as the add grid offered them.
  if (str(row.DESCID) === TC_OSB_DESC) {
    const [[osb]] = await db.query(
      'SELECT BROKERAGE_COMM_AMT FROM chartering_tc_estimate_slave2 WHERE TC_SLAVE2ID = ? AND TC_SLAVE1ID = ? LIMIT 1',
      [row.MAIN_TC_SLAVE, row.TC_SLAVE],
    );
    return { ...base, costDesc: TC_OSB_DESC, costType: 'OSB', estimated: amountString(osb?.BROKERAGE_COMM_AMT) };
  }
  const [[expense]] = await db.query(
    'SELECT DESCRIPTION, EXPENSETYPEID, OTHER_AMT FROM chartering_estimate_tc_slave2 WHERE TC_SLAVE2ID = ? AND TC_SLAVE1ID = ? LIMIT 1',
    [row.MAIN_TC_SLAVE, row.TC_SLAVE],
  );
  return {
    ...base,
    costDesc: str(expense?.DESCRIPTION) || str(row.DESCID),
    costType: tcExpenseTypeLabel(expense?.EXPENSETYPEID),
    estimated: amountString(expense?.OTHER_AMT),
  };
}

async function loadLines(db, variant, soaId) {
  const cfg = VARIANTS[variant];
  const [rows] = await db.query(`SELECT * FROM ${cfg.requestTable} WHERE SOAID = ? ORDER BY REQ_ID`, [soaId]);
  const out = [];
  for (const row of rows) {
    const view = variant === 'tc' ? await describeTcLine(db, row) : await describeSpotLine(db, row);
    out.push({ row, view });
  }
  return out;
}

/** REQ_ID → { costDesc, costType, estimated } for a TC SOA, as the open page shows them (PDF reuses it). */
export async function dbDescribeTcLines(soaId) {
  const lines = await loadLines(requirePool(), 'tc', soaId);
  return new Map(lines.map(({ row, view }) => [String(row.REQ_ID), view]));
}

function exchangeRateFor(currency, rate) {
  // Legacy getExchangeAmountCal(): no currency → rate 0; a currency with a blank rate → 1.
  if (!str(currency)) return 0;
  const n = Number(rate);
  return Number.isFinite(n) && str(rate) !== '' ? n : 1;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export async function dbGetCombinedSoaPayableDetail({ variant = 'spot', soaId, userId, mgmtUser = false } = {}) {
  const pool = requirePool();
  const master = await loadMaster(pool, variant, soaId);
  if (!master) throw httpError(404, 'Group payment not found.');
  const [vendor, banking, approverOptions, ctx, lineData, creatorName] = await Promise.all([
    getVendorRow(pool, master.VENDOR),
    getVendorBanking(pool, master.VENDOR),
    getApproverOptions(pool),
    getAuthContext(pool, userId),
    loadLines(pool, variant, soaId),
    getContactPerson(pool, master.CREATOR),
  ]);
  const status = mapCombinedSoaPayableStatus(master.STATUS);
  const actions = resolveWorkflowActions({
    status: master.STATUS,
    auth: ctx.auth,
    hasApp1: ctx.hasApp1,
    hasApp2: ctx.hasApp2,
  });
  const rate = exchangeRateFor(master.EXCHANGE_CURRENCY, master.EXCHANGE_RATE);
  let totalEstimated = 0;
  let totalActual = 0;
  const lines = lineData.map(({ row, view }) => {
    const actual = row.TTL_OUTSTANDINGS == null ? '' : String(row.TTL_OUTSTANDINGS);
    totalEstimated += parseAmount(view.estimated);
    totalActual += parseAmount(actual);
    return {
      reqId: Number(row.REQ_ID),
      comId: str(row.COMID),
      voyageNo: view.voyageNo,
      vessel: view.vessel,
      costDesc: view.costDesc,
      costType: view.costType,
      invoiceAmount: row.INVOICE_AMT == null ? '' : String(row.INVOICE_AMT),
      invoiceDate: formatDmy(row.INVOICE_DATE),
      paymentNo: str(row.PAYMENT_NO),
      estimated: view.estimated,
      actual,
      exchangeAmount: round2(parseAmount(actual) * rate).toFixed(2),
      remarks: row.REMARKS == null ? '' : String(row.REMARKS),
      status: Number(row.STATUS),
      attachments: mapAttachments(row.ATTACHMENTS, row.ATTACHMENTS_NAME),
    };
  });

  return {
    variant,
    soaId: Number(master.SOAID),
    soaNo: str(master.SOA_NO),
    soaDate: formatDmy(master.SOA_DATE),
    vendor: { code: str(master.VENDOR), name: str(vendor?.NAME) },
    creator: { id: master.CREATOR == null ? '' : String(master.CREATOR), name: creatorName },
    status: status.statusCode,
    statusLabel: status.statusLabel,
    statusTone: status.statusTone,
    paymentStatus: str(master.PAYMENT_STATUS),
    exchangeCurrency: str(master.EXCHANGE_CURRENCY),
    exchangeDate: formatDmy(master.EXCHANGE_DATE),
    exchangeRate: master.EXCHANGE_RATE == null ? '' : String(Number(master.EXCHANGE_RATE)),
    bankingId: master.BANKING_ID == null ? '' : String(master.BANKING_ID),
    banking,
    remarks: master.REMARKS == null ? '' : String(master.REMARKS),
    attachments: mapAttachments(master.UPLOAD, master.UPLOAD_NAME),
    approvers: splitCsv(master.APPROVERS),
    approverOptions,
    currencies: currencyOptionsWith(master.EXCHANGE_CURRENCY),
    lines,
    totals: {
      estimated: round2(totalEstimated).toFixed(2),
      actual: round2(totalActual).toFixed(2),
      exchange: round2(totalActual * rate).toFixed(2),
    },
    actions,
    canEdit: actions.length > 0,
    canReopen: Boolean(mgmtUser) && status.statusCode !== 0,
    pdfUrl: `/api/internal-user/combined-soa-payable/${variant}/${master.SOAID}/pdf`,
  };
}

// ---------------------------------------------------------------------------
// Update / workflow
// ---------------------------------------------------------------------------

export async function dbUpdateCombinedSoaPayable({
  variant = 'spot',
  soaId,
  body = {},
  files = [],
  userId,
  mgmtUser = false,
} = {}) {
  const pool = requirePool();
  const cfg = VARIANTS[variant];
  const targetStatus = Number(body.status);
  if (!Number.isInteger(targetStatus) || targetStatus < 0 || targetStatus > 6) {
    throw httpError(400, 'A valid target status is required.');
  }
  const approvers = parseJsonArray(body.approvers);
  const lineInput = parseJsonArray(body.lines);
  // keepAttachments omitted = keep every stored file; [] = remove all; anything else must be an array.
  const keepHeader = parseKeepList(body.keepAttachments);
  const lineKeeps = new Map();
  let badLineKeep = false;
  for (const l of lineInput || []) {
    if (l && typeof l === 'object' && Object.prototype.hasOwnProperty.call(l, 'keepAttachments')) {
      const keep = parseKeepList(l.keepAttachments);
      if (!keep) badLineKeep = true;
      else lineKeeps.set(str(l.reqId), keep);
    }
  }
  const badApprover = (approvers || []).some((a) => typeof a !== 'string' && typeof a !== 'number');
  if (approvers === null || lineInput === null || keepHeader === null || badLineKeep || badApprover) {
    throw httpError(400, 'approvers, lines and keepAttachments must be JSON arrays.');
  }
  const approverIds = [...new Set(approvers.map((a) => str(a)).filter(Boolean))];

  const conn = await pool.getConnection();
  let connBroken = false;
  try {
    await conn.beginTransaction();
    const master = await loadMaster(conn, variant, soaId, { forUpdate: true });
    if (!master) throw httpError(404, 'Group payment not found.');

    const ctx = await getAuthContext(conn, userId);
    if (!Object.values(ctx.auth).some(Boolean)) {
      throw httpError(403, 'You do not have rights to change Group Payments.');
    }
    const actions = resolveWorkflowActions({
      status: master.STATUS,
      auth: ctx.auth,
      hasApp1: ctx.hasApp1,
      hasApp2: ctx.hasApp2,
    });
    if (!actions.some((a) => a.status === targetStatus)) {
      throw httpError(409, `You cannot move this group payment from "${mapCombinedSoaPayableStatus(master.STATUS).statusLabel}" to status ${targetStatus}.`);
    }

    const paymentStatus = str(body.paymentStatus) || str(master.PAYMENT_STATUS);
    const errors = validateUpdatePayload(
      { ...body, approvers: approverIds, lines: lineInput },
      { targetStatus, paymentStatus, storedCurrency: master.EXCHANGE_CURRENCY },
    );
    if (approverIds.length) {
      const allowed = new Set((await getApproverOptions(conn)).map((o) => o.id));
      const bad = approverIds.filter((id) => !allowed.has(id));
      if (bad.length) errors.push(`Not Level 1 approvers: ${bad.join(', ')}.`);
    }
    const bankingId = str(body.selBankingDetails);
    if (bankingId && !(await getVendorBanking(conn, master.VENDOR)).some((b) => b.id === bankingId)) {
      errors.push('Banking Details do not belong to this vendor.');
    }
    const lineData = await loadLines(conn, variant, soaId);
    const byReq = new Map(lineData.map((l) => [String(l.row.REQ_ID), l]));
    for (const line of lineInput) {
      if (line && typeof line === 'object' && !byReq.has(str(line.reqId))) {
        errors.push(`Line ${str(line.reqId)} does not belong to this group payment.`);
      }
    }
    if (errors.length) throw httpError(400, errors.join(' '));

    const soaDate = parseDmyToSql(body.txtPaymentDate);
    const exchangeDate = parseDmyToSql(body.txtExchangeDate);
    const exchangeRate = checkNullVal(body.txtExchangeRate);
    const exchangeCurrency = str(body.selExchangeCurrency);
    const remarks = str(body.txtRemarks);
    const header = mergeAttachments({
      storedFiles: master.UPLOAD,
      storedNames: master.UPLOAD_NAME,
      keep: keepHeader === undefined
        ? mapAttachments(master.UPLOAD, master.UPLOAD_NAME).map((a) => a.file)
        : keepHeader,
      uploaded: filesForField(files, 'attach_file'),
    });
    // The header list is copied into request_master(tc).UPLOAD, a varchar(500).
    if (header.files.length > MAX_UPLOAD_CHARS) {
      throw httpError(400, 'Too many header attachments; remove some or attach fewer files.');
    }
    // File names this save stores; any other upload in the request is deleted after commit.
    const boundFiles = new Set(splitCsv(header.files));
    const approversCsv = targetStatus === 0 || targetStatus === 1 ? approverIds.join(',') : master.APPROVERS;
    const accUser = targetStatus === 5 ? userId : master.ACC_USER;

    // Legacy leaves SOA_DATE alone; v5 saves the edited Payment/SOA Date (decided).
    await conn.query(
      `UPDATE ${cfg.masterTable}
       SET SOA_DATE = ?, REMARKS = ?, UPLOAD = ?, UPLOAD_NAME = ?, APPROVERS = ?, STATUS = ?, ACC_USER = ?,
           EXCHANGE_CURRENCY = ?, EXCHANGE_DATE = ?, EXCHANGE_RATE = ?, BANKING_ID = ?, PAYMENT_STATUS = ?
       WHERE SOAID = ?`,
      [soaDate, remarks, header.files, header.names, approversCsv, targetStatus, accUser ?? null,
        exchangeCurrency, exchangeDate, exchangeRate, bankingId, paymentStatus, soaId],
    );

    const inputByReq = new Map(lineInput.map((l) => [str(l.reqId), l]));
    for (const { row, view } of lineData) {
      const input = inputByReq.get(String(row.REQ_ID));
      // A line the client did not send keeps its own values (Legacy always posts every row).
      const pick = (key, stored) => (input && Object.prototype.hasOwnProperty.call(input, key) ? input[key] : stored);
      const actual = checkNullVal(pick('actual', row.TTL_OUTSTANDINGS));
      const invoiceDateRaw = pick('invoiceDate', formatDmy(row.INVOICE_DATE));
      const lineFiles = mergeAttachments({
        storedFiles: row.ATTACHMENTS,
        storedNames: row.ATTACHMENTS_NAME,
        keep: lineKeeps.has(String(row.REQ_ID))
          ? lineKeeps.get(String(row.REQ_ID))
          : mapAttachments(row.ATTACHMENTS, row.ATTACHMENTS_NAME).map((a) => a.file),
        uploaded: input ? filesForField(files, str(input.fileField)) : [],
      });
      splitCsv(lineFiles.files).forEach((f) => boundFiles.add(f));
      const sets = [
        'PAYMENT_NO = ?', 'DATE = ?', 'REMARKS = ?', 'TTL_OUTSTANDINGS = ?', 'BAL_OUTSTANDINGS = ?',
        'REQ_TO_PAY = ?', 'STATUS = ?', 'INVOICE_AMT = ?', 'INVOICE_DATE = ?', 'NET_AMT = ?',
        'UPLOAD = ?', 'UPLOAD_NAME = ?', 'APPROVERS = ?', 'EXCHANGE_RATE = ?', 'EXCHANGE_DATE = ?',
        'EXCHANGE_CURRENCY = ?', 'VENDOR_SLAVEID = ?', 'ATTACHMENTS = ?', 'ATTACHMENTS_NAME = ?',
        'ACC_USER = ?', 'PAYMENT_STATUS = ?',
      ];
      const values = [
        str(pick('paymentNo', row.PAYMENT_NO)), soaDate, str(pick('remarks', row.REMARKS)),
        actual, actual, actual, targetStatus < 6 ? targetStatus : 5,
        checkNullVal(pick('invoiceAmount', row.INVOICE_AMT)), parseDmyToSql(invoiceDateRaw), actual,
        header.files, header.names, approversCsv, exchangeRate, exchangeDate, exchangeCurrency,
        bankingId, lineFiles.files, lineFiles.names, accUser ?? null, paymentStatus,
      ];
      if (variant === 'spot') {
        sets.push('COST_DESC = ?');
        values.push(view.costDesc);
      }
      if (targetStatus === 6) {
        sets.push('P_AMT = ?', 'P_DATE = CURDATE()', "P_REMARKS = 'Paid'");
        values.push(actual);
      }
      // CP_DATE, VESSELID and BANKING_DETAILS keep their create-time values: Legacy recomputes
      // them from undefined $comid / $selVendor and blanks them (decided defect, not ported).
      await conn.query(
        `UPDATE ${cfg.requestTable} SET ${sets.join(', ')} WHERE REQ_ID = ? AND SOAID = ?`,
        [...values, row.REQ_ID, soaId],
      );
    }

    await saveRecentWork(conn, userId, recentWorkText(variant, 'update', str(master.SOA_NO)));
    await conn.query(
      'UPDATE alert_master SET SHOW_STATUS = 0 WHERE IDENTIFY = ? AND IDENTIFYID = ?',
      [cfg.identify, soaId],
    );
    if (targetStatus >= 1 && targetStatus <= 5) {
      const [vendorRow, userName, accUsers] = await Promise.all([
        getVendorRow(conn, master.VENDOR),
        getContactPerson(conn, userId),
        targetStatus === 5 ? getUsersWithAuthority(conn, AUTH_COLS.acc) : Promise.resolve([]),
      ]);
      const plan = buildAlertPlan({
        variant,
        targetStatus,
        soaNo: str(master.SOA_NO),
        vendorName: str(vendorRow?.NAME),
        userName,
        creatorId: master.CREATOR,
        // Legacy alerts the approvers posted with the form; the page pre-selects the stored ones.
        approvers: approverIds.length ? approverIds : splitCsv(master.APPROVERS),
        app2Users: ctx.app2Users,
        accUsers,
      });
      const redirect = `./${cfg.legacyPage}?id=${soaId}`;
      for (const to of plan.recipients) {
        await conn.query(
          `INSERT INTO alert_master
             (ADDEDBY, ADDONDATE, SENDTO, REDIRECTTO, SHOW_STATUS, IDENTIFY, COMMENTS, IDENTIFYID, MCOMPANYID)
           VALUES (?, NOW(), ?, ?, 1, ?, ?, ?, ?)`,
          [userId, to, redirect, plan.identify, plan.comments, soaId, COMPANY_ID],
        );
      }
    }
    await conn.commit();
    settleUploads(files, boundFiles);
  } catch (error) {
    connBroken = !(await rollbackQuietly(conn));
    throw error;
  } finally {
    releaseOrDestroy(conn, connBroken);
  }
  // The save is committed at this point; a failed refresh must not read as a failed save.
  try {
    return await dbGetCombinedSoaPayableDetail({ variant, soaId, userId, mgmtUser });
  } catch (error) {
    console.error(error);
    return { ok: true, committed: true, soaId, variant };
  }
}

// ---------------------------------------------------------------------------
// Re-open (management)
// ---------------------------------------------------------------------------

/** combined_payable_soa(_tc).php soaid_to_open: master STATUS = 0 only. */
export async function dbReopenCombinedSoaPayable({ variant = 'spot', soaId } = {}) {
  const pool = requirePool();
  const cfg = VARIANTS[variant];
  const [result] = await pool.query(`UPDATE ${cfg.masterTable} SET STATUS = 0 WHERE SOAID = ?`, [soaId]);
  if (!result.affectedRows) throw httpError(404, 'Group payment not found.');
  return { ok: true, variant, soaId: Number(soaId), status: 0 };
}
