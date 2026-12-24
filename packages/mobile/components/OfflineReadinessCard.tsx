import { useEffect, useState } from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import AppPressable from './AppPressable';
import Button from './Button';
import LiveText from './LiveText';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { duration as motionDuration } from '@festie/shared/tokens';
import { Ionicons } from '@expo/vector-icons';
import type { SectionReadiness } from '@festie/shared/stores';
import { timeAgo, offlineCardTitle, offlineActionLabel } from '@festie/shared/utils';
import { OFFLINE_MAP_COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { useAuthStore, useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { shouldPulse } from '../lib/ambientMotion';
import { useOfflineDownload } from '../hooks/useOfflineDownload';

interface Props {
  festivalId: string;
  /** Spacing from the screen, applied only when something is drawn. */
  style?: StyleProp<ViewStyle>;
  /** For a page that has its own delete row, which asks first. */
  hideDeleteMap?: boolean;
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
  // tick forces re-render so "saved N ago" advances from the device clock.
  void tick;

  const t = useTokens();
  const styles = useRowStyles();

  const isPending = section.status === 'idle';
  const isActive = section.status === 'syncing';
  const isDone = section.status === 'ready';
  const isError = section.status === 'error';

  const state = isActive ? 'downloading' : isDone ? 'saved' : isError ? 'failed' : 'not saved';
  const timeLabel = isPending
    ? 'Not saved'
    : isDone && section.syncedAt != null
      ? `saved ${timeAgo(section.syncedAt)}`
      : isError && section.syncedAt != null
        ? `failed · ${timeAgo(section.syncedAt)}`
        : state;

  return (
    <View
      style={styles.row}
      accessible={!(isError && onRetry)}
      accessibilityRole="none"
      accessibilityLabel={`${label}: ${state}`}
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
      ) : (
        <Text
          style={[styles.timeLabel, (isPending || isActive) && styles.timeLabelIdle, isError && styles.timeLabelError]}
          numberOfLines={1}
        >
          {timeLabel}
        </Text>
      )}
    </View>
  );
}

/**
 * Mobile offline-download card (mirror of web's OfflineReadinessCard).
 *
 * One header row (status text, chevron) that stays compact until opened, with
 * the action button on its own row below it; a tap on the row reveals the description and the per-step list
 * (schedule / picks / crew / weather / art, plus "Offline map" for festivals
 * with an archive). State comes from `useOfflineDownload`, which also drives
 * the status chips. Once the festival is over or archived, the card is gone:
 * a signed-in person deletes a saved map from the More tab.
 */
export default function OfflineReadinessCard({ festivalId, style, hideDeleteMap }: Props) {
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
  const signedOut = useAuthStore((s) => !s.user);
  const [expanded, setExpanded] = useState(false);

  // 30s tick so "saved N ago" keeps advancing from the device clock.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const deleteMapButton =
    hasMap && mapReady ? (
      <Button
        label="Delete downloaded map"
        variant="ghost"
        size="sm"
        icon="trash-outline"
        onPress={removeMap}
        style={summary.hidden ? style : undefined}
      />
    ) : null;

  // A signed-out person cannot open the More tab, so for them the delete control outlives the offer here.
  if (summary.hidden) return signedOut ? deleteMapButton : null;

  // The size is visible in the header, before the details open, so people can decide before they download.
  const sizeNote = hasMap && !mapReady && mapBytes != null ? OFFLINE_MAP_COPY.sizeNote(mapBytes) : '';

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
    <View style={[styles.card, style]}>
      <AppPressable
        style={styles.header}
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={offlineCardTitle(summary) + sizeNote}
        accessibilityHint="Show offline download details"
        accessibilityState={{ expanded }}
      >
        <View style={styles.statusIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{icon}</View>
        <Text style={styles.statusText} numberOfLines={2}>
          {offlineCardTitle(summary) + sizeNote + '\u00A0'}
        </Text>
        <View style={styles.chevron} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.text.muted} />
        </View>
      </AppPressable>
      <Button
        label={offlineActionLabel(summary, offlineMode)}
        size="sm"
        variant="secondary"
        onPress={download}
        disabled={isDownloading || offlineMode}
        loading={isDownloading}
        loadingLabel={offlineActionLabel(summary, offlineMode)}
        accessibilityLabel={offlineActionLabel(summary, offlineMode)}
        style={styles.buttonRow}
      />

      {mapMessage ? (
        <LiveText style={styles.notice}>{mapMessage}</LiveText>
      ) : null}

      {expanded ? (
        <>
          <Text style={styles.subtitle}>
            {`Everything below works with no signal once it is saved.${hasMap ? '' : ' The map needs signal at this festival.'}`}
          </Text>
          <View style={styles.stepList} accessibilityRole="list">
            {steps.map(({ key, label, section }, i) => (
              <View key={key} style={i < steps.length - 1 ? styles.stepBorder : undefined}>
                <StepRow
                  label={label}
                  section={section}
                  tick={tick}
                  onRetry={section.status === 'error' && !offlineMode ? download : undefined}
                />
              </View>
            ))}
          </View>
          {siteplanNeedsConnection ? <Text style={styles.siteplanNote}>{OFFLINE_MAP_COPY.siteplanNeedsConnection}</Text> : null}
          {hideDeleteMap ? null : deleteMapButton}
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
  // Own row under the status text: beside it the label ellipsized mid-count on narrow screens and at large text.
  buttonRow: {
    alignSelf: 'stretch',
    marginTop: t.spacing[3],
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
  notice: {
    ...typeStyle('caption'),
    marginTop: t.spacing[3],
    color: t.colors.text.danger,
  },
  siteplanNote: {
    ...typeStyle('caption'),
    paddingBottom: t.spacing[2],
    color: t.colors.text.muted,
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
  timeLabelIdle: {
    color: t.colors.text.muted,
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
    color: t.colors.text.danger,
  },
}));
