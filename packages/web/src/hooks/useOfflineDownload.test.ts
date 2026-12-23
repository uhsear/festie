import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { skipLoad, useOfflineDownload } from './useOfflineDownload';
import { prefetchSmallImage } from '../lib/spotifyImage';
import { basemapCacheInfo, basemapDisplaySize, ensureBasemapCached } from '../lib/basemapCache';

const h = vi.hoisted(() => ({
  removeBasemap: vi.fn(async (_url: string) => true),
  basemapProgress: vi.fn((_url: string): number | null => null),
  notify: () => {},
  downloadForOffline: vi.fn(async () => {}),
  readiness: { byFestival: {} as Record<string, unknown>, downloadingFestivalId: null as string | null },
  crew: { activeCrew: { id: 'crew-1' } as { id: string } | null },
  festival: {
    currentFestival: null as unknown,
    days: [] as unknown[],
  },
  cache: {
    supported: true,
    info: { cached: false, syncedAt: null as number | null },
    size: 4_200_000 as number | null,
    ensure: { ok: true } as unknown,
  },
}));

vi.mock('@festie/shared/stores/offlineReadinessStore', () => ({
  useOfflineReadinessStore: (sel: (s: unknown) => unknown) =>
    sel({ ...h.readiness, downloadForOffline: h.downloadForOffline }),
}));
vi.mock('@festie/shared/stores/crewStore', () => ({
  useCrewStore: (sel: (s: unknown) => unknown) => sel(h.crew),
}));
vi.mock('@festie/shared/stores/festivalStore', () => ({
  useFestivalStore: (sel: (s: unknown) => unknown) => sel(h.festival),
}));
vi.mock('../lib/basemapCache', () => ({
  basemapSupported: () => h.cache.supported,
  basemapCacheInfo: vi.fn(async (_url: string) => h.cache.info),
  basemapDisplaySize: vi.fn(async (_url: string) => h.cache.size),
  ensureBasemapCached: vi.fn(async () => {
    if ((h.cache.ensure as { ok: boolean }).ok) h.cache.info = { cached: true, syncedAt: 123 };
    return h.cache.ensure;
  }),
  basemapProgress: h.basemapProgress,
  removeBasemap: (url: string) => h.removeBasemap(url),
  subscribeBasemapCache: (cb: () => void) => {
    h.notify = cb;
    return () => {};
  },
}));

const ready = { status: 'ready', syncedAt: 1 };
const allReady = { schedule: ready, picks: ready, crew: ready, weather: ready, art: ready };
const storeDeps = { prefetchImage: prefetchSmallImage, loadExpenses: skipLoad, loadActivity: skipLoad };
const withMap = { id: 'f1', mapConfig: { offlineBasemap: { pmtilesUrl: 'https://cdn.example.com/a.pmtiles' } } };

describe('useOfflineDownload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.readiness = { byFestival: {}, downloadingFestivalId: null };
    h.crew = { activeCrew: { id: 'crew-1' } };
    h.festival = { currentFestival: withMap, days: [] };
    h.cache = { supported: true, info: { cached: false, syncedAt: null }, size: 4_200_000, ensure: { ok: true } };
  });

  it('has no map step without an offline basemap', () => {
    h.festival = { currentFestival: { id: 'f1', mapConfig: null }, days: [] };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    expect(result.current.hasMap).toBe(false);
    expect(result.current.steps.some((s) => s.key === 'map')).toBe(false);
  });

  it('has no map step when the cache API is unsupported', () => {
    h.cache.supported = false;
    const { result } = renderHook(() => useOfflineDownload('f1'));
    expect(result.current.hasMap).toBe(false);
  });

  it('adds an idle map step and reads the size', async () => {
    const { result } = renderHook(() => useOfflineDownload('f1'));
    expect(result.current.steps.find((s) => s.key === 'map')?.section.status).toBe('idle');
    await waitFor(() => expect(result.current.mapBytes).toBe(4_200_000));
  });

  it('reads a cached map as ready', async () => {
    h.cache.info = { cached: true, syncedAt: 99 };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await waitFor(() => expect(result.current.steps.find((s) => s.key === 'map')?.section.status).toBe('ready'));
  });

  it('offers no download once the festival is archived', () => {
    const offered = renderHook(() => useOfflineDownload('f1'));
    expect(offered.result.current.summary.hidden).toBe(false);
    h.festival = { currentFestival: { ...withMap, archivedAt: '2026-01-01T00:00:00Z' }, days: [] };
    const archived = renderHook(() => useOfflineDownload('f1'));
    expect(archived.result.current.summary.hidden).toBe(true);
  });

  it('download runs the store download and the map, then reports ready', async () => {
    h.readiness.byFestival = { f1: allReady };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await act(async () => {
      await result.current.download();
    });
    expect(h.downloadForOffline).toHaveBeenCalledWith('f1', 'crew-1', storeDeps);
    expect(result.current.summary.overall).toBe('ready');
  });

  it('does not claim 0 MB free when the browser gave no free-space estimate', async () => {
    h.readiness.byFestival = { f1: allReady };
    h.cache.ensure = { ok: false, reason: 'quota', bytes: 6_000_000 };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await act(async () => {
      await result.current.download();
    });
    expect(result.current.mapMessage).toContain('needs 6 MB)');
    expect(result.current.mapMessage).not.toContain('0 MB free');
  });

  it('shows the not-enough-space detail after a quota failure while other rows finish', async () => {
    h.readiness.byFestival = { f1: allReady };
    h.cache.ensure = { ok: false, reason: 'quota', bytes: 4_200_000, freeBytes: 1_300_000 };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await act(async () => {
      await result.current.download();
    });
    const map = result.current.steps.find((s) => s.key === 'map');
    expect(map?.section.status).toBe('error');
    expect(result.current.mapMessage).toBe(OFFLINE_MAP_COPY.notEnoughSpace(4_200_000, 1_300_000));
    expect(result.current.mapMessage).toContain('needs 5 MB, 1 MB free');
    expect(result.current.summary.overall).toBe('partial');
  });

  it('says the download failed when the map did not save for a reason other than space', async () => {
    h.readiness.byFestival = { f1: allReady };
    h.cache.ensure = { ok: false, reason: 'network' };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await act(async () => {
      await result.current.download();
    });
    expect(result.current.steps.find((s) => s.key === 'map')?.section.status).toBe('error');
    expect(result.current.mapMessage).toBe(OFFLINE_MAP_COPY.downloadFailed);
  });

  it('exposes the map step for the checklist, or null without a map', () => {
    const { result } = renderHook(() => useOfflineDownload('f1'));
    expect(result.current.mapStatus?.status).toBe('idle');
    h.festival = { currentFestival: { id: 'f1', mapConfig: null }, days: [] };
    const none = renderHook(() => useOfflineDownload('f1'));
    expect(none.result.current.mapStatus).toBeNull();
  });

  it('passes an undefined crew id when there is no crew', async () => {
    h.crew = { activeCrew: null };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await act(async () => {
      await result.current.download();
    });
    expect(h.downloadForOffline).toHaveBeenCalledWith('f1', undefined, storeDeps);
  });

  describe('when the festival changes while the hook stays mounted', () => {
    const urlA = withMap.mapConfig.offlineBasemap.pmtilesUrl;
    const festivalB = { id: 'f2', mapConfig: { offlineBasemap: { pmtilesUrl: 'https://cdn.example.com/b.pmtiles' } } };

    function setCurrentFestival(currentFestival: unknown) {
      h.festival = { currentFestival, days: [] };
    }

    /** Starts A's map download, leaves it running and rerenders with B. `finish` settles A's download. */
    async function switchDuringDownload(cached: string[]) {
      vi.mocked(basemapCacheInfo).mockImplementation(async (url) => ({ cached: cached.includes(url), syncedAt: null }));
      vi.mocked(basemapDisplaySize).mockImplementation(async (url) => (url === urlA ? 4_200_000 : null));
      h.basemapProgress.mockImplementation((url) => (url === urlA ? 0.4 : null));
      let settle!: (result: Awaited<ReturnType<typeof ensureBasemapCached>>) => void;
      vi.mocked(ensureBasemapCached).mockReturnValueOnce(new Promise((resolve) => (settle = resolve)));
      const hook = renderHook(({ id }) => useOfflineDownload(id), { initialProps: { id: 'f1' } });
      let running!: Promise<void>;
      await act(async () => {
        running = hook.result.current.download();
        h.notify();
      });
      expect(hook.result.current).toMatchObject({ isDownloading: true, mapProgress: 0.4, mapBytes: 4_200_000 });
      setCurrentFestival(festivalB);
      await act(async () => hook.rerender({ id: 'f2' }));
      const finish = (result: Parameters<typeof settle>[0]) =>
        act(async () => {
          settle(result);
          await running;
        });
      return { hook, finish };
    }

    afterEach(() => {
      vi.mocked(basemapCacheInfo).mockImplementation(async () => h.cache.info);
      vi.mocked(basemapDisplaySize).mockImplementation(async () => h.cache.size);
      h.basemapProgress.mockImplementation(() => null);
    });

    it('shows an unsaved map as idle during and after the other download, and the first map as ready on return', async () => {
      const cached: string[] = [];
      const { hook, finish } = await switchDuringDownload(cached);
      const idle = { isDownloading: false, mapReady: false, mapProgress: null, mapBytes: null };
      expect(hook.result.current).toMatchObject({ ...idle, mapStatus: { status: 'idle' } });
      cached.push(urlA);
      h.basemapProgress.mockImplementation(() => null);
      await finish({ ok: true });
      expect(hook.result.current).toMatchObject({ ...idle, mapStatus: { status: 'idle' } });

      setCurrentFestival(withMap);
      await act(async () => hook.rerender({ id: 'f1' }));
      expect(hook.result.current).toMatchObject({ mapReady: true, mapProgress: null });
    });

    it('shows a map that was saved before as ready, and no failure of the other map', async () => {
      const { hook, finish } = await switchDuringDownload([festivalB.mapConfig.offlineBasemap.pmtilesUrl]);
      expect(hook.result.current.mapReady).toBe(true);
      await finish({ ok: false, reason: 'quota', bytes: 9_000_000, freeBytes: 1 });
      expect(hook.result.current).toMatchObject({ mapReady: true, mapMessage: null, mapBytes: null });
    });
  });

  it('removeMap deletes the festival archive by its URL and flags a cached map as ready', async () => {
    h.cache.info = { cached: true, syncedAt: 99 };
    const { result } = renderHook(() => useOfflineDownload('f1'));
    await waitFor(() => expect(result.current.mapReady).toBe(true));
    await act(async () => {
      await result.current.removeMap();
    });
    expect(h.removeBasemap).toHaveBeenCalledWith('https://cdn.example.com/a.pmtiles');
  });
});
