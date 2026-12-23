import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useOfflineReadinessStore, collectArtUrls, type DownloadDeps } from './offlineReadinessStore';
import { useWeatherStore } from './weatherStore';
import { useAuthStore } from './authStore';
import { useFestivalDataStore } from './festivalDataStore';
import { useCrewStore } from './crewStore';
import { api } from '../services/api';
import type { FestivalSet } from '../types';

function set(id: string, artists?: { name: string; photo?: string }[]): FestivalSet {
  return {
    id,
    festivalId: 'fest-1',
    stageId: 'stage-1',
    startTime: '2026-06-01T20:00:00Z',
    endTime: '2026-06-01T21:00:00Z',
    artists,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

// A full set of mock loaders, each a resolved spy by default. Tests override
// individual ones to simulate failures. getSets/prefetchImage default to no-op.
function mockDeps(over: Partial<DownloadDeps> = {}): DownloadDeps {
  return {
    selectFestival: vi.fn().mockResolvedValue(undefined),
    loadProfiles: vi.fn().mockResolvedValue(undefined),
    selectCrew: vi.fn().mockResolvedValue(undefined),
    loadMeetingPoints: vi.fn().mockResolvedValue(undefined),
    loadPolls: vi.fn().mockResolvedValue(undefined),
    loadExpenses: vi.fn().mockResolvedValue(undefined),
    loadActivity: vi.fn().mockResolvedValue(undefined),
    fetchWeather: vi.fn().mockResolvedValue(undefined),
    getSets: vi.fn().mockReturnValue([]),
    prefetchImage: vi.fn().mockResolvedValue(undefined),
    ...over,
  };
}

function reset() {
  useOfflineReadinessStore.setState({ byFestival: {}, downloadingFestivalId: null });
}

describe('offlineReadinessStore', () => {
  beforeEach(() => {
    reset();
    vi.clearAllMocks();
  });

  describe('collectArtUrls', () => {
    it('collects unique artist photo URLs from sets, skipping missing photos', () => {
      const sets = [
        set('s1', [{ name: 'A', photo: 'https://i.scdn.co/image/a' }]),
        set('s2', [{ name: 'B' }, { name: 'C', photo: 'https://i.scdn.co/image/c' }]),
        set('s3', [{ name: 'A2', photo: 'https://i.scdn.co/image/a' }]), // dup
      ];
      expect(collectArtUrls(sets)).toEqual(['https://i.scdn.co/image/a', 'https://i.scdn.co/image/c']);
    });

    it('bounds the number of URLs to the limit', () => {
      const sets = Array.from({ length: 10 }, (_, i) =>
        set(`s${i}`, [{ name: `A${i}`, photo: `https://i.scdn.co/image/${i}` }]),
      );
      expect(collectArtUrls(sets, 3)).toHaveLength(3);
    });
  });

  describe('downloadForOffline orchestration', () => {
    it('drives every loader and marks all sections ready on success', async () => {
      const deps = mockDeps();
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', 'crew-1', deps);

      expect(deps.selectFestival).toHaveBeenCalledWith('fest-1');
      expect(deps.loadProfiles).toHaveBeenCalledWith('fest-1');
      expect(deps.fetchWeather).toHaveBeenCalledWith('fest-1');
      expect(deps.selectCrew).toHaveBeenCalledWith('crew-1');
      expect(deps.loadMeetingPoints).toHaveBeenCalledWith('crew-1');
      expect(deps.loadPolls).toHaveBeenCalledWith('crew-1');
      expect(deps.loadExpenses).toHaveBeenCalledWith('crew-1');
      expect(deps.loadActivity).toHaveBeenCalledWith('crew-1');

      const r = useOfflineReadinessStore.getState().getReadiness('fest-1');
      for (const sec of ['schedule', 'picks', 'crew', 'weather', 'art'] as const) {
        expect(r[sec].status).toBe('ready');
        expect(r[sec].syncedAt).toBeTypeOf('number');
      }
      expect(useOfflineReadinessStore.getState().downloadingFestivalId).toBeNull();
    });

    it('default fetchWeather loads into weatherStore', async () => {
      const loadWeather = vi.fn().mockResolvedValue(undefined);
      useWeatherStore.setState({ loadWeather });
      useAuthStore.setState({ user: { id: 'u1' } as never });
      const { fetchWeather: _skip, ...deps } = mockDeps();
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps);
      expect(loadWeather).toHaveBeenCalledWith('fest-1');
      expect(useOfflineReadinessStore.getState().getReadiness('fest-1').weather.status).toBe('ready');
    });

    it('leaves crew idle and skips crew loaders when no crewId is given', async () => {
      const deps = mockDeps();
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps);

      expect(deps.selectCrew).not.toHaveBeenCalled();
      expect(deps.loadMeetingPoints).not.toHaveBeenCalled();
      const r = useOfflineReadinessStore.getState().getReadiness('fest-1');
      expect(r.crew.status).toBe('idle');
      expect(r.schedule.status).toBe('ready');
      expect(r.picks.status).toBe('ready');
    });

    it('marks ONLY the failing section as error; others still succeed', async () => {
      const deps = mockDeps({ fetchWeather: vi.fn().mockRejectedValue(new Error('weather down')) });
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', 'crew-1', deps);

      const r = useOfflineReadinessStore.getState().getReadiness('fest-1');
      expect(r.weather.status).toBe('error');
      expect(r.schedule.status).toBe('ready');
      expect(r.picks.status).toBe('ready');
      expect(r.crew.status).toBe('ready');
      expect(r.art.status).toBe('ready');
    });

    it('a refresh that fails keeps a previously ready section ready with its old syncedAt', async () => {
      const ok = mockDeps();
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', 'crew-1', ok);
      const before = useOfflineReadinessStore.getState().getReadiness('fest-1');

      const offline = mockDeps({
        selectFestival: vi.fn().mockRejectedValue(new Error('offline')),
        loadProfiles: vi.fn().mockRejectedValue(new Error('offline')),
        fetchWeather: vi.fn().mockRejectedValue(new Error('offline')),
      });
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', 'crew-1', offline);

      const r = useOfflineReadinessStore.getState().getReadiness('fest-1');
      for (const sec of ['schedule', 'picks', 'weather'] as const) {
        expect(r[sec].status).toBe('ready');
        expect(r[sec].syncedAt).toBe(before[sec].syncedAt);
      }
    });

    it('never rejects even when the schedule loader fails, and dependent art still settles', async () => {
      const deps = mockDeps({ selectFestival: vi.fn().mockRejectedValue(new Error('offline')) });
      await expect(
        useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps),
      ).resolves.toBeUndefined();

      const r = useOfflineReadinessStore.getState().getReadiness('fest-1');
      expect(r.schedule.status).toBe('error');
      // art reads sets after schedule; with no sets it still completes "ready".
      expect(r.art.status).toBe('ready');
    });

    it('prefetches each collected art URL exactly once', async () => {
      const sets = [
        set('s1', [{ name: 'A', photo: 'https://i.scdn.co/image/a' }]),
        set('s2', [{ name: 'B', photo: 'https://i.scdn.co/image/b' }]),
      ];
      const prefetchImage = vi.fn().mockResolvedValue(undefined);
      const deps = mockDeps({ getSets: vi.fn().mockReturnValue(sets), prefetchImage });
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps);

      expect(prefetchImage).toHaveBeenCalledTimes(2);
      expect(prefetchImage).toHaveBeenCalledWith('https://i.scdn.co/image/a');
      expect(prefetchImage).toHaveBeenCalledWith('https://i.scdn.co/image/b');
    });

    it('schedule completes before art reads sets (ordering guarantee)', async () => {
      const order: string[] = [];
      const deps = mockDeps({
        selectFestival: vi.fn().mockImplementation(async () => {
          order.push('schedule');
        }),
        getSets: vi.fn().mockImplementation(() => {
          order.push('art-read');
          return [];
        }),
      });
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps);
      expect(order).toEqual(['schedule', 'art-read']);
    });

    it('clearReadiness removes a festival entry', async () => {
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, mockDeps());
      expect(useOfflineReadinessStore.getState().byFestival['fest-1']).toBeDefined();
      useOfflineReadinessStore.getState().clearReadiness('fest-1');
      expect(useOfflineReadinessStore.getState().byFestival['fest-1']).toBeUndefined();
    });

    it('a crew sub-resource failure does not fail the crew section (selectCrew succeeded)', async () => {
      const deps = mockDeps({ loadExpenses: vi.fn().mockRejectedValue(new Error('expenses 500')) });
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', 'crew-1', deps);
      const r = useOfflineReadinessStore.getState().getReadiness('fest-1');
      expect(r.crew.status).toBe('ready');
    });
  });
  describe('rehydrate after a reload', () => {
    const rehydrate = async (state: unknown) => {
      localStorage.setItem('festie-offline-readiness', JSON.stringify({ state, version: 0 }));
      await useOfflineReadinessStore.persist.rehydrate();
      return useOfflineReadinessStore.getState();
    };
    const idle = { status: 'idle', syncedAt: null };

    it('settles a section stored mid-download: ready when it was saved before, otherwise idle', async () => {
      const failed = { status: 'error', syncedAt: null };
      const store = await rehydrate({
        byFestival: {
          'fest-1': {
            schedule: { status: 'syncing', syncedAt: 1000 },
            picks: { status: 'ready', syncedAt: 2000 },
            crew: idle,
            weather: { status: 'syncing', syncedAt: null },
            art: failed,
          },
        },
      });
      expect(store.getReadiness('fest-1')).toEqual({
        schedule: { status: 'ready', syncedAt: 1000 },
        picks: { status: 'ready', syncedAt: 2000 },
        crew: idle,
        weather: idle,
        art: failed,
      });
    });

    it('fills in missing sections and festivals', async () => {
      const store = await rehydrate({ byFestival: { 'fest-1': { schedule: { status: 'ready', syncedAt: 5 } }, 'fest-2': null } });
      expect(store.getReadiness('fest-1')).toEqual({
        schedule: { status: 'ready', syncedAt: 5 }, picks: idle, crew: idle, weather: idle, art: idle,
      });
      expect(store.getReadiness('fest-2').weather).toEqual(idle);
    });

    it('keeps the live map when nothing usable is stored', async () => {
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, mockDeps());
      const live = useOfflineReadinessStore.getState().byFestival;
      expect((await rehydrate({})).byFestival).toBe(live);
      localStorage.removeItem('festie-offline-readiness');
      await useOfflineReadinessStore.persist.rehydrate();
      expect(useOfflineReadinessStore.getState().byFestival).toBe(live);
    });
  });
  describe('guest download', () => {
    it('does not call the authenticated profiles load for a guest, and the picks step is ready', async () => {
      const loadProfiles = vi.fn().mockRejectedValue(new Error('Please log in'));
      const original = useFestivalDataStore.getState().loadProfiles;
      useFestivalDataStore.setState({ loadProfiles });
      useAuthStore.setState({ user: null });
      try {
        const { loadProfiles: _unused, ...deps } = mockDeps();
        await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps);
        expect(loadProfiles).not.toHaveBeenCalled();
        expect(useOfflineReadinessStore.getState().getReadiness('fest-1').picks.status).toBe('ready');
      } finally {
        useFestivalDataStore.setState({ loadProfiles: original });
      }
    });

    it('does not call the authenticated weather load for a guest, and the weather step is ready', async () => {
      const loadWeather = vi.fn().mockRejectedValue(new Error('Please log in'));
      useWeatherStore.setState({ loadWeather });
      useAuthStore.setState({ user: null });
      const { fetchWeather: _unused, ...deps } = mockDeps();
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, deps);
      expect(loadWeather).not.toHaveBeenCalled();
      expect(useOfflineReadinessStore.getState().getReadiness('fest-1').weather.status).toBe('ready');
    });
  });
  describe('with the real festival and crew stores', () => {
    const festivalInitial = useFestivalDataStore.getInitialState();
    const crewInitial = useCrewStore.getInitialState();
    let gates: Record<string, Promise<unknown>>;
    let profileReads: string[];

    /** Holds the answer for `path` until the returned function runs. */
    function hold(path: string): () => void {
      let release!: () => void;
      gates[path] = new Promise<void>((resolve) => (release = resolve));
      return release;
    }

    // Only the festival, profile and crew loaders are real.
    function realDeps(): Partial<DownloadDeps> {
      const { selectFestival: _f, loadProfiles: _p, selectCrew: _c, ...rest } = mockDeps();
      return rest;
    }
    const download = (crewId?: string, deps = realDeps()) =>
      useOfflineReadinessStore.getState().downloadForOffline('A', crewId, deps);
    const readiness = () => useOfflineReadinessStore.getState().getReadiness('A');
    const signIn = (id: string) => useAuthStore.setState({ user: { id } as never });
    const loaded = () => {
      const s = useFestivalDataStore.getState();
      return [s.currentFestival?.id, s.currentProfile?.id, s._cachedFestivalId, useCrewStore.getState().activeCrew?.id];
    };

    beforeEach(() => {
      gates = {};
      profileReads = [];
      useFestivalDataStore.setState(festivalInitial, true);
      useCrewStore.setState(crewInitial, true);
      signIn('u1');
      vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
        await gates[path];
        const id = path.split('/')[2];
        if (path.startsWith('/festivals/')) {
          return { id, name: id, stages: [], days: [{ date: '2027-01-01', sets: [] }] } as never;
        }
        return (/^\/crews\/[^/]+$/.test(path) ? { id, members: [] } : []) as never;
      });
      vi.spyOn(api, 'getEnvelope').mockImplementation(async (path: string) => {
        profileReads.push(path);
        await gates[path];
        const festivalId = path.split('/')[2];
        return { data: [{ id: `profile-${festivalId}`, userId: 'u1', festivalId, picks: {} }], meta: {} } as never;
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
      useFestivalDataStore.setState(festivalInitial, true);
      useCrewStore.setState(crewInitial, true);
      useAuthStore.setState({ user: null });
    });

    it('a festival and crew switch during the schedule step keeps the new festival, crew and old readiness', async () => {
      await useCrewStore.getState().selectCrew('C1');
      const before = {
        schedule: { status: 'ready', syncedAt: 5 },
        picks: { status: 'error', syncedAt: null },
        crew: { status: 'idle', syncedAt: null },
        weather: { status: 'ready', syncedAt: 6 },
        art: { status: 'idle', syncedAt: null },
      } as const;
      useOfflineReadinessStore.setState({ byFestival: { A: before } });
      const release = hold('/festivals/A');
      const deps = realDeps();
      const running = download('C1', deps);
      expect(readiness().schedule.status).toBe('syncing');
      await useFestivalDataStore.getState().selectFestival('B');
      await useCrewStore.getState().selectCrew('C2');
      release();
      await running;

      expect(loaded()).toEqual(['B', 'profile-B', 'B', 'C2']);
      expect(readiness()).toEqual(before);
      expect(deps.fetchWeather).not.toHaveBeenCalled();
      expect(deps.prefetchImage).not.toHaveBeenCalled();
      expect(useOfflineReadinessStore.getState().downloadingFestivalId).toBeNull();
    });

    it('a festival switch during the later steps keeps the stored schedule ready and restores the rest', async () => {
      // No profile reached the schedule step, so the picks step reads again and is still out at the switch.
      useAuthStore.setState({ user: null });
      const releaseSchedule = hold('/festivals/A');
      const releaseProfiles = hold('/profiles/A');
      const deps = { ...realDeps(), selectFestival: async (id: string) => {
        await useFestivalDataStore.getState().selectFestival(id);
        signIn('u1');
      } };
      const running = download(undefined, deps);
      releaseSchedule();
      await vi.waitFor(() => expect(profileReads).toEqual(['/profiles/A']));
      await useFestivalDataStore.getState().selectFestival('B');
      releaseProfiles();
      await running;

      expect(loaded().slice(0, 3)).toEqual(['B', 'profile-B', 'B']);
      expect(readiness().schedule.status).toBe('ready');
      expect(readiness().picks).toEqual({ status: 'idle', syncedAt: null });
    });

    it.each([
      ['has opened', false],
      ['is still opening', true],
    ])('a crew switch keeps the new crew when it %s', async (_name, stillOpening) => {
      await useCrewStore.getState().selectCrew('C1');
      const releaseSchedule = hold('/festivals/A');
      const releaseCrew = stillOpening ? hold('/crews/C2') : () => {};
      const deps = realDeps();
      const running = download('C1', deps);
      const switching = useCrewStore.getState().selectCrew('C2');
      if (!stillOpening) await switching;
      releaseSchedule();
      await running;
      releaseCrew();
      await switching;

      expect(useCrewStore.getState().activeCrew?.id).toBe('C2');
      expect(readiness().crew).toEqual({ status: 'idle', syncedAt: null });
      expect(readiness().picks.status).toBe('ready');
      expect(deps.loadPolls).not.toHaveBeenCalled();
    });

    it('a crew switch while the crew step runs does not mark the old crew ready', async () => {
      await useCrewStore.getState().selectCrew('C1');
      const releaseCrew = hold('/crews/C1');
      const deps = realDeps();
      const running = download('C1', deps);
      await vi.waitFor(() => expect(vi.mocked(api.get).mock.calls.filter(([p]) => p === '/crews/C1')).toHaveLength(2));
      await useCrewStore.getState().selectCrew('C2');
      releaseCrew();
      await running;

      expect(useCrewStore.getState().activeCrew?.id).toBe('C2');
      expect(readiness().crew).toEqual({ status: 'idle', syncedAt: null });
      expect(deps.loadPolls).not.toHaveBeenCalled();
    });

    it('reads the profiles once, also when the download runs again', async () => {
      await useCrewStore.getState().selectCrew('C1');
      await download('C1');
      expect(profileReads).toEqual(['/profiles/A']);
      for (const sec of ['schedule', 'picks', 'crew', 'weather', 'art'] as const) {
        expect(readiness()[sec].status).toBe('ready');
      }
      expect(loaded()).toEqual(['A', 'profile-A', 'A', 'C1']);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await download('C1');
      expect(profileReads).toHaveLength(2);
    });

    it('reads the profiles again in the picks step when the first read failed', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.mocked(api.getEnvelope).mockImplementationOnce(async (path: string) => {
        profileReads.push(path);
        throw new Error('Server error');
      });
      await download();
      expect(profileReads).toHaveLength(2);
      expect(readiness().picks.status).toBe('ready');
      expect(useFestivalDataStore.getState().currentProfile?.id).toBe('profile-A');
    });

    it('reads the profiles in the picks step when a guest signs in during the schedule step', async () => {
      useAuthStore.setState({ user: null });
      const off = useFestivalDataStore.subscribe((s) => {
        if (s.currentFestival?.id === 'A' && !useAuthStore.getState().user) signIn('u1');
      });
      await download();
      off();
      expect(profileReads).toEqual(['/profiles/A']);
      expect(useFestivalDataStore.getState().currentProfile?.id).toBe('profile-A');
    });
  });
  describe('guest sign-in', () => {
    it('resets weather and picks readiness when a checked guest signs in, but not on a cold-start rehydrate', async () => {
      useAuthStore.setState({ user: null, sessionChecked: false });
      await useOfflineReadinessStore.getState().downloadForOffline('fest-1', undefined, mockDeps());
      const ready = () => useOfflineReadinessStore.getState().getReadiness('fest-1');
      expect(ready().weather.status).toBe('ready');

      useAuthStore.setState({ user: { id: 'u1' } as never });
      expect(ready().weather.status).toBe('ready');

      useAuthStore.setState({ user: null, sessionChecked: true });
      useAuthStore.setState({ user: { id: 'u1' } as never });
      expect(ready().weather).toEqual({ status: 'idle', syncedAt: null });
      expect(ready().picks).toEqual({ status: 'idle', syncedAt: null });
      expect(ready().schedule.status).toBe('ready');
      useAuthStore.setState({ user: null, sessionChecked: false });
    });
  });
});
