import { useEffect, useCallback, useState } from 'react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import {
  isQueueEntryExpired,
  extractRealId,
  parseRetryAfterMs,
  classifyReplayFailure,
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
import type { DrainResult } from '@festie/shared/services';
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
}

interface UseOfflineQueueReturn {
  queueMutation: (mutation: Omit<QueuedMutation, 'status' | 'retries' | 'createdAt'>) => Promise<string>;
  pendingCount: number;
  processQueue: (
    apiFn: (url: string, opts: { method: string; body?: Record<string, unknown>; idempotencyKey?: string }) => Promise<unknown>,
    socketEmitFn?: (
      event: string,
      data: Record<string, unknown>,
      ack: (response: { ok: boolean; error?: string }) => void,
    ) => void,
    onSent?: (sent: { url: string; method: string }) => void,
  ) => Promise<DrainResult>;
  clearQueue: () => Promise<void>;
}

let _db: IDBDatabase | null = null;
let _processing = false;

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

async function removeMutation(id: number): Promise<void> {
  try {
    const { tx, store } = openTx('readwrite');
    try {
      await idbRequest(store.delete(id));
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch {
    // Ignore
  }
}

/**
 * Remove a mutation from the localStorage fallback queue by clientId.
 * Called on the localStorage path when IDB is unavailable, since entries
 * there have no numeric `id` (autoIncrement is IDB-only).
 */
/** Direct localStorage access to the fallback queue; the shared service owns the key name. Hook reads of an unreadable value go through readQueueRaw, which parks it. */
function readLocalQueue(): QueuedMutation[] {
  return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
}

function writeLocalQueue(queue: QueuedMutation[]): void {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

function removeMutationByClientId(clientId: string): void {
  try {
    const queue: QueuedMutation[] = readLocalQueue();
    const filtered = queue.filter((m) => m.clientId !== clientId);
    writeLocalQueue(filtered);
  } catch (err) {
    console.warn('Offline queue: removeMutationByClientId failed', err);
  }
}

/**
 * Update a mutation in the localStorage fallback queue by clientId.
 * Called on the localStorage path when IDB is unavailable.
 */
function updateMutationByClientId(clientId: string, updates: Partial<QueuedMutation>): void {
  try {
    const queue: QueuedMutation[] = readLocalQueue();
    const idx = queue.findIndex((m) => m.clientId === clientId);
    if (idx >= 0) {
      queue[idx] = { ...queue[idx]!, ...updates };
      writeLocalQueue(queue);
    }
  } catch (err) {
    console.warn('Offline queue: updateMutationByClientId failed', err);
  }
}

async function updateMutation(id: number, updates: Partial<QueuedMutation>): Promise<void> {
  try {
    const { tx, store } = openTx('readwrite');
    try {
      const existing = await idbRequest(store.get(id));
      if (existing) {
        Object.assign(existing, updates);
        await idbRequest(store.put(existing));
      }
    } catch (err) {
      abortTx(tx);
      throw err;
    }
  } catch (err) {
    console.warn('Offline queue: updateMutation failed', err);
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

/**
 * Module-level helper to clear the entire offline queue (IndexedDB + localStorage
 * fallback). Called from main.tsx on auth-state changes so a previous user's
 * queued mutations are never replayed under a different account.
 */
export async function clearOfflineQueue(): Promise<void> {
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
    async (mutation: Omit<QueuedMutation, 'status' | 'retries' | 'createdAt'>): Promise<string> => {
      const clientId = mutation.clientId || generateClientId();

      try {
        await openDB();
        const entry: QueuedMutation = {
          ...mutation,
          clientId,
          status: 'pending',
          retries: 0,
          createdAt: Date.now(),
        };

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
          const existing = await idbRequest<QueuedMutation[]>(store.getAll());
          const match = existing.find((m) => m.clientId === clientId && m.status === 'pending' && m.id != null);
          if (match?.id != null) await idbRequest(store.delete(match.id));
          await idbRequest(store.add(entry));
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
          // Mirror the IDB path's upsert: drop any existing pending entry with
          // the same clientId before pushing, so repeated offline toggles
          // coalesce here too instead of accumulating duplicates.
          const existingIdx = queue.findIndex((m) => m.clientId === clientId && m.status === 'pending');
          if (existingIdx >= 0) queue.splice(existingIdx, 1);
          queue.push({
            ...mutation,
            clientId,
            status: 'pending',
            retries: 0,
            createdAt: Date.now(),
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
              error: "Couldn't save this on your device. Free up space, then make the change again.",
              at: Date.now(),
            });
          } catch {
            /* store unavailable too — best effort */
          }
          return clientId;
        }
      }
    },
    [updatePendingCount],
  );

  const drainQueue = useCallback(
    async (
      apiFn: (url: string, opts: { method: string; body?: Record<string, unknown>; idempotencyKey?: string }) => Promise<unknown>,
      socketEmitFn?: (
        event: string,
        data: Record<string, unknown>,
        ack: (response: { ok: boolean; error?: string }) => void,
      ) => void,
      onSent?: (sent: { url: string; method: string }) => void,
    ): Promise<DrainResult> => {
      if (_processing) return { busy: true, deferredUntil: null };
      _processing = true;
      let deferredUntil: number | null = null;

      try {
        const mutations = await getAll();
        const pending = mutations.filter((m) => m.status === 'pending').sort((a, b) => a.createdAt - b.createdAt);
        // Parent clientId -> real id for creates replayed in this pass. The snapshot
        // above predates the storage rewrite, so its children are patched here too.
        const realIds = new Map<string, string>();
        // Entries left queued after a transient or rate-limited failure. Children that still
        // carry their temp id are held for the next drain: sent now they would 404 permanently.
        const unsent = new Set<string>();
        const archivedDrops: ArchivedDrop[] = [];
        // Dropped archived creates (clientId -> festival): their children can never sync, so drop them too.
        const archivedParents = new Map<string, string | undefined>();

        for (const mutation of pending) {
          const archivedChild = archivedChildOf(mutation, archivedParents);
          if (archivedChild) {
            if (mutation.id) await removeMutation(mutation.id);
            else removeMutationByClientId(mutation.clientId);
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
              });
              // Remove on success — use IDB path if the entry has a numeric id,
              // otherwise fall back to clientId-based localStorage removal so that
              // successfully replayed entries are never re-sent.
              if (mutation.id) {
                await removeMutation(mutation.id);
              } else {
                removeMutationByClientId(mutation.clientId);
              }
              if ((mutation.method || 'POST').toUpperCase() === 'POST') {
                const realId = extractRealId(result);
                if (realId && realId !== mutation.clientId) {
                  realIds.set(mutation.clientId, realId);
                  await rewritePendingUrls(mutation.clientId, realId);
                }
              }
              // Post-send hook: lets the caller refresh lists showing this write as pending.
              // Never let it affect the queue outcome.
              try {
                onSent?.({ url: mutation.url, method: mutation.method || 'POST' });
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

              // Remove on success — same IDB-or-localStorage fallback as above.
              if (mutation.id) {
                await removeMutation(mutation.id);
              } else {
                removeMutationByClientId(mutation.clientId);
              }
            }
          } catch (err: unknown) {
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
              if (mutation.id) await updateMutation(mutation.id, held);
              else updateMutationByClientId(mutation.clientId, held);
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
              if (mutation.id) {
                await removeMutation(mutation.id);
              } else {
                removeMutationByClientId(mutation.clientId);
              }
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
              try {
                surfaceFailedSync({
                  clientId: mutation.clientId,
                  label: mutation.label ?? describeMutation(mutation.method, mutation.url, mutation.body),
                  method: mutation.method ?? 'POST',
                  url: mutation.url ?? '',
                  body: mutation.body,
                  idempotencyKey: mutation.idempotencyKey,
                  maybeSent: definite ? false : mutation.maybeSent,
                  error: failedSyncReason(err),
                  at: Date.now(),
                });
              } catch {
                /* store unavailable (e.g. SSR) — fall through to removal */
              }
              // Remove — IDB by numeric id; localStorage fallback by clientId.
              if (mutation.id) {
                await removeMutation(mutation.id);
              } else {
                removeMutationByClientId(mutation.clientId);
              }
              // Children keep the temp id: hold them so Retry of this parent can still remap them.
              unsent.add(mutation.clientId);
            } else {
              // Temporary failure: retry with backoff — bump retries in whichever
              // backend holds this entry.
              if (mutation.id) {
                await updateMutation(mutation.id, { retries, status: 'pending' });
              } else {
                updateMutationByClientId(mutation.clientId, { retries, status: 'pending' });
              }
              // Wait before next attempt
              await new Promise((r) => setTimeout(r, RETRY_BACKOFF_BASE * Math.pow(2, retries - 1)));
              unsent.add(mutation.clientId);
            }
          }
        }
        await noticeArchivedDrops(archivedDrops, (message) => toast(message, 'warning'));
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
    clearQueue,
  };
}
