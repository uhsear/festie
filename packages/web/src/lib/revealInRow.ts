/** Room the edge fade and chevron take, so an item scrolled into view is not hidden under them. */
const EDGE = 32;

/** Scrolls a sideways row until `item` is fully in view. Not scrollIntoView: that also scrolls the page vertically. */
export function revealInRow(row: HTMLElement, item: HTMLElement | null) {
  if (!item || row.scrollWidth <= row.clientWidth) return;
  const box = row.getBoundingClientRect();
  const r = item.getBoundingClientRect();
  if (r.left < box.left + EDGE) row.scrollBy({ left: r.left - box.left - EDGE });
  else if (r.right > box.right - EDGE) row.scrollBy({ left: r.right - box.right + EDGE });
}
