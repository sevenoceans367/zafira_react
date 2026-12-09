export const MAX_COMPARE = 5;

/**
 * Header "Select All" state for the capped Compare selection.
 * Select All stops at MAX_COMPARE, so "full" means either every selectable
 * row on the page is ticked or the cap has been reached.
 */
export function compareHeaderState(selectableIds, selectedIds, max = MAX_COMPARE) {
  const selected = new Set(selectedIds.map(String));
  const pageSelected = selectableIds.filter((id) => selected.has(String(id))).length;
  const pageFull = selectableIds.length > 0 && pageSelected === selectableIds.length;
  const capFull = selected.size >= max;
  const checked = selected.size > 0 && (pageFull || capFull);
  return {
    checked,
    indeterminate: !checked && selected.size > 0,
    label: checked ? 'Deselect all' : 'Select all',
  };
}

/** Next selection after clicking the header checkbox. */
export function toggleCompareSelection(selectableIds, selectedIds, max = MAX_COMPARE) {
  if (compareHeaderState(selectableIds, selectedIds, max).checked) return [];
  const next = [...selectedIds];
  for (const id of selectableIds) {
    if (next.length >= max) break;
    if (!next.includes(id)) next.push(id);
  }
  return next;
}
