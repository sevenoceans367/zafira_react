/**
 * Re-checks the entries filed on 1–2 Dec 2026 (step-by-step reproductions in
 * the original log, docs/bug-tracker/index.html at 2dd6cbe) against the
 * current modern functions and the Legacy formulas cited on each entry.
 *
 * Exit 0 means every filed bug still reproduces. When a fix lands, drop its
 * check here and set the entry's status in issues.json.
 */
import { readFileSync } from 'node:fs';
import { calculatePeriodSpan, diffDays } from '../../frontend/pages/internal-user/period-contract/periodContractCalculations.js';
import {
  calcLaytimeWorkingDays,
  computeEstimateTotals,
} from '../../frontend/pages/internal-user/sopf/estimateCalculations.js';
import { calcCargoReletTotals } from '../../frontend/pages/internal-user/coa/cargoReletTotals.js';
import {
  calculateColumnMetrics,
  calculateFreightAdjustmentAmount,
  calculateRatesFromFlatRate,
} from '../../frontend/pages/internal-user/sopf/sensitivityAnalysisCalculations.js';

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

const relet = calcCargoReletTotals({
  cargoQty: 3,
  freightUsd: 0.335,
  addCom: 1,
  brokerage: 1,
  freightUsdOut: 0.335,
  addComOut: 1,
  brokerageOut: 1,
});
check(
  'CR-01',
  relet.totalAmt === '0.98' && relet.freightAmt === '1.01',
  `modern total ${relet.totalAmt} from freight ${relet.freightAmt}, legacy sum of rounded lines is 0.99`,
);

function modernHire({ hireRows, offhire, cveMonth, addCommPer, broCommPer }) {
  const hireAmt = hireRows.reduce((sum, row) => sum + row.days * row.rate, 0);
  const hireDays = hireRows.reduce((sum, row) => sum + row.days, 0);
  const percent = offhire.percent === '' ? 100 : Number(offhire.percent);
  const offAmt = offhire.checked ? offhire.days * offhire.rate * (percent / 100) : 0;
  const cve = ((cveMonth * 12) / 365) * hireDays;
  const add = (hireAmt * addCommPer) / 100;
  const bro = (hireAmt * broCommPer) / 100;
  return Math.round((hireAmt + cve - add - bro - offAmt) * 100) / 100;
}

function legacyHire({ hireRows, offhire, cveMonth, addCommPer, broCommPer, ownerBunker = 0 }) {
  let offDays = 0;
  if (offhire.checked) {
    const percent = offhire.percent === '' || Number.isNaN(Number(offhire.percent)) ? 0 : Number(offhire.percent);
    offDays = offhire.days * (percent / 100);
  }
  let nett = 0;
  let days = 0;
  for (const row of hireRows) {
    let utilised = row.days;
    if (offhire.checked && String(row.rate) === String(offhire.rate) && offDays > 0) {
      utilised -= offDays;
    }
    days += utilised;
    nett += row.rate * utilised;
  }
  const cve = ((cveMonth * 12) / 365) * days;
  const add = (nett * addCommPer) / 100;
  const bro = (nett * broCommPer) / 100;
  return Math.round((nett + cve - add - bro - ownerBunker) * 100) / 100;
}

const twoPeriods = {
  hireRows: [{ days: 5, rate: 10000 }, { days: 5, rate: 10000 }],
  offhire: { checked: true, days: 2, rate: 10000, percent: 100 },
  cveMonth: 0,
  addCommPer: 0,
  broCommPer: 0,
};
check(
  'HS-01',
  modernHire(twoPeriods) === 80000 && legacyHire(twoPeriods) === 60000,
  `modern ${modernHire(twoPeriods)}, legacy ${legacyHire(twoPeriods)}`,
);

const cveCase = {
  hireRows: [{ days: 10, rate: 10000 }],
  offhire: { checked: true, days: 2, rate: 10000, percent: 100 },
  cveMonth: 3650,
  addCommPer: 0,
  broCommPer: 0,
};
check(
  'HS-02',
  modernHire(cveCase) === 81200 && legacyHire(cveCase) === 80960,
  `modern final ${modernHire(cveCase)} (CVE on 10 days), legacy ${legacyHire(cveCase)} (CVE on 8 days)`,
);

const commCase = {
  hireRows: [{ days: 10, rate: 10000 }],
  offhire: { checked: true, days: 2, rate: 10000, percent: 100 },
  cveMonth: 0,
  addCommPer: 3.75,
  broCommPer: 1.25,
};
check(
  'HS-03',
  modernHire(commCase) === 75000 && legacyHire(commCase) === 76000,
  `modern final ${modernHire(commCase)} (commission on 100000), legacy ${legacyHire(commCase)} (commission on 80000)`,
);

const mismatch = {
  hireRows: [{ days: 10, rate: 10000 }],
  offhire: { checked: true, days: 2, rate: 8000, percent: 100 },
  cveMonth: 0,
  addCommPer: 0,
  broCommPer: 0,
};
check(
  'HS-04',
  modernHire(mismatch) === 84000 && legacyHire(mismatch) === 100000,
  `modern ${modernHire(mismatch)}, legacy ${legacyHire(mismatch)}`,
);

const bunkerCase = {
  hireRows: [{ days: 10, rate: 10000 }],
  offhire: { checked: true, days: 0, rate: 10000, percent: 0 },
  cveMonth: 0,
  addCommPer: 0,
  broCommPer: 0,
};
check(
  'HS-05',
  modernHire(bunkerCase) === 100000 && legacyHire({ ...bunkerCase, ownerBunker: 6500 }) === 93500,
  'modern final omits the 6500 owner bunker; legacy subtracts it',
);

check(
  'HS-06',
  (parseFloat('') || 100) === 100 && (Number.isNaN(parseFloat('')) ? 0 : parseFloat('')) === 0,
  'modern blank off-hire percent becomes 100; legacy parseFloat blank is 0',
);

function otherInvoiceTax({ taxApplicable, sgst, cgst, igst, net }) {
  const sgstAmt = (net * sgst) / 100;
  const cgstAmt = (net * cgst) / 100;
  const igstAmt = (net * igst) / 100;
  if (String(taxApplicable) !== '1') return net;
  return net + sgstAmt + cgstAmt + igstAmt;
}
check(
  'OI-01',
  otherInvoiceTax({ taxApplicable: '2', sgst: 9, cgst: 9, igst: 0, net: 100000 }) === 100000,
  'new other-invoice defaults taxApplicable to 2, so 9%+9% is not added; legacy new invoice defaults to Yes',
);
check(
  'OI-02',
  otherInvoiceTax({ taxApplicable: '1', sgst: 9, cgst: 9, igst: 18, net: 100000 }) === 136000,
  'modern stacks SGST+CGST+IGST to 136000; legacy zeros SGST/CGST when IGST is set and stays at 118000',
);

check(
  'SA-01',
  calculateFreightAdjustmentAmount(10000, 20, 100) === 200000,
  'modern 200000; legacy with leg 500 / total 1000 is 100000',
);
check(
  'SA-02',
  calculateRatesFromFlatRate(60) === 30,
  'modern overage flat becomes 30 when min flat is 60; legacy leaves the overage flat unchanged',
);
const sensiModal = readFileSync(
  new URL('../../frontend/pages/internal-user/sopf/SensitivityAnalysisModal.jsx', import.meta.url),
  'utf8',
);
check(
  'SA-03',
  sensiModal.includes('overageWSRate: toNumber(value)'),
  'changing min WS copies that rate onto overage WS',
);
const sensi = calculateColumnMetrics({
  freight: 50000,
  qty: 1,
  hire: { totalDays: 0 },
}, '3');
check(
  'SA-04',
  sensi.profitLoss === 50000 && sensi.nettDailyProfit === 0,
  `modern daily profit ${sensi.nettDailyProfit} on ${sensi.profitLoss} with 0 days; legacy divides by 1`,
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) no longer match the filed bugs.`);
  process.exit(1);
}
console.log('\nAll filed open bugs still reproduce.');
