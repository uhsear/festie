import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useFestivalDataStore, selectedViewerFor } from './festivalDataStore';
import { useFestivalUIStore } from './festivalUIStore';
import { useAuthStore } from './authStore';
import { useUIStore } from './uiStore';
import { api } from '../services/api';
import { drainQueue, enqueueMutation } from '../services/offlineQueue';
import { legacyPickBody } from '../services/pickDeltas';
import type { Festival, Profile } from '../types/domain';

vi.mock('../services/api', () => {
  const get = vi.fn();
  // The profiles list reads meta.pickCounts through getEnvelope; route it through
  // the get mock so each test's queued responses still apply in order.
  const getEnvelope = vi.fn(async (path: string) => ({ data: await get(path), meta: {} }));
  return { api: { get, getEnvelope, post: vi.fn(), put: vi.fn(), delete: vi.fn() } };
});

const mockFestival: Festival = {
  id: 'fest-1',
  name: 'Test Festival',
  startDate: '2026-06-01',
  endDate: '2026-06-03',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const mockProfile: Profile = {
  id: 'prof-1',
  userId: 'user-1',
  festivalId: 'fest-1',
  picks: { 'set-1': 'must' },
  notes: { 'set-1': 'great show' },
  updatedAt: '2026-01-01T00:00:00Z',
};

function resetStores() {
  // UI first: a pendingSync 1 -> 0 drop clears pickSync and stamps lastSavedAt.
  useUIStore.setState({ pendingSync: 0, offlineMode: false, failedSync: [] });
  useFestivalDataStore.setState({
    festivals: [],
    currentFestivalId: null,
    currentFestival: null,
    currentProfile: null,
    allProfiles: [],
    sets: [],
    stages: [],
    days: [],
    isLoading: false,
    error: null,
    _festivalCachedAt: null,
    _profilesCachedAt: null,
    _cachedFestivalId: null,
    pickSync: {},
    savesInFlight: 0,
    lastSavedAt: null,
    guestPicks: {},
  });
  useFestivalUIStore.setState({
    selectedDay: 0,
    activeStages: [],
    searchQuery: '',
    prefsFestivalId: null,
    byFestival: {},
  });
}

describe('festivalDataStore', () => {
  beforeEach(() => {
    resetStores();
    vi.clearAllMocks();
    // Default: no auth user
    useAuthStore.setState({ user: null, userToken: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('initial state', () => {
    it('starts with empty festivals', () => {
      expect(useFestivalDataStore.getState().festivals).toEqual([]);
    });

    it('starts with null currentFestivalId', () => {
      expect(useFestivalDataStore.getState().currentFestivalId).toBeNull();
    });

    it('starts with null currentFestival', () => {
      expect(useFestivalDataStore.getState().currentFestival).toBeNull();
    });

    it('starts with null currentProfile', () => {
      expect(useFestivalDataStore.getState().currentProfile).toBeNull();
    });

    it('starts not loading', () => {
      expect(useFestivalDataStore.getState().isLoading).toBe(false);
    });
  });

  describe('loadFestivals', () => {
    it('loads festivals on success', async () => {
      vi.mocked(api.get).mockResolvedValueOnce([mockFestival]);
      await useFestivalDataStore.getState().loadFestivals();
      expect(useFestivalDataStore.getState().festivals).toEqual([mockFestival]);
      expect(useFestivalDataStore.getState().isLoading).toBe(false);
      expect(useFestivalDataStore.getState().festivalsLoaded).toBe(true);
    });

    it('marks an empty catalogue as loaded', async () => {
      useFestivalDataStore.setState({ festivalsLoaded: false });
      vi.mocked(api.get).mockResolvedValueOnce([]);
      await useFestivalDataStore.getState().loadFestivals();
      expect(useFestivalDataStore.getState().festivalsLoaded).toBe(true);
    });

    it('sets error and throws on failure', async () => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('Network'));
      await expect(useFestivalDataStore.getState().loadFestivals()).rejects.toThrow();
      expect(useFestivalDataStore.getState().error).toBe('Network');
      expect(useFestivalDataStore.getState().isLoading).toBe(false);
    });

    it('treats a null response body as a load failure', async () => {
      vi.mocked(api.get).mockResolvedValueOnce(null);
      await expect(useFestivalDataStore.getState().loadFestivals()).rejects.toThrow();
      expect(useFestivalDataStore.getState().festivals).toEqual([]);
      expect(useFestivalDataStore.getState().error).toBe("Couldn't load festivals");
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.get).mockRejectedValueOnce('string error');
      await expect(useFestivalDataStore.getState().loadFestivals()).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to load festivals');
    });
  });

  describe('selectFestival', () => {
    it('sets currentFestivalId immediately', async () => {
      const detailResponse = {
        ...mockFestival,
        stages: [{ id: 's1', name: 'Main', festivalId: 'fest-1', createdAt: '', updatedAt: '' }],
        days: [
          {
            id: 'd1',
            festivalId: 'fest-1',
            date: '2026-06-01',
            label: 'Day 1',
            createdAt: '',
            updatedAt: '',
            sets: [
              {
                id: 'set-1',
                festivalId: 'fest-1',
                stageId: 's1',
                startTime: '14:00',
                endTime: '15:00',
                createdAt: '',
                updatedAt: '',
              },
            ],
          },
        ],
      };
      vi.mocked(api.get).mockResolvedValueOnce(detailResponse);

      await useFestivalDataStore.getState().selectFestival('fest-1');

      const state = useFestivalDataStore.getState();
      expect(state.currentFestivalId).toBe('fest-1');
      expect(state.currentFestival).toBeTruthy();
      expect(state.stages).toHaveLength(1);
      expect(state.sets).toHaveLength(1);
      expect(state.days).toHaveLength(1);
      // Sets should have dayIndex and date merged from the parent day
      expect(state.sets[0]!.dayIndex).toBe(0);
      expect(state.sets[0]!.date).toBe('2026-06-01');
    });

    it('corrects a weekday label that contradicts the date, and leaves every other label alone', async () => {
      const day = (id: string, date: string, label?: string) => ({ id, festivalId: 'fest-1', date, label, createdAt: '', updatedAt: '', sets: [] });
      vi.mocked(api.get).mockResolvedValueOnce({
        ...mockFestival,
        stages: [],
        // 2026-12-24 is a Thursday.
        days: [day('d1', '2026-12-24', 'Friday'), day('d2', '2026-12-25', 'Sat'), day('d3', '2026-12-26', 'Closing night'), day('d4', '2026-12-27')],
      });

      await useFestivalDataStore.getState().selectFestival('fest-1');

      expect(useFestivalDataStore.getState().days.map((d) => d.label)).toEqual(['Thursday', 'Fri', 'Closing night', undefined]);
    });

    it("restores the festival's remembered filters", async () => {
      const detailResponse = {
        ...mockFestival,
        stages: [
          { id: 's1', name: 'Main', festivalId: 'fest-1', createdAt: '', updatedAt: '' },
          { id: 's2', name: 'Side', festivalId: 'fest-1', createdAt: '', updatedAt: '' },
        ],
        days: [],
      };
      vi.mocked(api.get).mockResolvedValueOnce(detailResponse);

      await useFestivalDataStore.getState().selectFestival('fest-1');
      // Empty = "all stages". Storing the full id array here made the schedule
      // UI read a phantom active stage filter on every load (it normalizes
      // all-selected → []); [] keeps a fresh load filter-free.
      expect(useFestivalUIStore.getState().activeStages).toEqual([]);
      expect(useFestivalUIStore.getState().selectedDay).toBe(0);
    });

    it('restores saved activeStages for the festival', async () => {
      useFestivalUIStore.setState({
        byFestival: {
          'fest-1': {
            view: null,
            activeStages: ['s1'],
            onlyMine: false,
            searchQuery: '',
            hiddenDays: [],
            dismissedPhase: null,
            groupBy: null,
          },
        },
      });
      vi.mocked(api.get).mockResolvedValueOnce({
        ...mockFestival,
        stages: [
          { id: 's1', name: 'Main', festivalId: 'fest-1', createdAt: '', updatedAt: '' },
          { id: 's2', name: 'Side', festivalId: 'fest-1', createdAt: '', updatedAt: '' },
        ],
        days: [],
      });
      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalUIStore.getState().activeStages).toEqual(['s1']);
    });

    it('defaults selectedDay to the logical festival day in the festival zone', async () => {
      const day = (id: string, date: string) => ({ id, festivalId: 'fest-1', date, createdAt: '', updatedAt: '', sets: [] });
      const detailResponse = {
        ...mockFestival,
        timeZone: 'America/Los_Angeles',
        stages: [],
        days: [day('d1', '2026-06-01'), day('d2', '2026-06-02'), day('d3', '2026-06-03')],
      };
      // Fake only Date, so the store's promises and retry timers run normally.
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        // 01:00 PDT (UTC-7) on day 1's calendar date is still day 0's night.
        vi.setSystemTime(Date.UTC(2026, 5, 2, 8, 0));
        vi.mocked(api.get).mockResolvedValueOnce(detailResponse);
        await useFestivalDataStore.getState().selectFestival('fest-1');
        expect(useFestivalUIStore.getState().selectedDay).toBe(0);

        // 01:00 PDT on day 2's calendar date is day 1, not day 2. A same-id reselect is a
        // refresh that keeps the live day, so forget the festival to test a fresh open.
        useFestivalUIStore.setState({ prefsFestivalId: null });
        vi.setSystemTime(Date.UTC(2026, 5, 3, 8, 0));
        vi.mocked(api.get).mockResolvedValueOnce(detailResponse);
        await useFestivalDataStore.getState().selectFestival('fest-1');
        expect(useFestivalUIStore.getState().selectedDay).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('loads profiles when user is authenticated', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      const detailResponse = { ...mockFestival, stages: [], days: [] };
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailResponse) // festival detail
        .mockResolvedValueOnce([mockProfile]); // profiles

      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual([mockProfile]);
      expect(useFestivalDataStore.getState().currentProfile).toEqual(mockProfile);
    });

    it('skips profiles when no authenticated user', async () => {
      const detailResponse = { ...mockFestival, stages: [], days: [] };
      vi.mocked(api.get).mockResolvedValueOnce(detailResponse);

      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual([]);
      expect(useFestivalDataStore.getState().currentProfile).toBeNull();
    });

    it('survives a persist rehydration clobbering currentFestivalId mid-fetch (guest first selection)', async () => {
      // Regression: zustand persist rehydrates asynchronously. A guest's first
      // festival selection can race the hydration — the stale persisted blob
      // (currentFestivalId: null) lands AFTER selectFestival set the id but
      // BEFORE the fetch resolved. The selection must still complete and the
      // final state must be self-consistent (id + festival both set).
      const detailResponse = { ...mockFestival, stages: [], days: [] };
      let resolveFetch!: (v: unknown) => void;
      vi.mocked(api.get).mockReturnValueOnce(new Promise((r) => (resolveFetch = r)));

      const selection = useFestivalDataStore.getState().selectFestival('fest-1');
      // Simulate the late rehydration overwriting the in-flight id with the
      // stale persisted value (null — the guest never selected a festival).
      useFestivalDataStore.setState({ currentFestivalId: null });

      resolveFetch(detailResponse);
      await selection;

      const state = useFestivalDataStore.getState();
      expect(state.currentFestivalId).toBe('fest-1');
      expect(state.currentFestival).toBeTruthy();
      expect(state.isLoading).toBe(false);
    });

    it('drops a stale response when a newer selectFestival superseded it', async () => {
      const detailA = { ...mockFestival, id: 'fest-A', stages: [], days: [] };
      const detailB = { ...mockFestival, id: 'fest-B', stages: [], days: [] };
      let resolveA!: (v: unknown) => void;
      vi.mocked(api.get)
        .mockReturnValueOnce(new Promise((r) => (resolveA = r)))
        .mockResolvedValueOnce(detailB);

      const selectionA = useFestivalDataStore.getState().selectFestival('fest-A');
      const selectionB = useFestivalDataStore.getState().selectFestival('fest-B');
      await selectionB;
      // A's slow response lands after B completed — it must NOT overwrite B.
      resolveA(detailA);
      await selectionA;

      const state = useFestivalDataStore.getState();
      expect(state.currentFestivalId).toBe('fest-B');
      expect(state.currentFestival?.id).toBe('fest-B');
      expect(state.isLoading).toBe(false);
    });

    it('leaves the load state to the newer selection when a superseded one succeeds first', async () => {
      const detailA = { ...mockFestival, id: 'fest-A', stages: [], days: [] };
      const detailB = { ...mockFestival, id: 'fest-B', stages: [], days: [] };
      let resolveB!: (v: unknown) => void;
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailA)
        .mockReturnValueOnce(new Promise((r) => (resolveB = r)));

      const selectionA = useFestivalDataStore.getState().selectFestival('fest-A');
      const selectionB = useFestivalDataStore.getState().selectFestival('fest-B');
      await selectionA;
      expect(useFestivalDataStore.getState()).toMatchObject({ currentFestivalId: 'fest-B', isLoading: true });

      resolveB(detailB);
      await selectionB;
      expect(useFestivalDataStore.getState()).toMatchObject({ currentFestival: { id: 'fest-B' }, isLoading: false });
    });

    it('leaves the load state to the newer selection when a superseded one fails first', async () => {
      const detailB = { ...mockFestival, id: 'fest-B', stages: [], days: [] };
      useFestivalDataStore.setState({ sets: [{ id: 's1' }] as never, refreshFailed: false });
      let resolveB!: (v: unknown) => void;
      vi.mocked(api.get)
        .mockRejectedValueOnce(Object.assign(new Error('Festival not found'), { status: 404 }))
        .mockReturnValueOnce(new Promise((r) => (resolveB = r)));

      const selectionA = useFestivalDataStore.getState().selectFestival('fest-A');
      const selectionB = useFestivalDataStore.getState().selectFestival('fest-B');
      await expect(selectionA).rejects.toThrow('Festival not found');
      expect(useFestivalDataStore.getState()).toMatchObject({
        currentFestivalId: 'fest-B',
        isLoading: true,
        error: null,
        refreshFailed: false,
      });

      resolveB(detailB);
      await selectionB;
      expect(useFestivalDataStore.getState()).toMatchObject({
        currentFestival: { id: 'fest-B' },
        isLoading: false,
        error: null,
      });
    });

    it('records whose profiles a select loaded, for callers that share it', async () => {
      const detail = { ...mockFestival, stages: [], days: [] };
      expect(selectedViewerFor('fest-1')).toBeNull();
      vi.mocked(api.get).mockResolvedValueOnce(detail);
      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(selectedViewerFor('fest-1')).toBe('guest');

      useAuthStore.setState({ user: { id: 'user-1' } as never });
      vi.mocked(api.get).mockResolvedValueOnce(detail).mockResolvedValueOnce([mockProfile]);
      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(selectedViewerFor('fest-1')).toBe('user-1');
      expect(selectedViewerFor('fest-other')).toBeNull();
      useAuthStore.setState({ user: null });
    });

    it('drops the answer when the user logged out while the profiles were out', async () => {
      useAuthStore.setState({ user: { id: 'user-1' } as never });
      const detail = { ...mockFestival, stages: [], days: [] };
      let answerProfiles!: (v: unknown) => void;
      vi.mocked(api.get)
        .mockResolvedValueOnce(detail)
        .mockReturnValueOnce(new Promise((r) => (answerProfiles = r)));
      const selection = useFestivalDataStore.getState().selectFestival('fest-1');
      await vi.waitFor(() => expect(api.getEnvelope).toHaveBeenCalled());
      // Logout: the stores reset while the old user's profiles are still on the way.
      useAuthStore.setState({ user: null });
      useFestivalDataStore.setState({ currentFestivalId: null, currentFestival: null, allProfiles: [] });
      answerProfiles([mockProfile]);
      await selection;
      const state = useFestivalDataStore.getState();
      expect(state.currentFestival).toBeNull();
      expect(state.allProfiles).toEqual([]);
      expect(state.isLoading).toBe(false);
    });

    describe('reads the profiles beside the festival', () => {
      const detail = { ...mockFestival, stages: [], days: [] };
      const mate: Profile = { ...mockProfile, id: 'prof-2', userId: 'user-2', picks: {} };
      const store = () => useFestivalDataStore.getState();
      const profileReads = () => vi.mocked(api.getEnvelope).mock.calls.length;
      let answerDetail: (v: unknown) => void;
      let failDetail: (e: unknown) => void;
      let serverProfiles: () => Promise<Profile[]>;

      beforeEach(() => {
        useAuthStore.setState({ user: { id: 'user-1' } as never });
        serverProfiles = async () => [mockProfile, mate];
        vi.mocked(api.get).mockImplementation(((path: string) =>
          path.startsWith('/profiles/')
            ? serverProfiles()
            : new Promise((resolve, reject) => {
                answerDetail = resolve;
                failDetail = reject;
              })) as never);
      });
      afterEach(() => {
        vi.useRealTimers();
        vi.mocked(api.get).mockReset();
        vi.mocked(api.post).mockReset();
        useAuthStore.setState({ user: null });
      });

      it('sends both requests at once, the festival first, and reads each once', async () => {
        const loading = store().selectFestival('fest-1');
        expect(vi.mocked(api.get).mock.calls.map(([path]) => path)).toEqual(['/festivals/fest-1', '/profiles/fest-1']);
        answerDetail(detail);
        await loading;
        expect(profileReads()).toBe(1);
        expect(store()).toMatchObject({ currentProfile: { id: 'prof-1' }, allProfiles: [mockProfile, mate], isLoading: false });
      });

      it('keeps the profile of a user who joined while a slow festival read was out', async () => {
        serverProfiles = async () => [mate];
        const loading = store().selectFestival('fest-1');
        await vi.waitFor(() => expect(profileReads()).toBe(1));
        serverProfiles = async () => [mockProfile, mate];
        vi.mocked(api.post).mockResolvedValueOnce({ id: 'prof-1' });
        await store().joinFestival('fest-1');
        answerDetail(detail);
        await loading;
        expect(store().currentProfile?.id).toBe('prof-1');
        expect(store().allProfiles).toHaveLength(2);
      });

      it("keeps a crewmate's pick that arrived live while a slow festival read was out", async () => {
        useFestivalDataStore.setState({ currentProfile: mockProfile, allProfiles: [mockProfile, mate], _cachedFestivalId: 'fest-1' });
        const loading = store().selectFestival('fest-1');
        serverProfiles = async () => [mockProfile, { ...mate, picks: { 'set-9': 'must' } }];
        expect(store().applyProfilePatch({ profileId: 'prof-2', picks: { 'set-9': 'must' }, interestsChanged: false })).toBe(true);
        answerDetail(detail);
        await loading;
        expect(store().allProfiles[1]!.picks).toEqual({ 'set-9': 'must' });
      });

      it('keeps an own pick saved after the early profiles read began', async () => {
        useFestivalDataStore.setState({ currentProfile: mockProfile, allProfiles: [mockProfile, mate], _cachedFestivalId: 'fest-1' });
        vi.mocked(api.put).mockResolvedValueOnce({});
        const loading = store().selectFestival('fest-1');
        await store().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'want-to-see' });
        answerDetail(detail);
        await loading;
        expect(store().currentProfile?.picks).toEqual({ 'set-1': 'must', 'set-2': 'want-to-see' });
        expect(profileReads()).toBe(1);
      });

      it.each([
        ['logged out', null],
        ['changed', { id: 'user-2' }],
      ])('drops the answer when the user %s while the festival read was out', async (_name, user) => {
        const loading = store().selectFestival('fest-1');
        useAuthStore.setState({ user: user as never });
        answerDetail(detail);
        await loading;
        expect(store()).toMatchObject({ currentFestival: null, currentProfile: null, allProfiles: [], isLoading: false });
        expect(profileReads()).toBe(1);
      });

      it('reads the profiles after the festival for a guest who signed in meanwhile', async () => {
        useAuthStore.setState({ user: null });
        const loading = store().selectFestival('fest-1');
        expect(profileReads()).toBe(0);
        useAuthStore.setState({ user: { id: 'user-1' } as never });
        answerDetail(detail);
        await loading;
        expect(profileReads()).toBe(1);
        expect(store().currentProfile?.id).toBe('prof-1');
      });

      it('reads the profiles again when the festival read needed a retry', async () => {
        vi.useFakeTimers();
        const down = Object.assign(new Error('down'), { isNetworkError: true });
        serverProfiles = () => Promise.reject(down);
        const loading = store().selectFestival('fest-1');
        failDetail(down);
        serverProfiles = async () => [mockProfile];
        await vi.advanceTimersByTimeAsync(600);
        answerDetail(detail);
        await loading;
        expect(store()).toMatchObject({ currentProfile: { id: 'prof-1' }, refreshFailed: false });
      });

      it('reports only the festival error when both reads fail', async () => {
        serverProfiles = () => Promise.reject(new Error('profiles down'));
        const loading = store().selectFestival('fest-1');
        failDetail(Object.assign(new Error('Festival not found'), { status: 404 }));
        await expect(loading).rejects.toThrow('Festival not found');
        expect(store()).toMatchObject({ error: 'Festival not found', isLoading: false });
      });

      it('opens the festival without profiles for a user who has not joined it (403)', async () => {
        serverProfiles = () => Promise.reject(Object.assign(new Error('not joined'), { status: 403 }));
        const loading = store().selectFestival('fest-1');
        answerDetail(detail);
        await loading;
        expect(store()).toMatchObject({ currentFestival: { id: 'fest-1' }, currentProfile: null, refreshFailed: false, error: null });
      });

      it.each([
        ['has not joined (403)', () => Promise.reject(Object.assign(new Error('not joined'), { status: 403 })), null, []],
        ['has joined', async () => [mockProfile, mate], mockProfile, [mockProfile, mate]],
      ])('uses a loadProfiles that lands first, without a third read, when the user %s', async (_name, answer, own, all) => {
        serverProfiles = answer;
        const loading = store().selectFestival('fest-1');
        await store().loadProfiles('fest-1');
        answerDetail(detail);
        await loading;
        expect(profileReads()).toBe(2);
        expect(store()).toMatchObject({ currentFestival: { id: 'fest-1' }, currentProfile: own, allProfiles: all, isLoading: false });
      });

      it('keeps an own pick saved after a loadProfiles that landed first', async () => {
        vi.mocked(api.put).mockResolvedValueOnce({});
        const loading = store().selectFestival('fest-1');
        await store().loadProfiles('fest-1');
        await store().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'want-to-see' });
        answerDetail(detail);
        await loading;
        expect(store().currentProfile?.picks).toEqual({ 'set-1': 'must', 'set-2': 'want-to-see' });
        expect(profileReads()).toBe(2);
      });

      it('keeps the stand-in profile of an offline join made after a loadProfiles that landed first', async () => {
        serverProfiles = async () => [];
        const loading = store().selectFestival('fest-1');
        await store().loadProfiles('fest-1');
        store().setCurrentProfile({ ...mockProfile, id: 'join-fest-1' });
        answerDetail(detail);
        await loading;
        expect(store().currentProfile?.id).toBe('join-fest-1');
      });

      it('reads the profiles again when the loadProfiles that landed began before the load', async () => {
        const older = store().loadProfiles('fest-1');
        const loading = store().selectFestival('fest-1');
        await older;
        answerDetail(detail);
        await loading;
        expect(profileReads()).toBe(3);
      });

      it('reads the profiles again when a live pick arrived while loadProfiles was out', async () => {
        useFestivalDataStore.setState({ currentProfile: mockProfile, allProfiles: [mockProfile, mate], _cachedFestivalId: 'fest-1' });
        const loading = store().selectFestival('fest-1');
        const reload = store().loadProfiles('fest-1');
        store().applyProfilePatch({ profileId: 'prof-2', picks: { 'set-9': 'must' }, interestsChanged: false });
        await reload;
        serverProfiles = async () => [mockProfile, { ...mate, picks: { 'set-9': 'must' } }];
        answerDetail(detail);
        await loading;
        expect(store().allProfiles[1]!.picks).toEqual({ 'set-9': 'must' });
      });
    });

    it('sets error on failure', async () => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('404'));
      await expect(useFestivalDataStore.getState().selectFestival('bad')).rejects.toThrow();
      expect(useFestivalDataStore.getState().error).toBe('404');
    });

    it('restores remembered filters from cached data when the fetch fails', async () => {
      const stage = (id: string) => ({ id, name: id, festivalId: 'fest-1', createdAt: '', updatedAt: '' });
      const day = (id: string, date: string) => ({ id, festivalId: 'fest-1', date, createdAt: '', updatedAt: '' });
      useFestivalDataStore.setState({
        currentFestival: mockFestival,
        stages: [stage('s1'), stage('s2')],
        days: [day('d1', '2026-06-01'), day('d2', '2026-06-02')],
      });
      useFestivalUIStore.setState({
        byFestival: {
          'fest-1': {
            view: 'timeline',
            activeStages: ['s2'],
            onlyMine: true,
            searchQuery: '',
            hiddenDays: [],
            dismissedPhase: null,
            groupBy: null,
          },
        },
      });
      vi.mocked(api.get).mockRejectedValueOnce(new Error('404'));
      await expect(useFestivalDataStore.getState().selectFestival('fest-1')).rejects.toThrow();
      const ui = useFestivalUIStore.getState();
      expect(ui.prefsFestivalId).toBe('fest-1');
      expect(ui.activeStages).toEqual(['s2']);
      expect(ui.scheduleView).toBe('timeline');
      // A change made while offline is saved for this festival.
      ui.setSearchQuery('garden');
      expect(useFestivalUIStore.getState().byFestival['fest-1']?.searchQuery).toBe('garden');
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.get).mockRejectedValueOnce('string error');
      await expect(useFestivalDataStore.getState().selectFestival('bad')).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to load festival');
    });

    it('continues when profile load fails for authenticated user', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      const detailResponse = {
        ...mockFestival,
        stages: [{ id: 's1', name: 'Main', festivalId: 'fest-1', createdAt: '', updatedAt: '' }],
        days: [],
      };
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailResponse) // festival detail
        .mockRejectedValueOnce(new Error('401 Unauthorized')); // profiles fail

      await useFestivalDataStore.getState().selectFestival('fest-1');
      const state = useFestivalDataStore.getState();
      expect(state.currentFestival).toBeTruthy();
      expect(state.allProfiles).toEqual([]);
      expect(state.currentProfile).toBeNull();
      expect(state.isLoading).toBe(false);
    });

    it('preserves a persisted currentProfile when the profiles fetch fails offline', async () => {
      // Festival case: /festivals is SW-cached (succeeds offline) but /profiles is
      // not (throws). The persisted profile for THIS festival must survive so the
      // user can still see and make picks with no signal.
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      const persisted = {
        id: 'prof-1',
        userId: 'user-1',
        festivalId: 'fest-1',
        picks: { s1: 'must' },
        notes: {},
      } as unknown as import('../types').Profile;
      // _cachedFestivalId reflects the real store invariant: these cached
      // profiles were loaded for fest-1, so the staleness guard preserves them.
      useFestivalDataStore.setState({
        currentProfile: persisted,
        allProfiles: [persisted],
        _cachedFestivalId: 'fest-1',
      });

      const detailResponse = {
        ...mockFestival,
        stages: [{ id: 's1', name: 'Main', festivalId: 'fest-1', createdAt: '', updatedAt: '' }],
        days: [],
      };
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailResponse) // /festivals/:id from SW cache
        .mockRejectedValueOnce(new Error('Network request failed')); // /profiles offline

      await useFestivalDataStore.getState().selectFestival('fest-1');
      const state = useFestivalDataStore.getState();
      expect(state.currentProfile).toEqual(persisted); // NOT clobbered to null
      expect(state.allProfiles).toEqual([persisted]); // preserved too
    });

    it('does NOT preserve a persisted profile from a DIFFERENT festival', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      const otherFestProfile = {
        id: 'prof-9',
        userId: 'user-1',
        festivalId: 'fest-OTHER',
        picks: {},
        notes: {},
      } as unknown as import('../types').Profile;
      useFestivalDataStore.setState({ currentProfile: otherFestProfile });

      const detailResponse = {
        ...mockFestival,
        stages: [{ id: 's1', name: 'Main', festivalId: 'fest-1', createdAt: '', updatedAt: '' }],
        days: [],
      };
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailResponse)
        .mockRejectedValueOnce(new Error('Network request failed'));

      await useFestivalDataStore.getState().selectFestival('fest-1');
      // Wrong-festival profile must not leak in — picks would be meaningless.
      expect(useFestivalDataStore.getState().currentProfile).toBeNull();
    });
  });

  describe('loadProfiles', () => {
    it('stores the anonymous pickCounts from the response meta', async () => {
      vi.mocked(api.getEnvelope).mockResolvedValueOnce({ data: [mockProfile], meta: { pickCounts: { 'set-1': 3 } } });
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(useFestivalDataStore.getState().pickCounts).toEqual({ 'set-1': 3 });
    });

    it('treats a 403 (not joined) as no profiles without an error', async () => {
      vi.mocked(api.getEnvelope).mockRejectedValueOnce(Object.assign(new Error('Join this festival'), { status: 403 }));
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual([]);
      expect(useFestivalDataStore.getState().error).toBeNull();
    });

    it('falls back to empty pickCounts when the server sends none', async () => {
      useFestivalDataStore.setState({ pickCounts: { 'set-1': 9 } });
      vi.mocked(api.get).mockResolvedValueOnce([mockProfile]);
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(useFestivalDataStore.getState().pickCounts).toEqual({});
    });

    it('loads profiles and sets currentProfile matching user', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      vi.mocked(api.get).mockResolvedValueOnce([mockProfile]);
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual([mockProfile]);
      expect(useFestivalDataStore.getState().currentProfile).toEqual(mockProfile);
    });

    it('sets currentProfile to null when no matching profile', async () => {
      useAuthStore.setState({
        user: { id: 'user-999', username: 'nobody', createdAt: '', updatedAt: '' },
      });
      vi.mocked(api.get).mockResolvedValueOnce([mockProfile]);
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(useFestivalDataStore.getState().currentProfile).toBeNull();
    });

    it('sets error and throws on failure', async () => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('Server error'));
      await expect(useFestivalDataStore.getState().loadProfiles('fest-1')).rejects.toThrow('Server error');
      expect(useFestivalDataStore.getState().error).toBe('Server error');
      expect(useFestivalDataStore.getState().isLoading).toBe(false);
    });

    it('drops a late answer or failure for a festival the user has left', async () => {
      const other = { ...mockProfile, id: 'prof-B', festivalId: 'fest-B' };
      const onB = {
        currentFestivalId: 'fest-B',
        currentProfile: other,
        allProfiles: [other],
        _cachedFestivalId: 'fest-B',
        error: null,
        refreshFailed: false,
      };
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });

      useFestivalDataStore.setState({ currentFestivalId: 'fest-1' });
      vi.mocked(api.get).mockResolvedValueOnce([mockProfile]);
      const late = useFestivalDataStore.getState().loadProfiles('fest-1');
      useFestivalDataStore.setState(onB);
      await late;
      expect(useFestivalDataStore.getState()).toMatchObject({ ...onB, isLoading: false });

      useFestivalDataStore.setState({ currentFestivalId: 'fest-1', sets: [{ id: 'set-B' } as never] });
      vi.mocked(api.get).mockRejectedValueOnce(new Error('Server error'));
      const failed = useFestivalDataStore.getState().loadProfiles('fest-1');
      useFestivalDataStore.setState(onB);
      await expect(failed).rejects.toThrow('Server error');
      expect(useFestivalDataStore.getState()).toMatchObject({ ...onB, isLoading: false });
    });

    it('handles non-Error thrown values', async () => {
      vi.mocked(api.get).mockRejectedValueOnce('string error');
      await expect(useFestivalDataStore.getState().loadProfiles('fest-1')).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to load profiles');
    });

    it('sets currentProfile to null when no user is logged in', async () => {
      useAuthStore.setState({ user: null });
      vi.mocked(api.get).mockResolvedValueOnce([mockProfile]);
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual([mockProfile]);
      expect(useFestivalDataStore.getState().currentProfile).toBeNull();
    });

    it('preserves optimistic picks when offline queue has pending writes (drain-race guard)', async () => {
      // Reproduce: user makes pick offline → optimistic state in store, PUT queued.
      // AppState foreground-return fires reloadProfiles BEFORE drain completes.
      // loadProfiles fetches stale server state (pre-drain) and overwrites picks → disappear.
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });

      // Local optimistic state: includes an offline pick, note, and reminder
      // ('set-offline') not yet on server — the full optimistic PUT payload.
      const optimisticProfile: Profile = {
        ...mockProfile,
        picks: { 'set-1': 'must', 'set-offline': 'want-to-see' },
        notes: { ...mockProfile.notes, 'set-offline': 'meet at rail' },
        reminders: { ...mockProfile.reminders, 'set-offline': 15 },
      };
      useFestivalDataStore.setState({ currentProfile: optimisticProfile });

      // Drain in progress: pendingSync > 0 means the PUT hasn't reached the server yet
      useUIStore.setState({ pendingSync: 1 });

      // Server returns the stale profile (pre-drain — 'set-offline' data not there yet)
      const staleServerProfile: Profile = { ...mockProfile, picks: { 'set-1': 'must' }, updatedAt: '2026-01-02T00:00:00Z' };
      vi.mocked(api.get).mockResolvedValueOnce([staleServerProfile]);

      await useFestivalDataStore.getState().loadProfiles('fest-1');
      // The server's maps were not taken, so its version is not either.
      expect(useFestivalDataStore.getState().currentProfile?.updatedAt).toBe(mockProfile.updatedAt);

      // The whole offline payload must survive — drain hasn't written it to the server yet
      const cp = useFestivalDataStore.getState().currentProfile;
      expect(cp?.picks['set-offline']).toBe('want-to-see');
      expect(cp?.notes['set-offline']).toBe('meet at rail');
      expect(cp?.reminders?.['set-offline']).toBe(15);
      // Existing picks must also survive
      expect(cp?.picks['set-1']).toBe('must');
    });

    it('keeps an optimistic reminder while its PUT is still in flight', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      useFestivalDataStore.setState({
        currentProfile: { ...mockProfile, reminders: { 'set-new': 30 } },
        savesInFlight: 1,
      });
      vi.mocked(api.get).mockResolvedValueOnce([{ ...mockProfile, reminders: {} }]);

      await useFestivalDataStore.getState().loadProfiles('fest-1');

      expect(useFestivalDataStore.getState().currentProfile?.reminders?.['set-new']).toBe(30);
      useFestivalDataStore.setState({ savesInFlight: 0 });
    });
  });

  describe('selectFestival with unsynced picks', () => {
    const reselect = async () => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      useFestivalDataStore.setState({ currentProfile: { ...mockProfile, picks: { 'set-offline': 'want-to-see' } } });
      vi.mocked(api.get).mockResolvedValueOnce({ ...mockFestival, stages: [], days: [] }).mockResolvedValueOnce([mockProfile]);
      await useFestivalDataStore.getState().selectFestival('fest-1');
      return useFestivalDataStore.getState().currentProfile?.picks;
    };

    it('keeps the picks of a queued write, because the server profile predates its replay', async () => {
      useUIStore.setState({ pendingSync: 1 });
      expect(await reselect()).toEqual({ 'set-offline': 'want-to-see' });
    });

    it('takes the server picks once nothing is pending', async () => {
      expect(await reselect()).toEqual(mockProfile.picks);
    });
  });

  describe('a save acknowledged while the profiles response is on its way', () => {
    const saveNote = () => useFestivalDataStore.getState().saveNote({ festivalId: 'fest-1', setId: 'set-1', note: 'new' });
    const notes = () => useFestivalDataStore.getState().currentProfile?.notes;
    let answerProfiles: (profiles: Profile[]) => void;

    beforeEach(() => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValue(undefined);
    });

    const holdProfiles = () =>
      vi.mocked(api.get).mockImplementationOnce(() => new Promise((resolve) => (answerProfiles = resolve)));

    it('loadProfiles keeps the saved note over the older response', async () => {
      holdProfiles();
      const load = useFestivalDataStore.getState().loadProfiles('fest-1');
      await saveNote();
      expect(useFestivalDataStore.getState().savesInFlight).toBe(0);
      answerProfiles([mockProfile]);
      await load;
      expect(notes()).toEqual({ 'set-1': 'new' });
    });

    it('selectFestival keeps the saved note over the older response', async () => {
      vi.mocked(api.get).mockResolvedValueOnce({ ...mockFestival, stages: [], days: [] });
      holdProfiles();
      const select = useFestivalDataStore.getState().selectFestival('fest-1');
      await vi.waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
      await saveNote();
      answerProfiles([mockProfile]);
      await select;
      expect(notes()).toEqual({ 'set-1': 'new' });
    });

    it('takes the server note when the save was acknowledged before the request', async () => {
      await saveNote();
      vi.mocked(api.get).mockResolvedValueOnce([{ ...mockProfile, notes: { 'set-1': 'newer, other device' } }]);
      await useFestivalDataStore.getState().loadProfiles('fest-1');
      expect(notes()).toEqual({ 'set-1': 'newer, other device' });
    });
  });

  describe('setCurrentProfile', () => {
    it('sets the current profile', () => {
      useFestivalDataStore.getState().setCurrentProfile(mockProfile);
      expect(useFestivalDataStore.getState().currentProfile).toEqual(mockProfile);
    });
  });

  describe('savePick', () => {
    it('optimistically updates the profile picks', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      // Mock the offlinePut (which calls api.put)
      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().savePick({
        festivalId: 'fest-1',
        setId: 'set-2',
        priority: 'maybe',
      });
      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.picks['set-2']).toBe('maybe');
      expect(profile.picks['set-1']).toBe('must'); // existing pick preserved
    });

    it('throws when signed in with no current profile and no festival', async () => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      useFestivalDataStore.setState({ currentProfile: null });
      await expect(
        useFestivalDataStore.getState().savePick({
          festivalId: 'fest-1',
          setId: 'set-1',
          priority: 'must',
        }),
      ).rejects.toThrow('No active profile');
    });

    it('removes pick when priority is null', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().savePick({
        festivalId: 'fest-1',
        setId: 'set-1',
        priority: null,
      });
      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.picks['set-1']).toBeUndefined();
    });

    it('sets error on API failure', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));
      await expect(
        useFestivalDataStore.getState().savePick({
          festivalId: 'fest-1',
          setId: 'set-2',
          priority: 'must',
        }),
      ).rejects.toThrow('Server error');
      expect(useFestivalDataStore.getState().error).toBe('Server error');
    });

    it('handles non-Error thrown values', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce('string error');
      await expect(
        useFestivalDataStore.getState().savePick({
          festivalId: 'fest-1',
          setId: 'set-2',
          priority: 'must',
        }),
      ).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to save pick');
    });
  });

  describe('bulkSavePicks', () => {
    it('writes ONE delta naming only the sets it changed', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().bulkSavePicks(['set-2', 'set-3', 'set-4'], 'must');

      // Exactly one write, not N.
      expect(api.put).toHaveBeenCalledTimes(1);
      expect(api.put).toHaveBeenCalledWith(
        `/profiles/${mockProfile.id}`,
        {
          // set-1 is already picked, so it is not in the delta
          pickDeltas: { 'set-2': 'must', 'set-3': 'must', 'set-4': 'must' },
        },
        expect.objectContaining({ clientId: expect.stringMatching(/^bulk-prof-1-/) }),
      );

      // Optimistic local state reflects all merged picks.
      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.picks['set-2']).toBe('must');
      expect(profile.picks['set-3']).toBe('must');
      expect(profile.picks['set-4']).toBe('must');
    });

    it('queues each bulk apply under its own clientId so a later delta never replaces an earlier one', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValue(undefined);

      await useFestivalDataStore.getState().bulkSavePicks(['set-2'], 'want-to-see');
      await useFestivalDataStore.getState().bulkSavePicks(['set-3'], 'maybe');

      const calls = vi.mocked(api.put).mock.calls;
      expect(calls).toHaveLength(2);
      const ids = calls.map((c) => (c[2] as { clientId: string }).clientId);
      expect(ids[0]).not.toBe(ids[1]);
      expect(calls[0]![1]).toMatchObject({ pickDeltas: { 'set-2': 'want-to-see' } });
      expect(calls[1]![1]).toMatchObject({ pickDeltas: { 'set-3': 'maybe' } });
    });

    it('is idempotent: no write when every set is already at this priority', async () => {
      // mockProfile already has set-1 -> 'must'.
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValue(undefined);

      await useFestivalDataStore.getState().bulkSavePicks(['set-1'], 'must');

      // No redundant queued PUT.
      expect(api.put).not.toHaveBeenCalled();
    });

    it('is idempotent: no write for an empty setIds list', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValue(undefined);

      await useFestivalDataStore.getState().bulkSavePicks([], 'must');

      expect(api.put).not.toHaveBeenCalled();
    });

    it('still writes once when only SOME of the sets change', async () => {
      // set-1 is already 'must'; set-2 is new. One PUT, merged map.
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().bulkSavePicks(['set-1', 'set-2'], 'must');

      expect(api.put).toHaveBeenCalledTimes(1);
      expect(useFestivalDataStore.getState().currentProfile!.picks['set-2']).toBe('must');
    });

    it('throws when signed in with no current profile and no festival', async () => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      useFestivalDataStore.setState({ currentProfile: null });
      await expect(useFestivalDataStore.getState().bulkSavePicks(['set-1'], 'must')).rejects.toThrow(
        'No active profile',
      );
    });

    it('rolls back the optimistic update and sets error on API failure', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));

      await expect(useFestivalDataStore.getState().bulkSavePicks(['set-2', 'set-3'], 'must')).rejects.toThrow(
        'Server error',
      );
      const profile = useFestivalDataStore.getState().currentProfile!;
      // Rolled back to the original picks map.
      expect(profile.picks['set-2']).toBeUndefined();
      expect(profile.picks['set-3']).toBeUndefined();
      expect(useFestivalDataStore.getState().error).toBe('Server error');
    });

    it('handles non-Error thrown values', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce('string error');
      await expect(useFestivalDataStore.getState().bulkSavePicks(['set-2'], 'must')).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to save picks');
    });
  });

  describe('removePick', () => {
    it('removes the pick from profile', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().removePick('fest-1', 'set-1');
      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.picks['set-1']).toBeUndefined();
      expect(vi.mocked(api.put).mock.calls[0]![1]).toEqual({ pickDeltas: { 'set-1': null } });
    });

    it('throws when signed in with no current profile', async () => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      useFestivalDataStore.setState({ currentProfile: null });
      await expect(useFestivalDataStore.getState().removePick('fest-1', 'set-1')).rejects.toThrow('No active profile');
    });

    it('sets error on API failure', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));
      await expect(useFestivalDataStore.getState().removePick('fest-1', 'set-1')).rejects.toThrow('Server error');
      expect(useFestivalDataStore.getState().error).toBe('Server error');
    });

    it('handles non-Error thrown values', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce('string error');
      await expect(useFestivalDataStore.getState().removePick('fest-1', 'set-1')).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to remove pick');
    });

    it('uses the savePick clientId, so an offline add then remove collapses to one write', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().removePick('fest-1', 'set-1');
      expect(vi.mocked(api.put).mock.calls[0]![2]).toMatchObject({ clientId: 'pick-prof-1-set-1' });
    });
  });

  describe('saveNote', () => {
    it('optimistically updates the profile notes', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().saveNote({
        festivalId: 'fest-1',
        setId: 'set-2',
        note: 'bring earplugs',
      });
      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.notes['set-2']).toBe('bring earplugs');
    });

    it('throws when no current profile', async () => {
      useFestivalDataStore.setState({ currentProfile: null });
      await expect(
        useFestivalDataStore.getState().saveNote({
          festivalId: 'fest-1',
          setId: 'set-1',
          note: 'test',
        }),
      ).rejects.toThrow('No active profile');
    });

    it('sets error on API failure', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));
      await expect(
        useFestivalDataStore.getState().saveNote({
          festivalId: 'fest-1',
          setId: 'set-2',
          note: 'test',
        }),
      ).rejects.toThrow('Server error');
      expect(useFestivalDataStore.getState().error).toBe('Server error');
    });

    it('handles non-Error thrown values', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce('string error');
      await expect(
        useFestivalDataStore.getState().saveNote({
          festivalId: 'fest-1',
          setId: 'set-2',
          note: 'test',
        }),
      ).rejects.toBe('string error');
      expect(useFestivalDataStore.getState().error).toBe('Failed to save note');
    });
  });

  describe('a note or reminder write names only its own set', () => {
    const loaded: Profile = { ...mockProfile, notes: { 'set-1': 'a' }, reminders: { 'set-1': 15 } };
    const store = () => useFestivalDataStore.getState();
    const lastPut = () => vi.mocked(api.put).mock.calls.at(-1)!;

    beforeEach(() => {
      vi.mocked(api.put).mockResolvedValue(undefined);
      useFestivalDataStore.setState({ currentProfile: loaded });
    });

    it('sends deltas, under clientIds the whole-map queue rule does not match', async () => {
      await store().saveNote({ festivalId: 'fest-1', setId: 'set-2', note: 'b' });
      expect(lastPut()).toEqual(['/profiles/prof-1', { noteDeltas: { 'set-2': 'b' }, noteBases: { 'set-2': [''] } }, expect.objectContaining({ clientId: 'set-note-prof-1-set-2' })]);
      await store().saveReminder({ festivalId: 'fest-1', setId: 'set-2', minutes: 30 });
      expect(lastPut()).toEqual(['/profiles/prof-1', { reminderDeltas: { 'set-2': 30 } }, expect.objectContaining({ clientId: 'set-reminder-prof-1-set-2' })]);
      await store().saveReminder({ festivalId: 'fest-1', setId: 'set-1', minutes: null });
      expect(lastPut()[1]).toEqual({ reminderDeltas: { 'set-1': null } });
      expect(store().currentProfile).toMatchObject({ notes: { 'set-1': 'a', 'set-2': 'b' }, reminders: { 'set-2': 30 } });
    });

    describe('a note that also changed on another device', () => {
      const save = (note: string, bases?: string[]) => store().saveNote({ festivalId: 'fest-1', setId: 'set-1', note, bases });
      const sentBases = () => (lastPut()[1] as { noteBases: Record<string, string[]> }).noteBases['set-1'];
      const answer = (note: string) => ({ ...loaded, notes: { 'set-1': note } });

      beforeEach(() => {
        useFestivalDataStore.setState({ noteBases: {}, savesInFlight: 0 });
        useUIStore.setState({ pendingSync: 0, failedSync: [] });
      });
      afterEach(() => useUIStore.setState({ pendingSync: 0, failedSync: [] }));

      it('names the text it was typed over: the loaded one, or the one the field held', async () => {
        await save('ab');
        expect(sentBases()).toEqual(['a']);
        await save('abc', ['what the field held']);
        expect(sentBases()).toEqual(['what the field held']);
      });

      it('names every unsent text too, the first one always, because the server may still hold it', async () => {
        vi.mocked(api.put).mockResolvedValue({ _optimistic: true });
        await save('ab');
        useUIStore.setState({ pendingSync: 1 });
        await save('abc');
        expect(sentBases()).toEqual(['a', 'ab']);
        for (let i = 0; i < 30; i++) await save(`abc${i}`);
        expect(sentBases()).toHaveLength(20);
        expect(sentBases()![0]).toBe('a');
        expect(sentBases()!.at(-1)).toBe('abc28');
        useUIStore.setState({ pendingSync: 0 });
        vi.mocked(api.put).mockResolvedValue(undefined);
        await save('done');
        expect(sentBases()).toEqual(['abc29']);
        expect(store().noteBases).toEqual({});
      });

      it('shows both texts when the server kept both, and says so', async () => {
        vi.mocked(api.put).mockResolvedValue(answer('from the phone\n\nab'));
        await expect(save('ab ')).resolves.toBe('joined');
        expect(store().currentProfile!.notes['set-1']).toBe('from the phone\n\nab');
      });

      it('does not take a cleaned-up copy of the same text for another one', async () => {
        vi.mocked(api.put).mockResolvedValue(answer('ab'));
        await expect(save('ab ')).resolves.toBeUndefined();
        expect(store().currentProfile!.notes['set-1']).toBe('ab ');
      });

      it('leaves a newer edit alone when an older save comes back with both texts', async () => {
        let respond!: (profile: Profile) => void;
        vi.mocked(api.put).mockImplementationOnce(() => new Promise((resolve) => (respond = resolve)));
        const first = save('ab');
        await save('abc');
        respond(answer('from the phone\n\nab'));
        await first;
        expect(store().currentProfile!.notes['set-1']).toBe('abc');
      });

      it('keeps a refused text in the list of changes that did not sync', async () => {
        vi.mocked(api.put).mockRejectedValue(Object.assign(new Error('too long'), { status: 409, code: 'NOTE_TOO_LONG' }));
        await expect(save('my long text')).rejects.toThrow('too long');
        expect(useUIStore.getState().failedSync).toEqual([
          expect.objectContaining({
            clientId: 'set-note-prof-1-set-1',
            method: 'PUT',
            url: '/profiles/prof-1',
            label: 'Note: my long text',
            body: { noteDeltas: { 'set-1': 'my long text' }, noteBases: { 'set-1': ['a'] } },
          }),
        ]);
        expect(store().currentProfile!.notes['set-1']).toBe('a');
      });

      it('takes the newer note from the live connection, unless this device has unsent edits', () => {
        useFestivalDataStore.setState({ allProfiles: [loaded] });
        const live = (note: string) => store().applyProfilePatch({ profileId: 'prof-1', picks: {}, notes: { 'set-1': note } });
        const shown = () => store().currentProfile!.notes['set-1'];
        expect(live('from the phone')).toBe(true);
        expect(shown()).toBe('from the phone');

        useFestivalDataStore.setState({ savesInFlight: 1 });
        live('older echo');
        useFestivalDataStore.setState({ savesInFlight: 0 });
        useUIStore.setState({ pendingSync: 1 });
        live('older echo');
        useUIStore.setState({ pendingSync: 0 });
        store().applyProfilePatch({ profileId: 'prof-1', picks: {} });
        expect(shown()).toBe('from the phone');

        // The echo of this device's own save must not eat the space it is typing after.
        useFestivalDataStore.setState({ currentProfile: { ...loaded, notes: { 'set-1': 'one ' } } });
        live('one');
        expect(shown()).toBe('one ');
        store().applyProfilePatch({ profileId: 'prof-1', picks: {}, notes: {} });
        expect(store().currentProfile!.notes).toEqual({});
      });
    });

    it('refuses a crew note without sending it, because the server drops that key and would report it saved', async () => {
      await expect(store().saveNote({ festivalId: 'fest-1', setId: 'crew:set-1', note: 'x' })).rejects.toThrow('Crew notes');
      expect(api.put).not.toHaveBeenCalled();
      expect(store().currentProfile!.notes).toEqual({ 'set-1': 'a' });
      expect(store().error).toContain('Crew notes');
    });

    it('gives the old-server fallback the loaded profile maps', () => {
      const oldServer = { status: 400, code: 'VALIDATION_ERROR', message: 'At least one field required' };
      expect(legacyPickBody('/profiles/prof-1', { noteDeltas: { 'set-2': 'b' } }, oldServer)).toEqual({ notes: { 'set-1': 'a', 'set-2': 'b' } });
      expect(legacyPickBody('/profiles/prof-1', { reminderDeltas: { 'set-1': null } }, oldServer)).toEqual({ reminders: {} });
      expect(legacyPickBody('/profiles/other', { noteDeltas: { 'set-2': 'b' } }, oldServer)).toBeNull();
      useFestivalDataStore.setState({ currentProfile: { ...loaded, reminders: undefined } });
      expect(legacyPickBody('/profiles/prof-1', { reminderDeltas: { 'set-2': 30 } }, oldServer)).toEqual({ reminders: { 'set-2': 30 } });
    });
  });

  describe('concurrent sibling mutations (per-key rollback)', () => {
    // A failing mutator must roll back ONLY the key(s) it itself changed against
    // the LATEST profile — never a whole-profile snapshot taken before a
    // concurrent sibling committed its own change while our PUT was in flight.

    it('does not clobber a concurrent saveNote change when savePick fails (cross-field)', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });

      let rejectPick!: (err: Error) => void;
      vi.mocked(api.put)
        .mockImplementationOnce(() => new Promise((_, reject) => (rejectPick = reject))) // savePick PUT stays pending
        .mockResolvedValueOnce(undefined); // saveNote PUT resolves immediately

      const pickPromise = useFestivalDataStore
        .getState()
        .savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });

      await useFestivalDataStore.getState().saveNote({ festivalId: 'fest-1', setId: 'set-3', note: 'meet at rail' });

      rejectPick(new Error('Server error'));
      await expect(pickPromise).rejects.toThrow('Server error');

      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.notes['set-3']).toBe('meet at rail'); // sibling's change survives
      expect(profile.picks['set-2']).toBeUndefined(); // failed call's own change rolled back
      expect(profile.picks['set-1']).toBe('must'); // untouched
      expect(profile.notes['set-1']).toBe('great show'); // untouched
    });

    it('does not clobber a concurrent savePick on a different setId when an earlier savePick fails (same-field)', async () => {
      // The historical trigger: conflict-switch fires two savePick calls at once,
      // both writing the SAME picks field on DIFFERENT setIds. A field-granular
      // rollback would still wipe the sibling; only a key-granular one survives.
      useFestivalDataStore.setState({ currentProfile: mockProfile });

      let rejectFirst!: (err: Error) => void;
      vi.mocked(api.put)
        .mockImplementationOnce(() => new Promise((_, reject) => (rejectFirst = reject)))
        .mockResolvedValueOnce(undefined);

      const first = useFestivalDataStore
        .getState()
        .savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });

      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-3', priority: 'maybe' });

      rejectFirst(new Error('Server error'));
      await expect(first).rejects.toThrow('Server error');

      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.picks['set-3']).toBe('maybe'); // sibling savePick survives
      expect(profile.picks['set-2']).toBeUndefined(); // failed call rolled back
      expect(profile.picks['set-1']).toBe('must'); // untouched
    });

    it('does not clobber a concurrent saveReminder change when savePick fails', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });

      let rejectPick!: (err: Error) => void;
      vi.mocked(api.put)
        .mockImplementationOnce(() => new Promise((_, reject) => (rejectPick = reject)))
        .mockResolvedValueOnce(undefined);

      const pickPromise = useFestivalDataStore
        .getState()
        .savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });

      await useFestivalDataStore.getState().saveReminder({ festivalId: 'fest-1', setId: 'set-3', minutes: 15 });

      rejectPick(new Error('Server error'));
      await expect(pickPromise).rejects.toThrow('Server error');

      const profile = useFestivalDataStore.getState().currentProfile!;
      expect(profile.reminders?.['set-3']).toBe(15); // sibling's reminder survives
      expect(profile.picks['set-2']).toBeUndefined(); // failed call rolled back
      expect(profile.picks['set-1']).toBe('must'); // untouched
    });
  });

  describe('two writes to the same key (an older failure keeps the newer value)', () => {
    type Pending = { resolve: (v?: unknown) => void; reject: (err: Error) => void };
    let puts: Pending[];
    const store = () => useFestivalDataStore.getState();
    const pick = (priority: 'must' | 'want-to-see' | null) => store().savePick({ festivalId: 'fest-1', setId: 'set-2', priority });
    const failed = (write: Promise<unknown>) => expect(write).rejects.toThrow('Server error');

    beforeEach(() => {
      puts = [];
      vi.mocked(api.put).mockImplementation(() => new Promise((resolve, reject) => puts.push({ resolve, reject })));
      useFestivalDataStore.setState({ currentProfile: mockProfile, currentFestivalId: 'fest-1' });
    });
    afterEach(() => {
      vi.mocked(api.put).mockReset();
    });

    it.each(['before', 'after'])('keeps the newer pick when the older one fails %s the newer save', async (order) => {
      const older = pick('must');
      const newer = pick('want-to-see');
      if (order === 'after') {
        puts[1]!.resolve();
        await newer;
      }
      puts[0]!.reject(new Error('Server error'));
      await failed(older);
      puts[1]!.resolve();
      await newer;

      expect(store().currentProfile!.picks['set-2']).toBe('want-to-see');
      expect(store().pickSync['set-2']).toBeUndefined();
      expect(store().error).toBe('Server error');
    });

    it('keeps a pick that was cleared and set again to the value the failed write sent', async () => {
      const first = pick('must');
      const cleared = pick(null);
      const again = pick('must');
      puts[1]!.resolve();
      puts[2]!.resolve();
      await Promise.all([cleared, again]);
      puts[0]!.reject(new Error('Server error'));
      await failed(first);

      expect(store().currentProfile!.picks['set-2']).toBe('must');
    });

    it('returns to the saved pick when the newer write fails first and the older one after it', async () => {
      const older = pick('must');
      const newer = pick('want-to-see');
      puts[1]!.reject(new Error('Server error'));
      await failed(newer);
      puts[0]!.reject(new Error('Server error'));
      await failed(older);

      expect(store().currentProfile!.picks['set-2']).toBeUndefined();
    });

    it('still rolls back when a festival refresh reset pickSync while the write was in flight', async () => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      const write = pick('must');
      vi.mocked(api.get)
        .mockResolvedValueOnce({ ...mockFestival, stages: [], days: [] })
        .mockResolvedValueOnce([mockProfile]);
      await store().selectFestival('fest-1');
      expect(store().currentProfile!.picks['set-2']).toBe('must');
      expect(store().pickSync).toEqual({});

      puts[0]!.reject(new Error('Server error'));
      await failed(write);
      expect(store().currentProfile!.picks['set-2']).toBeUndefined();
    });

    it('keeps the newer note, reminder, interest mark and bulk-changed pick', async () => {
      const olderWrites = [
        store().saveNote({ festivalId: 'fest-1', setId: 'set-2', note: 'old' }),
        store().saveReminder({ festivalId: 'fest-1', setId: 'set-2', minutes: 15 }),
        store().setInterestPriority('lu-a', 'maybe'),
        store().bulkSavePicks(['set-2', 'set-3'], 'maybe'),
        store().restorePicks({ 'set-4': 'maybe' }),
      ];
      const newerWrites = [
        store().saveNote({ festivalId: 'fest-1', setId: 'set-2', note: 'new' }),
        store().saveReminder({ festivalId: 'fest-1', setId: 'set-2', minutes: 30 }),
        store().setInterestPriority('lu-a', 'must'),
        store().bulkSavePicks(['set-2', 'set-4'], 'must'),
      ];
      puts.slice(0, olderWrites.length).forEach((put) => put.reject(new Error('Server error')));
      await Promise.all(olderWrites.map(failed));
      puts.slice(olderWrites.length).forEach((put) => put.resolve());
      await Promise.all(newerWrites);

      const profile = store().currentProfile!;
      expect(profile.notes['set-2']).toBe('new');
      expect(profile.reminders).toEqual({ 'set-2': 30 });
      expect(profile.interests?.['lu-a']?.priority).toBe('must');
      // set-3 had only the failed write, so it still rolls back.
      expect(profile.picks).toEqual({ 'set-1': 'must', 'set-2': 'must', 'set-4': 'must' });
    });
  });

  describe('applyProfilePatch', () => {
    it('keeps the live profile reminders when a picks echo arrives', () => {
      useFestivalDataStore.setState({
        currentProfile: { ...mockProfile, reminders: { 'set-3': 15 } },
        allProfiles: [{ ...mockProfile, reminders: {} }],
      });
      useFestivalDataStore.getState().applyProfilePatch({ profileId: mockProfile.id, picks: { 'set-1': 'must' } });
      expect(useFestivalDataStore.getState().currentProfile!.reminders).toEqual({ 'set-3': 15 });
    });

    describe('crew pick deltas', () => {
      const crewMate = { ...mockProfile, id: 'crew-mate', userId: 'u-mate', picks: { 'set-1': 'must' as const, 'set-2': 'maybe' as const }, updatedAt: 'v1' };
      const seed = (profile = crewMate) => useFestivalDataStore.setState({ currentProfile: mockProfile, allProfiles: [mockProfile, profile] });
      const picksOf = () => useFestivalDataStore.getState().allProfiles.find((p) => p.id === 'crew-mate')!;
      const apply = (patch: object) => useFestivalDataStore.getState().applyProfilePatch({ profileId: 'crew-mate', ...patch });

      it('applies set and remove to the loaded picks and tracks the new version', () => {
        seed();
        expect(apply({ picksDelta: { set: { 'set-3': 'want-to-see', 'set-2': 'must' }, remove: ['set-1'] }, prevUpdatedAt: 'v1', picksCount: 2, updatedAt: 'v2' })).toBe(true);
        expect(picksOf().picks).toEqual({ 'set-2': 'must', 'set-3': 'want-to-see' });
        expect(picksOf().updatedAt).toBe('v2');
      });

      it('refuses, so the caller reloads, when the count after the change differs', () => {
        seed();
        expect(apply({ picksDelta: { set: { 'set-3': 'must' }, remove: [] }, picksCount: 2 })).toBe(false);
        expect(picksOf().picks).toEqual(crewMate.picks);
      });

      it('refuses when prevUpdatedAt names another version than the loaded one', () => {
        seed();
        expect(apply({ picksDelta: { set: { 'set-2': 'must' }, remove: [] }, prevUpdatedAt: 'v0', picksCount: 2 })).toBe(false);
        expect(picksOf().picks['set-2']).toBe('maybe');
      });

      it('refuses when the cold-start cache blanked updatedAt, since the picks have unknown age', () => {
        seed({ ...crewMate, updatedAt: '' });
        expect(apply({ picksDelta: { set: { 'set-2': 'must' }, remove: [] }, prevUpdatedAt: 'v1', picksCount: 2 })).toBe(false);
      });

      it('refuses for a profile that is not loaded', () => {
        seed();
        expect(useFestivalDataStore.getState().applyProfilePatch({ profileId: 'nobody', picksDelta: { set: {}, remove: [] } })).toBe(false);
      });

      it('refuses for the own profile, which may hold queued writes', () => {
        seed();
        expect(useFestivalDataStore.getState().applyProfilePatch({ profileId: mockProfile.id, picksDelta: { set: { 'set-9': 'must' }, remove: [] } })).toBe(false);
      });

      it('still applies a full map and records its version', () => {
        seed();
        expect(apply({ picks: { 'set-5': 'must' }, updatedAt: 'v3' })).toBe(true);
        expect(picksOf().picks).toEqual({ 'set-5': 'must' });
        expect(picksOf().updatedAt).toBe('v3');
      });
    });
  });

  describe('offline queue integration', () => {
    // offlinePut now delegates to api.put, which owns offline interception
    // (api routes to the platform queue when offlineMode is set). Here api is
    // fully mocked, so we just assert the store calls api.put with the
    // deterministic clientId + label and that the optimistic update survives.
    it('routes the write through api.put with a deterministic clientId', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().savePick({
        festivalId: 'fest-1',
        setId: 'set-2',
        priority: 'maybe',
      });

      expect(api.put).toHaveBeenCalledWith(
        `/profiles/${mockProfile.id}`,
        expect.objectContaining({ pickDeltas: { 'set-2': 'maybe' } }),
        expect.objectContaining({ clientId: `pick-${mockProfile.id}-set-2` }),
      );
      // Optimistic update should have taken effect.
      expect(useFestivalDataStore.getState().currentProfile!.picks['set-2']).toBe('maybe');
    });

    it('keeps the optimistic update when api.put resolves (offline synthetic)', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      // Simulate the offline synthetic optimistic result api would return.
      vi.mocked(api.put).mockResolvedValueOnce({ _optimistic: true } as never);

      await useFestivalDataStore.getState().savePick({
        festivalId: 'fest-1',
        setId: 'set-2',
        priority: 'want-to-see',
      });

      expect(api.put).toHaveBeenCalled();
      expect(useFestivalDataStore.getState().currentProfile!.picks['set-2']).toBe('want-to-see');
    });
  });

  describe('dropping a pick drops its reminder (planning-2)', () => {
    const withReminder: Profile = { ...mockProfile, reminders: { 'set-1': 15, 'set-9': 30 } };

    it('savePick(null) on a set with a reminder sends the picks PUT, then the reminders PUT', async () => {
      useFestivalDataStore.setState({ currentProfile: withReminder });
      vi.mocked(api.put).mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-1', priority: null });

      expect(api.put).toHaveBeenCalledTimes(2);
      expect(vi.mocked(api.put).mock.calls[0]![1]).toEqual({ pickDeltas: { 'set-1': null } });
      expect(vi.mocked(api.put).mock.calls[0]![2]).toMatchObject({ clientId: 'pick-prof-1-set-1' });
      expect(vi.mocked(api.put).mock.calls[1]![1]).toEqual({ reminderDeltas: { 'set-1': null } });
      expect(vi.mocked(api.put).mock.calls[1]![2]).toMatchObject({ clientId: 'set-reminder-prof-1-set-1' });
      expect(useFestivalDataStore.getState().currentProfile!.reminders).toEqual({ 'set-9': 30 });
    });

    it('removePick on a set with a reminder sends both PUTs', async () => {
      useFestivalDataStore.setState({ currentProfile: withReminder });
      vi.mocked(api.put).mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().removePick('fest-1', 'set-1');

      expect(api.put).toHaveBeenCalledTimes(2);
      expect(useFestivalDataStore.getState().currentProfile!.reminders).toEqual({ 'set-9': 30 });
    });

    it('clearing a pick without a reminder sends one PUT', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-1', priority: null });

      expect(api.put).toHaveBeenCalledTimes(1);
    });

    it('setting a pick never touches the reminder', async () => {
      useFestivalDataStore.setState({ currentProfile: withReminder });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-1', priority: 'maybe' });

      expect(api.put).toHaveBeenCalledTimes(1);
      expect(useFestivalDataStore.getState().currentProfile!.reminders).toEqual({ 'set-1': 15, 'set-9': 30 });
    });

    it('a failing reminder clear leaves the pick cleared and does not throw', async () => {
      useFestivalDataStore.setState({ currentProfile: withReminder });
      vi.mocked(api.put).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Server error'));

      await expect(
        useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-1', priority: null }),
      ).resolves.toBeUndefined();

      const state = useFestivalDataStore.getState();
      expect(state.currentProfile!.picks['set-1']).toBeUndefined();
      expect(state.currentProfile!.reminders?.['set-1']).toBe(15); // reminder rolled back, still visible
      expect(state.error).toBe('Server error');
      expect(state.pickSync['set-1']).toBeUndefined();
    });
  });

  describe('pick save state (F-A)', () => {
    it('a 500 rolls back the pick and marks it failed; retryPick re-sends and clears it', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile, currentFestivalId: 'fest-1' });
      vi.mocked(api.put).mockRejectedValueOnce(Object.assign(new Error('Server error'), { status: 500 }));

      await expect(
        useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' }),
      ).rejects.toThrow('Server error');

      let state = useFestivalDataStore.getState();
      expect(state.currentProfile!.picks['set-2']).toBeUndefined();
      expect(state.pickSync['set-2']).toEqual({ state: 'failed', priority: 'must' });

      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().retryPick('set-2');

      state = useFestivalDataStore.getState();
      expect(api.put).toHaveBeenCalledTimes(2);
      expect(state.currentProfile!.picks['set-2']).toBe('must');
      expect(state.pickSync['set-2']).toBeUndefined();
    });

    it('a failed removePick keeps the pick and marks it failed with priority null', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));

      await expect(useFestivalDataStore.getState().removePick('fest-1', 'set-1')).rejects.toThrow();

      const state = useFestivalDataStore.getState();
      expect(state.currentProfile!.picks['set-1']).toBe('must');
      expect(state.pickSync['set-1']).toEqual({ state: 'failed', priority: null });
    });

    it('does not mark a pick failed when there is no profile', async () => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      await expect(
        useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' }),
      ).rejects.toThrow('No active profile');
      expect(useFestivalDataStore.getState().pickSync).toEqual({});
    });

    it('retryPick does nothing without a failed entry', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile, currentFestivalId: 'fest-1' });
      await useFestivalDataStore.getState().retryPick('set-2');
      expect(api.put).not.toHaveBeenCalled();
    });

    it('retryPick that fails again keeps the entry failed and does not throw', async () => {
      useFestivalDataStore.setState({
        currentProfile: mockProfile,
        currentFestivalId: 'fest-1',
        pickSync: { 'set-2': { state: 'failed', priority: 'maybe' } },
      });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));

      await expect(useFestivalDataStore.getState().retryPick('set-2')).resolves.toBeUndefined();
      expect(useFestivalDataStore.getState().pickSync['set-2']).toEqual({ state: 'failed', priority: 'maybe' });
    });

    it('shows saving while the PUT runs', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      let resolvePut!: (v: unknown) => void;
      vi.mocked(api.put).mockImplementationOnce(() => new Promise((r) => (resolvePut = r)));

      const p = useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'maybe' });
      expect(useFestivalDataStore.getState().pickSync['set-2']).toEqual({ state: 'saving', priority: 'maybe' });
      expect(useFestivalDataStore.getState().savesInFlight).toBe(1);

      resolvePut(undefined);
      await p;
      expect(useFestivalDataStore.getState().pickSync['set-2']).toBeUndefined();
    });

    it('a queued outcome gives state queued; the queue draining (pendingSync 1 -> 0) clears it', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      vi.mocked(api.put).mockResolvedValueOnce({ _optimistic: true } as never);

      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'maybe' });
      expect(useFestivalDataStore.getState().pickSync['set-2']).toEqual({ state: 'queued', priority: 'maybe' });
      expect(useFestivalDataStore.getState().lastSavedAt).toBeNull();

      useUIStore.setState({ pendingSync: 1 });
      expect(useFestivalDataStore.getState().pickSync['set-2']?.state).toBe('queued');
      useUIStore.setState({ pendingSync: 0 });
      expect(useFestivalDataStore.getState().pickSync['set-2']).toBeUndefined();
    });

    it('the queue draining keeps failed entries', () => {
      useFestivalDataStore.setState({
        pickSync: { a: { state: 'queued', priority: 'must' }, b: { state: 'failed', priority: 'maybe' } },
      });
      useUIStore.setState({ pendingSync: 2 });
      useUIStore.setState({ pendingSync: 0 });
      expect(useFestivalDataStore.getState().pickSync).toEqual({ b: { state: 'failed', priority: 'maybe' } });
    });

    it('savesInFlight returns to 0 after success and after failure; lastSavedAt only on a sent outcome', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });

      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));
      await expect(
        useFestivalDataStore.getState().saveNote({ festivalId: 'fest-1', setId: 'set-2', note: 'x' }),
      ).rejects.toThrow();
      expect(useFestivalDataStore.getState().savesInFlight).toBe(0);
      expect(useFestivalDataStore.getState().lastSavedAt).toBeNull();

      vi.mocked(api.put).mockResolvedValueOnce({ _optimistic: true } as never);
      await useFestivalDataStore.getState().saveReminder({ festivalId: 'fest-1', setId: 'set-2', minutes: 15 });
      expect(useFestivalDataStore.getState().savesInFlight).toBe(0);
      expect(useFestivalDataStore.getState().lastSavedAt).toBeNull();

      vi.mocked(api.put).mockResolvedValueOnce(undefined);
      await useFestivalDataStore.getState().bulkSavePicks(['set-5'], 'maybe');
      expect(useFestivalDataStore.getState().savesInFlight).toBe(0);
      expect(useFestivalDataStore.getState().lastSavedAt).toEqual(expect.any(Number));
    });

    it('a successful selectFestival resets pickSync', async () => {
      useFestivalDataStore.setState({ pickSync: { x: { state: 'failed', priority: 'must' } } });
      vi.mocked(api.get).mockResolvedValueOnce({ ...mockFestival, stages: [], days: [] });
      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().pickSync).toEqual({});
    });
  });

  describe('a failed festival switch keeps the current festival (schedule-14)', () => {
    it('keeps currentFestivalId equal to the loaded festival id', async () => {
      useFestivalDataStore.setState({ currentFestivalId: 'fest-1', currentFestival: mockFestival });
      vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));

      await expect(useFestivalDataStore.getState().selectFestival('fest-2')).rejects.toThrow();

      const state = useFestivalDataStore.getState();
      expect(state.currentFestivalId).toBe('fest-1');
      expect(state.currentFestival?.id).toBe('fest-1');
      expect(state.error).toBe('offline');
    });

    it('keeps the requested id when no festival data is loaded (cold offline start)', async () => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
      await expect(useFestivalDataStore.getState().selectFestival('fest-2')).rejects.toThrow();
      expect(useFestivalDataStore.getState().currentFestivalId).toBe('fest-2');
    });
  });

  describe('refreshFailed (quiet stale row)', () => {
    const detail = {
      ...mockFestival,
      stages: [],
      days: [{ id: 'd1', festivalId: 'fest-1', date: '2026-06-01', createdAt: '', updatedAt: '', sets: [{ id: 'set-1', festivalId: 'fest-1', stageId: 's1', startTime: '14:00', endTime: '15:00', createdAt: '', updatedAt: '' }] }],
    };

    it('stays false when the first load fails with nothing cached', async () => {
      vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
      await expect(useFestivalDataStore.getState().selectFestival('fest-1')).rejects.toThrow();
      expect(useFestivalDataStore.getState().refreshFailed).toBe(false);
    });

    it('turns true when a refresh fails over loaded sets and clears on the next success', async () => {
      vi.mocked(api.get).mockResolvedValueOnce(detail);
      await useFestivalDataStore.getState().selectFestival('fest-1');
      vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
      await expect(useFestivalDataStore.getState().selectFestival('fest-1')).rejects.toThrow();
      expect(useFestivalDataStore.getState().refreshFailed).toBe(true);
      vi.mocked(api.get).mockResolvedValueOnce(detail);
      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().refreshFailed).toBe(false);
    });

    it.each([
      ['turns true over saved profiles of the same festival', 'fest-1', true],
      ['stays false with nothing saved for the festival', 'fest-OTHER', false],
    ])('when only the profile read fails, %s', async (_name, cachedId, expected) => {
      useAuthStore.setState({ user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' } });
      useFestivalDataStore.setState({ allProfiles: [mockProfile], _cachedFestivalId: cachedId, refreshFailed: false });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.mocked(api.get).mockResolvedValueOnce(detail).mockRejectedValueOnce(new Error('offline'));
      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().refreshFailed).toBe(expected);
      warn.mockRestore();
    });
  });

  describe('restorePicks (plan-import undo)', () => {
    it('sends one delta PUT, with a null for each key whose previous value is undefined', async () => {
      useFestivalDataStore.setState({
        currentProfile: { ...mockProfile, picks: { 'set-1': 'must', 'set-2': 'must', 'set-3': 'maybe' } },
      });
      vi.mocked(api.put).mockResolvedValueOnce(undefined);

      await useFestivalDataStore.getState().restorePicks({ 'set-2': undefined, 'set-3': 'want-to-see' });

      expect(api.put).toHaveBeenCalledTimes(1);
      expect(api.put).toHaveBeenCalledWith(
        '/profiles/prof-1',
        {
          pickDeltas: { 'set-2': null, 'set-3': 'want-to-see' },
        },
        expect.objectContaining({ clientId: expect.stringMatching(/^bulk-prof-1-/) }),
      );
      expect(useFestivalDataStore.getState().currentProfile!.picks).toEqual({ 'set-1': 'must', 'set-3': 'want-to-see' });
    });

    it('rolls back only its keys on failure and re-throws', async () => {
      useFestivalDataStore.setState({ currentProfile: { ...mockProfile, picks: { 'set-1': 'must', 'set-2': 'must' } } });
      vi.mocked(api.put).mockRejectedValueOnce(new Error('Server error'));

      await expect(useFestivalDataStore.getState().restorePicks({ 'set-2': undefined })).rejects.toThrow();

      const state = useFestivalDataStore.getState();
      expect(state.currentProfile!.picks).toEqual({ 'set-1': 'must', 'set-2': 'must' });
      expect(state.error).toBe('Server error');
    });

    it('writes nothing for an empty map', async () => {
      useFestivalDataStore.setState({ currentProfile: mockProfile });
      await useFestivalDataStore.getState().restorePicks({});
      expect(api.put).not.toHaveBeenCalled();
    });
  });

  // ── F1: bounded, crew-scoped allProfiles persistence ─────────────────────
  describe('persist partialize (F1: allProfiles snapshot)', () => {
    // Reach into the persist middleware's configured partialize so we test the
    // exact serialization the store ships, not a re-implementation.
    const partialize = (state: ReturnType<typeof useFestivalDataStore.getState>) =>
      (
        useFestivalDataStore as unknown as {
          persist: { getOptions: () => { partialize: (s: typeof state) => Record<string, unknown> } };
        }
      ).persist
        .getOptions()
        .partialize(state);

    function profile(i: number): Profile {
      return {
        id: `prof-${i}`,
        userId: `user-${i}`,
        name: `User ${i}`,
        festivalId: 'fest-1',
        picks: { [`set-${i}`]: 'must' },
        notes: { [`set-${i}`]: 'secret note' },
        reminders: { [`set-${i}`]: 15 },
        updatedAt: '2026-01-01T00:00:00Z',
      };
    }

    it('persists allProfiles SLIMMED to { id, userId, name, picks } only', () => {
      useFestivalDataStore.setState({
        allProfiles: [profile(1)],
        _cachedFestivalId: 'fest-1',
        _profilesCachedAt: 123,
        _festivalCachedAt: 456,
      });
      const out = partialize(useFestivalDataStore.getState()) as { allProfiles: Record<string, unknown>[] };
      expect(out.allProfiles).toHaveLength(1);
      const p = out.allProfiles[0]!;
      expect(p.id).toBe('prof-1');
      expect(p.userId).toBe('user-1');
      expect(p.name).toBe('User 1');
      expect(p.picks).toEqual({ 'set-1': 'must' });
      // notes/reminders are dropped (not read by overlap/digest), notes backfilled empty.
      expect(p.notes).toEqual({});
      expect('reminders' in p).toBe(false);
      // festivalId backfilled from the cached-festival tag.
      expect(p.festivalId).toBe('fest-1');
    });

    it('caps the persisted snapshot at MAX_CACHED_PROFILES (60)', () => {
      const many = Array.from({ length: 200 }, (_, i) => profile(i));
      useFestivalDataStore.setState({ allProfiles: many, _cachedFestivalId: 'fest-1' });
      const out = partialize(useFestivalDataStore.getState()) as { allProfiles: unknown[] };
      expect(out.allProfiles).toHaveLength(60);
    });

    it('persists the freshness + staleness-guard bookkeeping fields', () => {
      useFestivalDataStore.setState({
        allProfiles: [],
        _cachedFestivalId: 'fest-1',
        _profilesCachedAt: 111,
        _festivalCachedAt: 222,
      });
      const out = partialize(useFestivalDataStore.getState()) as Record<string, unknown>;
      expect(out._cachedFestivalId).toBe('fest-1');
      expect(out._profilesCachedAt).toBe(111);
      expect(out._festivalCachedAt).toBe(222);
    });
  });

  describe('persist skips a write when no persisted field changed', () => {
    const KEY = 'festie-festival';
    const asyncSetItem = () => vi.fn(async (_key: string, _value: string) => {});

    /** A fresh store on an async adapter, as on mobile, hydrated and with its first write done. */
    async function freshStore(setItem: ReturnType<typeof asyncSetItem>) {
      vi.resetModules();
      const { configureStorage } = await import('../platform/storage');
      configureStorage({ getItem: async () => null, setItem, removeItem: async () => {} });
      const { useFestivalDataStore: store } = await import('./festivalDataStore');
      await store.persist.rehydrate();
      store.setState({ _festivalCachedAt: 1 });
      await Promise.resolve();
      setItem.mockClear();
      return store;
    }

    it('writes for a change to every persisted field, and only for those', async () => {
      const setItem = asyncSetItem();
      const store = await freshStore(setItem);
      const { partialize } = store.persist.getOptions();
      const keys = Object.keys(partialize!(store.getState()) as object);
      expect(keys).toHaveLength(12);
      for (const key of keys) {
        const value = key === 'allProfiles' ? [mockProfile] : { changed: key };
        store.setState({ [key]: value });
        expect(setItem, key).toHaveBeenCalledTimes(1);
        const [name, text] = setItem.mock.calls[0]!;
        expect(name).toBe(KEY);
        expect(text).toBe(JSON.stringify({ state: partialize!(store.getState()), version: 0 }));
        store.setState({ error: key, savesInFlight: 1, lastSavedAt: 5, pickSync: {} });
        expect(setItem, key).toHaveBeenCalledTimes(1);
        setItem.mockClear();
      }
    });

    it('writes again after a rejected write, a clearStorage and a rehydrate', async () => {
      const setItem = asyncSetItem();
      const store = await freshStore(setItem);
      const touch = async () => {
        await Promise.resolve(store.setState({ error: null })).catch(() => {});
      };

      setItem.mockRejectedValueOnce(new Error('disk full'));
      await Promise.resolve(store.setState({ _festivalCachedAt: 2 })).catch(() => {});
      await touch();
      expect(setItem).toHaveBeenCalledTimes(2);
      await touch();
      expect(setItem).toHaveBeenCalledTimes(2);

      store.persist.clearStorage();
      await touch();
      expect(setItem).toHaveBeenCalledTimes(3);

      await store.persist.rehydrate();
      await touch();
      expect(setItem).toHaveBeenCalledTimes(4);
    });

    it('writes again after localStorage throws on quota', () => {
      const setItem = vi.spyOn(localStorage, 'setItem');
      try {
        setItem.mockImplementationOnce(() => {
          throw new Error('QuotaExceededError');
        });
        expect(() => useFestivalDataStore.setState({ _festivalCachedAt: 99 })).toThrow('QuotaExceededError');
        // Still synchronous on localStorage: a promise here would turn act(() => setState(...)) async.
        expect(useFestivalDataStore.setState({ error: null })).toBeUndefined();
        expect(setItem).toHaveBeenCalledTimes(2);
        expect(JSON.parse(localStorage.getItem(KEY)!).state._festivalCachedAt).toBe(99);
      } finally {
        setItem.mockRestore();
      }
    });
  });

  // ── F1: selectFestival freshness stamps + cross-festival staleness guard ──
  describe('selectFestival F1 bookkeeping', () => {
    it('stamps _festivalCachedAt, _profilesCachedAt and _cachedFestivalId on success', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      const detailResponse = { ...mockFestival, stages: [], days: [] };
      vi.mocked(api.get).mockResolvedValueOnce(detailResponse).mockResolvedValueOnce([mockProfile]);

      const before = Date.now();
      await useFestivalDataStore.getState().selectFestival('fest-1');
      const state = useFestivalDataStore.getState();
      expect(state._cachedFestivalId).toBe('fest-1');
      expect(state._festivalCachedAt).toBeGreaterThanOrEqual(before);
      expect(state._profilesCachedAt).toBeGreaterThanOrEqual(before);
    });

    // The festival GET answers through api.get; the Date header reaches the store via onResponse.
    const mockFestivalResponse = (date: string | null) =>
      vi.mocked(api.get).mockImplementationOnce(async (_path, options) => {
        options?.onResponse?.({ headers: new Headers(date ? { Date: date } : {}) } as Response);
        return { ...mockFestival, stages: [], days: [] } as never;
      });

    it('keeps the prior _festivalCachedAt when a 200 arrives while offline (service-worker cache)', async () => {
      // Web: the SW answers GET /festivals/:id from cache with no network, so the 200 is not fresh data.
      useUIStore.setState({ offlineMode: true });
      const lastRealFetch = Date.now() - 10 * 60_000;
      useFestivalDataStore.setState({
        currentFestival: mockFestival,
        _festivalCachedAt: lastRealFetch,
        _cachedFestivalId: 'fest-1',
      });
      mockFestivalResponse(null);

      await useFestivalDataStore.getState().selectFestival('fest-1');

      expect(useFestivalDataStore.getState()._festivalCachedAt).toBe(lastRealFetch);
    });

    it("does not carry another festival's _festivalCachedAt into an offline festival switch", async () => {
      useUIStore.setState({ offlineMode: true });
      useFestivalDataStore.setState({
        currentFestival: { ...mockFestival, id: 'fest-other' },
        _festivalCachedAt: Date.now() - 60_000,
        _cachedFestivalId: 'fest-other',
      });
      mockFestivalResponse(null);

      await useFestivalDataStore.getState().selectFestival('fest-1');

      expect(useFestivalDataStore.getState()._festivalCachedAt).toBeNull();
    });

    it('does not stamp _festivalCachedAt for a cached 200 when the OS reports offline', async () => {
      vi.stubGlobal('navigator', { onLine: false });
      useFestivalDataStore.setState({ _festivalCachedAt: null });
      mockFestivalResponse(null);

      await useFestivalDataStore.getState().selectFestival('fest-1');

      expect(useFestivalDataStore.getState()._festivalCachedAt).toBeNull();
    });

    it('stamps the response Date when a cached 200 arrives while the browser still reports online', async () => {
      // Dead connection, navigator.onLine true, offlineMode false: only the Date header shows the age.
      const cachedAt = Date.now() - 20 * 60_000;
      mockFestivalResponse(new Date(cachedAt).toUTCString());

      await useFestivalDataStore.getState().selectFestival('fest-1');

      expect(useFestivalDataStore.getState()._festivalCachedAt).toBe(Math.floor(cachedAt / 1000) * 1000);
    });

    it('stamps now when the response Date is within device clock skew', async () => {
      const before = Date.now();
      mockFestivalResponse(new Date(before - 30_000).toUTCString());

      await useFestivalDataStore.getState().selectFestival('fest-1');

      expect(useFestivalDataStore.getState()._festivalCachedAt).toBeGreaterThanOrEqual(before);
    });

    it('preserves persisted allProfiles offline ONLY when they belong to this festival', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      const cachedProfiles = [mockProfile];
      useFestivalDataStore.setState({ allProfiles: cachedProfiles, _cachedFestivalId: 'fest-1' });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const detailResponse = { ...mockFestival, stages: [], days: [] };
      const offline = new Error('Network request failed');
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailResponse)
        .mockRejectedValueOnce(offline); // /profiles offline

      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual(cachedProfiles);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('profiles fetch failed'), 'fest-1', offline);
      warn.mockRestore();
    });

    it('DROPS a persisted allProfiles snapshot from a DIFFERENT festival (staleness guard)', async () => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      // Cached profiles belong to fest-OTHER; selecting fest-1 offline must not
      // bleed another festival's crew picks into the overlap/digest views.
      useFestivalDataStore.setState({ allProfiles: [mockProfile], _cachedFestivalId: 'fest-OTHER' });

      const detailResponse = { ...mockFestival, stages: [], days: [] };
      vi.mocked(api.get)
        .mockResolvedValueOnce(detailResponse)
        .mockRejectedValueOnce(new Error('Network request failed'));

      await useFestivalDataStore.getState().selectFestival('fest-1');
      expect(useFestivalDataStore.getState().allProfiles).toEqual([]);
    });
  });

  describe('joinFestival and auto-join on first write', () => {
    const joinedProfile: Profile = {
      id: 'prof-new',
      userId: 'user-1',
      festivalId: 'fest-1',
      picks: {},
      notes: {},
      updatedAt: '2026-01-01T00:00:00Z',
    };

    beforeEach(() => {
      useAuthStore.setState({
        user: { id: 'user-1', username: 'alice', createdAt: '', updatedAt: '' },
      });
      useFestivalDataStore.setState({ currentFestivalId: 'fest-1', currentProfile: null });
      vi.mocked(api.post).mockResolvedValue({});
      vi.mocked(api.get).mockResolvedValue([joinedProfile]);
      vi.mocked(api.put).mockResolvedValue(undefined);
    });

    it('joinFestival posts /profiles, then loads profiles and sets currentProfile', async () => {
      await useFestivalDataStore.getState().joinFestival('fest-1');
      expect(api.post).toHaveBeenCalledWith('/profiles', { festivalId: 'fest-1' });
      expect(api.get).toHaveBeenCalledWith('/profiles/fest-1');
      expect(useFestivalDataStore.getState().currentProfile).toEqual(joinedProfile);
    });

    it('offline first pick queues the join, picks on a placeholder, and the replay swaps in the real profile', async () => {
      const clientId = 'POST:/profiles:join-fest-1';
      useUIStore.setState({ offlineMode: true });
      vi.mocked(api.post).mockImplementation(async (_path, _body, opts) => {
        const queued = { festivalId: 'fest-1', id: clientId, _optimistic: true };
        opts?.onOptimisticCreate?.(queued);
        return queued;
      });
      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });
      expect(api.post).toHaveBeenCalledWith('/profiles', { festivalId: 'fest-1' }, expect.objectContaining({ clientId }));
      expect(api.get).not.toHaveBeenCalled();
      expect(api.put).toHaveBeenCalledWith(`/profiles/${clientId}`, expect.anything(), expect.anything());
      expect(useFestivalDataStore.getState().currentProfile).toMatchObject({ id: clientId, picks: { 'set-2': 'must' } });

      await enqueueMutation({ clientId, url: '/profiles', method: 'POST', body: { festivalId: 'fest-1' }, label: 'Join festival' });
      useUIStore.setState({ offlineMode: false });
      vi.mocked(api.post).mockReset().mockResolvedValue({ ...joinedProfile, picks: { 'set-1': 'maybe' } });
      await drainQueue();
      expect(useFestivalDataStore.getState().currentProfile).toMatchObject({
        id: 'prof-new',
        picks: { 'set-1': 'maybe', 'set-2': 'must' },
      });
    });

    it('writes an offline first pick before the queue stored the join, so a reload in that time keeps it', async () => {
      const clientId = 'POST:/profiles:join-fest-1';
      useUIStore.setState({ offlineMode: true });
      vi.mocked(api.post).mockImplementation((_path, _body, opts) => {
        opts?.onOptimisticCreate?.({ festivalId: 'fest-1', id: clientId, _optimistic: true });
        return new Promise(() => {});
      });
      try {
        await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });
        expect(api.put).toHaveBeenCalledWith(`/profiles/${clientId}`, expect.anything(), expect.anything());
      } finally {
        useUIStore.setState({ offlineMode: false });
      }
    });

    it('tells the caller when an offline join could not be queued', async () => {
      useUIStore.setState({ offlineMode: true });
      vi.mocked(api.post).mockRejectedValue(new Error('no'));
      try {
        await expect(useFestivalDataStore.getState().joinFestival('fest-1')).rejects.toThrow('no');
      } finally {
        useUIStore.setState({ offlineMode: false });
      }
    }, 1000);

    it('savePick with no profile joins once, then writes the pick to the new profile', async () => {
      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(api.put).toHaveBeenCalledWith(
        '/profiles/prof-new',
        { pickDeltas: { 'set-2': 'must' } },
        expect.anything(),
      );
      expect(useFestivalDataStore.getState().currentProfile!.picks).toEqual({ 'set-2': 'must' });
    });

    it('two concurrent savePick calls with no profile send exactly one POST', async () => {
      const { savePick } = useFestivalDataStore.getState();
      await Promise.all([
        savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' }),
        savePick({ festivalId: 'fest-1', setId: 'set-3', priority: 'maybe' }),
      ]);
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(useFestivalDataStore.getState().currentProfile!.picks).toEqual({ 'set-2': 'must', 'set-3': 'maybe' });
    });

    it('savePick with no profile and no user saves a guest pick and sends no POST', async () => {
      useAuthStore.setState({ user: null });
      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });
      expect(useFestivalDataStore.getState().guestPicks).toEqual({ 'fest-1': { 'set-2': 'must' } });
      expect(api.post).not.toHaveBeenCalled();
    });

    it('hydration merge keeps persisted picks of a festival when a pick was made before hydration', () => {
      const merge = useFestivalDataStore.persist.getOptions().merge!;
      const current: ReturnType<typeof useFestivalDataStore.getState> = { ...useFestivalDataStore.getState(), guestPicks: { 'fest-1': { 'set-2': 'must' } } };
      const persisted = { guestPicks: { 'fest-1': { 'set-1': 'maybe', 'set-2': 'maybe' }, 'fest-2': { 'set-9': 'must' } } };
      const merged = merge(persisted, current) as { guestPicks: Record<string, Record<string, string>> };
      expect(merged.guestPicks).toEqual({ 'fest-1': { 'set-1': 'maybe', 'set-2': 'must' }, 'fest-2': { 'set-9': 'must' } });
    });

    it('hydration merge keeps a guest unpick made before hydration removed', async () => {
      useAuthStore.setState({ user: null });
      useFestivalDataStore.setState({ currentFestivalId: 'fest-1', currentProfile: null, guestPicks: {} });
      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });
      await useFestivalDataStore.getState().removePick('fest-1', 'set-2');
      const merge = useFestivalDataStore.persist.getOptions().merge!;
      const persisted = { currentFestivalId: 'fest-1', guestPicks: { 'fest-1': { 'set-1': 'maybe', 'set-2': 'maybe' } } };
      const merged = merge(persisted, useFestivalDataStore.getState()) as { guestPicks: Record<string, Record<string, string>> };
      expect(merged.guestPicks).toEqual({ 'fest-1': { 'set-1': 'maybe' } });
    });

    it('hydration merge keeps a guest unpick made through savePick(null) removed', async () => {
      useAuthStore.setState({ user: null });
      useFestivalDataStore.setState({ currentFestivalId: 'fest-1', currentProfile: null, guestPicks: {} });
      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' });
      await useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: null });
      const merge = useFestivalDataStore.persist.getOptions().merge!;
      const persisted = { currentFestivalId: 'fest-1', guestPicks: { 'fest-1': { 'set-1': 'maybe', 'set-2': 'maybe' } } };
      const merged = merge(persisted, useFestivalDataStore.getState()) as { guestPicks: Record<string, Record<string, string>> };
      expect(merged.guestPicks).toEqual({ 'fest-1': { 'set-1': 'maybe' } });
    });

    it('savePick for a festival other than the selected one throws and sends no POST', async () => {
      await expect(
        useFestivalDataStore.getState().savePick({ festivalId: 'fest-2', setId: 'set-2', priority: 'must' }),
      ).rejects.toThrow('No active profile');
      expect(api.post).not.toHaveBeenCalled();
    });

    it('saveReminder with no profile joins first', async () => {
      await useFestivalDataStore.getState().saveReminder({ festivalId: 'fest-1', setId: 'set-2', minutes: 15 });
      expect(api.post).toHaveBeenCalledWith('/profiles', { festivalId: 'fest-1' });
      expect(api.put).toHaveBeenCalledWith('/profiles/prof-new', { reminderDeltas: { 'set-2': 15 } }, expect.anything());
    });

    it('bulkSavePicks with no profile joins the selected festival first', async () => {
      await expect(useFestivalDataStore.getState().bulkSavePicks(['set-2'], 'maybe')).resolves.toBe(1);
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(useFestivalDataStore.getState().currentProfile!.picks).toEqual({ 'set-2': 'maybe' });
    });

    describe('when the user opens another festival while the join loads', () => {
      const profileB: Profile = { ...joinedProfile, id: 'prof-B', festivalId: 'fest-B', picks: { 'set-B': 'maybe' } };

      /** Start a write on fest-1, hold its GET /profiles, switch to fest-B, then let the GET answer. */
      async function switchDuringJoin(write: () => Promise<unknown>, loadedB: Profile | null): Promise<unknown> {
        let release!: (profiles: Profile[]) => void;
        vi.mocked(api.post).mockResolvedValue(joinedProfile);
        vi.mocked(api.get).mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
        const settled = write().then(() => null, (err: unknown) => err);
        await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith('/profiles/fest-1'));
        useFestivalDataStore.setState({ currentFestivalId: 'fest-B', currentProfile: loadedB });
        release([joinedProfile]);
        return settled;
      }

      it.each([['loaded', profileB], ['still loading', null]])(
        'savePick writes to the joined profile and leaves the new festival alone (its profile %s)',
        async (_label, loadedB) => {
          const { savePick } = useFestivalDataStore.getState();
          const err = await switchDuringJoin(() => savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' }), loadedB);
          expect(err).toBeNull();
          expect(vi.mocked(api.put).mock.calls.map(([path, body]) => [path, body])).toEqual([
            ['/profiles/prof-new', { pickDeltas: { 'set-2': 'must' } }],
          ]);
          expect(useFestivalDataStore.getState()).toMatchObject({ currentProfile: loadedB, pickSync: {}, error: null });
        },
      );

      it.each([
        ['bulkSavePicks', () => useFestivalDataStore.getState().bulkSavePicks(['set-2'], 'maybe')],
        ['saveReminder', () => useFestivalDataStore.getState().saveReminder({ festivalId: 'fest-1', setId: 'set-2', minutes: 15 })],
        ['toggleInterest', () => useFestivalDataStore.getState().toggleInterest('entry-1')],
      ])('%s fails without writing to the new festival', async (_name, write) => {
        const err = await switchDuringJoin(write, profileB);
        expect(err).toMatchObject({ message: expect.stringContaining('You switched festivals') });
        expect(api.put).not.toHaveBeenCalled();
        expect(useFestivalDataStore.getState().currentProfile).toEqual(profileB);
      });
    });

    it('passes a join failure to the caller unchanged', async () => {
      const err = new Error('Too many requests');
      vi.mocked(api.post).mockRejectedValueOnce(err);
      await expect(
        useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' }),
      ).rejects.toBe(err);
      expect(api.put).not.toHaveBeenCalled();
    });

    it('a failed join leaves a visible failed pick that Retry can save', async () => {
      vi.mocked(api.post).mockRejectedValueOnce(new Error('Network down'));
      await expect(
        useFestivalDataStore.getState().savePick({ festivalId: 'fest-1', setId: 'set-2', priority: 'must' }),
      ).rejects.toThrow('Network down');
      const state = useFestivalDataStore.getState();
      expect(state.pickSync['set-2']).toEqual({ state: 'failed', priority: 'must' });
      expect(state.error).toBeTruthy();

      await useFestivalDataStore.getState().retryPick('set-2');
      expect(useFestivalDataStore.getState().pickSync['set-2']).toBeUndefined();
      expect(useFestivalDataStore.getState().currentProfile!.picks).toEqual({ 'set-2': 'must' });
    });
  });

  describe('setError', () => {
    it('sets error', () => {
      useFestivalDataStore.getState().setError('bad');
      expect(useFestivalDataStore.getState().error).toBe('bad');
    });

    it('clears error', () => {
      useFestivalDataStore.getState().setError('bad');
      useFestivalDataStore.getState().setError(null);
      expect(useFestivalDataStore.getState().error).toBeNull();
    });
  });
});
