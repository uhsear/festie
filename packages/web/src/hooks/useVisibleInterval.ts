import { useEffect, useRef } from 'react';

/**
 * setInterval that sleeps while the tab is hidden and ticks once on return, so a
 * background tab runs no display timers and a resumed tab is correct at once.
 * Returns the stop function.
 */
export function startVisibleInterval(tick: () => void, ms: number): () => void {
  let id: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (id === null) return;
    clearInterval(id);
    id = null;
  };
  const start = () => {
    id ??= setInterval(tick, ms);
  };
  const onVisibilityChange = () => {
    stop();
    if (document.visibilityState === 'hidden') return;
    tick();
    start();
  };
  if (document.visibilityState !== 'hidden') start();
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

/** Hook form of {@link startVisibleInterval}; `callback` may change without restarting the timer. */
export function useVisibleInterval(callback: () => void, ms: number, enabled = true): void {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  });
  useEffect(() => {
    if (!enabled) return;
    return startVisibleInterval(() => callbackRef.current(), ms);
  }, [ms, enabled]);
}
