import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useFestivalDataStore } from './festivalDataStore';
import { useAuthStore } from './authStore';
import { useUIStore } from './uiStore';
import { drainQueue, type QueuedMutation } from '../services/offlineQueue';
import { getStorage } from '../platform/storage';
import type { Festival, Profile } from '../types/domain';

// Real api.ts and RN queue: a queued pick write carries only its delta, and the old-server
// fallback rebuilds the whole map from the store's current profile at resend time.
const QUEUE_KEY = 'festie-offline-queue';

const reply = (status: number, error?: { code: string; message: string }) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'x',
    headers: { get: () => null },
    json: async () => (error ? { data: null, error } : { data: { id: 'prof-1' }, error: null }),
  }) as unknown as Response;

const OLD_SERVER = reply(400, { code: 'VALIDATION_ERROR', message: 'At least one field required' });

describe('queued pick writes against a server without pick deltas', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  const queued = (): QueuedMutation[] => JSON.parse((getStorage().getItem(QUEUE_KEY) as string | null) ?? '[]');
  const sentBodies = () => fetchSpy.mock.calls.map(([, init]) => JSON.parse((init as { body: string }).body));

  beforeEach(() => {
    getStorage().removeItem(QUEUE_KEY);
    useUIStore.setState({ offlineMode: true, pendingSync: 0, failedSync: [] });
    useAuthStore.setState({ user: { id: 'u1', username: 'a' } } as never);
    useFestivalDataStore.setState({
      currentFestivalId: 'fest-1',
      currentFestival: { id: 'fest-1', name: 'F' } as Festival,
      currentProfile: { id: 'prof-1', userId: 'u1', festivalId: 'fest-1', picks: { s1: 'must' }, notes: {}, reminders: {}, updatedAt: 'x' } as Profile,
    });
    fetchSpy = vi.fn(async (_url: string, init: { body: string }) => (JSON.parse(init.body).picks ? reply(200) : OLD_SERVER));
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('queues deltas only, then resends each as the current local map in queue order', async () => {
    await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 's2', priority: 'maybe' });
    await useFestivalDataStore.getState().removePick('fest-1', 's1');

    expect(queued().map((q) => q.body)).toEqual([{ pickDeltas: { s2: 'maybe' } }, { pickDeltas: { s1: null } }]);

    useUIStore.setState({ offlineMode: false });
    await drainQueue();

    expect(sentBodies()).toEqual([
      { pickDeltas: { s2: 'maybe' } },
      { picks: { s2: 'maybe' } },
      { pickDeltas: { s1: null } },
      { picks: { s2: 'maybe' } },
    ]);
    expect(queued()).toEqual([]);
    expect(useUIStore.getState().failedSync).toEqual([]);
  });

  it('keeps the queued set when a reload replaced the local picks before the drain', async () => {
    await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 's2', priority: 'maybe' });
    const profile = useFestivalDataStore.getState().currentProfile!;
    useFestivalDataStore.setState({ currentProfile: { ...profile, picks: { s1: 'must' } } });

    useUIStore.setState({ offlineMode: false });
    await drainQueue();

    expect(sentBodies()[1]).toEqual({ picks: { s1: 'must', s2: 'maybe' } });
    expect(queued()).toEqual([]);
  });

  it('surfaces the write instead of guessing when the profile is no longer loaded', async () => {
    await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 's2', priority: 'maybe' });
    useFestivalDataStore.setState({ currentProfile: null });

    useUIStore.setState({ offlineMode: false });
    await drainQueue();

    expect(sentBodies()).toEqual([{ pickDeltas: { s2: 'maybe' } }]);
    expect(queued()).toEqual([]);
    expect(useUIStore.getState().failedSync.map((f) => f.clientId)).toEqual(['pick-prof-1-s2']);
  });
});
