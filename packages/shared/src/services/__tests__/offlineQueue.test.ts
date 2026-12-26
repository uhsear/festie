import { describe, it, expect, beforeEach, vi } from 'vitest';

// ── Mock the api layer so drain replays hit our stubs, not the network ──────
vi.mock('../api', () => {
  class ApiClientError extends Error {
    status: number;
    isNetworkError?: boolean;
    // Mirrors the real constructor's argument order so the real type checks the call sites.
    constructor(message: string, status: number, _code?: string, _retryAfter?: number | string | null, isNetworkError?: boolean) {
      super(message);
      this.name = 'ApiClientError';
      this.status = status;
      this.isNetworkError = isNetworkError;
    }
  }
  return {
    api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
    ApiClientError,
    randomId: () => 'rand-' + Math.random().toString(36).slice(2),
  };
});

import { api, ApiClientError } from '../api';
import {
  enqueueMutation,
  drainQueue,
  syncNowCopy,
  refreshPendingCount,
  retryFailed,
  rewriteQueued,
  registerCreateReconciler,
  clearQueue,
  dismissFailed,
  dismissAllFailed,
  forgetFailed,
  failedSyncReason,
  retryIdempotencyKey,
  hydrateFailedSync,
  surfaceFailedSync,
  MAX_RETRIES,
  MAX_EDGE_RETRIES,
  MAX_QUEUE_AGE_MS,
  isQueueEntryExpired,
  rewriteChildUrl,
  type QueuedMutation,
} from '../offlineQueue';
import { ApiClientError as RealApiClientError } from '../apiError';
import { useUIStore } from '../../stores/uiStore';
import { useFestivalDataStore } from '../../stores/festivalDataStore';
import { useCrewStore } from '../../stores/crewStore';
import { resetAllStores } from '../../stores/resetStores';
import { getStorage, configureStorage } from '../../platform/storage';

const QUEUE_KEY = 'festie-offline-queue';
const FAILED_KEY = 'festie-offline-failed';

const flush = () => new Promise((r) => setTimeout(r, 0));

function readPersisted(): QueuedMutation[] {
  const raw = getStorage().getItem(QUEUE_KEY) as string | null;
  return raw ? JSON.parse(raw) : [];
}

function seed(queue: QueuedMutation[]): void {
  getStorage().setItem(QUEUE_KEY, JSON.stringify(queue));
}

function makeMutation(over: Partial<QueuedMutation> = {}): QueuedMutation {
  return {
    clientId: 'PUT:/profiles/p1',
    url: '/profiles/p1',
    method: 'PUT',
    body: { picks: { s1: 'must' } },
    createdAt: Date.now(),
    ...over,
  };
}

describe('offlineQueue', () => {
  beforeEach(() => {
    getStorage().removeItem(QUEUE_KEY);
    getStorage().removeItem(FAILED_KEY);
    vi.clearAllMocks();
    useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
  });

  describe('clearQueue', () => {
    it('drops all pending mutations and zeroes the pending count (logout safety)', async () => {
      await enqueueMutation({ clientId: 'a', url: '/crews/c1/expenses', method: 'POST', body: { amount: 10 } });
      await enqueueMutation({ clientId: 'b', url: '/profiles/p1', method: 'PUT', body: { picks: {} } });
      expect(readPersisted()).toHaveLength(2);

      await clearQueue();

      expect(readPersisted()).toEqual([]);
      expect(useUIStore.getState().pendingSync).toBe(0);
    });

    it('also drops the corrupt-queue backup so it cannot outlive logout', async () => {
      getStorage().setItem('festie-offline-queue-corrupt', '{not json');
      await clearQueue();
      expect(getStorage().getItem('festie-offline-queue-corrupt')).toBeNull();
    });
  });

  describe('crew pick Add then Undo while offline', () => {
    it('keeps one queued write per pick key, so Undo replaces the Add', async () => {
      const clientId = 'pick-prof-1-set-9';
      await enqueueMutation({ clientId, url: '/profiles/prof-1', method: 'PUT', body: { picks: { 'set-9': 'must' } } });
      await enqueueMutation({ clientId, url: '/profiles/prof-1', method: 'PUT', body: { picks: { 'set-9': null } } });
      const queued = readPersisted();
      expect(queued).toHaveLength(1);
      expect(queued[0]!.body).toEqual({ picks: { 'set-9': null } });
    });
  });

  describe('corrupt stored queue', () => {
    it.each(['{not json', '{"a":1}'])('keeps %s in a backup key before the next write replaces it', async (raw) => {
      getStorage().setItem(QUEUE_KEY, raw);
      await enqueueMutation({ clientId: 'k', url: '/profiles/p1', method: 'PUT', body: {} });
      expect(getStorage().getItem('festie-offline-queue-corrupt')).toBe(raw);
      expect(readPersisted()).toHaveLength(1);
      getStorage().removeItem('festie-offline-queue-corrupt');
    });
  });

  describe('corrupt stored queue that cannot be parked', () => {
    it('rejects the write instead of overwriting the unread value when the backup copy fails', async () => {
      const raw = '{not json';
      getStorage().setItem(QUEUE_KEY, raw);
      const realSet = getStorage().setItem.bind(getStorage());
      const spy = vi.spyOn(getStorage(), 'setItem').mockImplementation((k: string, v: string) => {
        if (k === 'festie-offline-queue-corrupt') throw new Error('QuotaExceededError');
        return realSet(k, v);
      });
      try {
        await expect(enqueueMutation({ clientId: 'k', url: '/profiles/p1', method: 'PUT', body: {} })).rejects.toThrow('QuotaExceededError');
        expect(getStorage().getItem(QUEUE_KEY)).toBe(raw);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('idempotency on replay', () => {
    it('rewrites a temp id in every URL occurrence and in request bodies after its POST syncs', async () => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/polls', body: {}, createdAt: t }),
        makeMutation({
          clientId: 'next',
          method: 'PUT',
          url: '/polls/tmp1/options/tmp1',
          body: { pollId: 'tmp1', nested: { ids: ['tmp1', 'x'] } },
          createdAt: t + 1,
        }),
      ]);
      vi.mocked(api.post).mockResolvedValue({ id: 'real1' });
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('boom', 500));
      registerCreateReconciler(() => {});
      await drainQueue();
      registerCreateReconciler(null);
      expect(vi.mocked(api.put).mock.calls[0]![0]).toBe('/polls/real1/options/real1');
      const next = readPersisted().find((q) => q.clientId === 'next')!;
      expect(next.url).toBe('/polls/real1/options/real1');
      expect(next.body).toEqual({ pollId: 'real1', nested: { ids: ['real1', 'x'] } });
    });

    it('rewrites a child that names the temp id only deep in its body and leaves unrelated entries untouched', async () => {
      const t = Date.now();
      const unrelated = makeMutation({ clientId: 'other', method: 'PUT', url: '/profiles/p9', body: { note: 'hello', list: [{ a: 1 }] }, createdAt: t + 2 });
      seed([
        makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/polls', body: {}, createdAt: t }),
        makeMutation({ clientId: 'child', method: 'PUT', url: '/polls/p2', body: { a: [{ b: { c: ['x', 'tmp1'] } }], keep: 1 }, createdAt: t + 1 }),
        unrelated,
      ]);
      vi.mocked(api.post).mockResolvedValue({ id: 'real1' });
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('boom', 500));
      registerCreateReconciler(() => {});
      await drainQueue();
      registerCreateReconciler(null);
      const q = readPersisted();
      expect(q.find((e) => e.clientId === 'child')!.body).toEqual({ a: [{ b: { c: ['x', 'real1'] } }], keep: 1 });
      expect(q.find((e) => e.clientId === 'other')).toMatchObject({ url: unrelated.url, body: unrelated.body });
    });

    it('sends the clientId as an Idempotency-Key header so duplicate replays dedup server-side', async () => {
      vi.mocked(api.post).mockResolvedValue({ id: 'srv1' });
      await enqueueMutation({ clientId: 'POST:/crews/c1/expenses:k', url: '/crews/c1/expenses', method: 'POST', body: { amount: 5 } });
      await drainQueue();
      expect(api.post).toHaveBeenCalledWith(
        '/crews/c1/expenses',
        { amount: 5 },
        expect.objectContaining({ headers: { 'Idempotency-Key': 'POST:/crews/c1/expenses:k' } }),
      );
    });
  });

  describe('enqueueMutation', () => {
    it('enqueues all methods and stamps createdAt when absent', async () => {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        await enqueueMutation({ clientId: `${method}:/x`, url: '/crews/c1/polls', method });
      }
      const q = readPersisted();
      expect(q).toHaveLength(4);
      expect(q.every((m) => typeof m.createdAt === 'number')).toBe(true);
      expect(q.map((m) => m.method)).toEqual(['POST', 'PUT', 'PATCH', 'DELETE']);
    });

    it('coalesces by clientId (latest write wins)', async () => {
      await enqueueMutation({ clientId: 'k', url: '/profiles/p1', method: 'PUT', body: { v: 1 } });
      await enqueueMutation({ clientId: 'k', url: '/profiles/p1', method: 'PUT', body: { v: 2 } });
      const q = readPersisted();
      expect(q).toHaveLength(1);
      expect((q[0]!.body as { v: number }).v).toBe(2);
    });

    it('keeps the texts that a queued note was typed over when a newer one takes its place', async () => {
      const note = (text: string, base: string) =>
        enqueueMutation({ clientId: 'set-note-p1-a', url: '/profiles/p1', method: 'PUT', body: { noteDeltas: { a: text }, noteBases: { a: [base] } } });
      await note('one two', 'one');
      await note('one two three', 'one two');
      expect(readPersisted().map((m) => m.body)).toEqual([{ noteDeltas: { a: 'one two three' }, noteBases: { a: ['one', 'one two'] } }]);
      for (let i = 0; i < 30; i++) await note(`t${i + 1}`, `t${i}`);
      const { a: bases } = (readPersisted()[0]!.body as { noteBases: { a: string[] } }).noteBases;
      expect([bases.length, bases[0], bases.at(-1)]).toEqual([20, 'one', 't29']);
    });

    it('keeps a queued rating note when the stars change, and drops it with a delete', async () => {
      const rate = { clientId: 'rate-s1', url: '/ratings/s1' };
      await enqueueMutation({ ...rate, method: 'POST', body: { rating: 4, note: 'best drop' } });
      await enqueueMutation({ ...rate, method: 'POST', body: { rating: 5 }, idempotencyKey: 'key-5', maybeSent: true });
      expect(readPersisted()).toEqual([expect.objectContaining({ body: { rating: 5, note: 'best drop' }, idempotencyKey: 'key-5:note' })]);

      await enqueueMutation({ ...rate, method: 'DELETE' });
      expect(readPersisted()).toEqual([expect.objectContaining({ method: 'DELETE' })]);
      expect(readPersisted()[0]).not.toHaveProperty('body');
    });

    it('publishes the pending count to uiStore', async () => {
      await enqueueMutation({ clientId: 'a', url: '/profiles/p1', method: 'PUT' });
      expect(useUIStore.getState().pendingSync).toBe(1);
    });
  });

  describe('create reconcilers', () => {
    it('runs every registered reconciler for a replayed POST, even when one throws', async () => {
      const crew = vi.fn(() => {
        throw new Error('boom');
      });
      const profile = vi.fn();
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      registerCreateReconciler(crew);
      registerCreateReconciler(profile);
      seed([makeMutation({ clientId: 'POST:/profiles:join-f1', method: 'POST', url: '/profiles', body: {} })]);
      vi.mocked(api.post).mockResolvedValue({ id: 'real' });
      await drainQueue();
      registerCreateReconciler(null);
      expect(crew).toHaveBeenCalledWith('POST:/profiles:join-f1', { id: 'real' });
      expect(profile).toHaveBeenCalledWith('POST:/profiles:join-f1', { id: 'real' });
    });
  });

  describe('drainQueue', () => {
    it('replays oldest-first and removes on success', async () => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'a', method: 'PUT', url: '/profiles/p1', createdAt: t + 1 }),
        makeMutation({ clientId: 'b', method: 'POST', url: '/crews/c1/polls', createdAt: t + 2 }),
        makeMutation({ clientId: 'c', method: 'DELETE', url: '/crews/c1/polls/x', createdAt: t + 3 }),
      ]);
      vi.mocked(api.put).mockResolvedValue(undefined);
      vi.mocked(api.post).mockResolvedValue(undefined);
      vi.mocked(api.delete).mockResolvedValue(undefined);

      await drainQueue();

      expect(api.put).toHaveBeenCalledWith(
        '/profiles/p1',
        expect.anything(),
        expect.objectContaining({ _bypassOfflineQueue: true }),
      );
      expect(api.post).toHaveBeenCalledWith(
        '/crews/c1/polls',
        expect.anything(),
        expect.objectContaining({ _bypassOfflineQueue: true }),
      );
      expect(api.delete).toHaveBeenCalledWith(
        '/crews/c1/polls/x',
        expect.objectContaining({ _bypassOfflineQueue: true }),
      );
      expect(readPersisted()).toHaveLength(0);
      expect(useUIStore.getState().pendingSync).toBe(0);
    });

    it('removes AND records a permanent 4xx failure (no silent drop)', async () => {
      seed([makeMutation({ clientId: 'a', label: 'Update picks' })]);
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('Bad request', 400));

      await drainQueue();

      expect(readPersisted()).toHaveLength(0);
      const failed = useUIStore.getState().failedSync;
      expect(failed).toHaveLength(1);
      expect(failed[0]!.clientId).toBe('a');
      expect(failed[0]!.label).toBe('Update picks');
      expect(failed[0]!.error).toBe('Bad request. Dismiss it and make the change again.');
    });

    it('never shows an empty queue before the refused change is in the failed list', async () => {
      await enqueueMutation({ method: 'POST', url: '/crews/c1/rides/r1/seat', body: undefined, clientId: 'seat' });
      vi.mocked(api.post).mockRejectedValue(new ApiClientError('This ride is full.', 409));
      const seen: string[] = [];
      const stop = useUIStore.subscribe((s) => seen.push(`${s.pendingSync} waiting, ${s.failedSync.length} failed`));
      await drainQueue();
      stop();
      // The banner says "All changes synced" on the first state with nothing waiting and nothing failed.
      expect(seen).not.toContain('0 waiting, 0 failed');
      expect(seen.at(-1)).toBe('0 waiting, 1 failed');
    });

    it('treats a 409 conflict as a permanent failure', async () => {
      seed([makeMutation({ clientId: 'a' })]);
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('Conflict', 409));

      await drainQueue();

      expect(readPersisted()).toHaveLength(0);
      expect(useUIStore.getState().failedSync).toHaveLength(1);
    });

    describe('archived festival', () => {
      const archived = (festivalId?: string) =>
        new RealApiClientError('Archived', 409, 'FESTIVAL_ARCHIVED', undefined, undefined, festivalId ? { festivalId } : undefined);

      beforeEach(() => {
        useUIStore.setState({ toasts: [] });
        useFestivalDataStore.setState({
          festivals: [{ id: 'f1', name: 'Alpha Fest' }] as never,
          archivedFestivals: [{ id: 'f2', name: 'Beta Fest' }] as never,
        });
      });

      it('drops archived 409s without failedSync and shows one notice per festival', async () => {
        const t = Date.now();
        seed([
          makeMutation({ clientId: 'arch-a', createdAt: t + 1, url: '/festivals/f1/x' }),
          makeMutation({ clientId: 'arch-b', createdAt: t + 2, url: '/festivals/f2/x' }),
          makeMutation({ clientId: 'arch-c', createdAt: t + 3, url: '/festivals/f1/y' }),
          makeMutation({ clientId: 'arch-d', createdAt: t + 4, url: '/other', body: {} }),
        ]);
        vi.mocked(api.put).mockRejectedValue(archived());
        vi.mocked(api.put).mockRejectedValueOnce(archived('f1'));

        await drainQueue();

        expect(readPersisted()).toHaveLength(0);
        expect(useUIStore.getState().failedSync).toHaveLength(0);
        expect(useUIStore.getState().toasts.map((x) => [x.message, x.kind])).toEqual([
          ['Alpha Fest is archived. 2 changes made offline were not saved.', 'warning'],
          ['Beta Fest is archived. 1 change made offline was not saved.', 'warning'],
          ['This festival is archived. 1 change made offline was not saved.', 'warning'],
        ]);
      });

      it('drops the children of an archived create in the same pass and counts them in one notice', async () => {
        const t = Date.now();
        seed([
          makeMutation({ clientId: 'tmp1', method: 'POST', url: '/festivals/f1/polls', body: {}, createdAt: t + 1 }),
          makeMutation({ clientId: 'kid', method: 'PUT', url: '/polls/tmp1/options', body: {}, createdAt: t + 2 }),
        ]);
        vi.mocked(api.post).mockRejectedValue(archived('f1'));

        await drainQueue();

        expect(api.put).not.toHaveBeenCalled();
        expect(readPersisted()).toHaveLength(0);
        expect(useUIStore.getState().failedSync).toHaveLength(0);
        expect(useUIStore.getState().toasts.map((x) => [x.message, x.kind])).toEqual([
          ['Alpha Fest is archived. 2 changes made offline were not saved.', 'warning'],
        ]);
      });

      it('keeps a non-archived 409 in failedSync with no notice', async () => {
        seed([makeMutation({ clientId: 'a' })]);
        vi.mocked(api.put).mockRejectedValue(new RealApiClientError('Conflict', 409));

        await drainQueue();

        expect(useUIStore.getState().failedSync).toHaveLength(1);
        expect(useUIStore.getState().toasts).toHaveLength(0);
      });
    });

    it('keeps the queue intact when we go offline mid-drain', async () => {
      const t = Date.now();
      seed([makeMutation({ clientId: 'a', createdAt: t + 1 }), makeMutation({ clientId: 'b', createdAt: t + 2 })]);
      vi.mocked(api.put).mockImplementation(async () => {
        // Simulate dropping signal: the very first replay fails offline.
        useUIStore.setState({ offlineMode: true });
        throw new ApiClientError('Network request failed', 0, undefined, undefined, true);
      });

      await drainQueue();

      // Nothing removed, nothing surfaced as failed.
      expect(readPersisted()).toHaveLength(2);
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });

    it('leaves a transient 5xx queued for the next reconnect', async () => {
      seed([makeMutation({ clientId: 'a' })]);
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('Server error', 500));

      await drainQueue();

      expect(readPersisted()).toHaveLength(1); // still queued
      expect(useUIStore.getState().failedSync).toHaveLength(0); // not a permanent fail
    });

    it('stops the drain on an edge 5xx and keeps every entry, consuming no retry (origin down)', async () => {
      seed([makeMutation({ clientId: 'a', createdAt: Date.now() - 1_000 }), makeMutation({ clientId: 'b' })]);
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('Bad gateway', 502));

      await drainQueue();

      expect(api.put).toHaveBeenCalledTimes(1); // the outage stops the pass at the first entry
      const queued = readPersisted();
      expect(queued.map((q) => q.clientId).sort()).toEqual(['a', 'b']);
      expect(queued.every((q) => (q.retries ?? 0) === 0)).toBe(true);
      expect(useUIStore.getState().failedSync).toHaveLength(0);
      // Replays bypass api.ts, so the drain must flip offline itself for the next good response to restart it.
      expect(useUIStore.getState().offlineMode).toBe(true);
    });

    it('surfaces a first-attempt DELETE 404 as failed (could be "not a member", not a finished delete)', async () => {
      seed([makeMutation({ clientId: 'd', method: 'DELETE', url: '/crews/c1/polls/x', body: undefined })]);
      vi.mocked(api.delete).mockRejectedValue(new ApiClientError('Not found', 404));

      await drainQueue();

      expect(readPersisted()).toHaveLength(0);
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['d']);
    });

    it('treats a DELETE 404 after an earlier ambiguous attempt as done', async () => {
      seed([makeMutation({ clientId: 'd', method: 'DELETE', url: '/crews/c1/polls/x', body: undefined })]);
      vi.mocked(api.delete).mockRejectedValueOnce(new ApiClientError('Bad gateway', 502));
      await drainQueue();
      expect(readPersisted()[0]!.maybeSent).toBe(true);

      useUIStore.setState({ offlineMode: false });
      vi.mocked(api.delete).mockRejectedValue(new ApiClientError('Not found', 404));
      await drainQueue();

      expect(readPersisted()).toHaveLength(0);
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });

    it('retries an edge-5xx entry up to MAX_EDGE_RETRIES, then surfaces it and drains later entries', async () => {
      const t = Date.now();
      seed([makeMutation({ clientId: 'bad', createdAt: t - 2_000 }), makeMutation({ clientId: 'ok', url: '/profiles/p2', createdAt: t - 1_000 })]);
      vi.mocked(api.put).mockImplementation(async (url: string) => {
        if (url === '/profiles/p1') throw new ApiClientError('Bad gateway', 502);
        return undefined as never;
      });

      for (let i = 0; i < MAX_EDGE_RETRIES - 1; i++) {
        useUIStore.setState({ offlineMode: false });
        await drainQueue();
        expect(readPersisted().map((q) => q.clientId)).toEqual(['bad', 'ok']);
      }
      expect(readPersisted()[0]!.edgeRetries).toBe(MAX_EDGE_RETRIES - 1);

      useUIStore.setState({ offlineMode: false });
      await drainQueue();

      expect(readPersisted()).toHaveLength(0);
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['bad']);
    });

    it('still surfaces a 404 on a replayed PUT as failed', async () => {
      seed([makeMutation({ clientId: 'p' })]);
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('Not found', 404));

      await drainQueue();

      expect(readPersisted()).toHaveLength(0);
      expect(useUIStore.getState().failedSync).toHaveLength(1);
    });

    it('keeps a 429 queued, skips it until Retry-After passes, and never consumes a retry', async () => {
      seed([makeMutation({ clientId: 'a' })]);
      vi.mocked(api.put).mockRejectedValue(Object.assign(new ApiClientError('Slow down', 429), { retryAfter: '60' }));

      await drainQueue();

      const [entry] = readPersisted();
      expect(entry!.retries ?? 0).toBe(0);
      expect(entry!.notBefore).toBeGreaterThan(Date.now() + 50_000);
      expect(useUIStore.getState().failedSync).toHaveLength(0);

      vi.mocked(api.put).mockClear();
      await drainQueue();
      expect(api.put).not.toHaveBeenCalled(); // still backing off
    });

    it('holds later writes to a method and URL that answered 429, and still sends the others', async () => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'a', createdAt: t }),
        makeMutation({ clientId: 'b', createdAt: t + 1 }),
        makeMutation({ clientId: 'other-url', url: '/profiles/p2', createdAt: t + 2 }),
        makeMutation({ clientId: 'other-method', method: 'DELETE', createdAt: t + 3 }),
      ]);
      vi.mocked(api.put).mockResolvedValue(undefined);
      vi.mocked(api.put).mockRejectedValueOnce(Object.assign(new ApiClientError('Slow down', 429), { retryAfter: '60' }));

      const result = await drainQueue();

      expect(vi.mocked(api.put).mock.calls.map(([url]) => url)).toEqual(['/profiles/p1', '/profiles/p2']);
      expect(api.delete).toHaveBeenCalledTimes(1);
      const left = readPersisted();
      expect(left.map((q) => q.clientId)).toEqual(['a', 'b']);
      expect(left.map((q) => q.notBefore)).toEqual([result.deferredUntil, result.deferredUntil]);
      expect(left.map((q) => q.retries ?? 0)).toEqual([0, 0]);
    });

    it('reports a rate-limited entry as deferred and a concurrent call as busy', async () => {
      seed([makeMutation({ clientId: 'a' })]);
      vi.mocked(api.put).mockRejectedValue(Object.assign(new ApiClientError('Slow down', 429), { retryAfter: '60' }));
      // Every clock read moves 1 ms, so a deadline recomputed from Date.now() cannot match the stored one.
      let tick = Date.now();
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => ++tick);
      const first = drainQueue();
      const concurrent = await drainQueue();
      expect(concurrent).toEqual({ busy: true, deferredUntil: null });
      const result = await first;
      expect(result.busy).toBe(false);
      expect(result.deferredUntil).toBeGreaterThan(Date.now() + 50_000);
      // Entry still waits out its window: the next pass defers it again without sending.
      expect(readPersisted()[0]!.notBefore).toBe(result.deferredUntil);
      expect((await drainQueue()).deferredUntil).toBe(result.deferredUntil);
      expect(syncNowCopy(concurrent)).toBe('Already syncing. Hang on.');
      expect(syncNowCopy({ busy: false, deferredUntil: Date.now() + 30_000 })).toMatch(/Retrying in 30 seconds\. Your changes are safe\./);
      expect(syncNowCopy({ busy: false, deferredUntil: null })).toMatch(/Still can't reach the server/);
      clock.mockRestore();
    });

    it('holds a child of a create that failed transiently, then replays it against the real id', async () => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/packing', body: {}, createdAt: t }),
        makeMutation({ clientId: 'kid', method: 'PUT', url: '/crews/c1/packing/tmp1', body: { claimed: true }, createdAt: t + 1 }),
      ]);
      vi.mocked(api.post).mockRejectedValueOnce(new ApiClientError('boom', 500));
      vi.mocked(api.put).mockResolvedValue({});

      await drainQueue();

      expect(api.put).not.toHaveBeenCalled();
      expect(useUIStore.getState().failedSync).toHaveLength(0);
      expect(readPersisted().map((q) => q.clientId)).toEqual(['tmp1', 'kid']);

      vi.mocked(api.post).mockResolvedValue({ id: 'real1' });
      await drainQueue();

      expect(vi.mocked(api.put).mock.calls[0]![0]).toBe('/crews/c1/packing/real1');
      expect(readPersisted()).toHaveLength(0);
    });

    it.each([
      ['429', () => new ApiClientError('Slow down', 429), {}],
      ['a notBefore window', null, { notBefore: Date.now() + 60_000 }],
    ])('holds a child of a create that is unsent because of %s', async (_n, mkErr, extra) => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/packing', body: {}, createdAt: t, ...extra }),
        makeMutation({ clientId: 'kid', method: 'PUT', url: '/crews/c1/packing/tmp1', body: {}, createdAt: t + 1 }),
      ]);
      if (mkErr) vi.mocked(api.post).mockRejectedValueOnce(mkErr());

      await drainQueue();

      expect(api.put).not.toHaveBeenCalled();
      expect(readPersisted().map((q) => q.clientId)).toEqual(['tmp1', 'kid']);
    });

    it('holds a child of a create that failed permanently, so Retry of the parent still remaps it', async () => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/packing', body: {}, createdAt: t }),
        makeMutation({ clientId: 'kid', method: 'PUT', url: '/crews/c1/packing/tmp1', body: {}, createdAt: t + 1 }),
      ]);
      vi.mocked(api.post).mockRejectedValueOnce(new ApiClientError('bad', 400));
      vi.mocked(api.put).mockResolvedValue({});

      await drainQueue();

      expect(api.put).not.toHaveBeenCalled();
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['tmp1']);
      expect(readPersisted().map((q) => q.clientId)).toEqual(['kid']);

      vi.mocked(api.post).mockResolvedValue({ id: 'real1' });
      await retryFailed(useUIStore.getState().failedSync[0]!);

      expect(vi.mocked(api.put).mock.calls[0]![0]).toBe('/crews/c1/packing/real1');
      expect(readPersisted()).toHaveLength(0);
    });

    it('network timeouts never consume MAX_RETRIES and never surface as failed', async () => {
      seed([makeMutation({ clientId: 'a' })]);
      vi.mocked(api.put).mockRejectedValue(new ApiClientError('Request timed out', 0, undefined, undefined, true));

      for (let i = 0; i < MAX_RETRIES + 2; i++) await drainQueue();

      expect(readPersisted()).toHaveLength(1);
      expect(readPersisted()[0]!.retries ?? 0).toBe(0);
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });

    it('does nothing while offline', async () => {
      useUIStore.setState({ offlineMode: true });
      seed([makeMutation({ clientId: 'a' })]);

      await drainQueue();

      expect(api.put).not.toHaveBeenCalled();
      expect(readPersisted()).toHaveLength(1);
    });
  });

  /** Make the next PUT wait, so a test can act while that replay is in flight. */
  function holdNextPut() {
    let settle!: { resolve: (v?: unknown) => void; reject: (e: unknown) => void };
    vi.mocked(api.put).mockImplementationOnce(() => new Promise<never>((resolve, reject) => (settle = { resolve: resolve as never, reject })));
    return {
      sent: () => vi.waitFor(() => expect(settle).toBeDefined()),
      resolve: (v?: unknown) => settle.resolve(v),
      reject: (e: unknown) => settle.reject(e),
    };
  }

  describe('an edit queued while the older version is replaying', () => {
    const status = (v: string) => ({ clientId: 'status-me', idempotencyKey: `key-${v}`, url: '/crews/c1/status', method: 'PUT' as const, body: { v } });

    it.each([
      ['succeeds', null],
      ['fails for good', new ApiClientError('Conflict', 409)],
      ['is refused as archived', new RealApiClientError('Archived', 409, 'FESTIVAL_ARCHIVED')],
      ['fails for now', new ApiClientError('Server error', 500)],
      ['is rate limited', new ApiClientError('Slow down', 429)],
    ])('stays queued untouched when the older one %s', async (_n, failure) => {
      await enqueueMutation(status('old'));
      const put = holdNextPut();
      const drain = drainQueue();
      await put.sent();
      await enqueueMutation(status('new'));
      const newer = readPersisted();
      if (failure) put.reject(failure);
      else put.resolve();
      await drain;

      expect(readPersisted()).toEqual(newer);
      expect(newer[0]!.body).toEqual({ v: 'new' });
      // Try again on the old version would overwrite the newer edit, so it is not listed.
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });

    it('is not undone by Try again on an older note, when the newer note carries the whole map', async () => {
      const t = Date.now();
      const note = (set: string, createdAt: number) => makeMutation({ clientId: `note-p1-${set}`, body: { notes: { [set]: 'x' } }, createdAt });
      seed([note('a', t), note('b', t + 1)]);
      vi.mocked(api.put).mockRejectedValueOnce(new ApiClientError('bad', 400)).mockRejectedValueOnce(new ApiClientError('bad', 400));
      await drainQueue();
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['note-p1-b']);
    });

    it('lists a refused patch only when no newer queued patch sets all of its fields', async () => {
      const t = Date.now();
      const url = '/crews/c1/packing/i1';
      const patch = (id: string, body: object, createdAt: number) => makeMutation({ clientId: `PUT:${url}:${id}`, url, body, createdAt });
      seed([patch('a', { label: 'old' }, t), patch('b', { claimed: true }, t + 1), patch('c', { label: 'new' }, t + 2)]);
      vi.mocked(api.put)
        .mockRejectedValueOnce(new ApiClientError('Conflict', 409))
        .mockRejectedValueOnce(new ApiClientError('Conflict', 409))
        .mockResolvedValue(undefined);
      await drainQueue();
      expect(useUIStore.getState().failedSync.map((f) => f.body)).toEqual([{ claimed: true }]);
    });

    it.each([
      ['a 400', 400, 0],
      ['its last 5xx', 500, MAX_RETRIES - 1],
    ])('lists a bulk pick refused with %s without the set that a direct write took out meanwhile', async (_n, code, retries) => {
      seed([makeMutation({ clientId: 'bulk-p1-1', body: { pickDeltas: { s1: 'must', s2: 'must' } }, retries })]);
      const put = holdNextPut();
      const drain = drainQueue();
      await put.sent();
      await rewriteQueued((q) => ({ ...q, body: { pickDeltas: { s2: 'must' } } }));
      put.reject(new ApiClientError('nope', code));
      await drain;
      expect(readPersisted()).toEqual([]);
      expect(useUIStore.getState().failedSync.map((f) => f.body)).toEqual([{ pickDeltas: { s2: 'must' } }]);
    });

    it('drops an older note held by a 500 once a newer one, which carries the whole map, is sent', async () => {
      const failure = new ApiClientError('Server error', 500);
      const t = Date.now();
      const entry = (clientId: string, createdAt: number) => makeMutation({ clientId, body: { v: clientId }, createdAt });
      seed([entry('note-p1-a', t), entry('reminder-p1-a', t + 1), entry('note-p1-b', t + 2), entry('note-p1-c', t + 3)]);
      // The older note, the reminder and the newest note are held; only the note between them is sent.
      vi.mocked(api.put).mockImplementation(async (_url: string, body: unknown) => {
        if ((body as { v: string }).v !== 'note-p1-b') throw failure;
        return undefined as never;
      });
      await drainQueue();
      expect(readPersisted().map((q) => q.clientId)).toEqual(['reminder-p1-a', 'note-p1-c']);
      expect(useUIStore.getState().pendingSync).toBe(2);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });

    it('drops an older note that an earlier 429 still holds once a newer one, which carries the whole map, is sent', async () => {
      const t = Date.now();
      seed([
        makeMutation({ clientId: 'note-p1-a', createdAt: t, notBefore: t + 60_000 }),
        makeMutation({ clientId: 'reminder-p1-a', createdAt: t + 1, notBefore: t + 60_000 }),
        makeMutation({ clientId: 'note-p1-b', createdAt: t + 2 }),
        makeMutation({ clientId: 'note-p1-c', createdAt: t + 3, notBefore: t + 60_000 }),
      ]);
      vi.mocked(api.put).mockResolvedValue(undefined);
      await drainQueue();
      expect(readPersisted().map((q) => q.clientId)).toEqual(['reminder-p1-a', 'note-p1-c']);
      expect(useUIStore.getState().pendingSync).toBe(2);
      expect(useUIStore.getState().failedSync).toEqual([]);
    });
  });

  describe('the queue is cleared or an entry dismissed during a drain', () => {
    it.each([
      ['a 409', () => Promise.reject(new ApiClientError('Conflict', 409))],
      ['a success', () => Promise.resolve({ id: 'real1' })],
    ])('records and reconciles nothing when the sign-out lands while %s is being written to storage', async (_n, answer) => {
      const original = getStorage();
      let signOut = false;
      configureStorage({
        getItem: (k) => original.getItem(k),
        setItem: (k, v) => {
          if (signOut && k === QUEUE_KEY) {
            signOut = false;
            resetAllStores();
          }
          return original.setItem(k, v);
        },
        removeItem: (k) => original.removeItem(k),
      });
      const reconcile = vi.fn();
      registerCreateReconciler(reconcile);
      try {
        seed([makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/polls' })]);
        vi.mocked(api.post).mockImplementationOnce(() => {
          signOut = true;
          return answer() as never;
        });
        await drainQueue();
        await flush();
        expect(signOut).toBe(false);
        expect(reconcile).not.toHaveBeenCalled();
        expect(useUIStore.getState().failedSync).toEqual([]);
        expect(getStorage().getItem(FAILED_KEY)).toBeNull();
      } finally {
        registerCreateReconciler(null);
        configureStorage(original);
      }
    });

    it('keeps no copy of a failure that was still being saved at sign-out', async () => {
      surfaceFailedSync({ clientId: 'a', label: 'x', method: 'PUT', url: '/profiles/p1', body: { notes: {} }, error: 'x', at: 1 });
      resetAllStores();
      await flush();
      expect(getStorage().getItem(FAILED_KEY)).toBeNull();
    });

    async function drainTwoAndHoldTheFirst() {
      const t = Date.now();
      seed([makeMutation({ clientId: 'a', createdAt: t }), makeMutation({ clientId: 'b', url: '/profiles/p2', createdAt: t + 1 })]);
      const put = holdNextPut();
      const drain = drainQueue();
      await put.sent();
      return { put, drain };
    }

    it('sends nothing more and records no failure after a sign-out', async () => {
      const { put, drain } = await drainTwoAndHoldTheFirst();
      await clearQueue();
      put.reject(new ApiClientError('Authentication required', 401));
      await drain;
      await flush();

      expect(api.put).toHaveBeenCalledTimes(1);
      expect(useUIStore.getState().failedSync).toEqual([]);
      expect(getStorage().getItem(FAILED_KEY)).toBeNull();
    });

    it('does not reconcile a create that succeeds after a sign-out', async () => {
      seed([makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/polls' })]);
      vi.mocked(api.post).mockImplementationOnce(async () => {
        await clearQueue();
        return { id: 'real1' };
      });
      const reconcile = vi.fn();
      registerCreateReconciler(reconcile);
      await drainQueue();
      registerCreateReconciler(null);
      expect(reconcile).not.toHaveBeenCalled();
    });

    it('skips an entry that left the queue before its turn', async () => {
      const { put, drain } = await drainTwoAndHoldTheFirst();
      seed(readPersisted().filter((q) => q.clientId !== 'b'));
      put.resolve();
      await drain;
      expect(api.put).toHaveBeenCalledTimes(1);
    });
  });

  describe('children of a create in the failed list', () => {
    const parent = () => makeMutation({ clientId: 'tmp1', method: 'POST', url: '/crews/c1/packing', body: {} });
    const kid = () => makeMutation({ clientId: 'kid', method: 'PUT', url: '/crews/c1/packing/tmp1', body: { claimed: true }, createdAt: Date.now() + 1 });
    const failedParent = { clientId: 'tmp1', label: 'Add item', method: 'POST', url: '/crews/c1/packing', body: {}, error: 'x', at: 1 };

    it('stay held on every later drain, so Try again of the create still reaches them', async () => {
      seed([parent(), kid()]);
      vi.mocked(api.post).mockRejectedValueOnce(new ApiClientError('bad', 400));
      vi.mocked(api.put).mockResolvedValue({});
      await drainQueue();
      await drainQueue();
      expect(api.put).not.toHaveBeenCalled();
      expect(readPersisted().map((q) => q.clientId)).toEqual(['kid']);

      vi.mocked(api.post).mockResolvedValue({ id: 'real1' });
      await retryFailed(useUIStore.getState().failedSync[0]!);
      expect(vi.mocked(api.put).mock.calls.map((c) => c[0])).toEqual(['/crews/c1/packing/real1']);
      expect(readPersisted()).toEqual([]);
    });

    it('are held when this drain is what lists the 7-day-old create as failed', async () => {
      seed([
        makeMutation({ clientId: 'tmp-poll-1', method: 'POST', url: '/crews/c1/polls', createdAt: Date.now() - 8 * 24 * 60 * 60 * 1000 }),
        makeMutation({ clientId: 'vote-1', url: '/crews/c1/polls/tmp-poll-1/vote' }),
      ]);

      await drainQueue();

      expect(api.put).not.toHaveBeenCalled();
      expect(readPersisted().map((q) => q.clientId)).toEqual(['vote-1']);
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['tmp-poll-1']);
    });

    it('are held on a cold start, before the failed list is hydrated', async () => {
      getStorage().setItem(FAILED_KEY, JSON.stringify([failedParent]));
      seed([kid()]);
      await drainQueue();
      expect(api.put).not.toHaveBeenCalled();
      expect(readPersisted()).toHaveLength(1);
    });

    it.each([
      ['dismissFailed', () => dismissFailed('tmp1')],
      ['dismissAllFailed', () => dismissAllFailed()],
    ])('are dropped with their optimistic rows by %s', async (_n, dismiss) => {
      const kidCreate = makeMutation({ clientId: 'kid-create', method: 'POST', url: '/crews/c1/packing/tmp1/notes', body: {} });
      seed([kid(), kidCreate, makeMutation({ clientId: 'other' })]);
      useCrewStore.setState({ packingItems: [{ id: 'tmp1', _optimistic: true }, { id: 'kid-create', _optimistic: true }, { id: 'real', _optimistic: true }] as never });
      surfaceFailedSync(failedParent);
      await dismiss();
      expect(readPersisted().map((q) => q.clientId)).toEqual(['other']);
      expect(useUIStore.getState().pendingSync).toBe(1);
      expect(useCrewStore.getState().packingItems.map((p) => p.id)).toEqual(['real']);
      useCrewStore.setState({ packingItems: [] });
    });
  });

  describe('7-day prune', () => {
    it('keeps day-old entries and drops those older than 7 days on read and updates the count', async () => {
      const old = Date.now() - 8 * 24 * 60 * 60 * 1000;
      seed([
        makeMutation({ clientId: 'stale', createdAt: old }),
        makeMutation({ clientId: 'two-days', createdAt: Date.now() - 2 * 24 * 60 * 60 * 1000 }),
        makeMutation({ clientId: 'fresh', createdAt: Date.now() }),
      ]);

      await refreshPendingCount();

      const q = readPersisted();
      expect(q.map((m) => m.clientId)).toEqual(['two-days', 'fresh']);
      expect(useUIStore.getState().pendingSync).toBe(2);
    });
  });

  // Finding #13: readQueue's internal stale-prune writeQueue must run under the
  // queue lock, or it clobbers a concurrent enqueue that commits between the
  // snapshot read and the prune-write. Needs a pausable ASYNC adapter (mimics
  // AsyncStorage) — sync localStorage can't deterministically lose the write
  // because enqueue's extra awaits always land its write last.
  describe('mutex / lost-write race', () => {
    function pausable(initial: Record<string, string>) {
      const data = new Map(Object.entries(initial));
      let release: (() => void) | null = null;
      let pauseQueueSet = false;
      const adapter = {
        getItem: (k: string) => Promise.resolve(data.get(k) ?? null),
        setItem: (k: string, v: string) => {
          if (pauseQueueSet && k === QUEUE_KEY) {
            pauseQueueSet = false;
            return new Promise<void>((res) => {
              release = () => {
                data.set(k, v);
                res();
              };
            });
          }
          data.set(k, v);
          return Promise.resolve();
        },
        removeItem: (k: string) => {
          data.delete(k);
          return Promise.resolve();
        },
      };
      return {
        adapter,
        pauseNextQueueSet() {
          pauseQueueSet = true;
        },
        releasePausedSet() {
          release?.();
          release = null;
        },
        peek(k: string) {
          return data.get(k);
        },
      };
    }

    const tick = () => new Promise((r) => setTimeout(r, 0));

    it('unlocked prune-write must not clobber a concurrent enqueue', async () => {
      const original = getStorage();
      const s = pausable({
        [QUEUE_KEY]: JSON.stringify([
          { clientId: 'stale', url: '/x', method: 'PUT', body: {}, createdAt: Date.now() - 25 * 3600 * 1000 },
        ]),
      });
      configureStorage(s.adapter);
      useUIStore.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
      try {
        // A: reads [stale], computes fresh=[], and PAUSES at the prune-write
        // (holding the queue lock only after the fix).
        s.pauseNextQueueSet();
        const pRefresh = refreshPendingCount();
        await tick();
        // B: a concurrent enqueue of a FRESH mutation, committed under the lock.
        const pEnq = enqueueMutation({ clientId: 'fresh', url: '/x', method: 'PUT', body: { v: 1 } });
        await tick();
        // Let A's paused prune-write land, then settle both.
        s.releasePausedSet();
        await Promise.all([pRefresh, pEnq]);

        const persisted: QueuedMutation[] = JSON.parse(s.peek(QUEUE_KEY) ?? '[]');
        // Current code: A's stale prune-write [] lands after B's [fresh] → 'fresh' lost.
        // After fix: B blocks on the mutex until A's prune completes, then appends → [fresh].
        expect(persisted.map((m) => m.clientId)).toContain('fresh');
      } finally {
        configureStorage(original);
      }
    });
  });

  describe('retryFailed', () => {
    it('re-enqueues a failed item, dismisses it, and drains when online', async () => {
      useUIStore.setState({
        failedSync: [
          {
            clientId: 'a',
            label: 'Update picks',
            method: 'PUT',
            url: '/profiles/p1',
            body: { picks: {} },
            error: 'Bad request',
            at: Date.now(),
          },
        ],
      });
      vi.mocked(api.put).mockResolvedValue(undefined);

      await retryFailed(useUIStore.getState().failedSync[0]!);

      // Dismissed from failedSync, replayed (drained) since we're online.
      expect(useUIStore.getState().failedSync).toHaveLength(0);
      expect(api.put).toHaveBeenCalledWith(
        '/profiles/p1',
        { picks: {} },
        expect.objectContaining({ _bypassOfflineQueue: true }),
      );
      expect(readPersisted()).toHaveLength(0);
    });

    it('keeps the idempotency key and maybeSent flag when the edge retries ran out', async () => {
      seed([makeMutation({ clientId: 'a', idempotencyKey: 'key-1', maybeSent: true, edgeRetries: MAX_EDGE_RETRIES - 1 })]);
      vi.mocked(api.put).mockRejectedValueOnce(new ApiClientError('Bad gateway', 502));
      await drainQueue();
      await flush();
      useUIStore.setState({ offlineMode: true });

      await retryFailed(useUIStore.getState().failedSync[0]!);

      expect(readPersisted()[0]).toMatchObject({ idempotencyKey: 'key-1', maybeSent: true });
    });

    it('mints a fresh key after a definite 4xx even when an earlier attempt was held', async () => {
      const clientId = `POST:/crews/crew-${'0'.repeat(36)}/expenses:${'1'.repeat(36)}`;
      seed([makeMutation({ clientId, idempotencyKey: 'key-1', maybeSent: true })]);
      vi.mocked(api.put).mockRejectedValueOnce(new ApiClientError('Forbidden', 403));
      await drainQueue();
      await flush();
      useUIStore.setState({ offlineMode: true });

      await retryFailed(useUIStore.getState().failedSync[0]!);

      const key = readPersisted()[0]!.idempotencyKey!;
      expect(key).not.toBe('key-1');
      expect(key.length).toBeLessThanOrEqual(128);
      expect(readPersisted()[0]!.maybeSent).toBeFalsy();
    });

    it('mints a fresh idempotency key on retry unless the attempt may have been sent', async () => {
      seed([makeMutation({ clientId: 'a', idempotencyKey: 'key-1' })]);
      vi.mocked(api.put).mockRejectedValueOnce(new ApiClientError('Forbidden', 403));
      await drainQueue();
      await flush();
      useUIStore.setState({ offlineMode: true });

      await retryFailed(useUIStore.getState().failedSync[0]!);

      const key = readPersisted()[0]!.idempotencyKey;
      expect(key).toBeTruthy();
      expect(key).not.toBe('key-1');
    });

    it('caps persisted failed items and serializes concurrent writes', async () => {
      for (let i = 0; i < 60; i++) {
        surfaceFailedSync({ clientId: `c${i}`, label: 'l', method: 'POST', url: '/x', error: 'e', at: i });
      }
      await flush();
      await flush();
      const list: { clientId: string }[] = JSON.parse(getStorage().getItem(FAILED_KEY) as string);
      expect(list).toHaveLength(50);
      expect(list[0]!.clientId).toBe('c10');
      expect(list[49]!.clientId).toBe('c59');
    });

    it('never replaces a newer queued edit of the same thing with the failed one', async () => {
      const failed = { clientId: 'k', label: 'Edit item', method: 'PUT', url: '/crews/c1/packing/i1', body: { v: 'old' }, error: 'x', at: 1 };
      useUIStore.setState({ offlineMode: true, failedSync: [failed] });
      await enqueueMutation({ clientId: 'k', idempotencyKey: 'key-new', url: '/crews/c1/packing/i1', method: 'PUT', body: { v: 'new' } });
      await retryFailed(failed);
      expect(readPersisted().map((q) => q.body)).toEqual([{ v: 'new' }]);
      // Not sent, so it stays listed.
      expect(useUIStore.getState().failedSync).toEqual([failed]);
    });

    it('re-enqueues but does not drain while offline', async () => {
      useUIStore.setState({
        offlineMode: true,
        failedSync: [
          {
            clientId: 'a',
            label: 'Update picks',
            method: 'PUT',
            url: '/profiles/p1',
            body: { picks: {} },
            error: 'Bad request',
            at: Date.now(),
          },
        ],
      });

      await retryFailed(useUIStore.getState().failedSync[0]!);

      expect(api.put).not.toHaveBeenCalled();
      expect(readPersisted()).toHaveLength(1);
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });
  });

  describe('persisted failed items (F2)', () => {
    const resetStore = () => useUIStore.setState({ failedSync: [] });

    async function recordPermanentFailure(): Promise<void> {
      seed([makeMutation({ clientId: 'a', label: 'Update picks' })]);
      vi.mocked(api.put).mockRejectedValueOnce(new ApiClientError('Bad request', 400));
      await drainQueue();
      await flush(); // persistFailedSync is fire-and-forget
      expect(useUIStore.getState().failedSync).toHaveLength(1);
    }

    it('surfaceFailedSync persists and adds to the store', async () => {
      surfaceFailedSync({
        clientId: 'x',
        label: 'Add expense',
        method: 'POST',
        url: '/crews/c1/expenses',
        error: 'Bad request',
        at: 1,
      });
      await flush();
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['x']);
      resetStore();
      await hydrateFailedSync();
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['x']);
    });

    it('a dismissed failed item does not come back after hydrate', async () => {
      await recordPermanentFailure();
      await dismissFailed('a');
      expect(useUIStore.getState().failedSync).toHaveLength(0);
      resetStore();
      await hydrateFailedSync();
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });

    it('a retried item that syncs does not come back after hydrate', async () => {
      await recordPermanentFailure();
      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await retryFailed(useUIStore.getState().failedSync[0]!);
      await flush();
      expect(api.put).toHaveBeenCalledTimes(2);
      resetStore();
      await hydrateFailedSync();
      expect(useUIStore.getState().failedSync).toHaveLength(0);
    });

    it('a retried item that fails again is persisted again', async () => {
      await recordPermanentFailure();
      vi.mocked(api.put).mockRejectedValueOnce(new ApiClientError('Bad request', 400));
      await retryFailed(useUIStore.getState().failedSync[0]!);
      await flush();
      resetStore();
      await hydrateFailedSync();
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['a']);
    });
  });
});

describe('queue core helpers', () => {
  it('rewriteChildUrl replaces every occurrence of the temp id', () => {
    expect(rewriteChildUrl('/a/tmp/b/tmp', 'tmp', 'real')).toBe('/a/real/b/real');
  });
  it('isQueueEntryExpired is true at the age cap and false just under it', () => {
    expect(isQueueEntryExpired(1000, 1000 + MAX_QUEUE_AGE_MS)).toBe(true);
    expect(isQueueEntryExpired(1000, 1000 + MAX_QUEUE_AGE_MS - 1)).toBe(false);
  });

  describe('failedSyncReason', () => {
    it('gives a next step for conflicts and lost access', () => {
      expect(failedSyncReason(new ApiClientError('Conflict', 409))).toBe('Someone changed this first. Dismiss it, or Try again to send it again.');
      expect(failedSyncReason(new ApiClientError('Forbidden', 403))).toBe('You no longer have access to this. Dismiss it.');
      expect(failedSyncReason(new ApiClientError('Not found', 404))).toBe('This was removed, or you no longer have access to it. Dismiss it.');
    });

    it('shows why the server refused, and no internal words', () => {
      expect(failedSyncReason(new RealApiClientError('This ride is full.', 409, 'CONFLICT'))).toBe(
        'This ride is full. Dismiss it, or Try again to send it again.',
      );
      expect(failedSyncReason(new RealApiClientError('Poll is closed', 409, 'CONFLICT'))).toBe(
        'Poll is closed. Dismiss it, or Try again to send it again.',
      );
      expect(failedSyncReason(new RealApiClientError('Profile was modified since your last fetch', 409, 'VERSION_MISMATCH'))).toBe(
        'Someone changed this first. Dismiss it, or Try again to send it again.',
      );
    });

    it('ends other messages as a sentence and adds the next step', () => {
      expect(failedSyncReason(new ApiClientError('Name is too long.', 400))).toBe('Name is too long. Dismiss it and make the change again.');
      expect(failedSyncReason(new ApiClientError('Slow down.', 429))).toBe('Too many tries. Wait a moment and try again. It stays here until you retry.');
      expect(failedSyncReason(undefined)).toBe('Sync failed. It stays here until you retry.');
    });
  });

  describe('retryIdempotencyKey', () => {
    it('keeps the old key only when the earlier attempt may have reached the server', () => {
      expect(retryIdempotencyKey({ maybeSent: true, idempotencyKey: 'old' })).toBe('old');
      expect(retryIdempotencyKey({ maybeSent: false, idempotencyKey: 'old' })).not.toBe('old');
      expect(retryIdempotencyKey({ idempotencyKey: 'old' })).toBeTruthy();
    });
  });

  describe('discarding a failed create', () => {
    const placeholder = (id: string, over: object = {}) => ({ id, _optimistic: true, question: 'q', ...over });
    const failedItem = (clientId: string) => ({ clientId, label: 'Add poll', method: 'POST', url: '/p', error: 'x', at: 1 });

    beforeEach(() => {
      useUIStore.setState({ failedSync: [] });
      getStorage().removeItem(FAILED_KEY);
      useCrewStore.setState({ polls: [placeholder('c1'), placeholder('c2'), { id: 'real', question: 'q' }] as never });
      surfaceFailedSync(failedItem('c1'));
      surfaceFailedSync(failedItem('c2'));
    });

    it('dismissFailed drops that optimistic row and keeps the others', async () => {
      await dismissFailed('c1');
      expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['c2', 'real']);
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['c2']);
    });

    it('dismissAllFailed drops every failed placeholder and clears the list and storage', async () => {
      await dismissAllFailed();
      expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['real']);
      expect(useUIStore.getState().failedSync).toEqual([]);
      expect(getStorage().getItem(FAILED_KEY)).toBeNull();
    });

    it('forgetFailed (the retry path) keeps the optimistic row', async () => {
      await forgetFailed('c1');
      expect(useCrewStore.getState().polls.map((p) => p.id)).toEqual(['c1', 'c2', 'real']);
      expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['c2']);
    });

    it('never touches a row that was already confirmed', async () => {
      useCrewStore.setState({ polls: [{ id: 'c1', _optimistic: false, question: 'q' }] as never });
      await dismissFailed('c1');
      expect(useCrewStore.getState().polls).toHaveLength(1);
    });
  });
});
