import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import AppPressable from './AppPressable';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { duration as motionDuration } from '@festie/shared/tokens';
import { Ionicons } from '@expo/vector-icons';
import type { SectionReadiness } from '@festie/shared/stores';
import { timeAgo, offlineStatusLabel, offlineActionLabel } from '@festie/shared/utils';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { shouldPulse } from '../lib/ambientMotion';
import { useOfflineDownload } from '../hooks/useOfflineDownload';

interface Props {
  festivalId: string;
}

// R18: Animated aqua dot for the active/syncing state.
// Pulse: opacity 1 -> 0.45 -> 1 at 900ms. Skips animation when reduce-motion is on.
function ActiveDot() {
  const dotStyles = useDotStyles();
  const reduceMotion = useReduceMotion();
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  const pulsing = shouldPulse({ reduceMotion, lowPowerMode });
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!pulsing) {
      opacity.value = 0.7;
      return;
    }
    opacity.value = withRepeat(withTiming(0.45, { duration: motionDuration.pulse, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [pulsing, opacity]);

  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return <Animated.View style={[dotStyles.activeDot, animStyle]} />;
}

const useDotStyles = makeStyles((t) => ({
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 9999,
    backgroundColor: t.colors.accent.aqua,
  },
}));

// R18: per-step row.
function StepRow({
  label,
  section,
  tick,
  onRetry,
}: {
  label: string;
  section: SectionReadiness;
  tick: number;
  onRetry?: () => void;
}) {
  // tick forces re-render so "synced N ago" advances from the device clock.
  void tick;

  const t = useTokens();
  const styles = useRowStyles();

  const isPending = section.status === 'idle';
  const isActive = section.status === 'syncing';
  const isDone = section.status === 'ready';
  const isError = section.status === 'error';

  const timeLabel =
    isDone && section.syncedAt != null
      ? `synced ${timeAgo(section.syncedAt)}`
      : isDone
        ? 'ready'
        : isError && section.syncedAt != null
          ? `failed · ${timeAgo(section.syncedAt)}`
          : isError
            ? 'failed'
            : null;

  return (
    <View
      style={styles.row}
      accessible={!(isError && onRetry)}
      accessibilityRole="none"
      accessibilityLabel={`${label}: ${isActive ? 'downloading' : isDone ? 'ready' : isError ? 'error' : 'not downloaded'}`}
    >
      {/* Step indicator */}
      <View style={styles.indicator}>
        {isDone ? (
          <Ionicons name="checkmark-circle" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        ) : isError ? (
          <Ionicons name="alert-circle" size={t.iconSize.sm} color={t.colors.accent.coral} />
        ) : isActive ? (
          <ActiveDot />
        ) : (
          <View style={styles.pendingDot} />
        )}
      </View>

      {/* Step label */}
      <Text
        style={[
          styles.label,
          isDone && styles.labelDone,
          isActive && styles.labelActive,
          isPending && styles.labelPending,
          isError && styles.labelError,
        ]}
      >
        {label}
      </Text>

      {/* Right-side: time label or retry */}
      {isError && onRetry ? (
        <AppPressable
          style={styles.retryButton}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={`${RETRY_LABEL} ${label}`}
        >
          <Text style={styles.retryText}>{RETRY_LABEL}</Text>
        </AppPressable>
      ) : timeLabel ? (
        <Text style={[styles.timeLabel, isError && styles.timeLabelError]} numberOfLines={1}>
          {timeLabel}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Mobile offline-download card (mirror of web's OfflineReadinessCard).
 *
 * One header row (status text, chevron) that stays compact until opened, with
 * the action button on its own row below it; the chevron reveals the description and the per-step list
 * (schedule / picks / crew / weather / art, plus "Offline map" for festivals
 * with an archive). State comes from `useOfflineDownload`, which also drives
 * the status chips. Hidden for a past festival when nothing was saved.
 */
export default function OfflineReadinessCard({ festivalId }: Props) {
  const t = useTokens();
  const styles = useCardStyles();
  const {
    steps,
    summary,
    download,
    isDownloading,
    hasMap,
    mapBytes,
    mapReady,
    mapMessage,
    siteplanNeedsConnection,
    removeMap,
  } = useOfflineDownload(festivalId);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const [expanded, setExpanded] = useState(false);

  // 30s tick so "synced N ago" keeps advancing from the device clock.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  if (summary.hidden) return null;

  // The size is visible in the header, before the details open, so people can decide before they download.
  const sizeNote = hasMap && !mapReady && mapBytes != null ? ` (map ${Math.max(1, Math.round(mapBytes / 1_000_000))} MB)` : '';

  const icon =
    summary.overall === 'ready' ? (
      <Ionicons name="checkmark-circle" size={t.iconSize.sm} color={t.colors.accent.aqua} />
    ) : summary.overall === 'partial' && summary.hasError ? (
      <Ionicons name="alert-circle" size={t.iconSize.sm} color={t.colors.accent.coral} />
    ) : summary.overall === 'syncing' ? (
      <ActiveDot />
    ) : (
      <Ionicons name="download-outline" size={t.iconSize.sm} color={t.colors.text.muted} />
    );

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.statusIcon}>{icon}</View>
        <Text style={styles.statusText} numberOfLines={2}>
          {offlineStatusLabel(summary) + sizeNote + '\u00A0'}
        </Text>
        <AppPressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel="Show offline download details"
          accessibilityState={{ expanded }}
          style={styles.chevron}
        >
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.text.muted} />
        </AppPressable>
      </View>
      <AppPressable
        onPress={download}
        disabled={isDownloading || offlineMode}
        accessibilityRole="button"
        accessibilityLabel={
          isDownloading
            ? 'Downloading'
            : offlineMode
              ? 'Connect to download'
              : summary.hasDownloaded
                ? 'Update offline cache'
                : 'Download for offline'
        }
        accessibilityState={{ busy: isDownloading, disabled: isDownloading || offlineMode }}
        style={[styles.button, styles.buttonRow, (isDownloading || offlineMode) && styles.buttonBusy]}
        activeOpacity={0.8}
      >
        <View style={styles.buttonBg} pointerEvents="none" />
        {/* Trailing NBSP absorbs Fabric's single-line under-measure (see OfflineStatusChip). */}
        <Text style={styles.buttonText} textBreakStrategy="simple">
          {offlineActionLabel(summary, offlineMode) + ' '}
        </Text>
      </AppPressable>

      {mapMessage ? (
        <Text style={styles.notice} accessibilityRole="alert">
          {mapMessage}
        </Text>
      ) : null}

      {expanded ? (
        <>
          <Text style={styles.subtitle}>
            {hasMap
              ? `Saves the schedule, your picks, crew plan, weather, artist art and the festival map so they work with no signal.${
                  mapBytes != null ? ` The map is ${Math.max(1, Math.round(mapBytes / 1_000_000))} MB.` : ''
                }`
              : 'Saves the schedule, your picks, crew plan, weather and artist art so they work with no signal. The map needs signal at this festival.'}
          </Text>
          <View style={styles.stepList} accessibilityRole="list">
            {steps.map(({ key, label, section, detail }, i) => (
              <View key={key} style={i < steps.length - 1 ? styles.stepBorder : undefined}>
                <StepRow
                  label={label}
                  section={section}
                  tick={tick}
                  onRetry={section.status === 'error' && !offlineMode ? download : undefined}
                />
                {detail ? <Text style={styles.detail}>{detail}</Text> : null}
              </View>
            ))}
          </View>
          {siteplanNeedsConnection ? <Text style={styles.siteplanNote}>{OFFLINE_MAP_COPY.siteplanNeedsConnection}</Text> : null}
          {hasMap && mapReady ? (
            <AppPressable
              onPress={removeMap}
              accessibilityRole="button"
              accessibilityLabel="Delete downloaded map"
              style={styles.deleteMap}
            >
              <Text style={styles.deleteMapText}>Delete downloaded map</Text>
            </AppPressable>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const useCardStyles = makeStyles((t) => ({
  card: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    padding: t.spacing[4],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  statusIcon: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    ...typeStyle('label'),
    flex: 1,
    color: t.colors.text.primary,
  },
  subtitle: {
    ...typeStyle('caption'),
    marginTop: t.spacing[3],
    color: t.colors.text.secondary,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    flexShrink: 0,
    minHeight: 44,
  },
  // Bg lives on an absolutely-positioned sibling so the Text is never clipped to the rounded bounds.
  buttonBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.sm,
    backgroundColor: t.colors.accent.aqua,
  },
  // Own row under the status text: beside it the label ellipsized mid-count on narrow screens and at large text.
  buttonRow: {
    alignSelf: 'stretch',
    marginTop: t.spacing[3],
  },
  buttonBusy: {
    opacity: 0.7,
  },
  buttonText: {
    ...typeStyle('label', 600),
    color: t.colors.text.onLightAccent,
  },
  chevron: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepList: {
    marginTop: t.spacing[3],
  },
  detail: {
    ...typeStyle('caption'),
    color: t.colors.accent.coral,
    paddingBottom: t.spacing[2],
  },
  notice: {
    ...typeStyle('caption'),
    marginTop: t.spacing[3],
    color: t.colors.accent.coral,
  },
  siteplanNote: {
    ...typeStyle('caption'),
    paddingBottom: t.spacing[2],
    color: t.colors.text.muted,
  },
  deleteMap: {
    minHeight: 44,
    justifyContent: 'center',
  },
  deleteMapText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  stepBorder: {
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
}));

const useRowStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingVertical: t.spacing[2],
  },
  indicator: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pendingDot: {
    width: 8,
    height: 8,
    borderRadius: 9999,
    backgroundColor: t.colors.border.light,
  },
  label: {
    ...typeStyle('caption'),
    flex: 1,
    color: t.colors.text.primary,
  },
  labelDone: {
    color: t.colors.text.primary,
  },
  labelActive: {
    color: t.colors.text.secondary,
  },
  labelPending: {
    color: t.colors.text.muted,
  },
  labelError: {
    color: t.colors.text.danger,
  },
  timeLabel: {
    ...typeStyle('caption', undefined, { tabular: true }),
    color: t.colors.accent.aqua,
    flexShrink: 0,
  },
  timeLabelError: {
    color: t.colors.text.danger,
  },
  retryButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.coral,
  },
}));
