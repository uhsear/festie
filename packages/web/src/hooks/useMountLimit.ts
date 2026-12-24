import { useEffect, useState } from 'react';

// Items mounted on the first commit, then added in idle slices until all are in. Each item is a heavy subtree, so a
// big list would otherwise block the first paint. Every item is in the DOM within about a second.
const FIRST_MOUNT = 12;
const IDLE_SLICE = 16;
// A list this small mounts in one commit. Slicing delays the full list by 70 to 130 ms at 20 to 24 cards (4x
// throttled phone) and the first card paints at the same time either way. From about 32 cards the one big commit
// delays the first card by 20 to 55 ms, so bigger lists keep the slice.
const SMALL_LIST = 24;

export function whenIdle(run: () => void, timeout = 20): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 4);
  return () => window.clearTimeout(id);
}

/**
 * How many items (by mount rank) are mounted now. Starts at FIRST_MOUNT and grows by IDLE_SLICE per idle slice up to
 * `total`. A URL hash is a deep link to an element on the page, so it mounts every item at once. `resetKey` starts
 * the climb over when the list changes (day, grouping). `all` mounts every item at once. A list of SMALL_LIST items or
 * fewer also mounts at once.
 */
export function useMountLimit(total: number, resetKey: string, all: boolean): number {
  const [state, setState] = useState({ key: resetKey, limit: FIRST_MOUNT });
  const deepLinked = typeof window !== 'undefined' && window.location.hash.length > 1;
  const limit = deepLinked || all || total <= SMALL_LIST ? total : state.key === resetKey ? state.limit : FIRST_MOUNT;
  useEffect(() => {
    if (limit >= total) return;
    return whenIdle(() => setState({ key: resetKey, limit: limit + IDLE_SLICE }));
  }, [limit, total, resetKey]);
  return limit;
}
