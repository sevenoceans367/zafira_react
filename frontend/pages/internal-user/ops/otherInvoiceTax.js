function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

/** PHP invoice_others.php l.1084: a new invoice ($rec == 0) checks GST/VAT Applicable = Yes. */
export function defaultTaxApplicable(hasDraft) {
  return hasDraft ? '2' : '1';
}

/**
 * PHP invoice_others.php readonlytextbox (l.239): IGST > 0 zeroes and locks SGST/CGST;
 * then SGST or CGST > 0 zeroes and locks IGST.
 */
export function applyGstExclusivity(form = {}) {
  const next = { ...form };
  if (parseAmount(next.igstPercent) > 0) {
    next.sgstPercent = '0';
    next.cgstPercent = '0';
  }
  if (parseAmount(next.sgstPercent) > 0 || parseAmount(next.cgstPercent) > 0) {
    next.igstPercent = '0';
  }
  return next;
}

export function gstLocks(form = {}) {
  return {
    sgstCgstLocked: parseAmount(form.igstPercent) > 0,
    igstLocked: parseAmount(form.sgstPercent) > 0 || parseAmount(form.cgstPercent) > 0,
  };
}
