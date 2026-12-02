function parseDMYDateTime(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  const [datePart, timePart = '00:00'] = trimmed.split(/\s+/);
  const match = datePart.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const [hours = '0', minutes = '0'] = timePart.split(':');
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function hasTimePart(value) {
  return String(value).trim().split(/\s+/).length > 1;
}

export function diffDays(fromValue, toValue, digits = 4) {
  if (!fromValue || !toValue) return '';
  const from = parseDMYDateTime(fromValue);
  const to = parseDMYDateTime(toValue);
  // updateperiod_contract.php getTimeDiff: date-only/invalid input parses to NaN -> 0.
  if (!from || !to || !hasTimePart(fromValue) || !hasTimePart(toValue)) return (0).toFixed(digits);
  // updateperiod_contract.php getTimeDiff: ((to - from) / 86400000).toFixed(5).
  return Number(((to - from) / 86400000).toFixed(5)).toFixed(digits);
}

export function hireRateForOffHireStart(hireRates = [], offFrom) {
  const start = parseDMYDateTime(offFrom);
  if (!start) return null;
  for (const row of hireRates) {
    const from = parseDMYDateTime(row.hireFrom);
    const to = parseDMYDateTime(row.hireTo);
    if (!from || !to) continue;
    if (start >= from && start <= to) {
      const rate = String(row.hireRate ?? '').trim();
      if (rate !== '') return rate;
    }
  }
  return null;
}

export function applyOffHireRatesFromHire(offHires = [], hireRates = []) {
  return offHires.map((row) => {
    const rate = hireRateForOffHireStart(hireRates, row.from);
    return rate == null ? row : { ...row, rate };
  });
}

export function multiplyAmount(qty, price) {
  const q = Number(qty);
  const p = Number(price);
  if (Number.isNaN(q) || Number.isNaN(p)) return '';
  return (q * p).toFixed(2);
}

export function sumAmounts(rows, key = 'amount') {
  const total = rows.reduce((sum, row) => {
    const value = Number(row[key]);
    return sum + (Number.isNaN(value) ? 0 : value);
  }, 0);
  return total.toFixed(2);
}

export function remainingDirties(allowed, done) {
  const a = Number(allowed);
  const d = Number(done);
  if (Number.isNaN(a) || Number.isNaN(d)) return '';
  return String(a - d);
}

function parseDMYDate(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  const match = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDMY(date) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}-${m}-${y}`;
}

function addPeriodToDate(startDate, amount, periodType) {
  const date = new Date(startDate);
  if (amount == null || String(amount).trim() === '') return null;
  const value = Number(amount);
  if (Number.isNaN(value)) return null;

  if (String(periodType) === '1') {
    date.setMonth(date.getMonth() + value);
    date.setDate(date.getDate() - 1);
    return date;
  }

  date.setDate(date.getDate() + value);
  return date;
}

// options.php getDaysAfterDate (id=86): start + N Months - 1 day / + N Days; about-days only label the fields.
export function calculateRedeliveryDates({
  deliveryDate,
  periodMin,
  periodMax,
  periodType,
}) {
  const start = parseDMYDate(deliveryDate);
  if (!start || !periodType) {
    return { reDelMinDate: '', reDelMaxDate: '' };
  }

  const minDate = addPeriodToDate(start, periodMin, periodType);
  const maxDate = addPeriodToDate(start, periodMax, periodType);

  return {
    reDelMinDate: minDate ? formatDMY(minDate) : '',
    reDelMaxDate: maxDate ? formatDMY(maxDate) : '',
  };
}

export function calculatePeriodSpan({
  deliveryDate,
  reDelMinDate,
  reDelMaxDate,
  periodType,
}) {
  const start = parseDMYDate(deliveryDate);
  if (!start || !periodType) {
    return { periodMin: '', periodMax: '' };
  }

  const span = (endValue) => {
    const end = parseDMYDate(endValue);
    if (!end) return '';
    if (String(periodType) === '1') {
      // Inverse of addPeriodToDate: redel = start + N months - 1 day.
      const next = new Date(end);
      next.setDate(next.getDate() + 1);
      let months = (next.getFullYear() - start.getFullYear()) * 12
        + (next.getMonth() - start.getMonth());
      if (next.getDate() < start.getDate()) months -= 1;
      return String(Math.max(0, months));
    }
    const days = Math.round((end - start) / 86400000);
    return String(Math.max(0, days));
  };

  return {
    periodMin: span(reDelMinDate),
    periodMax: span(reDelMaxDate),
  };
}

export function defaultBunkerGradeId(bunkers = []) {
  const match = bunkers.find((item) => /vlsfo|\bvls\b/i.test(String(item?.name || '')));
  return match ? String(match.id) : '';
}

export function withDefaultBunkerGrade(form, bunkers = []) {
  const gradeId = defaultBunkerGradeId(bunkers);
  if (!gradeId) return form;
  const fill = (rows = []) => rows.map((row) => (
    row?.gradeId ? row : { ...row, gradeId }
  ));
  return {
    ...form,
    deliveryBunkers: fill(form.deliveryBunkers),
    redeliveryBunkers: fill(form.redeliveryBunkers),
    offHires: (form.offHires || []).map((offHire) => ({
      ...offHire,
      bunkers: fill(offHire.bunkers),
    })),
  };
}

export function periodTypeLabel(periodType) {
  if (String(periodType) === '1') return 'Months';
  if (String(periodType) === '2') return 'Days';
  return '';
}

export function recalcHireAndOffHireRows(form) {
  const hireRates = form.hireRates.map((row) => ({
    ...row,
    hireDays: row.hireFrom && row.hireTo ? diffDays(row.hireFrom, row.hireTo) : row.hireDays,
  }));

  const offHires = form.offHires.map((offHire) => {
    const exactDays = offHire.from && offHire.to
      ? diffDays(offHire.from, offHire.to, 5)
      : offHire.days;
    const days = offHire.from && offHire.to ? Number(exactDays).toFixed(4) : offHire.days;
    const rate = Number(offHire.rate);
    // updateperiod_contract.php getcalculatedays: amount = 5dp timediff * rate, days shown toFixed(4).
    const amount = exactDays !== '' && !Number.isNaN(rate)
      ? (Number(exactDays) * rate).toFixed(2)
      : offHire.amount;

    const bunkers = offHire.bunkers.map((bunker) => ({
      ...bunker,
      amount: multiplyAmount(bunker.qty, bunker.price) || bunker.amount,
    }));

    return { ...offHire, days, amount, bunkers };
  });

  return { ...form, hireRates, offHires };
}

export function recalcBunkerRows(rows) {
  return rows.map((row) => ({
    ...row,
    amount: multiplyAmount(row.qty, row.price) || row.amount,
  }));
}
