import { useCallback, useMemo, type RefObject } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { useNow } from './useNow';
import { useReduceMotion } from './useReduceMotion';
import { nowPositionPercent } from '@festie/shared/utils';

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
 * that `scrollRef` points at.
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

  const scrollToNow = useCallback(() => {
    const el = scrollRef.current;
    if (!el || nowIndicator === null || !timeBounds || gridOffset === null) return;
    // Total rendered height = slots * rowHeight. Target the now-line, then
    // offset up by ~120px so it lands roughly centered rather than at the top.
    const contentHeight = timeBounds.totalSlots * rowHeight;
    const targetY = gridOffset + (nowIndicator / 100) * contentHeight;
    el.scrollTo({ y: Math.max(0, targetY - 120), animated: !reduceMotion });
  }, [scrollRef, nowIndicator, timeBounds, gridOffset, rowHeight, reduceMotion]);

  return { nowIndicator, scrollToNow };
}
