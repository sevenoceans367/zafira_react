/**
 * Turn a page's breadcrumbs + current page into the trail the header shows.
 *
 * Header configs often list the current page as the last crumb and also pass it
 * as `currentPage`, and some list a hub twice (e.g. Spot Ops > Spot Ops). This
 * drops "Home", empty crumbs, repeated labels and any crumb equal to the current
 * page, so the header reads "SOC / Spot Ops / Documents".
 *
 * @returns {{ label: string, href?: string, current?: boolean }[]}
 */
export function buildBreadcrumbTrail(breadcrumbs, currentPage) {
  const leaf = typeof currentPage === 'string' ? currentPage.trim() : '';
  const keyOf = (label) => label.toLowerCase();
  const leafKey = leaf ? keyOf(leaf) : null;
  const trail = [];
  const byKey = new Map();

  for (const crumb of Array.isArray(breadcrumbs) ? breadcrumbs : []) {
    const label = typeof crumb?.label === 'string' ? crumb.label.trim() : '';
    if (!label || label === 'Home') continue;
    const key = keyOf(label);
    if (key === leafKey) continue;
    const seen = byKey.get(key);
    if (seen) {
      if (!seen.href && crumb.href) seen.href = crumb.href;
      continue;
    }
    const entry = { label, ...(crumb.href ? { href: crumb.href } : {}) };
    byKey.set(key, entry);
    trail.push(entry);
  }

  if (leaf) trail.push({ label: leaf, current: true });
  else if (currentPage) trail.push({ label: currentPage, current: true });
  return trail;
}
