import type { StorageAdapter } from '@festie/shared/platform';
import { OFFLINE_QUEUE_KEY, OFFLINE_FAILED_KEY, OFFLINE_QUEUE_CORRUPT_KEY } from '@festie/shared/services/offlineQueueKeys';

// The queue keys are the durability contract: every write and remove reaches native storage, whatever the cache holds.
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
 *
 * Also skips a removeItem for a key this wrapper already removed. The first remove of a key in each
 * process always runs, because an earlier run can have left a value. Native storage can apply an
 * overlapping write and remove in either order, so neither is recorded and the next call repairs the key.
 */
export function createDedupeStorage(base: StorageAdapter): StorageAdapter {
  const written = new Map<string, string>();
  const removed = new Set<string>();
  const inFlight = new Map<string, { value: string; done: Promise<void> }>();
  const latestRemove = new Map<string, symbol>();
  // Every unsettled call per key, including a write that inFlight dropped.
  const pendingWrites = new Map<string, number>();
  const pendingRemoves = new Map<string, number>();
  const track = async (pending: Map<string, number>, key: string, call: () => Promise<void> | void) => {
    pending.set(key, (pending.get(key) ?? 0) + 1);
    try {
      await call();
    } finally {
      pending.set(key, (pending.get(key) ?? 0) - 1);
    }
  };
  return {
    getItem: (key) => base.getItem(key),
    async setItem(key, value) {
      if (ALWAYS_WRITE.has(key)) return base.setItem(key, value);
      if (written.get(key) === value) return;
      const current = inFlight.get(key);
      if (current?.value === value) return current.done;
      written.delete(key);
      removed.delete(key);
      latestRemove.delete(key);
      const overlapsRemove = Boolean(pendingRemoves.get(key));
      const entry = { value, done: Promise.resolve() };
      inFlight.set(key, entry);
      entry.done = (async () => {
        try {
          await track(pendingWrites, key, () => base.setItem(key, value));
          if (!overlapsRemove && inFlight.get(key) === entry) written.set(key, value);
        } finally {
          if (inFlight.get(key) === entry) inFlight.delete(key);
        }
      })();
      return entry.done;
    },
    async removeItem(key) {
      if (ALWAYS_WRITE.has(key)) return base.removeItem(key);
      if (removed.has(key)) return;
      written.delete(key);
      inFlight.delete(key);
      const overlapsWrite = Boolean(pendingWrites.get(key));
      const call = Symbol(key);
      latestRemove.set(key, call);
      await track(pendingRemoves, key, () => base.removeItem(key));
      if (!overlapsWrite && latestRemove.get(key) === call) removed.add(key);
    },
  };
}
