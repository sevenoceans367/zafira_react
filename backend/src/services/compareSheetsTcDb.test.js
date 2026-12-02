import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTcCompareRows } from './compareSheetsTcDb.js';

// Inputs shaped like getCompareSheetDataTC (options.php l.25021): fixture TC from estimates, one actual sheet from invoices.
const fixture = {
  isFixture: true,
  dailyGrossHire: 10000,
  grossHire: 300000,
  addComm: 11250,
  addCommPct: 3.75,
  otherIncome: 500,
  nettHireToInvoice: 288000,
  otherExpenses: 2000,
  netHireage: 250000,
  totalExpenses: 252000,
  tcEarnings: 36000,
  profitPerDay: 1200,
  netDailyProfit: 1200,
  profitLoss: 36000,
};

const actual = {
  isFixture: false,
  dailyGrossHire: 10000,
  grossHire: null,
  addComm: null,
  addCommPct: null,
  otherIncome: null,
  nettHireToInvoice: null,
  otherExpenses: 1500,
  netHireage: 240000,
  totalExpenses: 241500,
  tcEarnings: 40000,
  profitPerDay: 1300,
  netDailyProfit: 1300,
  profitLoss: 40000,
};

const totals = {
  invoice: {
    HIRE_INV_AMT: '310000.00',
    ADDRESS_COMMISSION: '3.75',
    ADDRESS_COMMISSION_AMOUNT: '11625.00',
    BROKER_COMMISSION: '1.25',
    BROKER_COMMISSION_AMOUNT: '3875.00',
  },
  otherIncome: '800.00',
  nettHireToInvoice: '290000.00',
  hireReceived: '200000.00',
  accrualPayable: null,
  closingInvoices: 0,
  progressive: {
    addComm: '5000.00',
    brokerComm: '2000.00',
    hireInvoice: '200000.00',
    hireage: '150000.00',
  },
};

function rowsByLabel(rows) {
  return Object.fromEntries(rows.map((row) => [row.label, row]));
}

describe('buildTcCompareRows (Legacy getCompareSheetDataTC)', () => {
  it('keeps the Legacy row order (plus modern Net Daily Profit / P/L)', () => {
    const rows = buildTcCompareRows([fixture, actual], totals);
    assert.deepEqual(rows.map((row) => row.label), [
      'Daily Gross Hire(USD/Day)',
      'Gross Hire',
      'Add Comm(USD)',
      'Broker’s Comm(USD)',
      'Nett Hire(USD/day)',
      'Other Income(USD)',
      'Nett Hire to invoice(USD)',
      'Total Revenue(USD)',
      'Total Received',
      'Outstanding',
      'Other expenses(USD)',
      'Nett Hireage',
      'Total Expenses(USD)',
      'TC Earnings(USD)',
      'Profit/Day(USD)',
      'Net Daily Profit',
      'P/L',
    ]);
  });

  it('reads commissions from the latest hire invoice on actual sheets (A8-04)', () => {
    const rows = rowsByLabel(buildTcCompareRows([fixture, actual], totals));
    assert.deepEqual(rows['Gross Hire'].values, ['300000.00', '310000.00']);
    assert.deepEqual(rows['Add Comm(USD)'].values, ['11250.00', '11625.00']);
    assert.deepEqual(rows['Add Comm(USD)'].displayValues, ['(3.75%)11250', '(3.75%)11625.00']);
    // Legacy prints N/A for the fixture broker's commission and uses 0 in the difference.
    assert.deepEqual(rows['Broker’s Comm(USD)'].values, ['', '3875.00']);
    assert.deepEqual(rows['Broker’s Comm(USD)'].displayValues, ['N/A', '(1.25%)3875.00']);
    assert.equal(rows['Broker’s Comm(USD)'].difference, '3875.00');
    // Nett Hire = gross hire - add comm - broker's comm.
    assert.deepEqual(rows['Nett Hire(USD/day)'].values, ['288750.00', '294500.00']);
  });

  it('adds the Legacy revenue rows and progressive totals (A8-05)', () => {
    const rows = rowsByLabel(buildTcCompareRows([fixture, actual], totals));
    assert.deepEqual(rows['Other Income(USD)'].values, ['500.00', '800.00']);
    assert.equal(rows['Other Income(USD)'].progressive, 'N/A');
    assert.deepEqual(rows['Nett Hire to invoice(USD)'].values, ['288000.00', '290000.00']);
    assert.equal(rows['Nett Hire to invoice(USD)'].progressive, '200000.00');
    assert.deepEqual(rows['Total Revenue(USD)'].values, ['288500.00', '290800.00']);
    assert.equal(rows['Total Revenue(USD)'].progressive, '207000.00');
    assert.deepEqual(rows['Total Received'].values, ['', '200000.00']);
    assert.equal(rows['Total Received'].difference, 'N/A');
    assert.equal(rows['Total Received'].progressive, 'N/A');
    assert.deepEqual(rows.Outstanding.values, ['', '90800.00']);
    assert.equal(rows.Outstanding.difference, 'N/A');
    assert.equal(rows['Add Comm(USD)'].progressive, '5000.00');
    assert.equal(rows['Broker’s Comm(USD)'].progressive, '2000.00');
    assert.equal(rows['Nett Hireage'].progressive, '150000.00');
    assert.equal(rows['Total Expenses(USD)'].progressive, '150000.00');
    assert.equal(rows['Profit/Day(USD)'].progressive, '57000.00');
    assert.equal(rows['Daily Gross Hire(USD/Day)'].progressive, 'N/A');
    assert.equal(rows['Gross Hire'].progressive, 'N/A');
  });

  it('shows Outstanding 0.00 once a Final / Accrual / FHS2 hire invoice exists', () => {
    const rows = rowsByLabel(buildTcCompareRows([fixture, actual], { ...totals, closingInvoices: 1 }));
    assert.deepEqual(rows.Outstanding.values, ['', '0.00']);
  });
});
