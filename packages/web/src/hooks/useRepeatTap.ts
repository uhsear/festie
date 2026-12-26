import { useRef, type MouseEvent } from 'react';

const REPEAT_TAP_MS = 400;
/** How far apart the two taps of one finger land at most. */
const SAME_PLACE_PX = 24;

/**
 * Tells whether a click is the second half of a double tap: on the button pressed just before, or at the same place when
 * that button went away and another one stands there. A click by key or by a screen reader has detail 0 and is never one.
 */
export function useRepeatTap() {
  const last = useRef<{ on: Element | null; at: number; x: number; y: number }>({ on: null, at: -Infinity, x: 0, y: 0 });
  return ({ target, detail, clientX: x, clientY: y }: MouseEvent): boolean => {
    const on = (target as Element).closest('button');
    const at = performance.now();
    const was = last.current;
    if (detail > 0 && was.on && at - was.at < REPEAT_TAP_MS) {
      if (was.on === on || (!was.on.isConnected && Math.hypot(x - was.x, y - was.y) < SAME_PLACE_PX)) return true;
    }
    last.current = { on, at, x, y };
    return false;
  };
}
