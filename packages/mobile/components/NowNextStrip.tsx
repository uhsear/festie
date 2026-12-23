import { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { selectMyPicks, useFestivalDataStore } from '@festie/shared/stores';
import { useFestival } from '@festie/shared/hooks';
import {
  artistDisplayName,
  fmtZonedClock,
  fmtZonedWeekday,
  fmtCountdown,
  resolveFestivalTimeZone,
  selectNowNext,
  zonedCalendarDayDiff,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useNow } from '../hooks/useNow';
import LiveDot from './LiveDot';
import AppPressable from './AppPressable';
import ArtistName, { artistOpenActions } from './ArtistName';
import SetChangeEnter from './SetChangeEnter';

interface NowNextStripProps {
  /** Opens the full Now & Next surface (festival-mode screen). */
  onPress: () => void;
}

/**
 * P1-2 — compact, live-day "Now & Next" surface that brings the festival-mode
 * data out of the dedicated screen and onto the schedule. Shows the picked set
 * playing NOW (or the soonest UP NEXT pick + countdown) and taps through to the
 * full Now & Next view. Renders nothing when there's no current/upcoming pick,
 * so it stays out of the way pre-festival. Uses the same shared selectNowNext
 * as festival-mode and web's strip.
 *
 * Walk time to the next set/meeting point is intentionally NOT shown here: it
 * needs a live device fix the schedule screen doesn't request — surfaced instead
 * via "Find each other" (compass/ETA). The "if available" walk-time hook stays
 * deferred to that GPS-aware flow.
 */
export default function NowNextStrip({ onPress }: NowNextStripProps) {
  const t = useTokens();
  const styles = useStyles();
  const { getStageName } = useFestival();
  const b2bSeparator = useFestivalDataStore((s) => s.currentFestival?.b2bSeparator);
  const timeZone = useFestivalDataStore((s) => resolveFestivalTimeZone(s.currentFestival));
  const sets = useFestivalDataStore((s) => s.sets);
  const days = useFestivalDataStore((s) => s.days);
  const picks = useFestivalDataStore(selectMyPicks);
  const nowMs = useNow(60_000);
  const { current, upcoming } = useMemo(
    () => selectNowNext({ sets, days, picks: picks ?? {}, nowMs, timeZone, upcomingLimit: 1 }),
    [sets, days, picks, nowMs, timeZone],
  );

  // DC26: announce "Now playing: <artist> at <stage>" exactly once when a
  // picked set transitions into current. Track the previous leading set id so
  // only a genuine up-next→now transition fires the announcement (not every
  // 60s re-render while the set is already current).
  const prevCurrentIdRef = useRef<string | null>(null);
  useEffect(() => {
    const leadingId = current[0]?.set.id ?? null;
    if (leadingId !== null && leadingId !== prevCurrentIdRef.current) {
      const set = current[0]!.set;
      const artist = artistDisplayName(set, b2bSeparator) || 'Your set';
      const stage = getStageName(set.stageId);
      const announcement = stage ? `Now playing: ${artist} at ${stage}` : `Now playing: ${artist}`;
      AccessibilityInfo.announceForAccessibility(announcement);
    }
    prevCurrentIdRef.current = leadingId;
  }, [current, b2bSeparator, getStageName]);

  const nowSet = current[0];
  const nextSet = upcoming[0];
  if (!nowSet && !nextSet) return null;

  const focus = nowSet ?? nextSet!;
  const isNow = !!nowSet;
  // Concurrent live picks: the lead is the set ending first (same order as festival-mode); the rest fold into a count.
  const moreLabel = isNow && current.length > 1 ? `+${current.length - 1} more live` : '';
  const name = artistDisplayName(focus.set, b2bSeparator);
  const stage = getStageName(focus.set.stageId) || '';
  // `upcoming` spans every festival day (not just today), so the soonest pick can
  // be tomorrow or later — a bare minutes countdown ("in 28h 30m") then hides the
  // day boundary. When the next set starts on a LATER calendar day, surface the
  // day + clock ("Tomorrow 14:00" / "Sat 14:00") instead so the wait reads
  // honestly; same-day picks keep the compact live countdown.
  // Day and clock both come from the festival zone so one label never mixes two zones.
  const dayDiff = isNow ? 0 : zonedCalendarDayDiff(nowMs, focus.start, timeZone);
  const laterDay = dayDiff >= 1;
  const dayLabel = !laterDay ? '' : dayDiff === 1 ? 'Tomorrow' : fmtZonedWeekday(focus.start, timeZone);
  const timing = isNow
    ? `until ${fmtZonedClock(focus.end, timeZone)}`
    : laterDay
      ? `${dayLabel} ${fmtZonedClock(focus.start, timeZone)}`
      : fmtCountdown(Math.round((focus.start - nowMs) / 60_000));

  // How far through the currently-playing pick we are (0–1), advancing on the
  // clock's 60s tick. Drives the thin progress rail along the strip's bottom edge
  // — a quiet "this set is in motion" cue that pairs with the coral NOW accent.
  const progressPct = isNow
    ? Math.max(0, Math.min(1, (nowMs - focus.start) / Math.max(1, focus.end - focus.start)))
    : 0;

  const a11y = isNow
    ? `Now playing: ${name}${stage ? ` at ${stage}` : ''}, ${timing}, ${Math.round(progressPct * 100)}% through.${moreLabel ? ` ${moreLabel}.` : ''} Open Now & Next.`
    : `Up next: ${name}${stage ? ` at ${stage}` : ''}, ${timing}. Open Now & Next.`;

  return (
    <SetChangeEnter key={focus.set.id}>
    <AppPressable
      testID="now-next-strip"
      style={[styles.strip, isNow && styles.stripNow]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      {...artistOpenActions(focus.set, b2bSeparator)}
    >
      <View style={styles.labelCol}>
        {isNow ? (
          <LiveDot label="NOW" />
        ) : (
          <View style={styles.nextLabelRow}>
            <Ionicons name="play-skip-forward" size={t.iconSize.xs} color={t.colors.text.secondary} />
            <Text style={styles.nextLabel}>UP NEXT</Text>
          </View>
        )}
      </View>
      <View style={styles.info}>
        <ArtistName set={focus.set} separator={b2bSeparator} textStyle={styles.artist} numberOfLines={2} />
        <View style={styles.metaRow}>
          {stage ? (
            <Text style={styles.stage} numberOfLines={1}>
              {stage}
            </Text>
          ) : null}
          <Text style={[styles.timing, isNow && styles.timingNow]}>{timing}</Text>
          {moreLabel ? (
            <Text testID="now-next-more" style={[styles.timing, styles.timingNow]}>
              {moreLabel}
            </Text>
          ) : null}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={t.iconSize.sm} color={t.colors.text.muted} />

      {/* Live scrubber along the strip's bottom edge. Static width (no
          animation needed — it re-renders on the clock's tick); clipped to the
          rounded card by the strip's overflow:hidden. */}
      {isNow ? (
        <View style={styles.progressTrack} pointerEvents="none" accessible={false}>
          <View style={[styles.progressFill, { width: `${progressPct * 100}%` }]} />
        </View>
      ) : null}
    </AppPressable>
    </SetChangeEnter>
  );
}

const useStyles = makeStyles((t) => ({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 56,
    // On the strip, not its wrapper, so there is no gap when it renders nothing.
    marginBottom: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    // Clip the absolutely-positioned live scrubber to the rounded card edge.
    overflow: 'hidden',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: t.colors.shade[3],
  },
  progressFill: {
    height: '100%',
    backgroundColor: t.colors.live.fill,
  },
  // Currently-playing: live accent rail (matches festival-mode's nowCard).
  stripNow: {
    borderColor: t.colors.live.fill,
    backgroundColor: t.colors.live.ring,
  },
  labelCol: {
    minWidth: 64,
  },
  nextLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  nextLabel: {
    ...typeStyle('caption', 700),
    textTransform: 'uppercase',
    color: t.colors.text.secondary,
  },
  info: {
    flex: 1,
    gap: t.spacing[1],
  },
  artist: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  stage: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  timing: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  timingNow: {
    // Re-spread at 700 so the Bold cut loads (bare fontWeight fake-bolds on
    // Android over the weighted base family).
    ...typeStyle('caption', 700),
    color: t.colors.live.text,
  },
}));
