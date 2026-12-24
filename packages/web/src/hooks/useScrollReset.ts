import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { prefersReducedMotion } from '../lib/flip';

/** The first row in view when a page was left, and how far its top was below the top of the scroll area. */
interface Place {
  id: string;
  offset: number;
}

/** Where each list was left, by path. A row, not pixels: a row that was never drawn has only an estimated height. */
const places = new Map<string, Place>();
/** The tab pressed last. The navigation it starts is a return. */
let tabPath: string | null = null;
/** The path that this navigation returns to, when its place is known. */
let returnPath: string | null = null;

function scrollerOf(row: Element): HTMLElement | null {
  for (let el = row.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

function readPlace(): Place | null {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-place]')];
  const scroller = rows[0] && scrollerOf(rows[0]);
  if (!scroller || scroller.scrollTop <= 0) return null;
  const { top } = scroller.getBoundingClientRect();
  const row = rows.find((el) => el.getBoundingClientRect().bottom > top) ?? rows.at(-1)!;
  return { id: row.dataset.place!, offset: row.getBoundingClientRect().top - top };
}

/** The router calls it as a navigation starts, while the old page is still on screen. */
export function leavePage(from: string | undefined, to: { pathname: string; hash: string }, throughHistory: boolean) {
  if (from) {
    const place = readPlace();
    if (place) places.set(from, place);
    else places.delete(from);
  }
  // A hash is a deep link: the page scrolls itself there.
  const returns = (throughHistory || tabPath === to.pathname) && !to.hash && places.has(to.pathname);
  returnPath = returns ? to.pathname : null;
  tabPath = null;
}

/** For the press on one of the five tabs: the page opens where it was left, and the page already open goes to its top. */
export function pressTab(event: MouseEvent, href: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (window.location.pathname !== href) {
    tabPath = href;
    return;
  }
  tabPath = null;
  const main = document.getElementById('main-content');
  if (!main) return;
  const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
  // The Grid scrolls in a box of its own, marked data-scroll-sentinel.
  for (const el of [main.parentElement, main, ...main.querySelectorAll('.overflow-y-auto, [data-scroll-sentinel]')]) {
    if (el && el.scrollTop > 0) el.scrollTo({ top: 0, behavior });
  }
}

/** Puts the row back where it was and holds it there while the rows above it get their real heights, until the user moves. */
function holdPlace({ id, offset }: Place) {
  const row = document.querySelector(`[data-place="${CSS.escape(id)}"]`);
  const scroller = row && scrollerOf(row);
  if (!scroller) {
    // The list no longer has the row: start at the top, as useScrollReset does.
    const main = document.getElementById('main-content');
    for (const el of [main, main?.parentElement]) if (el) el.scrollTop = 0;
    return;
  }
  const put = () => {
    scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
    return scroller.scrollTop;
  };
  // The browser's own scroll anchoring would move the scroll too, and that would read as the user's scroll below.
  scroller.style.overflowAnchor = 'none';
  let at = put();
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
    scroller.style.overflowAnchor = '';
  });
  for (const el of scroller.children) sizes.observe(el);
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
  const [place] = useState(() => (returnPath === path ? places.get(path) : undefined));
  useLayoutEffect(() => (place ? holdPlace(place) : undefined), [place]);
  return place?.id;
}

/**
 * Resets scroll position on every route change. Two rAF ticks because
 * lazy-loaded routes mount AFTER the first effect fires — a plain
 * `scrollTop = 0` lands on an empty Suspense placeholder and the newly
 * mounted content (esp. pages with min-h-screen) can restore a previous
 * scroll offset. Two rAFs ensure the reset sticks after Suspense commits
 * and layout settles. A URL hash that names an element on the page (e.g. /account#danger) is a deep
 * link: the page scrolls itself there, so the reset must not undo it.
 * A return to a page with a kept place is left to that page (useKeptPlace).
 * The first mount does nothing: a fresh page is already at the top, and the scrollTop read forces a layout (about 65 ms
 * at 4x CPU) inside the shell's first commit.
 */
const hasHashTarget = () => {
  const id = window.location.hash.slice(1);
  return id !== '' && document.getElementById(id) !== null;
};

export function useScrollReset(pathname: string) {
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (returnPath === pathname) return;
    const mainContent = document.getElementById('main-content');
    const parentScroller = mainContent?.parentElement;
    const scrollEls: HTMLElement[] = [];
    if (mainContent) scrollEls.push(mainContent);
    if (parentScroller && parentScroller.scrollTop > 0) scrollEls.push(parentScroller);
    if (scrollEls.length === 0) return;
    const resetAll = () => {
      if (hasHashTarget()) return;
      scrollEls.forEach((el) => { el.scrollTop = 0; });
    };
    resetAll();
    const r1 = requestAnimationFrame(() => {
      resetAll();
      const r2 = requestAnimationFrame(() => { resetAll(); });
      if (mainContent) (mainContent as unknown as Record<string, number>).__rafScrollReset = r2;
    });
    return () => {
      cancelAnimationFrame(r1);
      if (mainContent) {
        const r2 = (mainContent as unknown as Record<string, number>).__rafScrollReset;
        if (r2) cancelAnimationFrame(r2);
      }
    };
  }, [pathname]);
}
