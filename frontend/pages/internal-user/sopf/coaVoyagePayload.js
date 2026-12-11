/**
 * COA voyage save fields (Legacy addcoaestimates.php / updatecoaestimates.php):
 * - coaVoyageId: the COA the voyage belongs to (saved as COAID on the voyage row);
 * - coaSendToOps: "Assign Operator and Send to Ops" (Legacy txtBStatus / txtStatus = 1);
 * - operatorId: the operator chosen in the Operator Assignment dialog.
 * Payloads for other estimates are returned unchanged.
 */
export function withCoaVoyageFields(payload, { coaId = '', sendToOps = false, operatorId = '' } = {}) {
  if (!coaId) return payload;
  return {
    ...payload,
    coaVoyageId: String(coaId),
    coaSendToOps: Boolean(sendToOps),
    operatorId: sendToOps ? String(operatorId || '') : '',
  };
}
