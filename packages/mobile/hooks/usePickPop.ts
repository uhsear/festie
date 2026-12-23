import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { duration, easing, spring } from '@festie/shared/tokens';
import type { Priority } from '@festie/shared/types';
import { priorityColor } from '../lib/priorityColor';
import { useReduceMotion } from './useReduceMotion';
import { useTokens } from './useTokens';

/** A second press on an active option removes the pick, so a quick double tap must not count as two. */
const REPEAT_PRESS_MS = 400;

interface PickPress {
  value: Priority;
  at: number;
}

/** True for a second press on the same option inside the guard time. Another option is never a repeat. */
export function isRepeatPress(last: PickPress | null, value: Priority, now: number): boolean {
  return last !== null && last.value === value && now - last.at < REPEAT_PRESS_MS;
}

/** One guard per pick control: tells whether to ignore this press, and remembers the ones that count. */
export function useRepeatPress() {
  const last = useRef<PickPress | null>(null);
  return useCallback((value: Priority) => {
    const now = Date.now();
    if (isRepeatPress(last.current, value, now)) return true;
    last.current = { value, at: now };
    return false;
  }, []);
}

/** The host of a pick button: spread `press` and `style` from usePickPop on it. */
export const PickPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Fill, pop and press feedback of one Must, Want or Maybe button, for the set card and the set sheet.
 * Call `play` in the press handler: waiting for `active` would wait for the list render that the save causes.
 * `settleKey` changes when a save failed before `active` ever did, so the fill goes back.
 */
export function usePickPop(value: Priority, active: boolean, settleKey = 0) {
  const t = useTokens();
  const reduceMotion = useReduceMotion();
  const [pressed, setPressed] = useState(false);
  const accent = priorityColor(t, value);
  // A must pick is a coral outline with a coral glyph: filled coral is reserved for SOS.
  const outline = value === 'must';
  const progress = useSharedValue(active ? 1 : 0);
  const scale = useSharedValue(1);

  const fill = useCallback(
    (on: boolean) => {
      const to = on ? 1 : 0;
      progress.set(
        reduceMotion ? to : withTiming(to, { duration: duration.fast, easing: Easing.bezier(...easing.standard.bezier) }),
      );
    },
    [reduceMotion, progress],
  );

  useEffect(() => fill(active), [fill, active, settleKey]);

  const play = useCallback(
    (on: boolean) => {
      fill(on);
      if (on && !reduceMotion) {
        scale.set(withSequence(withTiming(1.08, { duration: duration.fast }), withSpring(1, spring.touch)));
      }
    },
    [fill, reduceMotion, scale],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [t.colors.overlay[3], outline ? t.colors.overlay[3] : accent]),
    borderColor: interpolateColor(progress.value, [0, 1], [t.colors.border.light, accent]),
    transform: [{ scale: scale.value }],
  }));

  return {
    accent,
    outline,
    play,
    style: [animatedStyle, Platform.OS !== 'android' && pressed ? { opacity: 0.7 } : null],
    press: {
      onPressIn: () => setPressed(true),
      onPressOut: () => setPressed(false),
      android_ripple: Platform.OS === 'android' ? { color: t.colors.overlay[4], borderless: false } : undefined,
    },
  };
}
