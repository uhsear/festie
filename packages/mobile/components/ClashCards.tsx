import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View, Text, AccessibilityInfo, Platform, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { ClashSwatch } from './ClashHatch';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { useFestivalDataStore } from '@festie/shared/stores';
import { useClashResolver, useFestival, useFestivalReadOnly, type ClashResolution } from '@festie/shared/hooks';
import { artistDisplayName, fmtDurationMinutes, formatTime } from '@festie/shared/utils';
import type { ConflictGroup } from '@festie/shared/utils';
import { durationEffects, spring } from '@festie/shared/tokens';
import { COPY, PRIORITY_SYMBOLS, clashChip, clashCount } from '@festie/shared/constants';
import { ArtistNameRuns, artistOpenActions } from './ArtistName';
import AppPressable from './AppPressable';
import Button from './Button';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import { useNow } from '../hooks/useNow';
import { inkOnFill } from '../lib/inkOnFill';
import { priorityColor } from '../lib/priorityColor';
import { priorityIconName } from '../lib/prioritySymbol';
import { holdGroup } from '../lib/settle';
import { useColumns } from '../lib/columns';

const UNDO_BAR_MS = 6000;
// A screen reader needs time to read the bar, find Undo and activate it (WCAG 2.2.1).
const UNDO_BAR_SCREEN_READER_MS = 15000;

type Day = { index: number; date: string; label?: string };
type Resolver = ReturnType<typeof useClashResolver>;

/** A clash just solved with Keep. Its card stays as it was at the press until the picks are written. */
interface SolvedClash {
  group: ConflictGroup;
  /** Slot in the clash list, where the Undo bar then takes over. */
  at: number;
  keepId: string;
  plan: ReturnType<Resolver['splitPlan']>;
  planned: ReturnType<Resolver['plannedSplit']>;
  catchOption: ReturnType<Resolver['catchOption']>;
}

type RunAction = (action: () => Promise<ClashResolution>, solved?: Omit<SolvedClash, 'at'>) => Promise<void>;

/** spring.touch as a layout transition. */
const slide = () =>
  LinearTransition.springify().mass(spring.touch.mass).stiffness(spring.touch.stiffness).damping(spring.touch.damping);

/** Right-hand meta of a card: overlap or tight-change numbers, plus the walk. */
function clashMeta(group: ConflictGroup): string {
  const pair = group.picks.length === 2 ? group.pairs[0] : undefined;
  const walk = pair?.walkMinutes && pair.walkMinutes > 0 ? `${pair.walkMinutes} min walk` : null;
  if (group.tight) {
    const gap = pair && pair.gapMinutes > 0 ? `${pair.gapMinutes} min gap` : 'Back to back';
    return [gap, walk].filter(Boolean).join(' · ');
  }
  const overlap = group.overlapMin > 0 ? `${fmtDurationMinutes(group.overlapMin)} overlap` : 'overlapping sets';
  return [overlap, walk].filter(Boolean).join(' · ');
}

/**
 * Clashes on the picks tab, across every festival day. Each card can change
 * picks: Keep one act, Split the time between two, or clear a saved split plan.
 * Every action returns an Undo, shown in a bar for 6 seconds (15 with a screen reader on). After Keep the
 * bar takes the slot of the solved card; otherwise it sits at the top.
 * One card shows until the list is opened. A read-only festival shows none.
 */
export default function ClashCards({ groups: allGroups, days }: { groups: ConflictGroup[]; days: Day[] }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();
  const resolver = useClashResolver();
  const [bar, setBar] = useState<{ message: string; undo: (() => Promise<void>) | null; at?: number } | null>(null);
  const [solved, setSolved] = useState<SolvedClash | null>(null);
  const groups = holdGroup(allGroups, solved);
  const [busy, setBusy] = useState(false);
  // Nothing can be decided on an archived festival, so it gets no cards.
  const readOnly = useFestivalReadOnly();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenReaderOn = useRef(false);
  const now = useNow();
  const [open, setOpen] = useState(false);
  // The clash chip asks for all of them. Picks clears the parameter, so the state keeps the answer.
  const { show } = useLocalSearchParams<{ show?: string }>();
  if (show === 'clashes' && !open) setOpen(true);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => clearTimer, [clearTimer]);

  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => {
      if (live) screenReaderOn.current = on;
    });
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (on) => {
      screenReaderOn.current = on;
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  const hideBarLater = useCallback(() => {
    timer.current = setTimeout(() => setBar(null), screenReaderOn.current ? UNDO_BAR_SCREEN_READER_MS : UNDO_BAR_MS);
  }, []);

  // accessibilityLiveRegion is Android-only, so iOS VoiceOver needs an explicit announcement.
  const barMessage = bar?.message;
  useEffect(() => {
    if (barMessage && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(barMessage);
  }, [barMessage]);

  const run = useCallback<RunAction>(
    async (action, solving) => {
      const at = solving && allGroups.indexOf(solving.group);
      haptics.success();
      clearTimer();
      setBar(null);
      setSolved(solving && at !== undefined ? { ...solving, at } : null);
      setBusy(true);
      try {
        const result = await action();
        setBar({ message: result.message, undo: result.undo, at });
        hideBarLater();
      } catch (err) {
        haptics.warning();
        setBar({ message: mapErrorToUserMessage(err, COPY.clash.failed), undo: null });
        hideBarLater();
      } finally {
        setSolved(null);
        setBusy(false);
      }
    },
    [allGroups, clearTimer, haptics, hideBarLater],
  );

  const onUndo = useCallback(async () => {
    const undo = bar?.undo;
    if (!undo) return;
    clearTimer();
    setBar(null);
    setBusy(true);
    try {
      await undo();
      haptics.success();
    } catch {
      haptics.warning();
      setBar({ message: COPY.clash.failed, undo: null });
      hideBarLater();
    } finally {
      setBusy(false);
    }
  }, [bar, clearTimer, haptics, hideBarLater]);

  if (readOnly || (groups.length === 0 && !bar)) return null;
  // Folded, the card is the first clash that can still be acted on.
  const next = groups.find((g) => g.picks.some((p) => p.endMs > now)) ?? groups[0];
  const shown = open ? groups : next ? [next] : [];
  const inSlot = bar?.at !== undefined;
  // The clash that now follows the solved one; none when the solved one was last.
  const barBefore = bar?.at === undefined ? undefined : open ? groups[bar.at] : next;
  const undoBar = bar ? (
    <Animated.View
      style={styles.undoBar}
      accessibilityLiveRegion="polite"
      entering={reduceMotion ? undefined : FadeIn.duration(durationEffects.med)}
    >
      <Text style={styles.undoText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {bar.message}
      </Text>
      {bar.undo ? (
        <AppPressable
          style={styles.undoButton}
          onPress={onUndo}
          // Keep the bar while Undo has focus (keyboard or switch control); restart the timer on blur.
          onFocus={clearTimer}
          onBlur={() => {
            clearTimer();
            hideBarLater();
          }}
          accessibilityRole="button"
          accessibilityLabel={COPY.clash.undo}
        >
          <Text style={styles.undoButtonText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.clash.undo}
          </Text>
        </AppPressable>
      ) : null}
    </Animated.View>
  ) : null;
  return (
    <View style={styles.clashWrap}>
      {inSlot ? null : undoBar}
      {groups.length > 0 ? (
        <View style={styles.clashHeading}>
          <ClashSwatch color={t.colors.clash.mark} />
          <Text style={styles.clashHeadingText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {clashCount(groups.length)}
          </Text>
        </View>
      ) : null}
      {shown.map((group) => (
        <Fragment key={group.picks.map((p) => p.set.id).join('|')}>
          {group === barBefore ? undoBar : null}
          <ClashCard
            group={group}
            days={days}
            busy={busy}
            solved={group === solved?.group ? solved : null}
            run={run}
            resolver={resolver}
          />
        </Fragment>
      ))}
      {inSlot && !barBefore ? undoBar : null}
      {groups.length > 1 ? (
        <Animated.View layout={reduceMotion ? undefined : slide()}>
          <Button
            label={open ? 'Show fewer' : `Show all ${clashChip(groups.length)}`}
            variant="ghost"
            size="sm"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen(!open)}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

function ClashCard({
  group,
  days,
  busy,
  solved,
  run,
  resolver,
}: {
  group: ConflictGroup;
  days: Day[];
  busy: boolean;
  /** Set while this card is held after its Keep. */
  solved: SolvedClash | null;
  run: RunAction;
  resolver: Resolver;
}) {
  const t = useTokens();
  const styles = useStyles();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const separator = useFestivalDataStore((s) => s.currentFestival?.b2bSeparator);
  const { getStageName } = useFestival();
  const wide = useColumns(280) > 1;

  const latest = group.picks.reduce((a, b) => (b.startMs > a.startMs ? b : a));
  const dayLabel = days.find((d) => d.index === (latest.set.dayIndex ?? 0))?.label;
  const atLabel = formatTime(latest.set.startTime);
  const meta = clashMeta(group);
  const topLine = [dayLabel, atLabel, meta].filter(Boolean).join(' · ');
  const otherCount = group.picks.length - 1;

  // These read the live picks, so a held card keeps the ones from the press and its height.
  const plan = solved ? solved.plan : resolver.splitPlan(group);
  const planned = solved ? solved.planned : resolver.plannedSplit(group);
  const catchOption = solved ? solved.catchOption : resolver.catchOption(group);

  const card = (
    <View style={styles.clashCard}>
      <View style={styles.clashCardHead}>
        <Text style={styles.clashCardTime} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2}>
          {topLine}
        </Text>
        {group.tight ? (
          <View style={styles.tag}>
            <Text style={styles.tagText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {COPY.clash.tight}
            </Text>
          </View>
        ) : null}
        {planned ? (
          <View style={styles.tag}>
            <Text style={styles.tagText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {COPY.clash.splitPlanned}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.clashActList, wide && styles.clashActListWide]}>
        {group.picks.map((pick) => {
          const recommended = pick.set.id === group.recommendedKeepId;
          const name = artistDisplayName(pick.set, separator);
          const start = pick.set.startTime ? formatTime(pick.set.startTime) : 'TBA';
          const timeRange = pick.set.endTime ? `${start} – ${formatTime(pick.set.endTime)}` : start;
          const stage = getStageName(pick.set.stageId) || pick.set.stageName || '';
          const caption = [recommended ? COPY.clash.suggested : '', timeRange, stage].filter(Boolean).join(' · ');
          return (
            // Keep sits beside the details pressable: nested inside it, VoiceOver could not reach Keep.
            <ActRow
              key={pick.set.id}
              lost={solved !== null && solved.keepId !== pick.set.id}
              style={[styles.clashActRow, wide && styles.clashActRowWide]}
            >
              <AppPressable
                style={styles.clashActDetails}
                activeOpacity={0.8}
                onPress={() => router.push(`/set/${pick.set.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Open details for ${name}, ${PRIORITY_SYMBOLS[pick.priority].short}, ${caption}`}
                {...artistOpenActions(pick.set, separator)}
              >
                <Ionicons
                  name={priorityIconName(pick.priority)}
                  size={t.iconSize.xs}
                  color={priorityColor(t, pick.priority)}
                  aria-hidden
                />
                <View style={styles.clashActMain}>
                  <Text
                    style={[styles.clashActName, recommended && styles.clashActNameKeep]}
                    numberOfLines={2}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    <ArtistNameRuns set={pick.set} separator={separator} />
                  </Text>
                  <Text style={styles.clashActWhen} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {caption}
                  </Text>
                </View>
              </AppPressable>
              <ActionButton
                label="Keep"
                a11y={`Keep ${name} and remove the other ${otherCount === 1 ? 'pick' : `${otherCount} picks`}`}
                filled={recommended}
                kept={solved?.keepId === pick.set.id}
                dimmed={busy && !solved}
                disabled={busy}
                onPress={() =>
                  run(() => resolver.keep(group, pick.set.id), { group, keepId: pick.set.id, plan, planned, catchOption })
                }
              />
            </ActRow>
          );
        })}
      </View>
      {planned || plan ? (
        <Text style={styles.planText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {planned ?? plan?.sentence}
        </Text>
      ) : null}
      {catchOption || planned || plan ? (
        <View style={styles.buttonRow}>
          {catchOption ? (
            <ActionButton
              label={COPY.alsoPlays.catchInstead(catchOption.artist, catchOption.to.day)}
              a11y={COPY.alsoPlays.catchInsteadA11y(catchOption.artist, catchOption.to.when)}
              disabled={busy}
              onPress={() => run(() => resolver.catchInstead(group))}
            />
          ) : null}
          {planned ? (
            <ActionButton
              label={COPY.clash.clearPlan}
              a11y={`${COPY.clash.clearPlan}: ${planned}`}
              disabled={busy}
              onPress={() => run(() => resolver.clearSplit(group))}
            />
          ) : plan ? (
            <ActionButton
              label={COPY.clash.split}
              a11y={`Split: ${plan.sentence}`}
              disabled={busy}
              onPress={() => run(() => resolver.split(group))}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(durationEffects.med)}
      exiting={reduceMotion ? undefined : solved ? FadeOut.duration(durationEffects.fast) : undefined}
      layout={reduceMotion ? undefined : slide()}
    >
      {card}
    </Animated.View>
  );
}

/** One act of a clash. It fades back when another act was kept. */
function ActRow({ lost, style, children }: { lost: boolean; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduceMotion = useReduceMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    const to = lost ? 0.4 : 1;
    opacity.set(reduceMotion ? to : withTiming(to, { duration: durationEffects.fast }));
  }, [lost, reduceMotion, opacity]);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[style, fade]}>{children}</Animated.View>;
}

function ActionButton({
  label,
  a11y,
  filled = false,
  kept = false,
  disabled,
  dimmed = disabled,
  onPress,
}: {
  label: string;
  a11y: string;
  filled?: boolean;
  /** This Keep was pressed: it shows a checkmark until its card leaves. */
  kept?: boolean;
  disabled: boolean;
  dimmed?: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      style={[
        styles.actionButton,
        (filled || kept) && styles.actionButtonFilled,
        kept && styles.actionButtonKept,
        dimmed && styles.actionButtonDisabled,
      ]}
      activeOpacity={0.8}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled, selected: kept || undefined }}
    >
      {kept ? (
        <Ionicons
          name="checkmark"
          size={t.iconSize.xs}
          color={inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent)}
        />
      ) : null}
      <Text style={[styles.actionButtonText, (filled || kept) && styles.actionButtonTextFilled]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {kept ? 'Kept' : label}
      </Text>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  clashWrap: {
    marginBottom: t.spacing[2],
    gap: t.spacing[2],
  },
  undoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.secondary,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    paddingLeft: t.spacing[3],
  },
  undoText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flexShrink: 1,
    paddingVertical: t.spacing[2],
  },
  undoButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: t.spacing[3],
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoButtonText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  clashHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  clashHeadingText: {
    ...typeStyle('label'),
    color: t.colors.clash.mark,
  },
  clashCard: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.clash.mark,
    borderLeftWidth: 4,
    backgroundColor: t.colors.bg.card,
    padding: t.spacing[3],
    gap: t.spacing[2],
  },
  clashCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  clashCardTime: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  clashActList: {
    gap: t.spacing[1],
  },
  clashActListWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  clashActRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
  },
  clashActRowWide: {
    width: '48%',
  },
  clashActDetails: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: 44,
  },
  clashActMain: {
    flex: 1,
    flexShrink: 1,
  },
  clashActWhen: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  clashActName: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  clashActNameKeep: {
    ...typeStyle('body', 700),
  },
  tag: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: 1,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.secondary,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
  },
  tagText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  planText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  actionButton: {
    minHeight: 44,
    minWidth: 44,
    maxWidth: '100%',
    paddingHorizontal: t.spacing[3],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.secondary,
  },
  actionButtonFilled: {
    backgroundColor: t.colors.accent.aqua,
  },
  // The checkmark (12) and its gap (4) come out of the padding, so the button does not grow and rewrap the name.
  actionButtonKept: {
    flexDirection: 'row',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[1],
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  actionButtonText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  actionButtonTextFilled: {
    color: inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent),
  },
}));
