import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock the offlineQueue module that api.ts uses on the native path, so we can
// assert what gets enqueued without touching storage. Hoisted because api.ts
// imports it statically.
const { enqueueMutation, drainQueue } = vi.hoisted(() => ({
  enqueueMutation: vi.fn(async (_mutation: { clientId: string; idempotencyKey?: string; [key: string]: unknown }) => {}),
  drainQueue: vi.fn(async () => {}),
}));
vi.mock('../offlineQueue', () => ({ enqueueMutation, drainQueue, forgetReplacedFailure: vi.fn(async () => {}) }));

import { api, isOfflineEligible, ApiClientError } from '../api';
import { useUIStore } from '../../stores/uiStore';
import { registerOfflineQueue, type RewriteEntry } from '../offlineQueueRegistry';

const okResponse = (data: unknown) =>
  ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => data,
  }) as unknown as Response;

describe('api offline interception', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    useUIStore.setState({ offlineMode: false });
    fetchSpy = vi.fn(async () => okResponse({ data: { ok: true }, error: null }));
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('isOfflineEligible', () => {
    it('allows profiles and known crew sub-resources', () => {
      expect(isOfflineEligible('/profiles/p1')).toBe(true);
      expect(isOfflineEligible('/crews/c1/meeting-points')).toBe(true);
      expect(isOfflineEligible('/crews/c1/polls')).toBe(true);
      expect(isOfflineEligible('/crews/c1/polls/poll1/vote')).toBe(true);
      expect(isOfflineEligible('/crews/c1/packing')).toBe(true);
      expect(isOfflineEligible('/crews/c1/packing/item1')).toBe(true);
      expect(isOfflineEligible('/crews/c1/rides')).toBe(true);
      expect(isOfflineEligible('/crews/c1/rides/ride1')).toBe(true);
      expect(isOfflineEligible('/crews/c1/expenses')).toBe(true);
      expect(isOfflineEligible('/crews/c1/home-base')).toBe(true);
      expect(isOfflineEligible('/crews/c1/reminders')).toBe(true);
      expect(isOfflineEligible('/ratings/s1/caught')).toBe(true);
      expect(isOfflineEligible('/ratings/s1')).toBe(true);
    });

    it('rejects auth/account/admin/session and unknown crew sub-resources', () => {
      expect(isOfflineEligible('/auth/login')).toBe(false);
      expect(isOfflineEligible('/auth/logout')).toBe(false);
      expect(isOfflineEligible('/account')).toBe(false);
      expect(isOfflineEligible('/admin/festivals')).toBe(false);
      expect(isOfflineEligible('/sessions')).toBe(false);
      expect(isOfflineEligible('/crews/c1/members')).toBe(false);
      expect(isOfflineEligible('/crews')).toBe(false);
      expect(isOfflineEligible('/ratings/festival/f1/extra')).toBe(false);
    });
  });

  describe('offline + eligible → enqueue + synthetic result', () => {
    beforeEach(() => {
      useUIStore.setState({ offlineMode: true });
    });

    it('gives each queued version of a coalesced PUT its own Idempotency-Key', async () => {
      // Same deterministic clientId (one queue entry), two different edits: the server caches a key
      // for 5 min, so reusing it would replay the first edit's response and drop the second.
      await api.put('/profiles/p1', { picks: { s1: 'must' } }, { clientId: 'pick-p1-s1' });
      await api.put('/profiles/p1', { picks: {} }, { clientId: 'pick-p1-s1' });
      const [first, second] = enqueueMutation.mock.calls.map((c) => c[0] as { clientId: string; idempotencyKey?: string });
      expect(first!.clientId).toBe('pick-p1-s1');
      expect(second!.clientId).toBe('pick-p1-s1');
      expect(first!.idempotencyKey).toBeTruthy();
      expect(second!.idempotencyKey).not.toBe(first!.idempotencyKey);
    });

    it('keeps the Idempotency-Key within the server 128-char limit for crew-scoped DELETE', async () => {
      const crewId = '11111111-1111-4111-8111-111111111111';
      const itemId = '22222222-2222-4222-8222-222222222222';
      await api.delete(`/crews/${crewId}/packing/${itemId}`);
      const arg = enqueueMutation.mock.calls[0]![0] as { idempotencyKey?: string };
      expect(arg.idempotencyKey).toBeTruthy();
      expect(arg.idempotencyKey!.length).toBeLessThanOrEqual(128);
    });

    it('keeps the Idempotency-Key within the server 128-char limit for crew-scoped PUT', async () => {
      const crewId = '11111111-1111-4111-8111-111111111111';
      const pointId = '22222222-2222-4222-8222-222222222222';
      await api.put(`/crews/${crewId}/meeting-points/${pointId}`, { label: 'Gate' });
      const arg = enqueueMutation.mock.calls[0]![0] as { idempotencyKey?: string };
      expect(arg.idempotencyKey).toBeTruthy();
      expect(arg.idempotencyKey!.length).toBeLessThanOrEqual(128);
    });

    it('POST queues with a unique clientId and returns optimistic create', async () => {
      const result = await api.post<{ id: string; _optimistic: boolean; title: string }>('/crews/c1/polls', {
        title: 'Where to meet?',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(enqueueMutation).toHaveBeenCalledTimes(1);
      const arg = enqueueMutation.mock.calls[0]![0] as {
        clientId: string;
        method: string;
        url: string;
      };
      expect(arg.method).toBe('POST');
      expect(arg.url).toBe('/crews/c1/polls');
      expect(arg.clientId.startsWith('POST:/crews/c1/polls:')).toBe(true);
      expect(result._optimistic).toBe(true);
      expect(result.id).toBe(arg.clientId);
      expect(result.title).toBe('Where to meet?');
    });

    it('PUT coalesces with a deterministic per-resource clientId', async () => {
      const result = await api.put<{ _optimistic: boolean; picks: unknown }>('/profiles/p1', {
        picks: { s1: 'must' },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      const arg = enqueueMutation.mock.calls[0]![0] as { clientId: string; method: string };
      expect(arg.method).toBe('PUT');
      expect(arg.clientId).toBe('PUT:/profiles/p1');
      expect(result._optimistic).toBe(true);
    });

    it('honors an explicit clientId + offlineLabel option', async () => {
      await api.put('/profiles/p1', { picks: {} }, { clientId: 'pick-p1-s1', offlineLabel: 'Update picks' });
      const arg = enqueueMutation.mock.calls[0]![0] as { clientId: string; label: string };
      expect(arg.clientId).toBe('pick-p1-s1');
      expect(arg.label).toBe('Update picks');
    });

    it('DELETE returns an optimistic ok result', async () => {
      const result = await api.delete<{ ok: boolean; _optimistic: boolean }>('/crews/c1/polls/x');
      expect(fetchSpy).not.toHaveBeenCalled();
      const arg = enqueueMutation.mock.calls[0]![0] as { clientId: string; method: string };
      expect(arg.method).toBe('DELETE');
      expect(arg.clientId).toBe('DELETE:/crews/c1/polls/x');
      expect(result.ok).toBe(true);
      expect(result._optimistic).toBe(true);
    });

    it('queues through the registered web bridge', async () => {
      const queueMutation = vi.fn(async () => {});
      const unregister = registerOfflineQueue({ queueMutation, processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) });
      try {
        await api.post('/crews/c1/polls', { title: 'x' });
        expect(queueMutation).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'api', url: '/crews/c1/polls', method: 'POST' }),
        );
        expect(enqueueMutation).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        unregister();
      }
    });

    it('hands the web bridge a plain-words label naming the change', async () => {
      const queueMutation = vi.fn(async () => {});
      const unregister = registerOfflineQueue({ queueMutation, processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) });
      try {
        await api.post('/crews/c1/meeting-points', { label: 'Main gate' });
        await api.put('/profiles/p1', { picks: {} }, { offlineLabel: 'Update notes' });
        expect(queueMutation).toHaveBeenNthCalledWith(1, expect.objectContaining({ label: 'Add meeting point: Main gate' }));
        expect(queueMutation).toHaveBeenNthCalledWith(2, expect.objectContaining({ label: 'Update notes' }));
      } finally {
        unregister();
      }
    });

    it('hands the web bridge a create and shows its row in the same task, once', async () => {
      let stored!: () => void;
      const queueMutation = vi.fn(() => new Promise<void>((resolve) => (stored = resolve)));
      const unregister = registerOfflineQueue({ queueMutation, processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) });
      const onOptimisticCreate = vi.fn();
      try {
        const create = api.post('/crews/c1/packing', { label: 'Lamp' }, { onOptimisticCreate });
        // No wait above: a reload can only come after this.
        expect(queueMutation).toHaveBeenCalledTimes(1);
        expect(onOptimisticCreate).toHaveBeenCalledWith(expect.objectContaining({ label: 'Lamp', _optimistic: true }));
        stored();
        await create;
        expect(onOptimisticCreate).toHaveBeenCalledTimes(1);
      } finally {
        unregister();
      }
    });

    it('falls back to the native queue once the bridge unregisters', async () => {
      const queueMutation = vi.fn(async () => {});
      registerOfflineQueue({ queueMutation, processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) })();
      await api.post('/crews/c1/polls', { title: 'x' });
      expect(queueMutation).not.toHaveBeenCalled();
      expect(enqueueMutation).toHaveBeenCalledTimes(1);
    });
  });

  describe('does NOT intercept', () => {
    it('offline + ineligible path still fetches (e.g. /auth/login)', async () => {
      useUIStore.setState({ offlineMode: true });
      await api.post('/auth/login', { username: 'a', password: 'b' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(enqueueMutation).not.toHaveBeenCalled();
    });

    it('online + eligible path fetches as normal', async () => {
      useUIStore.setState({ offlineMode: false });
      await api.put('/profiles/p1', { picks: {} });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(enqueueMutation).not.toHaveBeenCalled();
    });

    it('offline POST /profiles with _bypassOfflineQueue fetches (guest merges must not get a queued stub)', async () => {
      useUIStore.setState({ offlineMode: true });
      await api.post('/profiles', { festivalId: 'f1' }, { _bypassOfflineQueue: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(enqueueMutation).not.toHaveBeenCalled();
    });

    it('offline + eligible GET is not queued (GET is not a mutation)', async () => {
      useUIStore.setState({ offlineMode: true });
      await api.get('/profiles/p1');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(enqueueMutation).not.toHaveBeenCalled();
    });
  });

  describe('network failure on a not-yet-detected-offline device (festival case)', () => {
    it('queues an eligible mutation + flips store offline when the fetch rejects', async () => {
      useUIStore.setState({ offlineMode: false }); // navigator says online, but...
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch')); // ...network is dead
      const result = await api.post<{ id: string; _optimistic: boolean }>('/crews/c1/meeting-points', {
        label: 'Main gate',
      });
      // fetch was attempted (offline not known up-front) then the write was rescued.
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(enqueueMutation).toHaveBeenCalledTimes(1);
      expect(result._optimistic).toBe(true);
      expect(useUIStore.getState().offlineMode).toBe(true);
    });

    it('sends the first POST with an Idempotency-Key and re-queues under that same key', async () => {
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await api.post('/crews/c1/meeting-points', { label: 'Main gate' });
      const sentKey = (fetchSpy.mock.calls[0]![1] as { headers: Record<string, string> }).headers['Idempotency-Key'];
      expect(sentKey).toBeTruthy();
      expect(vi.mocked(enqueueMutation).mock.calls[0]![0]!.idempotencyKey).toBe(sentKey);
    });

    it.each([
      ['PUT', () => api.put('/profiles/p1', { pickDeltas: { s1: 'must' } }), 'PUT:/profiles/p1'],
      ['PATCH', () => api.patch('/crews/c1/packing/i1', { packed: true }), 'PATCH:/crews/c1/packing/i1'],
      ['DELETE', () => api.delete('/crews/c1/packing/i1'), 'DELETE:/crews/c1/packing/i1'],
    ])('sends the first %s with its own Idempotency-Key and re-queues under that same key', async (_method, send, clientId) => {
      // A replay under another key would run the write again, over a newer change from another device.
      await send();
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await send();
      const [earlierKey, sentKey] = fetchSpy.mock.calls.map((c) => (c[1] as { headers: Record<string, string> }).headers['Idempotency-Key']);
      expect(sentKey).toBeTruthy();
      expect(sentKey).not.toBe(earlierKey);
      expect(enqueueMutation.mock.calls[0]![0]).toMatchObject({ idempotencyKey: sentKey, clientId });
    });

    it('still throws the network error for an INELIGIBLE mutation (not lost-silently elsewhere)', async () => {
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await expect(api.post('/auth/login', { username: 'a', password: 'b' })).rejects.toMatchObject({
        isNetworkError: true,
      });
      expect(enqueueMutation).not.toHaveBeenCalled();
    });
  });

  describe('edge 5xx on a mutation (origin down behind the tunnel)', () => {
    const httpError = (status: number) =>
      ({
        ok: false,
        status,
        statusText: 'Edge error',
        headers: { get: () => null },
        json: async () => {
          throw new Error('not json');
        },
      }) as unknown as Response;

    it('marks a write queued after the request left as possibly sent, and one queued up front as not', async () => {
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await api.delete('/crews/c1/polls/x');
      useUIStore.setState({ offlineMode: false });
      fetchSpy.mockResolvedValueOnce(httpError(502));
      await api.delete('/crews/c1/polls/y');
      await api.delete('/crews/c1/polls/z'); // offline now, so nothing is sent
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(enqueueMutation.mock.calls.map((c) => c[0].maybeSent)).toEqual([true, true, undefined]);
    });

    it('tells the web bridge that the write may have been sent', async () => {
      const queueMutation = vi.fn(async () => {});
      const unregister = registerOfflineQueue({ queueMutation, processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) });
      try {
        fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await api.delete('/crews/c1/polls/x');
        expect(queueMutation).toHaveBeenCalledWith(expect.objectContaining({ maybeSent: true }));
      } finally {
        unregister();
      }
    });

    it('queues an eligible PUT on 502, returns the optimistic result and flips offline', async () => {
      fetchSpy.mockResolvedValueOnce(httpError(502));
      const result = await api.put<{ _optimistic: boolean }>('/profiles/p1', { pickDeltas: { s1: 'must' } });
      expect(result._optimistic).toBe(true);
      expect(enqueueMutation).toHaveBeenCalledTimes(1);
      expect(useUIStore.getState().offlineMode).toBe(true);
    });

    it('queues an eligible POST on 530 (origin never ran it) under the key already sent', async () => {
      fetchSpy.mockResolvedValueOnce(httpError(530));
      await api.post('/crews/c1/meeting-points', { label: 'Main gate' });
      const sentKey = (fetchSpy.mock.calls[0]![1] as { headers: Record<string, string> }).headers['Idempotency-Key'];
      expect(vi.mocked(enqueueMutation).mock.calls[0]![0]!.idempotencyKey).toBe(sentKey);
    });

    it('does NOT queue a POST on 502: the origin may have committed it already', async () => {
      fetchSpy.mockResolvedValueOnce(httpError(502));
      await expect(api.post('/crews/c1/meeting-points', { label: 'Main gate' })).rejects.toMatchObject({ status: 502 });
      expect(enqueueMutation).not.toHaveBeenCalled();
    });

    it('does NOT queue an ineligible path, or an app 500, or a replay', async () => {
      fetchSpy.mockResolvedValueOnce(httpError(502));
      await expect(api.put('/auth/password', { a: 1 })).rejects.toMatchObject({ status: 502 });
      fetchSpy.mockResolvedValueOnce(httpError(500));
      await expect(api.put('/profiles/p1', { picks: {} })).rejects.toMatchObject({ status: 500 });
      fetchSpy.mockResolvedValueOnce(httpError(502));
      await expect(api.put('/profiles/p1', { picks: {} }, { _bypassOfflineQueue: true })).rejects.toMatchObject({
        status: 502,
      });
      expect(enqueueMutation).not.toHaveBeenCalled();
    });
  });

  describe('enqueue failure (residual E)', () => {
    it('an up-front enqueue throw falls through to the network error, never the raw storage error', async () => {
      useUIStore.setState({ offlineMode: true });
      const storageError = new Error('QuotaExceededError: setItem failed');
      // offlineQueue is mocked, so a rejecting enqueue stands in for storage.setItem throwing.
      enqueueMutation.mockRejectedValue(storageError);
      fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const err = await api.post('/crews/c1/expenses', { amount: 5 }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ApiClientError);
        expect(err).toMatchObject({ isNetworkError: true });
        expect(err).not.toBe(storageError);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith('offline enqueue failed; sending online', storageError);
      } finally {
        enqueueMutation.mockReset();
        enqueueMutation.mockImplementation(async () => {});
        warn.mockRestore();
      }
    });
  });

  describe('auto-recovery: a successful response after a false-offline drains the queue', () => {
    beforeEach(() => {
      Object.defineProperty(navigator, 'onLine', { writable: true, value: true });
    });

    it('flips offline→online and drains on the next successful network request', async () => {
      useUIStore.setState({ offlineMode: true });
      // A GET succeeds (reads still fetch) → reachability proven.
      await api.get('/profiles/p1');
      expect(useUIStore.getState().offlineMode).toBe(false);
      // drain is dispatched via a fire-and-forget dynamic import; let it settle.
      await vi.waitFor(() => expect(drainQueue).toHaveBeenCalledTimes(1));
    });

    it('does NOT flip online when navigator.onLine is false (cold-start offline; cached 200)', async () => {
      Object.defineProperty(navigator, 'onLine', { writable: true, value: false });
      useUIStore.setState({ offlineMode: true });
      await api.get('/profiles/p1'); // a SW-cached 200, but OS says offline
      expect(useUIStore.getState().offlineMode).toBe(true);
      expect(drainQueue).not.toHaveBeenCalled();
    });

    it('refuses the HTTP cache while the browser has no network, and only then', async () => {
      // Firefox would answer with the old list, and the crew store would drop the unsent rows for it.
      await api.get('/crews/c1/packing');
      expect(fetchSpy.mock.lastCall![1]).not.toHaveProperty('cache');
      Object.defineProperty(navigator, 'onLine', { writable: true, value: false });
      await api.get('/crews/c1/packing');
      expect(fetchSpy.mock.lastCall![1]).toMatchObject({ cache: 'no-store' });
    });

    it('does NOT flip online on a response the HTTP cache may have answered (phone in airplane mode)', async () => {
      useUIStore.setState({ offlineMode: true });
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: (name: string) => (name.toLowerCase() === 'cache-control' ? 'public, max-age=300' : null) },
        json: async () => ({ data: {}, error: null }),
      } as unknown as Response);
      await api.get('/auth/providers');
      expect(useUIStore.getState().offlineMode).toBe(true);
    });

    it('does NOT flip online on a /festivals 200 (service-worker StaleWhileRevalidate cache)', async () => {
      useUIStore.setState({ offlineMode: true });
      await api.get('/festivals/forbidden-kingdom-2026'); // can be served from SW cache offline
      expect(useUIStore.getState().offlineMode).toBe(true);
      expect(drainQueue).not.toHaveBeenCalled();
    });
  });
});

/** The real api and the real native queue together, against a stubbed fetch. */
async function loadRealQueue() {
  vi.doUnmock('../offlineQueue');
  vi.resetModules();
  const { api: realApi, configureApi, setAuthToken, clearAuthToken } = await import('../api');
  const queue = await import('../offlineQueue');
  const { useUIStore: ui } = await import('../../stores/uiStore');
  const { resetAllStores } = await import('../../stores/resetStores');
  configureApi({ authMode: 'bearer' });
  await queue.clearQueue();
  ui.setState({ offlineMode: false, pendingSync: 0, failedSync: [] });
  return { api: realApi, configureApi, setAuthToken, clearAuthToken, queue, ui, resetAllStores };
}

/** A fetch that records each request and lets a test hold one of them. */
function recordingFetch() {
  const sent: { method: string; path: string; body: unknown; token: string | undefined }[] = [];
  let release: ((r: Response | Promise<Response>) => void) | null = null;
  let holdNext = false;
  const ok = () => okResponse({ data: { ok: true }, error: null });
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string; headers: Record<string, string> }) => {
    sent.push({
      method: init.method,
      path: url.replace(/^.*\/api\/v1/, ''),
      body: init.body ? JSON.parse(init.body) : undefined,
      token: init.headers.Authorization,
    });
    if (!holdNext) return ok();
    holdNext = false;
    return new Promise<Response>((resolve) => (release = resolve));
  });
  return {
    sent,
    holdNext: () => {
      holdNext = true;
    },
    held: () => vi.waitFor(() => expect(release).not.toBeNull()),
    release: (r: Response = ok()) => {
      release!(r);
      release = null;
    },
    timeOut: () => {
      release!(Promise.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
      release = null;
    },
  };
}

describe('sign-out while a drain is running (account isolation)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never sends the first account\'s queued writes with the next account\'s token', async () => {
    const { api: realApi, setAuthToken, queue, ui, resetAllStores } = await loadRealQueue();
    const net = recordingFetch();
    setAuthToken('A');
    ui.setState({ offlineMode: true });
    await realApi.post('/ratings/s1', { rating: 1 }, { clientId: 'rate-s1' });
    await realApi.post('/ratings/s2', { rating: 1 }, { clientId: 'rate-s2' });
    ui.setState({ offlineMode: false });
    net.holdNext();
    const drain = queue.drainQueue();
    await net.held();

    setAuthToken(null);
    resetAllStores();
    await vi.waitFor(async () => expect(await queue.readQueueRaw()).toEqual([]));
    setAuthToken('B');
    net.release();
    await drain;

    expect(net.sent.map((r) => [r.path, r.token])).toEqual([['/ratings/s1', 'Bearer A']]);
    expect(ui.getState().failedSync).toEqual([]);
  });

  it.each(['a replay', 'a direct write'])('does not resend %s under the next account when its answer is a 401', async (kind) => {
    const { api: realApi, configureApi, setAuthToken, clearAuthToken, queue, ui, resetAllStores } = await loadRealQueue();
    const onUnauthorized = vi.fn(async () => true);
    configureApi({ onUnauthorized });
    const net = recordingFetch();
    const write = () => realApi.put('/crews/c1/status', { status: 'a' }, { clientId: 'status-c1-a' });
    setAuthToken('A');
    if (kind === 'a replay') {
      ui.setState({ offlineMode: true });
      await write();
      ui.setState({ offlineMode: false });
    }
    net.holdNext();
    const request = kind === 'a replay' ? queue.drainQueue() : write().catch((e: unknown) => e);
    await net.held();
    clearAuthToken();
    resetAllStores();
    setAuthToken('B');
    net.release({ ok: false, status: 401, statusText: 'Unauthorized', headers: { get: () => null }, json: async () => ({}) } as unknown as Response);
    await request;
    expect(net.sent.map((r) => r.token)).toEqual(['Bearer A']);
    // The 401 is about A's session, so it must not refresh or end B's.
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not queue a direct write that times out after the next account signed in', async () => {
    const { api: realApi, setAuthToken, clearAuthToken, queue, resetAllStores } = await loadRealQueue();
    const net = recordingFetch();
    setAuthToken('A');
    net.holdNext();
    const request = realApi.put('/crews/c1/status', { status: 'a' }, { clientId: 'status-c1-a' }).catch((e: unknown) => e);
    await net.held();
    clearAuthToken();
    resetAllStores();
    setAuthToken('B');
    net.timeOut();
    expect(await request).toMatchObject({ isNetworkError: true });
    expect(await queue.readQueueRaw()).toEqual([]);
  });
});

describe('an online write while an older one is still queued', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const pick = (set: string, v: string) => ({ pickDeltas: { [set]: v } });
  /** Entries are dropped by age, so let the clock move past the queued one. */
  const tick = () => new Promise((r) => setTimeout(r, 5));

  async function setup() {
    const real = await loadRealQueue();
    const net = recordingFetch();
    /** Queue writes as if offline, then come back online without draining (a 5xx or 429 leaves them held like this). */
    const hold = async (write: () => Promise<unknown>) => {
      real.ui.setState({ offlineMode: true });
      await write();
      real.ui.setState({ offlineMode: false });
      await tick();
    };
    const queuedIds = async () => (await real.queue.readQueueRaw()).map((q) => q.clientId);
    return { ...real, net, hold, queuedIds };
  }

  it('is not undone by a drain that reaches the older value later', async () => {
    const { api: realApi, queue, net, hold } = await setup();
    await hold(async () => {
      await realApi.put('/profiles/p1', pick('s1', 'must'), { clientId: 'pick-p1-s1' });
      await realApi.put('/crews/c1/status', { status: 'old' }, { clientId: 'status-c1-me' });
    });
    net.holdNext();
    const drain = queue.drainQueue();
    await net.held();
    await realApi.put('/crews/c1/status', { status: 'new' }, { clientId: 'status-c1-me' });
    net.release();
    await drain;
    expect(net.sent.filter((r) => r.path === '/crews/c1/status').map((r) => r.body)).toEqual([{ status: 'new' }]);
  });

  it('keeps an edit that was queued after the online write started', async () => {
    const { api: realApi, net, hold, ui, queue } = await setup();
    await hold(() => realApi.put('/crews/c1/status', { status: 'old' }, { clientId: 'status-c1-me' }));
    net.holdNext();
    const direct = realApi.put('/crews/c1/status', { status: 'new' }, { clientId: 'status-c1-me' });
    await net.held();
    ui.setState({ offlineMode: true });
    await tick();
    await realApi.put('/crews/c1/status', { status: 'newest' }, { clientId: 'status-c1-me' });
    net.release();
    await direct;
    await vi.waitFor(async () => expect(await queue.readQueueRaw()).toEqual([]));
    expect(net.sent.map((r) => r.body)).toEqual([{ status: 'new' }, { status: 'newest' }]);
  });

  it.each([
    ['the same thing', '/crews/c1/status', 'status-c1-me', 'status-c1-me'],
    ['another note of the same profile, which carries the whole map', '/profiles/p1', 'note-p1-a', 'note-p1-b'],
  ])('keeps a newer queued edit of %s when the older online write times out', async (_n, path, olderId, newerId) => {
    const { api: realApi, net, ui, queue } = await setup();
    net.holdNext();
    const direct = realApi.put(path, { v: 'old' }, { clientId: olderId });
    await net.held();
    await tick();
    ui.setState({ offlineMode: true });
    await realApi.put(path, { v: 'newer' }, { clientId: newerId });
    net.timeOut();
    await direct;
    expect((await queue.readQueueRaw()).map((q) => q.body)).toEqual([{ v: 'newer' }]);
  });

  it('keeps the note of a rating that times out after newer stars were queued', async () => {
    const { api: realApi, net, ui, queue } = await setup();
    net.holdNext();
    const direct = realApi.post('/ratings/s1', { rating: 4, note: 'x' }, { clientId: 'rate-s1' });
    await net.held();
    await tick();
    ui.setState({ offlineMode: true });
    await realApi.post('/ratings/s1', { rating: 5 }, { clientId: 'rate-s1' });
    const [stars] = await queue.readQueueRaw();
    net.timeOut();
    await direct;
    const [merged, ...others] = await queue.readQueueRaw();
    expect(others).toEqual([]);
    // As new as the stars, under a key that the server cannot have answered yet.
    expect(merged).toMatchObject({ madeAt: stars!.createdAt, maybeSent: false });
    expect(merged!.idempotencyKey).toBeTruthy();
    expect(merged!.idempotencyKey).not.toBe(stars!.idempotencyKey);
    ui.setState({ offlineMode: false });
    await queue.drainQueue();
    expect(net.sent.map((r) => r.body)).toEqual([{ rating: 4, note: 'x' }, { rating: 5, note: 'x' }]);
    expect(await queue.readQueueRaw()).toEqual([]);
    expect(ui.getState().failedSync).toEqual([]);
  });

  describe('a held patch of a row and a newer patch of it, each under its own id', () => {
    const ITEM = '/crews/c1/packing/i1';
    const boom = { ok: false, status: 500, statusText: 'Error', headers: { get: () => null }, json: async () => ({}) } as unknown as Response;

    it.each([
      // [case, held patch, what a later drain still sends]
      ['drops a held patch of the same field', { packed: true }, []],
      ['keeps a held patch that sets another field too', { packed: true, claimed: true }, [{ packed: true, claimed: true }]],
    ] as const)('%s', async (_n, held, left) => {
      const { api: realApi, net, hold, queue } = await setup();
      const patch = (id: string, body: object) => realApi.put(ITEM, body, { clientId: `PUT:${ITEM}:${id}` });

      await hold(() => patch('a', held));
      await patch('b', { packed: false });
      await queue.drainQueue();
      expect(net.sent.map((r) => r.body)).toEqual([{ packed: false }, ...left]);

      // The same, when one drain holds the older patch and sends the newer one.
      net.sent.length = 0;
      await hold(() => patch('c', held));
      await hold(() => patch('d', { packed: false }));
      net.holdNext();
      const drain = queue.drainQueue();
      await net.held();
      net.release(boom);
      await drain;
      await queue.drainQueue();
      expect(net.sent.map((r) => r.body)).toEqual([held, { packed: false }, ...left]);
    });
  });

  it.each([
    // [case, path, older id, older body, newer id, newer body, what the drain may still send]
    ['the same thing', '/crews/c1/status', 'status-c1-me', { status: 'old' }, 'status-c1-me', { status: 'new' }, []],
    ['another note of the same profile', '/profiles/p1', 'note-p1-a', { notes: { a: 'x' } }, 'note-p1-b', { notes: { a: 'x', b: 'y' } }, []],
    ['a whole note map from an older app version', '/profiles/p1', 'note-p1-b', { notes: { a: 'x', b: 'y' } }, 'set-note-p1-a', { noteDeltas: { a: 'new' } }, [{ notes: { a: 'new', b: 'y' } }]],
    ['a note of another set', '/profiles/p1', 'set-note-p1-a', { noteDeltas: { a: 'x' } }, 'set-note-p1-b', { noteDeltas: { b: 'y' } }, [{ noteDeltas: { a: 'x' } }]],
    ['one set of a bulk pick', '/profiles/p1', 'bulk-p1-1', { pickDeltas: { s1: 'must', s2: 'must' } }, 'pick-p1-s1', { pickDeltas: { s1: null } }, [{ pickDeltas: { s2: 'must' } }]],
    ['a rating, except for its note,', '/ratings/s1', 'rate-s1', { rating: 4, note: 'x' }, 'rate-s1', { rating: 5 }, [{ rating: 5, note: 'x' }]],
  ])('does not send an older write of %s that timed out while the newer one was on the wire', async (_n, path, olderId, older, newerId, newer, left) => {
    const { api: realApi, queue, ui } = await setup();
    const sent: unknown[] = [];
    const wire: { answer: (r: Response) => void; fail: (e: Error) => void }[] = [];
    vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      if (sent.length > 2) return Promise.resolve(okResponse({ data: {}, error: null }));
      return new Promise<Response>((answer, fail) => wire.push({ answer, fail }));
    });
    const write = path.startsWith('/ratings/') ? realApi.post : realApi.put;
    const first = write(path, older, { clientId: olderId });
    await vi.waitFor(() => expect(wire).toHaveLength(1));
    await tick();
    const second = write(path, newer, { clientId: newerId });
    await vi.waitFor(() => expect(wire).toHaveLength(2));
    await tick();
    wire[0]!.fail(new TypeError('Network request failed'));
    await first;
    expect(ui.getState().pendingSync).toBe(1);
    wire[1]!.answer(okResponse({ data: {}, error: null }));
    await second;
    await vi.waitFor(async () => expect(await queue.readQueueRaw()).toEqual([]));
    expect(sent).toEqual([older, newer, ...left]);
  });

  const JOIN = 'POST:/crews/join:join-abc';

  it.each([
    // [case, path, older id, older body, newer path, newer id, newer body, what is queued]
    ['nothing when the newer one set the same thing', '/crews/c1/status', 'status-c1-me', { status: 'old' }, '/crews/c1/status', 'status-c1-me', { status: 'new' }, []],
    ['only the picks of a bulk write that the newer one did not set', '/profiles/p1', 'bulk-p1-1', { pickDeltas: { s1: 'must', s2: 'must', s3: 'must' } }, '/profiles/p1', 'bulk-p1-2', { pickDeltas: { s1: null, s3: 'maybe', s4: 'must' } }, [{ pickDeltas: { s2: 'must' } }]],
    ['a rating note that the newer stars did not carry', '/ratings/s1', 'rate-s1', { rating: 4, note: 'x' }, '/ratings/s1', 'rate-s1', { rating: 5 }, [{ rating: 5, note: 'x' }]],
    ['all of it when the newer one set something else', '/crews/c1/status', 'status-c1-me', { status: 'old' }, '/crews/c2/status', 'status-c2-me', { status: 'new' }, [{ status: 'old' }]],
    ['all of it when the newer body can be partial', '/crews/c1/home-base', undefined, { location: 'a' }, '/crews/c1/home-base', undefined, { notes: 'b' }, [{ location: 'a' }]],
    ['a create, whose children need its own replay', '/crews/join', JOIN, { inviteCode: 'abc' }, '/crews/join', JOIN, { inviteCode: 'abc' }, [{ inviteCode: 'abc' }]],
  ])('queues %s, when the older write times out after the newer one succeeded', async (_n, path, olderId, older, newerPath, newerId, newer, left) => {
    const { api: realApi, net, queue, ui } = await setup();
    const write = path.startsWith('/ratings/') || path === '/crews/join' ? realApi.post : realApi.put;
    net.holdNext();
    const first = write(path, older, { clientId: olderId });
    await net.held();
    await tick();
    await write(newerPath, newer, { clientId: newerId });
    net.timeOut();
    expect(await first).toMatchObject({ ...older, _optimistic: true });
    expect((await queue.readQueueRaw()).map((q) => q.body)).toEqual(left);
    expect(ui.getState().pendingSync).toBe(left.length);
  });

  /** Ratings of one set that stay on the wire until the test answers or fails them. */
  async function setupRatings() {
    const real = await setup();
    const wire: { answer: (r: Response) => void; fail: (e: Error) => void }[] = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((answer, fail) => wire.push({ answer, fail })));
    const rate = async (body: object) => {
      const sent = wire.length;
      const request = real.api.post('/ratings/s1', body, { clientId: 'rate-s1' });
      await vi.waitFor(() => expect(wire).toHaveLength(sent + 1));
      await tick();
      return { request };
    };
    return { queue: real.queue, wire, rate };
  }

  it.each([
    ['older', [0, 1]],
    ['newer', [1, 0]],
  ])('keeps the newer of two rating notes that time out after newer stars succeeded, the %s one first', async (_n, order) => {
    const { queue, wire, rate } = await setupRatings();
    const notes = [await rate({ rating: 4, note: 'x' }), await rate({ rating: 3, note: 'y' })];
    const stars = await rate({ rating: 5 });
    wire[2]!.answer(okResponse({ data: {}, error: null }));
    await stars.request;
    for (const i of order) {
      wire[i]!.fail(new TypeError('Network request failed'));
      await notes[i]!.request;
    }
    expect((await queue.readQueueRaw()).map((q) => q.body)).toEqual([{ rating: 5, note: 'y' }]);
  });

  it.each(['before', 'after'])('gives a rating note that timed out the newest stars, also when older stars are answered last, %s the timeout', async (when) => {
    const { queue, wire, rate } = await setupRatings();
    const noted = await rate({ rating: 4, note: 'x' });
    const older = await rate({ rating: 3 });
    const newest = await rate({ rating: 5 });
    wire[2]!.answer(okResponse({ data: {}, error: null }));
    await newest.request;
    const answerOlder = async () => {
      wire[1]!.answer(okResponse({ data: {}, error: null }));
      await older.request;
    };
    if (when === 'before') await answerOlder();
    // No drain: it would send the note, which this test leaves in the queue.
    vi.stubGlobal('navigator', { onLine: false });
    wire[0]!.fail(new TypeError('Network request failed'));
    await noted.request;
    if (when === 'after') await answerOlder();
    const [left, ...others] = await queue.readQueueRaw();
    expect(others).toEqual([]);
    expect(left!.body).toEqual({ rating: 5, note: 'x' });
  });

  it('still replaces an entry that was held from before when the online write times out', async () => {
    const { api: realApi, net, hold, queue } = await setup();
    await hold(() => realApi.put('/crews/c1/status', { status: 'old' }, { clientId: 'status-c1-me' }));
    net.holdNext();
    const direct = realApi.put('/crews/c1/status', { status: 'new' }, { clientId: 'status-c1-me' });
    await net.held();
    net.timeOut();
    await direct;
    expect((await queue.readQueueRaw()).map((q) => q.body)).toEqual([{ status: 'new' }]);
  });

  it('keeps a queued packing claim when another field of the item is written online', async () => {
    const { api: realApi, hold, queuedIds } = await setup();
    await hold(() => realApi.put('/crews/c1/packing/i1', { claimed: true }));
    await realApi.put('/crews/c1/packing/i1', { label: 'Tent' });
    expect(await queuedIds()).toEqual(['PUT:/crews/c1/packing/i1']);
  });

  it('drops the queued rating when the set is un-rated online', async () => {
    const { api: realApi, hold, queuedIds } = await setup();
    await hold(() => realApi.post('/ratings/s1', { rating: 5 }, { clientId: 'rate-s1' }));
    await realApi.delete('/ratings/s1', { clientId: 'rate-s1' });
    expect(await queuedIds()).toEqual([]);
  });

  it('keeps the note of a held rating when only the stars change online', async () => {
    const { api: realApi, queue, net, hold } = await setup();
    await hold(() => realApi.post('/ratings/s1', { rating: 4, note: 'x' }, { clientId: 'rate-s1' }));
    const [held] = await queue.readQueueRaw();
    await realApi.post('/ratings/s1', { rating: 5 }, { clientId: 'rate-s1' });
    const [left] = await queue.readQueueRaw();
    // The server may have answered for the old stars under the old key.
    expect(left!.idempotencyKey).toBeTruthy();
    expect(left!.idempotencyKey).not.toBe(held!.idempotencyKey);
    expect(left!.maybeSent).toBe(false);
    await queue.drainQueue();
    expect(net.sent.map((r) => r.body)).toEqual([{ rating: 5 }, { rating: 5, note: 'x' }]);
    expect(await queue.readQueueRaw()).toEqual([]);
  });

  it.each([
    ['DELETE', undefined],
    ['POST', { rating: 5, note: 'y' }],
    ['POST', { rating: 5, note: '' }],
  ] as const)('drops a held rating with a note after an online %s of %j', async (method, body) => {
    const { api: realApi, hold, queuedIds } = await setup();
    await hold(() => realApi.post('/ratings/s1', { rating: 4, note: 'x' }, { clientId: 'rate-s1' }));
    await (method === 'POST' ? realApi.post('/ratings/s1', body, { clientId: 'rate-s1' }) : realApi.delete('/ratings/s1', { clientId: 'rate-s1' }));
    expect(await queuedIds()).toEqual([]);
  });

  it('drops queued notes of the same profile, because each note write carries the whole map', async () => {
    const { api: realApi, hold, queuedIds } = await setup();
    await hold(async () => {
      await realApi.put('/profiles/p1', { notes: { a: 'x' } }, { clientId: 'note-p1-a' });
      await realApi.put('/profiles/p2', { notes: { a: 'x' } }, { clientId: 'note-p2-a' });
      await realApi.put('/profiles/p1', { reminders: { a: 5 } }, { clientId: 'reminder-p1-a' });
      await realApi.put('/profiles/p1', pick('a', 'must'), { clientId: 'pick-p1-a' });
    });
    await realApi.put('/profiles/p1', { notes: { a: 'x', b: 'y' } }, { clientId: 'note-p1-b' });
    expect(await queuedIds()).toEqual(['note-p2-a', 'reminder-p1-a', 'pick-p1-a']);
  });

  it.each([
    ['PUT', '/profiles/p1', 'bulk-p1-1'],
    ['PUT', '/profiles/p1', 'guest-merge-p1'],
    ['PUT', '/profiles/p1', 'interest-merge-p1-0'],
    ['POST', '/crews/join', 'POST:/crews/join:join-abc'],
  ] as const)('never drops a queued %s %s under %s', async (method, path, clientId) => {
    const { api: realApi, hold, queuedIds } = await setup();
    const write = (body: object) => (method === 'POST' ? realApi.post(path, body, { clientId }) : realApi.put(path, body, { clientId }));
    await hold(() => write(pick('s1', 'must')));
    await write(pick('s2', 'must'));
    expect(await queuedIds()).toEqual([clientId]);
  });

  it('drops through the web bridge when one is registered', async () => {
    const { api: realApi, ui } = await setup();
    const { registerOfflineQueue: register } = await import('../offlineQueueRegistry');
    const rewrite = vi.fn(async (_update: RewriteEntry) => [] as string[]);
    const unregister = register({ queueMutation: vi.fn(async () => {}), processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite });
    try {
      ui.setState({ pendingSync: 1 });
      await realApi.put('/crews/c1/status', { status: 'new' }, { clientId: 'status-c1-me' });
      const update = rewrite.mock.calls[0]![0];
      expect(update({ clientId: 'status-c1-me', createdAt: Date.now() - 1000 })).toBeNull();
      const newer = { clientId: 'status-c1-me', createdAt: Date.now() + 1000 };
      expect(update(newer)).toBe(newer);
      const other = { clientId: 'status-c2-me', createdAt: Date.now() - 1000 };
      expect(update(other)).toBe(other);
    } finally {
      unregister();
    }
  });
});

describe('a newer write of something in the failed list', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const HOME = '/crews/c1/home-base';
  const ITEM = '/crews/c1/packing/i1';

  it.each([
    // [case, queued offline or sent online, clientId option, path, failed body, new body, still listed]
    ['a queued edit of every field', true, undefined, HOME, { location: 'old' }, { location: 'new' }, false],
    ['a sent edit of every field', false, undefined, HOME, { location: 'old' }, { location: 'new' }, false],
    ['an explicit-id value without an optional field', false, 'status-c1-me', '/crews/c1/status', { status: 'a', note: 'x' }, { status: 'b' }, false],
    ['a queued edit of another field', true, undefined, ITEM, { claimed: true }, { label: 'Tent' }, true],
    ['a sent edit of another field', false, undefined, ITEM, { claimed: true }, { label: 'Tent' }, true],
    ['a merge that names other picks', true, 'guest-merge-p1', '/profiles/p1', { pickDeltas: { a: 'must' } }, { pickDeltas: { b: 'must' } }, true],
  ] as const)('%s decides whether the failed row stays', async (_n, offline, clientId, path, failedBody, body, listed) => {
    const { api: realApi, queue, ui } = await loadRealQueue();
    recordingFetch();
    const failedId = clientId ?? `PUT:${path}`;
    queue.surfaceFailedSync({ clientId: failedId, label: 'x', method: 'PUT', url: path, body: failedBody, error: 'x', at: 1 });
    ui.setState({ offlineMode: offline });
    await realApi.put(path, body, clientId ? { clientId } : {});
    expect(ui.getState().failedSync.map((f) => f.clientId)).toEqual(listed ? [failedId] : []);
  });

  const EXPENSES = '/crews/c1/expenses';
  const pickOf = (set: string) => ({ pickDeltas: { [set]: 'must' } });

  it.each([
    // [case, method, failed id, failed path, failed body, new id, new path, new body, still listed]
    ['a patch of the same field', 'PUT', `PUT:${ITEM}:a`, ITEM, { label: 'old' }, `PUT:${ITEM}:b`, ITEM, { label: 'new', packed: true }, false],
    ['a patch of only some of its fields', 'PUT', `PUT:${ITEM}:a`, ITEM, { label: 'old', claimed: true }, `PUT:${ITEM}:b`, ITEM, { label: 'new' }, true],
    ['a patch of another item', 'PUT', `PUT:${ITEM}2:a`, `${ITEM}2`, { label: 'old' }, `PUT:${ITEM}:b`, ITEM, { label: 'new' }, true],
    ['another expense', 'POST', `POST:${EXPENSES}:a`, EXPENSES, { amount: 5 }, `POST:${EXPENSES}:b`, EXPENSES, { amount: 9 }, true],
    ['a pick of another set', 'PUT', 'pick-p1-s1', '/profiles/p1', pickOf('s1'), 'pick-p1-s2', '/profiles/p1', pickOf('s2'), true],
    ['a note of another set', 'PUT', 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'x' } }, 'set-note-p1-b', '/profiles/p1', { noteDeltas: { b: 'y' } }, true],
    ['a note of the same set', 'PUT', 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'x' } }, 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'y' } }, false],
    ['a note typed over the failed text', 'PUT', 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'x' }, noteBases: { a: [''] } }, 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'y' }, noteBases: { a: ['', 'x'] } }, false],
    ['a note typed over another text, which never held the failed one', 'PUT', 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'x' }, noteBases: { a: [''] } }, 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'y' }, noteBases: { a: ['phone'] } }, true],
    ['a reminder of another set', 'PUT', 'set-reminder-p1-a', '/profiles/p1', { reminderDeltas: { a: 5 } }, 'set-reminder-p1-b', '/profiles/p1', { reminderDeltas: { b: 5 } }, true],
    ['a whole note map from an older app version', 'PUT', 'note-p1-a', '/profiles/p1', { notes: { a: 'x', b: 'y' } }, 'set-note-p1-a', '/profiles/p1', { noteDeltas: { a: 'z' } }, true],
  ] as const)('that is %s, under its own id, decides whether the failed row stays', async (_n, method, failedId, failedPath, failedBody, clientId, path, body, listed) => {
    for (const offline of [true, false]) {
      const { api: realApi, queue, ui } = await loadRealQueue();
      recordingFetch();
      queue.surfaceFailedSync({ clientId: failedId, label: 'x', method, url: failedPath, body: failedBody, error: 'x', at: 1 });
      ui.setState({ offlineMode: offline });
      await (method === 'POST' ? realApi.post(path, body, { clientId }) : realApi.put(path, body, { clientId }));
      expect(ui.getState().failedSync.map((f) => f.clientId)).toEqual(listed ? [failedId] : []);
    }
  });

  it.each([
    ['note', true],
    ['note', false],
    ['reminder', true],
    ['reminder', false],
  ] as const)('of a %s forgets the failed one of another set in the same profile only (queued: %s)', async (kind, offline) => {
    const { api: realApi, queue, ui } = await loadRealQueue();
    recordingFetch();
    const other = kind === 'note' ? 'reminder' : 'note';
    for (const [clientId, url] of [[`${kind}-p1-a`, '/profiles/p1'], [`${kind}-p2-a`, '/profiles/p2'], [`${other}-p1-a`, '/profiles/p1']] as const) {
      queue.surfaceFailedSync({ clientId, label: 'x', method: 'PUT', url, body: { [`${clientId.split('-')[0]}s`]: { a: 1 } }, error: 'x', at: 1 });
    }
    ui.setState({ offlineMode: offline });
    await realApi.put('/profiles/p1', { [`${kind}s`]: { a: 1, b: 2 } }, { clientId: `${kind}-p1-b` });
    expect(ui.getState().failedSync.map((f) => f.clientId)).toEqual([`${kind}-p2-a`, `${other}-p1-a`]);
  });

  describe('that rates a set whose failed rating has a note', () => {
    const NOTED = { clientId: 'rate-s1', label: 'x', method: 'POST', url: '/ratings/s1', body: { rating: 4, note: 'great closer' }, error: 'x', at: 1, idempotencyKey: 'old-key', maybeSent: true };

    it.each([
      ['new stars', true, 'POST', { rating: 5 }, { rating: 5, note: 'great closer' }],
      ['new stars', false, 'POST', { rating: 5 }, { rating: 5, note: 'great closer' }],
      ['a new note', false, 'POST', { rating: 5, note: 'meh' }, null],
      ['a cleared note', false, 'POST', { rating: 5, note: '' }, null],
      ['no rating', true, 'DELETE', undefined, null],
      ['no rating', false, 'DELETE', undefined, null],
    ] as const)('with %s (queued: %s) keeps only a note that never reached the server', async (_n, offline, method, body, left) => {
      const { api: realApi, queue, ui } = await loadRealQueue();
      const net = recordingFetch();
      await queue.clearPersistedFailed();
      queue.surfaceFailedSync(NOTED);
      ui.setState({ offlineMode: offline });
      await (method === 'POST' ? realApi.post('/ratings/s1', body, { clientId: 'rate-s1' }) : realApi.delete('/ratings/s1', { clientId: 'rate-s1' }));
      expect(ui.getState().failedSync.map((f) => f.body)).toEqual(left ? [left] : []);
      if (!left) return;

      // The stored copy changed too, and Try again must not reuse a key the server may have answered for the old stars.
      ui.setState({ offlineMode: false, failedSync: [] });
      await queue.drainQueue();
      await queue.hydrateFailedSync();
      const [row] = ui.getState().failedSync as (typeof NOTED)[];
      expect(row!.body).toEqual(left);
      expect(queue.retryIdempotencyKey(row!)).not.toBe('old-key');
      await queue.retryFailed(row!);
      expect(net.sent.at(-1)!.body).toEqual(left);
      expect(ui.getState().failedSync).toEqual([]);
    });

    it('keeps the note when the queued new stars fail too', async () => {
      const { api: realApi, queue, ui } = await loadRealQueue();
      queue.surfaceFailedSync(NOTED);
      ui.setState({ offlineMode: true });
      await realApi.post('/ratings/s1', { rating: 5 }, { clientId: 'rate-s1' });
      ui.setState({ offlineMode: false });
      vi.stubGlobal('fetch', async () => ({ ok: false, status: 403, statusText: 'Forbidden', headers: { get: () => null }, json: async () => ({}) }));
      await queue.drainQueue();
      expect(ui.getState().failedSync.map((f) => f.body)).toEqual([{ rating: 5, note: 'great closer' }]);
    });
  });

  it('keeps the failed row when the web queue could not store the newer write', async () => {
    const { api: realApi, queue, ui } = await loadRealQueue();
    const { registerOfflineQueue: register } = await import('../offlineQueueRegistry');
    const unregister = register({ queueMutation: vi.fn(async () => null), processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite: vi.fn(async () => []) });
    try {
      queue.surfaceFailedSync({ clientId: `PUT:${HOME}`, label: 'x', method: 'PUT', url: HOME, body: { location: 'new' }, error: 'storage full', at: 1 });
      ui.setState({ offlineMode: true });
      await realApi.put(HOME, { location: 'new' });
      expect(ui.getState().failedSync).toHaveLength(1);
    } finally {
      unregister();
    }
  });

  it('a pick saved online drops the older one another tab queued, without waiting for the browser database', async () => {
    const { api: realApi, ui } = await loadRealQueue();
    recordingFetch();
    const { registerOfflineQueue: register } = await import('../offlineQueueRegistry');
    const rewrite = vi.fn((_update: RewriteEntry) => new Promise<string[]>(() => {}));
    const unregister = register({ queueMutation: vi.fn(async () => null), processQueue: vi.fn(async () => {}), discard: vi.fn(async () => []), rewrite });
    try {
      expect(ui.getState().pendingSync).toBe(0);
      const clientId = 'pick-p1-s1';
      await realApi.put('/profiles/p1', { pickDeltas: { s1: 'want' } }, { clientId });
      expect(rewrite).toHaveBeenCalledTimes(1);
      const [update] = rewrite.mock.calls[0]!;
      const older = { clientId, url: '/profiles/p1', method: 'PUT', body: { pickDeltas: { s1: 'must' } }, createdAt: Date.now() - 1000 };
      expect(update(older)).toBeNull();
      expect(update({ ...older, createdAt: Date.now() + 1000 })).not.toBeNull();
    } finally {
      unregister();
    }
  });

  it('keeps a failed create after the same create was sent online, because its queued children still need the retry', async () => {
    const { api: realApi, queue, ui } = await loadRealQueue();
    recordingFetch();
    const clientId = 'POST:/profiles:join-f1';
    queue.surfaceFailedSync({ clientId, label: 'x', method: 'POST', url: '/profiles', body: { festivalId: 'f1' }, error: 'x', at: 1 });
    await realApi.post('/profiles', { festivalId: 'f1' }, { clientId });
    expect(ui.getState().failedSync).toHaveLength(1);
  });
});
