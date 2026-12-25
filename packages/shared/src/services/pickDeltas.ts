import type { Priority } from '../types';

/** One delta per set: a priority sets the pick, null removes it. */
type PickDeltas = Record<string, Priority | null>;

/** The per-set maps of a profile, and the body field that changes only some of their sets. */
const DELTA_FIELDS = { picks: 'pickDeltas', notes: 'noteDeltas', reminders: 'reminderDeltas' } as const;
type MapField = keyof typeof DELTA_FIELDS;
type SetMap = Record<string, unknown>;
type MapBody = Partial<Record<MapField | (typeof DELTA_FIELDS)[MapField], SetMap>>;

/** `map` with the deltas on top: null removes the set. */
const applyDeltas = (map: SetMap, deltas: SetMap): SetMap =>
  Object.fromEntries(Object.entries({ ...map, ...deltas }).filter(([, value]) => value !== null));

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
 * An older app version queued the profile's whole note or reminder map. It takes the newer deltas, not only
 * for their own sets: its replay deletes every set it does not hold. A newer whole map (the resend to an old
 * server) replaces all of it.
 */
function withNewerEntries<T extends QueuedPicks>(older: T, newer: QueuedPicks): T | null {
  const [was, now] = [older.body as MapBody | null | undefined, newer.body as MapBody | null | undefined];
  for (const field of ['notes', 'reminders'] as const) {
    const [map, deltas] = [was?.[field], now?.[DELTA_FIELDS[field]]];
    if (map && now?.[field]) return null;
    if (map && deltas) return { ...older, body: { ...was, [field]: applyDeltas(map, deltas) } };
  }
  return older;
}

/**
 * An older queued write without the picks that a newer one sets, or null when none is left (the server
 * rejects an empty delta). A whole note or reminder map takes the newer deltas instead, and a newer whole
 * map leaves nothing of it. Any other entry comes back as it is. It keeps its key: if the server already ran the older version, a replay of the
 * cached answer leaves the newer edits alone.
 */
export function withoutNewerPicks<T extends QueuedPicks>(older: T, newer: QueuedPicks): T | null {
  if (older.url !== newer.url) return older;
  const [was, now] = [deltasOf(older.body), deltasOf(newer.body)];
  if (!was || !now) return withNewerEntries(older, newer);
  const left = Object.entries(was).filter(([setId]) => !Object.hasOwn(now, setId));
  if (left.length === Object.keys(was).length) return older;
  return left.length === 0 ? null : { ...older, body: { ...(older.body as object), pickDeltas: Object.fromEntries(left) } };
}

type LocalPicks = (profileId: string, field: MapField) => SetMap | null;
let _localPicks: LocalPicks | null = null;

/** The store that owns picks registers how to read a profile's local picks, notes or reminders (null when not loaded). */
export function registerLocalPicks(fn: LocalPicks | null): void {
  _localPicks = fn;
}

const OLD_SERVER_MESSAGE = 'At least one field required';

/**
 * The whole-map body to resend to `/profiles/:id` when a server that predates the pick, note or
 * reminder deltas rejected `body`, or null when there is nothing to resend. An old server strips the
 * delta field and fails with a 400 VALIDATION_ERROR whose message is exactly "At least one field
 * required". A server that knows deltas also answers VALIDATION_ERROR for a bad delta (its message
 * names the delta field), and that must not turn into a whole-map write.
 *
 * The base map is a `legacyPicks` map the body carries (entries queued by older app versions, and
 * the guest merge), else the profile's local map at resend time. The entry's own deltas are then
 * applied on top, so a base that lacks this write's sets (a reloaded or stale store) cannot drop
 * them. With no base, the caller surfaces the 400 and the write goes to failedSync, never dropped.
 */
export function legacyPickBody(
  path: string,
  body: unknown,
  err: { status?: number; code?: string; message?: string },
): Partial<Record<MapField, SetMap>> | null {
  if (err.status !== 400 || err.code !== 'VALIDATION_ERROR' || err.message !== OLD_SERVER_MESSAGE) return null;
  const profileId = /^\/profiles\/([^/?#]+)$/.exec(path)?.[1];
  const b = body as (MapBody & { legacyPicks?: SetMap }) | null | undefined;
  const field = (['picks', 'notes', 'reminders'] as const).find((f) => b?.[DELTA_FIELDS[f]]);
  if (!profileId || !b || !field) return null;
  const base = (field === 'picks' ? b.legacyPicks : undefined) ?? _localPicks?.(profileId, field);
  return base ? { [field]: applyDeltas(base, b[DELTA_FIELDS[field]]!) } : null;
}

/**
 * The pick write without the sets the server refused because they left the lineup, or null when the refusal
 * names none of them or no other set is left. The server refuses the whole write, which would lose every pick in it.
 */
export function knownPickBody(body: unknown, err: { details?: Record<string, unknown> }): { pickDeltas: PickDeltas } | null {
  const [deltas, gone] = [deltasOf(body), err.details?.unknownSetIds];
  if (!deltas || !Array.isArray(gone)) return null;
  const left = Object.entries(deltas).filter(([setId]) => !gone.includes(setId));
  if (left.length === 0 || left.length === Object.keys(deltas).length) return null;
  return { ...(body as object), pickDeltas: Object.fromEntries(left) };
}

/** Deltas for the sets whose pick in `after` differs from `before`. Never removes a pick. */
export function changedPickDeltas(before: Record<string, Priority>, after: Record<string, Priority>): PickDeltas {
  return Object.fromEntries(Object.entries(after).filter(([setId, priority]) => before[setId] !== priority));
}

/** The error code of a note that also changed on another device, when both texts do not fit in one note. */
export const NOTE_TOO_LONG_CODE = 'NOTE_TOO_LONG';

type NoteBody = { noteDeltas?: Record<string, string>; noteBases?: Record<string, string[]> } | null | undefined;

/** The server takes at most this many base texts for one note. */
const MAX_NOTE_BASES = 20;

/** Both lists of base texts as one, the oldest first. The oldest is what the server holds during a long offline stretch, so a full list drops from the middle. */
export function joinNoteBases(older: string[], newer: string[]): string[] {
  const bases = [...new Set([...older, ...newer])];
  return bases.length > MAX_NOTE_BASES ? [bases[0]!, ...bases.slice(1 - MAX_NOTE_BASES)] : bases;
}

/**
 * A note save that takes the place of a queued one. The server never saw the queued text, or saw it and the answer
 * was lost, so the save names the texts that one was typed over too, and its own.
 */
export function withQueuedNoteBases<T extends QueuedPicks>(next: T, queued: QueuedPicks | undefined): T {
  const [was, now] = [queued?.body as NoteBody, next.body as NoteBody];
  if (!was?.noteBases || !now?.noteBases) return next;
  const noteBases = Object.fromEntries(
    Object.entries(now.noteBases).map(([setId, bases]) => {
      const queuedText = was.noteDeltas?.[setId];
      return [setId, joinNoteBases([...(was.noteBases?.[setId] ?? []), ...(queuedText === undefined ? [] : [queuedText])], bases)];
    }),
  );
  return { ...next, body: { ...now, noteBases } };
}

/** True when `failed` is a note whose text `newer` was not typed over: that text is nowhere else, so its row stays. */
export function holdsOtherNote(newer: QueuedPicks, failed: QueuedPicks): boolean {
  const [was, now] = [failed.body as NoteBody, newer.body as NoteBody];
  if (!was?.noteBases || !now?.noteBases) return false;
  return Object.entries(was.noteDeltas ?? {}).some(
    ([setId, text]) => text && text !== now.noteDeltas?.[setId] && !now.noteBases?.[setId]?.includes(text),
  );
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
