/**
 * In-flight rows: placeholders for crew creates whose POST is still in the air.
 *
 * A create inserts a row with a client id at once, so the list shows it in the
 * same frame as the tap. When the POST answers, the real row takes its place at
 * the same index under the same React key (see `rowKey`), so nothing remounts or
 * shifts. A failed POST removes the row again.
 *
 * This is NOT the offline `_optimistic` row. That one means "queued, not sent
 * yet", renders the "Not sent yet" marker and is dropped by `dropOptimistic`.
 * An in-flight row carries `_inFlight` instead and shows no marker, because the
 * request is live. A queued result converts the placeholder into the
 * `_optimistic` row in place.
 *
 * Every live placeholder is also kept in a registry, so a list reload that
 * lands while the POST is open (a socket echo, a window focus) cannot drop it.
 */

type Row = { id: string };

export interface InFlightFields {
  _inFlight?: true;
}

export type ListKind = 'polls' | 'expenses' | 'meeting-points' | 'packing';

/** Where a new row sits in a list, matching the server's ORDER BY for that list. */
export type Placer<T> = (list: readonly T[], row: T) => T[];

export const inFlightListKey = (kind: ListKind, crewId: string): string => `${kind}:${crewId}`;

export const isInFlight = (row: unknown): boolean => (row as InFlightFields | null | undefined)?._inFlight === true;

/** A copy of the row without the in-flight flag. */
export function withoutFlag<T>(row: T): T {
  const { _inFlight: _flag, ...rest } = row as T & InFlightFields;
  return rest as T;
}

// ── Registry ───────────────────────────────────────────────────────────────

const live = new Map<string, Map<string, Row>>();
const waiters = new Map<string, Array<() => void>>();

let sequence = 0;
const newId = (): string =>
  `inflight-${Date.now().toString(36)}-${(sequence++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Build a placeholder with a fresh client id, mark it in flight and register it. */
export function beginInFlight<T extends Row>(listKey: string, build: (id: string) => T): T {
  const row = { ...build(newId()), _inFlight: true } as T;
  let rows = live.get(listKey);
  if (!rows) live.set(listKey, (rows = new Map()));
  rows.set(row.id, row);
  return row;
}

/** Drop the placeholder from the registry (the POST settled either way). */
export function endInFlight(listKey: string, id: string): void {
  const rows = live.get(listKey);
  if (!rows?.delete(id)) return;
  if (rows.size > 0) return;
  live.delete(listKey);
  for (const wake of waiters.get(listKey) ?? []) wake();
  waiters.delete(listKey);
}

export const hasInFlight = (listKey: string): boolean => live.has(listKey);

/**
 * Resolves once no create is open on the list, or after `capMs`. Lets a socket
 * echo wait for the author's own POST before it decides whether to reload.
 */
export function whenInFlightSettled(listKey: string, capMs = 2000): Promise<void> {
  if (!live.has(listKey)) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, capMs);
    const list = waiters.get(listKey) ?? [];
    list.push(() => {
      clearTimeout(timer);
      resolve();
    });
    waiters.set(listKey, list);
  });
}

// ── Stable keys ────────────────────────────────────────────────────────────

const MAX_KEYS = 500;
const keyById = new Map<string, string>();

/**
 * The real (or queued) row now answers to the placeholder's key, so React keeps the element. It also marks
 * the row as settled here (`settledHere`). `settleRow` calls it; an offline drain calls it for a replayed create.
 */
export function rememberKey(id: string, key: string): void {
  if (id === key) return;
  keyById.set(id, keyById.get(key) ?? key);
  if (keyById.size > MAX_KEYS) keyById.delete(keyById.keys().next().value as string);
}

/** True when this client's own create settled the row, so the server's echo of it adds nothing. */
export const settledHere = (id: string): boolean => keyById.has(id);

/** True when `rows` holds every id. False without ids: the event could not say which rows it covers. */
export const holdsAll = (rows: readonly Row[], ids: string[] | undefined): boolean =>
  !!ids?.length && ids.every((id) => rows.some((r) => r.id === id));

/**
 * The author's own create echoes back over the socket. When the list already holds what the event names, a
 * reload only repeats the POST response, so skip it. Held rows decide, never the author: another member's
 * concurrent change names a row the list lacks (or differs on), and that still reloads. An echo that beats
 * the POST response waits for it, so it sees the settled row.
 */
export function unlessHeld<T extends Row>(
  kind: ListKind,
  crewId: string,
  getRows: () => readonly T[] | undefined,
  isHeld: (rows: readonly T[]) => boolean,
  onHeld: () => void,
  reload: () => void,
): void {
  const decide = () => {
    const rows = getRows();
    if (rows && isHeld(rows)) onHeld();
    else reload();
  };
  const listKey = inFlightListKey(kind, crewId);
  if (hasInFlight(listKey)) void whenInFlightSettled(listKey).then(decide);
  else decide();
}

/** React key for a list row. Stable across the placeholder, queued and server states of one create. */
export const rowKey = (row: Row): string => keyById.get(row.id) ?? row.id;

// ── List edits ─────────────────────────────────────────────────────────────

export const placeFirst = <T>(list: readonly T[], row: T): T[] => [row, ...list];

/** Server order: unclaimed first, then claimed, each by created_at ASC. A new row is the newest of its group. */
export function placePacking<T extends { claimed: boolean }>(list: readonly T[], row: T): T[] {
  let at = list.length;
  if (!row.claimed) {
    const firstClaimed = list.findIndex((item) => item.claimed);
    if (firstClaimed >= 0) at = firstClaimed;
  }
  return [...list.slice(0, at), row, ...list.slice(at)];
}

const MEETING_POINT_RANK: Record<string, number> = { emergency: 0, 'pre-show': 1, during: 2, 'post-show': 3, 'post-event': 4 };

/** Server order: type rank, then meet_at (untimed last), then created_at ASC. A new row is the newest of its ties. */
export function placeMeetingPoint<T extends { type?: string | null; meet_at?: string | null }>(
  list: readonly T[],
  row: T,
): T[] {
  const rank = (p: T) => MEETING_POINT_RANK[p.type ?? ''] ?? 5;
  const time = (p: T) => (p.meet_at ? Date.parse(p.meet_at) : Number.POSITIVE_INFINITY);
  const at = list.findIndex((p) => rank(p) > rank(row) || (rank(p) === rank(row) && time(p) > time(row)));
  return at < 0 ? [...list, row] : [...list.slice(0, at), row, ...list.slice(at)];
}

/**
 * Put `next` where the row `id` sits (same index, same key). When `id` is gone
 * (a reload dropped it) `next` goes where `place` says, unless the list already
 * holds it (a reload landed after the server created the row).
 */
export function settleRow<T extends Row>(list: readonly T[] | undefined, id: string, next: T, place: Placer<T>): T[] {
  const base = list ?? [];
  rememberKey(next.id, id);
  const at = base.findIndex((r) => r.id === id);
  const others = base.filter((r) => r.id !== id);
  if (others.some((r) => r.id === next.id)) return others;
  if (at < 0) return place(others, next);
  return [...others.slice(0, at), next, ...others.slice(at)];
}

export function removeRow<T extends Row>(list: readonly T[] | undefined, id: string): T[] {
  return (list ?? []).filter((r) => r.id !== id);
}

/** Re-add live placeholders a reload dropped. Returns `list` itself when nothing is missing. */
export function mergeInFlight<T extends Row>(listKey: string, list: T[], place: Placer<T>): T[] {
  const rows = live.get(listKey);
  if (!rows) return list;
  let merged = list;
  for (const row of rows.values()) {
    if (!merged.some((r) => r.id === row.id)) merged = place(merged, row as T);
  }
  return merged;
}

/** True when the row stands for the queued create `clientId`. A packing batch numbers its rows: `<clientId>-0`, `<clientId>-1`. */
export const isRowOf = (rowId: string, clientId: string): boolean => rowId === clientId || rowId.startsWith(`${clientId}-`);

/** A create that waits in the queue, or that failed (`error`). */
export interface UnsentWrite {
  clientId: string;
  /** An attempt left and its answer never came, so the server may have the row. */
  maybeSent?: boolean;
  sentAt?: number;
  madeAt?: number;
  createdAt?: number;
  error?: string;
}

/** How far this device's clock may run ahead of the server's. */
const CLOCK_SLACK_MS = 5 * 60_000;

/** What a create sends. Votes, claims, packed items and seats are not here, because others change them. */
const SENT_FIELDS =
  'description amount category planned paid_by split_with split_amounts question options closes_at multi_answer set_refs label location type meet_at stage_reference latitude longitude recurs_daily driver seats depart_from depart_at note direction depart_time'.split(' ');

/** One form for what the server stores in another: "10.00" and 10, an ISO time without milliseconds, trimmed text, key order. */
function plain(v: unknown): unknown {
  if (v == null || v === false) return null;
  if (typeof v === 'object') return Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)]);
  if (typeof v !== 'string') return v;
  const text = v.normalize('NFC').replace(/[<>\p{C}\s]+/gu, ' ').trim();
  if (!text) return null;
  const n = /^\d{4}-\d\d-\d\dT/.test(text) ? Date.parse(text) : Number(text);
  return Number.isNaN(n) ? text : n;
}
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/**
 * True when `list` has the server's row for this waiting one, although the answer to its create was lost. The server
 * does not tell which create made a row, so the content, the creator and the time decide. The pair is remembered:
 * one server row stands for one waiting row, and the waiting row stays away when somebody edits or removes the other.
 * The queue still sends the create with its old key, so a wrong pair only hides the row until the answer comes.
 */
export function isSaved(row: Row, list: readonly Row[], writes: readonly UnsentWrite[], me: string | undefined): boolean {
  const write = writes.find((w) => isRowOf(row.id, w.clientId));
  // A failed create with a send time was held, because the server may have it (the web queue's 23 hours).
  if (!write || !(write.maybeSent || (write.error && write.sentAt))) return false;
  const key = rowKey(row);
  if ([...keyById].some(([id, k]) => k === key && id !== row.id)) return true;
  const from = (write.sentAt ?? write.madeAt ?? write.createdAt ?? 0) - CLOCK_SLACK_MS;
  const sent = row as unknown as Record<string, unknown>;
  const saved = (list as readonly (Row & Record<string, unknown>)[]).find(
    (r) =>
      !r._optimistic &&
      !keyById.has(r.id) &&
      r.created_by === me &&
      Date.parse(r.created_at as string) >= from &&
      SENT_FIELDS.every((field) => sent[field] === undefined || isSame(sent[field], r[field])),
  );
  if (saved) rememberKey(saved.id, row.id);
  return !!saved;
}

/**
 * A server list, plus the rows in `shown` that only this device has (`writes`). Without its row the person
 * enters it again, and Try again then makes a second one. A row that the list has already (isSaved) leaves.
 * `place` is for a list that is not newest first. Returns `list` itself when nothing changes.
 */
export function keepUnsent<T extends Row & { _optimistic?: boolean }>(
  list: T[],
  shown: readonly T[],
  writes: readonly UnsentWrite[],
  me: string | undefined,
  place?: Placer<T>,
): T[] {
  const isGone = (row: T) => row._optimistic && isSaved(row, list, writes, me);
  const kept = shown.filter(
    (row) =>
      row._optimistic && writes.some((w) => isRowOf(row.id, w.clientId)) && !list.some((r) => r.id === row.id) && !isGone(row),
  );
  const rows = list.some(isGone) ? list.filter((row) => !isGone(row)) : list;
  if (kept.length === 0) return rows;
  return place ? kept.reduce((all, row) => place(all, row), rows) : [...kept, ...rows];
}

/** The list without placeholders, for persistence. Returns `list` itself when it holds none. */
export function withoutInFlight<T>(list: readonly T[]): readonly T[] {
  return list.some(isInFlight) ? list.filter((r) => !isInFlight(r)) : list;
}
