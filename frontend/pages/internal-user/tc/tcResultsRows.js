/**
 * Right-hand Revenue / Expenses / P&L panels of the TC worksheet, with the formulas the SOPF Edit TC Recap uses
 * (TcFixtureFormPage.jsx tcResults / expensePartyTotals): Legacy updatetcestimatecal.php:581-649 waterfall,
 * TC Earnings = Total Rev − Total Expenses (updatetcestimatecal.php:743), P&L (Adj. Pre TC) = TC Earnings −
 * Pre-TC expenses, Daily P&L = TC Earnings / utilisation days.
 *
 * The worksheet's TC Expense "Account" is the saved expense type (EXPENSETYPEID, expense_type_master):
 * 1 Charterer, 2 Shipowner, 3 Technical. Technical counts in neither Ref row.
 */
import { resolveNetHireInExpenseForContract } from './tcInRecapCalcs.js';

export const EXPENSE_TYPE_CHARTERER = '1';
export const EXPENSE_TYPE_SHIPOWNER = '2';

export function formatResult(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
}

export function formatSignedResult(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  const abs = Math.abs(n).toFixed(2);
  if (n > 0) return `+${abs}`;
  if (n < 0) return `-${abs}`;
  return abs;
}

function sumAmounts(rows, match) {
  return (rows || []).reduce((sum, row) => (match(row) ? sum + (Number(row.amount) || 0) : sum), 0);
}

/** Ref Charterers / Ref Owners: TC Expense rows by Account plus Pre-TC expenses by their saved type. */
export function expensePartyTotals(otherExpenses = [], itineraryExpenses = []) {
  const byAccount = (id) => (row) => String(row.expenseTypeId ?? '').trim() === id;
  const byPreTcType = (party) => (row) => String(row.expenseType || '').trim().toLowerCase() === party;
  return {
    refCharterers: sumAmounts(otherExpenses, byAccount(EXPENSE_TYPE_CHARTERER))
      + sumAmounts(itineraryExpenses, byPreTcType('charterer')),
    refOwners: sumAmounts(otherExpenses, byAccount(EXPENSE_TYPE_SHIPOWNER))
      + sumAmounts(itineraryExpenses, byPreTcType('owner')),
  };
}

/**
 * @param {object} args
 * @param {object} args.totals calcTcTotals output for the worksheet form
 * @param {number} args.totalExpenses Add-to-TTL TC Expenses + Final Hire-age (the worksheet's Total Expenses)
 * @param {number} args.incomeTotal Other Income total
 * @param {number} args.itineraryExpenseTotal Pre-TC expenses total
 */
export function buildTcResultsRows({
  totals = {},
  totalExpenses = 0,
  incomeTotal = 0,
  itineraryExpenseTotal = 0,
  otherExpenses = [],
  itineraryExpenses = [],
  contractType = '',
  tcInExpenses = null,
} = {}) {
  const totalRev = Number(totals.totalRev) || 0;
  const voyageEarn = Number(totals.voyageEarn);
  const profit = Number.isFinite(voyageEarn) && String(totals.voyageEarn ?? '') !== ''
    ? voyageEarn
    : (totalRev - totalExpenses);
  const utilisationDays = Number(totals.utilisationDays) || 0;
  const netTcDays = Number(totals.netTcDays ?? totals.utilisationDays) || 0;
  const party = expensePartyTotals(otherExpenses, itineraryExpenses);

  return {
    nettRev: formatResult(totals.nettRev),
    lessOffHire: formatResult(totals.lessOffHire),
    cve: formatResult(totals.cve),
    ilohcAmt: formatResult(totals.ilohcAmt),
    nettHireInvoice: formatResult(totals.nettHireInvoice),
    otherIncome: formatResult(incomeTotal),
    totalRev: formatResult(totalRev),
    netTcDays: netTcDays ? String(Number(netTcDays.toFixed(4))) : '0',
    netHire: formatResult(totals.nettHire),
    netHirePerDay: formatResult(totals.netHirePerDay),
    refCharterers: formatResult(party.refCharterers),
    refOwners: formatResult(party.refOwners),
    // Same Net Hire Expense as the TC In hire-recap popup; null hides the row for TC Out.
    netHireInExpense: resolveNetHireInExpenseForContract(contractType, tcInExpenses),
    totalExp: formatResult(totalExpenses),
    profit: formatResult(profit),
    bunkerDiffAmt: formatSignedResult(totals.bunkerDiffAmt),
    profitAdjPreTc: formatResult(profit - itineraryExpenseTotal),
    profitPerDay: utilisationDays ? (profit / utilisationDays).toFixed(2) : formatResult(0),
  };
}

/** Panel rows in the recap's order and labels. `accent` is the recap's row highlight. */
export function tcResultsPanels(results) {
  return [
    {
      title: 'Revenue',
      rows: [
        { label: 'Nett Rev', value: results.nettRev, accent: 'blue' },
        { label: 'Less Off Hire (incl bunkers)', value: results.lessOffHire },
        { label: 'CVE', value: results.cve },
        { label: 'ILOHC', value: results.ilohcAmt },
        { label: 'Nett Hire to Invoice', value: results.nettHireInvoice },
        { label: 'Other Income', value: results.otherIncome },
        { label: 'Total Revenue', value: results.totalRev, accent: 'orange' },
        { label: 'Net TC Days', value: results.netTcDays },
        { label: 'Net Hire (USD)', value: results.netHire },
        { label: 'Net Hire/Day', value: results.netHirePerDay },
      ],
    },
    {
      title: 'Expenses',
      rows: [
        { label: 'Ref Charterers', value: results.refCharterers },
        { label: 'Ref Owners', value: results.refOwners },
        ...(results.netHireInExpense != null
          ? [{ label: 'Net Hire In Expense', value: results.netHireInExpense, accent: 'blue' }]
          : []),
        { label: 'Total Expenses', value: results.totalExp, accent: 'orange' },
      ],
    },
    {
      title: 'P&L',
      rows: [
        { label: 'TC Earnings', value: results.profit, accent: 'orange' },
        { label: 'Bunker Differential', value: results.bunkerDiffAmt },
        { label: 'P&L (Adj. Pre TC)', value: results.profitAdjPreTc },
        { label: 'Daily P&L', value: results.profitPerDay },
      ],
    },
  ];
}
