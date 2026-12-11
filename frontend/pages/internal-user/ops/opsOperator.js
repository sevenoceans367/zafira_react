/**
 * The Operator lists (Legacy getUserListForOp) hold every internal and management user, active or not. A stored
 * Operator id outside that list has no user behind it (rows sent to Ops while the server saved its env USER_ID,
 * which is 1 on prod), so it is shown as not picked instead of as the bare id. Until the list has loaded,
 * the id is kept as it is.
 */
export function knownOperatorId(operatorId, operators = []) {
  const id = operatorId == null ? '' : String(operatorId).trim();
  if (!id) return '';
  if (!Array.isArray(operators) || !operators.length) return id;
  return operators.some((opt) => String(opt.id) === id) ? id : '';
}
