// Reproduce the TC Recap findings on the audited modern revision.
import assert from 'node:assert/strict';
import { mapTcDetail, toDbDate } from '../../backend/src/services/tcEstimateMappers.js';
import { applyCommittedValue } from '../../frontend/packages/shared-ui/src/components/dmyDateInputHelpers.js';
import {
  calcTcInFinalHireage, calcTcInGrossHireExpense, copyDeliveryBunkersToRedelivery,
  resolveHireRow, resolveNetHireInExpenseForContract, syncPeriodOneToLegacy,
} from '../../frontend/pages/internal-user/tc/tcInRecapCalcs.js';
import { calcTcTotals } from '../../frontend/services/tcEstimates.js';

const dates = { deliveryDate: '08-11-2026 00:00', redeliveryDate: '30-11-2026 00:00' };
const leg = { ...dates, dailyHire: '10000' };
const base = { recapVersion: 1, hires: [leg] };
const fp = { input: { value: '' }, setDate() {} };
const masterOnly = mapTcDetail({
  TCOUTID: 14, DEL_DATE: '2026-11-08 00:00:00', RE_DEL_DATE: '2026-11-30 00:00:00',
});
applyCommittedValue(fp, masterOnly.delDate);
assert.equal(fp.input.value, '08-11-2026');
applyCommittedValue(fp, dates.deliveryDate);
assert.equal(fp.input.value, '08-11-2026 00:00');
assert.equal(toDbDate(masterOnly.delDate, true), '2026-11-08 08:00:00');
console.log('TC-01: master fallback strips midnight; picker preserves explicit midnight');

const deliveryBunkers = [{ bunkerId: '1', qty: '12', price: '500' }];
const redeliveryBunkers = [{ bunkerId: '1', qty: '12', price: '400' }];
const rewritten = copyDeliveryBunkersToRedelivery(deliveryBunkers, dates.redeliveryDate);
assert.equal(rewritten[0].price, '500');
assert.equal(calcTcInFinalHireage({ ...base, deliveryBunkers, redeliveryBunkers: rewritten }).finalHireage, '220000.00');
assert.equal(calcTcInFinalHireage({ ...base, deliveryBunkers, redeliveryBunkers }).finalHireage, '221200.00');
console.log('TC-02: editing delivery can erase the $1,200 bunker differential');

const withBunkers = { ...base, deliveryBunkers, redeliveryBunkers };
assert.equal(calcTcInGrossHireExpense(withBunkers).netHireExpense, '220000.00');
assert.equal(resolveNetHireInExpenseForContract('tcinout', withBunkers), '220000.00');
assert.equal(calcTcInFinalHireage(withBunkers).finalHireage, '221200.00');
console.log('TC-03: bunker differential reaches Final Hireage but not either Net Hire Expense display');

const cve = calcTcInGrossHireExpense({ ...base, terms: { cveMonth: '3000' } });
assert.equal(cve.totalHirePayable, '223000.00');
assert.equal(resolveHireRow({ ...leg, cveMonth: '3000' }).cveAmt, '2169.86');
const tcOut = calcTcTotals({
  cveMonth: '3000', hirePeriods: [{ delDate: dates.deliveryDate, reDelDate: dates.redeliveryDate, hireRate: '12000' }],
  offHires: [{ from: '10-11-2026 00:00', to: '12-11-2026 00:00', hireRate: '12000' }],
});
assert.equal(tcOut.netTcDays, '20');
assert.equal(tcOut.cve, '2000.00');
assert.equal(tcOut.totalRev, '242000.00');
console.log('TC-04: TC In adds $3,000 flat; TC Out prorates $3,000 to $2,000 net-day CVE');

const afterTermsEdit = syncPeriodOneToLegacy({
  ...base, periods: [{ terms: { cveMonth: '3000' }, hires: [{ ...leg, cveMonth: '0' }] }],
});
assert.equal(calcTcInFinalHireage(afterTermsEdit).finalHireage, '220000.00');
assert.equal(calcTcInFinalHireage({ ...afterTermsEdit, hires: [{ ...leg, cveMonth: '3000' }] }).finalHireage, '222169.86');
console.log('TC-05: editing the visible CVE term leaves the per-leg parent amount stale');

const edit = resolveHireRow({ ...leg, voyageDays: '25' }, { keepDays: true });
assert.equal(edit.hireage, '250000.00');
assert.equal(calcTcInGrossHireExpense({ hires: [edit] }).tripHireAmt, '220000.00');
console.log('TC-06: manual dated trip row and the summary disagree');
