import { useCallback, useState } from 'react';
import { AccessibilityInfo, View, Text, Alert } from 'react-native';
import AppPressable from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useCheckIn, useFestivalReadOnly } from '@festie/shared/hooks';
import { checkinErrorMessage, toSosPosition, type SosPosition } from '@festie/shared/services';
import { CHECKIN_COPY, CHECKIN_DURATIONS } from '@festie/shared/constants';
import { formatCountdown } from '@festie/shared/utils';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useNow } from '../hooks/useNow';
import { inkOnFill } from '../lib/inkOnFill';

const clockOf = (epochMs: number) =>
  new Date(epochMs).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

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

export default function CrewCheckIn({ crewId, solo }: { crewId: string; solo: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const readOnly = useFestivalReadOnly();
  const { checkin, busy, start, done } = useCheckIn(crewId);
  const now = useNow(30_000);
  const [starting, setStarting] = useState(false);

  const onStart = useCallback(
    async (minutes: number) => {
      if (starting || busy) return;
      setStarting(true);
      try {
        const position = await lastLocation();
        const timer = await start(minutes, position);
        haptics.success();
        if (timer) AccessibilityInfo.announceForAccessibility(CHECKIN_COPY.started(clockOf(new Date(timer.dueAt).getTime())));
      } catch (err) {
        Alert.alert(CHECKIN_COPY.title, checkinErrorMessage(err, 'start'));
      } finally {
        setStarting(false);
      }
    },
    [starting, busy, start, haptics],
  );

  const askStart = (minutes: number, label: string) =>
    Alert.alert(CHECKIN_COPY.confirmTitle(label), CHECKIN_COPY.confirmBody, [
      { text: CHECKIN_COPY.confirmCancel, style: 'cancel' },
      { text: CHECKIN_COPY.confirmStart, onPress: () => void onStart(minutes) },
    ]);

  const onDone = useCallback(async () => {
    try {
      if (await done()) haptics.success();
      else Alert.alert(CHECKIN_COPY.title, CHECKIN_COPY.ended);
    } catch (err) {
      Alert.alert(CHECKIN_COPY.title, checkinErrorMessage(err, 'done'));
    }
  }, [done, haptics]);

  // Archived festival: a safety timer is meaningless and nothing may be started.
  if (readOnly) return null;
  // Alone in the crew, nobody would get the SOS. A running timer stays, so it can be stopped.
  if (solo && !checkin) return null;

  const dueMs = checkin ? new Date(checkin.dueAt).getTime() : 0;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="timer-outline" size={t.iconSize.md} color={t.colors.accent.amber} />
        <Text style={styles.title} accessibilityRole="header">
          {checkin ? CHECKIN_COPY.activeTitle(clockOf(dueMs)) : CHECKIN_COPY.title}
        </Text>
      </View>
      {checkin ? (
        <>
          <Text style={styles.body}>{CHECKIN_COPY.activeBody(formatCountdown(Math.max(0, dueMs - now)))}</Text>
          <AppPressable
            style={styles.okButton}
            onPress={() => void onDone()}
            disabled={busy}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={CHECKIN_COPY.okA11y}
          >
            <Text style={styles.okText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{CHECKIN_COPY.ok}</Text>
          </AppPressable>
        </>
      ) : (
        <>
          <Text style={styles.body}>{CHECKIN_COPY.idleBody}</Text>
          <Text style={styles.startHeading}>{CHECKIN_COPY.startHeading}</Text>
          <View style={styles.chips}>
            {CHECKIN_DURATIONS.map(({ minutes, label }) => (
              <AppPressable
                key={minutes}
                onPress={() => askStart(minutes, label)}
                disabled={starting || busy}
                style={styles.chip}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={CHECKIN_COPY.startA11y(label)}
              >
                <Text style={styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
              </AppPressable>
            ))}
          </View>
        </>
      )}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  chip: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.primary,
  },
  chipText: { ...typeStyle('label'), color: t.colors.text.secondary },
  okButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.default,
    backgroundColor: t.colors.accent.aqua,
  },
  okText: { ...typeStyle('label', 700), color: inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent) },
}));
