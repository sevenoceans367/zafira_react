/**
 * Re-checks the open entries in docs/bug-tracker/index.html against the
 * current modern functions and the Legacy formulas cited on each entry.
 *
 * Exit 0 means every filed bug still reproduces. A later fix should append
 * a resolution entry on the HTML log; do not rewrite the original entry.
 */
import { readFileSync } from 'node:fs';
import { calculatePeriodSpan, diffDays } from '../../frontend/pages/internal-user/period-contract/periodContractCalculations.js';
import {
  calcLaytimeWorkingDays,
  computeEstimateTotals,
} from '../../frontend/pages/internal-user/sopf/estimateCalculations.js';

const failures = [];

function check(id, ok, detail) {
  if (ok) {
    console.log(`PASS ${id} ${detail}`);
    return;
  }
  failures.push(`${id} ${detail}`);
  console.error(`FAIL ${id} ${detail}`);
}

// PC-01 — reverse month span. Legacy options.php getDaysAfterDate stores
// 31-03-2024 / 30-06-2024 for 3 / 6 months from 01-01-2024.
const span = calculatePeriodSpan({
  deliveryDate: '01-01-2024',
  reDelMinDate: '31-03-2024',
  reDelMaxDate: '30-06-2024',
  periodType: '1',
});
check(
  'PC-01',
  span.periodMin === '2' && span.periodMax === '5',
  `modern period ${span.periodMin}/${span.periodMax}, legacy 3/6`,
);

// PC-02 — dated off-hire with no clock time. Legacy getTimeDiff → NaN → 0.
const offHireDays = diffDays('01-01-2024', '05-01-2024');
check(
  'PC-02',
  offHireDays === '4.0000',
  `modern days ${offHireDays} ($40000 at $10000/day), legacy 0.00 ($0)`,
);

const periodPage = readFileSync(
  new URL('../../frontend/pages/internal-user/period-contract/AddPeriodContractPage.jsx', import.meta.url),
  'utf8',
);
check(
  'PC-03',
  periodPage.includes('calculatePeriodSpan') && !periodPage.includes('calculateRedeliveryDates'),
  'page derives period length from redelivery dates and never calls the forward redelivery-date helper',
);

// SOPF-01 — Worldscale amount ignores distance leg / total distance.
const ws = computeEstimateTotals({
  tankerWsRows: [{
    minCargoQty: '10000',
    minFlatRate: '20',
    minWs: '100',
    minDisLeg: '500',
    minDistance: '1000',
    oveCargoQty: '0',
    oveFlatRate: '0',
    oveWs: '0',
  }],
});
check(
  'SOPF-01',
  ws.tankerWsRows[0].minAmount === '200000',
  `modern min amount ${ws.tankerWsRows[0].minAmount}, legacy 100000.00`,
);

// SOPF-02 — blank Other Income add-comm percent. Legacy parseFloat('') → net 0.
const income = computeEstimateTotals({
  otherIncomeRows: [{ amount: '25000', addComm: '' }],
});
check(
  'SOPF-02',
  String(income.otherIncomeRows[0].netAmount) === '25000',
  `modern net ${income.otherIncomeRows[0].netAmount}, legacy 0.00`,
);

// SOPF-03 / SOPF-04 — demurrage is added into Voyage Earnings, and a blank
// demurrage commission percent becomes brokerage + address commission.
const dem = computeEstimateTotals({
  brokeragePercent: '1.25',
  addCommPercent: '2.5',
  portLegs: [{ demmDaysLp: '5', demmRateLp: '10000', loadPortTerms: '4' }],
});
check(
  'SOPF-03',
  String(dem.demurrageRevenue) === '50000' && String(dem.voyageEarnings) === '48750',
  `modern voyage earnings ${dem.voyageEarnings} (includes demurrage ${dem.demurrageRevenue} minus default commission), legacy txtVoyageEarnings 0.00`,
);
check(
  'SOPF-04',
  String(dem.demurrageBrokerPercent) === '2.5' && String(dem.demurrageBrokerAmt) === '1250',
  `modern demurrage commission ${dem.demurrageBrokerAmt} at ${dem.demurrageBrokerPercent}% (address commission fallback; freight brokerage resolved to 0), legacy operational cost has no demurrage commission`,
);
check(
  'SOPF-05',
  dem.portLegs[0].ddcLpNett === '50000.00' && dem.portLegs[0].ddcLpReal === '50000.00',
  `modern demurrage net ${dem.portLegs[0].ddcLpNett}, legacy net at 3.75% ADD comm is 48125.00`,
);

// SOPF-06 — laytime working days. PHP txtWDays uses toFixed(3).
const laytimeDays = calcLaytimeWorkingDays(100, 30, 1, 2);
const legacyLaytime = Number((((100 / 30) / 24) * 1).toFixed(3));
check(
  'SOPF-06',
  laytimeDays === 0.14 && legacyLaytime === 0.139,
  `modern ${laytimeDays}, legacy ${legacyLaytime}`,
);

// SOC freight invoice — transcribed from OpsVcFreightInvoicePage totals
// and invoice.php getAmountThereOff. The page is JSX, so this block
// repeats the arithmetic that was read at those lines.
function money2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function modernFreight({
  gross, percentThereOff, brokeragePercent, addComPercent, gstOnBrokPercent,
  demChecked, adjAdd, adjSub, priorPaid, sgst, cgst,
}) {
  const freightDue = percentThereOff > 0 ? money2((gross * percentThereOff) / 100) : 0;
  const brokerage = percentThereOff > 0 ? money2((gross * brokeragePercent) / 100) : 0;
  const addCom = percentThereOff > 0 ? money2((gross * addComPercent) / 100) : 0;
  const gstOnBrok = money2((brokerage * gstOnBrokPercent) / 100);
  const netPayable = money2(
    freightDue + adjAdd + demChecked - adjSub - brokerage - addCom - gstOnBrok,
  );
  const netPayableTax = money2(netPayable + money2((netPayable * sgst) / 100) + money2((netPayable * cgst) / 100));
  return { brokerage, addCom, gstOnBrok, netPayable, netPayableTax, priorPaidIgnored: priorPaid };
}

function legacyFreight(input) {
  const freightDue = money2((input.gross * input.percentThereOff) / 100);
  const brokOnDem = money2((input.demChecked * input.brokeragePercent) / 100);
  const addOnDem = money2((input.demChecked * input.addComPercent) / 100);
  const brokerage = money2((input.gross * input.brokeragePercent) / 100) + brokOnDem;
  const addCom = money2((input.gross * input.addComPercent) / 100) + addOnDem;
  const gstOnBrok = money2((brokerage * input.gstOnBrokPercent) / 100);
  const addAdj = input.adjAdd - input.pa0001Add;
  const lessAdj = input.adjSub - input.pa0001Less;
  const netPayable = money2(
    freightDue + addAdj + input.demChecked - lessAdj - brokerage - addCom - gstOnBrok,
  );
  const sgstAmt = money2((netPayable * input.sgst) / 100);
  const cgstAmt = money2((netPayable * input.cgst) / 100);
  const afterPrior = money2(netPayable - input.priorPaid);
  const netPayableTax = money2(afterPrior + sgstAmt + cgstAmt);
  return { brokerage, addCom, gstOnBrok, netPayable, netPayableTax };
}

const demInput = {
  gross: 100000,
  percentThereOff: 100,
  brokeragePercent: 2.5,
  addComPercent: 1.25,
  gstOnBrokPercent: 18,
  demChecked: 10000,
  adjAdd: 0,
  adjSub: 0,
  pa0001Add: 0,
  pa0001Less: 0,
  priorPaid: 0,
  sgst: 0,
  cgst: 0,
};
const modernDem = modernFreight(demInput);
const legacyDem = legacyFreight(demInput);
check(
  'SOC-01',
  modernDem.netPayable === 105800 && legacyDem.netPayable === 105380,
  `modern payable ${modernDem.netPayable}, legacy ${legacyDem.netPayable}`,
);

const paInput = {
  ...demInput,
  demChecked: 0,
  brokeragePercent: 0,
  addComPercent: 0,
  gstOnBrokPercent: 0,
  adjAdd: 5000,
  pa0001Add: 5000,
};
check(
  'SOC-02',
  modernFreight(paInput).netPayable === 105000 && legacyFreight(paInput).netPayable === 100000,
  `modern payable ${modernFreight(paInput).netPayable}, legacy ${legacyFreight(paInput).netPayable}`,
);

const taxInput = {
  ...demInput,
  demChecked: 0,
  brokeragePercent: 0,
  addComPercent: 0,
  gstOnBrokPercent: 0,
  priorPaid: 40000,
  sgst: 9,
  cgst: 9,
};
check(
  'SOC-03',
  modernFreight(taxInput).netPayableTax === 118000 && legacyFreight(taxInput).netPayableTax === 78000,
  `modern after tax ${modernFreight(taxInput).netPayableTax}, legacy ${legacyFreight(taxInput).netPayableTax}`,
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) no longer match the filed bugs.`);
  process.exit(1);
}
console.log('\nAll filed open bugs still reproduce.');
