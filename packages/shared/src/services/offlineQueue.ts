import { api, randomId } from './api';
import { ApiClientError } from './apiError';
import { classifyReplayFailure, isDeleteAlreadyDone, mapErrorToUserMessage, parseRetryAfterMs, MAX_RETRIES, MAX_EDGE_RETRIES } from './errors';
import { isFestivalArchivedError } from './festivalArchive';
import { RETRY_LABEL } from '../constants/retryCopy';
import { getStorage } from '../platform/storage';
import { OFFLINE_QUEUE_KEY, OFFLINE_FAILED_KEY, OFFLINE_QUEUE_CORRUPT_KEY } from './offlineQueueKeys';
import { getOfflineQueue, type PendingEntry, type RewriteEntry } from './offlineQueueRegistry';
import { holdsOtherNote, withQueuedNoteBases, withoutNewerPicks } from './pickDeltas';
import { CREW_STATUS_URL, mergeWithQueued } from './ratingQueueMerge';
import { archivedFestivalId, buildArchivedSyncNotices, type ArchivedDrop } from '../utils/archivedSyncNotice';
import { isRowOf, type UnsentWrite } from '../utils/inFlightRows';
import { describeMutation } from '../utils/mutationLabel';
import { useUIStore, type FailedSyncItem } from '../stores/uiStore';

/**
 * Persistent offline mutation queue for React Native (the web uses its own
 * IndexedDB-backed bridge registered through `registerOfflineQueue`). Any eligible crew/pick mutation made
 * while offline is persisted to storage and replayed oldest-first on reconnect,
 * so an optimistic UI change is never silently lost — matching what the
 * OfflineBanner promises. Mutations are keyed by a deterministic clientId so
 * repeated writes to the same resource collapse to a single replayed request.
 *
 * "No silent drops" contract: on drain, every queued write either (a) succeeds
 * and is removed, (b) stays queued because we're still offline / hit a transient
 * 5xx, or (c) is removed AND surfaced via uiStore.failedSync on a permanent 4xx
 * (incl. 409) so the user can retry or dismiss it, except (d) a write the server refused
 * as FESTIVAL_ARCHIVED: it is removed with its optimistic row, and one notice per festival
 * says how many changes were not saved (noticeArchivedDrops).
 */

export { OFFLINE_QUEUE_KEY, OFFLINE_QUEUE_CORRUPT_KEY };
const FAILED_KEY = OFFLINE_FAILED_KEY;

/** Cap on persisted failed items; the oldest are dropped first so storage cannot grow without bound. */
const MAX_FAILED_PERSISTED = 50;

/** A failed item plus the replay state retryFailed must hand back to the queue. */
export type FailedSyncRecord = FailedSyncItem & Pick<QueuedMutation, 'idempotencyKey' | 'maybeSent' | 'madeAt'> & SentAt;
/** When the first attempt that may have reached the origin left, if that is later than `madeAt`. Only the web queue sets it. */
type SentAt = { sentAt?: number };

/** Drop queued mutations older than this on read (mirrors the web queue policy). */
export const MAX_QUEUE_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days: outlasts a multi-day festival with patchy signal

export { MAX_RETRIES, MAX_EDGE_RETRIES, classifyReplayFailure, isDeleteAlreadyDone };

/** Failure reason for a write dropped after MAX_QUEUE_AGE_MS; the web and mobile queues share it. */
export const EXPIRED_REASON = 'Expired before it could sync (offline more than 7 days). Dismiss it and make the change again.';

/**
 * Plain-sentence reason a queued write failed, with the next step. Shared by both queues so a
 * 409 or 403 reads the same on web and mobile (copy-voice: say what failed and what to do).
 */
export function failedSyncReason(err: unknown): string {
  const { status, code } = (err ?? {}) as { status?: number; code?: string };
  if (status === 403) return 'You no longer have access to this. Dismiss it.';
  // The route answers 404 for a deleted row and for a crew the person has left.
  if (status === 404) return 'This was removed, or you no longer have access to it. Dismiss it.';
  // The server says what is in the way ("This ride is full."). With no code there is only the bare HTTP status text.
  const unexplained = status === 409 && (!code || code === 'VERSION_MISMATCH');
  const message = unexplained ? 'Someone changed this first.' : mapErrorToUserMessage(err, 'Sync failed.').trim();
  // Retry can fix network, 408, 429 and 5xx; any other 4xx will fail the same way again.
  const retryable = typeof status !== 'number' || status < 400 || status === 408 || status === 429 || status >= 500;
  const next =
    status === 409
      ? `Dismiss it, or ${RETRY_LABEL} to send it again.`
      : retryable
        ? 'It stays here until you retry.'
        : 'Dismiss it and make the change again.';
  return `${/[.!?]$/.test(message) ? message : `${message}.`} ${next}`;
}

/** Idempotency-Key for a user retry: keep the old key only when an earlier attempt may have reached the server. */
export function retryIdempotencyKey(item: Pick<FailedSyncRecord, 'idempotencyKey' | 'maybeSent'>): string | undefined {
  return item.maybeSent ? item.idempotencyKey : freshIdempotencyKey();
}

/** True once an entry has outlived MAX_QUEUE_AGE_MS; the web and shared queues both prune with this. */
export function isQueueEntryExpired(createdAt: number | undefined, now = Date.now()): boolean {
  return now - (createdAt || 0) >= MAX_QUEUE_AGE_MS;
}

type QueuedMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface QueuedMutation {
  clientId: string;
  /** Key sent as Idempotency-Key on replay; falls back to clientId. */
  idempotencyKey?: string;
  url: string;
  method: QueuedMethod;
  body?: unknown;
  /** Human-readable label surfaced in failedSync if this write can't be replayed. */
  label?: string;
  createdAt: number;
  /** See PendingEntry. */
  madeAt?: number;
  /** Transient-failure replay count; at MAX_RETRIES the write is surfaced + dropped. */
  retries?: number;
  /** Epoch ms before which drain skips this entry (set from a 429 Retry-After). */
  notBefore?: number;
  /** Edge-5xx attempts so far; at MAX_EDGE_RETRIES the write is surfaced + dropped. */
  edgeRetries?: number;
  /** An earlier attempt may have reached the origin (edge 5xx / network loss after send). */
  maybeSent?: boolean;
}

export async function readQueueRaw(): Promise<QueuedMutation[]> {
  let raw: string | null;
  try {
    raw = await Promise.resolve(getStorage().getItem(OFFLINE_QUEUE_KEY));
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (Array.isArray(parsed)) return parsed;
  // Throws if the copy fails (e.g. quota): the caller must not write over a value that is not parked.
  await Promise.resolve(getStorage().setItem(OFFLINE_QUEUE_CORRUPT_KEY, raw));
  return [];
}

/**
 * Read the queue, pruning entries older than MAX_QUEUE_AGE_MS. If anything was
 * pruned the trimmed queue is written back so the prune is idempotent and the
 * pending count reflects reality.
 *
 * No silent drops: an aged-out write isn't just discarded — it's surfaced via
 * uiStore.failedSync (keyed by clientId, so re-reads are idempotent) so the user
 * can still see and retry/dismiss it instead of it vanishing.
 *
 * Precondition: callers MUST hold the queue lock (withQueueLock) — this may
 * prune-WRITE (below), so an unserialized call races a concurrent enqueue/drain
 * write. The in-lock callers already satisfy this; the two public entry points
 * (refreshPendingCount, drainQueue) wrap their call.
 */
async function readQueue(): Promise<QueuedMutation[]> {
  const all = await readQueueRaw();
  const now = Date.now();
  const fresh: QueuedMutation[] = [];
  const stale: QueuedMutation[] = [];
  for (const m of all) {
    if (isQueueEntryExpired(m.createdAt, now)) stale.push(m);
    else fresh.push(m);
  }
  if (stale.length > 0) {
    for (const m of stale) {
      recordFailed(m, EXPIRED_REASON);
    }
    await writeQueue(fresh);
  }
  return fresh;
}

async function writeQueue(queue: QueuedMutation[], beforeCount?: () => void): Promise<void> {
  await Promise.resolve(getStorage().setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue)));
  beforeCount?.();
  updatePendingCount(queue);
}

/** Mirror the queue depth into uiStore so the OfflineBanner can show a count. */
function updatePendingCount(queue: QueuedMutation[]): void {
  _queued = queue;
  try {
    useUIStore.getState().setPendingSync(queue.length);
  } catch {
    /* store not ready */
  }
}

/** Read the persisted queue, publish its count, and hydrate failed items (call on app start). */
export async function refreshPendingCount(): Promise<void> {
  updatePendingCount(await withQueueLock(() => readQueue()));
  await hydrateFailedSync();
}

/** NetInfo-driven (uiStore.offlineMode); false if the store isn't ready. */
export function isOffline(): boolean {
  try {
    return useUIStore.getState().offlineMode === true;
  } catch {
    return false;
  }
}

/** Add a queued write to uiStore.failedSync AND persist it durably. Both queues build the failed record here. */
export function recordFailed(m: PendingEntry & Pick<QueuedMutation, 'idempotencyKey' | 'maybeSent' | 'label'> & SentAt, error: string): void {
  const item: FailedSyncRecord = {
    clientId: m.clientId,
    idempotencyKey: m.idempotencyKey,
    maybeSent: m.maybeSent,
    sentAt: m.sentAt,
    label: m.label ?? describeMutation(m.method, m.url, m.body),
    method: m.method ?? 'POST',
    url: m.url ?? '',
    body: m.body,
    madeAt: madeAtOf(m),
    error,
    at: Date.now(),
  };
  surfaceFailedSync(item);
}

/**
 * Show a failed item in uiStore.failedSync and persist it so it survives a restart or reload. New stars that fail
 * keep the note of the failed rating they replace in the list.
 */
export function surfaceFailedSync(item: FailedSyncRecord): void {
  let row = item;
  try {
    const { failedSync, addFailedSync } = useUIStore.getState();
    row = mergeWithQueued(item, failedSync.find((f) => f.clientId === item.clientId));
    addFailedSync(row);
  } catch {
    /* store not ready */
  }
  void persistFailedSync(row);
}

/** Remove a failed item from the store AND storage, so hydrate does not bring it back. Keeps any optimistic row. Never throws. */
export async function forgetFailed(clientId: string): Promise<void> {
  try {
    useUIStore.getState().dismissFailedSync(clientId);
  } catch {
    /* store not ready */
  }
  await removePersistedFailed(clientId);
}

let _waiting: readonly UnsentWrite[] = [];
/** The phone's queue. Its lists drop the waiting rows on a read, so only the payments look here. */
let _queued: readonly UnsentWrite[] = [];

/** The web queue tells here what waits, so a list read keeps those rows. */
export function setWaiting(entries: readonly UnsentWrite[]): void {
  _waiting = entries;
}

/** A waiting create leaves now (`sent`), or the server has it, so the next list read brings its row (no `sent`). */
export function noteWaiting(clientId: string, sent?: Partial<UnsentWrite>): void {
  _waiting = _waiting.flatMap((w) => (w.clientId !== clientId ? w : sent ? { ...w, ...sent } : []));
}

/** Writes whose row only this device has: refused by the server, or still waiting. */
export function unsentWrites(): readonly UnsentWrite[] {
  return [...useUIStore.getState().failedSync, ..._waiting];
}

/** The same, with what waits on the phone. */
export const unsentPaymentWrites = (): readonly UnsentWrite[] => [...unsentWrites(), ..._queued];

type DiscardedRow = (row: { id?: string; _optimistic?: boolean } | null) => boolean;
const _discardListeners = new Set<(isDiscarded: DiscardedRow) => void>();

/** Tells when discarded creates leave the lists. The website holds crew lists outside the crewStore and drops them there. */
export function onRowsDiscarded(fn: (isDiscarded: DiscardedRow) => void): void {
  _discardListeners.add(fn);
}

/**
 * Drop the optimistic placeholder of a create that was discarded. Its id comes from the clientId, so a row
 * left behind would show "Not sent yet" for a write that will never sync. Imported lazily because
 * crewStore imports this module.
 */
async function dropOptimisticRows(clientIds: ReadonlySet<string>): Promise<void> {
  if (clientIds.size === 0) return;
  const isDiscarded: DiscardedRow = (row) =>
    row?._optimistic === true && [...clientIds].some((clientId) => isRowOf(row.id ?? '', clientId));
  try {
    for (const listener of _discardListeners) listener(isDiscarded);
    const { useCrewStore } = await import('../stores/crewStore');
    useCrewStore.setState((state) => {
      const patch: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(state)) {
        if (!Array.isArray(value)) continue;
        const kept = value.filter((row) => !isDiscarded(row));
        if (kept.length !== value.length) patch[key] = kept;
      }
      return patch;
    });
  } catch {
    /* store not ready */
  }
}

/**
 * Clean up after failed items the user discarded: drop the queued writes that point at a discarded
 * create (they can never sync), then the optimistic rows of all of them. Never throws.
 */
async function dropDiscarded(clientIds: ReadonlySet<string>): Promise<void> {
  let children: string[] = [];
  try {
    children = await discardQueued((q) => referencesClientId(q, clientIds));
  } catch (err) {
    console.warn('offlineQueue: dropping the children of a dismissed create failed', err);
  }
  await dropOptimisticRows(new Set([...clientIds, ...children]));
}

/** Dismiss a failed item the user chose to discard: forget it and drop its children and optimistic row. Never throws. */
export async function dismissFailed(clientId: string): Promise<void> {
  await forgetFailed(clientId);
  await dropDiscarded(new Set([clientId]));
}

/** Dismiss every failed item (the "Dismiss all" action) and drop their children and optimistic rows. Never throws. */
export async function dismissAllFailed(): Promise<void> {
  let ids: string[] = [];
  try {
    const state = useUIStore.getState();
    ids = state.failedSync.map((f) => f.clientId);
    state.clearFailedSync();
  } catch {
    /* store not ready */
  }
  await clearPersistedFailed();
  await dropDiscarded(new Set(ids));
}

/**
 * Tell the user, once per festival, that queued edits were dropped because the festival is archived.
 * Festival names come from the loaded lists. Imported lazily because the data store imports this
 * module's neighbours. Shared by the mobile and web drains. Never throws. Mobile renders uiStore
 * toasts, so it uses the default `show`; web does not, so it passes its own toast.
 */
export async function noticeArchivedDrops(
  drops: readonly ArchivedDrop[],
  show: (message: string) => void = (message) => useUIStore.getState().showToast(message, { kind: 'warning' }),
): Promise<void> {
  if (drops.length === 0) return;
  try {
    const { useFestivalDataStore } = await import('../stores/festivalDataStore');
    const { festivals, archivedFestivals } = useFestivalDataStore.getState();
    const nameOf = (id: string) => [...festivals, ...archivedFestivals].find((f) => f.id === id)?.name;
    for (const message of buildArchivedSyncNotices(drops, nameOf)) show(message);
  } catch {
    /* store not ready */
  }
}

function persistFailedSync(item: FailedSyncItem): Promise<void> {
  return withQueueLock(async () => {
    try {
      const storage = getStorage();
      const raw = await Promise.resolve(storage.getItem(FAILED_KEY));
      const list: FailedSyncItem[] = raw ? JSON.parse(raw) : [];
      const idx = list.findIndex((f) => f.clientId === item.clientId);
      if (idx >= 0) list[idx] = item;
      else list.push(item);
      await Promise.resolve(storage.setItem(FAILED_KEY, JSON.stringify(list.slice(-MAX_FAILED_PERSISTED))));
    } catch {
      /* best-effort */
    }
  });
}

export async function hydrateFailedSync(): Promise<void> {
  try {
    const raw = await Promise.resolve(getStorage().getItem(FAILED_KEY));
    if (!raw) return;
    const list: FailedSyncItem[] = JSON.parse(raw);
    for (const item of list) {
      useUIStore.getState().addFailedSync(item);
    }
  } catch {
    /* store not ready */
  }
}

/**
 * clientIds of the creates in the failed list. Their queued children still carry the temp id, so a
 * drain must hold them until Try again or a dismiss. Reads storage too, because the first drain
 * after a cold start can run before the list is hydrated.
 */
export async function failedCreateIds(): Promise<Set<string>> {
  const failed: FailedSyncItem[] = [];
  try {
    failed.push(...useUIStore.getState().failedSync);
    const raw = await withQueueLock(async () => getStorage().getItem(FAILED_KEY));
    if (raw) failed.push(...JSON.parse(raw));
  } catch {
    /* storage or store not ready */
  }
  return new Set(failed.filter((f) => f.method === 'POST').map((f) => f.clientId));
}

function removePersistedFailed(clientId: string): Promise<void> {
  return withQueueLock(async () => {
    try {
      const storage = getStorage();
      const raw = await Promise.resolve(storage.getItem(FAILED_KEY));
      if (!raw) return;
      const list: FailedSyncItem[] = JSON.parse(raw);
      const filtered = list.filter((f) => f.clientId !== clientId);
      await Promise.resolve(storage.setItem(FAILED_KEY, JSON.stringify(filtered)));
    } catch {
      /* best-effort */
    }
  });
}

/** Under the lock: a failed item that is still being saved would otherwise come back after the clear. */
export function clearPersistedFailed(): Promise<void> {
  return withQueueLock(async () => {
    try {
      await Promise.resolve(getStorage().removeItem(FAILED_KEY));
    } catch {
      /* best-effort */
    }
  });
}

/** Counts sign-outs, so a drain that was running stops and leaves the next session's queue and stores alone. */
let _clears = 0;

/** Sign-outs so far. An expired session on the web does not count: it keeps its failed list for its owner. */
export function signOutCount(): number {
  return _clears;
}

/**
 * Drop every pending mutation. Called on logout so a previous user's unsynced
 * writes can never replay under the next user's session on a shared device.
 * Goes through the queue lock + writeQueue([]) so an in-flight drain/enqueue
 * can't resurrect a half-cleared queue, and the pending count resets to 0.
 */
export async function clearQueue(): Promise<void> {
  _clears += 1;
  await withQueueLock(async () => {
    await writeQueue([]);
    await Promise.resolve(getStorage().removeItem(OFFLINE_QUEUE_CORRUPT_KEY));
  });
}

// Simple async mutex to serialize read-modify-write cycles on the queue so
// a concurrent enqueueMutation during drainQueue cannot be clobbered.
let _queueMutex: Promise<void> = Promise.resolve();

function withQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = _queueMutex;
  let resolve!: () => void;
  _queueMutex = new Promise<void>((r) => {
    resolve = r;
  });
  return prev.then(fn).finally(() => resolve());
}

/**
 * A create that is queued again (Try again) while its children wait: a createdAt just before the
 * oldest of them, so a drain sends the create first and its temp-id remap reaches them. Undefined
 * when nothing in `queue` points at `clientId`.
 */
export function createdAtBeforeChildren(queue: readonly PendingEntry[], clientId: string): number | undefined {
  const children = queue.filter((q) => q.clientId !== clientId && referencesClientId(q, new Set([clientId])));
  return children.length > 0 ? Math.min(...children.map((q) => q.createdAt)) - 1 : undefined;
}

/**
 * Upsert a mutation by clientId (latest write for a resource wins on replay). `madeAt` is when an older
 * write was made: an edit of the same thing queued since wins instead. False when that leaves nothing to queue.
 */
export function enqueueMutation(
  mutation: Omit<QueuedMutation, 'createdAt'> & { createdAt?: number },
  madeAt = Infinity,
): Promise<boolean> {
  return withQueueLock(async () => {
    const queue = await readQueue();
    const write = leftToQueue(queue, mutation, madeAt);
    if (!write) return false;
    const entry: QueuedMutation = {
      ...write,
      createdAt: mutation.createdAt ?? createdAtBeforeChildren(queue, mutation.clientId) ?? Date.now(),
    };
    const idx = queue.findIndex((m) => m.clientId === entry.clientId);
    if (idx >= 0) queue[idx] = mergeWithQueued(withQueuedNoteBases(entry, queue[idx]), queue[idx]);
    else queue.push(entry);
    await writeQueue(queue);
    return true;
  });
}

/** Drop the pending entries that match, on whichever queue this platform uses. Resolves with their clientIds. */
export async function discardQueued(matches: (entry: PendingEntry) => boolean): Promise<string[]> {
  const webQueue = getOfflineQueue();
  if (webQueue) return webQueue.discard(matches);
  return withQueueLock(async () => {
    const queue = await readQueue();
    const dropped = queue.filter(matches);
    if (dropped.length > 0) await writeQueue(queue.filter((q) => !dropped.includes(q)));
    return dropped.map((q) => q.clientId);
  });
}

/** Change or drop pending entries in one step, on whichever queue this platform uses. */
export async function rewriteQueued(update: RewriteEntry): Promise<void> {
  const webQueue = getOfflineQueue();
  if (webQueue) return void (await webQueue.rewrite(update));
  await withQueueLock(async () => {
    const queue = await readQueue();
    const next = queue.map((q) => update(q));
    if (next.some((q, i) => q !== queue[i])) await writeQueue(next.filter((q) => q !== null));
  });
}

/** Pick writes that each name other sets: a later one under the same clientId does not replace an earlier one. */
const MERGED_PICKS = /^(?:bulk|guest-merge|interest-merge)-/;
/** An older app version queued these: each names one set but carries the profile's whole map. Delta writes use `set-note-` and `set-reminder-`. */
const WHOLE_MAP = /^(?:note|reminder)-/;

type WriteTarget = Pick<PendingEntry, 'clientId' | 'url' | 'method' | 'body'>;

/** When the edit behind a queued write was made. `createdAt` is only when it was queued. */
export function madeAtOf(entry: Pick<PendingEntry, 'createdAt' | 'madeAt'>): number {
  return entry.madeAt ?? entry.createdAt;
}

/** True when a newer write leaves nothing of the queued or failed one to send: the same value, or the same profile's map. */
function replacesQueued(write: WriteTarget, queued: WriteTarget): boolean {
  // A create ("POST:") is never replaced: its queued children need its own replay to learn the real id.
  if (write.clientId.startsWith('POST:') || MERGED_PICKS.test(write.clientId)) return false;
  if (queued.clientId === write.clientId) return true;
  const map = WHOLE_MAP.exec(write.clientId)?.[0];
  return map !== undefined && queued.url === write.url && queued.clientId.startsWith(map);
}

/** What is left of a rating or a clear that newer stars replace: its unsent note ('' for a clear), with the new stars. An un-mark leaves the new mark, with its priority reset, in the same way, and an unsent status position stays with the newer status. Null when nothing is left. */
function noteWithNewStars<T extends WriteTarget>(newer: WriteTarget, older: T): T | null {
  const merged = mergeWithQueued(newer, older);
  if (merged === newer) return null;
  const { method, url, body } = merged;
  // A fresh key, because the old one can replay the answer to the old stars.
  return { ...older, method, label: describeMutation(method, url, body), body, idempotencyKey: freshIdempotencyKey(), maybeSent: false };
}

/**
 * What a later drain must still send of a pending entry once `sent` went out, or null when nothing. An older
 * entry held by a 5xx or 429 would otherwise put its value back. A rating note or a status position that the
 * newer write does not carry never reached the server, so that entry stays and takes the newer stars or status.
 * Direct writes and both queues use it.
 */
export function leftAfterSent<T extends PendingEntry>(sent: PendingEntry, queued: T): T | null {
  if (madeAtOf(queued) >= madeAtOf(sent)) return queued;
  if (replacesPatch(sent, queued)) return null;
  return replacesQueued(sent, queued) ? noteWithNewStars(sent, queued) : withoutNewerPicks(queued, sent);
}

/** True when the newer body sets every top-level field that the older one does. */
function setsSameFields(newer: WriteTarget, older: WriteTarget): boolean {
  const fields = Object.keys(newer.body ?? {});
  return Object.keys(older.body ?? {}).every((k) => fields.includes(k));
}

/**
 * True when both are patches of one row (`PUT:<path>:<random id>`, so each one queues) and the newer sets every
 * field of the older. The clientId decides, because picks and expenses share a URL and field names too.
 */
function replacesPatch(newer: WriteTarget, older: WriteTarget): boolean {
  const row = `PUT:${newer.url}`;
  return newer.url === older.url && newer.clientId.startsWith(row) && older.clientId.startsWith(row) && setsSameFields(newer, older);
}

/** True when `queue` holds an edit from `madeAt` or later that `write` must not replace, or be sent after. */
export function hasNewerWrite(queue: readonly PendingEntry[], write: WriteTarget, madeAt: number): boolean {
  return queue.some((q) => madeAtOf(q) >= madeAt && (q.clientId === write.clientId || replacesQueued(q, write) || replacesPatch(q, write)));
}

/**
 * What to queue of a write made at `madeAt`, or null when edits queued since replace all of it. The result
 * stores `madeAt` when it is known to be earlier than now (Infinity: a new edit). An unsent rating note comes
 * back with the queued newer stars, as new as they are, to replace their entry. Both queues use it.
 */
export function leftToQueue<T extends WriteTarget>(queue: readonly PendingEntry[], write: T, madeAt: number): (T & { madeAt?: number }) | null {
  if (madeAt === Infinity) return write;
  const newer = queue.filter((q) => madeAtOf(q) >= madeAt);
  if (hasNewerWrite(newer, write, madeAt)) {
    const same = newer.find((q) => q.clientId === write.clientId);
    const left = same && noteWithNewStars(same, write);
    return left ? { ...left, madeAt: madeAtOf(same) } : null;
  }
  return newer.reduce<(T & { madeAt?: number }) | null>((left, q) => left && withoutNewerPicks(left, q), { ...write, madeAt });
}

/**
 * A newer write was queued or sent: forget the failed ones it replaces, or Try again would put the old
 * value back. A body under the default `METHOD:path` key can be partial (one home base field), so there
 * the newer body must set every field the failed one did (`wholeValue` false). A failed rating note or status
 * position that the newer write does not carry never reached the server, so that row stays and takes the newer
 * stars or status.
 */
export async function forgetReplacedFailure(write: WriteTarget & { method: string; wholeValue: boolean }): Promise<void> {
  if (MERGED_PICKS.test(write.clientId)) return;
  const replaced = useUIStore.getState().failedSync.filter((f) =>
    f.clientId === write.clientId
      ? (write.wholeValue || setsSameFields(write, f)) && !holdsOtherNote(write, f)
      : replacesQueued(write, f) || replacesPatch(write, f),
  );
  for (const f of replaced) {
    const left = noteWithNewStars(write, f);
    if (left) surfaceFailedSync(left);
    else await forgetFailed(f.clientId);
  }
}

/**
 * A pick write was sent: take its sets out of the older failed ones, or Try again would put an old pick back. Not
 * when it is only queued: leftToQueue covers that, and the newer write can still be refused. Direct writes and
 * both queues use it.
 */
export async function forgetSentPicks(sent: PendingEntry): Promise<void> {
  const failed: FailedSyncRecord[] = useUIStore.getState().failedSync;
  // Every row changes in this tick, so a sign-out during the storage writes cannot bring one back.
  await Promise.all(failed.map((f) => {
    const left = (f.madeAt ?? 0) > madeAtOf(sent) ? f : withoutNewerPicks(f, sent);
    if (left === null) return forgetFailed(f.clientId);
    if (left !== f) surfaceFailedSync(left);
    return undefined;
  }));
}

/** A crew status write without its position; any other write comes back as it is. */
function withoutPosition<T extends WriteTarget>(write: T): T {
  if (!CREW_STATUS_URL.test(write.url ?? '') || !(write.body as { position?: unknown } | undefined)?.position) return write;
  const { position: _position, ...body } = write.body as { position: unknown };
  // A fresh key: the old one can replay a cached answer, and a drain that is sending the old version now must not
  // take this one for it, or a refusal would list the old body, with its position, as failed.
  return { ...write, body, idempotencyKey: freshIdempotencyKey(), maybeSent: false };
}

/**
 * The person stopped all sharing: take the position out of every crew status that waits in the queue or the failed
 * list, and keep the status. Never throws. A request that is already on the wire cannot be recalled.
 */
export async function dropWaitingPositions(): Promise<void> {
  try {
    await rewriteQueued(withoutPosition);
  } catch (err) {
    console.warn('offlineQueue: taking positions out of the queue failed', err);
  }
  // After the queue, because a rewrite can move an expired entry to the failed list. Not through surfaceFailedSync,
  // which would put the position back from the row it replaces.
  try {
    useUIStore.setState({ failedSync: useUIStore.getState().failedSync.map((f) => withoutPosition(f)) });
    await withQueueLock(async () => {
      const raw = await Promise.resolve(getStorage().getItem(FAILED_KEY));
      if (!raw) return;
      const list: FailedSyncItem[] = JSON.parse(raw);
      await Promise.resolve(getStorage().setItem(FAILED_KEY, JSON.stringify(list.map((f) => withoutPosition(f)))));
    });
  } catch (err) {
    console.warn('offlineQueue: taking positions out of the failed list failed', err);
  }
}

const DEFAULT_RATE_LIMIT_WAIT_MS = 30_000;

type QueuedVersion = Pick<QueuedMutation, 'clientId' | 'idempotencyKey' | 'createdAt'>;

/**
 * True when both are the same queued version. A newer edit of a resource reuses the clientId, so the
 * clientId alone cannot tell what was sent. Entries from older app versions have no key; createdAt covers them.
 */
export function isSameVersion(a: QueuedVersion, b: QueuedVersion): boolean {
  return a.clientId === b.clientId && a.idempotencyKey === b.idempotencyKey && a.createdAt === b.createdAt;
}

/**
 * Take the version that was sent off the queue. `refused` gets its stored row, which a direct write may have
 * trimmed during the send. It is not called when Try again must not offer the row: a newer edit replaced it or is
 * queued behind it, or it was discarded. It runs before the count drops, because a screen that saw an empty queue
 * and no failure would say that everything was sent.
 */
function removeSent(m: QueuedMutation, refused?: (stored: QueuedMutation) => void): Promise<void> {
  return withQueueLock(async () => {
    const queue = await readQueue();
    const stored = queue.find((q) => isSameVersion(q, m));
    if (!stored) return;
    const kept = queue.filter((q) => !isSameVersion(q, m));
    await writeQueue(kept, () => {
      if (!hasNewerWrite(kept, stored, madeAtOf(stored))) refused?.(stored);
    });
  });
}

/** Merge fields into the version that was sent (no-op if it was removed or replaced meanwhile). */
function patchQueued(m: QueuedMutation, patch: Partial<QueuedMutation>): Promise<void> {
  return withQueueLock(async () => {
    const queue = await readQueue();
    const idx = queue.findIndex((q) => isSameVersion(q, m));
    if (idx >= 0) {
      queue[idx] = { ...queue[idx]!, ...patch };
      await writeQueue(queue);
    }
  });
}

/**
 * Reconciler invoked when a queued POST replays successfully on reconnect. It
 * receives the temp clientId (which was used as the optimistic entity's id) and
 * the authoritative server response, so a store can REPLACE the optimistic
 * placeholder with the real entity instead of leaving a duplicate. Registered
 * by the crewStore and festivalDataStore at module load (so offlineQueue stays decoupled from any
 * store — no import cycle). Only POST replays are reconciled; PUT/PATCH/DELETE
 * are unchanged. Errors in the reconciler are swallowed so they can never break
 * the drain/no-silent-drops contract — the reload-dedup safety net still runs.
 */
type CreateReconciler = (clientId: string, serverResponse: unknown) => void;

const _createReconcilers = new Set<CreateReconciler>();

/** Register a post-replay create reconciler; every one runs per replay. Null clears them all. */
export function registerCreateReconciler(fn: CreateReconciler | null): void {
  if (fn) _createReconcilers.add(fn);
  else _createReconcilers.clear();
}

/**
 * Replay one queued mutation via the matching api verb (delete takes no body).
 * Returns the server response for POST so drainQueue can reconcile the temp
 * optimistic entity; other verbs return undefined (nothing to reconcile).
 */
const BYPASS = { _bypassOfflineQueue: true } as const;

async function replay(m: QueuedMutation): Promise<unknown> {
  // Send the deterministic clientId as the Idempotency-Key so the server dedups
  // a write that gets replayed more than once (e.g. two clients draining the
  // same queue) instead of double-applying it. Server honors this on all
  // non-GET /api/v1 routes (lib/middleware.ts idempotency middleware).
  const opts = { ...BYPASS, headers: { 'Idempotency-Key': m.idempotencyKey ?? m.clientId } };
  switch (m.method) {
    case 'POST':
      return api.post(m.url, m.body, opts);
    case 'PUT':
      await api.put(m.url, m.body, opts);
      return undefined;
    case 'PATCH':
      await api.patch(m.url, m.body, opts);
      return undefined;
    case 'DELETE':
      try {
        await api.delete(m.url, opts);
      } catch (err) {
        if (!isDeleteAlreadyDone(err, m)) throw err;
      }
      return undefined;
  }
}

/** Extract the real server id from a POST replay response (handles envelopes). */
export function extractRealId(serverResponse: unknown): string | null {
  const res = serverResponse as Record<string, unknown> | null | undefined;
  if (typeof res?.id === 'string') return res.id;
  if (res && typeof res === 'object') {
    for (const v of Object.values(res)) {
      if (v && typeof v === 'object' && typeof (v as Record<string, unknown>).id === 'string') {
        return (v as Record<string, unknown>).id as string;
      }
    }
  }
  return null;
}

/** Point a queued child URL at a parent's real id: replaces every occurrence of the temp id. */
export function rewriteChildUrl(url: string, tempId: string, realId: string): string {
  return url.split(tempId).join(realId);
}

/** Replace every occurrence of the temp id in a string, or in any string inside a JSON body. */
export function remapTempId<T>(value: T, tempId: string, realId: string): T {
  if (typeof value === 'string') return rewriteChildUrl(value, tempId, realId) as T;
  if (Array.isArray(value)) return value.map((v) => remapTempId(v, tempId, realId)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, remapTempId(v, tempId, realId)]),
    ) as T;
  }
  return value;
}

/** True when the entry's URL or body mentions any of the given clientIds (a child of an unsent create). */
export function referencesClientId(m: { url?: string; body?: unknown }, ids: ReadonlySet<string>): boolean {
  if (ids.size === 0) return false;
  const haystack = `${m.url ?? ''}${m.body === undefined ? '' : JSON.stringify(m.body)}`;
  for (const id of ids) if (haystack.includes(id)) return true;
  return false;
}

/**
 * Set when `m` references a create the drain just dropped as archived (its temp id never gets a real
 * one, so the child would 404 into failedSync). Returns the festival to count it under, preferring the
 * parent's so parent and child share one notice.
 */
export function archivedChildOf(
  m: { url?: string; body?: unknown },
  archivedParents: ReadonlyMap<string, string | undefined>,
): { festivalId?: string } | null {
  for (const [id, festivalId] of archivedParents) {
    if (referencesClientId(m, new Set([id]))) return { festivalId: festivalId ?? archivedFestivalId(m) };
  }
  return null;
}

let _draining = false;

/**
 * Replay queued mutations oldest-first. Re-entrancy-guarded and bounded to one
 * pass per call (each entry is attempted at most once) so a transient 5xx can
 * never spin the loop — transient failures are simply left in place and retried
 * on the next reconnect-triggered drain.
 *
 *  - success            -> remove from queue
 *  - offline again      -> stop; keep the rest for the next reconnect
 *  - archived festival  -> remove, drop its optimistic row, and show one notice per festival
 *  - permanent 4xx/409  -> remove AND push to uiStore.failedSync (no silent drop)
 *  - edge 5xx / network -> stop; the origin is unreachable, keep the rest, no retry used.
 *                          An edge 5xx counts toward MAX_EDGE_RETRIES, then is surfaced like a failure.
 *  - transient 5xx      -> leave in queue, skip to the next entry
 */
export async function drainQueue(): Promise<DrainResult> {
  if (_draining) return { busy: true, deferredUntil: null };
  if (isOffline()) return { busy: false, deferredUntil: null };
  _draining = true;
  const clearsAtStart = _clears;
  const cleared = () => _clears !== clearsAtStart;
  let deferredUntil: number | null = null;
  const defer = (at: number) => {
    deferredUntil = deferredUntil === null ? at : Math.min(deferredUntil, at);
  };
  try {
    // Entries that stay unsent: creates in the failed list, and those that fail for now in this pass. Their
    // children still carry the temp id, so replaying them now would 404 permanently: hold them for a later
    // drain. Read before the snapshot, so a Try again in between cannot send a child ahead of its create.
    const unsent = await failedCreateIds();
    const snapshot = (await withQueueLock(() => readQueue())).sort((a, b) => a.createdAt - b.createdAt);
    // Again: that read lists a create older than 7 days as failed.
    for (const id of await failedCreateIds()) unsent.add(id);
    const archivedDrops: ArchivedDrop[] = [];
    // Dropped archived creates (clientId -> festival): their children can never sync, so drop them too.
    const archivedParents = new Map<string, string | undefined>();
    // "METHOD url" that answered 429 in this pass -> its notBefore. The server limits each method on a route separately.
    const limitedRoutes = new Map<string, number>();
    for (const queued of snapshot) {
      // Re-read: since the snapshot, a temp-id remap or a newer edit may have rewritten this one, or a dismiss removed it.
      const m = (await withQueueLock(() => readQueue())).find((q) => q.clientId === queued.clientId);
      if (cleared()) break;
      if (!m) continue;
      const archivedChild = archivedChildOf(m, archivedParents);
      if (archivedChild) {
        await removeSent(m);
        await dropOptimisticRows(new Set([m.clientId]));
        archivedParents.set(m.clientId, archivedChild.festivalId);
        archivedDrops.push({ clientId: m.clientId, festivalId: archivedChild.festivalId });
        continue;
      }
      if ((m.notBefore ?? 0) > Date.now()) {
        defer(m.notBefore!);
        unsent.add(m.clientId);
        continue;
      }
      if (referencesClientId(m, unsent)) continue;
      const limitedUntil = limitedRoutes.get(`${m.method} ${m.url}`);
      if (limitedUntil !== undefined) {
        await patchQueued(m, { notBefore: limitedUntil });
        defer(limitedUntil);
        unsent.add(m.clientId);
        continue;
      }
      try {
        const serverResponse = await replay(m);
        await removeSent(m);
        if (cleared()) break;
        await rewriteQueued((q) => leftAfterSent(m, q));
        await forgetSentPicks(m);
        if (m.method === 'POST') {
          for (const reconcile of _createReconcilers) {
            try {
              reconcile(m.clientId, serverResponse);
            } catch (reconErr) {
              // Never let a reconciler error break the drain / no-silent-drops
              // contract — the reload-dedup safety net still clears stale
              // _optimistic entities. Warn so the ghost-entity case is observable
              // instead of fully silent.
              console.warn('offlineQueue: create reconciler failed', reconErr);
            }
          }
          const realId = extractRealId(serverResponse);
          if (realId && realId !== m.clientId) {
            await withQueueLock(async () => {
              const remaining = await readQueue();
              let rewritten = false;
              const patched = remaining.map((q) => {
                // Cheap pre-check: remapTempId only rewrites strings that contain the temp id, which referencesClientId finds.
                if (!referencesClientId(q, new Set([m.clientId]))) return q;
                const url = remapTempId(q.url, m.clientId, realId);
                const body = remapTempId(q.body, m.clientId, realId);
                if (url !== q.url || JSON.stringify(body) !== JSON.stringify(q.body)) {
                  rewritten = true;
                  return { ...q, url, body };
                }
                return q;
              });
              if (rewritten) await writeQueue(patched);
            });
          }
        }
      } catch (err) {
        if (isOffline() || cleared()) break;
        const outcome = classifyReplayFailure(err, m);
        if (outcome === 'rate-limited') {
          // Transient: wait out Retry-After, no retry consumed (7-day age-out still bounds it).
          const waitMs = parseRetryAfterMs((err as { retryAfter?: number | string | null }).retryAfter) ?? DEFAULT_RATE_LIMIT_WAIT_MS;
          // One clock read: the reported deadline must equal the stored notBefore that later passes report.
          const notBefore = Date.now() + waitMs;
          await patchQueued(m, { notBefore });
          defer(notBefore);
          unsent.add(m.clientId);
          limitedRoutes.set(`${m.method} ${m.url}`, notBefore);
        } else if (outcome === 'hold-network' || outcome === 'hold-edge') {
          // Weak signal, not a server verdict (an edge 5xx means the origin is down): keep the
          // entry, retry next drain, and without burning MAX_RETRIES. The attempt may have
          // reached the origin, so remember that for a replayed DELETE's 404.
          // Replays bypass api.ts's offline marking, so flip it here or the next good
          // response never restarts the drain.
          await patchQueued(m, {
            maybeSent: true,
            ...(outcome === 'hold-edge' ? { edgeRetries: (m.edgeRetries ?? 0) + 1 } : {}),
          });
          try {
            useUIStore.getState().setOfflineMode(true);
          } catch {
            /* store not ready */
          }
          break;
        } else if (outcome === 'permanent' && isFestivalArchivedError(err)) {
          // The festival is read-only now, so Retry could never work: drop the write, not failedSync.
          await removeSent(m);
          await dropOptimisticRows(new Set([m.clientId]));
          const festivalId = archivedFestivalId(m, err);
          archivedParents.set(m.clientId, festivalId);
          archivedDrops.push({ clientId: m.clientId, festivalId });
        } else if (outcome === 'permanent') {
          // A definite 4xx means no write was applied under this key, so Retry may mint a fresh one;
          // maybeSent then only stays set for ambiguous outcomes (edge or retry exhaustion).
          const status = (err as { status?: number } | null)?.status;
          const definite = typeof status === 'number' && status >= 400 && status < 500;
          // Try again on a version that is no longer queued would send the old value over the newer one.
          await removeSent(m, (stored) => {
            if (!cleared()) recordFailed(definite ? { ...stored, maybeSent: false } : stored, failedSyncReason(err));
          });
          if (cleared()) break;
          // Children keep the temp id: hold them so Retry of this parent can still remap them.
          unsent.add(m.clientId);
        } else {
          await patchQueued(m, { retries: (m.retries ?? 0) + 1 });
          unsent.add(m.clientId);
        }
      }
    }
    if (!cleared()) await noticeArchivedDrops(archivedDrops);
  } finally {
    _draining = false; // eslint-disable-line require-atomic-updates -- module-level flag, not a real race
  }
  return { busy: false, deferredUntil };
}

/** What a drain pass found, so Sync now can say why nothing left the queue. */
export interface DrainResult {
  /** Another drain was already running, so this call did nothing. */
  busy: boolean;
  /** Epoch ms when the earliest rate-limited entry may be retried, or null when none waits. */
  deferredUntil: number | null;
}

/** Said when the wait ends and changes had waited in the queue. */
export const SYNC_RECOVERED_COPY = 'Back online. All changes synced.';
/** Said when nothing had waited: an edit outside the queue (an organizer's) can still be unsaved, so claim no sync. */
export const BACK_ONLINE_COPY = 'Back online.';

/** The toast for a Sync now tap that left the queue unchanged. One wording for web and mobile. */
export function syncNowCopy(result: DrainResult | null | undefined, now = Date.now()): string {
  if (result?.busy) return 'Already syncing. Hang on.';
  if (result?.deferredUntil != null) {
    const seconds = Math.max(1, Math.ceil((result.deferredUntil - now) / 1000));
    return `The server asked us to wait. Retrying in ${seconds} second${seconds === 1 ? '' : 's'}. Your changes are safe.`;
  }
  return "Still can't reach the server. Your changes are safe. They send on their own when it's back.";
}

/**
 * A new Idempotency-Key for a user-initiated retry. Under the old key the server replays a 4xx other than 429
 * for 5 minutes (even after its cause is fixed) and a small 2xx POST reply to a random key for up to 24 hours
 * (Redis); it never caches 429 or 5xx. A bare UUID: the server ignores keys over
 * 128 characters, and crew-scoped POST clientIds are already ~100.
 */
export function freshIdempotencyKey(): string {
  return randomId();
}

/**
 * Re-enqueue a previously-failed item (the UI's "retry" button) and clear it
 * from failedSync. The next drain (or reconnect) will replay it. A fresh key is
 * minted unless the earlier attempt may have reached the server (maybeSent): then
 * the old key still dedups a duplicate. A definite 4xx clears maybeSent in drain.
 */
export async function retryFailed(item: FailedSyncRecord): Promise<void> {
  const method = String(item.method).toUpperCase() as QueuedMethod;
  // An item that an older app version saved has no time: 0 lets every edit that is queued now win over it.
  const queued = await enqueueMutation({
    clientId: item.clientId,
    idempotencyKey: retryIdempotencyKey(item),
    maybeSent: item.maybeSent,
    url: item.url,
    method,
    body: item.body,
    label: item.label,
  }, item.madeAt ?? 0);
  // Drop the persisted copy so a synced retry does not come back as failed on the
  // next hydrate; a retry that fails again is re-persisted by recordFailed.
  if (queued) await forgetFailed(item.clientId);
  if (!isOffline()) {
    await drainQueue();
  }
}

// Re-export so consumers can detect the permanent-failure shape uniformly.
export { ApiClientError };
