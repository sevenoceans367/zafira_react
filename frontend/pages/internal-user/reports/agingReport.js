/** Display helpers for the Aging Report (Payables / Receivables) page. */

/** functions_internal_user_dryout.inc.php getNumberFormat: 2 dp with commas, negatives as "( x )". */
export function legacyNumberFormat(value) {
  const number = Number(value);
  if (value === '' || value == null || !Number.isFinite(number)) return '';
  const text = Math.abs(number).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return number < 0 ? `( ${text} )` : text;
}

/** Amount cell text; Generic Finances rows carry " USD" after each amount (sopf/options.php l.30478-30480). */
export function agingAmountText(value, currency) {
  const text = legacyNumberFormat(value);
  return currency && text ? `${text} ${currency}` : text;
}

/** Colour band for the Delay (Days) pill, same windows as the Days Selection filter. */
export function agingBucket(days) {
  const n = Number(days);
  if (days === '' || days == null || !Number.isFinite(n)) return '';
  if (n <= 30) return '0-30';
  if (n <= 60) return '31-60';
  if (n <= 90) return '61-90';
  return '90+';
}

/** getVendorListNewUpdate option text: "NAME ( CODE )". */
export function vendorOptionLabel(vendor) {
  return vendor.id ? `${vendor.name} ( ${vendor.id} )` : vendor.name;
}
