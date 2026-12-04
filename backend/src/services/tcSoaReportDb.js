import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY } from './estimateListMappers.js';
import {
  getContractTypeLabel,
  getExpenseTypeName,
  getLatestCostSheetId,
  getOwnerRelatedName,
} from './paymentGridTcDb.js';
import { headerRow, money, rowCells } from './soaReportDb.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;

const RECEIVABLE_LABELS = {
  estimated: 'Estimated (USD)',
  colB: 'Invoiced (USD)',
  colC: 'Received (USD)',
  balance: 'Balance (USD)',
};

const PAYABLE_LABELS = {
  estimated: 'Estimated (USD)',
  colB: 'PO Made (USD)',
  colC: 'Paid (USD)',
  balance: 'Balance (USD)',
};

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function str(value) {
  return value == null ? '' : String(value);
}

function blankCpDate(value) {
  const formatted = formatDateDMY(value);
  if (!formatted || formatted === '01-01-1970') return '';
  return formatted;
}

/** A worksheet item shown only when the worksheet carries an amount for it. */
function optionalRow(label, amount) {
  return num(amount) ? [rowCells([label], num(amount))] : [];
}

/** Section totals accumulate only the rows that carry actuals, as Spot's pushTotal does. */
function createTotals() {
  return { estimated: 0, colB: 0, colC: 0, balance: 0 };
}

function countedRow(totals, cells, estimated, billed, paid) {
  const balance = billed - paid;
  totals.estimated += num(estimated);
  totals.colB += billed;
  totals.colC += paid;
  totals.balance += balance;
  return rowCells(cells, estimated, billed, paid, balance, { balanceRed: true });
}

function formatTotals(totals) {
  return {
    estimated: money(totals.estimated),
    colB: money(totals.colB),
    colC: money(totals.colC),
    balance: money(totals.balance),
  };
}

/**
 * TC hire invoices and hire statements are running statements: each one carries the
 * amount still due after every earlier receipt (dueKey). Billed to date is therefore
 * what was paid plus what the latest statement still asks for.
 */
function runningStatementActuals(statements, dueKey) {
  const paid = statements.reduce((sum, statement) => sum + num(statement.P_AMT), 0);
  const latest = statements[statements.length - 1];
  const balance = latest ? num(latest[dueKey]) - num(latest.P_AMT) : 0;
  return { billed: paid + balance, paid };
}

/** Each document goes to the trip with its RANDOMID, else to the first trip. */
function groupByTrip(trips, documents) {
  const groups = trips.map(() => []);
  for (const document of documents) {
    const index = trips.findIndex((trip) => str(trip.s1.RANDOMID) === str(document.RANDOMID));
    groups[Math.max(index, 0)]?.push(document);
  }
  return groups;
}

/**
 * Vendor documents ({ VENDOR, AMOUNT, P_AMT }) summed per vendor. take(vendor) hands a
 * vendor's sums out once, so worksheet rows sharing a vendor never count a document twice.
 */
function vendorLedger(documents) {
  const byVendor = new Map();
  for (const document of documents) {
    const key = str(document.VENDOR);
    const entry = byVendor.get(key) || { billed: 0, paid: 0 };
    entry.billed += num(document.AMOUNT);
    entry.paid += num(document.P_AMT);
    byVendor.set(key, entry);
  }
  return (vendor) => {
    const key = str(vendor);
    const entry = byVendor.get(key) || { billed: 0, paid: 0 };
    byVendor.delete(key);
    return entry;
  };
}

/** Legacy cost_sheet_tc.php: Nett Hire to invoice = hire + ballast − comms − off hire + CVE + ILOHC + bunker diff. */
function hireIncomeRows(s1, title, ilohcUsd, invoices, totals) {
  const grossHire = num(s1.NETT_HIRE_EST) + num(s1.ADD_COMM_CAL_EST) + num(s1.BROKER_COMM_CAL_EST);
  const { billed, paid } = runningStatementActuals(invoices, 'NET_PAYABLE_TAX');
  return [
    headerRow(title),
    rowCells(['Daily Hire', str(s1.DAILY_GROSS_HIRE_EST), 'Days', str(s1.UTILISATION_DAY_EST)], grossHire),
    ...optionalRow('Ballast Bonus', s1.BALLAST_BONUS_AMT),
    rowCells(['Add Comm.%', str(s1.ADD_COMM_EST)], num(s1.ADD_COMM_CAL_EST)),
    rowCells(['Brokerage %', str(s1.BROKER_COMM_EST)], num(s1.BROKER_COMM_CAL_EST)),
    ...optionalRow('Less Off Hire', s1.LESS_OFF_HIRE_EST),
    ...optionalRow('CVE', s1.CVE_EST),
    ...optionalRow('ILOHC', ilohcUsd),
    ...optionalRow('Bunker Diff', s1.BUNKER_DIFF_AMT),
    countedRow(totals, ['', '', '', '', 'Net Hire'], num(s1.NET_HIRE_AMT), billed, paid),
  ];
}

function otherIncomeRows(trip, title, takeInvoiced, totals) {
  return [
    headerRow(title),
    ...trip.otherIncome.map((row) => {
      const { billed, paid } = takeInvoiced(row.OTHER_EXP_VENDOR);
      return countedRow(totals, [str(row.DESCRIPTION) || 'Other Income'], num(row.OTHER_AMT), billed, paid);
    }),
  ];
}

/** Legacy cost_sheet_tc.php: Final Hireage = Σ(nett hireage + CVE) + del − redel bunkers − off hire + ILOHC. */
function hireCostRows(trip, title, statements, totals) {
  const { s1 } = trip;
  const { billed, paid } = runningStatementActuals(statements, 'BALANCE_TO_OWNER');
  return [
    headerRow(title),
    ...trip.tcInRows.flatMap((row) => [
      rowCells(['Daily Hire', str(row.TC_RATE), 'Days', str(row.TD_DAYS)], num(row.HIERAGE)),
      ...optionalRow('Ballast Bonus', row.BALLAST_BONUS),
      rowCells(['Add Comm.%', str(row.ADD_COMM)], num(row.ADD_COMM_AMT)),
      rowCells(['Brokerage %', str(row.BROKERAGE_COMM)], num(row.BROKERAGE_COMM_AMT)),
      ...optionalRow('CVE', row.CVE_AMOUNT),
    ]),
    ...optionalRow('Delivery Bunkers', trip.deliveryBunkers),
    ...optionalRow('Less Redelivery Bunkers', trip.redeliveryBunkers),
    ...optionalRow('Less Off Hire', s1.TC_OFF_HIRE),
    ...optionalRow('ILOHC', s1.TXT_ILOHC_TC),
    countedRow(totals, ['', '', '', '', 'Total Hire'], num(s1.TC_FINAL_HIERAGE), billed, paid),
  ];
}

/** Worksheet rows unticked "add to total" stay out of TOTAL_EXP_EST, so they carry no estimate here. */
function operationalCostRows(trip, title, takePayment, totals) {
  return [
    headerRow(title),
    ...trip.operationalCosts.map((row) => {
      const inTotal = Number(row.CHK_ADDTTL) === 1;
      const { billed, paid } = takePayment(row.OTHER_EXP_VENDOR);
      return countedRow(
        totals,
        [row.name, inTotal ? '' : 'Not in estimate total'],
        inTotal ? num(row.OTHER_AMT) : '',
        billed,
        paid,
      );
    }),
  ];
}

/**
 * Consolidated Statement of Accounts for a TC nomination, in Spot's soa-report shape.
 *
 * trips[]: { s1 (chartering_tc_estimate_slave1), tcInRows[] (chartering_tc_estimate_slave2),
 *   deliveryBunkers / redeliveryBunkers (Σ chartering_tc_estimate_slave3 BUNKER_AMT),
 *   otherIncome[] (chartering_estimate_tc_slave2 STATUS 1), operationalCosts[] (STATUS 2 with name) }.
 * ilohcUsd: chartering_estimate_tc_master.ILOHC_USD (revenue-side ILOHC).
 * hireInvoices / hireStatements: non-PFHS invoice_tchire_master / invoice_hiretc_master rows in INVOICEID order.
 * otherIncomeInvoices / opsPayments / opsRequests: { VENDOR, AMOUNT, P_AMT } (income invoices also RANDOMID).
 */
export function buildTcSoaReport({
  trips = [],
  ilohcUsd = 0,
  hireInvoices = [],
  hireStatements = [],
  otherIncomeInvoices = [],
  opsPayments = [],
  opsRequests = [],
}) {
  const receivableTotals = createTotals();
  const payableTotals = createTotals();
  const receivableBlocks = [];
  const payableBlocks = [];

  const invoicesByTrip = groupByTrip(trips, hireInvoices);
  const statementsByTrip = groupByTrip(trips, hireStatements);
  const otherInvoicesByTrip = groupByTrip(trips, otherIncomeInvoices);
  // Legacy cashflowtc.php: an expense vendor's payment advices, else its payment requests.
  const vendorsWithPayments = new Set(opsPayments.map((row) => str(row.VENDOR)));
  const takeOpsPayment = vendorLedger([
    ...opsPayments,
    ...opsRequests.filter((row) => !vendorsWithPayments.has(str(row.VENDOR))),
  ]);

  trips.forEach((trip, index) => {
    const suffix = trips.length > 1 ? ` - TRIP ${index + 1}` : '';
    const id = trip.s1.TC_SLAVE1ID;
    receivableBlocks.push(
      {
        key: `hire-${id}`,
        rows: hireIncomeRows(trip.s1, `HIRE${suffix}`, ilohcUsd, invoicesByTrip[index], receivableTotals),
      },
      {
        key: `other-income-${id}`,
        rows: otherIncomeRows(
          trip,
          `OTHER INCOME${suffix}`,
          vendorLedger(otherInvoicesByTrip[index]),
          receivableTotals,
        ),
      },
    );
    payableBlocks.push(
      {
        key: `hire-${id}`,
        rows: hireCostRows(trip, `HIRE COSTS${suffix}`, statementsByTrip[index], payableTotals),
      },
      {
        key: `ops-cost-${id}`,
        rows: operationalCostRows(trip, `OPERATIONAL COST${suffix}`, takeOpsPayment, payableTotals),
      },
    );
  });

  return {
    receivables: { labels: RECEIVABLE_LABELS, blocks: receivableBlocks, totals: formatTotals(receivableTotals) },
    payables: { labels: PAYABLE_LABELS, blocks: payableBlocks, totals: formatTotals(payableTotals) },
  };
}

async function loadTrip(pool, s1) {
  const slave1Id = s1.TC_SLAVE1ID;
  const [tcInRows] = await pool.query(
    `SELECT * FROM chartering_tc_estimate_slave2 WHERE TC_SLAVE1ID = ? ORDER BY TC_SLAVE2ID`,
    [slave1Id],
  );
  const [bunkers] = await pool.query(
    `SELECT IDENTIFY, SUM(BUNKER_AMT) AS AMOUNT
     FROM chartering_tc_estimate_slave3
     WHERE TC_SLAVE1ID = ? AND IDENTIFY IN ('DEL', 'REDEL')
     GROUP BY IDENTIFY`,
    [slave1Id],
  );
  const [otherIncome] = await pool.query(
    `SELECT DESCRIPTION, OTHER_AMT, OTHER_EXP_VENDOR
     FROM chartering_estimate_tc_slave2
     WHERE STATUS = 1 AND TC_SLAVE1ID = ?
     ORDER BY TC_SLAVE2ID`,
    [slave1Id],
  );
  const [expenseRows] = await pool.query(
    `SELECT EXPENSETYPEID, DESCRIPTION, OTHER_AMT, CHK_ADDTTL, OTHER_EXP_VENDOR
     FROM chartering_estimate_tc_slave2
     WHERE STATUS = 2 AND TC_SLAVE1ID = ?
     ORDER BY TC_SLAVE2ID`,
    [slave1Id],
  );

  const operationalCosts = [];
  for (const row of expenseRows) {
    const expenseName = await getExpenseTypeName(pool, row.EXPENSETYPEID);
    const ownerName = await getOwnerRelatedName(pool, row.DESCRIPTION);
    operationalCosts.push({ ...row, name: `${expenseName} (${ownerName})` });
  }

  const bunkerAmount = (identify) => num(bunkers.find((row) => row.IDENTIFY === identify)?.AMOUNT);
  return {
    s1,
    tcInRows,
    deliveryBunkers: bunkerAmount('DEL'),
    redeliveryBunkers: bunkerAmount('REDEL'),
    otherIncome,
    operationalCosts,
  };
}

/** Legacy hire invoice / hire statement / other expense actuals (cashflowtc.php, payment_grid_tc.php). */
async function loadActuals(pool, comId) {
  const query = async (sql) => (await pool.query(sql, [comId]))[0];
  return {
    hireInvoices: await query(
      `SELECT RANDOMID, NET_PAYABLE_TAX, P_AMT
       FROM invoice_tchire_master
       WHERE COMID = ? AND INVOICE_TYPE NOT IN ('PFHS')
       ORDER BY INVOICEID`,
    ),
    hireStatements: await query(
      `SELECT RANDOMID, BALANCE_TO_OWNER, P_AMT
       FROM invoice_hiretc_master
       WHERE COMID = ? AND INVOICE_TYPE NOT IN ('PFHS')
       ORDER BY INVOICEID`,
    ),
    otherIncomeInvoices: await query(
      `SELECT RANDOMID, VENDOR, FINAL_AMOUNT AS AMOUNT, P_AMT
       FROM invoice_tcother_master
       WHERE COMID = ? AND INV_IDENTITY = 'Other Income Invoice'
       ORDER BY INVOICEID`,
    ),
    opsPayments: await query(
      `SELECT VENDOR, FINAL_AMOUNT AS AMOUNT, P_AMT
       FROM payment_tcother_master
       WHERE COMID = ? AND INV_IDENTITY = 'Other Payment'
       ORDER BY PAYMENTID`,
    ),
    opsRequests: await query(
      `SELECT VENDOR, REQ_TO_PAY AS AMOUNT, P_AMT
       FROM request_mastertc
       WHERE COMID = ?
       ORDER BY REQ_ID`,
    ),
  };
}

export async function dbGetTcSoaReport(comId) {
  const pool = getPool();
  if (!comId) {
    const error = new Error('COMID is required.');
    error.status = 400;
    throw error;
  }

  const [[master]] = await pool.query(
    `SELECT m.TCOUTID, m.TC_NO, m.CP_DATE1, m.ILOHC_USD, vim.VESSEL_NAME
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
    `SELECT * FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ? ORDER BY TC_SLAVE1ID`,
    [master.TCOUTID],
  );
  const trips = [];
  for (const s1 of slave1Rows) trips.push(await loadTrip(pool, s1));

  return {
    comId: String(comId),
    voyageNo: master.TC_NO || '',
    vesselName: master.VESSEL_NAME || '',
    contractType: await getContractTypeLabel(pool, comId),
    costSheetId: await getLatestCostSheetId(pool, comId),
    cpDate: blankCpDate(master.CP_DATE1),
    currency: 'USD',
    title: 'CONSOLIDATED STATEMENT OF ACCOUNTS - TC',
    ...buildTcSoaReport({
      trips,
      ilohcUsd: master.ILOHC_USD,
      ...(await loadActuals(pool, comId)),
    }),
  };
}
