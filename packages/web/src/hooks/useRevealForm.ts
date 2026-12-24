import { useEffect, useRef } from 'react';

/**
 * Brings a create/edit form on screen when it opens and hands focus back when it closes.
 * A form that renders above a far-down Edit button otherwise looks like a dead tap, and
 * keyboard focus is left on a button that has unmounted or scrolled away.
 *
 * `openKey` is the id of the item being edited, `'new'` for a create form, or null when
 * closed. A change of key re-reveals the form. When `returnFocusPrefix` is set, closing
 * focuses the element with id `${returnFocusPrefix}${openKey}` (the row's Edit button), unless
 * the user has already moved focus elsewhere. Set `keepScrollOnReturn` when a slow save closes
 * the panel, because the user may have scrolled away by then.
 *
 * A panel without a form field marks its focus target with `data-reveal-focus`.
 */
export function useRevealForm<T extends HTMLElement = HTMLDivElement>(
  openKey: string | null,
  returnFocusPrefix?: string,
  keepScrollOnReturn = false,
) {
  const ref = useRef<T>(null);
  const lastKey = useRef<string | null>(null);

  useEffect(() => {
    if (openKey === null) {
      const prev = lastKey.current;
      lastKey.current = null;
      const focusIsFree = !document.activeElement || document.activeElement === document.body;
      if (prev !== null && returnFocusPrefix && focusIsFree) {
        document.getElementById(`${returnFocusPrefix}${prev}`)?.focus({ preventScroll: keepScrollOnReturn });
      }
      return;
    }
    lastKey.current = openKey;
    const frame = requestAnimationFrame(() => {
      ref.current?.scrollIntoView?.({ block: 'nearest' });
      const field = ref.current?.querySelector<HTMLElement>('input, select, textarea');
      (field ?? ref.current?.querySelector<HTMLElement>('[data-reveal-focus]'))?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [openKey, returnFocusPrefix, keepScrollOnReturn]);

  return ref;
}
