import type { StorageAdapter } from '@festie/shared/platform';
import { OFFLINE_QUEUE_KEY, OFFLINE_FAILED_KEY, OFFLINE_QUEUE_CORRUPT_KEY } from '@festie/shared/services/offlineQueueKeys';

// The queue keys are the durability contract: every write reaches native storage, whatever the cache holds.
const ALWAYS_WRITE = new Set([OFFLINE_QUEUE_KEY, OFFLINE_FAILED_KEY, OFFLINE_QUEUE_CORRUPT_KEY]);

/**
 * Skips a setItem whose value equals the last value this wrapper wrote to that key, or that is already
 * in flight for it (the caller then waits for that write). A persisted store re-serializes its whole
 * blob on every change, so a tap that moves one field rewrites sibling stores (and the same blob)
 * with unchanged text.
 *
 * A key is recorded as written only after its write resolves. The record is dropped when a different
 * write starts, on failure, and on removeItem, so a stale record cannot hide a write behind an
 * in-flight one. Safe only while no one writes these keys behind the wrapper's back (the direct
 * AsyncStorage writers use their own keys).
 */
export function createDedupeStorage(base: StorageAdapter): StorageAdapter {
  const written = new Map<string, string>();
  const inFlight = new Map<string, { value: string; done: Promise<void> }>();
  return {
    getItem: (key) => base.getItem(key),
    async setItem(key, value) {
      if (ALWAYS_WRITE.has(key)) return base.setItem(key, value);
      if (written.get(key) === value) return;
      const current = inFlight.get(key);
      if (current?.value === value) return current.done;
      written.delete(key);
      const entry = { value, done: Promise.resolve() };
      inFlight.set(key, entry);
      entry.done = (async () => {
        try {
          await base.setItem(key, value);
          if (inFlight.get(key) === entry) written.set(key, value);
        } finally {
          if (inFlight.get(key) === entry) inFlight.delete(key);
        }
      })();
      return entry.done;
    },
    async removeItem(key) {
      written.delete(key);
      inFlight.delete(key);
      await base.removeItem(key);
    },
  };
}
