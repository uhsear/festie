// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useCallback, useEffect, useRef, useState } from 'react';
import { mountMap, type FestivalMapPage, type MapHome, type MapPageOptions } from '@festie/shared/map/mapPage';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { hasOfflineBasemap } from '@festie/shared/utils';
import type { FestivalMapConfig } from '@festie/shared/types';
import type { MapMarks } from '@festie/shared/utils/mapDock';
import type { Box } from '@festie/shared/utils/mapLayout';
import { groundSource } from '@festie/shared/utils/mapStyle';
import { basemapCacheInfo } from '../../../lib/basemapCache';
import { loadMapLibre } from './mapLibrary';
import type { MapLibre, MapStatus } from './mapDom';
import { useScreen } from './useScreen';

type GlMap = import('maplibre-gl').Map;

export interface MapPageInput extends Pick<MapPageOptions, 'onTap' | 'onPick'> {
  /** Another id is another festival: the map starts again, in its new place. */
  festivalId: string;
  mapConfig: FestivalMapConfig | null | undefined;
  marks: MapMarks;
  home: MapHome;
  /** Nothing is open and `home` is the festival's own: a view that nobody moved goes along when `home` changes. */
  follows: boolean;
  /** Every mark on its exact point, and no groups. */
  exact: boolean;
  /** What lies over the map now, in px of it. It is read after each render. */
  covers: () => Box[];
  onEmpty?: () => void;
}

async function openPage(root: HTMLElement, latest: { current: MapPageInput }, on: Pick<MapPageOptions, 'onStreets' | 'onDrawn' | 'onAway'>, live: () => boolean) {
  const { mapConfig, exact } = latest.current;
  const archive = hasOfflineBasemap(mapConfig) ? mapConfig.offlineBasemap.pmtilesUrl : null;
  const [gl, saved] = await Promise.all([
    loadMapLibre(archive !== null),
    archive !== null && basemapCacheInfo(archive).then((info) => info.cached),
  ]);
  if (!live()) return null;
  const { marks, home, covers } = latest.current;
  const page = mountMap({
    root,
    gl,
    ground: { ...groundSource(mapConfig), face: 'Space Grotesk', saved },
    theme: useUIStore.getState().theme,
    textScale: 1,
    marks,
    home,
    covers: covers(),
    exact,
    onTap: (at) => latest.current.onTap?.(at) ?? false,
    onPick: (ids, kind) => latest.current.onPick(ids, kind),
    onEmpty: () => latest.current.onEmpty?.(),
    ...on,
  });
  return { page, gl, home };
}

/** Puts the shared map page into `rootRef` and keeps it in step with the props, the theme and the text size. */
export function useMapPage(input: MapPageInput) {
  const { festivalId, mapConfig, exact } = input;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const [page, setPage] = useState<FestivalMapPage | null>(null);
  const [status, setStatus] = useState<MapStatus>('pending');
  const [streets, setStreets] = useState(true);
  const [away, setAway] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** The home that the camera knows, and whether the person moved the map since it went there. */
  const framed = useRef({ home: '', moved: false });
  // For the hooks that draw their own markers on the map.
  const mapRef = useRef<GlMap | null>(null);
  const glRef = useRef<MapLibre | null>(null);
  const groundUrl = groundSource(mapConfig).url;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let live = true;
    let opened: FestivalMapPage | null = null;
    const on = { onStreets: setStreets, onAway: setAway, onDrawn: () => setStatus('ready') };
    openPage(root, latest, on, () => live).then(
      (result) => {
        if (!result) return;
        opened = result.page;
        framed.current = { home: JSON.stringify(result.home), moved: false };
        const touched = () => {
          framed.current.moved = true;
        };
        opened.map.on('movestart', (e) => e.originalEvent && touched());
        // A wheel zoom has no original event on its move.
        opened.map.on('wheel', touched);
        glRef.current = result.gl;
        mapRef.current = result.page.map as unknown as GlMap;
        setPage(result.page);
      },
      (err: unknown) => {
        console.warn('Festival map could not start:', err);
        if (!live) return;
        // A failed start can leave a half-built canvas behind.
        root.replaceChildren();
        setStatus(err instanceof Error && err.name === 'GPUInitializationError' ? 'no-graphics' : 'error');
      },
    );
    return () => {
      live = false;
      opened?.destroy();
      mapRef.current = null;
      glRef.current = null;
      setPage(null);
      setStatus('pending');
      setStreets(true);
      setAway(false);
    };
  }, [festivalId, groundUrl, exact, attempt]);

  const goHome = useCallback((opening = false) => {
    const { home } = latest.current;
    framed.current = { home: JSON.stringify(home), moved: false };
    page?.goHome(home, opening);
  }, [page]);
  const homeKey = JSON.stringify(input.home);
  const follows = input.follows && status === 'ready' && !away;
  useEffect(() => {
    if (!follows || framed.current.moved || framed.current.home === homeKey) return;
    // A frame later: a card that closes first gives back the view from before it.
    const id = requestAnimationFrame(() => goHome());
    return () => cancelAnimationFrame(id);
  }, [follows, homeKey, goHome]);

  const theme = useUIStore((s) => s.theme);
  const lowPower = useFestivalModeStore((s) => s.lowPowerMode);
  const { textScale } = useScreen();
  useEffect(() => page?.setLook(theme, textScale), [page, theme, textScale]);
  useEffect(() => page?.lowPower(lowPower), [page, lowPower]);

  // After each render, because the covers are read from the screen. The page does nothing when nothing changed.
  const covered = useRef('');
  useEffect(() => {
    if (!page) return;
    const boxes = input.covers();
    const key = JSON.stringify(boxes);
    page.set(input.marks, key === covered.current ? undefined : boxes);
    covered.current = key;
  });

  const retry = useCallback(() => {
    setStatus('pending');
    setAttempt((n) => n + 1);
  }, []);
  return { rootRef, page, status, streets, away, goHome, retry, mapRef, glRef };
}
