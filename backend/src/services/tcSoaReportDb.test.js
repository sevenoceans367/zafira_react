import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTcSoaReport } from './tcSoaReportDb.js';

/** FUGA (COMID 318, TCOUTID 564) worksheet trip, as stored in chartering_tc_estimate_slave1. */
const FUGA_S1 = {
  TC_SLAVE1ID: 652,
  RANDOMID: 93761,
  DAILY_GROSS_HIRE_EST: '13500.00',
  UTILISATION_DAY_EST: '232.2257',
  NETT_HIRE_EST: '3017482.55',
  ADD_COMM_EST: '3.75',
  ADD_COMM_CAL_EST: '117564.26',
  BROKER_COMM_EST: '0.00',
  BROKER_COMM_CAL_EST: '0.00',
  BALLAST_BONUS_AMT: '0.00',
  LESS_OFF_HIRE_EST: null,
  CVE_EST: '11611.28',
  BUNKER_DIFF_AMT: '16712.60',
  NET_HIRE_AMT: '3050806.43',
  TOTAL_REV_EST: '3050806.43',
  TOTAL_EXP_EST: '4309673.21',
  TC_OFF_HIRE: null,
  TXT_ILOHC_TC: '5000',
  TC_FINAL_HIERAGE: '4300483.39',
};

/** chartering_tc_estimate_slave2: the TC-In hire period. */
const FUGA_TC_IN = {
  TC_RATE: '12750.000',
  TD_DAYS: '348.62569',
  HIERAGE: '4444977.55',
  BALLAST_BONUS: '0.000',
  ADD_COMM: '3.75',
  ADD_COMM_AMT: '166686.66',
  BROKERAGE_COMM: '0.00',
  BROKERAGE_COMM_AMT: '0.00',
  CVE_AMOUNT: '17192.50',
};

/** chartering_estimate_tc_slave2 STATUS 2 rows; names are expense type (owner related). */
const FUGA_OPS_COSTS = [
  { name: 'Shipowner (Test Payment)', OTHER_AMT: '100.00', CHK_ADDTTL: 1, OTHER_EXP_VENDOR: 'SO1272' },
  { name: 'Shipowner (Test Payment)', OTHER_AMT: '100.00', CHK_ADDTTL: 1, OTHER_EXP_VENDOR: 'SO1272' },
  { name: 'BAINBRIDGE (OWNERS) (Legal)', OTHER_AMT: '1170.98', CHK_ADDTTL: 1, OTHER_EXP_VENDOR: 'CN0018' },
  { name: 'BAINBRIDGE (OWNERS) (P and I Cost)', OTHER_AMT: '7818.84', CHK_ADDTTL: 1, OTHER_EXP_VENDOR: 'PI0013' },
];

/** First three and last FUGA hire invoices (invoice_tchire_master, non-PFHS, INVOICEID order). */
const FUGA_HIRE_INVOICES = [
  { RANDOMID: 93761, NET_PAYABLE_TAX: '570918.85', P_AMT: '570908.58' },
  { RANDOMID: 93761, NET_PAYABLE_TAX: '195666.52', P_AMT: '109337.57' },
  { RANDOMID: 93761, NET_PAYABLE_TAX: '281985.20', P_AMT: '195645.98' },
  { RANDOMID: 93761, NET_PAYABLE_TAX: '195728.14', P_AMT: '195645.98' },
];

const FUGA_HIRE_STATEMENTS = [
  { RANDOMID: 93761, BALANCE_TO_OWNER: '176182.94', P_AMT: '176182.94' },
  { RANDOMID: 93761, BALANCE_TO_OWNER: '184817.86', P_AMT: '184817.86' },
];

function fuga(overrides = {}) {
  return {
    trips: [{
      s1: FUGA_S1,
      tcInRows: [FUGA_TC_IN],
      deliveryBunkers: 377728.6,
      redeliveryBunkers: 377728.6,
      otherIncome: [],
      operationalCosts: FUGA_OPS_COSTS,
    }],
    ilohcUsd: '5000',
    hireInvoices: FUGA_HIRE_INVOICES,
    hireStatements: FUGA_HIRE_STATEMENTS,
    otherIncomeInvoices: [],
    opsPayments: [
      { VENDOR: 'SO1272', AMOUNT: '100.00', P_AMT: '100.00' },
      { VENDOR: 'CN0018', AMOUNT: '1177.00', P_AMT: '1179.89' },
    ],
    opsRequests: [{ VENDOR: 'PI0013', AMOUNT: '7818.84', P_AMT: null }],
    ...overrides,
  };
}

function block(section, key) {
  return section.blocks.find((b) => b.key === key);
}

function line(blockRows, description) {
  return blockRows.find((row) => !row.isHeader && (row.cells[0] || row.cells[4]) === description);
}

/** Signed sum of a hire block's estimated column, deductions negative. */
function signedEstimate(rows, deductions) {
  return rows
    .filter((row) => !row.isHeader && row.cells[0])
    .reduce((sum, row) => sum + (deductions.includes(row.cells[0]) ? -1 : 1) * Number(row.estimated), 0);
}

describe('buildTcSoaReport', () => {
  it('reconciles FUGA estimated totals with the worksheet and Contract Finance net result', () => {
    const { receivables, payables } = buildTcSoaReport(fuga());

    assert.equal(receivables.totals.estimated, '3050806.43');
    assert.equal(payables.totals.estimated, '4309673.21');
    assert.equal(
      (Number(receivables.totals.estimated) - Number(payables.totals.estimated)).toFixed(2),
      '-1258866.78',
    );
  });

  it('itemises FUGA hire income so the rows add up to the net hire to invoice', () => {
    const rows = block(buildTcSoaReport(fuga()).receivables, 'hire-652').rows;

    assert.deepEqual(rows[0], { isHeader: true, title: 'HIRE' });
    assert.deepEqual(line(rows, 'Daily Hire').cells, ['Daily Hire', '13500.00', 'Days', '232.2257', '']);
    assert.equal(line(rows, 'Daily Hire').estimated, '3135046.81');
    assert.equal(line(rows, 'Add Comm.%').estimated, '117564.26');
    assert.equal(line(rows, 'Brokerage %').estimated, '0.00');
    assert.equal(line(rows, 'CVE').estimated, '11611.28');
    assert.equal(line(rows, 'ILOHC').estimated, '5000.00');
    assert.equal(line(rows, 'Bunker Diff').estimated, '16712.60');
    assert.equal(line(rows, 'Ballast Bonus'), undefined);
    assert.equal(
      signedEstimate(rows, ['Add Comm.%', 'Brokerage %', 'Less Off Hire']).toFixed(2),
      '3050806.43',
    );
    assert.equal(line(rows, 'Net Hire').estimated, '3050806.43');
  });

  it('itemises FUGA TC-In hire so the rows add up to the final hireage, the 5,000 being ILOHC', () => {
    const rows = block(buildTcSoaReport(fuga()).payables, 'hire-652').rows;

    assert.deepEqual(rows[0], { isHeader: true, title: 'HIRE COSTS' });
    assert.deepEqual(line(rows, 'Daily Hire').cells, ['Daily Hire', '12750.000', 'Days', '348.62569', '']);
    assert.equal(line(rows, 'Daily Hire').estimated, '4444977.55');
    assert.equal(line(rows, 'Add Comm.%').estimated, '166686.66');
    assert.equal(line(rows, 'CVE').estimated, '17192.50');
    assert.equal(line(rows, 'Delivery Bunkers').estimated, '377728.60');
    assert.equal(line(rows, 'Less Redelivery Bunkers').estimated, '377728.60');
    assert.equal(line(rows, 'ILOHC').estimated, '5000.00');
    assert.equal(
      signedEstimate(rows, ['Add Comm.%', 'Brokerage %', 'Less Redelivery Bunkers', 'Less Off Hire']).toFixed(2),
      '4300483.39',
    );
    assert.equal(line(rows, 'Total Hire').estimated, '4300483.39');
  });

  it('bills hire as running statements: received to date plus what the latest still asks for', () => {
    const { receivables, payables } = buildTcSoaReport(fuga());
    const income = line(block(receivables, 'hire-652').rows, 'Net Hire');
    const expense = line(block(payables, 'hire-652').rows, 'Total Hire');

    assert.deepEqual(
      [income.colB, income.colC, income.balance, income.balanceRed],
      ['1071620.27', '1071538.11', '82.16', true],
    );
    assert.deepEqual([expense.colB, expense.colC, expense.balance], ['361000.80', '361000.80', '0.00']);
  });

  it('shows no billing for a trip without hire invoices', () => {
    const { receivables } = buildTcSoaReport(fuga({ hireInvoices: [] }));
    const income = line(block(receivables, 'hire-652').rows, 'Net Hire');

    assert.deepEqual([income.colB, income.colC, income.balance], ['0.00', '0.00', '0.00']);
  });

  it('counts each vendor payment once, falling back to payment requests per vendor', () => {
    const rows = block(buildTcSoaReport(fuga()).payables, 'ops-cost-652').rows;

    assert.deepEqual(rows[0], { isHeader: true, title: 'OPERATIONAL COST' });
    assert.deepEqual(
      rows.slice(1).map((row) => [row.cells[0], row.estimated, row.colB, row.colC, row.balance]),
      [
        ['Shipowner (Test Payment)', '100.00', '100.00', '100.00', '0.00'],
        ['Shipowner (Test Payment)', '100.00', '0.00', '0.00', '0.00'],
        ['BAINBRIDGE (OWNERS) (Legal)', '1170.98', '1177.00', '1179.89', '-2.89'],
        ['BAINBRIDGE (OWNERS) (P and I Cost)', '7818.84', '7818.84', '0.00', '7818.84'],
      ],
    );
  });

  it('leaves expenses the worksheet keeps out of its total out of the estimate', () => {
    const operationalCosts = [{ ...FUGA_OPS_COSTS[3], CHK_ADDTTL: 0 }];
    const report = buildTcSoaReport(fuga({
      trips: [{ ...fuga().trips[0], operationalCosts }],
    }));
    const row = block(report.payables, 'ops-cost-652').rows[1];

    assert.equal(row.estimated, '');
    assert.equal(row.cells[1], 'Not in estimate total');
    assert.equal(report.payables.totals.estimated, '4300483.39');
    assert.equal(report.payables.totals.colB, '368819.64');
  });

  it('lists other income with its invoices and suffixes blocks per trip when there are several', () => {
    const second = {
      ...fuga().trips[0],
      s1: { ...FUGA_S1, TC_SLAVE1ID: 700, RANDOMID: 5 },
      otherIncome: [{ DESCRIPTION: 'Hold cleaning', OTHER_AMT: '2500', OTHER_EXP_VENDOR: 'CH1058' }],
      operationalCosts: [],
    };
    const report = buildTcSoaReport(fuga({
      trips: [fuga().trips[0], second],
      otherIncomeInvoices: [{ RANDOMID: 5, VENDOR: 'CH1058', AMOUNT: '2500', P_AMT: '1000' }],
    }));

    assert.deepEqual(
      report.receivables.blocks.map((b) => b.rows[0].title),
      ['HIRE - TRIP 1', 'OTHER INCOME - TRIP 1', 'HIRE - TRIP 2', 'OTHER INCOME - TRIP 2'],
    );
    const income = block(report.receivables, 'other-income-700').rows[1];
    assert.deepEqual(
      [income.cells[0], income.estimated, income.colB, income.colC, income.balance],
      ['Hold cleaning', '2500.00', '2500.00', '1000.00', '1500.00'],
    );
    assert.equal(block(report.receivables, 'other-income-652').rows.length, 1);
  });
});
