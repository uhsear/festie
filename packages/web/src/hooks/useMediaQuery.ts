import { useCallback, useSyncExternalStore } from 'react';

/** Tracks a CSS media query. Server/unsupported environments report false. */
export function useMediaQuery(query: string): boolean {
  // A new subscribe function makes React drop and re-add the listener on every render.
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}
