// Number styles for C2 and C3. One module so every tile, axis, table and tooltip formats the same way.
// Style a: $18.6m   Style b: USD 18.6M   Style c: 18.6 mil (today's word)   Style d: $18,640,000 (every digit)
// Rules shared by all styles: 1,234,567 digit grouping (never 12,34,567), a real minus sign, per-day values in full.

const MINUS = '−';
let style = 'a';

export const NUMBER_STYLES = {
  a: { key: 'a', name: 'Short with $', sample: '$18.6m' },
  b: { key: 'b', name: 'Currency code', sample: 'USD 18.6M' },
  c: { key: 'c', name: 'Millions as “mil”', sample: '18.6 mil' },
  d: { key: 'd', name: 'Every digit', sample: '$18,640,000' },
};

export function setNumberStyle(s) { if (NUMBER_STYLES[s]) style = s; }
export function numberStyle() { return style; }

const group = (n, d = 0) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (n) => (n < 0 ? MINUS : '');
const DOLLAR = '$';

/** Money for tiles, labels and tooltips. */
export function money(v, { precise = false } = {}) {
  if (v == null || Number.isNaN(v)) return '·';
  const a = Math.abs(v);
  if (style === 'd') return sign(v) + DOLLAR + group(a);
  if (style === 'c') {
    // At or above 100k everything is in mil, so one card never mixes K and mil.
    if (a >= 1e5) return `${sign(v)}${(a / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e6 ? 1 : 2)} mil`;
    return sign(v) + group(a);
  }
  let num; let unit;
  if (a >= 1e6) { num = a / 1e6; unit = 'm'; } else if (a >= 1e3) { num = a / 1e3; unit = 'k'; } else { num = a; unit = ''; }
  const n = unit === 'm' ? (precise ? num.toFixed(2) : num >= 100 ? num.toFixed(0) : num.toFixed(1)) : num.toFixed(0);
  if (style === 'b') return `${sign(v)}USD ${n}${unit.toUpperCase()}`;
  return sign(v) + DOLLAR + n + unit;
}

/** Axis ticks: shortest form that stays unambiguous. */
export function moneyTick(v) {
  if (v === 0) return style === 'a' || style === 'd' ? `${DOLLAR}0` : '0';
  if (style === 'c') return `${+(v / 1e6).toFixed(1)}`;
  if (style === 'd') return money(v);
  return money(v).replace(/\.0(?=[mM])/, '');
}
export function moneyAxisNote() { return style === 'c' ? 'USD mil' : ''; }

/** Full money for tables: every digit, currency in the column header. */
export function moneyFull(v) { return v == null ? '·' : sign(v) + group(v); }

export function perDay(v) {
  if (v == null) return '·';
  if (style === 'b') return `${sign(v)}USD ${group(v)}/day`;
  if (style === 'c') return `${sign(v)}${group(v)}/day`;
  return `${sign(v)}${DOLLAR}${group(v)}/day`;
}
export function perDayTick(v) {
  const k = +(v / 1000).toFixed(1);
  if (style === 'b') return `${k}K`;
  if (style === 'c') return group(v);
  if (style === 'd') return DOLLAR + group(v);
  return `${DOLLAR}${k}k`;
}

export const count = (v) => group(v);
export const tonnes = (v) => `${group(v)} MT`;
export const tonnesShort = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}m MT` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}k MT` : `${group(v)} MT`);
export const nm = (v) => `${group(v, 2)} NM`;
export const days = (v) => `${group(v)} ${Math.abs(v) === 1 ? 'day' : 'days'}`;
export const pct = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? MINUS : ''}${Math.abs(v).toFixed(d)}%`;
export const share = (v) => `${Math.round(v)}%`;

/** Card subtitle unit note, so style c can state the currency once. */
export function moneyUnitNote() { return style === 'c' ? 'USD mil' : 'USD'; }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m) => MON[m];
export function date(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getUTCDate()} ${MON[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
}
export function dateShort(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getUTCDate()} ${MON[x.getUTCMonth()]}`;
}
