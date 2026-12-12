/** Strip Select2-style display labels: "NAME(COUNTRY-TYPE-IMO)" → search name or IMO. */
export function normalizeVesselSearchTerm(raw) {
  const term = String(raw || '').trim();
  if (!term) return '';

  const withMeta = term.match(/^(.*?)\(([^)]*)\)\s*$/);
  if (withMeta) {
    const baseName = withMeta[1].trim();
    const meta = withMeta[2];
    const imo = meta.split('-').pop()?.trim();
    if (imo && /^\d{6,}$/.test(imo)) return imo;
    if (baseName) return baseName;
  }
  return term;
}

/** True while the box still shows the vessel already picked (not a new search). */
export function showsPickedVessel(query, value, label) {
  const term = String(query || '').trim();
  const labelText = String(label || '').trim();
  return Boolean(value && labelText && (term === labelText || term.startsWith(`${labelText}(`)));
}

/** Text the full vessel list is filtered by: none while the box shows the picked vessel. */
export function vesselListFilterTerm(query, value, label) {
  if (showsPickedVessel(query, value, label)) return '';
  return normalizeVesselSearchTerm(query);
}

/** Case-insensitive match on vessel name or IMO, the same columns the server search uses. */
export function filterVesselList(vessels, term) {
  const rows = Array.isArray(vessels) ? vessels : [];
  const needle = String(term || '').trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((vessel) => [vessel.vesselName, vessel.imoNo]
    .some((field) => String(field || '').toLowerCase().includes(needle)));
}
