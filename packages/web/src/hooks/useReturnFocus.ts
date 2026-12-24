import { useCallback, useRef, useState, type RefObject } from 'react';

// A sheet opened from a URL has no opener to refocus, so land on the page's main region.
export function mainRegion() {
  const main = document.getElementById('main-content');
  main?.setAttribute('tabindex', '-1');
  return main;
}

/**
 * Counts how often a dialog has opened. Use it as the dialog's key when the dialog stays mounted for its exit
 * animation: Radix moves focus only on mount, so a reopen during the exit must be a new mount. 0 means never open.
 * A finger that catches a leaving sheet is the exception, because a new mount would drop the drag. Call the second
 * value in the same update that sets `open` back to true, and that reopen does not count.
 */
export function useOpeningCount(open: boolean) {
  const [seen, setSeen] = useState({ open, count: open ? 1 : 0 });
  if (open !== seen.open) setSeen({ open, count: open ? seen.count + 1 : seen.count });
  const keepMount = useCallback(() => setSeen((s) => ({ ...s, open: true })), []);
  return [seen.count, keepMount] as const;
}

/**
 * Focus return for Radix-based dialogs opened without a Radix Trigger.
 * Radix's modal Content cancels its own focus restore and focuses
 * `triggerRef`, which is null when the dialog is controlled, so focus fell to
 * `body`. Pass these to the Content: they remember what had focus on open
 * and restore it on close, or leave focus on `body` if that element is gone.
 * `fallback` finds a replacement when the opener is gone or was just `body`.
 * `openerRef` keeps the opener outside the dialog, for a parent that remounts it while it is open.
 */
export function useReturnFocus(fallback?: () => HTMLElement | null, openerRef?: RefObject<HTMLElement | null>) {
  const ownRef = useRef<HTMLElement | null>(null);
  const returnTo = openerRef ?? ownRef;
  return {
    onOpenAutoFocus: () => {
      if (openerRef?.current?.isConnected) return;
      const active = document.activeElement;
      returnTo.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const el = returnTo.current;
      returnTo.current = null;
      // This runs after the exit animation. Focus that is already outside the dialog is a tap made during it: keep it.
      const active = document.activeElement;
      if (active && active !== document.body && event.target instanceof Node && !event.target.contains(active)) return;
      (el?.isConnected ? el : fallback?.())?.focus();
    },
  };
}
