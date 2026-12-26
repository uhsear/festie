/**
 * Tests for the localStorage fallback path in useOfflineQueue.
 *
 * When IndexedDB is unavailable (private browsing, storage quota errors, etc.)
 * the hook falls back to localStorage. The critical invariant is that a
 * successfully replayed entry is REMOVED from localStorage — not re-sent on
 * every subsequent drain — and that permanently-failed entries are also removed
 * rather than retried forever.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// A small stateful uiStore: the queue (and the shared failed-sync helpers it
// calls) read and write failedSync / offlineMode through getState().
type FailedItem = { clientId: string } & Record<string, unknown>;
const ui = vi.hoisted(() => {
  const state = {
    failedSync: [] as FailedItem[],
    offlineMode: false,
    setPendingSync: vi.fn(),
    setOfflineMode: (offline: boolean) => {
      state.offlineMode = offline;
    },
    addFailedSync: (item: FailedItem) => {
      state.failedSync = [...state.failedSync.filter((f) => f.clientId !== item.clientId), item];
    },
    dismissFailedSync: (clientId: string) => {
      state.failedSync = state.failedSync.filter((f) => f.clientId !== clientId);
    },
  };
  return state;
});
vi.mock('@festie/shared/stores/uiStore', () => {
  const useUIStore = (selector: (s: typeof ui) => unknown) => selector(ui);
  useUIStore.getState = () => ui;
  useUIStore.setState = (patch: Partial<typeof ui>) => void Object.assign(ui, patch);
  useUIStore.subscribe = () => () => {};
  return { useUIStore };
});

// The drain sends only for a signed-in user. One state for every fresh copy of the module.
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock('@festie/shared/stores/authStore', () => ({
  useAuthStore: { getState: () => auth, setState: (patch: Partial<typeof auth>) => void Object.assign(auth, patch), subscribe: () => () => {} },
}));

const toastSpy = vi.hoisted(() => vi.fn());
vi.mock('../lib/toastContext', () => ({ useToast: () => ({ toast: toastSpy }) }));

// Import AFTER mocks are set up
import { MAX_RETRIES, MAX_EDGE_RETRIES, OFFLINE_QUEUE_KEY, OFFLINE_QUEUE_CORRUPT_KEY } from '@festie/shared/services';
import { ApiClientError } from '@festie/shared/services/apiError';
import { useOfflineQueue, clearOfflineQueue } from './useOfflineQueue';

const LS_KEY = 'festie-offline-queue';
const FAILED_KEY = 'festie-offline-failed';
const networkError = () => Object.assign(new Error('Network request failed'), { status: 0, isNetworkError: true });

/**
 * Make indexedDB.open always fire onerror so openDB() rejects and every
 * IDB-path call falls through to the localStorage fallback.
 */
function makeIDBUnavailable() {
  const fakeOpen = () => {
    const req = {
      result: null,
      error: new DOMException('IDB unavailable', 'UnknownError'),
      onupgradeneeded: null as ((e: IDBVersionChangeEvent) => void) | null,
      onsuccess: null as ((e: Event) => void) | null,
      onerror: null as ((e: Event) => void) | null,
    };
    // Fire onerror asynchronously so the Promise rejection is handled
    Promise.resolve().then(() => {
      if (req.onerror) req.onerror(new Event('error'));
    });
    return req;
  };
  Object.defineProperty(window, 'indexedDB', {
    configurable: true,
    writable: true,
    value: { open: fakeOpen },
  });
}

beforeEach(() => {
  // Clear localStorage before every test
  localStorage.removeItem(LS_KEY);
  localStorage.removeItem(FAILED_KEY);
  ui.failedSync = [];
  ui.offlineMode = false;
  auth.user = { id: 'A' };
  makeIDBUnavailable();
  vi.clearAllMocks();
  toastSpy.mockClear();
});

afterEach(() => {
  localStorage.removeItem(LS_KEY);
  localStorage.removeItem(FAILED_KEY);
});

/** In-memory IndexedDB with just the calls useOfflineQueue makes. Returns the rows. */
function installFakeIDB(): Map<number, Record<string, unknown>> {
  const rows = new Map<number, Record<string, unknown>>();
  let nextId = 1;
  const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const request = <T>(run: () => T) => {
    const req: { result?: T; error?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
    queueMicrotask(() => {
      try {
        req.result = run();
        req.onsuccess?.();
      } catch (e) {
        req.error = e;
        req.onerror?.();
      }
    });
    return req;
  };
  const store = {
    getAll: () => request(() => [...rows.values()].map(copy)),
    get: (id: number) => request(() => copy(rows.get(id))),
    add: (v: Record<string, unknown>) =>
      request(() => {
        const id = nextId++;
        rows.set(id, { ...copy(v), id });
        return id;
      }),
    put: (v: Record<string, unknown>) =>
      request(() => {
        rows.set(v.id as number, copy(v));
        return v.id;
      }),
    delete: (id: number) => request(() => void rows.delete(id)),
    clear: () => request(() => rows.clear()),
    index: () => ({ count: () => request(() => [...rows.values()].filter((r) => r.status === 'pending').length) }),
  };
  vi.stubGlobal('IDBKeyRange', { only: (v: unknown) => v });
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({
      objectStore: () => store,
      abort: () => {},
      // The hook sets this after its last request, and the real event comes in a later task.
      set oncomplete(done: () => void) {
        queueMicrotask(done);
      },
    }),
  };
  Object.defineProperty(window, 'indexedDB', {
    configurable: true,
    writable: true,
    value: {
      open: () => {
        const req: { result: unknown; onsuccess?: () => void } = { result: db };
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    },
  });
  return rows;
}

describe('useOfflineQueue — localStorage fallback', () => {
  it('queues a mutation in localStorage when IDB is unavailable', async () => {
    const { result } = renderHook(() => useOfflineQueue());

    await act(async () => {
      await result.current.queueMutation({
        clientId: 'test-client-1',
        type: 'api',
        url: '/api/crews/abc/polls',
        method: 'POST',
        body: { question: 'Pizza?' },
      });
    });

    const queue = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(queue).toHaveLength(1);
    expect(queue[0].clientId).toBe('test-client-1');
    expect(queue[0].status).toBe('pending');
  });

  it('publishes the persisted pending count to the ui store on mount', async () => {
    localStorage.setItem(
      LS_KEY,
      JSON.stringify([
        { clientId: 'seeded-1', type: 'api', url: '/api/profiles/p1', method: 'PUT', status: 'pending', retries: 0, createdAt: Date.now() },
      ]),
    );
    renderHook(() => useOfflineQueue());
    await waitFor(() => expect(ui.setPendingSync).toHaveBeenCalledWith(1));
  });

  it('uses the shared service key names, so web and mobile read the same stored queue', () => {
    expect(OFFLINE_QUEUE_KEY).toBe(LS_KEY);
    expect(OFFLINE_QUEUE_CORRUPT_KEY).toBe(`${LS_KEY}-corrupt`);
  });

  it('a write queued before a reload is rehydrated by a new mount and replayed once', async () => {
    const first = renderHook(() => useOfflineQueue());
    await act(async () => {
      await first.result.current.queueMutation({ clientId: 'reload-1', type: 'api', url: '/api/profiles/p1', method: 'PUT', body: { a: 1 } });
    });
    first.unmount();

    ui.setPendingSync.mockClear();
    const second = renderHook(() => useOfflineQueue());
    await waitFor(() => expect(ui.setPendingSync).toHaveBeenCalledWith(1));

    const apiFn = vi.fn().mockResolvedValue({ ok: true });
    await act(async () => {
      await second.result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(apiFn).toHaveBeenCalledWith('/api/profiles/p1', { method: 'PUT', body: { a: 1 }, idempotencyKey: 'reload-1' });
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(0);
  });

  it('counts pending writes after the stale prune, so expired ones are not shown as pending', async () => {
    const entry = (clientId: string, createdAt: number) => ({
      clientId, type: 'api', url: '/api/profiles/p1', method: 'PUT', status: 'pending', retries: 0, createdAt,
    });
    localStorage.setItem(
      LS_KEY,
      JSON.stringify([entry('old-1', Date.now() - 8 * 24 * 3600 * 1000), entry('fresh-1', Date.now())]),
    );
    renderHook(() => useOfflineQueue());
    await waitFor(() => expect(ui.setPendingSync).toHaveBeenCalledWith(1));
    expect(ui.setPendingSync).not.toHaveBeenCalledWith(2);
  });

  it('does not re-render its host when the number of queued writes changes', async () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useOfflineQueue();
    });
    const before = renders;
    await act(async () => {
      await result.current.queueMutation({ clientId: 'count-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
    });
    expect(ui.setPendingSync).toHaveBeenLastCalledWith(1);
    expect(renders).toBe(before);
  });

  it('removes a successfully replayed entry from localStorage (no re-send)', async () => {
    const { result } = renderHook(() => useOfflineQueue());

    // Enqueue
    await act(async () => {
      await result.current.queueMutation({
        clientId: 'test-client-success',
        type: 'api',
        url: '/api/crews/abc/members',
        method: 'POST',
        body: { userId: 'u1' },
      });
    });

    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(1);

    // Drain with a succeeding apiFn
    const apiFn = vi.fn().mockResolvedValue({ ok: true });
    await act(async () => {
      await result.current.processQueue(apiFn);
    });

    // apiFn must have been called exactly once
    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(apiFn).toHaveBeenCalledWith('/api/crews/abc/members', {
      method: 'POST',
      body: { userId: 'u1' },
      idempotencyKey: 'test-client-success',
    });

    // Entry must be gone — not re-queued for the next drain
    const queueAfter = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(queueAfter).toHaveLength(0);
  });

  it('calls onSent after a successful replay, and a throwing hook does not undo it', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({
        clientId: 'test-client-onsent',
        type: 'api',
        url: '/crews/abc/polls',
        method: 'POST',
        body: { question: 'Pizza?' },
      });
    });
    const onSent = vi.fn(() => {
      throw new Error('hook boom');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      await result.current.processQueue(vi.fn().mockResolvedValue({ ok: true }), onSent);
    });
    warn.mockRestore();
    expect(onSent).toHaveBeenCalledWith({ url: '/crews/abc/polls', method: 'POST' });
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(0);
  });

  it('reports busy to a drain that finds one already running', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'busy-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
    });
    let release: (v: unknown) => void = () => {};
    const slow = vi.fn(() => new Promise((res) => (release = res)));
    let first: Promise<unknown> = Promise.resolve();
    let second: unknown;
    await act(async () => {
      first = result.current.processQueue(slow);
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 20));
      second = await result.current.processQueue(vi.fn());
      release({ ok: true });
      await first;
    });
    expect(second).toEqual({ busy: true, deferredUntil: null });
    expect(await first).toEqual({ busy: false, deferredUntil: null });
  });

  it('draining twice does NOT re-send a successfully replayed entry', async () => {
    const { result } = renderHook(() => useOfflineQueue());

    await act(async () => {
      await result.current.queueMutation({
        clientId: 'test-client-no-dup',
        type: 'api',
        url: '/api/crews/abc/expenses',
        method: 'POST',
        body: { amount: 50 },
      });
    });

    const apiFn = vi.fn().mockResolvedValue({ ok: true });

    // First drain — should replay and remove
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenCalledTimes(1);

    // Second drain — queue is empty, apiFn must NOT be called again
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenCalledTimes(1); // still 1, not 2
  });

  it('removes a permanently-failed entry from localStorage (no infinite retry)', async () => {
    const { result } = renderHook(() => useOfflineQueue());

    await act(async () => {
      await result.current.queueMutation({
        clientId: 'test-client-perm-fail',
        type: 'api',
        url: '/api/crews/abc/polls',
        method: 'POST',
        body: { question: 'Tacos?' },
      });
    });

    // Simulate a 409 Conflict — permanent failure, no retry
    const conflictErr = Object.assign(new Error('Conflict'), { status: 409 });
    const apiFn = vi.fn().mockRejectedValue(conflictErr);

    await act(async () => {
      await result.current.processQueue(apiFn);
    });

    // Entry must be removed even though it failed permanently
    const queueAfter = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(queueAfter).toHaveLength(0);
  });

  it('drops an archived-festival 409 without failedSync and shows one notice per festival', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'arch-1', type: 'api', url: '/festivals/f1/a', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'arch-2', type: 'api', url: '/festivals/f1/b', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'arch-3', type: 'api', url: '/festivals/f2/c', method: 'POST', body: {} });
    });
    const apiFn = vi.fn().mockRejectedValue(new ApiClientError('Archived', 409, 'FESTIVAL_ARCHIVED'));

    await act(async () => {
      await result.current.processQueue(apiFn);
    });

    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(0);
    expect(ui.failedSync).toHaveLength(0);
    expect(toastSpy.mock.calls.map((c) => c[0])).toEqual([
      'This festival is archived. 2 changes made offline were not saved.',
      'This festival is archived. 1 change made offline was not saved.',
    ]);
  });

  it('drops the children of an archived create in the same pass and counts them in one notice', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'tmp-poll', type: 'api', url: '/festivals/f1/polls', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'kid-1', type: 'api', url: '/polls/tmp-poll/options', method: 'PUT', body: {} });
    });
    const apiFn = vi.fn().mockRejectedValue(new ApiClientError('Archived', 409, 'FESTIVAL_ARCHIVED'));

    await act(async () => {
      await result.current.processQueue(apiFn);
    });

    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(0);
    expect(ui.failedSync).toHaveLength(0);
    expect(toastSpy.mock.calls.map((c) => c[0])).toEqual([
      'This festival is archived. 2 changes made offline were not saved.',
    ]);
  });

  it('keeps a non-archived 409 in failedSync with no archived notice', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'conf-1', type: 'api', url: '/festivals/f1/a', method: 'POST', body: {} });
    });
    const apiFn = vi.fn().mockRejectedValue(new ApiClientError('Conflict', 409));

    await act(async () => {
      await result.current.processQueue(apiFn);
    });

    expect(ui.failedSync).toHaveLength(1);
    expect(toastSpy).not.toHaveBeenCalled();
  });

  it('upserts by clientId — repeated queues of the same clientId collapse to one entry', async () => {
    const { result } = renderHook(() => useOfflineQueue());

    await act(async () => {
      await result.current.queueMutation({
        clientId: 'stable-pick-id',
        type: 'api',
        url: '/api/picks',
        method: 'POST',
        body: { priority: 'must' },
      });
      await result.current.queueMutation({
        clientId: 'stable-pick-id',
        type: 'api',
        url: '/api/picks',
        method: 'POST',
        body: { priority: 'want-to-see' },
      });
    });

    const queue = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(queue).toHaveLength(1);
    // Latest body wins
    expect(queue[0].body?.priority).toBe('want-to-see');
  });
  it('a network error keeps the entry with the same clientId, retries and createdAt, flips offline and stops the pass', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'net-1', type: 'api', url: '/crews/abc/expenses', method: 'POST', body: { amount: 5 } });
      await result.current.queueMutation({ clientId: 'net-2', type: 'api', url: '/crews/abc/polls', method: 'POST', body: { question: 'x' } });
    });
    const before = JSON.parse(localStorage.getItem(LS_KEY) || '[]');

    const apiFn = vi.fn().mockRejectedValue(networkError());
    await act(async () => {
      await result.current.processQueue(apiFn);
    });

    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(apiFn).toHaveBeenCalledWith('/crews/abc/expenses', expect.objectContaining({ idempotencyKey: 'net-1' }));
    // Untouched except that the attempt may have reached the origin, so a later Retry keeps its Idempotency-Key.
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toEqual(before.map((m: object, i: number) => (i === 0 ? { ...m, maybeSent: true, sentAt: expect.any(Number) } : m)));
    expect(ui.offlineMode).toBe(true);
    expect(ui.failedSync).toEqual([]);
  });

  it('an edge 502 stays queued with no retry used and flips offline, until MAX_EDGE_RETRIES, then surfaces and later entries drain', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'edge-1', type: 'api', url: '/crews/abc/expenses', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'edge-2', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
    });
    const apiFn = vi.fn(async (url: string) => {
      if (url === '/crews/abc/expenses') throw Object.assign(new Error('Bad gateway'), { status: 502 });
      return {};
    });
    for (let i = 0; i < MAX_EDGE_RETRIES - 1; i++) {
      await act(async () => {
        ui.setOfflineMode(false);
        await result.current.processQueue(apiFn);
      });
      const queued = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
      expect(queued.map((q: { clientId: string }) => q.clientId)).toEqual(['edge-1', 'edge-2']);
      expect(queued[0].retries ?? 0).toBe(0);
      expect(ui.offlineMode).toBe(true);
      expect(ui.failedSync).toEqual([]);
    }
    await act(async () => {
      ui.setOfflineMode(false);
      await result.current.processQueue(apiFn);
    });
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toEqual([]);
    expect(ui.failedSync.map((f) => f.clientId)).toEqual(['edge-1']);
  });

  it('a 429 stays queued after Retry-After without consuming a retry or surfacing', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'rl-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
    });
    const apiFn = vi.fn().mockRejectedValue(Object.assign(new Error('Slow down'), { status: 429, retryAfter: '1' }));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      for (let i = 0; i < MAX_RETRIES + 1; i++) {
        await act(async () => {
          const pass = result.current.processQueue(apiFn);
          await vi.runAllTimersAsync();
          await pass;
        });
      }
    } finally {
      vi.useRealTimers();
    }
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')[0]).toMatchObject({ clientId: 'rl-1', retries: 0 });
    expect(ui.failedSync).toEqual([]);
  });

  it('a 5xx still retries with backoff and surfaces after MAX_RETRIES', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'srv-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
    });
    const apiFn = vi.fn().mockRejectedValue(Object.assign(new Error('Server error'), { status: 500 }));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      for (let i = 1; i < MAX_RETRIES; i++) {
        await act(async () => {
          const pass = result.current.processQueue(apiFn);
          await vi.runAllTimersAsync();
          await pass;
        });
        expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')[0]).toMatchObject({ clientId: 'srv-1', retries: i });
      }
      await act(async () => {
        await result.current.processQueue(apiFn);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(apiFn).toHaveBeenCalledTimes(MAX_RETRIES);
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(0);
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'srv-1', error: 'Server error. It stays here until you retry.', maybeSent: undefined })]);
  });

  it('a surfaced failure uses the queued label, else a plain-words name with the meeting point label', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({
        clientId: 'mp-1', type: 'api', url: '/crews/c1/meeting-points', method: 'POST', body: { label: 'Doomed one' },
      });
      await result.current.queueMutation({
        clientId: 'pick-1', type: 'api', url: '/profiles/p1', method: 'PUT', body: {}, label: 'Update picks',
      });
    });
    const apiFn = vi.fn().mockRejectedValue(Object.assign(new Error('Not a crew member'), { status: 403 }));
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(ui.failedSync.map((f) => f.label)).toEqual(['Add meeting point: Doomed one', 'Update picks']);
  });

  it('a surfaced failure is in storage and comes back after hydrate', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'bad-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
    });
    await act(async () => {
      await result.current.processQueue(vi.fn().mockRejectedValue(Object.assign(new Error('Bad request'), { status: 400 })));
    });
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'bad-1' })]);
    await vi.waitFor(() =>
      expect(JSON.parse(localStorage.getItem(FAILED_KEY) || '[]')).toEqual([expect.objectContaining({ clientId: 'bad-1' })]),
    );

    // A reload empties the in-memory store; mounting the queue hydrates it again.
    ui.dismissFailedSync('bad-1');
    expect(ui.failedSync).toEqual([]);
    renderHook(() => useOfflineQueue());
    await vi.waitFor(() => expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'bad-1', error: 'Bad request. Dismiss it and make the change again.', maybeSent: false })]));
  });

  it('after a POST replay returns { id: real-1 }, a queued child URL that contains the parent clientId is sent with real-1', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'tmp-poll-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'vote-1', type: 'api', url: '/crews/abc/polls/tmp-poll-1/vote', method: 'POST', body: {} });
    });
    // The child then hits a dead network, so it stays queued and its stored URL is checkable.
    const apiFn = vi.fn().mockResolvedValueOnce({ id: 'real-1' }).mockRejectedValueOnce(networkError());
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenNthCalledWith(2, '/crews/abc/polls/real-1/vote', expect.objectContaining({ idempotencyKey: 'vote-1' }));
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toEqual([
      expect.objectContaining({ clientId: 'vote-1', url: '/crews/abc/polls/real-1/vote' }),
    ]);
  });
});

describe('useOfflineQueue — unsent parent', () => {
  it('holds a child of a create that failed with a 500, then replays it against the real id', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'tmp-item-1', type: 'api', url: '/crews/abc/packing', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'claim-1', type: 'api', url: '/crews/abc/packing/tmp-item-1', method: 'PUT', body: { claimed: true } });
    });
    const failing = vi.fn().mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }));
    vi.useFakeTimers();
    await act(async () => {
      const p = result.current.processQueue(failing);
      await vi.runAllTimersAsync();
      await p;
    });
    vi.useRealTimers();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toHaveLength(2);

    const apiFn = vi.fn().mockResolvedValueOnce({ id: 'real-1' }).mockResolvedValueOnce({});
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenNthCalledWith(2, '/crews/abc/packing/real-1', expect.objectContaining({ method: 'PUT' }));
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toEqual([]);
  });
});

describe('useOfflineQueue — unsent parent, other outcomes', () => {
  it.each([
    ['429', 429],
    ['a permanent 400', 400],
  ])('holds a child of a create that failed with %s', async (_n, status) => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'tmp-item-1', type: 'api', url: '/crews/abc/packing', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'claim-1', type: 'api', url: '/crews/abc/packing/tmp-item-1', method: 'PUT', body: {} });
    });
    const failing = vi.fn().mockRejectedValueOnce(Object.assign(new Error('nope'), { status }));
    vi.useFakeTimers();
    await act(async () => {
      const p = result.current.processQueue(failing);
      await vi.runAllTimersAsync();
      await p;
    });
    vi.useRealTimers();
    expect(failing).toHaveBeenCalledTimes(1);
    const left = (JSON.parse(localStorage.getItem(LS_KEY) || '[]') as { clientId: string }[]).map((q) => q.clientId);
    expect(left).toContain('claim-1');
  });
});

describe('useOfflineQueue — IndexedDB path', () => {
  it('after a POST replay returns { id: real-1 }, a queued child URL that contains the parent clientId is sent with real-1', async () => {
    const rows = installFakeIDB();
    // Fresh module: the IDB handle is cached at module level.
    vi.resetModules();
    const { useOfflineQueue: useQueue } = await import('./useOfflineQueue');
    const { result } = renderHook(() => useQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'tmp-poll-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'vote-1', type: 'api', url: '/crews/abc/polls/tmp-poll-1/vote', method: 'POST', body: {} });
    });
    expect(rows.size).toBe(2);
    expect(localStorage.getItem(LS_KEY)).toBeNull();

    const apiFn = vi.fn().mockResolvedValueOnce({ id: 'real-1' }).mockRejectedValueOnce(networkError());
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenNthCalledWith(2, '/crews/abc/polls/real-1/vote', expect.objectContaining({ idempotencyKey: 'vote-1' }));
    expect([...rows.values()]).toEqual([expect.objectContaining({ clientId: 'vote-1', url: '/crews/abc/polls/real-1/vote' })]);
  });

  it('still sends the other writes when an expired row cannot be deleted', async () => {
    const rows = installFakeIDB();
    vi.resetModules();
    const { useOfflineQueue: useQueue } = await import('./useOfflineQueue');
    const { result } = renderHook(() => useQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'fresh-1', type: 'api', url: '/fresh', method: 'PUT', body: {} });
    });
    rows.set(99, { id: 99, clientId: 'old-1', type: 'api', url: '/old', method: 'PUT', status: 'pending', retries: 0, createdAt: 1 });
    rows.delete = () => {
      throw new DOMException('disk error', 'UnknownError');
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const apiFn = vi.fn().mockResolvedValue({});
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    warn.mockRestore();
    expect(apiFn.mock.calls.map((c) => c[0])).toEqual(['/fresh']);
    expect(ui.failedSync.map((f) => f.clientId)).toEqual(['old-1']);
  });

  it('holds a fresh child when this drain is what lists its 7-day-old create as failed', async () => {
    const rows = installFakeIDB();
    vi.resetModules();
    const { useOfflineQueue: useQueue } = await import('./useOfflineQueue');
    const { result } = renderHook(() => useQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'vote-1', type: 'api', url: '/crews/abc/polls/tmp-poll-1/vote', method: 'POST', body: {} });
    });
    rows.set(99, { id: 99, clientId: 'tmp-poll-1', type: 'api', url: '/crews/abc/polls', method: 'POST', status: 'pending', retries: 0, createdAt: 1 });
    const apiFn = vi.fn().mockResolvedValue({});
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).not.toHaveBeenCalled();
    expect(ui.failedSync.map((f) => f.clientId)).toEqual(['tmp-poll-1']);
    expect([...rows.values()]).toEqual([expect.objectContaining({ clientId: 'vote-1' })]);
  });
});

type Stored = Record<string, unknown>;

/** Mount the queue on one backend. `stored` reads what that backend holds, without its row ids. */
async function mountQueue(backend: 'IndexedDB' | 'localStorage') {
  const rows = backend === 'IndexedDB' ? installFakeIDB() : null;
  // Fresh module: the IDB handle is cached at module level.
  vi.resetModules();
  const mod = await import('./useOfflineQueue');
  const { result } = renderHook(() => mod.useOfflineQueue());
  const stored = (): Stored[] =>
    rows ? [...rows.values()].map(({ id: _id, ...row }) => row) : JSON.parse(localStorage.getItem(LS_KEY) || '[]');
  return { queue: () => result.current, stored, clearOfflineQueue: mod.clearOfflineQueue };
}

/** An apiFn whose first call waits, so a test can act while that replay is in flight. */
function holdFirstCall() {
  let settle!: { resolve: (v?: unknown) => void; reject: (e: unknown) => void };
  const apiFn = vi.fn<(url: string, opts: { method: string; body?: unknown }) => Promise<unknown>>().mockResolvedValue({ ok: true });
  apiFn.mockImplementationOnce(() => new Promise((resolve, reject) => (settle = { resolve, reject })));
  return { apiFn, sent: () => vi.waitFor(() => expect(settle).toBeDefined()), settle: () => settle };
}

describe.each(['IndexedDB', 'localStorage'] as const)('useOfflineQueue replay safety on %s', (backend) => {
  const status = (v: string) => ({ clientId: 'status-me', idempotencyKey: `key-${v}`, type: 'api' as const, url: '/crews/c1/status', method: 'PUT', body: { v } });

  it.each([
    ['succeeds', null],
    ['fails for good', 409],
    ['fails for now', 500],
  ])('keeps an edit queued during the replay of the older version when that one %s', async (_n, failure) => {
    const { queue, stored } = await mountQueue(backend);
    const { apiFn, sent, settle } = holdFirstCall();
    await act(async () => {
      await queue().queueMutation(status('old'));
      const drain = queue().processQueue(apiFn);
      await sent();
      await queue().queueMutation(status('new'));
      if (failure) settle().reject(Object.assign(new Error('nope'), { status: failure }));
      else settle().resolve({});
      await drain;
    });
    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([expect.objectContaining({ body: { v: 'new' }, idempotencyKey: 'key-new', retries: 0 })]);
    // Try again on the old version would overwrite the newer edit, so it is not listed.
    expect(ui.failedSync).toEqual([]);
  });

  describe('the queue is wiped or an entry removed during a drain', () => {
    const rate = (set: string) => ({ clientId: `rate-${set}`, idempotencyKey: `k-${set}`, type: 'api' as const, url: `/ratings/${set}`, method: 'POST', body: { rating: 1 } });

    /** Two writes of account A, the first in flight. `end` runs before it is answered. */
    async function drainWhile(end: (clearOfflineQueue: () => Promise<void>, queue: ReturnType<typeof useOfflineQueue>) => Promise<void>, failure?: number) {
      const { queue, stored, clearOfflineQueue: wipe } = await mountQueue(backend);
      const { apiFn, sent, settle } = holdFirstCall();
      const onSent = vi.fn();
      await act(async () => {
        await queue().queueMutation(rate('s1'));
        await queue().queueMutation(rate('s2'));
        const drain = queue().processQueue(apiFn, onSent);
        await sent();
        await end(wipe, queue());
        if (failure) settle().reject(Object.assign(new Error('Authentication required'), { status: failure }));
        else settle().resolve({ id: 'r1' });
        await drain;
      });
      return { apiFn, onSent, stored };
    }

    const signIn = async (user: { id: string } | null) =>
      (await import('@festie/shared/stores/authStore')).useAuthStore.setState({ user: user as never });

    it('sends nothing more of the first account once another one signed in, and lists no failure for it', async () => {
      const bWrite = { ...rate('s2'), idempotencyKey: 'k-b', body: { rating: 5 } };
      const { apiFn, onSent, stored } = await drainWhile(async (wipe, queue) => {
        await wipe();
        await signIn({ id: 'B' });
        await queue.queueMutation(bWrite);
      }, 401);
      expect(apiFn).toHaveBeenCalledTimes(1);
      expect(onSent).not.toHaveBeenCalled();
      expect(ui.failedSync).toEqual([]);
      expect(stored()).toEqual([expect.objectContaining({ idempotencyKey: 'k-b' })]);
    });

    it('keeps the write whose own 401 ended the session, and the rest, until its owner signs back in', async () => {
      let owned!: ReturnType<typeof useOfflineQueue>;
      const { apiFn, stored } = await drainWhile(async (_wipe, queue) => {
        owned = queue;
        await signIn(null);
      }, 401);
      await act(async () => void (await owned.processQueue(apiFn)));
      expect(apiFn).toHaveBeenCalledTimes(1);
      expect(ui.failedSync).toEqual([]);
      expect(stored().map((m) => m.clientId)).toEqual(['rate-s1', 'rate-s2']);

      await signIn({ id: 'A' });
      await act(async () => void (await owned.processQueue(apiFn)));
      expect(apiFn.mock.calls.map((c) => c[0])).toEqual(['/ratings/s1', '/ratings/s1', '/ratings/s2']);
      expect(stored()).toEqual([]);
    });

    it.each([undefined, 401, 409])('drops the queue on a sign-out during a drain and sends nothing more (answer %s)', async (answer) => {
      const { apiFn, onSent, stored } = await drainWhile(async (_wipe, queue) => {
        const { registerOfflineQueue } = await import('@festie/shared/services');
        const { resetAllStores } = await import('@festie/shared/stores/resetStores');
        const unregister = registerOfflineQueue({ queueMutation: vi.fn(), processQueue: vi.fn(), discard: queue.discard, rewrite: queue.rewrite });
        await signIn(null);
        resetAllStores();
        unregister();
      }, answer);
      expect(apiFn).toHaveBeenCalledTimes(1);
      expect(onSent).not.toHaveBeenCalled();
      expect(ui.failedSync).toEqual([]);
      await vi.waitFor(() => expect(stored()).toEqual([]));
    });

    // What authStore.logout() does once the server answered: end the session, then reset every store.
    const signOut = async (wipe: () => Promise<void>) => {
      const { resetAllStores } = await import('@festie/shared/stores/resetStores');
      await signIn(null);
      const wiping = wipe();
      resetAllStores();
      await wiping;
    };

    it.each([401, 409])('keeps nothing of a write that gets a %i after an explicit sign-out', async (answer) => {
      const { apiFn } = await drainWhile(signOut, answer);
      expect(apiFn).toHaveBeenCalledTimes(1);
      expect(ui.failedSync).toEqual([]);
      expect(localStorage.getItem(FAILED_KEY)).toBeNull();
    });

    it('keeps nothing of a refused write when the sign-out lands before it is listed', async () => {
      const { queue, clearOfflineQueue: wipe } = await mountQueue(backend);
      const { resetAllStores } = await import('@festie/shared/stores/resetStores');
      await signIn({ id: 'A' });
      const refused = new Error('Conflict');
      // The drain reads the status after its first session check, so this is the gap before it lists the write.
      Object.defineProperty(refused, 'status', {
        get: () => {
          void wipe();
          resetAllStores();
          return 409;
        },
      });
      await act(async () => {
        await queue().queueMutation(rate('s1'));
        await queue().processQueue(vi.fn().mockRejectedValue(refused));
      });
      expect(ui.failedSync).toEqual([]);
      expect(localStorage.getItem(FAILED_KEY)).toBeNull();
    });

    it('sends the current version of an entry that was edited while it waited its turn', async () => {
      const { apiFn, stored } = await drainWhile(async (_wipe, queue) => {
        await queue.queueMutation({ ...rate('s2'), idempotencyKey: 'k-new', body: { rating: 4 } });
      });
      expect(apiFn.mock.calls.map((c) => c[1].body)).toEqual([{ rating: 1 }, { rating: 4 }]);
      expect(stored()).toEqual([]);
    });
  });

  it('discard drops only the matching pending entries, returns their ids and publishes the new count', async () => {
    const { queue, stored } = await mountQueue(backend);
    let dropped: string[] = [];
    await act(async () => {
      await queue().queueMutation(status('one'));
      await queue().queueMutation({ ...status('two'), clientId: 'status-other' });
      dropped = await queue().discard((m) => m.clientId === 'status-me');
    });
    expect(dropped).toEqual(['status-me']);
    expect(stored().map((m) => m.clientId)).toEqual(['status-other']);
    expect(ui.setPendingSync).toHaveBeenLastCalledWith(1);
  });

  it('takes a set out of a queued bulk pick when a later pick write names it', async () => {
    const { queue, stored } = await mountQueue(backend);
    const { api, registerOfflineQueue } = await import('@festie/shared/services');
    const unregister = registerOfflineQueue({
      ...queue(),
      queueMutation: queue().queueMutation as (args: unknown) => Promise<unknown>,
      processQueue: vi.fn(),
    });
    ui.offlineMode = true;
    await act(async () => {
      await api.put('/profiles/p1', { pickDeltas: { s1: 'must', s2: 'must' } }, { clientId: 'bulk-p1-1' });
      await new Promise((r) => setTimeout(r, 5));
      await api.put('/profiles/p1', { pickDeltas: { s1: null } }, { clientId: 'pick-p1-s1' });
    });
    unregister();
    expect(stored().map((m) => [m.clientId, m.body])).toEqual([
      ['bulk-p1-1', { pickDeltas: { s2: 'must' } }],
      ['pick-p1-s1', { pickDeltas: { s1: null } }],
    ]);
  });

  it('a write that expires while the page is open is listed once, leaves the queue, and stays dismissed', async () => {
    const { queue, stored } = await mountQueue(backend);
    const { dismissFailed, EXPIRED_REASON } = await import('@festie/shared/services');
    const madeAt = Date.now();
    const apiFn = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => void (await queue().queueMutation(status('old'))));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(madeAt + 8 * 24 * 3600 * 1000);
    try {
      await act(async () => void (await queue().queueMutation({ ...status('new'), clientId: 'fresh', url: '/ratings/s1' })));
      await act(async () => void (await queue().processQueue(apiFn.mockRejectedValue(networkError()))));
      expect(ui.failedSync).toEqual([
        expect.objectContaining({ clientId: 'status-me', idempotencyKey: 'key-old', label: 'Update crew status', method: 'PUT', url: '/crews/c1/status', error: EXPIRED_REASON }),
      ]);
      expect(ui.failedSync[0]!.madeAt).toBeLessThan(madeAt + 60_000);
      expect(stored().map((m) => m.clientId)).toEqual(['fresh']);
      expect(ui.setPendingSync).toHaveBeenLastCalledWith(1);

      await act(async () => {
        await dismissFailed('status-me');
        await queue().processQueue(apiFn);
      });
      expect(ui.failedSync).toEqual([]);
    } finally {
      clock.mockRestore();
      warn.mockRestore();
    }
    expect(apiFn.mock.calls.map((c) => c[0])).toEqual(['/ratings/s1', '/ratings/s1']);
  });

  it('rewrite changes or drops only pending entries, returns the dropped ids and publishes the new count', async () => {
    const { queue, stored } = await mountQueue(backend);
    let dropped: string[] = [];
    await act(async () => {
      for (const clientId of ['drop', 'change', 'keep']) await queue().queueMutation({ ...status(clientId), clientId });
      dropped = await queue().rewrite((m) => (m.clientId === 'drop' ? null : m.clientId === 'change' ? { ...m, body: { v: 'new' } } : m));
    });
    expect(dropped).toEqual(['drop']);
    expect(stored().map((m) => m.body)).toEqual([{ v: 'new' }, { v: 'keep' }]);
    expect(ui.setPendingSync).toHaveBeenLastCalledWith(2);
  });

  it('holds a child while its create is in the failed list, and Try again sends the create first', async () => {
    const { queue, stored } = await mountQueue(backend);
    const { forgetFailed } = await import('@festie/shared/services');
    const create = { clientId: 'tmp-item-1', type: 'api' as const, url: '/crews/abc/packing', method: 'POST', body: {} };
    const claim = { clientId: 'claim-1', type: 'api' as const, url: '/crews/abc/packing/tmp-item-1', method: 'PUT', body: { claimed: true } };
    const apiFn = vi.fn<(url: string) => Promise<unknown>>().mockRejectedValueOnce(Object.assign(new Error('bad'), { status: 400 }));
    await act(async () => {
      await queue().queueMutation(create);
      await queue().queueMutation(claim);
      await queue().processQueue(apiFn);
      await queue().processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(stored().map((m) => m.clientId)).toEqual(['claim-1']);

    // What PendingSyncSheet does for Try again. The clock moves on, so the retry is newer than its child.
    apiFn.mockResolvedValueOnce({ id: 'real-1' }).mockResolvedValueOnce({});
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
      await queue().queueMutation(create);
      await forgetFailed('tmp-item-1');
      await queue().processQueue(apiFn);
    });
    expect(apiFn.mock.calls.map((c) => c[0])).toEqual(['/crews/abc/packing', '/crews/abc/packing', '/crews/abc/packing/real-1']);
    expect(stored()).toEqual([]);
  });

  it('dismissing a failed create drops its held children through the bridge', async () => {
    const { queue, stored } = await mountQueue(backend);
    const { dismissFailed, registerOfflineQueue } = await import('@festie/shared/services');
    const unregister = registerOfflineQueue({ queueMutation: vi.fn(), processQueue: vi.fn(), discard: queue().discard, rewrite: queue().rewrite });
    await act(async () => {
      await queue().queueMutation({ clientId: 'claim-1', type: 'api', url: '/crews/abc/packing/tmp-item-1', method: 'PUT', body: {} });
      await queue().queueMutation(status('x'));
      await dismissFailed('tmp-item-1');
    });
    unregister();
    expect(stored().map((m) => m.clientId)).toEqual(['status-me']);
  });

  it('queues a Try again only when no newer edit of the same thing is waiting', async () => {
    const { queue, stored } = await mountQueue(backend);
    let refused: string | null = '';
    let queued: string | null = '';
    await act(async () => {
      await queue().queueMutation(status('new'));
      refused = await queue().queueMutation({ ...status('old'), onlyIfAbsent: true });
      queued = await queue().queueMutation({ ...status('old'), clientId: 'other', onlyIfAbsent: true });
    });
    expect([refused, queued]).toEqual([null, 'other']);
    expect(stored().map((m) => m.idempotencyKey)).toEqual(['key-new', 'key-old']);
    expect(stored()[1]).not.toHaveProperty('onlyIfAbsent');
  });

  it('queues a Try again of a patch only when no waiting patch of the same row sets all of its fields', async () => {
    const { queue, stored } = await mountQueue(backend);
    const url = '/crews/c1/packing/i1';
    const patch = (id: string, body: Record<string, unknown>) => ({ clientId: `PUT:${url}:${id}`, type: 'api' as const, url, method: 'PUT', body });
    const results: (string | null)[] = [];
    await act(async () => {
      await queue().queueMutation(patch('new', { label: 'new' }));
      results.push(await queue().queueMutation({ ...patch('old', { label: 'old' }), onlyIfAbsent: true }));
      results.push(await queue().queueMutation({ ...patch('claim', { claimed: true }), onlyIfAbsent: true }));
    });
    expect(results).toEqual([null, `PUT:${url}:claim`]);
    expect(stored().map((m) => m.body)).toEqual([{ label: 'new' }, { claimed: true }]);
  });

  it('does not put a write that was sent earlier over an edit queued since, but replaces an older entry', async () => {
    const { queue, stored } = await mountQueue(backend);
    let results: (string | null)[] = [];
    await act(async () => {
      const note = (set: string) => ({ ...status(set), clientId: `note-p1-${set}`, url: '/profiles/p1' });
      await queue().queueMutation(status('one'));
      await queue().queueMutation(note('b'));
      results = [
        await queue().queueMutation({ ...status('late'), startedAt: Date.now() - 1000 }),
        await queue().queueMutation({ ...note('a'), startedAt: Date.now() - 1000 }),
        await queue().queueMutation({ ...status('two'), startedAt: Date.now() + 1000 }),
      ];
    });
    expect(results).toEqual([null, null, 'status-me']);
    expect(stored().map((m) => m.idempotencyKey)).toEqual(['key-b', 'key-two']);
    expect(stored()[1]).not.toHaveProperty('startedAt');
  });

  it('takes the sets a newer queued pick names out of an older write that is queued again', async () => {
    const { queue, stored } = await mountQueue(backend);
    const picks = (clientId: string, pickDeltas: object) => ({ clientId, type: 'api' as const, url: '/profiles/p1', method: 'PUT', body: { pickDeltas } });
    const bulk = picks('bulk-p1-1', { s1: 'must', s2: 'must' });
    const refused = Object.assign(new Error('bad'), { status: 400 });
    const results: (string | null)[] = [];
    await act(async () => {
      await queue().queueMutation(bulk);
      await queue().processQueue(vi.fn().mockRejectedValue(refused));
      await queue().queueMutation(picks('pick-p1-s1', { s1: null }));
      // What PendingSyncSheet does for Try again.
      results.push(await queue().queueMutation({ ...bulk, onlyIfAbsent: true, startedAt: ui.failedSync[0]!.madeAt as number }));
      results.push(await queue().queueMutation({ ...picks('bulk-p1-2', { s1: 'must' }), startedAt: Date.now() - 1000 }));
    });
    expect(results).toEqual(['bulk-p1-1', null]);
    expect(stored().map((m) => m.body)).toEqual([{ pickDeltas: { s1: null } }, { pickDeltas: { s2: 'must' } }]);

    // The waiting pick is older than this write, so nothing is taken out.
    await act(async () => void (await queue().queueMutation({ ...bulk, onlyIfAbsent: true, startedAt: Date.now() + 1000 })));
    expect(stored().at(-1)!.body).toEqual(bulk.body);
  });

  it('keeps a queued status position, with its time, when the next status has none', async () => {
    const { queue, stored } = await mountQueue(backend);
    const mine = { clientId: 'status-me', type: 'api' as const, url: '/crews/c1/status', method: 'PUT' };
    const lostAt = '2026-12-05T20:00:00.000Z';
    const next = { status: 'at-stage', note: 'Main', capturedAt: '2026-12-05T21:00:00.000Z' };
    await act(async () => {
      await queue().queueMutation({ ...mine, body: { status: 'lost', position: { lat: 1, lng: 2 }, capturedAt: lostAt } });
      await queue().queueMutation({ ...mine, body: next, idempotencyKey: 'key-2' });
    });
    expect(stored()).toEqual([
      expect.objectContaining({ body: { ...next, position: { lat: 1, lng: 2, capturedAt: lostAt } }, idempotencyKey: 'key-2:note' }),
    ]);
  });

  it.each([
    ['succeeds', null],
    ['fails for good', 409],
    ['fails for now', 500],
  ])('Stop all sharing during a status replay leaves no position waiting when that replay %s', async (_n, failure) => {
    const { queue, stored } = await mountQueue(backend);
    const { registerOfflineQueue, stopAllSharing, api } = await import('@festie/shared/services');
    const unregister = registerOfflineQueue({ queueMutation: vi.fn(), processQueue: vi.fn(), discard: queue().discard, rewrite: queue().rewrite });
    const post = vi.spyOn(api, 'post').mockRejectedValue(networkError());
    const { apiFn, sent, settle } = holdFirstCall();
    const body = { status: 'lost', capturedAt: '2026-12-05T20:00:00.000Z' };
    await act(async () => {
      await queue().queueMutation({
        clientId: 'PUT:/crews/c1/status:status-c1-u1', idempotencyKey: 'key-lost', type: 'api', url: '/crews/c1/status', method: 'PUT',
        body: { ...body, position: { lat: 1, lng: 2 } },
      });
      const drain = queue().processQueue(apiFn);
      await sent();
      await expect(stopAllSharing()).rejects.toThrow();
      if (failure) settle().reject(Object.assign(new Error('nope'), { status: failure }));
      else settle().resolve({});
      await drain;
    });
    expect(post).toHaveBeenCalledWith('/account/stop-sharing', {});
    expect(stored()).toEqual([expect.objectContaining({ body, maybeSent: false })]);
    expect(stored()[0]!.idempotencyKey).not.toBe('key-lost');
    expect(ui.failedSync).toEqual([]);
    post.mockRestore();
    unregister();
  });

  it('keeps a queued rating note when the stars change, and drops it with a delete', async () => {
    const { queue, stored } = await mountQueue(backend);
    const rate = { clientId: 'rate-s1', type: 'api' as const, url: '/ratings/s1' };
    await act(async () => {
      await queue().queueMutation({ ...rate, method: 'POST', body: { rating: 4, note: 'best drop' } });
      await queue().queueMutation({ ...rate, method: 'POST', body: { rating: 5 }, idempotencyKey: 'key-5', maybeSent: true });
    });
    expect(stored()).toEqual([expect.objectContaining({ body: { rating: 5, note: 'best drop' }, idempotencyKey: 'key-5:note' })]);

    await act(async () => void (await queue().queueMutation({ ...rate, method: 'DELETE' })));
    expect(stored()).toEqual([expect.objectContaining({ method: 'DELETE' })]);
    expect(stored()[0]).not.toHaveProperty('body');
  });

  it.each([
    ['succeeds', null],
    ['is refused', 403],
    ['gets an edge error', 502],
  ])('keeps a rating that got newer stars during its replay when that replay %s', async (_n, failure) => {
    const { queue, stored } = await mountQueue(backend);
    const { leftAfterSent } = await import('@festie/shared/services');
    const { apiFn, sent, settle } = holdFirstCall();
    const rate = { clientId: 'rate-s1', url: '/ratings/s1', method: 'POST' };
    await act(async () => {
      await queue().queueMutation({ ...rate, type: 'api', body: { rating: 4, note: 'x' }, idempotencyKey: 'key-4' });
      const drain = queue().processQueue(apiFn);
      await sent();
      // What api does once a direct write of new stars succeeded.
      await queue().rewrite((q) => leftAfterSent({ ...rate, body: { rating: 5 }, createdAt: Date.now() + 1000 }, q));
      if (failure) settle().reject(Object.assign(new Error('nope'), { status: failure }));
      else settle().resolve({});
      await drain;
    });
    expect(stored()).toEqual([expect.objectContaining({ body: { rating: 5, note: 'x' }, maybeSent: false, retries: 0 })]);
    expect(stored()[0]!.idempotencyKey).not.toBe('key-4');
    expect(stored()[0]).not.toHaveProperty('edgeRetries');
    expect(ui.failedSync).toEqual([]);
  });

  it('puts the note of a rating that timed out on the newer stars that are queued', async () => {
    const { queue, stored } = await mountQueue(backend);
    const rate = { clientId: 'rate-s1', type: 'api' as const, url: '/ratings/s1', method: 'POST', maybeSent: true };
    let result: string | null = null;
    await act(async () => {
      await queue().queueMutation({ ...rate, body: { rating: 5 }, idempotencyKey: 'key-5' });
      result = await queue().queueMutation({ ...rate, body: { rating: 4, note: 'x' }, idempotencyKey: 'key-4', startedAt: Date.now() - 1000 });
    });
    expect(result).toBe('rate-s1');
    expect(stored()).toEqual([expect.objectContaining({ body: { rating: 5, note: 'x' }, maybeSent: false })]);
    expect(['key-4', 'key-5', undefined]).not.toContain(stored()[0]!.idempotencyKey);
  });

  it('takes the sets of a sent pick write out of an older failed one', async () => {
    const { queue } = await mountQueue(backend);
    const picks = (clientId: string, pickDeltas: object) => ({ clientId, type: 'api' as const, url: '/profiles/p1', method: 'PUT', body: { pickDeltas } });
    await act(async () => {
      await queue().queueMutation(picks('bulk-p1-1', { s1: 'must', s2: 'must' }));
      await queue().processQueue(vi.fn().mockRejectedValue(Object.assign(new Error('bad'), { status: 400 })));
      await queue().queueMutation(picks('pick-p1-s1', { s1: null }));
      await queue().processQueue(vi.fn().mockResolvedValue({}));
    });
    expect(ui.failedSync.map((f) => f.body)).toEqual([{ pickDeltas: { s2: 'must' } }]);
  });

  it.each([
    ['a 400', 400, 0],
    ['its last 5xx', 500, MAX_RETRIES - 1],
  ])('lists a bulk pick refused with %s without the set that a direct write took out meanwhile', async (_n, code, retries) => {
    const { queue, stored } = await mountQueue(backend);
    const { apiFn, sent, settle } = holdFirstCall();
    await act(async () => {
      await queue().queueMutation({ clientId: 'bulk-p1-1', type: 'api', url: '/profiles/p1', method: 'PUT', body: { pickDeltas: { s1: 'must', s2: 'must' } } });
      await queue().rewrite((m) => ({ ...m, retries }));
      const drain = queue().processQueue(apiFn);
      await sent();
      await queue().rewrite((m) => ({ ...m, body: { pickDeltas: { s2: 'must' } } }));
      settle().reject(Object.assign(new Error('nope'), { status: code }));
      await drain;
    });
    expect(stored()).toEqual([]);
    expect(ui.failedSync.map((f) => f.body)).toEqual([{ pickDeltas: { s2: 'must' } }]);
  });

  it('lists a refused child with the real id of its create, even when its stored row still has the temp id', async () => {
    const { queue } = await mountQueue(backend);
    const vote = { url: '/crews/abc/polls/tmp-1/vote', body: { pollId: 'tmp-1' } };
    const apiFn = vi.fn().mockResolvedValueOnce({ id: 'real-1' }).mockImplementationOnce(async () => {
      await queue().rewrite((m) => ({ ...m, ...vote }));
      throw Object.assign(new Error('bad'), { status: 400 });
    });
    await act(async () => {
      await queue().queueMutation({ clientId: 'tmp-1', type: 'api', url: '/crews/abc/polls', method: 'POST', body: {} });
      await queue().queueMutation({ clientId: 'vote-1', type: 'api', method: 'POST', ...vote });
      await queue().processQueue(apiFn);
    });
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'vote-1', url: '/crews/abc/polls/real-1/vote', body: { pollId: 'real-1' } })]);
  });

  it('does not list an older note that failed while a newer one, which carries the whole map, is queued', async () => {
    const { queue } = await mountQueue(backend);
    await act(async () => {
      for (const set of ['a', 'b']) await queue().queueMutation({ ...status(set), clientId: `note-p1-${set}`, url: '/profiles/p1' });
      await queue().processQueue(vi.fn().mockRejectedValue(Object.assign(new Error('bad'), { status: 400 })));
    });
    expect(ui.failedSync.map((f) => f.clientId)).toEqual(['note-p1-b']);
  });

  it.each([500, 429])('drops an older note held by a %s once a newer one, which carries the whole map, is sent', async (code) => {
    const { queue, stored } = await mountQueue(backend);
    const apiFn = vi.fn(async (_url: string, opts: { body?: Record<string, unknown> }) => {
      if (opts.body?.v !== 'note-p1-b') throw Object.assign(new Error('held'), { status: code, retryAfter: '1' });
    });
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      await act(async () => {
        for (const clientId of ['note-p1-a', 'reminder-p1-a', 'note-p1-b', 'note-p1-c']) {
          await queue().queueMutation({ ...status(clientId), clientId, url: '/profiles/p1' });
          // Entries are ordered and dropped by age, so let the clock move on.
          const queuedAt = Date.now();
          while (Date.now() === queuedAt);
        }
        const drain = queue().processQueue(apiFn);
        await vi.runAllTimersAsync();
        await drain;
      });
    } finally {
      vi.useRealTimers();
    }
    expect(stored().map((m) => m.clientId)).toEqual(['reminder-p1-a', 'note-p1-c']);
    expect(ui.setPendingSync).toHaveBeenLastCalledWith(2);
    expect(ui.failedSync).toEqual([]);
  });

  it('keeps every held note delta of another set, and puts a sent one into an older whole map', async () => {
    const { queue, stored } = await mountQueue(backend);
    const apiFn = vi.fn(async (_url: string, opts: { body?: Record<string, unknown> }) => {
      if (JSON.stringify(opts.body) !== '{"noteDeltas":{"a":"new"}}') throw Object.assign(new Error('held'), { status: 500 });
    });
    const writes = [
      ['note-p1-b', { notes: { a: 'old', b: 'x' } }],
      ['set-note-p1-c', { noteDeltas: { c: 'y' } }],
      ['set-note-p1-a', { noteDeltas: { a: 'new' } }],
    ] as const;
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      await act(async () => {
        for (const [clientId, body] of writes) {
          await queue().queueMutation({ clientId, type: 'api', url: '/profiles/p1', method: 'PUT', body });
          // Entries are ordered and dropped by age, so let the clock move on.
          const queuedAt = Date.now();
          while (Date.now() === queuedAt);
        }
        const drain = queue().processQueue(apiFn);
        await vi.runAllTimersAsync();
        await drain;
      });
    } finally {
      vi.useRealTimers();
    }
    expect(stored().map((m) => m.body)).toEqual([{ notes: { a: 'new', b: 'x' } }, { noteDeltas: { c: 'y' } }]);
  });

  it('keeps the texts that a queued note was typed over when a newer one takes its place', async () => {
    const { queue, stored } = await mountQueue(backend);
    const note = (text: string, base: string) => ({
      clientId: 'set-note-p1-a',
      type: 'api' as const,
      url: '/profiles/p1',
      method: 'PUT' as const,
      body: { noteDeltas: { a: text }, noteBases: { a: [base] } },
    });
    await act(async () => {
      await queue().queueMutation(note('one two', 'one'));
      await queue().queueMutation(note('one two three', 'one two'));
    });
    expect(stored().map((m) => m.body)).toEqual([{ noteDeltas: { a: 'one two three' }, noteBases: { a: ['one', 'one two'] } }]);
  });

  it('takes the sets of a sent pick write out of an older held one, and drops it when none is left', async () => {
    const { queue, stored } = await mountQueue(backend);
    const sent: unknown[] = [];
    const apiFn = vi.fn(async (_url: string, opts: { body?: Record<string, unknown> }) => {
      if (apiFn.mock.calls.length <= 2) throw Object.assign(new Error('held'), { status: 500 });
      sent.push(opts.body);
    });
    const writes = [
      ['bulk-p1-1', { s1: 'must', s2: 'must' }],
      ['bulk-p1-2', { s1: 'must', s3: 'must' }],
      ['pick-p1-s1', { s1: null }],
      ['pick-p1-s2', { s2: null }],
    ] as const;
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      await act(async () => {
        for (const [clientId, pickDeltas] of writes) {
          await queue().queueMutation({ clientId, type: 'api', url: '/profiles/p1', method: 'PUT', body: { pickDeltas } });
          // Entries are ordered and dropped by age, so let the clock move on.
          const queuedAt = Date.now();
          while (Date.now() === queuedAt);
        }
        for (let pass = 0; pass < 2; pass += 1) {
          const drain = queue().processQueue(apiFn);
          await vi.runAllTimersAsync();
          await drain;
        }
      });
    } finally {
      vi.useRealTimers();
    }
    expect(sent).toEqual([{ pickDeltas: { s1: null } }, { pickDeltas: { s2: null } }, { pickDeltas: { s3: 'must' } }]);
    expect(stored()).toEqual([]);
    expect(ui.setPendingSync).toHaveBeenLastCalledWith(0);
  });

  it.each([
    ['removes a delete that gets a 404 after an earlier attempt may have run, and reports it sent', true],
    ['lists a first-attempt delete that gets a 404 as failed', undefined],
  ])('%s', async (_n, maybeSent) => {
    const { queue, stored } = await mountQueue(backend);
    const onSent = vi.fn();
    await act(async () => {
      await queue().queueMutation({ clientId: 'del-1', type: 'api', url: '/crews/abc/polls/p1', method: 'DELETE', maybeSent });
      await queue().processQueue(vi.fn().mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 })), onSent);
    });
    expect(stored()).toEqual([]);
    expect(ui.failedSync.map((f) => f.clientId)).toEqual(maybeSent ? [] : ['del-1']);
    expect(onSent.mock.calls).toEqual(maybeSent ? [[{ url: '/crews/abc/polls/p1', method: 'DELETE' }]] : []);
  });

  it('names the queued id and the real id to onSent for a create, but not for a write inside an existing row', async () => {
    const { queue } = await mountQueue(backend);
    const onSent = vi.fn();
    const apiFn = vi.fn().mockResolvedValueOnce({ expense: { id: 'e1' } }).mockResolvedValueOnce({ poll: { id: 'p1' } }).mockResolvedValueOnce({ id: 'e2' });
    await act(async () => {
      await queue().queueMutation({ clientId: 'tmp-e1', type: 'api', url: '/crews/abc/expenses', method: 'POST', body: {} });
      await queue().queueMutation({ clientId: 'vote-1', type: 'api', url: '/crews/abc/polls/p1/vote', method: 'POST', body: {} });
      await queue().queueMutation({ clientId: 'edit-1', type: 'api', url: '/crews/abc/expenses/e2', method: 'PUT', body: {} });
      await queue().processQueue(apiFn, onSent);
    });
    expect(onSent.mock.calls.map((c) => c[0])).toEqual([
      { url: '/crews/abc/expenses', method: 'POST', created: { clientId: 'tmp-e1', id: 'e1' } },
      { url: '/crews/abc/polls/p1/vote', method: 'POST' },
      { url: '/crews/abc/expenses/e2', method: 'PUT' },
    ]);
  });
});

describe('useOfflineQueue — a reload before IndexedDB stored the write', () => {
  const lamp = { clientId: 'lamp-1', idempotencyKey: 'key-1', type: 'api' as const, url: '/crews/c1/packing', method: 'POST', body: { label: 'Lamp' } };
  const copies = () => Object.keys(localStorage).filter((key) => key.startsWith('festie-offline-unstored:'));
  const load = async () => {
    vi.resetModules();
    const mod = await import('./useOfflineQueue');
    return { ...renderHook(() => mod.useOfflineQueue()), wipe: mod.clearOfflineQueue, count: mod.updatePendingCount };
  };
  type Page = Awaited<ReturnType<typeof load>>;
  /** A page that finished its own start before the test goes on. */
  const loadAndSettle = async () => {
    const page = await load();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    return page;
  };
  /** What the next drain sends, by Idempotency-Key. */
  const drain = async ({ result }: Page) => {
    const apiFn = vi.fn().mockResolvedValue({ ok: true });
    await act(async () => void (await result.current.processQueue(apiFn)));
    return apiFn.mock.calls.map(([, init]) => init.idempotencyKey);
  };
  const pick = (key: string, value: string) => ({ clientId: 'pick-p1-s1', idempotencyKey: key, type: 'api' as const, url: '/profiles/p1', method: 'PUT', body: { pickDeltas: { s1: value } } });
  /** A copy as another page left it. */
  const leave = (write: object, createdAt = Date.now(), owner = 'A') => {
    const copy = { status: 'pending', retries: 0, createdAt, madeAt: createdAt, owner, ...write };
    localStorage.setItem(`festie-offline-unstored:${createdAt}:${(write as { clientId: string }).clientId}`, JSON.stringify(copy));
  };
  const HOUR = 60 * 60_000;

  /** Queue `writes` on a page whose database never answers, then leave that page. */
  async function cutOff(...writes: (typeof lamp)[]) {
    Object.defineProperty(window, 'indexedDB', { configurable: true, writable: true, value: { open: () => ({}) } });
    const page = await load();
    for (const write of writes) void page.result.current.queueMutation(write);
    page.unmount();
  }

  afterEach(() => copies().forEach((key) => localStorage.removeItem(key)));

  it('the next page queues it and its first drain sends it once, with the same key', async () => {
    await cutOff(lamp);
    const rows = installFakeIDB();
    const { result } = await load();
    const apiFn = vi.fn().mockResolvedValue({ item: { id: 'real-1' } });
    await act(async () => {
      await result.current.processQueue(apiFn);
      await result.current.processQueue(apiFn);
    });
    expect(apiFn.mock.calls).toEqual([['/crews/c1/packing', { method: 'POST', body: { label: 'Lamp' }, idempotencyKey: 'key-1' }]]);
    expect(rows.size).toBe(0);
    expect(copies()).toEqual([]);
  });

  it('adds nothing when the queue did store the write before the reload', async () => {
    await cutOff(lamp);
    const rows = installFakeIDB();
    rows.set(99, { ...lamp, id: 99, status: 'pending', retries: 0, createdAt: Date.now() });
    await load();
    await waitFor(() => expect(copies()).toEqual([]));
    expect([...rows.keys()]).toEqual([99]);
  });

  it('lists a copy older than 7 days as failed instead of sending it', async () => {
    leave(lamp, 1);
    const rows = installFakeIDB();
    await load();
    await waitFor(() => expect(ui.failedSync.map((f) => f.clientId)).toEqual(['lamp-1']));
    expect(rows.size).toBe(0);
    expect(copies()).toEqual([]);
  });

  describe.each(['copy', 'stored row'])('a %s that the server may hold', (kind) => {
    it.each([
      ['is sent while the server knows its key', { maybeSent: true }, 22, true],
      ['is listed as failed once the server can have forgotten the key', { maybeSent: true }, 24, false],
      ['is sent when no attempt left yet', {}, 24, true],
      ['is sent when the first attempt left later than the tap', { maybeSent: true, sentAt: Date.now() - HOUR }, 24, true],
      ['is sent when it is an edit', { maybeSent: true, method: 'PUT' }, 24, true],
      ['is sent when it is a delete', { maybeSent: true, method: 'DELETE' }, 24, true],
    ])('%s', async (_n, fields, hours, sent) => {
      const at = Date.now() - hours * HOUR;
      const rows = installFakeIDB();
      if (kind === 'copy') leave({ ...lamp, ...fields }, at);
      else rows.set(9, { ...lamp, ...fields, id: 9, status: 'pending', retries: 0, createdAt: at });
      expect(await drain(await load())).toEqual(sent ? ['key-1'] : []);
      // Try again must send it for certain, so it cannot keep the old key.
      expect(ui.failedSync).toEqual(sent ? [] : [expect.objectContaining({ clientId: 'lamp-1', maybeSent: false })]);
      expect(rows.size).toBe(0);
    });
  });

  it('remembers when the first attempt left, not a later one', async () => {
    const rows = installFakeIDB();
    const { result } = await load();
    await act(async () => void (await result.current.queueMutation(lamp)));
    const attempt = () => act(async () => void (await result.current.processQueue(vi.fn().mockRejectedValue(networkError()))));
    await attempt();
    const [first] = [...rows.values()];
    expect(first).toMatchObject({ maybeSent: true, sentAt: expect.any(Number) });
    const sentAt = Date.now() - HOUR;
    rows.set(first!.id as number, { ...first, sentAt });
    await attempt();
    expect([...rows.values()][0]).toMatchObject({ sentAt });
  });

  it('forgets the lost first attempt when the server refuses the create', async () => {
    installFakeIDB();
    leave({ ...lamp, maybeSent: true, sentAt: Date.now() });
    const { result } = await load();
    await act(async () => void (await result.current.processQueue(vi.fn().mockRejectedValue(Object.assign(new Error('Bad request'), { status: 400 })))));
    // A send time on a failed create means that the server may have it (isSaved).
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'lamp-1', maybeSent: false, sentAt: undefined })]);
  });

  it('does not send a create again a day after a page closed while it was sending', async () => {
    const rows = installFakeIDB();
    const page = await loadAndSettle();
    await act(async () => void (await page.result.current.queueMutation(lamp)));
    const apiFn = vi.fn(() => {
      expect([...rows.values()]).toEqual([expect.objectContaining({ maybeSent: true, sentAt: expect.any(Number) })]);
      return new Promise(() => {});
    });
    void page.result.current.processQueue(apiFn);
    await waitFor(() => expect(apiFn).toHaveBeenCalledTimes(1));
    page.unmount();
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now + 25 * HOUR);
    try {
      expect(await drain(await load())).toEqual([]);
    } finally {
      clock.mockRestore();
    }
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'lamp-1', maybeSent: false })]);
  });

  it.each([
    ['a 500', 500, () => {}],
    ['a 401 that ended the session', 401, () => void (auth.user = null)],
  ])('does not count an attempt as sent after %s', async (_n, status, onAnswer) => {
    const rows = installFakeIDB();
    const { result } = await loadAndSettle();
    await act(async () => void (await result.current.queueMutation(lamp)));
    const apiFn = vi.fn(async () => {
      onAnswer();
      throw Object.assign(new Error('no'), { status });
    });
    void result.current.processQueue(apiFn);
    await waitFor(() => expect(apiFn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect([...rows.values()][0]!.maybeSent).toBeUndefined());
    expect([...rows.values()][0]!.sentAt).toBeUndefined();
  });

  it('keeps the time of the first attempt when a create becomes a failed item', async () => {
    const rows = installFakeIDB();
    const sentAt = Date.now() - HOUR;
    rows.set(9, { ...lamp, maybeSent: true, sentAt, edgeRetries: MAX_EDGE_RETRIES - 1, id: 9, status: 'pending', retries: 0, createdAt: sentAt });
    const { result } = await load();
    await act(async () => void (await result.current.processQueue(vi.fn().mockRejectedValue(Object.assign(new Error('edge'), { status: 502 })))));
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'lamp-1', idempotencyKey: 'key-1', maybeSent: true, sentAt })]);
  });

  it('holds the changes to a create that it does not send again', async () => {
    const at = Date.now() - 25 * HOUR;
    leave({ ...lamp, maybeSent: true }, at);
    leave({ clientId: 'claim', idempotencyKey: 'key-2', type: 'api', url: '/crews/c1/packing/lamp-1', method: 'PUT', body: { claimed: true } }, at + 1);
    const rows = installFakeIDB();
    expect(await drain(await load())).toEqual([]);
    expect([...rows.values()].map((m) => m.clientId)).toEqual(['claim']);
  });

  it('does not list a create as waiting once the server has it', async () => {
    installFakeIDB();
    const { result, count } = await load();
    const { setWaiting, unsentWrites } = await import('@festie/shared/services/offlineQueue');
    await act(async () => {
      await result.current.queueMutation(lamp);
      await count();
    });
    const waiting = () => unsentWrites().map((w) => w.clientId);
    expect(waiting()).toEqual(['lamp-1']);
    // From the moment it leaves, a list read can bring its row, before the answer comes.
    const hung = vi.fn(async () => {
      expect(unsentWrites()).toEqual([expect.objectContaining({ clientId: 'lamp-1', maybeSent: true, sentAt: expect.any(Number) })]);
      throw networkError();
    });
    await act(async () => void (await result.current.processQueue(hung)));
    expect(hung).toHaveBeenCalledTimes(1);
    expect(unsentWrites()).toEqual([expect.objectContaining({ maybeSent: true })]);

    // An error answer proves that nothing was saved, so the row shows again while the next write goes out.
    await act(async () => void (await result.current.queueMutation({ ...lamp, clientId: 'tent-1', idempotencyKey: 'key-2' })));
    const marks: unknown[] = [];
    const refused = vi.fn(async () => {
      marks.push(unsentWrites().map((w) => [w.clientId, w.maybeSent]));
      throw Object.assign(new Error('Server error'), { status: 500 });
    });
    setWaiting([{ clientId: 'lamp-1' }, { clientId: 'tent-1' }]);
    leave({ ...lamp, clientId: 'mug-1', idempotencyKey: 'key-3' });
    await act(async () => void (await result.current.processQueue(refused)));
    expect(marks.at(-1)).toContainEqual(['tent-1', undefined]);
    await act(async () => void (await result.current.discard((m) => m.clientId !== 'lamp-1')));
    await act(count);

    const seen: string[][] = [];
    await act(async () => void (await result.current.processQueue(vi.fn().mockResolvedValue({ item: { id: 'real-1' } }), () => void seen.push(waiting()))));
    // The lists are read from here, so it must be out before.
    expect(seen).toEqual([[]]);
  });

  it('drops a write when the database fails only after the sign-out', async () => {
    const requests: { onerror?: (e: Event) => void }[] = [];
    const open = () => {
      const req = {};
      requests.push(req);
      return req;
    };
    Object.defineProperty(window, 'indexedDB', { configurable: true, writable: true, value: { open } });
    leave(lamp);
    const { result } = await load();
    void result.current.queueMutation({ ...lamp, clientId: 'tent-1' });
    await waitFor(() => expect(requests.length).toBeGreaterThan(1));
    const { clearQueue } = await import('@festie/shared/services/offlineQueue');
    await clearQueue();
    void result.current.discard(() => true);
    await act(async () => {
      for (let i = 0; i < 5; i++) {
        requests.forEach((req) => req.onerror?.(new Event('error')));
        await new Promise((r) => setTimeout(r, 1));
      }
    });
    expect(JSON.parse(localStorage.getItem(LS_KEY) ?? '[]')).toEqual([]);
    expect(copies()).toEqual([]);
    expect(ui.failedSync).toEqual([]);
  });

  it('a stored write that also left a copy is sent once and is not listed as failed', async () => {
    const at = Date.now() - 30 * 60_000;
    leave({ ...lamp, maybeSent: true }, at);
    const rows = installFakeIDB();
    rows.set(9, { ...lamp, maybeSent: true, id: 9, status: 'pending', retries: 0, createdAt: at, madeAt: at });
    expect(await drain(await load())).toEqual(['key-1']);
    expect(ui.failedSync).toEqual([]);
  });

  it('keeps the copy until the database committed the write', async () => {
    installFakeIDB();
    const page = await load();
    const db = (window.indexedDB.open('x') as unknown as { result: { transaction: () => object } }).result;
    const { transaction } = db;
    let commit: (() => void) | undefined;
    db.transaction = () => Object.defineProperty(transaction(), 'oncomplete', { set: (done: () => void) => (commit = done) });
    const queued = page.result.current.queueMutation(lamp);
    await waitFor(() => expect(commit).toBeDefined());
    await new Promise((r) => setTimeout(r, 5));
    expect(copies()).toHaveLength(1);
    commit!();
    await act(async () => void (await queued));
    expect(copies()).toEqual([]);
  });

  it('sends copies in the order of the taps', async () => {
    const at = Date.now();
    leave({ ...lamp, clientId: 'lamp-9', idempotencyKey: 'first' }, at - 30);
    leave({ ...lamp, clientId: 'lamp-2', idempotencyKey: 'second' }, at - 20);
    leave(pick('old', 'must'), at - 15);
    leave(pick('new', 'want'), at - 10);
    installFakeIDB();
    expect(await drain(await load())).toEqual(['first', 'second', 'new']);
  });

  it('a retry that only fills a gap does not replace a newer change', async () => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, writable: true, value: { open: () => ({}) } });
    const { result, unmount } = await load();
    void result.current.queueMutation({ ...pick('retry', 'must'), onlyIfAbsent: true });
    unmount();
    const rows = installFakeIDB();
    rows.set(9, { ...pick('newer', 'want'), id: 9, status: 'pending', retries: 0, createdAt: Date.now() - 60_000 });
    expect(await drain(await load())).toEqual(['newer']);
  });

  describe('with a second tab that was open before', () => {
    it('counts the copy, and a sign-out there removes it', async () => {
      installFakeIDB();
      const second = await loadAndSettle();
      await act(() => second.count());
      expect(ui.setPendingSync).toHaveBeenLastCalledWith(0);
      leave(lamp);
      await act(() => second.count());
      expect(ui.setPendingSync).toHaveBeenLastCalledWith(1);
      await act(async () => expect(await second.result.current.discard(() => true)).toEqual(['lamp-1']));
      expect(copies()).toEqual([]);
      expect(ui.setPendingSync).toHaveBeenLastCalledWith(0);
      expect(await drain(await load())).toEqual([]);
    });

    it('a sign-out there removes the copy even when the database never answers', async () => {
      Object.defineProperty(window, 'indexedDB', { configurable: true, writable: true, value: { open: () => ({}) } });
      const { result } = await loadAndSettle();
      leave(lamp);
      void result.current.discard(() => true);
      expect(copies()).toEqual([]);
    });

    it('a rewrite there changes the copy, and drops only what it says', async () => {
      installFakeIDB();
      const second = await loadAndSettle();
      leave(lamp);
      leave(pick('old', 'must'));
      await act(() => second.result.current.rewrite((m) => (m.clientId === 'lamp-1' ? { ...m, body: { label: 'Torch' } } : null)).then(() => {}));
      expect(copies().map((key) => JSON.parse(localStorage.getItem(key)!).body)).toEqual([{ label: 'Torch' }]);
    });

    it('its next drain sends the copy', async () => {
      installFakeIDB();
      const second = await loadAndSettle();
      leave(lamp);
      expect(await drain(second)).toEqual(['key-1']);
      expect(copies()).toEqual([]);
    });

    it('a wipe there for the next account removes the copy', async () => {
      const rows = installFakeIDB();
      const second = await loadAndSettle();
      leave(lamp, Date.now(), undefined);
      await act(() => second.wipe());
      expect(copies()).toEqual([]);
      expect(await drain(second)).toEqual([]);
      expect(rows.size).toBe(0);
    });
  });

  it('a wipe removes the copy at once, even when the database never answers', async () => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, writable: true, value: { open: () => ({}) } });
    const page = await loadAndSettle();
    leave(lamp);
    void page.wipe();
    expect(copies()).toEqual([]);
  });

  it('a wipe also removes what a move puts in the fallback queue meanwhile', async () => {
    const page = await loadAndSettle();
    leave(lamp);
    const { open } = window.indexedDB;
    let fail: (() => void) | undefined;
    const slow = { set onerror(done: () => void) { fail = done; } };
    window.indexedDB.open = () => {
      window.indexedDB.open = open;
      return slow as unknown as IDBOpenDBRequest;
    };
    const drained = drain(page);
    // The move has read the copy and waits for IndexedDB, which fails after the wipe began.
    await waitFor(() => expect(fail).toBeDefined());
    const wiped = page.wipe();
    fail!();
    await act(() => wiped);
    expect(await drained).toEqual([]);
    expect(localStorage.getItem(LS_KEY)).toBeNull();
  });

  it('removes the copy of another account and does not send or count it', async () => {
    leave(lamp, Date.now(), 'someone-else');
    installFakeIDB();
    auth.user = null;
    const page = await load();
    expect(await drain(page)).toEqual([]);
    expect(copies()).toHaveLength(1);
    auth.user = { id: 'A' };
    await act(() => page.count());
    expect(ui.setPendingSync).toHaveBeenLastCalledWith(0);
    expect(await drain(page)).toEqual([]);
    expect(copies()).toEqual([]);
  });

  it('does not send a copy that this page made to the next account', async () => {
    await cutOff(lamp);
    installFakeIDB();
    auth.user = { id: 'B' };
    expect(await drain(await load())).toEqual([]);
    expect(copies()).toEqual([]);
  });

  it('keeps a copy for its owner while the session is over', async () => {
    await cutOff(lamp);
    installFakeIDB();
    auth.user = null;
    const page = await load();
    expect(await drain(page)).toEqual([]);
    auth.user = { id: 'A' };
    expect(await drain(page)).toEqual(['key-1']);
  });

  describe('a fallback queue from a time when IndexedDB failed', () => {
    const fallback = (...entries: object[]) =>
      localStorage.setItem(LS_KEY, JSON.stringify(entries.map((e, i) => ({ status: 'pending', retries: 2, createdAt: Date.now() - 1000 + i, ...e }))));

    it('moves to IndexedDB once, in order and with its retries', async () => {
      fallback({ ...lamp, clientId: 'lamp-9', idempotencyKey: 'k1' }, { ...lamp, clientId: 'lamp-2', idempotencyKey: 'k2' });
      const rows = installFakeIDB();
      const page = await load();
      await waitFor(() => expect(JSON.parse(localStorage.getItem(LS_KEY)!)).toEqual([]));
      expect([...rows.values()]).toEqual([expect.objectContaining({ clientId: 'lamp-9', retries: 2 }), expect.objectContaining({ clientId: 'lamp-2', retries: 2 })]);
      expect(await drain(page)).toEqual(['k1', 'k2']);
      expect(await drain(page)).toEqual([]);
    });

    it('does not duplicate a write that is stored already, or replace a newer one', async () => {
      fallback(lamp, pick('old', 'must'));
      const rows = installFakeIDB();
      rows.set(8, { ...lamp, id: 8, status: 'pending', retries: 0, createdAt: Date.now() - 1000 });
      rows.set(9, { ...pick('new', 'want'), id: 9, status: 'pending', retries: 0, createdAt: Date.now() });
      expect(await drain(await load())).toEqual(['key-1', 'new']);
      expect(rows.size).toBe(0);
    });

    it('a write whose commit aborts is counted and sent by the next drain, while IndexedDB still aborts', async () => {
      const rows = installFakeIDB();
      const page = await loadAndSettle();
      const db = (window.indexedDB.open('x') as unknown as { result: { transaction: () => object } }).result;
      const { transaction } = db;
      const abort = (done: () => void) => {
        rows.clear();
        queueMicrotask(done);
      };
      db.transaction = () => Object.defineProperties(transaction(), { oncomplete: { set: () => {} }, onabort: { set: abort } });
      await act(async () => void (await page.result.current.queueMutation(lamp)));
      expect(JSON.parse(localStorage.getItem(LS_KEY)!)).toHaveLength(1);
      expect(ui.setPendingSync).toHaveBeenLastCalledWith(1);
      expect(await drain(page)).toEqual(['key-1']);
      expect(JSON.parse(localStorage.getItem(LS_KEY)!)).toEqual([]);
    });

    it('a wipe for the next account removes it', async () => {
      installFakeIDB();
      const page = await load();
      fallback(lamp);
      await act(() => page.wipe());
      expect(await drain(page)).toEqual([]);
    });
  });

  it('a wipe for the next account drops it', async () => {
    await cutOff(lamp);
    const rows = installFakeIDB();
    const { wipe } = await load();
    await act(() => wipe());
    expect(copies()).toEqual([]);
    expect(rows.size).toBe(0);
  });

  it('leaves no copy once the write is stored', async () => {
    const rows = installFakeIDB();
    const { result } = await load();
    await act(async () => void (await result.current.queueMutation(lamp)));
    expect(rows.size).toBe(1);
    expect(copies()).toEqual([]);
  });
});

it('a drain waits for a wipe that is still running, so it sends nothing of the account before', async () => {
  const rows = installFakeIDB();
  rows.set(1, { id: 1, clientId: 'a-1', type: 'api', url: '/a', method: 'POST', createdAt: Date.now(), status: 'pending' });
  const open = window.indexedDB.open;
  let openForWipe!: () => void;
  Object.assign(window.indexedDB, {
    open: () => {
      window.indexedDB.open = open;
      const req: { result?: unknown; onsuccess?: () => void } = {};
      openForWipe = () => {
        const opened = open('festie-offline-queue') as unknown as typeof req;
        opened.onsuccess = () => {
          req.result = opened.result;
          req.onsuccess?.();
        };
      };
      return req;
    },
  });
  vi.resetModules();
  const mod = await import('./useOfflineQueue');
  void mod.clearOfflineQueue();
  const { result } = renderHook(() => mod.useOfflineQueue());
  const apiFn = vi.fn().mockResolvedValue({});
  await act(async () => {
    const drain = result.current.processQueue(apiFn);
    await new Promise((r) => setTimeout(r, 20));
    openForWipe();
    await drain;
  });
  expect(apiFn).not.toHaveBeenCalled();
  expect(rows.size).toBe(0);
});

describe('useOfflineQueue — cross-tab drain lock', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks');
  });

  // Fake Web Locks: requests for a name run one after another, as the real API does without ifAvailable.
  function installFakeLocks(names: string[] = []) {
    let tail: Promise<unknown> = Promise.resolve();
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (name: string, cb: () => Promise<void>) => {
          names.push(name);
          const run = tail.then(() => cb());
          tail = run.catch(() => {});
          return run;
        },
      },
    });
  }

  it('two tabs draining at once replay each queued write once under festie-queue-drain', async () => {
    const names: string[] = [];
    installFakeLocks(names);
    localStorage.setItem(
      LS_KEY,
      JSON.stringify([{ clientId: 'tab-1', type: 'api', url: '/x', method: 'POST', body: {}, createdAt: Date.now(), status: 'pending' }]),
    );
    // A fresh module per tab: each has its own module-level _processing flag.
    vi.resetModules();
    const tabA = renderHook((await import('./useOfflineQueue')).useOfflineQueue);
    vi.resetModules();
    const tabB = renderHook((await import('./useOfflineQueue')).useOfflineQueue);
    const apiFn = vi.fn().mockImplementation(() => new Promise((r) => setTimeout(() => r({ ok: true }), 20)));
    await act(async () => {
      await Promise.all([tabA.result.current.processQueue(apiFn), tabB.result.current.processQueue(apiFn)]);
    });
    expect(apiFn).toHaveBeenCalledTimes(1);
    expect(new Set(names)).toEqual(new Set(['festie-queue-drain']));
  });

  it('a tab that waits for the lock drains the write it queued during the holder drain', async () => {
    installFakeLocks();
    localStorage.setItem(
      LS_KEY,
      JSON.stringify([{ clientId: 'a-1', type: 'api', url: '/a', method: 'POST', body: {}, createdAt: Date.now(), status: 'pending' }]),
    );
    vi.resetModules();
    const tabA = renderHook((await import('./useOfflineQueue')).useOfflineQueue);
    vi.resetModules();
    const tabB = renderHook((await import('./useOfflineQueue')).useOfflineQueue);
    const sent: string[] = [];
    const apiFn = vi.fn().mockImplementation(async (url: string) => {
      sent.push(url);
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true };
    });
    await act(async () => {
      const drainA = tabA.result.current.processQueue(apiFn);
      // Tab B queues after A read its snapshot, then asks to drain (Retry, banner flush).
      await new Promise((r) => setTimeout(r, 5));
      await tabB.result.current.queueMutation({ clientId: 'b-1', type: 'api', url: '/b', method: 'POST', body: {} });
      await Promise.all([drainA, tabB.result.current.processQueue(apiFn)]);
    });
    expect(sent.sort()).toEqual(['/a', '/b']);
    expect(JSON.parse(localStorage.getItem(LS_KEY) || '[]')).toEqual([]);
  });

  it('clearOfflineQueue also removes the parked copy of an unreadable queue', async () => {
    localStorage.setItem('festie-offline-queue-corrupt', '{not json');
    await clearOfflineQueue();
    expect(localStorage.getItem('festie-offline-queue-corrupt')).toBeNull();
  });

  it('drains without navigator.locks', async () => {
    Reflect.deleteProperty(navigator, 'locks');
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'nolock-1', type: 'api', url: '/x', method: 'POST', body: {} });
    });
    const apiFn = vi.fn().mockResolvedValue({ ok: true });
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenCalledTimes(1);
  });

  it('a corrupt fallback value is copied aside and the drain continues with an empty queue', async () => {
    localStorage.setItem(LS_KEY, '{not json');
    const { result } = renderHook(() => useOfflineQueue());
    const apiFn = vi.fn();
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).not.toHaveBeenCalled();
    expect(localStorage.getItem('festie-offline-queue-corrupt')).toBe('{not json');
    await act(async () => {
      await result.current.queueMutation({
        clientId: 'after-corrupt',
        type: 'api',
        url: '/api/crews/abc/polls',
        method: 'POST',
        body: { question: 'Pizza?' },
      });
    });
    const queue = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    expect(queue).toHaveLength(1);
    expect(queue[0].clientId).toBe('after-corrupt');
    localStorage.removeItem('festie-offline-queue-corrupt');
  });

  it('keeps the Idempotency-Key of a sent write that no storage accepted, so Try again cannot create it twice', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await act(async () => {
        await result.current.queueMutation({ clientId: 'e1', idempotencyKey: 'key-sent', maybeSent: true, type: 'api', url: '/crews/abc/expenses', method: 'POST', body: {} });
      });
    } finally {
      setItem.mockRestore();
      error.mockRestore();
    }
    expect(ui.failedSync).toEqual([expect.objectContaining({ clientId: 'e1', idempotencyKey: 'key-sent', maybeSent: true })]);
    // A new edit was made now, not at the Infinity that stands for "newest" while queueing.
    expect(ui.failedSync[0]!.madeAt).toBeLessThanOrEqual(Date.now());
  });

  it('swaps a parent clientId inside a queued child body too, not only its URL', async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await act(async () => {
      await result.current.queueMutation({ clientId: 'tmp-mp-1', type: 'api', url: '/crews/abc/meeting-points', method: 'POST', body: {} });
      await result.current.queueMutation({ clientId: 'st-1', type: 'api', url: '/crews/abc/status', method: 'PUT', body: { status: 'on-my-way', targetMeetingPointId: 'tmp-mp-1' } });
    });
    const apiFn = vi.fn().mockResolvedValueOnce({ id: 'real-mp' }).mockResolvedValueOnce({});
    await act(async () => {
      await result.current.processQueue(apiFn);
    });
    expect(apiFn).toHaveBeenNthCalledWith(2, '/crews/abc/status', expect.objectContaining({ body: { status: 'on-my-way', targetMeetingPointId: 'real-mp' } }));
  });
});
