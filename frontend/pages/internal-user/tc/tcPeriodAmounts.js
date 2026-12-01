import { resolveXRate } from '../../../services/tcEstimates.js';

function hasRawValue(raw) {
  return raw != null && String(raw).trim() !== '';
}

/**
 * Format days × hireRate × xrate for trip / off-hire Amount columns.
 * Never keeps a stale priorAmount when the product is 0.
 */
export function formatDaysRateAmount(days, hireRate, opts = {}) {
  const {
    priorAmount: _priorAmount,
    xrate = 1,
    daysRaw,
    rateRaw,
  } = opts;
  const d = Number(days) || 0;
  const r = Number(hireRate) || 0;
  const rate = resolveXRate(xrate);
  const product = d * r * rate;

  if (product) return product.toFixed(2);

  const daysTouched = daysRaw !== undefined ? hasRawValue(daysRaw) : d !== 0;
  const rateTouched = rateRaw !== undefined ? hasRawValue(rateRaw) : r !== 0;
  // Explicit zeros count as touched.
  if (daysRaw !== undefined && String(daysRaw).trim() === '0') return '0.00';
  if (rateRaw !== undefined && String(rateRaw).trim() === '0') return '0.00';
  if (daysTouched || rateTouched) return '0.00';
  // Both numeric zeros with no raw hints: treat as empty row unless caller passed '0'.
  if (d === 0 && r === 0 && daysRaw === undefined && rateRaw === undefined) {
    return '';
  }
  return '';
}

/**
 * Hire Amt display: never resurrect dailyHireFallback when the row was zeroed.
 */
export function displayHireAmount(amount, fallback = '', opts = {}) {
  if (amount != null && String(amount).trim() !== '') return String(amount);

  const { daysRaw = '', rateRaw = '' } = opts;
  if (hasRawValue(daysRaw) || hasRawValue(rateRaw)) return '0.00';
  return fallback || '';
}

/**
 * Bunker Amount from qty × price. Never keeps priorAmount when product is 0.
 * Empty qty+price → blank (new row).
 */
export function resolveBunkerProductAmount(qty, price, opts = {}) {
  const { priorAmount: _priorAmount } = opts;
  const qtyRaw = qty;
  const priceRaw = price;
  const q = Number(qty);
  const p = Number(price);
  const qtyEmpty = !hasRawValue(qtyRaw);
  const priceEmpty = !hasRawValue(priceRaw);

  if (qtyEmpty && priceEmpty) return '';
  if (!Number.isFinite(q) || !Number.isFinite(p)) return '';
  return (q * p).toFixed(2);
}
