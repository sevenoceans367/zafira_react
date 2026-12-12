/** Year filter → server date range on TRANS_DATE, the CP Date column (GET /api/internal-user/coa/ops fromDate/toDate). */
export function coaOpsYearRange(year) {
  const value = String(year ?? '').trim();
  if (!/^\d{4}$/.test(value)) return {};
  return { fromDate: `${value}-01-01`, toDate: `${value}-12-31` };
}

/** The row's next move, from the row's own status flags rather than the active tab. */
export function coaOpsRowMove(row) {
  if (row?.canMoveToPostOps) return 'postops';
  if (row?.canMoveToHistory) return 'history';
  return null;
}

/** Page through a server list until every row is loaded (for totals that need all rows). */
export async function fetchAllPages(fetchPage, params = {}, pageSize = 200) {
  const records = [];
  let first = null;
  let total = 0;
  for (let page = 1; ; page += 1) {
    const data = await fetchPage({ ...params, page, pageSize });
    if (!first) first = data;
    const batch = data?.records ?? [];
    records.push(...batch);
    total = Number(data?.recordsTotal) || 0;
    if (!batch.length || records.length >= total) break;
  }
  return { ...first, records, recordsTotal: total };
}
