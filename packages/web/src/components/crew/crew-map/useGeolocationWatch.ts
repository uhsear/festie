// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFestivalModeStore } from '@festie/shared/stores/festivalModeStore';
import { geoStateFromErrorCode, RECENT_FIX_MS, type Coord, type GeoState } from '@festie/shared/utils';

export type { GeoState };

/** The browser's own timeout never starts while a permission prompt is pending, so the app keeps its own. */
const NO_FIX_TIMEOUT_MS = 15_000;

export interface GeolocationWatch {
  /** The user's own GPS fix, or null until they enable location / on failure. */
  selfCoord: Coord | null;
  /** The fix's reported accuracy radius in metres, or null when unknown. */
  accuracyM: number | null;
  /** When the fix was taken, or null without one. */
  fixAtMs: number | null;
  geoState: GeoState;
  /** Start a continuous browser geolocation watch (idempotent while active). */
  enableLocation: () => void;
  /** Stop any watch and start again (after a weak signal or a blocked prompt). */
  retryLocation: () => void;
  /** Start the watch again when it gave nothing for this long. Safe to call on a timer. */
  reviveLocation: (silentMs: number) => void;
}

const ROUGH_WATCH: PositionOptions = { enableHighAccuracy: false, maximumAge: 30_000, timeout: 20_000 };
const PRECISE_WATCH: PositionOptions = { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 };

/** A held fix this fresh is better than the browser's cached one, which can be minutes old and rough. */
const FRESH_FIX_MS = 60_000;

/**
 * Browser geolocation watch for pursue / nearest-X. A continuous `watchPosition`
 * keeps `selfCoord` fresh as the user moves so the arrow + ETA recompute live.
 * Low-power mode lowers accuracy and accepts older fixes (the watch restarts when
 * it flips), and so does `precise: false`, for a map at rest. The watch stops while
 * the tab is hidden and resumes when it is visible again, and is torn down on unmount.
 */
export function useGeolocationWatch(precise = true): GeolocationWatch {
  const [selfCoord, setSelfCoord] = useState<Coord | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [fixAtMs, setFixAtMs] = useState<number | null>(null);
  const [geoState, setGeoState] = useState<GeoState>('idle');
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  const coarse = lowPowerMode || !precise;
  const watchIdRef = useRef<number | null>(null);
  // The user enabled location; survives a hidden tab so the watch can resume.
  const wantedRef = useRef(false);
  const coarseRef = useRef(coarse);
  coarseRef.current = coarse;
  const heldAtRef = useRef<number | null>(null);

  const noFixTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True once the watch itself delivered a fix, so a late cached seed never overwrites it.
  const watchFixRef = useRef(false);
  const startedAtRef = useRef(0);
  /** Starts in a row that gave nothing in their time. */
  const unansweredRef = useRef(0);

  const clearNoFixTimer = useCallback(() => {
    if (noFixTimerRef.current) clearTimeout(noFixTimerRef.current);
    noFixTimerRef.current = null;
  }, []);

  const clearWatch = useCallback(() => {
    clearNoFixTimer();
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (geo && watchIdRef.current != null) geo.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
  }, [clearNoFixTimer]);

  const startWatch = useCallback(() => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) {
      setGeoState('unavailable');
      return;
    }
    if (watchIdRef.current != null) return; // already watching
    setGeoState((s) => (s === 'on' ? s : 'locating'));
    watchFixRef.current = false;
    startedAtRef.current = Date.now();
    const take = (pos: GeolocationPosition) => {
      const { latitude, longitude, accuracy } = pos.coords;
      heldAtRef.current = Number.isFinite(pos.timestamp) ? pos.timestamp : Date.now();
      setSelfCoord({ latitude, longitude });
      setAccuracyM(Number.isFinite(accuracy) ? accuracy : null);
      setFixAtMs(heldAtRef.current);
      setGeoState('on');
    };
    // Show the browser's recent fix at once; the watch refines it and wins when it lands.
    geo.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (watchFixRef.current || watchIdRef.current == null) return;
        if (heldAtRef.current !== null && Date.now() - heldAtRef.current < FRESH_FIX_MS) return;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
        take(pos);
      },
      () => {},
      { enableHighAccuracy: false, maximumAge: RECENT_FIX_MS, timeout: 5_000 },
    );
    noFixTimerRef.current = setTimeout(() => {
      noFixTimerRef.current = null;
      const markUnavailable = () => setGeoState((s) => (s === 'on' ? s : 'unavailable'));
      // An unanswered permission prompt is not a missing signal: keep "Finding you" until it is answered.
      const perms = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
      if (!perms?.query) return markUnavailable();
      perms.query({ name: 'geolocation' }).then(
        (status) => {
          if (status.state !== 'prompt' && watchIdRef.current != null) markUnavailable();
        },
        markUnavailable,
      );
    }, NO_FIX_TIMEOUT_MS);
    watchIdRef.current = geo.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
          watchFixRef.current = true;
          clearNoFixTimer();
          take(pos);
        }
      },
      (err) => {
        if (geoStateFromErrorCode(err?.code) === 'denied') {
          setGeoState('denied');
          wantedRef.current = false;
          clearWatch();
          return;
        }
        // A timeout or lost signal is not a refusal: keep watching so a later fix wins.
        setGeoState((s) => (s === 'on' ? s : 'unavailable'));
      },
      coarseRef.current ? ROUGH_WATCH : PRECISE_WATCH,
    );
  }, [clearWatch, clearNoFixTimer]);

  const enableLocation = useCallback(() => {
    wantedRef.current = true;
    startWatch();
  }, [startWatch]);

  const retryLocation = useCallback(() => {
    clearWatch();
    enableLocation();
  }, [clearWatch, enableLocation]);

  const reviveLocation = useCallback((silentMs: number) => {
    const now = Date.now();
    if (heldAtRef.current === null || now - heldAtRef.current <= silentMs) return;
    // A cold receiver can need 40 s, and each start begins from zero. So a start without an answer gets 1, 2, then 4
    // timeouts, and a dead watch still comes back soon.
    const { timeout } = coarseRef.current ? ROUGH_WATCH : PRECISE_WATCH;
    if (watchFixRef.current) unansweredRef.current = 0;
    else if (now - startedAtRef.current < timeout! * Math.min(4, 2 ** unansweredRef.current)) return;
    else unansweredRef.current += 1;
    retryLocation();
  }, [retryLocation]);

  // Restart with the new options when low-power mode or `precise` flips mid-watch.
  const firstRunRef = useRef(true);
  useEffect(() => {
    if (firstRunRef.current) {
      firstRunRef.current = false;
      return;
    }
    if (watchIdRef.current == null) return;
    clearWatch();
    startWatch();
  }, [coarse, clearWatch, startWatch]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clearWatch();
      else if (wantedRef.current) startWatch();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clearWatch();
    };
  }, [clearWatch, startWatch]);

  return { selfCoord, accuracyM, fixAtMs, geoState, enableLocation, retryLocation, reviveLocation };
}
