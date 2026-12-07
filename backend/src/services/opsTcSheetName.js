/**
 * System-generated TC Ops worksheet name: SHEET 01, SHEET 02, ... per nomination.
 * Follows the SHEET NN pattern Spot Ops users type (e.g. COMID 17 on prod: SHEET 01..03).
 * Skips any number whose name is already taken on the nomination.
 */
export function nextTcWorksheetName(existingNames = []) {
  const taken = new Set(
    (existingNames || []).map((name) => String(name || '').trim().toUpperCase()).filter(Boolean),
  );
  let n = taken.size + 1;
  const format = (value) => `SHEET ${String(value).padStart(2, '0')}`;
  while (taken.has(format(n))) n += 1;
  return format(n);
}
