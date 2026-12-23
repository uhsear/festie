import { useCallback, useEffect, useState } from 'react';
import { useOfflineReadinessStore } from '@festie/shared/stores/offlineReadinessStore';
import type { SectionReadiness } from '@festie/shared/stores/offlineReadinessStore';
import { useCrewStore } from '@festie/shared/stores/crewStore';
import { useFestivalStore } from '@festie/shared/stores/festivalStore';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { buildOfflineSteps, summarizeOffline, festivalPhase, hasOfflineBasemap, extractSiteplan, isFestivalArchived } from '@festie/shared/utils';
import {
  basemapCacheInfo,
  basemapDisplaySize,
  basemapProgress,
  basemapSupported,
  ensureBasemapCached,
  removeBasemap,
  subscribeBasemapCache,
} from '../lib/basemapCache';
import { prefetchSmallImage } from '../lib/spotifyImage';

interface MapState {
  section: SectionReadiness;
  bytes: number | null;
  quotaFailure: { bytes: number | null; freeBytes: number | null } | null;
  progress: number | null;
}

const IDLE: SectionReadiness = { status: 'idle', syncedAt: null };
const IDLE_MAP: MapState = { section: IDLE, bytes: null, quotaFailure: null, progress: null };

/** Web expenses and activity screens fetch their own data, so the download leaves those crew store lists alone. */
export const skipLoad = async (): Promise<void> => {};

/** Offline download state for one festival: the shared store sections plus the web-only map archive. */
export function useOfflineDownload(festivalId: string) {
  const readiness = useOfflineReadinessStore((s) => s.byFestival[festivalId]);
  const downloadingFestivalId = useOfflineReadinessStore((s) => s.downloadingFestivalId);
  const downloadForOffline = useOfflineReadinessStore((s) => s.downloadForOffline);
  const activeCrewId = useCrewStore((s) => s.activeCrew?.id ?? null);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const days = useFestivalStore((s) => s.days);

  const mapConfig = currentFestival?.id === festivalId ? currentFestival.mapConfig : null;
  const mapUrl = hasOfflineBasemap(mapConfig) && basemapSupported() ? mapConfig.offlineBasemap.pmtilesUrl : null;

  // Keyed by URL: a festival switch can leave this hook mounted while the first map still downloads.
  const [maps, setMaps] = useState<Record<string, MapState>>({});
  const { section: mapSection, bytes: mapBytes, quotaFailure, progress: mapProgress } =
    (mapUrl && maps[mapUrl]) || IDLE_MAP;
  const updateMap = useCallback((url: string, update: (prev: MapState) => Partial<MapState>) => {
    setMaps((all) => {
      const prev = all[url] ?? IDLE_MAP;
      return { ...all, [url]: { ...prev, ...update(prev) } };
    });
  }, []);

  useEffect(() => {
    if (!mapUrl) return;
    let live = true;
    const read = () =>
      void basemapCacheInfo(mapUrl).then((info) => {
        if (!live) return;
        // A running download keeps "syncing"; its own promise settles the state.
        updateMap(mapUrl, ({ section }) => ({
          section:
            section.status === 'syncing' ? section : info.cached ? { status: 'ready', syncedAt: info.syncedAt } : IDLE,
          progress: basemapProgress(mapUrl),
        }));
      });
    read();
    void basemapDisplaySize(mapUrl).then((bytes) => {
      if (live) updateMap(mapUrl, () => ({ bytes }));
    });
    const unsubscribe = subscribeBasemapCache(() => {
      const running = basemapProgress(mapUrl);
      updateMap(mapUrl, () => ({ progress: running }));
      // A running download keeps "syncing" and reports progress often, so re-read the cache only once it ends.
      if (running === null) read();
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [mapUrl, updateMap]);

  const download = useCallback(async () => {
    const store = downloadForOffline(festivalId, activeCrewId ?? undefined, {
      prefetchImage: prefetchSmallImage,
      loadExpenses: skipLoad,
      loadActivity: skipLoad,
    });
    if (!mapUrl) {
      await store;
      return;
    }
    updateMap(mapUrl, () => ({ quotaFailure: null, section: { status: 'syncing', syncedAt: null } }));
    // The service worker stores the site-plan overlay as it passes; best effort.
    const siteplanUrl = extractSiteplan(mapConfig)?.imageUrl;
    if (siteplanUrl) void fetch(siteplanUrl).catch(() => undefined);
    const map = ensureBasemapCached(mapUrl).then(async (result) => {
      if (!result.ok && result.reason === 'quota') {
        updateMap(mapUrl, (prev) => ({
          quotaFailure: { bytes: result.bytes, freeBytes: result.freeBytes ?? null },
          bytes: result.bytes ?? prev.bytes,
        }));
      }
      const info = await basemapCacheInfo(mapUrl);
      updateMap(mapUrl, () => ({
        section: info.cached ? { status: 'ready', syncedAt: info.syncedAt } : { status: 'error', syncedAt: Date.now() },
      }));
    });
    await Promise.all([store, map]);
  }, [downloadForOffline, festivalId, activeCrewId, mapUrl, mapConfig, updateMap]);

  const removeMap = useCallback(async () => {
    if (mapUrl) await removeBasemap(mapUrl);
  }, [mapUrl]);

  // Why the map was not saved. Only while the step is in error, so a later success or reset clears it.
  const mapMessage =
    mapUrl && mapSection.status === 'error'
      ? quotaFailure
        ? quotaFailure.bytes != null
          ? OFFLINE_MAP_COPY.notEnoughSpace(quotaFailure.bytes, quotaFailure.freeBytes)
          : OFFLINE_MAP_COPY.notEnoughSpaceUnknownSize
        : OFFLINE_MAP_COPY.downloadFailed
      : null;

  const steps = buildOfflineSteps(readiness, {
    hasCrew: !!activeCrewId,
    map: mapUrl ? mapSection : null,
  });
  const summary = summarizeOffline(steps, festivalPhase(currentFestival, days), isFestivalArchived(currentFestival));
  const isDownloading = downloadingFestivalId === festivalId || mapSection.status === 'syncing';

  return {
    steps,
    summary,
    download,
    isDownloading,
    mapBytes,
    hasMap: !!mapUrl,
    mapProgress,
    mapStatus: mapUrl ? mapSection : null,
    mapReady: mapSection.status === 'ready',
    mapMessage,
    removeMap,
  };
}
