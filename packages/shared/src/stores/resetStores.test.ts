import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { resetAllStores } from './resetStores';
import { useCrewStore } from './crewStore';
import { useUIStore } from './uiStore';
import { useFestivalDataStore } from './festivalDataStore';
import { useFestivalUIStore } from './festivalUIStore';
import { useFestivalModeStore } from './festivalModeStore';
import { useLiveLocationStore } from './liveLocationStore';
import { useInboxStore } from './inboxStore';
import { useOfflineReadinessStore } from './offlineReadinessStore';
import { useNotificationPrefsStore, DEFAULT_NOTIFICATION_PREFS } from './notificationPrefsStore';
import { useModerationStore } from './moderationStore';
import { useFollowStore } from './followStore';
import { useAuthStore } from './authStore';
import { api } from '../services/api';
import { drainQueue, enqueueMutation, readQueueRaw, retryFailed } from '../services/offlineQueue';
import { OFFLINE_FAILED_KEY } from '../services/offlineQueueKeys';
import { registerOfflineQueue, type PendingEntry } from '../services/offlineQueueRegistry';
import { getStorage } from '../platform/storage';
import * as ratings from '../services/ratings';

describe('resetAllStores', () => {
  beforeEach(() => {
    // Dirty all stores with non-default values
    useFestivalDataStore.setState({
      festivals: [{ id: 'f1' } as any],
      currentFestivalId: 'f1',
      currentFestival: { id: 'f1' } as any,
      currentProfile: { id: 'p1' } as any,
      allProfiles: [{ id: 'p1' } as any],
      sets: [{ id: 's1' } as any],
      stages: [{ id: 'st1' } as any],
      days: [{ id: 'd1' } as any],
      error: 'some error',
      guestPicks: { f1: { s1: 'must' } },
      guestInterests: { f1: { e1: { state: 'open' } } },
    });
    useFestivalUIStore.setState({
      selectedDay: 3,
      activeStages: ['st1', 'st2'],
      searchQuery: 'test',
      viewAsProfileId: 'p2',
      byFestival: {
        f1: { view: 'grid', activeStages: [], onlyMine: false, searchQuery: '', hiddenDays: [], dismissedPhase: null, groupBy: null },
      },
    });
    useCrewStore.setState({
      crews: [{ id: 'c1' } as any],
      activeCrew: { id: 'c1' } as any,
      crewMembers: [{ id: 'cm1' } as any],
      crewOverlap: { s1: {} as any },
      crewLoading: true,
      error: 'crew error',
    });
    useUIStore.setState({
      detailSet: { id: 'ds1' } as any,
      connected: true,
      offlineMode: true,
      pendingSync: 5,
      failedSync: [{ clientId: 'x', label: 'test', method: 'PUT', url: '/x', error: 'err', at: 1 }],
      onlineUsers: [{ id: 'u1' } as any],
      crewBadgeSeen: { c1: { pollIds: ['p1'], balanceCents: 100 } },
    });
    useInboxStore.setState({ items: [{ id: 'n1' } as any], seenAt: '2026-01-01T00:00:00Z', loaded: true });
    useLiveLocationStore.getState().startSharing('crew-1');
    useLiveLocationStore.getState().beginShare('crew-1', '2026-06-06T14:00:00.000Z', false);
    useFestivalModeStore.setState({ lowPowerMode: true });
    useModerationStore.setState({ blockedUserIds: ['u9'], loaded: true });
    useOfflineReadinessStore.setState({
      byFestival: {
        'fest-1': {
          schedule: { status: 'ready', syncedAt: 1 },
          picks: { status: 'ready', syncedAt: 1 },
          crew: { status: 'ready', syncedAt: 1 },
          weather: { status: 'ready', syncedAt: 1 },
          art: { status: 'ready', syncedAt: 1 },
        },
      },
      downloadingFestivalId: 'fest-1',
    });
    useNotificationPrefsStore.setState({
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, setReminders: false, dndStart: '23:00', dndEnd: '08:00' },
      loaded: true,
      isLoading: false,
      error: 'stale error',
    });
  });

  it('resets festivalDataStore to defaults', () => {
    resetAllStores();
    const state = useFestivalDataStore.getState();
    expect(state.festivals).toEqual([]);
    expect(state.currentFestivalId).toBeNull();
    expect(state.currentFestival).toBeNull();
    expect(state.currentProfile).toBeNull();
    expect(state.allProfiles).toEqual([]);
    expect(state.sets).toEqual([]);
    expect(state.stages).toEqual([]);
    expect(state.days).toEqual([]);
    expect(state.error).toBeNull();
    expect(state.guestPicks).toEqual({});
    expect(state.guestInterests).toEqual({});
  });

  it('resets festivalUIStore to defaults', () => {
    resetAllStores();
    const state = useFestivalUIStore.getState();
    expect(state.selectedDay).toBe(0);
    expect(state.activeStages).toEqual([]);
    expect(state.searchQuery).toBe('');
    expect(state.byFestival).toEqual({});
    expect(state.viewAsProfileId).toBeNull();
  });

  it('resets crewStore to defaults', () => {
    resetAllStores();
    const state = useCrewStore.getState();
    expect(state.crews).toEqual([]);
    expect(state.activeCrew).toBeNull();
    expect(state.crewMembers).toEqual([]);
    expect(state.crewOverlap).toEqual({});
    expect(state.crewLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  it('clears every per-crew field so the next account does not inherit it', () => {
    useCrewStore.setState({
      crewDays: [{ userId: 'u2', dayIndex: 0, answer: 'no' }],
      crewDaysLoaded: true,
      expenseCurrency: 'EUR',
      activityNextCursor: 'cursor-1',
      sectionStatus: { polls: 'loaded', meetingPoints: 'loaded', packing: 'loaded', rides: 'loaded', expenses: 'loaded' },
      loadError: 'Failed to load crew',
      unsentPayments: [{ id: 'pay-1' } as any],
    });
    resetAllStores();
    expect(useCrewStore.getState()).toMatchObject({
      unsentPayments: [],
      crewDays: [],
      crewDaysLoaded: false,
      expenseCurrency: 'USD',
      activityNextCursor: null,
      sectionStatus: { polls: 'idle', meetingPoints: 'idle', packing: 'idle', rides: 'idle', expenses: 'idle' },
      loadError: null,
    });
  });

  it('resets uiStore to defaults (including failedSync)', () => {
    resetAllStores();
    const state = useUIStore.getState();
    expect(state.detailSet).toBeNull();
    expect(state.connected).toBe(false);
    expect(state.offlineMode).toBe(false);
    expect(state.pendingSync).toBe(0);
    expect(state.failedSync).toEqual([]);
    expect(state.onlineUsers).toEqual([]);
  });

  it('resets liveLocationStore to defaults', () => {
    expect(useLiveLocationStore.getState().sharingCrewId).toBe('crew-1');
    resetAllStores();
    const state = useLiveLocationStore.getState();
    expect(state.sharingCrewId).toBeNull();
    expect(state.shareIntent).toBeNull();
    expect(state.crewId).toBeNull();
    expect(state.peers).toEqual({});
    expect(state.activeSosList).toEqual([]);
  });

  it('resets festivalModeStore to defaults', () => {
    resetAllStores();
    const state = useFestivalModeStore.getState();
    // lowPowerMode must reset too, or user A's power preference leaks to user B
    // on a shared device (persisted by festivalModeStore's partialize).
    expect(state.lowPowerMode).toBe(false);
  });

  it('resets offlineReadinessStore.byFestival to defaults', () => {
    resetAllStores();
    const state = useOfflineReadinessStore.getState();
    expect(state.byFestival).toEqual({});
    expect(state.downloadingFestivalId).toBeNull();
  });

  it('resets notificationPrefsStore to defaults', () => {
    resetAllStores();
    const state = useNotificationPrefsStore.getState();
    expect(state.prefs).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(state.loaded).toBe(false);
    expect(state.error).toBeNull();
  });

  it('clears the blocked-user list so the next account does not inherit it', () => {
    resetAllStores();
    expect(useModerationStore.getState().blockedUserIds).toEqual([]);
    expect(useModerationStore.getState().loaded).toBe(false);
  });

  it('clears crewBadgeSeen and the inbox', () => {
    resetAllStores();
    expect(useUIStore.getState().crewBadgeSeen).toEqual({});
    const inbox = useInboxStore.getState();
    expect(inbox.items).toEqual([]);
    expect(inbox.seenAt).toBeNull();
    expect(inbox.loaded).toBe(false);
  });

  it('forgets the verification link send', () => {
    useUIStore.setState({ verificationSent: { email: 'a@b.co', at: 1 } });
    resetAllStores();
    expect(useUIStore.getState().verificationSent).toBeNull();
  });

  it('drops every entry of the queue the web registered, and logs a failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const discard = vi.fn(async (_matches: (entry: PendingEntry) => boolean): Promise<string[]> => []).mockRejectedValueOnce(new Error('idb'));
    const unregister = registerOfflineQueue({ queueMutation: vi.fn(), processQueue: vi.fn(), discard, rewrite: vi.fn() });
    resetAllStores();
    unregister();
    expect(discard).toHaveBeenCalledTimes(1);
    expect(discard.mock.calls[0]![0]({ clientId: 'x', createdAt: 1 })).toBe(true);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    warn.mockRestore();
  });

  it('clears the ratings cache', () => {
    const spy = vi.spyOn(ratings, 'clearRatingsCache');
    resetAllStores();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('a session that ended without a sign-out', () => {
  const account = (id: string) => ({ id, username: id }) as any;
  const vote = { clientId: 'vote-p1', url: '/crews/c1/polls/p1/vote', method: 'PUT' as const, body: { optionId: 'o1' } };
  const failed = { clientId: 'x', label: 'test', method: 'PUT', url: '/x', error: 'err', at: 1 };
  const persistedFailed = async () => JSON.parse((await getStorage().getItem(OFFLINE_FAILED_KEY)) ?? '[]');
  let put: ReturnType<typeof vi.spyOn>;

  /** /auth/me answers with a 401: the user and token go, and resetAllStores does not run. */
  async function expireSession() {
    vi.spyOn(api, 'get').mockRejectedValueOnce(Object.assign(new Error('auth'), { status: 401 }));
    await useAuthStore.getState().checkSession();
    expect(useAuthStore.getState().user).toBeNull();
  }

  beforeEach(async () => {
    resetAllStores();
    await getStorage().removeItem(OFFLINE_FAILED_KEY);
    useAuthStore.setState({ user: null, userToken: null, ownerId: null, sessionChecked: true });
    vi.spyOn(useFestivalDataStore.getState(), 'mergeGuestPicks').mockResolvedValue(undefined);
    put = vi.spyOn(api, 'put').mockResolvedValue({});

    useAuthStore.getState().setUser(account('a'));
    await enqueueMutation(vote);
    await getStorage().setItem(OFFLINE_FAILED_KEY, JSON.stringify([failed]));
    useUIStore.setState({ failedSync: [failed] as any });
    useCrewStore.setState({ crews: [{ id: 'c1' } as any], activeCrew: { id: 'c1' } as any, expenses: [{ id: 'e1' } as any] });
    useFestivalDataStore.setState({
      currentFestivalId: 'f1',
      currentFestival: { id: 'f1' } as any,
      currentProfile: { id: 'p1' } as any,
      allProfiles: [{ id: 'p1' } as any],
      pickCounts: { s1: 2 },
      noteBases: { s1: ['private note'] },
      guestPicks: { f1: { s1: 'must' } },
      guestInterests: { f1: { e1: { state: 'open' } } },
    });
    useInboxStore.setState({ items: [{ id: 'n1' } as any], loaded: true });
    useFollowStore.setState({ festivalIds: ['f1'], loaded: true });
    useModerationStore.setState({ blockedUserIds: ['u9'], loaded: true });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ user: null, userToken: null, ownerId: null });
  });

  const signIns: [string, () => Promise<unknown>][] = [
    ['login', () => (vi.spyOn(api, 'post').mockResolvedValueOnce({ user: account('b'), token: 'tb' }), useAuthStore.getState().login({} as any))],
    ['register', () => (vi.spyOn(api, 'post').mockResolvedValueOnce({ user: account('b'), token: 'tb' }), useAuthStore.getState().register({} as any))],
    ['a provider', () => (vi.spyOn(api, 'post').mockResolvedValueOnce({ status: 'signed-in', user: account('b') }), useAuthStore.getState().signInWithProvider('google', {} as any))],
    ['a Discord redeem', () => (vi.spyOn(api, 'post').mockResolvedValueOnce({ status: 'signed-in', user: account('b') }), useAuthStore.getState().redeemDiscord({} as any))],
    ['a provider sign-up', () => (vi.spyOn(api, 'post').mockResolvedValueOnce({ user: account('b') }), useAuthStore.getState().completeProviderSignup({} as any))],
    ['checkSession', () => (vi.spyOn(api, 'get').mockResolvedValueOnce({ user: account('b') }), useAuthStore.getState().checkSession())],
    ['setUser', async () => useAuthStore.getState().setUser(account('b'))],
  ];

  it.each(signIns)('gives nothing of the old account to another one that comes in through %s', async (_name, signIn) => {
    await expireSession();
    await signIn();
    await drainQueue();

    expect(put).not.toHaveBeenCalled();
    expect(await readQueueRaw()).toEqual([]);
    await vi.waitFor(async () => expect(await persistedFailed()).toEqual([]));
    expect(useUIStore.getState()).toMatchObject({ failedSync: [], pendingSync: 0 });
    expect(useCrewStore.getState()).toMatchObject({ crews: [], activeCrew: null, expenses: [] });
    expect(useFestivalDataStore.getState()).toMatchObject({ currentProfile: null, allProfiles: [], pickCounts: {}, lastSavedAt: null });
    expect(useFestivalDataStore.getState().noteBases).toEqual({});
    expect(useInboxStore.getState()).toMatchObject({ items: [], loaded: false });
    expect(useFollowStore.getState().festivalIds).toEqual([]);
    expect(useModerationStore.getState().blockedUserIds).toEqual([]);
    expect(useNotificationPrefsStore.getState().ownerId).toBe('b');
    expect(useAuthStore.getState().ownerId).toBe('b');
  });

  it('keeps the open festival and the guest marks, which mergeGuestPicks still has to move', async () => {
    await expireSession();
    useAuthStore.getState().setUser(account('b'));
    expect(useFestivalDataStore.getState()).toMatchObject({
      currentFestivalId: 'f1',
      currentFestival: { id: 'f1' },
      guestPicks: { f1: { s1: 'must' } },
      guestInterests: { f1: { e1: { state: 'open' } } },
    });
  });

  it('keeps the queue, the failed list and the crew for the same user, who can still send and retry them', async () => {
    await expireSession();
    useAuthStore.getState().setUser(account('a'));
    expect(await persistedFailed()).toEqual([failed]);
    expect(useUIStore.getState().failedSync).toEqual([failed]);
    expect(useCrewStore.getState().activeCrew).toEqual({ id: 'c1' });
    expect(useFestivalDataStore.getState().currentProfile).toEqual({ id: 'p1' });

    await drainQueue();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![0]).toBe(vote.url);
    await retryFailed(failed as any);
    expect(put.mock.calls.map((c: unknown[]) => c[0])).toContain('/x');
  });

  const saved = { status: 'ready' as const, syncedAt: 1 };
  const unsaved = { status: 'idle' as const, syncedAt: null };
  const downloaded = () =>
    useOfflineReadinessStore.setState({ byFestival: { f1: { schedule: saved, picks: saved, crew: saved, weather: saved, art: saved } } });
  const readiness = () => useOfflineReadinessStore.getState().getReadiness('f1');

  it('does not show another account the crew plan as saved', async () => {
    downloaded();
    await expireSession();
    useAuthStore.getState().setUser(account('b'));
    expect(readiness()).toMatchObject({ crew: unsaved, schedule: saved, art: saved });
  });

  it('keeps the crew plan saved for the same user', async () => {
    downloaded();
    await expireSession();
    useAuthStore.getState().setUser(account('a'));
    expect(readiness()).toMatchObject({ crew: saved, schedule: saved, art: saved });
  });

  it('forgets the saved picks and crew plan when the user changes with no sign-out in between', () => {
    downloaded();
    useAuthStore.getState().setUser(account('b'));
    expect(readiness()).toEqual({ schedule: saved, picks: unsaved, crew: unsaved, weather: saved, art: saved });
  });

  it('leaves a guest who never had an account alone', () => {
    useAuthStore.setState({ user: null, ownerId: null });
    useAuthStore.getState().setUser(account('b'));
    expect(useFestivalDataStore.getState().allProfiles).toEqual([{ id: 'p1' }]);
    expect(useAuthStore.getState().ownerId).toBe('b');
  });
});
