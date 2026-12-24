import { useEffect, useCallback, useState } from 'react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import {
  isQueueEntryExpired,
  isSameVersion,
  createdAtBeforeChildren,
  hasNewerWrite,
  leftToQueue,
  leftAfterSent,
  forgetSentPicks,
  madeAtOf,
  signOutCount,
  failedCreateIds,
  extractRealId,
  parseRetryAfterMs,
  classifyReplayFailure,
  isDeleteAlreadyDone,
  rewriteChildUrl,
  referencesClientId,
  archivedChildOf,
  remapTempId,
  hydrateFailedSync,
  surfaceFailedSync,
  failedSyncReason,
  isFestivalArchivedError,
  noticeArchivedDrops,
  EXPIRED_REASON,
  readQueueRaw,
  OFFLINE_QUEUE_KEY,
  OFFLINE_QUEUE_CORRUPT_KEY,
} from '@festie/shared/services';
import type { DrainResult, PendingEntry, RewriteEntry } from '@festie/shared/services';
import { mergeWithQueued } from '@festie/shared/services/ratingQueueMerge';
import { describeMutation } from '@festie/shared/utils';
import { useToast } from '../lib/toastContext';
import { archivedFestivalId, type ArchivedDrop } from '@festie/shared/utils/archivedSyncNotice';

const DB_NAME = 'festie-offline-queue';
const DB_VERSION = 1;
const STORE_NAME = 'mutations';
const RETRY_BACKOFF_BASE = 1000;

interface QueuedMutation {
  id?: number;
  clientId: string;
  idempotencyKey?: string;
  type: 'api' | 'socket';
  url?: string;
  method?: string;
  body?: Record<string, unknown>;
  /** Plain-words name shown in the PendingSyncSheet if this write fails. */
  label?: string;
  event?: string;
  data?: Record<string, unknown>;
  status: 'pending' | 'failed' | 'completed';
  retries: number;
  edgeRetries?: number;
  /** An earlier attempt may have reached the origin (edge 5xx / network loss after send). */
  maybeSent?: boolean;
  createdAt: number;
  /** See PendingEntry. */
  madeAt?: number;
}

/**
 * Never stored: an edit of the same thing that is already queued wins, and this one is not queued, or without the
 * picks the other names. With `startedAt` (when this write was made or first sent) only an edit made since wins;
 * with `onlyIfAbsent` and no `startedAt`, any such edit.
 */
type NewMutation = Omit<QueuedMutation, 'status' | 'retries' | 'createdAt' | 'madeAt'> & { onlyIfAbsent?: boolean; startedAt?: number };

/** A write the server accepted. `created` pairs a replayed create's queued id with the id the server gave it. */
export interface SentWrite {
  url: string;
  method: string;
  created?: { clientId: string; id: string };
}

interface UseOfflineQueueReturn {
  /** Resolves with the clientId, or null when the write was not queued. */
  queueMutation: (mutation: NewMutation) => Promise<string | null>;
  pendingCount: number;
  processQueue: (
    apiFn: (url: string, opts: { method: string; body?: Record<string, unknown>; idempotencyKey?: string }) => Promise<unknown>,
    socketEmitFn?: (
      event: string,
      data: Record<string, unknown>,
      ack: (response: { ok: boolean; error?: string }) => void,
    ) => void,
    onSent?: (sent: SentWrite) => void,
  ) => Promise<DrainResult>;
  discard: (matches: (entry: PendingEntry) => boolean) => Promise<string[]>;
  rewrite: (update: RewriteEntry) => Promise<string[]>;
  clearQueue: () => Promise<void>;
}

let _db: IDBDatabase | null = null;
let _processing = false;
/** Counts wipes, so a drain that was running stops and leaves the next session's queue and lists alone. */
let _wipes = 0;
/** The latest wipe. A drain waits for it, so it cannot read what the account before left. */
let _wiping: Promise<void> = Promise.resolve();

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (_db) return resolve(_db);

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e: IDBVersionChangeEvent) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    req.onsuccess = () => {
      _db = req.result;
      resolve(_db);
    };

    req.onerror = () => reject(req.error);
  });
}

/**
 * Open a transaction and return both the tx and the store so callers can
 * explicitly abort the tx if a request rejects. IDB transactions auto-close
 * when the microtask queue drains, but an unhandled rejection between two
 * awaits can leak the tx until GC. Explicitly aborting makes the contract
 * clear and frees the tx immediately.
 */
function openTx(mode: IDBTransactionMode): { tx: IDBTransaction; store: IDBObjectStore } {
  if (!_db) throw new Error('Database not initialized');
  const tx = _db.transaction(STORE_NAME, mode);
  return { tx, store: tx.objectStore(STORE_NAME) };
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Abort a transaction, surfacing (rather than silently swallowing) any failure.
 * A throwing abort() usually means the tx already committed/aborted or the DB
 * is in a degraded state — worth logging so quota/state bugs are detectable.
 */
function abortTx(tx: IDBTransaction): void {
  try {
    tx.abort();
  } catch (abortErr) {
    console.warn('Transaction abort failed:', abortErr);
  }
}

function generateClientId(): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Surface a stale offline write that is being discarded (older than 7 days) so it
 * is NEVER silently dropped — the "no silent drops" contract. Routes the entry
 * to the PendingSyncSheet via surfaceFailedSync (coalesced by clientId, so the
 * getAll + pruneStaleEntries double-pass is harmless) and logs a warning with
 * the clientId + url for diagnostics. Only pending entries are surfaced;
 * completed/failed ones have already been handled.
 */
function surfaceStaleDrop(entry: QueuedMutation): void {
  if (entry.status !== 'pending') return;
  console.warn('Offline queue: discarding stale mutation (older than 7 days)', {
    clientId: entry.clientId,
    url: entry.url,
    method: entry.method,
    event: entry.event,
    createdAt: entry.createdAt,
  });
  try {
    surfaceFailedSync({
      clientId: entry.clientId,
      label: entry.label ?? describeMutation(entry.method, entry.url, entry.body),
      method: entry.method ?? entry.event ?? 'POST',
      url: entry.url ?? '',
      body: entry.body ?? entry.data,
      idempotencyKey: entry.idempotencyKey,
      maybeSent: entry.maybeSent,
      madeAt: madeAtOf(entry),
      error: EXPIRED_REASON,
      at: Date.now(),
    });
  } catch {
    /* store unavailable (e.g. SSR) — the console.warn above still records it */
  }
}

async function getPendingCount(): Promise<number> {
  try {
    await openDB();
    const { tx, store } = openTx('readonly');
    try {
      const index = store.index('status');
      return await idbRequest(index.count(IDBKeyRange.only('pending')));
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch {
    // Fallback to localStorage
    const queue = (await readQueueRaw()) as QueuedMutation[];
    return queue.filter((m) => m.status === 'pending').length;
  }
}

async function getAll(): Promise<QueuedMutation[]> {
  try {
    await openDB();
    const { tx, store } = openTx('readonly');
    try {
      const all = await idbRequest<QueuedMutation[]>(store.getAll());
      // Filter out stale mutations (older than 7 days), surfacing each dropped
      // pending write so it isn't silently lost.
      return all.filter((m) => {
        if (!isQueueEntryExpired(m.createdAt)) return true;
        surfaceStaleDrop(m);
        return false;
      });
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch {
    const queue = (await readQueueRaw()) as QueuedMutation[];
    return queue.filter((m) => {
      if (!isQueueEntryExpired(m.createdAt)) return true;
      surfaceStaleDrop(m);
      return false;
    });
  }
}

/** The pending row a clientId has now. It differs from the drain's copy once an edit replaced it, or it was discarded. */
async function getPending(clientId: string): Promise<QueuedMutation | undefined> {
  return (await getAll()).find((m) => m.clientId === clientId && m.status === 'pending');
}

/** Direct localStorage access to the fallback queue; the shared service owns the key name. Hook reads of an unreadable value go through readQueueRaw, which parks it. */
function readLocalQueue(): QueuedMutation[] {
  return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
}

function writeLocalQueue(queue: QueuedMutation[]): void {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

/**
 * Remove the version that was sent. Both backends match by version, because a newer edit can hold the
 * same clientId, and a rewrite during the send (rewritePending) also keeps the numeric id.
 */
async function removeSent(sent: QueuedMutation): Promise<void> {
  if (sent.id) return changeSentRow(sent, null);
  try {
    writeLocalQueue(readLocalQueue().filter((m) => !isSameVersion(m, sent)));
  } catch (err) {
    console.warn('Offline queue: removeSent failed', err);
  }
}

/** Update the version that was sent, in whichever backend holds it. No-op once it was removed or replaced. */
async function updateSent(sent: QueuedMutation, updates: Partial<QueuedMutation>): Promise<void> {
  if (sent.id) return changeSentRow(sent, updates);
  try {
    writeLocalQueue(readLocalQueue().map((m) => (isSameVersion(m, sent) ? { ...m, ...updates } : m)));
  } catch (err) {
    console.warn('Offline queue: updateSent failed', err);
  }
}

/** Update the IndexedDB row of the version that was sent, or delete it (null). */
async function changeSentRow(sent: QueuedMutation, updates: Partial<QueuedMutation> | null): Promise<void> {
  try {
    const { tx, store } = openTx('readwrite');
    try {
      const existing = await idbRequest<QueuedMutation | undefined>(store.get(sent.id!));
      if (!existing || !isSameVersion(existing, sent)) return;
      await (updates ? idbRequest(store.put({ ...existing, ...updates })) : idbRequest(store.delete(sent.id!)));
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch (err) {
    console.warn('Offline queue: changing a sent row failed', err);
  }
}

/** Swap a parent's temp id for its real id in a queued write's URL and body. */
function remapChild(m: QueuedMutation, fromId: string, toId: string): QueuedMutation {
  return {
    ...m,
    ...(m.url ? { url: rewriteChildUrl(m.url, fromId, toId) } : {}),
    ...(m.body ? { body: remapTempId(m.body, fromId, toId) } : {}),
  };
}

/**
 * Point queued child writes at a parent's real server id once its create has
 * replayed (e.g. a vote queued against an offline poll's optimistic clientId).
 * One readwrite tx on IDB, aborted on error; localStorage fallback otherwise.
 */
async function rewritePendingUrls(fromId: string, toId: string): Promise<void> {
  try {
    await openDB();
    const { tx, store } = openTx('readwrite');
    try {
      const all = await idbRequest<QueuedMutation[]>(store.getAll());
      for (const m of all) {
        if (m.status === 'pending' && (m.url?.includes(fromId) || JSON.stringify(m.body ?? '').includes(fromId))) {
          await idbRequest(store.put(remapChild(m, fromId, toId)));
        }
      }
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch {
    try {
      const queue: QueuedMutation[] = readLocalQueue();
      const patched = queue.map((m) =>
        m.status === 'pending' ? remapChild(m, fromId, toId) : m,
      );
      writeLocalQueue(patched);
    } catch (err) {
      console.warn('Offline queue: child URL rewrite failed', err);
    }
  }
}

async function pruneStaleEntries(): Promise<void> {
  try {
    await openDB();
    const now = Date.now();

    // Read phase: snapshot existing entries in a readonly tx.
    const readHandle = openTx('readonly');
    let all: QueuedMutation[];
    try {
      all = await idbRequest<QueuedMutation[]>(readHandle.store.getAll());
    } catch (err) {
      abortTx(readHandle.tx);
      throw err;
    }

    // Write phase: delete stale entries in a single readwrite tx so if any
    // delete rejects we can abort and unwind the whole batch.
    const writeHandle = openTx('readwrite');
    try {
      for (const entry of all) {
        if (isQueueEntryExpired(entry.createdAt, now)) {
          // Surface BEFORE deleting so a stale pending write is never silently
          // discarded (coalesces with any getAll surfacing by clientId).
          surfaceStaleDrop(entry);
          await idbRequest(writeHandle.store.delete(entry.id!));
        }
      }
    } catch (err) {
      abortTx(writeHandle.tx);
      throw err;
    }
  } catch {
    const queue = (await readQueueRaw()) as QueuedMutation[];
    const now = Date.now();
    const fresh = queue.filter((m) => {
      if (!isQueueEntryExpired(m.createdAt, now)) return true;
      surfaceStaleDrop(m);
      return false;
    });
    writeLocalQueue(fresh);
  }
}

/** Change or delete pending entries, in one readwrite transaction on IDB. Returns the clientIds it deleted. */
async function rewritePending(update: RewriteEntry): Promise<string[]> {
  const rewrite = (queue: QueuedMutation[]) => queue.map((m) => ({ m, next: m.status === 'pending' ? update(m) : m }));
  try {
    await openDB();
    const { tx, store } = openTx('readwrite');
    try {
      const rows = rewrite(await idbRequest<QueuedMutation[]>(store.getAll()));
      for (const { m, next } of rows) {
        if (next === null) await idbRequest(store.delete(m.id!));
        else if (next !== m) await idbRequest(store.put(next));
      }
      return rows.filter(({ next }) => next === null).map(({ m }) => m.clientId);
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch {
    const rows = rewrite(readLocalQueue());
    writeLocalQueue(rows.flatMap(({ next }) => next ?? []));
    return rows.filter(({ next }) => next === null).map(({ m }) => m.clientId);
  }
}

/**
 * Module-level helper to clear the entire offline queue (IndexedDB + localStorage
 * fallback). Called from main.tsx when another account signs in, so a previous user's
 * queued mutations are never replayed under a different account.
 */
export function clearOfflineQueue(): Promise<void> {
  _wipes += 1;
  _wiping = wipeQueue();
  return _wiping;
}

async function wipeQueue(): Promise<void> {
  try {
    await openDB();
    const { tx, store } = openTx('readwrite');
    try {
      await idbRequest(store.clear());
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  }
  // The parked copy of an unreadable queue holds the previous user's writes too.
  try {
    localStorage.removeItem(OFFLINE_QUEUE_CORRUPT_KEY);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Hook for managing offline mutation queue with IndexedDB persistence
 */
export function useOfflineQueue(): UseOfflineQueueReturn {
  const { toast } = useToast();
  const [pendingCount, setPendingCount] = useState(0);
  const setPendingSync = useUIStore((state) => state.setPendingSync);

  // Initialize on mount
  useEffect(() => {
    // Count after the prune settles, so writes it is about to fail are not shown as pending.
    pruneStaleEntries()
      .catch(console.error)
      .then(() => getPendingCount())
      .then((n) => {
        setPendingCount(n);
        setPendingSync(n);
      })
      .catch(console.error);
    // Failed writes are persisted, so the "couldn't sync" sheet survives a reload.
    hydrateFailedSync().catch(console.error);
  }, [setPendingSync]);

  // Update pending count whenever it changes
  const updatePendingCount = useCallback(async () => {
    const count = await getPendingCount();
    setPendingCount(count);
    setPendingSync(count);
  }, [setPendingSync]);

  const queueMutation = useCallback(
    async ({ onlyIfAbsent, startedAt: madeAt = onlyIfAbsent ? 0 : Infinity, ...mutation }: NewMutation): Promise<string | null> => {
      const clientId = mutation.clientId || generateClientId();

      try {
        await openDB();
        const entry = { ...mutation, clientId, status: 'pending' as const, retries: 0 };

        // Upsert semantics: if a pending entry with the same clientId already
        // exists, replace it. This is what lets the caller use deterministic
        // client IDs like `pick-${profileId}-${setId}` to collapse N offline
        // toggles of the same set into exactly one replayed mutation.
        //
        // The read (find existing), delete (remove the match), and add (insert
        // the new entry) MUST happen in a single readwrite transaction. Doing
        // them in separate transactions opens two failure modes:
        //   1. Duplicate race — two concurrent queueMutation calls with the same
        //      clientId both read a snapshot with no match, then both add,
        //      leaving two pending entries (breaks the coalesce contract).
        //   2. Lost write — if the add fails after the delete committed, the old
        //      entry is gone and the new one never lands, silently dropping the
        //      mutation (violates "no silent drops").
        // A single tx makes the whole upsert atomic: if the add rejects, the tx
        // aborts and the delete is rolled back with it.
        const { tx, store } = openTx('readwrite');
        try {
          const existing = (await idbRequest<QueuedMutation[]>(store.getAll())).filter((m) => m.status === 'pending');
          const write = leftToQueue(existing, entry, madeAt);
          if (!write) return null;
          const match = existing.find((m) => m.clientId === clientId && m.id != null);
          if (match?.id != null) await idbRequest(store.delete(match.id));
          await idbRequest(store.add({ ...mergeWithQueued(write, match), createdAt: createdAtBeforeChildren(existing, clientId) ?? Date.now() }));
        } catch (err) {
          abortTx(tx);
          throw err;
        }
        await updatePendingCount();
        return clientId;
      } catch (err) {
        // Fallback to localStorage
        try {
          const queue = (await readQueueRaw()) as QueuedMutation[];
          const write = leftToQueue(queue.filter((m) => m.status === 'pending'), { ...mutation, clientId }, madeAt);
          if (!write) return null;
          // Mirror the IDB path's upsert: drop any existing pending entry with
          // the same clientId before pushing, so repeated offline toggles
          // coalesce here too instead of accumulating duplicates.
          const existingIdx = queue.findIndex((m) => m.clientId === clientId && m.status === 'pending');
          const replaced = existingIdx >= 0 ? queue.splice(existingIdx, 1)[0] : undefined;
          const pending = queue.filter((m) => m.status === 'pending');
          queue.push({
            ...mergeWithQueued(write, replaced),
            status: 'pending',
            retries: 0,
            createdAt: createdAtBeforeChildren(pending, clientId) ?? Date.now(),
          });
          writeLocalQueue(queue);
          await updatePendingCount();
          return clientId;
        } catch {
          // Both IndexedDB and localStorage are unavailable — the optimistic UI
          // update already happened, so surface the un-queued write to the user
          // (no silent drop) instead of only logging to the console.
          console.error('Failed to queue mutation:', err);
          try {
            surfaceFailedSync({
              clientId,
              label: mutation.label ?? describeMutation(mutation.method, mutation.url, mutation.body),
              method: mutation.method ?? 'POST',
              url: mutation.url ?? '',
              body: mutation.body,
              idempotencyKey: mutation.idempotencyKey,
              maybeSent: mutation.maybeSent,
              madeAt: Math.min(madeAt, Date.now()),
              error: "Couldn't save this on your device. Free up space, then make the change again.",
              at: Date.now(),
            });
          } catch {
            /* store unavailable too — best effort */
          }
          return null;
        }
      }
    },
    [updatePendingCount],
  );

  const rewrite = useCallback(
    async (update: RewriteEntry): Promise<string[]> => {
      const dropped = await rewritePending(update);
      if (dropped.length > 0) await updatePendingCount();
      return dropped;
    },
    [updatePendingCount],
  );

  const discard = useCallback(
    (matches: (entry: PendingEntry) => boolean): Promise<string[]> => rewrite((entry) => (matches(entry) ? null : entry)),
    [rewrite],
  );

  const drainQueue = useCallback(
    async (
      apiFn: (url: string, opts: { method: string; body?: Record<string, unknown>; idempotencyKey?: string }) => Promise<unknown>,
      socketEmitFn?: (
        event: string,
        data: Record<string, unknown>,
        ack: (response: { ok: boolean; error?: string }) => void,
      ) => void,
      onSent?: (sent: SentWrite) => void,
    ): Promise<DrainResult> => {
      if (_processing) return { busy: true, deferredUntil: null };
      _processing = true;
      const wipesAtStart = _wipes;
      const signOutsAtStart = signOutCount();
      // After a sign-out, or once another account signed in, the queue and a refused write are not this session's.
      const wiped = () => _wipes !== wipesAtStart || signOutCount() !== signOutsAtStart;
      // With no user, every write would get a 401. The queue waits until its owner signs back in.
      const signedOut = () => !useAuthStore.getState().user;
      let deferredUntil: number | null = null;

      try {
        await _wiping;
        // Entries that stay unsent: creates in the failed list, and those that fail for now in this pass.
        // Children that still carry their temp id are held for a later drain: sent now they would 404
        // permanently. Read before the queue, so a Try again in between cannot send a child ahead of its create.
        const unsent = await failedCreateIds();
        const mutations = await getAll();
        const pending = mutations.filter((m) => m.status === 'pending').sort((a, b) => a.createdAt - b.createdAt);
        // Parent clientId -> real id for creates replayed in this pass. A child edited after the
        // storage rewrite can still carry the temp id, so it is patched here too.
        const realIds = new Map<string, string>();
        const archivedDrops: ArchivedDrop[] = [];
        // Dropped archived creates (clientId -> festival): their children can never sync, so drop them too.
        const archivedParents = new Map<string, string | undefined>();

        for (const queued of pending) {
          // Re-read: the waits below are long enough for an edit, a dismiss or a sign-out.
          const mutation = await getPending(queued.clientId);
          if (wiped() || signedOut()) break;
          if (!mutation) continue;
          const archivedChild = archivedChildOf(mutation, archivedParents);
          if (archivedChild) {
            await removeSent(mutation);
            archivedParents.set(mutation.clientId, archivedChild.festivalId);
            archivedDrops.push({ clientId: mutation.clientId, festivalId: archivedChild.festivalId });
            continue;
          }
          for (const [fromId, toId] of realIds) {
            const next = remapChild(mutation, fromId, toId);
            mutation.url = next.url;
            mutation.body = next.body;
          }
          if (referencesClientId(mutation, unsent)) continue;
          try {
            if (mutation.type === 'api' && mutation.url) {
              if (!apiFn || typeof apiFn !== 'function') {
                throw new Error('apiFn not provided');
              }
              const result = await apiFn(mutation.url, {
                method: mutation.method || 'POST',
                body: mutation.body,
                // Dedup a replay across tabs: same clientId → server no-ops the
                // duplicate instead of double-writing (e.g. two expense POSTs).
                idempotencyKey: mutation.idempotencyKey ?? mutation.clientId,
              }).catch((err: unknown) => {
                if (!isDeleteAlreadyDone(err, mutation)) throw err;
              });
              if (wiped()) break;
              await removeSent(mutation);
              await rewritePending((q) => leftAfterSent(mutation, q)).catch((dropErr: unknown) =>
                console.warn('Offline queue: dropping a replaced write failed', dropErr),
              );
              await forgetSentPicks(mutation);
              const sent: SentWrite = { url: mutation.url, method: mutation.method || 'POST' };
              if ((mutation.method || 'POST').toUpperCase() === 'POST') {
                const realId = extractRealId(result);
                if (realId && realId !== mutation.clientId) {
                  realIds.set(mutation.clientId, realId);
                  await rewritePendingUrls(mutation.clientId, realId);
                  // A POST inside an existing row (a poll vote) answers with that row: it created nothing.
                  if (!mutation.url.includes(realId)) sent.created = { clientId: mutation.clientId, id: realId };
                }
              }
              // Post-send hook: lets the caller refresh lists showing this write as pending.
              // Never let it affect the queue outcome.
              try {
                onSent?.(sent);
              } catch (hookErr) {
                console.warn('Offline queue: onSent hook failed', hookErr);
              }
            } else if (mutation.type === 'socket' && mutation.event) {
              if (!socketEmitFn || typeof socketEmitFn !== 'function') {
                throw new Error('socketEmitFn not provided');
              }

              await new Promise<void>((resolve, reject) => {
                const timeout = setTimeout(() => reject(new Error('Socket ack timeout')), 10000);
                try {
                  socketEmitFn(
                    mutation.event!,
                    { ...mutation.data, clientId: mutation.clientId },
                    (response: { ok: boolean; error?: string }) => {
                      clearTimeout(timeout);
                      if (response?.ok) resolve();
                      else reject(new Error(response?.error || 'Socket ack failed'));
                    },
                  );
                } catch (err) {
                  clearTimeout(timeout);
                  reject(err);
                }
              });

              await removeSent(mutation);
            }
          } catch (err: unknown) {
            if (wiped()) break;
            // Its 401 ended the session: no verdict on the write, so it stays for its owner.
            if (signedOut() && (err as { status?: number } | null)?.status === 401) break;
            // Dead network: keep the entry untouched (same clientId, so the same
            // Idempotency-Key next time; same retries and createdAt, so MAX_RETRIES
            // and the 7-day prune still apply) and stop. The next good response drains. An edge 5xx
            // means the origin is down, so it counts the same: otherwise a flapping origin
            // would burn MAX_RETRIES.
            const outcome = classifyReplayFailure(err, mutation);
            if (outcome === 'hold-network' || outcome === 'hold-edge') {
              // One entry that always gets an edge 5xx must not block the queue forever:
              // count those attempts and surface the entry once MAX_EDGE_RETRIES is reached.
              // The attempt may have reached the origin: remember it so Retry keeps the same Idempotency-Key.
              const held = {
                maybeSent: true,
                ...(outcome === 'hold-edge' ? { edgeRetries: (mutation.edgeRetries || 0) + 1 } : {}),
              };
              await updateSent(mutation, held);
              try {
                useUIStore.getState().setOfflineMode(true);
              } catch {
                /* store not ready */
              }
              break;
            }
            const status =
              err instanceof Error && 'status' in err ? (err as Error & { status: number }).status : undefined;
            if (outcome === 'rate-limited') {
              // Rate limited: transient. Keep it queued, honour Retry-After (capped),
              // and do not consume a retry; the 7-day prune still bounds it.
              const waitMs = parseRetryAfterMs((err as { retryAfter?: number | string | null }).retryAfter) ?? RETRY_BACKOFF_BASE;
              const waitCapped = Math.min(waitMs, 30_000);
              const retryAt = Date.now() + waitCapped;
              deferredUntil = deferredUntil === null ? retryAt : Math.min(deferredUntil, retryAt);
              await new Promise((r) => setTimeout(r, waitCapped));
              unsent.add(mutation.clientId);
              continue;
            }
            const retries = (mutation.retries || 0) + 1;

            if (outcome === 'permanent' && isFestivalArchivedError(err)) {
              // The festival is read-only now, so Retry could never work: drop the write, not failedSync.
              // The notice below says how many changes were not saved.
              await removeSent(mutation);
              const festivalId = archivedFestivalId(mutation, err);
              archivedParents.set(mutation.clientId, festivalId);
              archivedDrops.push({ clientId: mutation.clientId, festivalId });
            } else if (outcome === 'permanent') {
              // Permanent failure (conflict, other 4xx, or retries exhausted):
              // surface it to the user as a FailedSyncItem BEFORE removing it
              // from IndexedDB, so an offline write is never silently dropped —
              // the "no silent drops" contract. The user can retry or dismiss
              // it from the PendingSyncSheet.
              // A definite 4xx means no write was applied under this key, so Retry may mint a fresh one.
              const definite = typeof status === 'number' && status >= 400 && status < 500;
              // Not when a newer edit replaced this version or is queued behind it: Try again would send the
              // old value over it.
              const queue = (await getAll()).filter((m) => m.status === 'pending');
              if (wiped()) break;
              const others = queue.filter((m) => !isSameVersion(m, mutation));
              const stored = queue.find((m) => isSameVersion(m, mutation));
              // The stored row, because a direct write may have trimmed it during the send. It can still hold a temp id.
              const failed = stored && [...realIds].reduce((m, [fromId, toId]) => remapChild(m, fromId, toId), stored);
              if (failed && !hasNewerWrite(others, failed, madeAtOf(failed))) {
                try {
                  surfaceFailedSync({
                    clientId: failed.clientId,
                    label: failed.label ?? describeMutation(failed.method, failed.url, failed.body),
                    method: failed.method ?? 'POST',
                    url: failed.url ?? '',
                    body: failed.body,
                    idempotencyKey: failed.idempotencyKey,
                    maybeSent: definite ? false : failed.maybeSent,
                    madeAt: madeAtOf(failed),
                    error: failedSyncReason(err),
                    at: Date.now(),
                  });
                } catch {
                  /* store unavailable (e.g. SSR) — fall through to removal */
                }
              }
              await removeSent(mutation);
              // Children keep the temp id: hold them so Retry of this parent can still remap them.
              unsent.add(mutation.clientId);
            } else {
              // Temporary failure: retry with backoff.
              await updateSent(mutation, { retries, status: 'pending' });
              // Wait before next attempt
              await new Promise((r) => setTimeout(r, RETRY_BACKOFF_BASE * Math.pow(2, retries - 1)));
              unsent.add(mutation.clientId);
            }
          }
        }
        if (!wiped()) await noticeArchivedDrops(archivedDrops, (message) => toast(message, 'warning'));
      } catch (err) {
        console.error('Queue processing error:', err);
      } finally {
        _processing = false; // eslint-disable-line require-atomic-updates -- module-level flag, not a real race
        await updatePendingCount();
      }
      return { busy: false, deferredUntil };
    },
    [updatePendingCount, toast],
  );

  // Cross-tab guard: tabs share one IndexedDB, so only the tab holding the lock drains.
  // A tab that loses the race waits, then drains what remains (the holder removes what it sent),
  // so a write this tab queued during the holder's drain is not left for the next trigger.
  // Without Web Locks the per-tab _processing flag is the only guard.
  const processQueue = useCallback<typeof drainQueue>(
    async (...args) => {
      if (typeof navigator === 'undefined' || !navigator.locks) return drainQueue(...args);
      return navigator.locks.request('festie-queue-drain', () => drainQueue(...args));
    },
    [drainQueue],
  );

  const clearQueue = useCallback(async (): Promise<void> => {
    await clearOfflineQueue();
    setPendingCount(0);
    setPendingSync(0);
  }, [setPendingSync]);

  return {
    queueMutation,
    pendingCount,
    processQueue,
    discard,
    rewrite,
    clearQueue,
  };
}
