/** Number of header cells whose right edge lies past the visible box (2px tolerance). */
export function countHiddenColumns(headerRights, boxRight) {
  return headerRights.filter((right) => right > boxRight + 2).length;
}
