import { useState } from 'react';

/**
 * `next`, or the previous result when `reuse` finds the same content. The previous result is state, so
 * this reads no ref during render. A change sets state while rendering, which React re-renders at once.
 */
export function useStableValue<T>(next: T, reuse: (prev: T, next: T) => T): T {
  const [held, setHeld] = useState({ raw: next, stable: next });
  if (held.raw === next) return held.stable;
  const stable = reuse(held.stable, next);
  setHeld({ raw: next, stable });
  return stable;
}
