/**
 * The one COA number shown to users, labelled "COA No": the COA's COA No, or the generated
 * number (COA-NNN-YYYY) when it has none. Rows link by the integer COAID, never by either text.
 */
export function coaDisplayNo(row) {
  return String(row?.coaNo ?? '').trim() || String(row?.coaIdentity ?? '').trim();
}
