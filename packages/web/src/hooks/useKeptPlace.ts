import { useLayoutEffect, useState } from 'react';
import { keptPlace, scrollerOf, setHeldRow, type Place } from './useScrollReset';

/** Puts the row back where it was. */
function holdPlace({ id, offset }: Place) {
  const row = document.querySelector(`[data-place="${CSS.escape(id)}"]`);
  const scroller = row && scrollerOf(row);
  if (!scroller) {
    // The list no longer has the row: start at the top, as useScrollReset does.
    const main = document.getElementById('main-content');
    for (const el of [main, main?.parentElement]) if (el) el.scrollTop = 0;
    return;
  }
  return holdRow(row, scroller, offset);
}

/**
 * Holds the row at `offset` below the top of the scroller while the content above it gets its real height, until the user
 * moves or the row leaves the page.
 */
export function holdRow(row: Element, scroller: HTMLElement, offset: number) {
  const put = () => {
    scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
    return scroller.scrollTop;
  };
  // The browser's own scroll anchoring would move the scroll too, and that would read as the user's scroll below.
  scroller.style.overflowAnchor = 'none';
  let at = put();
  setHeldRow(row);
  const held = new AbortController();
  const release = () => held.abort();
  // It runs after the browser has sized the rows and before it paints them, so a correction is never seen.
  const sizes = new ResizeObserver(() => {
    // Rows smaller than their estimate can shorten the list, and then the browser itself moves the scroll to the new end.
    const atEnd = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
    if (row.isConnected && (scroller.scrollTop === at || atEnd)) at = put();
    else release();
  });
  held.signal.addEventListener('abort', () => {
    sizes.disconnect();
    setHeldRow(null);
    scroller.style.overflowAnchor = '';
  });
  for (const el of scroller.children) sizes.observe(el);
  // A child as tall as the scroller (h-full) never changes height; the wrappers inside it do.
  for (let el = row.parentElement; el && el !== scroller; el = el.parentElement) sizes.observe(el);
  for (const input of ['pointerdown', 'keydown', 'wheel']) {
    window.addEventListener(input, release, { capture: true, passive: true, signal: held.signal });
  }
  return release;
}

/**
 * For a page with a long list: mark each row with `data-place={id}`, a stable id. When the page opens as a return (a tab, or
 * Back and Forward), the row that was at the top is back at the same height before the first paint. The page must mount
 * that row in its first commit, so this returns its id.
 */
export function useKeptPlace(path: string): string | undefined {
  const [place] = useState(() => keptPlace(path));
  useLayoutEffect(() => (place ? holdPlace(place) : undefined), [place]);
  return place?.id;
}
