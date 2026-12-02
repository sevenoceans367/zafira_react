/** Port of PHP invoice.php getAmountThereOff (l.1235-1434) for the VC freight invoice. */

function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function money2(value) {
  return Number(parseAmount(value).toFixed(2));
}

function sumAmounts(rows) {
  return (rows || []).reduce((sum, row) => sum + parseAmount(row.amount), 0);
}

const PREVIOUS_ADJUSTMENT_CODE = 'PA0001';

/** Legacy saves the ORC code (LASER_CODE) on the row; modern rows carry the ORC id. */
export function isPreviousAdjustmentRow(row, orcCodeById = new Map()) {
  const orcId = String(row?.orcId ?? '').trim();
  return orcId === PREVIOUS_ADJUSTMENT_CODE || orcCodeById.get(orcId) === PREVIOUS_ADJUSTMENT_CODE;
}

/**
 * PHP l.1258-1307: PA0001 adjustment rows leave the payable and show as Previous Adjustment.
 * Legacy resets the running PA0001 sum on any later non-PA0001 row; ported as-is.
 */
function previousAdjustments(adjAddRows, adjSubRows, orcCodeById) {
  let addRunning = 0;
  let shown = null;
  for (const row of adjAddRows || []) {
    if (isPreviousAdjustmentRow(row, orcCodeById)) {
      addRunning += parseAmount(row.amount);
      shown = addRunning;
    } else {
      addRunning = 0;
    }
  }
  let lessRunning = 0;
  for (const row of adjSubRows || []) {
    if (isPreviousAdjustmentRow(row, orcCodeById)) {
      lessRunning += parseAmount(row.amount);
      shown = addRunning - lessRunning;
    } else {
      lessRunning = 0;
    }
  }
  return { addExcluded: addRunning, lessExcluded: lessRunning, shown };
}

export function computeFreightInvoiceTotals({
  form = {},
  addRows = [],
  subRows = [],
  adjAddRows = [],
  adjSubRows = [],
  demRows = [],
  daRows = [],
  priorPaid = 0,
  orcCodeById = new Map(),
}) {
  const gross = parseAmount(form.grossFreight);
  const percentThereOff = parseAmount(form.percentThereOff);
  const brokeragePercent = parseAmount(form.brokeragePercent);
  const addComPercent = parseAmount(form.addComPercent);
  // PHP getAmountThereOff: txtNet = gross × % There Off / 100
  const freightDue = percentThereOff > 0
    ? money2((gross * percentThereOff) / 100)
    : 0;

  const prevAdj = previousAdjustments(adjAddRows, adjSubRows, orcCodeById);
  const adjAddTotal = sumAmounts(adjAddRows) - prevAdj.addExcluded;
  const adjSubTotal = sumAmounts(adjSubRows) - prevAdj.lessExcluded;

  // PHP l.1317-1332: checked demurrage/dispatch is added; positive amounts also carry brokerage and add comm.
  let demTotal = 0;
  let brokerageOnDem = 0;
  let addComOnDem = 0;
  for (const row of demRows || []) {
    if (!row.checked) continue;
    const amount = parseAmount(row.amount);
    demTotal += amount;
    if (amount > 0) {
      brokerageOnDem += (amount * brokeragePercent) / 100;
      addComOnDem += (amount * addComPercent) / 100;
    }
  }
  const daTotal = sumAmounts((daRows || []).filter((row) => row.checked));

  // PHP l.1350-1373: brokerage / addcom on full gross only when % There Off > 0, plus the demurrage share;
  // GST on brokerage uses the combined brokerage.
  const brokerageRaw = (percentThereOff > 0 ? money2((gross * brokeragePercent) / 100) : 0) + brokerageOnDem;
  const addComRaw = (percentThereOff > 0 ? (gross * addComPercent) / 100 : 0) + addComOnDem;
  const gstOnBrokRaw = (parseAmount(form.gstOnBrokPercent) * brokerageRaw) / 100;

  const netPayableRaw = freightDue
    + sumAmounts(addRows)
    + demTotal
    + adjAddTotal
    - adjSubTotal
    - sumAmounts(subRows)
    - addComRaw
    - brokerageRaw
    - gstOnBrokRaw
    - daTotal;

  const sgstRaw = (netPayableRaw * parseAmount(form.sgstPercent)) / 100;
  const cgstRaw = (netPayableRaw * parseAmount(form.cgstPercent)) / 100;
  const igstRaw = (netPayableRaw * parseAmount(form.igstPercent)) / 100;
  const vatRaw = (netPayableRaw * parseAmount(form.vatPercent)) / 100;

  // PHP l.1399-1428: tax is computed on the payable, approved invoice amounts (txtInvPAmt) are then
  // taken off, and the tax is added back to the reduced base.
  let afterTaxRaw = netPayableRaw - parseAmount(priorPaid);
  if (String(form.taxApplicable) === '1') {
    afterTaxRaw += String(form.gstVat) === '1' ? sgstRaw + cgstRaw + igstRaw : vatRaw;
  }

  const exchangeRate = parseAmount(form.exchangeRate);
  const exchanged = exchangeRate > 0 ? money2(afterTaxRaw * exchangeRate) : 0;
  const previousAdjustment = prevAdj.shown == null ? null : money2(prevAdj.shown);

  return {
    freightDue,
    brokerage: money2(brokerageRaw),
    addCom: money2(addComRaw),
    gstOnBrok: money2(gstOnBrokRaw),
    netPayable: money2(netPayableRaw),
    sgstAmount: money2(sgstRaw),
    cgstAmount: money2(cgstRaw),
    igstAmount: money2(igstRaw),
    vatAmount: money2(vatRaw),
    priorPaid: money2(priorPaid),
    netPayableTax: money2(afterTaxRaw),
    exchanged,
    previousAdjustment,
    // PHP l.1430-1431: Amount Payable (After Previous Adjustment) = exchange value + previous adjustment.
    payableAfterPreviousAdjustment: previousAdjustment == null ? null : money2(exchanged + previousAdjustment),
  };
}
