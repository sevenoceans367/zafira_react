import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function fmt(value, digits = 2) {
  if (value == null || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(digits);
}

// PHP number_format(x, 2, '.', ''): NULL prints 0.00.
function money(value) {
  return num(value).toFixed(2);
}

// PHP echo of a raw DB value / array_sum float (precision 14); NULL prints blank.
function rawText(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) return String(Number(value.toPrecision(14)));
  return String(value);
}

function blankDate(value) {
  const formatted = formatDateDMY(value);
  if (!formatted || formatted === '01-01-1970') return '';
  return formatted;
}

async function sumSlave1(pool, tcOutId, field) {
  const [[row]] = await pool.query(
    `SELECT SUM(${field}) AS total
     FROM chartering_tc_estimate_slave1
     WHERE TCOUTID = ?`,
    [tcOutId],
  ).catch(() => [[{ total: 0 }]]);
  return num(row?.total);
}

async function sumSlave8Hire(pool, tcOutId) {
  const [[row]] = await pool.query(
    `SELECT SUM(s8.HIRE_AMT) AS total
     FROM chartering_estimate_tc_slave8 s8
     INNER JOIN chartering_tc_estimate_slave1 s1 ON s1.TC_SLAVE1ID = s8.TC_SLAVE1ID
     WHERE s1.TCOUTID = ?`,
    [tcOutId],
  ).catch(() => [[{ total: 0 }]]);
  return num(row?.total);
}

// slave2 STATUS=2 = other expenses, STATUS=1 = other income (getCompareSheetDataTC).
async function sumOtherExpenses(pool, tcOutId, status = 2) {
  const [[row]] = await pool.query(
    `SELECT SUM(s2.OTHER_AMT) AS total
     FROM chartering_estimate_tc_slave2 s2
     INNER JOIN chartering_tc_estimate_slave1 s1 ON s1.TC_SLAVE1ID = s2.TC_SLAVE1ID
     WHERE s1.TCOUTID = ? AND s2.STATUS = ?`,
    [tcOutId, status],
  ).catch(() => [[{ total: 0 }]]);
  return num(row?.total);
}

// getCompareSheetDataTC actual sheets: latest invoice_tchire_master row (ORDER BY INVOICEID DESC).
async function latestHireInvoice(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT HIRE_INV_AMT, ADDRESS_COMMISSION, ADDRESS_COMMISSION_AMOUNT,
            BROKER_COMMISSION, BROKER_COMMISSION_AMOUNT
     FROM invoice_tchire_master
     WHERE COMID = ?
     ORDER BY INVOICEID DESC
     LIMIT 1`,
    [comId],
  ).catch(() => [[null]]);
  return row || null;
}

async function sumQuery(pool, sql, params) {
  const [[row]] = await pool.query(sql, params).catch(() => [[{ total: null }]]);
  return row?.total ?? null;
}

/** Nomination-level invoice totals used by getCompareSheetDataTC (options.php l.25021). */
async function loadTcInvoiceTotals(pool, comId) {
  const tcOther = (identity) => sumQuery(
    pool,
    'SELECT SUM(P_AMT) AS total FROM invoice_tcother_master WHERE COMID = ? AND INV_IDENTITY = ?',
    [comId, identity],
  );
  return {
    invoice: await latestHireInvoice(pool, comId),
    otherIncome: await tcOther('Other Income Invoice'),
    nettHireToInvoice: await sumQuery(
      pool,
      `SELECT SUM(NET_PAYABLE_TAX) AS total FROM invoice_tchire_master
       WHERE COMID = ? AND INVOICE_TYPE != 'PFHS'`,
      [comId],
    ),
    hireReceived: await sumQuery(
      pool,
      `SELECT SUM(P_AMT) AS total FROM invoice_tchire_master
       WHERE COMID = ? AND INVOICE_TYPE != 'PFHS'`,
      [comId],
    ),
    accrualPayable: await sumQuery(
      pool,
      `SELECT SUM(NET_PAYABLE_TAX) AS total FROM invoice_tchire_master
       WHERE COMID = ? AND INVOICE_TYPE = 'Accrual'`,
      [comId],
    ),
    closingInvoices: await sumQuery(
      pool,
      `SELECT COUNT(*) AS total FROM invoice_tchire_master
       WHERE COMID = ? AND INVOICE_TYPE IN ('Final', 'Accrual', 'FHS2')`,
      [comId],
    ),
    progressive: {
      addComm: await tcOther('Address Commission Invoice'),
      brokerComm: await tcOther('Brokers Commission Invoice'),
      hireInvoice: await sumQuery(
        pool,
        'SELECT SUM(P_AMT) AS total FROM invoice_tchire_master WHERE COMID = ?',
        [comId],
      ),
      hireage: await sumQuery(
        pool,
        'SELECT SUM(P_AMT) AS total FROM invoice_hiretc_master WHERE COMID = ?',
        [comId],
      ),
    },
  };
}

async function paidOtherExpenses(pool, comId) {
  const [[pay]] = await pool.query(
    `SELECT SUM(P_AMT) AS total
     FROM payment_tcother_master
     WHERE COMID = ?
       AND (INV_IDENTITY = 'Other Payment' OR INV_IDENTITY = 'Brokers Commission')
       AND (PAYMENT_STATUS IS NULL OR PAYMENT_STATUS != 'payment_hold')`,
    [comId],
  ).catch(() => [[{ total: 0 }]]);
  const [[req]] = await pool.query(
    `SELECT SUM(P_AMT) AS total FROM request_mastertc WHERE COMID = ?`,
    [comId],
  ).catch(() => [[{ total: 0 }]]);
  const [[hold]] = await pool.query(
    `SELECT SUM(FINAL_AMOUNT) AS total
     FROM payment_tcother_master
     WHERE COMID = ?
       AND (INV_IDENTITY = 'Other Payment' OR INV_IDENTITY = 'Brokers Commission')
       AND STATUS = 5 AND PAYMENT_STATUS = 'payment_hold'`,
    [comId],
  ).catch(() => [[{ total: 0 }]]);
  return num(pay?.total) + num(req?.total) + num(hold?.total);
}

async function paidHireExpense(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT SUM(P_AMT) AS total
     FROM invoice_hiretc_master
     WHERE COMID = ? AND INVOICE_TYPE != 'PFHS'`,
    [comId],
  ).catch(() => [[{ total: 0 }]]);
  const [[acc]] = await pool.query(
    `SELECT SUM(BALANCE_TO_OWNER) AS total
     FROM invoice_hiretc_master
     WHERE COMID = ? AND INVOICE_TYPE = 'Accrual'`,
    [comId],
  ).catch(() => [[{ total: 0 }]]);
  return num(row?.total) + num(acc?.total);
}

function buildRow(label, values, {
  section = '',
  link = '',
  progressive = 'N/A',
  difference: fixedDifference,
  diffValues,
  displayValues,
} = {}) {
  const nums = (diffValues || values).map((v) => (v === '' || v == null ? null : num(v)));
  const first = nums.find((v) => v != null) ?? 0;
  const last = [...nums].reverse().find((v) => v != null) ?? first;
  const difference = last - first;
  const row = {
    label,
    section,
    link,
    values: values.map((v) => (v === '' || v == null ? '' : fmt(v))),
    difference: fixedDifference ?? fmt(difference),
    differenceTone: fixedDifference != null || difference === 0
      ? 'neutral'
      : (difference < 0 ? 'negative' : 'positive'),
    progressive,
  };
  if (displayValues) row.displayValues = displayValues;
  return row;
}

/**
 * Row list in options.php getCompareSheetDataTC order (l.25021-26567). Fixture sheets use slave1/slave8
 * estimates; actual sheets use the nomination's hire invoices. Net Daily Profit and P/L are modern-only.
 */
export function buildTcCompareRows(metrics, totals) {
  const invoice = totals.invoice || {};
  const progressive = totals.progressive || {};
  const cols = metrics.map((m) => {
    if (m.isFixture) {
      const grossHire = num(m.grossHire);
      const addComm = num(m.addComm);
      const otherIncome = num(m.otherIncome);
      const nettHireToInvoice = num(m.nettHireToInvoice);
      return {
        grossHire: money(grossHire),
        addComm,
        addCommDisplay: `(${rawText(m.addCommPct)}%)${rawText(m.addComm)}`,
        brokerComm: '',
        brokerCommDiff: 0,
        brokerCommDisplay: 'N/A',
        nettHire: money(grossHire - addComm),
        otherIncome,
        nettHireToInvoice,
        totalRevenue: money(nettHireToInvoice + otherIncome),
        totalReceived: '',
        outstanding: '',
      };
    }
    const grossHire = num(invoice.HIRE_INV_AMT);
    const addComm = num(invoice.ADDRESS_COMMISSION_AMOUNT);
    const brokerComm = num(invoice.BROKER_COMMISSION_AMOUNT);
    const received = num(totals.hireReceived) + num(totals.accrualPayable);
    const revenue = num(totals.nettHireToInvoice) + num(totals.otherIncome);
    return {
      grossHire: money(grossHire),
      addComm: invoice.ADDRESS_COMMISSION_AMOUNT ?? '',
      addCommDisplay: `(${rawText(invoice.ADDRESS_COMMISSION)}%)${rawText(invoice.ADDRESS_COMMISSION_AMOUNT)}`,
      brokerComm: invoice.BROKER_COMMISSION_AMOUNT ?? '',
      brokerCommDiff: brokerComm,
      brokerCommDisplay: `(${rawText(invoice.BROKER_COMMISSION)}%)${rawText(invoice.BROKER_COMMISSION_AMOUNT)}`,
      nettHire: money(grossHire - addComm - brokerComm),
      otherIncome: totals.otherIncome ?? '',
      nettHireToInvoice: totals.nettHireToInvoice ?? '',
      totalRevenue: money(revenue),
      totalReceived: money(received),
      // A Final / Accrual / FHS2 hire invoice closes the receivable.
      outstanding: Number(totals.closingInvoices) > 0 ? money(0) : money(revenue - received),
    };
  });
  const pick = (key, source = cols) => source.map((c) => c[key]);
  const addCommProg = num(progressive.addComm);
  const brokerCommProg = num(progressive.brokerComm);
  const hireInvoiceProg = num(progressive.hireInvoice);
  const hireageProg = num(progressive.hireage);
  const totalRevenueProg = addCommProg + brokerCommProg + hireInvoiceProg;

  return [
    buildRow('Daily Gross Hire(USD/Day)', pick('dailyGrossHire', metrics), { section: 'REVENUE' }),
    buildRow('Gross Hire', pick('grossHire'), { section: 'REVENUE' }),
    buildRow('Add Comm(USD)', pick('addComm'), {
      section: 'REVENUE',
      displayValues: pick('addCommDisplay'),
      progressive: money(addCommProg),
    }),
    buildRow('Broker\u2019s Comm(USD)', pick('brokerComm'), {
      section: 'REVENUE',
      diffValues: pick('brokerCommDiff'),
      displayValues: pick('brokerCommDisplay'),
      progressive: money(brokerCommProg),
    }),
    buildRow('Nett Hire(USD/day)', pick('nettHire'), { section: 'REVENUE' }),
    buildRow('Other Income(USD)', pick('otherIncome'), { section: 'REVENUE' }),
    buildRow('Nett Hire to invoice(USD)', pick('nettHireToInvoice'), {
      section: 'REVENUE',
      progressive: money(hireInvoiceProg),
    }),
    buildRow('Total Revenue(USD)', pick('totalRevenue'), {
      section: 'REVENUE',
      progressive: money(totalRevenueProg),
    }),
    buildRow('Total Received', pick('totalReceived'), { section: 'REVENUE', difference: 'N/A' }),
    buildRow('Outstanding', pick('outstanding'), { section: 'REVENUE', difference: 'N/A' }),
    buildRow('Other expenses(USD)', pick('otherExpenses', metrics), { section: 'EXPENSES' }),
    buildRow('Nett Hireage', pick('netHireage', metrics), {
      section: 'EXPENSES',
      progressive: money(hireageProg),
    }),
    buildRow('Total Expenses(USD)', pick('totalExpenses', metrics), {
      section: 'EXPENSES',
      progressive: money(hireageProg),
    }),
    buildRow('TC Earnings(USD)', pick('tcEarnings', metrics), { section: 'RESULTS' }),
    buildRow('Profit/Day(USD)', pick('profitPerDay', metrics), {
      section: 'RESULTS',
      progressive: money(totalRevenueProg - hireageProg),
    }),
    buildRow('Net Daily Profit', pick('netDailyProfit', metrics), { section: 'RESULTS' }),
    buildRow('P/L', pick('profitLoss', metrics), { section: 'RESULTS' }),
  ];
}

export async function dbGetCompareSheetsTc(comId) {
  const pool = getPool();
  if (!comId) {
    const error = new Error('COMID is required.');
    error.status = 400;
    throw error;
  }

  const [[header]] = await pool.query(
    `SELECT m.TC_DATE, m.TC_NO, m.CP_DATE1, m.SUMMER_DWT, m.VESSEL_IMO_ID, m.VESSEL_TYPE, vim.VESSEL_NAME
     FROM chartering_estimate_tc_compare c
     INNER JOIN chartering_estimate_tc_master m ON m.COMID = c.COMID
     LEFT JOIN vessel_imo_master vim ON vim.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE c.COMID = ? AND c.MODULEID = ? AND c.MCOMPANYID = ?
     ORDER BY m.TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID, COMPANY_ID],
  );

  if (!header) {
    const error = new Error('TC nomination not found.');
    error.status = 404;
    throw error;
  }

  // TC master has TOTAL_DAYS / TOTAL_EARNING; P/L lives on slave1 (VOYAGE_EARN_EST / PROFIT_PER_DAY_EST),
  // not freight_cost_estimete_master.PROFIT_LOSS / NET_DAILY_PROFIT.
  const [masters] = await pool.query(
    `SELECT m.TCOUTID, m.SHEET_NO, m.TOTAL_DAYS, m.TOTAL_EARNING
     FROM chartering_estimate_tc_master m
     WHERE m.COMID = ? AND m.MODULEID = ?
     ORDER BY m.TCOUTID ASC`,
    [comId, MODULE_ID],
  );

  if (!masters.length) {
    const error = new Error('No TC sheets found for this nomination.');
    error.status = 404;
    throw error;
  }

  const sheets = [];
  for (const master of masters) {
    let sheetName = 'Fixture TC';
    if (master.SHEET_NO) {
      const [[sheet]] = await pool.query(
        `SELECT SHEET_NAME FROM cost_sheettc_name_master WHERE COST_SHEETID = ? LIMIT 1`,
        [master.SHEET_NO],
      ).catch(() => [[null]]);
      sheetName = sheet?.SHEET_NAME || `Sheet ${master.SHEET_NO}`;
    }
    sheets.push({
      tcOutId: String(master.TCOUTID),
      sheetNo: master.SHEET_NO != null ? String(master.SHEET_NO) : '',
      name: sheetName,
      isFixture: !master.SHEET_NO,
    });
  }

  const totals = await loadTcInvoiceTotals(pool, comId);
  const metrics = [];
  for (const master of masters) {
    const tcOutId = master.TCOUTID;
    const isFixture = !master.SHEET_NO;
    const otherExp = isFixture
      ? await sumOtherExpenses(pool, tcOutId)
      : await paidOtherExpenses(pool, comId);
    const netHireage = isFixture
      ? await sumSlave1(pool, tcOutId, 'TC_FINAL_HIERAGE')
      : await paidHireExpense(pool, comId);

    const tcEarnings = await sumSlave1(pool, tcOutId, 'VOYAGE_EARN_EST');
    const profitPerDay = await sumSlave1(pool, tcOutId, 'PROFIT_PER_DAY_EST');

    metrics.push({
      isFixture,
      dailyGrossHire: await sumSlave1(pool, tcOutId, 'DAILY_GROSS_HIRE_EST'),
      // Fixture-only estimate sums; actual sheets read the hire invoices in buildTcCompareRows.
      grossHire: isFixture ? await sumSlave8Hire(pool, tcOutId) : null,
      addComm: isFixture ? await sumSlave1(pool, tcOutId, 'ADD_COMM_CAL_EST') : null,
      addCommPct: isFixture ? await sumSlave1(pool, tcOutId, 'ADD_COMM_EST') : null,
      otherIncome: isFixture ? await sumOtherExpenses(pool, tcOutId, 1) : null,
      nettHireToInvoice: isFixture ? await sumSlave1(pool, tcOutId, 'NET_HIRE_AMT') : null,
      otherExpenses: otherExp,
      netHireage,
      totalExpenses: otherExp + netHireage,
      tcEarnings,
      profitPerDay,
      // TC has no master PROFIT_LOSS / NET_DAILY_PROFIT — use slave1 aggregates (legacy compare sheet).
      netDailyProfit: profitPerDay,
      profitLoss: tcEarnings,
    });
  }

  const rows = buildTcCompareRows(metrics, totals);

  const plDiff = num(metrics[metrics.length - 1]?.profitLoss) - num(metrics[0]?.profitLoss);

  return {
    comId: String(comId),
    header: {
      vesselName: header.VESSEL_NAME || '',
      vesselType: header.VESSEL_TYPE || '',
      dwtSummer: header.SUMMER_DWT != null ? String(header.SUMMER_DWT) : '',
      fixtureDate: blankDate(header.TC_DATE),
      cpDate: blankDate(header.CP_DATE1),
      tcNo: header.TC_NO || '',
    },
    sheets,
    rows,
    plDifference: fmt(plDiff),
    actualPl: fmt(num(metrics[metrics.length - 1]?.profitLoss) - plDiff),
  };
}
