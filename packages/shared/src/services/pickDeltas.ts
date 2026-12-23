import type { Priority } from '../types';

/** One delta per set: a priority sets the pick, null removes it. */
type PickDeltas = Record<string, Priority | null>;

/**
 * Body of a pick write. The server applies `pickDeltas` to the picks it holds, so a replayed
 * offline write changes only the sets it names and cannot erase picks that arrived after the
 * device last synced. The body carries no whole map: a server that does not know deltas rejects
 * the write, and api.ts then resends the whole map built from local state (see legacyPickBody).
 */
export function pickDeltaBody(deltas: PickDeltas) {
  // The server rejects an empty delta as a validation error, which legacyPickBody must not mistake for an old server.
  if (Object.keys(deltas).length === 0) throw new Error('A pick delta write needs at least one set');
  return { pickDeltas: deltas };
}

interface QueuedPicks { url?: string; body?: unknown }

const deltasOf = (body: unknown) => (body as { pickDeltas?: PickDeltas } | null | undefined)?.pickDeltas;

/**
 * An older queued write without the picks that a newer one sets, or null when none is left (the server
 * rejects an empty delta). Any other entry comes back as it is. It keeps its key: if the server already
 * ran the longer version, a replay of the cached answer leaves the newer picks alone.
 */
export function withoutNewerPicks<T extends QueuedPicks>(older: T, newer: QueuedPicks): T | null {
  const [was, now] = [deltasOf(older.body), deltasOf(newer.body)];
  if (!was || !now || older.url !== newer.url) return older;
  const left = Object.entries(was).filter(([setId]) => !Object.hasOwn(now, setId));
  if (left.length === Object.keys(was).length) return older;
  return left.length === 0 ? null : { ...older, body: { ...(older.body as object), pickDeltas: Object.fromEntries(left) } };
}

type LocalPicks = (profileId: string) => Record<string, Priority> | null;
let _localPicks: LocalPicks | null = null;

/** The store that owns picks registers how to read a profile's current local picks (null when not loaded). */
export function registerLocalPicks(fn: LocalPicks | null): void {
  _localPicks = fn;
}

const OLD_SERVER_MESSAGE = 'At least one field required';

/**
 * The whole-map body to resend to `/profiles/:id` when a server that predates pick deltas rejected
 * `body`, or null when there is nothing to resend. An old server strips `pickDeltas` and fails with
 * a 400 VALIDATION_ERROR whose message is exactly "At least one field required". A server that
 * knows deltas also answers VALIDATION_ERROR for a bad delta (its message names the `pickDeltas`
 * path), and that must not turn into a whole-map write.
 *
 * The base map is a `legacyPicks` map the body carries (entries queued by older app versions, and
 * the guest merge), else the profile's local picks at resend time. The entry's own deltas are then
 * applied on top, so a base that lacks this write's sets (a reloaded or stale store) cannot drop
 * them. With no base, the caller surfaces the 400 and the write goes to failedSync, never dropped.
 */
export function legacyPickBody(
  path: string,
  body: unknown,
  err: { status?: number; code?: string; message?: string },
): { picks: Record<string, Priority> } | null {
  if (err.status !== 400 || err.code !== 'VALIDATION_ERROR' || err.message !== OLD_SERVER_MESSAGE) return null;
  const profileId = /^\/profiles\/([^/?#]+)$/.exec(path)?.[1];
  const b = body as { pickDeltas?: PickDeltas; legacyPicks?: Record<string, Priority> } | null | undefined;
  if (!profileId || !b || typeof b !== 'object' || !b.pickDeltas || typeof b.pickDeltas !== 'object') return null;
  const base = b.legacyPicks ?? _localPicks?.(profileId);
  if (!base) return null;
  const picks = { ...base };
  for (const [setId, priority] of Object.entries(b.pickDeltas)) {
    if (priority === null) delete picks[setId];
    else picks[setId] = priority;
  }
  return { picks };
}

/** Deltas for the sets whose pick in `after` differs from `before`. Never removes a pick. */
export function changedPickDeltas(before: Record<string, Priority>, after: Record<string, Priority>): PickDeltas {
  return Object.fromEntries(Object.entries(after).filter(([setId, priority]) => before[setId] !== priority));
}

let _writeSeq = 0;

/**
 * clientId for a multi-set pick write. Each write queues as its own entry: two bulk writes that
 * shared a clientId would coalesce, and the later delta would replace the earlier one's sets.
 */
export function bulkPickClientId(profileId: string): string {
  _writeSeq += 1;
  return `bulk-${profileId}-${Date.now().toString(36)}-${_writeSeq}`;
}
