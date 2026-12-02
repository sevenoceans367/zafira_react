/** Port of PHP invoice_hire.php getFullClaculation (l.535-860) for the VC hire statement. */

function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function money2(value) {
  return Number(parseAmount(value).toFixed(2));
}

function days5(value) {
  return Number(parseAmount(value).toFixed(5));
}

/** PHP roundToTwo: +(Math.round(num + "e+2") + "e-2"). */
function roundToTwo(value) {
  return Number(`${Math.round(Number(`${value}e+2`))}e-2`);
}

function sumAmounts(rows) {
  return (rows || []).reduce((sum, row) => sum + parseAmount(row.amount), 0);
}

export function parseDmyDateTime(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (!match) return null;
  const [, dd, mm, yyyy, hh = '0', mi = '0'] = match;
  const date = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(mi));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function daysBetween(fromStr, toStr) {
  const from = parseDmyDateTime(fromStr);
  const to = parseDmyDateTime(toStr);
  if (!from || !to) return 0;
  return Math.max(0, (to.getTime() - from.getTime()) / 86400000);
}

/** Bunker rows count only once a grade is chosen (PHP l.541-552). */
function bunkerAmount(rows) {
  return (rows || [])
    .filter((row) => row.bunkerId)
    .reduce((sum, row) => sum + money2(parseAmount(row.qty) * parseAmount(row.price)), 0);
}

/**
 * PHP l.597-641: off-hire days = (dated span, or typed days) × % / 100 with a blank % read as 0;
 * amount = days × off-hire rate; owner bunkers = Σ qty × price of the row's bunker lines.
 */
export function offhireFigures(row = {}) {
  const percent = parseAmount(row.percent);
  const hasDates = Boolean(String(row.offFrom || '').trim()) && Boolean(String(row.offTo || '').trim());
  const baseDays = hasDates ? days5(daysBetween(row.offFrom, row.offTo)) : parseAmount(row.days);
  const days = (baseDays * percent) / 100;
  // With dates PHP writes the %-adjusted days back into txtOffHireDays; typed days stay as typed.
  const fieldDays = hasDates ? days.toFixed(5) : String(row.days ?? '');
  return {
    days,
    fieldDays,
    // PHP l.670-686: hire rows lose the field value (dated) or typed days × % (undated).
    deductDays: hasDates ? Number(fieldDays) : days,
    deducts: Number(fieldDays) > 0,
    amount: money2(days * parseAmount(row.hireRate)),
    bunkerAmt: (row.bunkerRows || []).reduce((sum, b) => sum + parseAmount(b.qty) * parseAmount(b.price), 0),
  };
}

export function computeHireStatementTotals({
  form = {},
  hireDayRows = [],
  offhireRows = [],
  addRows = [],
  subRows = [],
  adjAddRows = [],
  adjSubRows = [],
  holdRows = [],
  surveyRows = [],
  bunkerDelRows = [],
  bunkerRedelRows = [],
  bunkerOverRows = [],
  ballastBonus = 0,
}) {
  const offhire = form.chkOffhire
    ? offhireRows.map((row) => ({ rate: parseAmount(row.hireRate), ...offhireFigures(row) }))
    : [];
  const ownerBunker = offhire.reduce((sum, row) => sum + row.bunkerAmt, 0);

  // PHP l.647-704: each hire row loses every off-hire whose rate equals the row's daily rate.
  const hireRows = hireDayRows.map((row) => {
    const rate = parseAmount(row.dailyRate);
    let invDays = row.hireFrom && row.hireTo ? days5(daysBetween(row.hireFrom, row.hireTo)) : 0;
    for (const off of offhire) {
      if (rate === off.rate && off.deducts) invDays -= off.deductDays;
    }
    return {
      invDays: invDays.toFixed(5),
      invHire: money2(rate * invDays),
    };
  });

  const hireDays = days5(hireRows.reduce((sum, row) => sum + Number(row.invDays), 0));
  const hireAmt = money2(hireRows.reduce((sum, row) => sum + row.invHire, 0));
  const remainingDays = days5(hireDayRows.reduce((sum, row, index) => (
    sum + Math.max(0, parseAmount(row.remainingDays) - Number(hireRows[index].invDays))
  ), 0));

  // PHP l.741-758: CVE on the invoice days left after off-hire; commissions on the hire after off-hire.
  const cveAmt = ((parseAmount(form.cve) * 12) / 365) * hireDays;
  let nettHire = hireAmt;
  if (form.chkBallastBonus) nettHire += Number(parseAmount(ballastBonus).toFixed(4));
  const addCommAmt = (nettHire * parseAmount(form.addCommPer)) / 100;
  const broCommAmt = (nettHire * parseAmount(form.broCommPer)) / 100;

  let otherAdd = money2(sumAmounts(addRows)) + cveAmt;
  let otherLess = money2(sumAmounts(subRows));
  for (const row of surveyRows || []) {
    if (row.chkOwnerAcc) otherAdd += parseAmount(row.amount);
    else otherLess += parseAmount(row.amount);
  }
  otherAdd += money2(sumAmounts(holdRows));
  if (form.chkDelivery) otherAdd += bunkerAmount(bunkerDelRows);
  if (form.chkRedelivery) otherLess += bunkerAmount(bunkerRedelRows);
  if (form.chkOverconsp) otherLess += bunkerAmount(bunkerOverRows);
  otherLess += addCommAmt + broCommAmt;

  // PHP l.823: the off-hire amount is not a separate deduction; off-hire bunkers (ownersbunkercal) are.
  const finalAmt = roundToTwo(
    roundToTwo(nettHire)
    + roundToTwo(otherAdd)
    + roundToTwo(money2(sumAmounts(adjAddRows)))
    - roundToTwo(otherLess)
    - roundToTwo(ownerBunker)
    - roundToTwo(money2(sumAmounts(adjSubRows))),
  );

  return {
    hireRows,
    offhire,
    hireDays,
    hireAmt,
    remainingDays,
    cveAmt: money2(cveAmt),
    addCommAmt: money2(addCommAmt),
    broCommAmt: money2(broCommAmt),
    ownerBunker: money2(ownerBunker),
    finalAmt,
    ballastBonus: parseAmount(ballastBonus),
  };
}
