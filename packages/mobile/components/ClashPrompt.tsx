import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import AppPressable from './AppPressable';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { ClashSwatch } from './ClashHatch';
import type { FestivalDay, FestivalSet, Priority, Stage } from '@festie/shared/types';
import { formatTime, artistDisplayName, festivalStartMinutes, buildLeaveAtPlan, leaveAtLine, undecidedClashes } from '@festie/shared/utils';
import { clashPromptCopy, clashesWith } from '@festie/shared/constants';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import ArtistName from './ArtistName';
import { useReduceMotion } from '../hooks/useReduceMotion';

interface Props {
  /** The set currently open in the detail screen. */
  currentSet: FestivalSet;
  /**
   * Sets that overlap `currentSet` and are also PICKED — already day-index
   * guarded and de-duped upstream by detectConflicts in conflicts.ts.
   */
  conflicts: FestivalSet[];
  b2bSeparator?: string;
  /** Festival days, zone and stage pins: with `days` each clash shows a leave-at plan. */
  days?: FestivalDay[];
  timeZone?: string;
  stages?: readonly Pick<Stage, 'id' | 'latitude' | 'longitude'>[];
  /** The clock: it keeps the leave-at plan out of the past, and ends the question when one of the two sets ends. */
  nowMs: number;
  /**
   * Resolve the user's pick priority for a set. When both sides of a clash are
   * `must`, the prompt escalates to an explicit "you have a conflict" — the
   * unavoidable decision worth surfacing loudly (Clashfinder pattern). Optional:
   * without it every clash uses the softer "keep one" copy.
   */
  getPriority?: (setId: string) => Priority | null | undefined;
  /**
   * Demote/clear one side of a clash, with the display name of the act being
   * cleared for the undo toast. Maps to usePickClear(), which is offline-queued —
   * resolving a clash works on dead signal.
   */
  onClear: (setId: string, label: string) => void;
  /** Archived festival: Keep X / Keep Y would clear a pick, so they are disabled. "Keep both" stays live. */
  readOnly?: boolean;
}

/** Pairs the user resolved or kept, for the app session: reopening the sheet must not bring the full card back (web keeps this in sessionStorage). */
const dismissedPairs = new Set<string>();

/** Stable, order-independent key so a resolved/dismissed pair never re-nags. */
function pairKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

/** "2 acts at 8:30" anchors on the later start — when both are first on stage. */
function overlapStartLabel(a: FestivalSet, b: FestivalSet): string {
  const aS = festivalStartMinutes(a.startTime);
  const bS = festivalStartMinutes(b.startTime);
  const later = aS >= bS ? a : b;
  return formatTime(later.startTime);
}

/**
 * Inline clash prompt (M1, mobile parity of the web ClashPrompt). For each
 * overlapping PICKED pair through the open set, names both acts and lets the
 * user keep one — clearing the other via savePick(...,null). Shows once per
 * pair (remembered for the app session); after "Keep both" one quiet
 * "Clashes with" line stays as the lasting signal so we don't double-nag.
 */
export default function ClashPrompt({ currentSet, conflicts: allConflicts, b2bSeparator, days, timeZone, stages, nowMs, getPriority, onClear, readOnly = false }: Props) {
  const conflicts = useMemo(
    () => undecidedClashes(currentSet, allConflicts, { days, timeZone, nowMs }),
    [currentSet, allConflicts, days, timeZone, nowMs],
  );
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set(dismissedPairs));
  // Pair keys we've already buzzed for, so a re-render (or another conflict
  // appearing) never re-fires the warning for a clash the user already felt.
  const warnedKeys = useRef<Set<string>>(new Set(dismissedPairs));

  const dismissPair = useCallback((key: string) => {
    dismissedPairs.add(key);
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const active = useMemo(
    () => conflicts.filter((c) => !dismissed.has(pairKey(currentSet.id, c.id))),
    [conflicts, dismissed, currentSet.id],
  );

  // DC22: fire warning() once when a NEW conflict surfaces — warning()'s own
  // documented use-case (a missed-headliner clash is exactly the moment a
  // glance-down festival user wants a physical nudge). Tracked per pair key so
  // it never re-buzzes a clash already felt or one the user is just scrolling past.
  useEffect(() => {
    const fresh = active.some((c) => !warnedKeys.current.has(pairKey(currentSet.id, c.id)));
    for (const c of active) warnedKeys.current.add(pairKey(currentSet.id, c.id));
    if (fresh) haptics.warning();
  }, [active, currentSet.id, haptics]);

  // Resolve a clash: clear the chosen-against side, dismiss the pair, and confirm
  // with a success buzz — clearing a conflict is a real "decision made" moment.
  const resolve = useCallback(
    (clearId: string, label: string, key: string) => {
      haptics.success();
      onClear(clearId, label);
      dismissPair(key);
    },
    [haptics, onClear, dismissPair],
  );

  const keepBoth = useCallback(
    (key: string) => {
      haptics.tap();
      dismissPair(key);
    },
    [haptics, dismissPair],
  );

  if (conflicts.length === 0) return null;

  const currentName = artistDisplayName(currentSet, b2bSeparator);
  const quiet = conflicts.filter((c) => dismissed.has(pairKey(currentSet.id, c.id)));

  return (
    <View style={styles.wrap}>
      {active.length > 1 ? (
        <View style={styles.summary} accessibilityRole="header">
          <ClashSwatch color={t.colors.clash.mark} />
          <Text style={styles.summaryText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {`${active.length} clashes with ${currentName}`}
          </Text>
        </View>
      ) : null}
      {active.map((c) => {
        const key = pairKey(currentSet.id, c.id);
        const otherName = artistDisplayName(c, b2bSeparator);
        const at = overlapStartLabel(currentSet, c);
        // Both sides a must-see → escalate to an explicit clash.
        const hard = getPriority?.(currentSet.id) === 'must' && getPriority?.(c.id) === 'must';
        const { title, body } = clashPromptCopy({ hard, at, currentName, otherName });
        const plan = days
          ? buildLeaveAtPlan({
              a: currentSet, b: c, days, timeZone, stages, nowMs,
              priorityA: getPriority?.(currentSet.id), priorityB: getPriority?.(c.id),
            })
          : null;
        const card = (
          <View style={styles.card} accessibilityRole="alert">
            <View style={styles.header}>
              <ClashSwatch color={t.colors.clash.mark} />
              <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {title}
              </Text>
            </View>
            <Text style={styles.body}>{body}</Text>
            <ArtistName set={c} separator={b2bSeparator} textStyle={styles.otherArtist} numberOfLines={1} />
            {plan ? (
              <Text style={styles.plan}>{leaveAtLine(plan, (s) => artistDisplayName(s, b2bSeparator))}</Text>
            ) : null}
            <View style={styles.actions}>
              <AppPressable
                style={[styles.keepButton, readOnly && styles.keepDisabled]}
                onPress={() => resolve(c.id, otherName, key)}
                disabled={readOnly}
                accessibilityRole="button"
                accessibilityState={{ disabled: readOnly }}
                accessibilityLabel={`Keep ${currentName}, clear ${otherName}`}
              >
                <Ionicons name="checkmark" size={t.iconSize.xs} color={readOnly ? t.colors.text.disabled : t.colors.accent.aqua} />
                <Text style={[styles.keepText, readOnly && styles.keepTextDisabled]} numberOfLines={2}>{`Keep ${currentName}`}</Text>
              </AppPressable>
              <AppPressable
                style={[styles.keepButton, readOnly && styles.keepDisabled]}
                onPress={() => resolve(currentSet.id, currentName, key)}
                disabled={readOnly}
                accessibilityRole="button"
                accessibilityState={{ disabled: readOnly }}
                accessibilityLabel={`Keep ${otherName}, clear ${currentName}`}
              >
                <Ionicons name="checkmark" size={t.iconSize.xs} color={readOnly ? t.colors.text.disabled : t.colors.accent.aqua} />
                <Text style={[styles.keepText, readOnly && styles.keepTextDisabled]} numberOfLines={2}>{`Keep ${otherName}`}</Text>
              </AppPressable>
              <AppPressable
                style={styles.dismissButton}
                onPress={() => keepBoth(key)}
                accessibilityRole="button"
                accessibilityLabel="Keep both acts"
              >
                <Text style={styles.dismissText}>Keep both</Text>
              </AppPressable>
            </View>
          </View>
        );
        if (reduceMotion) return <View key={c.id}>{card}</View>;
        return (
          <Animated.View
            key={c.id}
            entering={FadeIn.duration(motionDuration.med)}
            exiting={FadeOut.duration(motionDuration.fast)}
            layout={LinearTransition.duration(motionDuration.med)}
          >
            {card}
          </Animated.View>
        );
      })}
      {quiet.length > 0 ? (
        <View style={styles.quiet}>
          <ClashSwatch color={t.colors.clash.mark} size={t.iconSize.xs} />
          <Text style={styles.quietText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {clashesWith(quiet.map((c) => artistDisplayName(c, b2bSeparator)))}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: {
    gap: t.spacing[2],
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  summaryText: {
    ...typeStyle('label'),
    color: t.colors.clash.mark,
    flexShrink: 1,
  },
  quiet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  quietText: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    flexShrink: 1,
  },
  card: {
    gap: t.spacing[2],
    padding: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.clash.mark,
    backgroundColor: t.colors.clash.tint,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  title: {
    ...typeStyle('label'),
    color: t.colors.clash.mark,
    flex: 1,
  },
  body: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  otherArtist: {
    ...typeStyle('caption', 600),
    color: t.colors.accent.aqua,
  },
  plan: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  keepButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: t.minTarget,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.card,
    flexShrink: 1,
    maxWidth: '100%',
  },
  // Disabled is a token pair, never an opacity (Button's rule).
  keepDisabled: { backgroundColor: t.colors.bg.disabled },
  keepTextDisabled: { color: t.colors.text.disabled },
  keepText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
    flexShrink: 1,
  },
  dismissButton: {
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: t.minTarget,
    justifyContent: 'center',
    borderRadius: t.radii.pill,
  },
  dismissText: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
  },
}));
