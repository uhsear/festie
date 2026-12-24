import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryObserver } from '@tanstack/react-query';
import type { User } from '@festie/shared';
import { getOfflineQueue } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { rowKey, settledHere } from '@festie/shared/utils/inFlightRows';
import { createTestQueryClient, queryClientWrapper } from '../test-utils';

type OnSent = (sent: { url: string; method: string; created?: { clientId: string; id: string } }) => void;
const processQueue = vi.fn<(adapter: unknown, socket: unknown, onSent?: OnSent) => Promise<void>>();

vi.mock('./useOfflineQueue', () => ({
  useOfflineQueue: () => ({ queueMutation: vi.fn(), processQueue }),
}));
const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('@festie/shared/services', async (importActual) => {
  const actual = await importActual<typeof import('@festie/shared/services')>();
  return { registerOfflineQueue: actual.registerOfflineQueue, getOfflineQueue: actual.getOfflineQueue, api };
});

import { useOfflineQueueBridge, queryKeysForSentUrl } from './useOfflineQueueBridge';

describe('queryKeysForSentUrl', () => {
  it('maps crew expense writes to the expense lists of that crew', () => {
    expect(queryKeysForSentUrl('/crews/c1/expenses')).toEqual([
      ['expenses', 'c1'],
      ['expense-balances', 'c1'],
      ['settlement-plan', 'c1'],
    ]);
  });

  it('maps polls and meeting points, ignores everything else', () => {
    expect(queryKeysForSentUrl('/crews/c1/polls/p9/vote')).toEqual([['polls', 'c1']]);
    expect(queryKeysForSentUrl('/api/v1/crews/c1/meeting-points?x=1')).toEqual([['meeting-points', 'c1']]);
    expect(queryKeysForSentUrl('/profiles/p1/picks')).toEqual([]);
    expect(queryKeysForSentUrl('/crews/c1/sos')).toEqual([]);
  });
});

describe('useOfflineQueueBridge post-send invalidation', () => {
  beforeEach(() => {
    processQueue.mockReset().mockResolvedValue(undefined);
  });

  it('invalidates the affected crew lists once, after the drain settles', async () => {
    const queryClient = createTestQueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    const { result } = renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper(queryClient) });

    processQueue.mockImplementationOnce(async (_adapter, _socket, onSent) => {
      onSent!({ url: '/crews/c1/expenses', method: 'POST' });
      onSent!({ url: '/profiles/p1/picks', method: 'PUT' });
      expect(spy).not.toHaveBeenCalled();
    });
    await result.current.processQueue();

    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['expenses', 'c1'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['expense-balances', 'c1'] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['settlement-plan', 'c1'] });
  });

  it('invalidates what was sent even when the drain rejects, and rethrows', async () => {
    const queryClient = createTestQueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    const { result } = renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper(queryClient) });

    processQueue.mockImplementationOnce(async (_adapter, _socket, onSent) => {
      onSent!({ url: '/crews/c1/polls/p1/vote', method: 'POST' });
      throw new Error('drain failed');
    });
    await expect(result.current.processQueue()).rejects.toThrow('drain failed');

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['polls', 'c1'] });
  });

  it('marks a replayed create as settled here, so its socket echo does not reload the lists again', async () => {
    const { result } = renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper() });
    processQueue.mockImplementationOnce(async (_adapter, _socket, onSent) => {
      onSent!({ url: '/crews/c1/expenses', method: 'POST', created: { clientId: 'tmp-e1', id: 'bridge-e1' } });
      onSent!({ url: '/crews/c1/expenses/e2', method: 'PUT' });
    });
    await result.current.processQueue();
    expect(settledHere('bridge-e1')).toBe(true);
    expect(settledHere('e2')).toBe(false);
    // The queued row and the server row are one list item to React.
    expect(rowKey({ id: 'bridge-e1' })).toBe('tmp-e1');
  });

  it('does not invalidate when nothing was sent', async () => {
    const queryClient = createTestQueryClient();
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    const { result } = renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper(queryClient) });

    await result.current.processQueue();
    expect(spy).not.toHaveBeenCalled();
  });

  it('starts one fetch per active crew list for a drain of 5 queued expenses', async () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const fetchCount = { expenses: 0, balances: 0, plan: 0 };
    const observers = [
      new QueryObserver(queryClient, { queryKey: ['expenses', 'c1'], queryFn: async () => ++fetchCount.expenses, staleTime: 60_000 }),
      new QueryObserver(queryClient, { queryKey: ['expense-balances', 'c1'], queryFn: async () => ++fetchCount.balances, staleTime: 60_000 }),
      new QueryObserver(queryClient, { queryKey: ['settlement-plan', 'c1'], queryFn: async () => ++fetchCount.plan, staleTime: 60_000 }),
    ];
    const unsubscribe = observers.map((o) => o.subscribe(() => {}));
    await vi.waitFor(() => expect(fetchCount).toEqual({ expenses: 1, balances: 1, plan: 1 }));

    const { result } = renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper(queryClient) });
    processQueue.mockImplementationOnce(async (_adapter, _socket, onSent) => {
      for (let i = 0; i < 5; i++) {
        onSent!({ url: '/crews/c1/expenses', method: 'POST' });
        await Promise.resolve();
      }
    });
    await result.current.processQueue();
    await vi.waitFor(() => expect(fetchCount).toEqual({ expenses: 2, balances: 2, plan: 2 }));
    await new Promise((r) => setTimeout(r, 20));

    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(fetchCount).toEqual({ expenses: 2, balances: 2, plan: 2 });
    unsubscribe.forEach((u) => u());
  });
});

type Adapter = (url: string, init: { method?: string; body?: unknown; idempotencyKey?: string }) => Promise<unknown>;

describe('useOfflineQueueBridge replay adapter', () => {
  beforeEach(() => {
    processQueue.mockReset().mockResolvedValue(undefined);
    for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ id: 'real-1' });
  });

  async function getAdapter(): Promise<Adapter> {
    const wrapper = queryClientWrapper();
    const { result } = renderHook(() => useOfflineQueueBridge(), { wrapper });
    await result.current.processQueue();
    return processQueue.mock.calls.at(-1)![0] as Adapter;
  }

  const expected = { _bypassOfflineQueue: true, headers: { 'Idempotency-Key': 'k1' } };

  it('sends POST and PUT/PATCH with the bypass flag and the Idempotency-Key, and returns the api result', async () => {
    const adapter = await getAdapter();
    await expect(adapter('/crews/c1/expenses', { method: 'POST', body: { a: 1 }, idempotencyKey: 'k1' })).resolves.toEqual({
      id: 'real-1',
    });
    expect(api.post).toHaveBeenCalledWith('/crews/c1/expenses', { a: 1 }, expected);
    await adapter('/crews/c1/polls/p1', { method: 'put', body: { b: 2 }, idempotencyKey: 'k1' });
    expect(api.put).toHaveBeenCalledWith('/crews/c1/polls/p1', { b: 2 }, expected);
    await adapter('/crews/c1/polls/p1', { method: 'PATCH', body: { c: 3 }, idempotencyKey: 'k1' });
    expect(api.patch).toHaveBeenCalledWith('/crews/c1/polls/p1', { c: 3 }, expected);
  });

  it('sends DELETE with the bypass flag and the Idempotency-Key', async () => {
    const adapter = await getAdapter();
    await adapter('/crews/c1/meeting-points/m1', { method: 'DELETE', idempotencyKey: 'k1' });
    expect(api.delete).toHaveBeenCalledWith('/crews/c1/meeting-points/m1', expected);
  });

  it('still bypasses the offline queue when no key is given', async () => {
    const adapter = await getAdapter();
    await adapter('/crews/c1/expenses', { body: { a: 1 } });
    expect(api.post).toHaveBeenCalledWith('/crews/c1/expenses', { a: 1 }, { _bypassOfflineQueue: true });
  });
});

describe('useOfflineQueueBridge drain triggers', () => {
  // A block body: the persisted store's setState returns a promise, which would turn this into an async act.
  const signIn = (id: string | null) => act(() => {
    useAuthStore.setState({ user: id ? ({ id } as User) : null });
  });
  beforeEach(() => {
    processQueue.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => signIn(null));

  it('drains on mount for a signed-in user, and not for a guest', () => {
    renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper() }).unmount();
    expect(processQueue).not.toHaveBeenCalled();
    signIn('u1');
    renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper() });
    expect(processQueue).toHaveBeenCalledTimes(1);
  });

  it('drains when a user signs in after the session expired, not when it ends', () => {
    signIn('u1');
    renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper() });
    signIn(null);
    expect(processQueue).toHaveBeenCalledTimes(1);
    signIn('u1');
    expect(processQueue).toHaveBeenCalledTimes(2);
  });
});

describe('useOfflineQueueBridge registration', () => {
  it('registers the bridge for api while mounted and unregisters on unmount', () => {
    const { result, unmount } = renderHook(() => useOfflineQueueBridge(), { wrapper: queryClientWrapper() });
    expect(getOfflineQueue()).toBe(result.current);
    unmount();
    expect(getOfflineQueue()).toBeNull();
  });
});
