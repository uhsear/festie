// shortcut: a page that shows no sign of staying waits this long before it recovers; a Firefox navigation slower
// than this (a very slow network) is still replaced by the recovery reload. Raise it if that shows up in the field.
export const PAGE_STAYED_FALLBACK_MS = 30_000;

/**
 * Marks the page as leaving when a document navigation starts (beforeunload). Call stop() when the watched work
 * settles: a beforeunload listener held only that long never costs the page its back/forward cache.
 */
export function watchLeaving() {
  let leaving = false;
  const onLeave = () => {
    leaving = true;
  };
  window.addEventListener('beforeunload', onLeave);
  return {
    isLeaving: () => leaving,
    stop: () => window.removeEventListener('beforeunload', onLeave),
  };
}

/**
 * Resolves once a page that started to leave shows it stayed: the visitor presses a key or the pointer, the tab
 * comes back after it was hidden, or the page is shown again (pageshow). Without such a sign it resolves after
 * PAGE_STAYED_FALLBACK_MS. A page that does leave never gets here.
 */
export function pageStayed(): Promise<void> {
  return new Promise((resolve) => {
    let wasHidden = document.visibilityState === 'hidden';
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') wasHidden = true;
      else if (wasHidden) stayed();
    };
    const timer = setTimeout(() => stayed(), PAGE_STAYED_FALLBACK_MS);
    function stayed() {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', stayed, true);
      window.removeEventListener('keydown', stayed, true);
      window.removeEventListener('pageshow', stayed);
      document.removeEventListener('visibilitychange', onVisibility);
      resolve();
    }
    window.addEventListener('pointerdown', stayed, true);
    window.addEventListener('keydown', stayed, true);
    window.addEventListener('pageshow', stayed);
    document.addEventListener('visibilitychange', onVisibility);
  });
}
