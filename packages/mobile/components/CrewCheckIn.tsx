import { useCallback, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, View, Text, Alert } from 'react-native';
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig } from 'react-native-reanimated';
import AppPressable from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useCheckIn, useFestivalReadOnly } from '@festie/shared/hooks';
import { checkinErrorMessage, toSosPosition, type SosPosition } from '@festie/shared/services';
import { useUIStore } from '@festie/shared/stores';
import { useLiveLocationStore } from '@festie/shared/stores/liveLocationStore';
import { CHECKIN_COPY, CHECKIN_DURATIONS } from '@festie/shared/constants';
import { durationEffects } from '@festie/shared/tokens';
import { formatCountdown } from '@festie/shared/utils';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useNow } from '../hooks/useNow';
import { useReduceMotion } from '../hooks/useReduceMotion';

const clockOf = (epochMs: number) =>
  new Date(epochMs).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

// A confirm alert left open longer than this must not send the position read at the tap.
const FIX_REUSE_MS = 30_000;

/** Best-effort fix for the check-in: only when permission is already granted, never prompts, never blocks past 4 s. */
async function lastLocation(): Promise<SosPosition | undefined> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return undefined;
    const pos = await Promise.race([
      Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).then(
        (seed) => seed ?? Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      ),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    return pos ? toSosPosition(pos) : undefined;
  } catch {
    return undefined;
  }
}

const readAtTap = () => ({ askedAt: Date.now(), fix: lastLocation() });

export default function CrewCheckIn({ crewId, solo }: { crewId: string; solo: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const readOnly = useFestivalReadOnly();
  const { checkin, busy, start, done } = useCheckIn(crewId);
  const now = useNow(30_000);
  const [startingMinutes, setStartingMinutes] = useState<number | null>(null);

  const onStart = useCallback(
    async (minutes: number, { askedAt, fix }: ReturnType<typeof readAtTap>) => {
      if (startingMinutes !== null || busy) return;
      setStartingMinutes(minutes);
      try {
        const position = await (Date.now() - askedAt <= FIX_REUSE_MS ? fix : lastLocation());
        const timer = await start(minutes, position);
        haptics.success();
        if (!timer) return;
        AccessibilityInfo.announceForAccessibility(CHECKIN_COPY.started(clockOf(new Date(timer.dueAt).getTime())));
        // A live share to this crew gives the SOS its position, so then nothing is missing.
        const share = useLiveLocationStore.getState().shareIntent;
        if (!position && (share?.crewId !== crewId || share.paused)) {
          useUIStore.getState().showToast(CHECKIN_COPY.noLocation, { kind: 'warning' });
        }
      } catch (err) {
        Alert.alert(CHECKIN_COPY.title, checkinErrorMessage(err, 'start'));
      } finally {
        setStartingMinutes(null);
      }
    },
    [startingMinutes, busy, start, haptics, crewId],
  );

  const askStart = (minutes: number, label: string) => {
    // Read while the alert is up, so Start rarely has to wait for the location. Cancel sends nothing.
    const early = readAtTap();
    Alert.alert(CHECKIN_COPY.confirmTitle(label), CHECKIN_COPY.confirmBody, [
      { text: CHECKIN_COPY.confirmCancel, style: 'cancel' },
      { text: CHECKIN_COPY.confirmStart, onPress: () => void onStart(minutes, early) },
    ]);
  };

  const onDone = useCallback(async () => {
    try {
      // The toast announces itself and gives the success haptic. It also shows when the card is gone.
      if (await done()) useUIStore.getState().showToast(CHECKIN_COPY.done, { kind: 'success' });
      else Alert.alert(CHECKIN_COPY.title, CHECKIN_COPY.ended);
    } catch (err) {
      Alert.alert(CHECKIN_COPY.title, checkinErrorMessage(err, 'done'));
    }
  }, [done]);

  // Archived festival: a safety timer is meaningless and nothing may be started.
  if (readOnly) return null;
  // Alone in the crew, nobody would get the SOS. A running timer stays, so it can be stopped.
  if (solo && !checkin) return null;

  const dueMs = checkin ? new Date(checkin.dueAt).getTime() : 0;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="timer-outline" size={t.iconSize.md} color={checkin ? t.colors.accent.amber : t.colors.text.secondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text style={styles.title} accessibilityRole="header">
          {checkin ? CHECKIN_COPY.activeTitle(clockOf(dueMs)) : CHECKIN_COPY.title}
        </Text>
      </View>
      {/* Only a swap fades: nothing fades when the card mounts or unmounts, as on a tab switch. */}
      <LayoutAnimationConfig skipEntering skipExiting>
        {checkin ? (
          <Animated.View
            key="running"
            style={styles.block}
            entering={reduceMotion ? undefined : FadeIn.duration(durationEffects.med)}
            exiting={reduceMotion ? undefined : FadeOut.duration(durationEffects.fast)}
          >
            <Text style={styles.body}>{CHECKIN_COPY.activeBody(formatCountdown(Math.max(0, dueMs - now)))}</Text>
            <AppPressable
              style={styles.okButton}
              onPress={() => void onDone()}
              disabled={busy}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={CHECKIN_COPY.okA11y}
              accessibilityState={{ disabled: busy, busy }}
            >
              {busy ? (
                <ActivityIndicator size="small" color={t.colors.text.onLightAccent} />
              ) : null}
              <Text style={styles.okText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{CHECKIN_COPY.ok}</Text>
            </AppPressable>
          </Animated.View>
        ) : (
          <Animated.View
            key="idle"
            style={styles.block}
            entering={reduceMotion ? undefined : FadeIn.duration(durationEffects.med)}
            exiting={reduceMotion ? undefined : FadeOut.duration(durationEffects.fast)}
          >
            <Text style={styles.body}>{CHECKIN_COPY.idleBody}</Text>
            <Text style={styles.startHeading}>
              {startingMinutes === null ? CHECKIN_COPY.startHeading : CHECKIN_COPY.starting}
            </Text>
            <View style={styles.chips}>
              {CHECKIN_DURATIONS.map(({ minutes, label }) => {
                const spinning = startingMinutes === minutes;
                const off = startingMinutes !== null && !spinning;
                const disabled = startingMinutes !== null || busy;
                return (
                  <AppPressable
                    key={minutes}
                    onPress={() => askStart(minutes, label)}
                    disabled={disabled}
                    style={[styles.chip, spinning && styles.chipSpinning, off && styles.chipOff]}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={CHECKIN_COPY.startA11y(label)}
                    accessibilityState={{ disabled, busy: spinning }}
                  >
                    {spinning ? <ActivityIndicator size="small" color={t.colors.accent.aqua} /> : null}
                    <Text style={[styles.chipText, off && styles.chipTextOff]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {label}
                    </Text>
                  </AppPressable>
                );
              })}
            </View>
          </Animated.View>
        )}
      </LayoutAnimationConfig>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  title: { ...typeStyle('label', 700), color: t.colors.text.primary, flex: 1 },
  body: { ...typeStyle('caption', undefined, { tabular: true }), color: t.colors.text.secondary },
  startHeading: { ...typeStyle('caption', 600), color: t.colors.text.primary },
  block: { gap: t.spacing[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  chip: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.primary,
  },
  // The 20 px spinner takes the side padding, so the chip keeps its width and the row does not rewrap.
  chipSpinning: { paddingHorizontal: 2 },
  chipOff: { backgroundColor: t.colors.bg.disabled },
  chipText: { ...typeStyle('label'), color: t.colors.text.secondary },
  chipTextOff: { color: t.colors.text.disabled },
  okButton: {
    minHeight: 44,
    flexDirection: 'row',
    gap: t.spacing[2],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.default,
    backgroundColor: t.colors.accent.aqua,
  },
  okText: { ...typeStyle('label', 700), color: t.colors.text.onLightAccent },
}));
