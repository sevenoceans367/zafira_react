/**
 * Display helpers for money on the finance forms. Rounding stays Number#toFixed(2),
 * the rounding these pages already used; only thousands separators are added.
 */
export function formatAmount(value) {
  const n = Number(value || 0);
  const fixed = (Number.isFinite(n) ? n : 0).toFixed(2);
  const [whole, cents] = fixed.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const out = `${sign}${grouped}.${cents}`;
  return out === '-0.00' ? '0.00' : out;
}

/**
 * True when the shown amount is below zero (so -0.004 shown as 0.00 is not).
 * Accepts numbers and already formatted strings such as "-1,540.58"; text that is not a number is false.
 */
export function isNegativeAmount(value) {
  return formatAmount(typeof value === 'string' ? value.replace(/,/g, '') : value).startsWith('-');
}
