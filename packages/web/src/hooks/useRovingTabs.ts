import { useLayoutEffect, type RefObject } from 'react';

/**
 * Adds WAI-ARIA roving-tabindex keyboard support to a `role="tablist"` container, or to a
 * `role="radiogroup"` when `itemRole` is 'radio' (items then carry `aria-checked`, not `aria-selected`).
 *
 * - Arrow keys (Left/Right, or Up/Down when `vertical`) plus Home/End move focus
 *   between the `role="tab"` children.
 * - Selection follows focus (the newly focused tab is `.click()`ed), matching the
 *   common auto-activation tab pattern; each tab's own onClick performs the
 *   selection, so this hook stays decoupled from component state.
 * - Manages `tabIndex` so only the selected tab (`aria-selected="true"`), or the
 *   first one while none is selected, is in the Tab order; the rest are reachable
 *   via the arrow keys. Re-syncs when selection changes. Disabled items are skipped.
 *
 * Non-invasive: a consumer only needs to attach the ref to the tablist element —
 * no per-tab wiring. Reads the `aria-selected` the consumer already sets.
 */
export function useRovingTabs(containerRef: RefObject<HTMLElement | null>, vertical = false, itemRole: 'tab' | 'radio' = 'tab') {
  // Before paint: until it runs, every item is its own tab stop.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const stateAttr = itemRole === 'radio' ? 'aria-checked' : 'aria-selected';
    const tabs = () => Array.from(el.querySelectorAll<HTMLElement>(`[role="${itemRole}"]:not(:disabled)`));

    const syncTabIndex = () => {
      const list = tabs();
      // With no answer yet, the first item takes the tab stop. Without one, a keyboard could not reach the group.
      const stop = list.find((t) => t.getAttribute(stateAttr) === 'true') ?? list[0];
      for (const t of list) {
        const next = t === stop ? '0' : '-1';
        // Every write makes the browser redo the tab's style, also when the value stays the same.
        if (t.getAttribute('tabindex') !== next) t.setAttribute('tabindex', next);
      }
    };
    syncTabIndex();

    const observer = new MutationObserver(syncTabIndex);
    observer.observe(el, { attributes: true, subtree: true, attributeFilter: [stateAttr, 'disabled'] });

    const nextKey = vertical ? 'ArrowDown' : 'ArrowRight';
    const prevKey = vertical ? 'ArrowUp' : 'ArrowLeft';

    const onKeyDown = (e: KeyboardEvent) => {
      const list = tabs();
      const current = list.indexOf(document.activeElement as HTMLElement);
      if (current === -1) return;
      let next = -1;
      if (e.key === nextKey) next = (current + 1) % list.length;
      else if (e.key === prevKey) next = (current - 1 + list.length) % list.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      if (next === -1) return;
      e.preventDefault();
      const target = list[next];
      // A click on the item in focus could take its own answer back.
      if (next === current) return;
      target?.focus();
      target?.click();
    };

    el.addEventListener('keydown', onKeyDown);
    return () => {
      el.removeEventListener('keydown', onKeyDown);
      observer.disconnect();
    };
  }, [containerRef, vertical, itemRole]);
}
