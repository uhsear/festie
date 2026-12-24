import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { Animated, Easing, type ScrollViewInstance } from 'react-native';
import { duration, easing } from '@festie/shared/tokens';
import { useNow } from './useNow';
import { useReduceMotion } from './useReduceMotion';
import { nowPositionPercent } from '@festie/shared/utils';

const FADE_EASING = Easing.bezier(...easing.out.bezier);
const PLACE_LIMIT_MS = 250;

/** Time bounds for the visible day window (minutes-from-midnight). */
export interface TimeBounds {
  minMin: number;
  maxMin: number;
  totalSlots: number;
}

/**
 * Mobile port of the web `useNowIndicator`. Provides a live "now" position
 * (0-100 %) within the visible time range of `dayDate` in the festival zone (null on any other date),
 * and a `scrollToNow` helper that animates the now-line into view in the page
 * that `scrollRef` points at, or puts it there at once with `scrollToNow(false)`.
 *
 * The shared 30 s clock (`useNow`) makes the indicator creep forward. The
 * scroll math needs the rendered content height, so callers pass `rowHeight`
 * (px per 15-minute slot) — matching the web grid's slot model — and
 * `gridOffset`, the page offset that shows the top of the grid (null until it
 * has a layout).
 */
export function useNowIndicator(
  timeBounds: TimeBounds | null,
  rowHeight: number,
  scrollRef: RefObject<ScrollViewInstance | null>,
  gridOffset: number | null,
  dayDate?: string | null,
  timeZone?: string,
) {
  const reduceMotion = useReduceMotion();
  const nowTick = useNow();

  const nowIndicator = useMemo(
    () => (timeBounds ? nowPositionPercent(nowTick, dayDate, timeBounds, timeZone) : null),
    [timeBounds, nowTick, dayDate, timeZone],
  );

  const scrollToNow = useCallback((animated = true) => {
    const el = scrollRef.current;
    if (!el || nowIndicator === null || !timeBounds || gridOffset === null) return;
    // Total rendered height = slots * rowHeight. Target the now-line, then
    // offset up by ~120px so it lands roughly centered rather than at the top.
    const contentHeight = timeBounds.totalSlots * rowHeight;
    const targetY = gridOffset + (nowIndicator / 100) * contentHeight;
    el.scrollTo({ y: Math.max(0, targetY - 120), animated: animated && !reduceMotion });
  }, [scrollRef, nowIndicator, timeBounds, gridOffset, rowHeight, reduceMotion]);

  return { nowIndicator, scrollToNow };
}

/** An opacity that fades with `shown`, or changes at once under reduced motion. The first render never fades. */
export function useFade(shown: boolean): Animated.Value {
  const reduceMotion = useReduceMotion();
  const [opacity] = useState(() => new Animated.Value(shown ? 1 : 0));
  useEffect(() => {
    const toValue = shown ? 1 : 0;
    if (reduceMotion) opacity.setValue(toValue);
    else Animated.timing(opacity, { toValue, duration: duration.fast, easing: FADE_EASING, useNativeDriver: true }).start();
  }, [shown, reduceMotion, opacity]);
  return opacity;
}

/**
 * The opacity of a page that stays unseen until its first jump to NOW is done. `onLate` must end `hidden`:
 * it runs after PLACE_LIMIT_MS, so a layout event that never comes cannot leave the page empty.
 */
export function useFirstShow(hidden: boolean, onLate: () => void): Animated.Value {
  useEffect(() => {
    if (!hidden) return;
    const id = setTimeout(onLate, PLACE_LIMIT_MS);
    return () => clearTimeout(id);
  }, [hidden, onLate]);
  return useFade(!hidden);
}
