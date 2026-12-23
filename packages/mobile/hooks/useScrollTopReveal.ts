import { useCallback, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** How far up the person must scroll before the button shows, so a small correction does not reveal it. */
const REVEAL_DISTANCE = 24;

export interface ScrollTopReveal {
  y: number;
  /** Where the current upward scroll started. */
  turn: number;
  shown: boolean;
}

type ScrollMetrics = Pick<NativeScrollEvent, 'contentOffset' | 'contentSize' | 'layoutMeasurement'>;

/** Shown while the person scrolls up more than two viewports down the list; any downward scroll hides it. */
export function nextScrollTopReveal(prev: ScrollTopReveal, e: ScrollMetrics): ScrollTopReveal {
  const y = e.contentOffset.y;
  const viewport = e.layoutMeasurement.height;
  // The iOS bounce past either end moves back by itself, which is not the person scrolling.
  if (y < 0 || y > Math.max(0, e.contentSize.height - viewport)) return prev;
  if (y > prev.y) return { y, turn: y, shown: false };
  return { y, turn: prev.turn, shown: y > 2 * viewport && (prev.shown || prev.turn - y > REVEAL_DISTANCE) };
}

/**
 * Scroll state for a ScrollTopButton. Pass `onScroll` to the list, and call `hide` when the app itself
 * scrolls the list up: the button then stays away until the person scrolls down and up again.
 */
export function useScrollTopReveal() {
  const state = useRef<ScrollTopReveal>({ y: 0, turn: 0, shown: false });
  const [shown, setShown] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const prev = state.current;
    state.current = nextScrollTopReveal(prev, e.nativeEvent);
    if (state.current.shown !== prev.shown) setShown(state.current.shown);
  }, []);
  const hide = useCallback(() => {
    // With the turn at the top, the scroll to the top never counts as an upward scroll.
    state.current = { ...state.current, turn: 0, shown: false };
    setShown(false);
  }, []);
  return { shown, onScroll, hide };
}
