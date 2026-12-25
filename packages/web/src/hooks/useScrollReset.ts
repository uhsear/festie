import { useEffect, useRef, type MouseEvent } from 'react';
import { prefersReducedMotion } from '../lib/reducedMotion';

/** The first row in view when a page was left, and how far its top was below the top of the scroll area. */
export interface Place {
  id: string;
  offset: number;
}

/** Where each list was left, by path. A row, not pixels: a row that was never drawn has only an estimated height. */
const places = new Map<string, Place>();
/** The tab pressed last. The navigation it starts is a return. */
let tabPath: string | null = null;
/** The path that this navigation returns to, when its place is known. */
let returnPath: string | null = null;

/** The row that its page holds in place (holdRow in useKeptPlace). The page chose its own scroll, so the reset leaves it. */
let heldRow: Element | null = null;
export const setHeldRow = (row: Element | null) => {
  heldRow = row;
};

export function scrollerOf(row: Element): HTMLElement | null {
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

/** The place to restore on this path, when the navigation in progress is a return to it. */
export function keptPlace(path: string): Place | undefined {
  return returnPath === path ? places.get(path) : undefined;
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
      if (hasHashTarget() || heldRow?.isConnected) return;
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
