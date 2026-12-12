import { BASE, parseJson, toQuery } from './opsTc.js';

/** Legacy: owner_related_cost_master.LASER_CODE of "Previous adjustments". */
export const PREVIOUS_ADJUSTMENT_ORC = 'PA0001';

/** PHP/JS parseFloat style: blank or NaN -> 0. */
export function num(value) {
  const n = parseFloat(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}
const str = (value) => (value == null ? '' : String(value).trim());
export const fix = (value, digits = 2) => Number(Number(value).toFixed(digits));

/* Same calculation as the server (backend/src/services/hireStatementTcDb.js, Legacy getFullClaculation);
 * the server recomputes every total on save. */
/** getTimeDiff (TC:506): days between 'dd-mm-yyyy hh:mm' strings, toFixed(5); blank -> 0. */
export function diffDays(toStr, fromStr) {
  const ms = (value) => {
    const match = String(value || '').trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/);
    if (!match) return NaN;
    const [, d, m, y, h = '0', mi = '0'] = match;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(mi));
  };
  const diff = (ms(toStr) - ms(fromStr)) / 86400000;
  return Number.isFinite(diff) ? Number(diff.toFixed(5)) : 0;
}

/** getString1 (TC:132): 'dd-mm-yyyy hh:mm' -> 'yyyy/mm/dd hh:mm' for the Legacy string comparison. */
function sortKey(value) {
  const [datePart = '', timePart] = String(value || '').split(' ');
  const [d, m, y] = datePart.split('-');
  return `${y}/${m}/${d} ${timePart}`;
}

const sumAmounts = (rows) => rows.reduce((sum, row) => sum + num(row.amount), 0);
const bunkerRowAmount = (row) => num(row.qty) * num(row.price);

/**
 * getFullClaculation (TC:595-1031). Every figure follows the Legacy order of rounding.
 * input: periods[{randomId, rate, hireFrom, hireTo, ballast, addCommPer, broCommPer, cveMonth}], chk flags,
 * offhireRows[{offFrom, offTo, percent, days, hireRate, bunkers[{bunkerId, qty, price}]}],
 * addRows/subRows/holdRows/surveyRows/adjAddRows/adjSubRows, bunkerDelRows/RedelRows/OverRows,
 * recoveries[{amount}] and prevStatements[{pAmt}] (already filtered to the ticked ones).
 */
export function computeTcHireTotals(input = {}) {
  const periods = input.periods || [];
  const chkOffhire = Boolean(input.chkOffhire);
  const offhireRows = chkOffhire ? (input.offhireRows || []) : [];
  const graded = (rows = []) => rows.filter((row) => str(row.bunkerId));

  let ownersBunker = 0;
  const offRows = offhireRows.map((row) => {
    const pct = num(row.percent);
    let effective;
    let fieldDays;
    if (str(row.offTo) && str(row.offFrom)) {
      effective = (diffDays(row.offTo, row.offFrom) * pct) / 100;
      fieldDays = fix(effective, 5);
    } else {
      effective = (num(row.days) * pct) / 100;
      fieldDays = num(row.days);
    }
    // Legacy counts every off-hire bunker row, with or without a grade (invoice_hiretc.php:643-658).
    const bunkers = (row.bunkers || []).map((b) => ({ ...b, amount: fix(bunkerRowAmount(b), 2) }));
    ownersBunker += (row.bunkers || []).reduce((sum, b) => sum + bunkerRowAmount(b), 0);
    return {
      ...row,
      effectiveDays: effective,
      days: fieldDays,
      amount: fix(effective * num(row.hireRate), 2),
      bunkers,
    };
  });

  const periodRows = periods.map((period) => {
    const rate = num(period.rate);
    let days = diffDays(period.hireTo, period.hireFrom);
    for (const off of offRows) {
      if (rate !== num(off.hireRate) || !(off.days > 0)) continue;
      if (str(off.offTo) && str(off.offFrom)) {
        if (sortKey(off.offFrom) >= sortKey(period.hireFrom) && sortKey(off.offTo) <= sortKey(period.hireTo)) {
          days -= off.days;
        }
      } else {
        days -= (num(off.days) * num(off.percent)) / 100;
      }
    }
    let nett = rate * days;
    const hireExBallast = fix(nett, 2);
    if (input.chkBallast) nett += fix(num(period.ballast), 2);
    return {
      randomId: period.randomId,
      utilisedDays: fix(days, 5),
      hireExBallast,
      hireAmt: fix(nett, 2),
      addComm: fix((nett * num(period.addCommPer)) / 100, 2),
      broComm: fix((nett * num(period.broCommPer)) / 100, 2),
      cve: fix((((num(period.cveMonth) * 12) / 365) * days), 2),
    };
  });

  const totalHire = fix(periodRows.reduce((s, r) => s + r.hireAmt, 0), 2);
  const addCommTotal = fix(periodRows.reduce((s, r) => s + r.addComm, 0), 2);
  const broCommTotal = fix(periodRows.reduce((s, r) => s + r.broComm, 0), 2);
  const cveTotal = fix(periodRows.reduce((s, r) => s + r.cve, 0), 2);
  const ballastTotal = fix(periods.reduce((s, p) => s + fix(num(p.ballast), 2), 0), 2);

  let prevSum = 0;
  for (const row of input.prevStatements || []) prevSum += num(row.pAmt);
  for (const row of input.recoveries || []) prevSum += num(row.amount);

  const adjAdd = input.adjAddRows || [];
  const adjSub = input.adjSubRows || [];
  let otherAdd = fix(sumAmounts(input.addRows || []), 2);
  let preAdd = 0;
  let hasPrevAdj = false;
  for (const row of adjAdd) {
    if (str(row.orcId) === PREVIOUS_ADJUSTMENT_ORC) {
      preAdd += num(row.amount);
      hasPrevAdj = true;
    } else {
      preAdd = 0; // Legacy resets the accumulator on any other row (order dependent)
    }
  }
  const addAdj = fix(sumAmounts(adjAdd), 2) - preAdd;
  otherAdd += cveTotal;
  let otherLess = fix(sumAmounts(input.subRows || []), 2);
  let preLess = 0;
  let previousAdjustment = preAdd;
  for (const row of adjSub) {
    if (str(row.orcId) === PREVIOUS_ADJUSTMENT_ORC) {
      preLess += num(row.amount);
      previousAdjustment = preAdd - preLess;
      hasPrevAdj = true;
    } else {
      preLess = 0;
    }
  }
  const lessAdj = fix(sumAmounts(adjSub), 2) - preLess;
  const hold = fix(sumAmounts(input.holdRows || []), 2);
  for (const row of input.surveyRows || []) {
    if (row.chkOwnerAcc) otherAdd += num(row.amount);
    else otherLess += num(row.amount);
  }
  otherAdd += hold;
  const bunkerSum = (rows) => graded(rows).reduce((s, r) => s + fix(bunkerRowAmount(r), 2), 0);
  if (input.chkDelivery) otherAdd += bunkerSum(input.bunkerDelRows);
  if (input.chkRedelivery) otherLess += bunkerSum(input.bunkerRedelRows);
  if (input.chkOverconsp) otherLess += bunkerSum(input.bunkerOverRows);
  otherLess += addCommTotal + broCommTotal;

  const final = totalHire + otherAdd + addAdj - otherLess - ownersBunker - lessAdj;
  const finalAmt = fix(final, 2);
  const balance = fix(final - prevSum, 2);
  return {
    periodRows,
    offhireRows: offRows,
    totalHire,
    ballastTotal,
    addCommTotal,
    broCommTotal,
    cveTotal,
    ownersBunker: fix(ownersBunker, 2),
    finalAmt,
    balance,
    hasPrevAdj,
    previousAdjustment: hasPrevAdj ? fix(previousAdjustment, 2) : 0,
    payableAfterPrevAdj: hasPrevAdj ? fix(balance + previousAdjustment, 2) : balance,
  };
}

/** The calculation input for a form-shaped statement (periods carry the estimate rates). */
export function calcInputFromForm(form) {
  return {
    periods: (form.periods || []).map((p) => ({
      randomId: p.randomId,
      rate: p.dailyRate,
      hireFrom: p.hireFrom,
      hireTo: p.hireTo,
      ballast: p.ballastBonus,
      addCommPer: p.addCommPer,
      broCommPer: p.broCommPer,
      cveMonth: p.cveMonth,
    })),
    chkOffhire: form.chkOffhire,
    chkBallast: form.chkBallast,
    chkDelivery: form.chkDelivery,
    chkRedelivery: form.chkRedelivery,
    chkOverconsp: form.chkOverconsp,
    offhireRows: form.offhireRows,
    addRows: form.addRows,
    subRows: form.subRows,
    holdRows: form.holdRows,
    surveyRows: form.surveyRows,
    adjAddRows: form.adjAddRows,
    adjSubRows: form.adjSubRows,
    bunkerDelRows: form.bunkerDelRows,
    bunkerRedelRows: form.bunkerRedelRows,
    bunkerOverRows: form.bunkerOverRows,
    recoveries: (form.recoveries || []).filter((r) => r.checked),
    prevStatements: (form.prevStatements || []).filter((p) => p.checked),
  };
}


const HS = `${BASE}/ops-tc/hire-statement`;

export async function fetchTcHireStatementForm(params = {}) {
  const response = await fetch(`${HS}${toQuery(params)}`);
  return parseJson(response, 'Failed to load hire statement.');
}

/** payload = form fields + comId/randomId/page/status; files = File[] (attach_file). */
export async function saveTcHireStatement(payload, files = []) {
  const body = new FormData();
  body.append('payload', JSON.stringify(payload));
  files.forEach((file) => body.append('attach_file', file));
  const response = await fetch(HS, { method: 'POST', body });
  return parseJson(response, 'Failed to save hire statement.');
}

export async function receiveTcHireStatementPayment(invoiceId, { amount, paymentDate, remarks }, files = []) {
  const body = new FormData();
  body.append('payload', JSON.stringify({ amount, paymentDate, remarks }));
  files.forEach((file) => body.append('attach_file', file));
  const response = await fetch(`${HS}/${encodeURIComponent(invoiceId)}/payment`, { method: 'POST', body });
  return parseJson(response, 'Failed to record payment.');
}

export async function reopenTcHireStatement(invoiceId) {
  const response = await fetch(`${HS}/${encodeURIComponent(invoiceId)}/reopen`, { method: 'POST' });
  return parseJson(response, 'Failed to open hire statement.');
}

export async function deleteTcHireStatement(invoiceId) {
  const response = await fetch(`${HS}/${encodeURIComponent(invoiceId)}`, { method: 'DELETE' });
  return parseJson(response, 'Failed to delete hire statement.');
}

async function downloadPdf(url, fallbackName, fallbackMessage) {
  const response = await fetch(url);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || fallbackMessage);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const filename = disposition.match(/filename="?([^"]+)"?/i)?.[1] || fallbackName;
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

/** PDF case 70. */
export function downloadTcHireStatementPdf(invoiceId) {
  return downloadPdf(`${HS}/${encodeURIComponent(invoiceId)}/pdf`, `Hire-Statement-${invoiceId}.pdf`, 'Failed to download hire statement PDF.');
}

/** PDF case 84 (provisional statement for the trip). */
export function downloadTcHireProvisionalPdf(comId, randomId) {
  return downloadPdf(
    `${HS}/provisional-pdf${toQuery({ comid: comId, randomid: randomId })}`,
    'Hire Provisional Statement.pdf',
    'Failed to download provisional statement.',
  );
}
