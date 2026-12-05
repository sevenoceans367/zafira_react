import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';
import { normalizeContractType, tcContractTypeLabel } from './tcEstimateMappers.js';
import { ensureTcContractTypeColumn } from './tcEstimateDb.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

/** Contract Finance section order (same keys the Contract Finance model groups on). */
const SECTION_ORDER = ['hire-income', 'other-income', 'commissions', 'ops-costs', 'hireage'];

const NO_PAYMENT = { totalPaid: '', lastPaidDate: '' };

function blankPaymentDate(value) {
  const formatted = formatDateDMY(value);
  if (!formatted || formatted === '01-01-1970') return '';
  return formatted;
}

function money(value) {
  if (value == null || value === '') return '';
  const num = Number(value);
  return Number.isFinite(num) ? String(num) : String(value);
}

export function otherExpenseTotalPaid(paymentTotal, requestTotal) {
  return String((Number(paymentTotal) || 0) + (Number(requestTotal) || 0));
}

function str(value) {
  return value == null ? '' : String(value);
}

/** Worksheet gross hire: net hire plus the commissions deducted from it. */
function grossHire(s1) {
  const parts = [s1.NET_HIRE_AMT, s1.ADD_COMM_CAL_EST, s1.BROKER_COMM_CAL_EST];
  if (parts.every((part) => part == null || part === '')) return '';
  return parts.reduce((sum, part) => sum + (Number(part) || 0), 0).toFixed(2);
}

async function getVendorName(pool, code) {
  if (!code) return '';
  const [[row]] = await pool.query(
    `SELECT NAME FROM vendor_master WHERE CODE = ? LIMIT 1`,
    [code],
  ).catch(() => [[null]]);
  return row?.NAME || '';
}

export async function getExpenseTypeName(pool, id) {
  if (!id) return '';
  const [[row]] = await pool.query(
    `SELECT EXPENSE_TYPE FROM expense_type_master WHERE EXPENSETYPEID = ? LIMIT 1`,
    [id],
  ).catch(() => [[null]]);
  return row?.EXPENSE_TYPE || '';
}

/** Legacy getNameOfOwnerRelated: match TAX_CODE or LASER_CODE, else echo the id. */
export async function getOwnerRelatedName(pool, id) {
  if (!id) return '';
  const [[row]] = await pool.query(
    `SELECT NAME FROM owner_related_cost_master
     WHERE TAX_CODE = ? OR LASER_CODE = ?
     ORDER BY OWNER_RCOSTID
     LIMIT 1`,
    [id, id],
  ).catch(() => [[null]]);
  return row?.NAME || String(id);
}

/**
 * Legacy `SELECT sum(P_AMT), P_DATE ... ORDER BY <id> DESC` (payment_grid_tc.php): the total, and the P_DATE
 * of the first matching row, which is what that GROUP BY-less query returns. Two subqueries, so MySQL's
 * ONLY_FULL_GROUP_BY mode accepts it.
 */
export function paymentSummarySql(table, idColumn, where) {
  return `SELECT (SELECT SUM(P_AMT) FROM ${table} WHERE ${where}) AS P_AMT,
     (SELECT P_DATE FROM ${table} WHERE ${where} ORDER BY ${idColumn} ASC LIMIT 1) AS P_DATE`;
}

async function getPaymentSummary(pool, table, idColumn, where, params) {
  try {
    const [[row]] = await pool.query(paymentSummarySql(table, idColumn, where), [...params, ...params]);
    return {
      totalPaid: money(row?.P_AMT),
      lastPaidDate: blankPaymentDate(row?.P_DATE),
    };
  } catch {
    return { ...NO_PAYMENT };
  }
}

async function getUserAuthorities(pool, userId = appContext.userId) {
  const fields = [
    'HIRE_INVOICE_CHK_CRETR',
    'HIRE_INVOICE_CHK_APP_1',
    'HIRE_INVOICE_CHK_APP_2',
    'HIRE_STSTMENT_CHK_CRETR',
    'HIRE_STSTMENT_CHK_APP_1',
    'HIRE_STSTMENT_CHK_APP_2',
    'HIRE_STSTMENT_CHK_ACC',
  ];
  try {
    const [[row]] = await pool.query(
      `SELECT ${fields.join(', ')}
       FROM approval_matrix
       WHERE MCOMPANYID = ? AND LOGINID = ?
       LIMIT 1`,
      [COMPANY_ID, userId],
    );
    const flag = (key) => Number(row?.[key]) === 1;
    return {
      canHireInvoice: flag('HIRE_INVOICE_CHK_CRETR')
        || flag('HIRE_INVOICE_CHK_APP_1')
        || flag('HIRE_INVOICE_CHK_APP_2'),
      canHireStatement: flag('HIRE_STSTMENT_CHK_CRETR')
        || flag('HIRE_STSTMENT_CHK_APP_1')
        || flag('HIRE_STSTMENT_CHK_APP_2')
        || flag('HIRE_STSTMENT_CHK_ACC'),
    };
  } catch {
    // No readable rights: show no hire form buttons rather than all of them.
    return { canHireInvoice: false, canHireStatement: false };
  }
}

async function hasNegativeHirePayable(pool, comId) {
  try {
    const [[row]] = await pool.query(
      `SELECT COUNT(*) AS CNT
       FROM invoice_tchire_master
       WHERE COMID = ? AND NET_PAYABLE_TAX < 0`,
      [comId],
    );
    return Number(row?.CNT) > 0;
  } catch {
    return false;
  }
}

/** Payments recorded against the whole nomination, one summary per Legacy row type. */
async function getNominationPayments(pool, comId) {
  const summary = (table, idColumn, identity) => getPaymentSummary(
    pool,
    table,
    idColumn,
    `COMID = ?${identity ? ' AND INV_IDENTITY = ?' : ''}`,
    identity ? [comId, identity] : [comId],
  );
  return {
    hireIncome: await summary('invoice_tchire_master', 'INVOICEID'),
    addComm: await summary('invoice_tcother_master', 'INVOICEID', 'Address Commission Invoice'),
    brokerComm: await summary('payment_tcother_master', 'PAYMENTID', 'Brokers Commission'),
    ownerBroker: await summary('payment_tcother_master', 'PAYMENTID', 'Owner side Broker'),
    hireExpense: await summary('invoice_hiretc_master', 'INVOICEID'),
  };
}

const OTHER_PAYMENT_WHERE = "COMID = ? AND INV_IDENTITY = 'Other Payment' AND RANDOMID = ? AND VENDOR = ?";

/**
 * Other Expense paid (payment_grid_tc.php:379-421): the payment advices for this expense line, matched on the
 * description id and short description (else the short description alone), plus the vendor's payment
 * requests. The date is the advice's.
 */
async function getOtherExpensePayment(pool, comId, randomId, vendorId, descId, desc) {
  const shortDesc = String(desc || '').trim();
  let pay = await getPaymentSummary(
    pool,
    'payment_tcother_master',
    'PAYMENTID',
    `${OTHER_PAYMENT_WHERE} AND DESCID = ? AND SHORT_DESC = ?`,
    [comId, randomId, vendorId, descId, shortDesc],
  );
  // PHP empty(): only a NULL sum (no advice) falls back.
  if (pay.totalPaid === '') {
    pay = await getPaymentSummary(
      pool,
      'payment_tcother_master',
      'PAYMENTID',
      `${OTHER_PAYMENT_WHERE} AND SHORT_DESC = ?`,
      [comId, randomId, vendorId, shortDesc],
    );
  }
  const req = await getPaymentSummary(pool, 'request_mastertc', 'REQ_ID', 'COMID = ? AND VENDOR = ?', [comId, vendorId]);
  return {
    totalPaid: otherExpenseTotalPaid(pay.totalPaid, req.totalPaid),
    lastPaidDate: pay.lastPaidDate,
  };
}

/**
 * Other Income received (payment_grid_tc.php:337-356): the line's payment advices, else what its Other Income
 * Invoices received; the date follows the same choice.
 */
async function getOtherIncomePayment(pool, comId, randomId, vendorId) {
  if (!vendorId) return { ...NO_PAYMENT };
  const pay = await getPaymentSummary(pool, 'payment_tcother_master', 'PAYMENTID', OTHER_PAYMENT_WHERE, [comId, randomId, vendorId]);
  const inv = await getPaymentSummary(
    pool,
    'invoice_tcother_master',
    'INVOICEID',
    "COMID = ? AND RANDOMID = ? AND VENDOR = ? AND INV_IDENTITY = 'Other Income Invoice'",
    [comId, randomId, vendorId],
  );
  return {
    totalPaid: pay.totalPaid !== '' ? pay.totalPaid : inv.totalPaid,
    lastPaidDate: !pay.lastPaidDate && inv.lastPaidDate ? inv.lastPaidDate : pay.lastPaidDate,
  };
}

/** Same label the TC Ops glance row shows (master of the finalised compare row). */
export async function getContractTypeLabel(pool, comId) {
  const hasContractType = await ensureTcContractTypeColumn(pool);
  const [[row]] = await pool.query(
    `SELECT m.PERIODID,
        ${hasContractType ? 'm.CONTRACT_TYPE' : 'NULL AS CONTRACT_TYPE'},
        CASE
          WHEN m.TC_IN_RECAP_JSON IS NOT NULL AND TRIM(m.TC_IN_RECAP_JSON) <> ''
          THEN 1 ELSE 0
        END AS HAS_TC_IN
     FROM chartering_estimate_tc_compare c
     INNER JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
     WHERE c.COMID = ? AND c.MODULEID = ? AND c.MCOMPANYID = ?
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  if (!row) return '';
  return tcContractTypeLabel({
    periodId: row.PERIODID,
    hasTcInRecap: Number(row.HAS_TC_IN) === 1,
    contractType: normalizeContractType(row.CONTRACT_TYPE),
  });
}

/** Latest TC worksheet the glance row offers (estimate-process sheets excluded). */
export async function getLatestCostSheetId(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT COST_SHEETID
     FROM cost_sheettc_name_master
     WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?
       AND COALESCE(PROCESS, '') <> 'EST'
     ORDER BY COST_SHEETID DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );
  return str(row?.COST_SHEETID);
}

function action(key, label, variant, enabled, params = {}) {
  return {
    key,
    label,
    variant,
    enabled: Boolean(enabled),
    migrated: false,
    ...params,
  };
}

/**
 * TC Contract Finance forms. Each opens with the query keys that Legacy
 * payment_grid_tc.php puts on its link: comid, page, randomid, vendor,
 * amount, desc, invtype, descId.
 */
export const TC_FORM_ROUTES = {
  hireInvoice: '/internal-user/vc/ops-tc/hire-invoice',
  hireStatement: '/internal-user/vc/ops-tc/hire-statement',
  otherInvoice: '/internal-user/vc/ops-tc/other-invoice',
  paymentAdvice: '/internal-user/vc/ops-tc/payment-advice',
};

const FORM_QUERY_KEYS = [
  ['randomid', 'randomId'],
  ['vendor', 'vendorId'],
  ['amount', 'amount'],
  ['desc', 'desc'],
  ['invtype', 'invType'],
  ['descId', 'descId'],
];

/** Link every enabled action to its form, with the query Legacy builds. */
export function withTcFormLinks(sections, { comId, page = '1' }) {
  return sections.map((section) => ({
    ...section,
    lines: section.lines.map((row) => ({
      ...row,
      actions: row.actions.map((item) => {
        const route = TC_FORM_ROUTES[item.key];
        if (!route || !item.enabled) return item;
        const params = new URLSearchParams({ comid: String(comId), page: String(page || '1') });
        for (const [queryKey, field] of FORM_QUERY_KEYS) {
          if (item[field] != null && item[field] !== '') params.set(queryKey, String(item[field]));
        }
        return { ...item, migrated: true, href: `${route}?${params.toString()}` };
      }),
    })),
  }));
}

function line({
  key,
  name,
  description = '',
  vendorId = '',
  vendorName = '',
  amount = '',
  totalPaid = '',
  lastPaidDate = '',
  actions = [],
}) {
  return {
    key,
    name,
    description,
    vendorId,
    vendorName,
    amount,
    netAmount: amount,
    totalPaid,
    lastPaidDate,
    actions,
    badges: [],
  };
}

/** One trip's Legacy payment_grid_tc.php rows in page order, each tagged with its section. */
function tripLines(trip, { vendorNames, paid, authorities, showHirePaymentAdvice }) {
  const { s1 } = trip;
  const slave1Id = s1.TC_SLAVE1ID;
  const randomId = str(s1.RANDOMID);
  const vendor = (code) => {
    const vendorId = str(code);
    return { vendorId, vendorName: vendorNames.get(vendorId) || '' };
  };
  const rows = [];

  {
    const { vendorId, vendorName } = vendor(s1.TTL_REV_VENDOR);
    const actions = [];
    if (vendorName && authorities.canHireInvoice) {
      actions.push(action('hireInvoice', 'Hire Invoice', 'info', true, { randomId, vendorId }));
    }
    if (vendorName && showHirePaymentAdvice) {
      actions.push(action('paymentAdvice', 'Payment Advice', 'warning', true, {
        randomId, vendorId, amount: '0', desc: 'Hire Income', invType: 'Hire Income Payment',
      }));
    }
    rows.push(['hire-income', {
      key: `hire-income-${slave1Id}`,
      name: 'Hire Income',
      description: 'Hire Invoice',
      vendorId,
      vendorName,
      amount: grossHire(s1),
      ...paid.hireIncome,
      actions,
    }]);
  }

  {
    const { vendorId, vendorName } = vendor(s1.ADD_COMM_VENDOR);
    const amount = str(s1.ADD_COMM_CAL_EST);
    const desc = `Add Comm(${str(s1.ADD_COMM_EST)}%)`;
    rows.push(['commissions', {
      key: `add-comm-${slave1Id}`,
      name: 'Address Commission',
      description: desc,
      vendorId,
      vendorName,
      amount,
      ...paid.addComm,
      actions: vendorName
        ? [action('otherInvoice', 'Add Comm Invoice', 'info', true, {
          randomId, vendorId, amount, desc, invType: 'Address Commission Invoice',
        })]
        : [],
    }]);
  }

  {
    const { vendorId, vendorName } = vendor(s1.BROKER_COMM_VENDOR);
    const pct = str(s1.BROKER_COMM_EST);
    const amount = str(s1.BROKER_COMM_CAL_EST);
    const desc = `Brokers Comm(${pct}%)`;
    rows.push(['commissions', {
      key: `broker-comm-${slave1Id}`,
      name: 'Charterers side Broker Comm',
      description: `Charterers side Broker(${pct}%)`,
      vendorId,
      vendorName,
      amount,
      ...paid.brokerComm,
      actions: vendorName
        ? [
          action('otherInvoice', "Broker's Comm Invoice", 'info', true, {
            randomId, vendorId, amount, desc, invType: 'Brokers Commission Invoice',
          }),
          action('paymentAdvice', 'Payment Advice', 'warning', true, {
            randomId, vendorId, amount, desc, invType: 'Brokers Commission',
          }),
        ]
        : [],
    }]);
  }

  // Legacy renders an Owners side Brokerage row only when its vendor resolves.
  for (const row of trip.ownerBrokers) {
    const { vendorId, vendorName } = vendor(row.BRO_COMM_VENDOR);
    if (!vendorName) continue;
    const pct = str(row.BROKERAGE_COMM);
    const amount = str(row.BROKERAGE_COMM_AMT);
    const rowRandomId = row.RANDOMID != null ? String(row.RANDOMID) : randomId;
    const desc = `Owner side Brokers Comm(${pct}%)`;
    const params = {
      randomId: rowRandomId, vendorId, amount, desc, invType: 'Owner side Broker',
    };
    rows.push(['hireage', {
      key: `owner-broker-${slave1Id}-${row.TC_SLAVE2ID || row.RANDOMID || pct}`,
      name: 'Owners side Brokerage commission',
      description: `Owners side Brokerage commission(%)(${pct}%)`,
      vendorId,
      vendorName,
      amount,
      ...paid.ownerBroker,
      actions: [
        action('otherInvoice', 'Invoice', 'info', true, params),
        action('paymentAdvice', 'Payment Advice', 'warning', true, params),
      ],
    }]);
  }

  for (const [idx, row] of trip.otherIncome.entries()) {
    const { vendorId, vendorName } = vendor(row.OTHER_EXP_VENDOR);
    const desc = row.DESCRIPTION || '';
    const amount = str(row.OTHER_AMT);
    rows.push(['other-income', {
      key: `other-income-${slave1Id}-${idx}`,
      name: 'Other Income',
      description: desc,
      vendorId,
      vendorName,
      amount,
      ...row.paid,
      actions: vendorName
        ? [
          action('otherInvoice', 'Invoice', 'info', true, {
            randomId, vendorId, amount, desc, invType: 'Other Income Invoice',
          }),
          action('paymentAdvice', 'Payment Advice', 'warning', false),
        ]
        : [],
    }]);
  }

  for (const [idx, row] of trip.otherExpense.entries()) {
    const { vendorId, vendorName } = vendor(row.OTHER_EXP_VENDOR);
    const desc = `${row.expenseName} (${row.ownerName})`;
    const amount = str(row.OTHER_AMT);
    rows.push(['ops-costs', {
      key: `other-expense-${slave1Id}-${idx}`,
      name: 'Other Expense',
      description: desc,
      vendorId,
      vendorName,
      amount,
      ...row.paid,
      actions: vendorName
        ? [
          action('otherInvoice', 'Invoice', 'info', true, {
            randomId, vendorId, amount, desc, invType: 'Other Expense Invoice',
          }),
          action('paymentAdvice', 'Payment Advice', 'warning', true, {
            randomId, vendorId, amount, desc, invType: 'Other Payment', descId: str(row.DESCRIPTION),
          }),
        ]
        : [],
    }]);
  }

  {
    const { vendorId, vendorName } = vendor(s1.TC_FINAL_HIERAGE_VENDOR);
    rows.push(['hireage', {
      key: `hire-expense-${slave1Id}`,
      name: 'Hire',
      description: 'Hireage Invoice',
      vendorId,
      vendorName,
      amount: str(s1.TC_FINAL_HIERAGE),
      ...paid.hireExpense,
      actions: vendorName && authorities.canHireStatement
        ? [action('hireStatement', 'Hire Statement', 'danger', true, { randomId, vendorId })]
        : [],
    }]);
  }

  return rows;
}

/**
 * Map TC worksheet trips onto Contract Finance sections.
 *
 * trips[]: { s1 (chartering_tc_estimate_slave1 row), ownerBrokers[] (chartering_tc_estimate_slave2),
 *   otherIncome[] / otherExpense[] (chartering_estimate_tc_slave2 STATUS 1 / 2; expense rows carry
 *   expenseName, ownerName and paid) }. vendorNames maps vendor code to name; paid holds the
 *   nomination-wide payment summaries from getNominationPayments.
 */
export function buildTcPaymentGridSections({
  trips = [],
  vendorNames = new Map(),
  paid = {},
  authorities = {},
  showHirePaymentAdvice = false,
}) {
  const buckets = new Map(SECTION_ORDER.map((key) => [key, []]));
  const context = {
    vendorNames,
    paid: {
      hireIncome: NO_PAYMENT,
      addComm: NO_PAYMENT,
      brokerComm: NO_PAYMENT,
      ownerBroker: NO_PAYMENT,
      hireExpense: NO_PAYMENT,
      ...paid,
    },
    authorities,
    showHirePaymentAdvice,
  };
  let totalDays = 0;

  trips.forEach((trip, index) => {
    const suffix = trips.length > 1 ? ` · Trip ${index + 1}` : '';
    totalDays += Number(trip.s1.UTILISATION_DAY_EST) || 0;
    for (const [sectionKey, partial] of tripLines(trip, context)) {
      buckets.get(sectionKey).push(line({ ...partial, name: `${partial.name}${suffix}` }));
    }
  });

  return {
    totalDays: totalDays > 0 ? totalDays : null,
    sections: SECTION_ORDER
      .filter((key) => buckets.get(key).length)
      .map((key) => ({ key, lines: buckets.get(key) })),
  };
}

async function loadTrip(pool, comId, s1) {
  const slave1Id = s1.TC_SLAVE1ID;
  const [ownerBrokers] = await pool.query(
    `SELECT *
     FROM chartering_tc_estimate_slave2
     WHERE TC_SLAVE1ID = ?`,
    [slave1Id],
  ).catch(() => [[]]);
  const [otherIncome] = await pool.query(
    `SELECT DESCRIPTION, OTHER_AMT, OTHER_EXP_VENDOR
     FROM chartering_estimate_tc_slave2
     WHERE STATUS = 1 AND TC_SLAVE1ID = ?`,
    [slave1Id],
  ).catch(() => [[]]);
  const [expenseRows] = await pool.query(
    `SELECT EXPENSETYPEID, DESCRIPTION, OTHER_AMT, OTHER_EXP_VENDOR
     FROM chartering_estimate_tc_slave2
     WHERE STATUS = 2 AND TC_SLAVE1ID = ?`,
    [slave1Id],
  ).catch(() => [[]]);

  const randomId = str(s1.RANDOMID);
  const otherExpense = [];
  for (const row of expenseRows || []) {
    const expenseName = await getExpenseTypeName(pool, row.EXPENSETYPEID);
    const ownerName = await getOwnerRelatedName(pool, row.DESCRIPTION);
    otherExpense.push({
      ...row,
      expenseName,
      ownerName,
      paid: await getOtherExpensePayment(
        pool,
        comId,
        randomId,
        str(row.OTHER_EXP_VENDOR),
        str(row.DESCRIPTION),
        `${expenseName} (${ownerName})`,
      ),
    });
  }
  const incomeLines = [];
  for (const row of otherIncome || []) {
    incomeLines.push({
      ...row,
      paid: await getOtherIncomePayment(pool, comId, randomId, str(row.OTHER_EXP_VENDOR)),
    });
  }

  return {
    s1,
    ownerBrokers: ownerBrokers || [],
    otherIncome: incomeLines,
    otherExpense,
  };
}

async function loadVendorNames(pool, trips) {
  const codes = new Set(trips.flatMap((trip) => [
    trip.s1.TTL_REV_VENDOR,
    trip.s1.ADD_COMM_VENDOR,
    trip.s1.BROKER_COMM_VENDOR,
    trip.s1.TC_FINAL_HIERAGE_VENDOR,
    ...trip.ownerBrokers.map((row) => row.BRO_COMM_VENDOR),
    ...trip.otherIncome.map((row) => row.OTHER_EXP_VENDOR),
    ...trip.otherExpense.map((row) => row.OTHER_EXP_VENDOR),
  ].map(str)));
  const names = new Map();
  for (const code of codes) names.set(code, await getVendorName(pool, code));
  return names;
}

export async function dbGetPaymentGridTc(comId, { page = '1', userId } = {}) {
  const pool = getPool();
  if (!comId) {
    const error = new Error('COMID is required.');
    error.status = 400;
    throw error;
  }

  const [[master]] = await pool.query(
    `SELECT m.TCOUTID, m.TC_NO, m.VESSEL_IMO_ID, vim.VESSEL_NAME
     FROM chartering_estimate_tc_master m
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );

  if (!master?.TCOUTID) {
    const error = new Error('TC estimate not found for this nomination.');
    error.status = 404;
    throw error;
  }

  const [slave1Rows] = await pool.query(
    `SELECT *
     FROM chartering_tc_estimate_slave1
     WHERE TCOUTID = ?
     ORDER BY TC_SLAVE1ID ASC`,
    [master.TCOUTID],
  );

  const trips = [];
  for (const s1 of slave1Rows || []) trips.push(await loadTrip(pool, comId, s1));

  const { totalDays, sections } = buildTcPaymentGridSections({
    trips,
    vendorNames: await loadVendorNames(pool, trips),
    paid: await getNominationPayments(pool, comId),
    authorities: await getUserAuthorities(pool, userId ?? appContext.userId),
    showHirePaymentAdvice: await hasNegativeHirePayable(pool, comId),
  });

  return {
    comId: String(comId),
    voyageNo: master.TC_NO || '',
    tcNo: master.TC_NO || '',
    vesselName: master.VESSEL_NAME || '',
    contractType: await getContractTypeLabel(pool, comId),
    fixtureTypeId: '',
    totalDays,
    costSheetId: await getLatestCostSheetId(pool, comId),
    sections: withTcFormLinks(sections, { comId, page }),
  };
}
