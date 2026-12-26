import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { router, useFocusEffect } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import { duration as motionDuration } from '@festie/shared/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore, useFestivalModeStore, useFestivalStore } from '@festie/shared/stores';
import { useActiveSos } from '@festie/shared/hooks';
import {
  activityTimeLabel,
  describeCrewActivity,
  visibleCrewActivity,
  resolveFestivalTimeZone,
  crewCopy,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useNow } from '../hooks/useNow';
import { SOS_MAP_HREF } from '../lib/dayOfRoutes';
import { startForegroundPoll } from '../lib/foregroundPoll';
import { markActivityFeedMounted } from '../lib/activityFeedMounted';
import { festivalForCrew } from '../lib/crewFestival';
import Button from './Button';
import AppPressable from './AppPressable';
import FestieIcon from './FestieIcon';
import LiveText from './LiveText';
import { Skeleton } from './Skeleton';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface CrewActivityProps {
  crewId: string;
}

// How many events show before the "Show more" expander. Keeps the feed tidy
// (and cheap to render) on a long-running crew without hiding history.
const COLLAPSED_LIMIT = 8;

type IconName = keyof typeof Ionicons.glyphMap;
// One icon per event type, so the feed scans without reading (join vs. spend vs. removal).
// Meeting point events are not listed: they draw the meeting flag.
const ACTIVITY_ICON: Record<string, IconName> = {
  'member-joined': 'person-add',
  'member-left': 'exit-outline',
  'member-kicked': 'person-remove',
  'owner-changed': 'ribbon-outline',
  'battery-low': 'battery-dead-outline',
  'poll-closed': 'checkmark-done',
  expense_settled: 'checkmark-done',
  'packing-created': 'bag-outline',
  'ride-created': 'car-outline',
  'ride-removed': 'car-outline',
  'photo-album-updated': 'images-outline',
  'poll-created': 'bar-chart',
  'poll-voted': 'checkmark-circle-outline',
  'expense-added': 'cash-outline',
  'expense-deleted': 'trash-outline',
  'expense-settled': 'checkmark-done',
  'home-base-updated': 'home-outline',
  'crew-updated': 'pencil-outline',
  sos_raised: 'alert-circle',
  sos_cleared: 'shield-checkmark-outline',
  'checkin-started': 'timer-outline',
  'checkin-done': 'checkmark-circle-outline',
};

/**
 * Crew activity feed — chronological log of crew events. crew:activity
 * (lib/emitter.ts) pushes new events and the shared crewRealtimeSink reloads
 * the feed on it; the 30s poll stays as the safety net while the socket
 * producer ages out to shipped clients (mirrors the web ActivityTab). Reads
 * from the shared crewStore; the initial load is kicked off here on mount.
 *
 * Each row carries a typed icon (join / spend / poll / removal …), coloured only
 * for SOS and low battery. The feed collapses past COLLAPSED_LIMIT behind a
 * "Show more" toggle to stay tidy on a long-running crew.
 */
export default function CrewActivity({ crewId }: CrewActivityProps) {
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  // Re-render each minute so the "2m ago" labels tick; activityTimeLabel reads the clock itself.
  useNow(60_000);
  const activity = useCrewStore((s) => s.activity);
  const loadActivity = useCrewStore((s) => s.loadActivity);
  const loadOlderActivity = useCrewStore((s) => s.loadOlderActivity);
  const activityNextCursor = useCrewStore((s) => s.activityNextCursor);
  const members = useCrewStore((s) => s.crewMembers);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const timeZone = resolveFestivalTimeZone(festivalForCrew(activeCrew, currentFestival));
  const sosEntries = useActiveSos();
  // Only an SOS with a position has a marker to show.
  const sosOnMapUserIds = useMemo(() => new Set(sosEntries.filter((e) => e.position).map((e) => e.userId)), [sosEntries]);
  // Festival low-power mode slows the background refresh to save battery; the
  // feed still loads once on mount / crew-change, just polls far less often.
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);

  const [expanded, setExpanded] = useState(false);
  // 'loading' until the first fetch for this crew settles; 'error' when the latest fetch failed.
  const [loadState, setLoadState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [olderState, setOlderState] = useState<'idle' | 'busy' | 'error'>('idle');

  const fetchFeed = useCallback(() => {
    loadActivity(crewId).then(
      () => setLoadState('ok'),
      (err: unknown) => {
        Sentry.captureException(err);
        setLoadState('error');
      },
    );
  }, [crewId, loadActivity]);

  const fetchOlder = () => {
    if (olderState === 'busy') return;
    setOlderState('busy');
    loadOlderActivity(crewId).then(
      () => setOlderState('idle'),
      (err: unknown) => {
        Sentry.captureException(err);
        setOlderState('error');
      },
    );
  };

  // The Crew tab stays mounted while another tab shows, so poll only while this screen is focused
  // and the app is foregrounded. Focus and AppState 'active' both fetch once, so the feed catches up.
  useFocusEffect(
    useCallback(() => {
      if (!crewId) return undefined;
      // While focused the feed is open: realtime activity events reload it (useRealtimeSync).
      const markClosed = markActivityFeedMounted();
      const stopPoll = startForegroundPoll(fetchFeed, lowPowerMode ? 120_000 : 30_000);
      return () => {
        stopPoll();
        markClosed();
      };
    }, [crewId, fetchFeed, lowPowerMode]),
  );

  // Collapse back to the short view whenever the crew changes, so switching
  // crews never strands the feed in a stale expanded state. Render-time
  // previous-value idiom (matches the crew screen) — no setState-in-effect.
  const [prevCrewId, setPrevCrewId] = useState(crewId);
  if (crewId !== prevCrewId) {
    setPrevCrewId(crewId);
    setExpanded(false);
    setLoadState('loading');
    setOlderState('idle');
  }

  // Deduplicate by id — the polling interval can produce duplicate entries if the
  // server returns overlapping pages or the store accumulates repeated loads.
  const dedupedActivity = visibleCrewActivity(Array.from(new Map(activity.map((a) => [a.id, a])).values()));

  if (dedupedActivity.length === 0) {
    if (loadState === 'loading') {
      return (
        <View style={styles.container} accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel="Loading activity">
          <View>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.row, i === 2 && styles.rowLast]}>
                <Skeleton height={40} />
              </View>
            ))}
          </View>
        </View>
      );
    }
    if (loadState === 'error') {
      return (
        <View style={styles.emptyBox}>
          <Ionicons name="cloud-offline-outline" size={t.iconSize.md} color={t.colors.text.muted} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <Text style={styles.empty} accessibilityRole="alert" accessibilityLiveRegion="polite">
            Couldn&apos;t load activity.
          </Text>
          <Button label={RETRY_LABEL} variant="secondary" size="sm" onPress={fetchFeed} />
        </View>
      );
    }
    return (
      <View style={styles.emptyBox}>
        <Ionicons name="pulse-outline" size={t.iconSize.md} color={t.colors.text.muted} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <Text style={styles.empty}>
          {crewCopy.activityEmptyTitle}. {crewCopy.activityEmptyBody}
        </Text>
      </View>
    );
  }

  const hasMore = dedupedActivity.length > COLLAPSED_LIMIT;
  const visible = expanded ? dedupedActivity : dedupedActivity.slice(0, COLLAPSED_LIMIT);

  return (
    <View style={styles.container}>
      {loadState === 'error' ? (
        <View style={styles.staleRow}>
          <Text style={styles.empty} accessibilityRole="alert" accessibilityLiveRegion="polite">
            Couldn&apos;t refresh activity. Showing the last loaded list.
          </Text>
          <Button label={RETRY_LABEL} variant="secondary" size="sm" onPress={fetchFeed} />
        </View>
      ) : null}
      <View>
        {visible.map((it, idx) => {
          const { verb, detail, action } = describeCrewActivity(it, timeZone, { members, activeSosUserIds: sosOnMapUserIds });
          const when = activityTimeLabel(Date.parse(it.created_at));
          return (
            <Animated.View key={it.id} entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.med)} style={[styles.row, idx === visible.length - 1 && styles.rowLast]}>
              <View style={styles.iconColumn} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {it.type.startsWith('meeting-point-') ? (
                  <FestieIcon
                    name="meet"
                    size={t.iconSize.sm}
                    color={it.type === 'meeting-point-removed' ? t.colors.text.muted : t.colors.text.secondary}
                    solid={it.type !== 'meeting-point-removed'}
                  />
                ) : (
                  <Ionicons
                    name={ACTIVITY_ICON[it.type] ?? 'ellipse-outline'}
                    size={t.iconSize.sm}
                    color={
                      it.type === 'sos_raised' ? t.colors.accent.coral : it.type === 'battery-low' ? t.colors.accent.amber : t.colors.text.secondary
                    }
                  />
                )}
              </View>
              <View style={styles.info}>
                {/* One stop for who, what and when; the Show on map button stays its own element. */}
                <View
                  accessible
                  accessibilityLabel={`${it.username || crewCopy.activityActor} ${verb}${detail ? `: ${detail}` : ''}, ${when}`}
                >
                  <Text style={styles.line}>
                    <Text style={styles.name}>{it.username || crewCopy.activityActor}</Text> <Text style={styles.verb}>{verb}</Text>
                    {detail ? <Text style={styles.verb}>: {detail}</Text> : null}
                  </Text>
                  <Text style={styles.time}>{when}</Text>
                </View>
                {action === 'show-sos' ? (
                  <Button
                    label="Show on map"
                    variant="secondary"
                    size="sm"
                    onPress={() => router.push(SOS_MAP_HREF)}
                    accessibilityHint="Shows this SOS on the crew map"
                    style={styles.sosButton}
                  />
                ) : null}
              </View>
            </Animated.View>
          );
        })}
      </View>

      {hasMore ? (
        <AppPressable
          style={styles.moreButton}
          onPress={() => setExpanded((v) => !v)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less' : `Show ${dedupedActivity.length - COLLAPSED_LIMIT} more`}
          accessibilityHint={expanded ? 'Shows fewer activity events' : 'Shows all activity events'}
        >
          <Text style={styles.moreText}>
            {expanded ? 'Show less' : `Show ${dedupedActivity.length - COLLAPSED_LIMIT} more`}
          </Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={t.iconSize.compact} color={t.colors.accent.aqua} />
        </AppPressable>
      ) : null}

      {(expanded || !hasMore) && activityNextCursor ? (
        <>
          {olderState === 'error' ? (
            <LiveText style={styles.empty}>
              Couldn&apos;t load older activity. Try again.
            </LiveText>
          ) : null}
          <Button
            label="Show older"
            variant="secondary"
            loading={olderState === 'busy'}
            onPress={fetchOlder}
            accessibilityHint="Loads older activity events"
          />
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    gap: t.spacing[2],
  },
  empty: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    flex: 1,
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: t.spacing[2],
  },
  staleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
    paddingVertical: t.spacing[2],
    // A flat divided line, not a card: an event is not tappable.
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.colors.border.default,
  },
  rowLast: { borderBottomWidth: 0 },
  // Fixed width, so the text lines up under icons of different widths.
  iconColumn: { width: 24, alignItems: 'center' },
  info: {
    flex: 1,
    gap: t.spacing[1],
  },
  line: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  name: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  verb: {
    color: t.colors.text.secondary,
  },
  time: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  moreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    minHeight: 44,
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  sosButton: {
    alignSelf: 'flex-start',
  },
  moreText: {
    ...typeStyle('caption', 700),
    color: t.colors.accent.aqua,
  },
}));
