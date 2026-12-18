// shortcut: a page that shows no sign of staying waits this long before it recovers; a Firefox navigation slower
// than this (a very slow network) is still replaced by the recovery reload. Raise it if that shows up in the field.
export const PAGE_STAYED_FALLBACK_MS = 30_000;
// A tap or key press this soon after a navigation started is taken as impatience, not as a sign the page stayed.
// Trade-off: after a cancelled navigation the first tap in this window does not release the hold, and a tap after
// it still reloads over a Firefox navigation that is slower than this.
export const STAYED_INPUT_GRACE_MS = 2_000;

type Watch = { leaving: boolean };
const active = new Set<Watch>();
let lastLeaveAt = Number.NEGATIVE_INFINITY;

function onLeave() {
  lastLeaveAt = Date.now();
  for (const watch of active) watch.leaving = true;
}

/**
 * Marks the page as leaving when a document navigation starts (beforeunload) during the watched work. Call stop()
 * when the work settles. One shared beforeunload listener stays attached only while some watched work is in
 * flight, so it never costs the page its back/forward cache.
 */
export function watchLeaving() {
  const watch: Watch = { leaving: false };
  if (active.size === 0) window.addEventListener('beforeunload', onLeave);
  active.add(watch);
  return {
    isLeaving: () => watch.leaving,
    stop: () => {
      active.delete(watch);
      if (active.size === 0) window.removeEventListener('beforeunload', onLeave);
    },
  };
}

/** True when a navigation started while watched work that is still in flight was running. */
export function isLeavingDuringWatchedWork() {
  for (const watch of active) if (watch.leaving) return true;
  return false;
}

/**
 * Resolves once a page that started to leave shows it stayed: the tab comes back after it was hidden, the page is
 * shown again (pageshow), or the visitor presses a key or the pointer after STAYED_INPUT_GRACE_MS. Without such a
 * sign it resolves after PAGE_STAYED_FALLBACK_MS. A page that does leave never gets here.
 */
export function pageStayed(): Promise<void> {
  return new Promise((resolve) => {
    let wasHidden = document.visibilityState === 'hidden';
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') wasHidden = true;
      else if (wasHidden) stayed();
    };
    const onInput = () => {
      if (Date.now() - lastLeaveAt >= STAYED_INPUT_GRACE_MS) stayed();
    };
    const timer = setTimeout(() => stayed(), PAGE_STAYED_FALLBACK_MS);
    function stayed() {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', onInput, true);
      window.removeEventListener('keydown', onInput, true);
      window.removeEventListener('pageshow', stayed);
      document.removeEventListener('visibilitychange', onVisibility);
      resolve();
    }
    window.addEventListener('pointerdown', onInput, true);
    window.addEventListener('keydown', onInput, true);
    window.addEventListener('pageshow', stayed);
    document.addEventListener('visibilitychange', onVisibility);
  });
}
