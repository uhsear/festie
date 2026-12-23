/**
 * useHaptics (mobile): haptic feedback on the shared vocabulary from
 * @festie/shared/utils (haptics.ts). The same kinds drive web and mobile.
 *
 * | Kind      | Hook method | Use for                          |
 * |-----------|-------------|----------------------------------|
 * | selection | select      | chips, priority and day switches |
 * | light     | tap         | pick or remove                   |
 * | success   | success     | join, save, settle-up            |
 * | warning   | warning     | clash created                    |
 * | error     | error       | failed save                      |
 * | heavy     | heavy       | SOS only                         |
 *
 * No haptic on plain navigation. The Vibration setting (uiStore.hapticsEnabled)
 * silences every kind except heavy, which always plays.
 *
 * One buzz per action: after success, warning or error, a repeat or a weaker
 * kind is skipped for 300 ms, because a caller and its toast both ask. After
 * heavy, every other kind is skipped for 800 ms so the SOS pattern finishes.
 * Ticks (selection, light) never block anything, and heavy is never skipped.
 *
 * Platform split:
 *  - iOS uses expo-haptics (the Taptic Engine). iOS's core RN Vibration API
 *    ignores durations/patterns, so it cannot carry this vocabulary.
 *  - Android uses the system's own effects (performHapticFeedback), which obey
 *    the system touch-feedback setting. Heavy, and a refused effect, use the
 *    core RN Vibration API with the shared millisecond patterns.
 *
 * Both surfaces are wrapped so a missing/odd vibrator (or unavailable Taptic
 * Engine) can never break a UI interaction.
 */
import { Vibration, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { VIBRATION_PATTERNS, toAndroidPattern, shouldBuzz, type HapticKind } from '@festie/shared/utils';
import { useUIStore } from '@festie/shared/stores';

export interface UseHapticsReturn {
  tap: () => void;
  select: () => void;
  success: () => void;
  warning: () => void;
  error: () => void;
  heavy: () => void;
  isSupported: boolean;
}

const isIOS = Platform.OS === 'ios';
const isSupported = Platform.OS === 'android' || isIOS;

function safe(fn: () => void) {
  try {
    fn();
  } catch {
    // Never let a missing/odd vibrator or Taptic Engine break a UI interaction.
  }
}

function playIOS(kind: HapticKind) {
  switch (kind) {
    case 'selection':
      return Haptics.selectionAsync();
    case 'light':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case 'heavy':
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    case 'success':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case 'warning':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    case 'error':
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }
}

/** Confirm and Reject need API 30, Segment_Tick 34; the native call rejects a newer effect. */
function androidEffect(kind: Exclude<HapticKind, 'heavy'>): Haptics.AndroidHaptics {
  const level = Number(Platform.Version);
  const { AndroidHaptics } = Haptics;
  switch (kind) {
    case 'selection':
      return level >= 34 ? AndroidHaptics.Segment_Tick : AndroidHaptics.Clock_Tick;
    case 'light':
      return AndroidHaptics.Context_Click;
    case 'success':
      return level >= 30 ? AndroidHaptics.Confirm : AndroidHaptics.Context_Click;
    case 'warning':
    case 'error':
      return level >= 30 ? AndroidHaptics.Reject : AndroidHaptics.Long_Press;
  }
}

function playAndroid(kind: HapticKind) {
  const vibrate = () => safe(() => Vibration.vibrate(toAndroidPattern(VIBRATION_PATTERNS[kind])));
  if (kind === 'heavy') return vibrate();
  void Haptics.performAndroidHapticsAsync(androidEffect(kind)).catch(() => {
    // A late fallback must not replace an SOS pattern that started meanwhile.
    if (last?.rank !== RANK.heavy) vibrate();
  });
}

const RANK: Record<HapticKind, number> = { selection: 0, light: 0, success: 1, warning: 2, error: 2, heavy: 3 };

interface PlayedHaptic {
  rank: number;
  at: number;
}

let last: PlayedHaptic | null = null;

export function skipHaptic(prev: PlayedHaptic | null, kind: HapticKind, now: number): boolean {
  if (!prev || kind === 'heavy') return false;
  if (prev.rank === RANK.heavy) return now - prev.at < 800;
  return prev.rank > 0 && RANK[kind] <= prev.rank && now - prev.at < 300;
}

/** Play one haptic kind, honoring the Vibration setting (heavy always plays). */
export function haptic(kind: HapticKind): void {
  if (!isSupported) return;
  if (!shouldBuzz(kind, useUIStore.getState().hapticsEnabled)) return;
  const now = performance.now();
  if (skipHaptic(last, kind, now)) return;
  last = { rank: RANK[kind], at: now };
  safe(() => {
    if (isIOS) void playIOS(kind);
    else playAndroid(kind);
  });
}

const api: UseHapticsReturn = {
  tap: () => haptic('light'),
  select: () => haptic('selection'),
  success: () => haptic('success'),
  warning: () => haptic('warning'),
  error: () => haptic('error'),
  heavy: () => haptic('heavy'),
  isSupported,
};

export function useHaptics(): UseHapticsReturn {
  return api;
}
