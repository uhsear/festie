import type { PersistStorage } from 'zustand/middleware';

/**
 * persist runs partialize and a full stringify on every set(), also for fields it does not store (error, pickSync,
 * savesInFlight). This returns the previous result while each field in it still comes from the same source value.
 * partialize may therefore read only fields that it also stores.
 */
export function reuseUnchanged<S extends object, P extends object>(partialize: (state: S) => P): (state: S) => P {
  let last: { state: S; out: P } | null = null;
  return (state) => {
    const prev = last;
    if (prev && (Object.keys(prev.out) as (keyof S)[]).every((key) => state[key] === prev.state[key])) return prev.out;
    last = { state, out: partialize(state) };
    return last.out;
  };
}

/** Skips the stringify and the write for the state object last written (see reuseUnchanged), or still being written. */
export function skipSameState<P>(base: PersistStorage<P> | undefined): PersistStorage<P> | undefined {
  let last: { state: P; done: unknown } | null = null;
  return (
    base && {
      getItem: (name) => {
        last = null;
        return base.getItem(name);
      },
      setItem: (name, value) => {
        if (last?.state === value.state) return last.done;
        // Dropped first, and again on a rejection, so the next set() retries a write that failed.
        last = null;
        const result = base.setItem(name, value);
        const entry = { state: value.state, done: result };
        last = entry;
        // set() returns this value, so a sync storage must stay sync.
        if (!(result instanceof Promise)) return result;
        entry.done = result.catch((err: unknown) => {
          if (last === entry) last = null;
          throw err;
        });
        return entry.done;
      },
      removeItem: (name) => {
        last = null;
        return base.removeItem(name);
      },
    }
  );
}
