import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';

const values = new Map<string, unknown>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * useState that outlives the component, one value per key, for the life of the app. Work that ends
 * after an unmount sets the value the next instance reads.
 */
export function useKeptState<T>(key: string, initial: () => T): [T, Dispatch<SetStateAction<T>>] {
  if (!values.has(key)) values.set(key, initial());
  const value = useSyncExternalStore(subscribe, () => values.get(key) as T);
  const set = useCallback(
    (next: SetStateAction<T>) => {
      values.set(key, typeof next === 'function' ? (next as (prev: T) => T)(values.get(key) as T) : next);
      listeners.forEach((listener) => listener());
    },
    [key],
  );
  return [value, set];
}
