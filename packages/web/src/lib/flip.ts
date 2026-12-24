import { Component } from 'react';
import { duration, durationSpatial, easing } from '@festie/shared/tokens';

/** A shorter way than this is a layout nudge, not a journey, so the control pops in place. */
const MIN_TRAVEL_PX = 8;

/** The reduced-motion block in animations.css does not reach the Web Animations API, so its callers ask here. */
export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The pop of a pick control. With `from`, the rect of the button the finger pressed, the control also slides
 * home from there. Travel is `translate` and the pop is `scale`, so neither overwrites the other.
 */
export function popPick(el: HTMLElement | null, from?: DOMRect | null): void {
  if (!el?.animate || prefersReducedMotion()) return;
  // Starts from the scale on screen, so a press or a pop that is still running carries on without a jump.
  const scaleNow = getComputedStyle(el).scale;
  let x = 0;
  let y = 0;
  if (from && from.bottom > 0 && from.top < window.innerHeight) {
    const to = el.getBoundingClientRect();
    x = from.left + from.width / 2 - (to.left + to.width / 2);
    y = from.top + from.height / 2 - (to.top + to.height / 2);
  }
  const travels = Math.hypot(x, y) >= MIN_TRAVEL_PX;
  const timing = { duration: duration.med };
  if (travels) el.animate({ translate: [`${x}px ${y}px`, '0px 0px'], easing: easing.out.css }, timing);
  // A full bounce during a long slide reads as a wobble.
  el.animate({ scale: [scaleNow, travels ? '1.06' : '1.12', '1'], easing: easing.out.css }, timing);
}

/**
 * Call it after each change to a stack that hangs from its bottom edge: the items that a new or lost neighbour moved
 * glide to their place. `seen` keeps each item's distance from that edge, so a move of the whole stack is not a change.
 */
export function glideStack(stack: HTMLElement, seen: WeakMap<Element, number>): void {
  const still = prefersReducedMotion();
  for (const item of stack.children as HTMLCollectionOf<HTMLElement>) {
    const from = seen.get(item);
    const to = stack.offsetHeight - item.offsetTop;
    seen.set(item, to);
    if (from === undefined || from === to || still || !item.animate) continue;
    // Added to the item's own translate, so a glide that starts during another one, or during a swipe, does not jump.
    item.animate(
      { translate: [`0px ${to - from}px`, '0px 0px'], easing: easing.standard.css },
      { duration: duration.med, composite: 'add' },
    );
  }
}

const ROWS = '[data-flip]';
/** More rows than this at once is a reload, not something the user did, so the list snaps. */
const MAX_CHANGED_ROWS = 5;

const onScreen = (r: DOMRect) => r.bottom > 0 && r.top < window.innerHeight;

/** Glides each marked element from its place in `before` to the place it has now, and fades in the new ones. */
function glideRows(before: Map<Element, DOMRect>): void {
  const rows = [...document.querySelectorAll<HTMLElement>(ROWS)].map((el) => {
    const to = el.getBoundingClientRect();
    const from = before.get(el);
    return { el, from, to, moved: from ? from.top - to.top : 0 };
  });
  const still = prefersReducedMotion();
  for (const { el, from, to, moved } of rows) {
    if (!from) {
      if (onScreen(to)) el.animate?.({ opacity: ['0', '1'], easing: easing.out.css }, { duration: duration.fast });
      continue;
    }
    // A row travels with the marked section around it, so it animates only the rest of its way.
    const section = el.parentElement?.closest(ROWS);
    const y = moved - (rows.find((r) => r.el === section)?.moved ?? 0);
    if (still || Math.abs(y) < 1 || Math.abs(y) > window.innerHeight || !(onScreen(from) || onScreen(to))) continue;
    // Both places include a glide that still runs, and this one is added to it, so an interruption does not jump.
    el.animate?.(
      { translate: [`0px ${y}px`, '0px 0px'], easing: easing.standard.css },
      { duration: durationSpatial.fast, composite: 'add' },
    );
  }
}

/**
 * Render it beside a list that has loaded, with the ids of the rows on screen. When a few rows come or go, every
 * `[data-flip]` element on the page glides to its new place: mark the rows, and the sections that follow the list.
 * A class, because only getSnapshotBeforeUpdate can read the old places just before the commit moves them.
 */
export class GlideOnChange extends Component<{ ids: readonly string[] }> {
  getSnapshotBeforeUpdate({ ids: old }: { ids: readonly string[] }): Map<Element, DOMRect> | null {
    const { ids } = this.props;
    const changed = ids.filter((id) => !old.includes(id)).length + old.filter((id) => !ids.includes(id)).length;
    if (changed === 0 || changed > MAX_CHANGED_ROWS) return null;
    return new Map([...document.querySelectorAll(ROWS)].map((el) => [el, el.getBoundingClientRect()]));
  }

  componentDidUpdate(_props: unknown, _state: unknown, before: Map<Element, DOMRect> | null): void {
    if (before) glideRows(before);
  }

  render() {
    return null;
  }
}
