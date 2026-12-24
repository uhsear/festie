import { Fragment, memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { View, Text, Pressable, Platform, AccessibilityInfo } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import type { FestivalSet, Priority } from '@festie/shared/types';
import {
  formatSetTimeRange,
  spokenSetTimeRange,
  artistDisplayName,
  artistSubtitle,
  PRIORITY_RANK,
  buildOverlapBreakdown,
  clusterLabel,
  isAfterMidnight,
  primarySpotifyArtist,
  reminderLeadLabel,
  reminderLeadA11y,
} from '@festie/shared/utils';
import { useCrewStore, useFestivalDataStore, useFestivalStore } from '@festie/shared/stores';
import { useFestivalReadOnly, usePickSync, useSetMove } from '@festie/shared/hooks';
import { duration, easing, spring } from '@festie/shared/tokens';
import { makeStyles, typeStyle, useTokens, typeScaleCap, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useSetStatus } from '../hooks/useSetStatus';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { PickPressable, usePickPop, useRepeatPress } from '../hooks/usePickPop';
import AppPressable from './AppPressable';
import { ClashSwatch } from './ClashHatch';
import { priorityColor } from '../lib/priorityColor';
import { ARCHIVE_COPY, COPY } from '@festie/shared/constants';
import { PRIORITY_BUTTONS } from '../lib/prioritySymbol';
import PriorityIcon from './PriorityIcon';

import Avatar from './Avatar';
import LiveBadge from './LiveBadge';
import { artistOpenActions } from './ArtistName';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/** Width of the stage-colour rail on the card's left edge. */
const RAIL_WIDTH = 6;

/** A single crew member's pick, used to render the "who's going" avatars. */
interface FriendProfile {
  profileId?: string;
  name?: string;
  avatarUrl?: string | null;
  priority: Priority;
  color?: string;
  initials?: string;
}

interface SetCardMobileProps {
  /** The set to render. */
  set: FestivalSet;
  /** Stage label shown in the colored pill. */
  stageName: string;
  /** Stage accent color (hex/hsl); drives the left rail, drawn only with a stage name. */
  stageColor?: string;
  /** Current user's pick for this set, or null/undefined if not picked. */
  myPick: Priority | null | undefined;
  /**
   * Called when a priority button is tapped. Receives the new priority, or
   * null when the user taps the already-active priority (toggle off). Parent
   * owns persistence (e.g. via usePicks().savePick).
   */
  onPickChange: (priority: Priority | null) => void;
  /** Called when the card body is tapped (open detail). */
  onPress: () => void;
  /** When true, shows the conflict warning indicator. */
  hasConflict?: boolean;
  /** Names the clashing set and the overlap; replaces the generic conflict badge text. */
  clashLabel?: string;
  /** When true, shows a small "has note" indicator next to the time. */
  hasNote?: boolean;
  /** Lead time in minutes of this set's reminder; shows a bell with the lead. */
  reminderMinutes?: number;
  /**
   * Crew members (other than the current user) who have this set picked.
   * Renders an overlapping avatar cluster + "+N" overflow in the footer,
   * mirroring the web SetCard. Optional — omit to hide the cluster entirely.
   */
  friendProfiles?: FriendProfile[];
  /** Festival's B2B separator ("x", "&"); defaults to the shared default. */
  b2bSeparator?: string;
  /** Opens the set with the player open. Shown only for sets with a Spotify artist link. */
  onListen?: () => void;
  /** An act with no set yet: the name and the pick share one row, with no "Time TBA" line. */
  unscheduled?: boolean;
}


// PRIORITY_RANK and buildOverlapBreakdown are imported from
// @festie/shared/utils (crewNudges) so web and mobile share one source of
// truth: must=0, want-to-see=1, maybe=2 — lower rank sorts earlier (must
// first) — and one "N must, M want" phrasing.

type PriorityOption = (typeof PRIORITY_BUTTONS)[number];

interface PriorityButtonProps {
  option: PriorityOption;
  active: boolean;
  /** Spoken while the pick saves. The clock shows only for a queued one, so an online save swaps no icon. */
  pending?: 'saving' | 'queued' | null;
  /** Set while this button is the control's resting pill: a press opens the trio instead of picking. */
  restingLabel?: string;
  isRepeat: (priority: Priority) => boolean;
  onPress: (priority: Priority | null) => void;
}

function PriorityButton({ option, active, pending = null, restingLabel, isRepeat, onPress }: PriorityButtonProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const { accent, outline, play, style, press } = usePickPop(option.value, active);
  const resting = restingLabel !== undefined;
  const clock = active && pending === 'queued' ? 'time-outline' : null;
  const markInk = active && !outline ? t.colors.text.onLightAccent : accent;

  const handlePress = () => {
    if (isRepeat(option.value)) return;
    haptics.select();
    if (!resting) play(!active);
    onPress(active ? null : option.value);
  };

  return (
    <PickPressable
      {...press}
      style={[styles.priorityButton, style]}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityState={resting ? { expanded: false } : { selected: active }}
      accessibilityLabel={
        restingLabel ??
        (active && pending
          ? `${option.label}, ${pending === 'queued' ? 'waiting to sync' : 'saving'}`
          : option.label)
      }
    >
      {/* DC25: 15 is off-grid; snap to iconSize.sm (16). */}
      {clock ? (
        <Ionicons name={clock} size={t.iconSize.sm} color={markInk} />
      ) : (
        <PriorityIcon priority={option.value} size={t.iconSize.sm} color={markInk} filled={active} />
      )}
      <Text
        style={[
          styles.priorityLabel,
          { color: active ? (outline ? t.colors.text.primary : t.colors.text.onLightAccent) : t.colors.text.secondary },
        ]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {option.short + '\u00A0'}
      </Text>
    </PickPressable>
  );
}

interface PickControlProps {
  artistName: string;
  myPick: Priority | null | undefined;
  pending: 'saving' | 'queued' | null;
  onPick: (priority: Priority | null) => void;
  /** False where the open trio wraps to its own line: the options then only fade. */
  slides?: boolean;
  /** The first tap on this control, so the parent can let what sits beside it slide too. */
  onFirstOpen?: () => void;
  /** The trio opened or closed, so the parent can give it room. */
  onExpandedChange?: (expanded: boolean) => void;
}

/**
 * One compact pick control. At rest it shows the chosen state with icon and label (or "Pick").
 * One tap expands the Must, Want and Maybe trio in place, and the next tap picks and collapses it:
 * each option is one node, so the tapped button itself becomes the resting pill.
 */
export function PickControl({ artistName, myPick, pending, onPick, slides = true, onFirstOpen, onExpandedChange }: PickControlProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const isRepeat = useRepeatPress();
  // Archived festivals are read-only: without a pick there is nothing to show.
  const readOnly = useFestivalReadOnly();
  const [expanded, setExpanded] = useState(false);
  // Until the first tap the control is one plain pill, so a list row costs no animated nodes.
  const [touched, setTouched] = useState(false);
  const chosen = PRIORITY_BUTTONS.find((option) => option.value === myPick);

  if (readOnly && !chosen) return null;

  const open = () => {
    onExpandedChange?.(true);
    if (touched) {
      setExpanded(true);
      return;
    }
    setTouched(true);
    onFirstOpen?.();
    // One frame later: the pill must be on screen as an animated node first, or it jumps to its place.
    requestAnimationFrame(() => setExpanded(true));
  };

  const outline = chosen?.value === 'must';
  const ink = chosen ? (outline ? t.colors.text.primary : t.colors.text.onLightAccent) : t.colors.text.secondary;
  const pillStyle = [
    styles.priorityButton,
    chosen && {
      backgroundColor: outline ? t.colors.overlay[3] : priorityColor(t, chosen.value),
      borderColor: priorityColor(t, chosen.value),
    },
  ];
  const label = chosen
    ? `${chosen.label}${pending ? (pending === 'queued' ? ', waiting to sync' : ', saving') : ''}, ${artistName}`
    : `Pick ${artistName}`;
  const clock = chosen && pending === 'queued' ? 'time-outline' : null;
  const markInk = outline ? priorityColor(t, 'must') : ink;
  const content = (
    <>
      {clock ? (
        <Ionicons name={clock} size={t.iconSize.sm} color={markInk} />
      ) : (
        <PriorityIcon priority={chosen?.value ?? 'must'} size={t.iconSize.sm} color={markInk} filled={!!chosen} />
      )}
      <Text style={[styles.priorityLabel, { color: ink }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {(chosen ? chosen.short : 'Pick') + ' '}
      </Text>
    </>
  );

  // Read-only with a pick: the pick is shown, not offered.
  if (readOnly) {
    return (
      <View style={pillStyle} accessible accessibilityRole="text" accessibilityLabel={label} accessibilityHint={ARCHIVE_COPY.readOnly}>
        {content}
      </View>
    );
  }

  const restingLabel = chosen ? `${label}. Change priority` : label;
  const pill = (
    <AppPressable
      style={pillStyle}
      onPress={() => {
        if (chosen && isRepeat(chosen.value)) return;
        haptics.select();
        open();
      }}
      accessibilityRole="button"
      accessibilityState={{ expanded: false }}
      accessibilityLabel={restingLabel}
    >
      {content}
    </AppPressable>
  );
  if (!touched) return pill;

  return (
    <PickOptions pill={pill} chosen={chosen} expanded={expanded} slides={slides}>
      {(option) => (
        <PriorityButton
          option={option}
          active={myPick === option.value}
          pending={pending}
          restingLabel={expanded ? undefined : restingLabel}
          isRepeat={isRepeat}
          onPress={(priority) => {
            if (!expanded) {
              open();
              return;
            }
            setExpanded(false);
            onExpandedChange?.(false);
            onPick(priority);
          }}
        />
      )}
    </PickOptions>
  );
}

interface PickOptionsProps {
  /** The plain "Pick" pill, shown while nothing is chosen and the trio is closed. */
  pill: ReactNode;
  chosen: PriorityOption | undefined;
  expanded: boolean;
  slides: boolean;
  children: (option: PriorityOption) => ReactNode;
}

/** The touched pick control: options fade in and out, and the one that stays slides to its new place. */
function PickOptions({ pill, chosen, expanded, slides, children }: PickOptionsProps) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const options = expanded ? PRIORITY_BUTTONS : chosen ? [chosen] : [];
  return (
    // skipEntering: the pill that was already there must not fade in. skipExiting: a row that leaves the list goes at once.
    <LayoutAnimationConfig skipEntering skipExiting>
      <View style={styles.priorityGroup}>
        {expanded || chosen ? null : (
          <Animated.View
            style={styles.prioritySlot}
            entering={reduceMotion ? undefined : FadeIn.duration(duration.fast)}
            exiting={reduceMotion ? undefined : FadeOut.duration(duration.fast)}
          >
            {pill}
          </Animated.View>
        )}
        {options.map((option) => (
          <Animated.View
            key={option.value}
            style={styles.prioritySlot}
            entering={reduceMotion ? undefined : FadeIn.duration(duration.fast)}
            exiting={reduceMotion ? undefined : FadeOut.duration(duration.fast)}
            layout={reduceMotion ? undefined : slides ? touchSlide() : undefined}
          >
            {children(option)}
          </Animated.View>
        ))}
      </View>
    </LayoutAnimationConfig>
  );
}

/** Holds what sits beside the pick control, so it slides with the options instead of jumping. */
function SlideBeside({ children }: { children: ReactNode }) {
  const reduceMotion = useReduceMotion();
  return <Animated.View layout={reduceMotion ? undefined : touchSlide()}>{children}</Animated.View>;
}

/** spring.touch as a layout transition. */
const touchSlide = () =>
  LinearTransition.springify().mass(spring.touch.mass).stiffness(spring.touch.stiffness).damping(spring.touch.damping);

/**
 * The festival set card for mobile — a presentational mirror of the web
 * SetCard. Shows artist/b2b name + subtitle, a stage-colored pill, the start–end
 * time, a conflict indicator, and a 3-level priority picker. All data and
 * callbacks come from the parent; this component holds no state.
 */
let lastFailedAnnounceAt = 0;
const FAILED_ANNOUNCE_WINDOW_MS = 3000;

function SetCardMobileImpl({
  set,
  stageName,
  stageColor,
  myPick,
  onPickChange,
  onPress,
  hasConflict = false,
  clashLabel,
  hasNote = false,
  reminderMinutes,
  friendProfiles,
  b2bSeparator,
  onListen,
  unscheduled = false,
}: SetCardMobileProps) {
  const t = useTokens();
  const styles = useStyles();
  const setStatus = useSetStatus(set);
  const move = useSetMove(set);
  const { sync, retry } = usePickSync(set.id);
  const haptics = useHaptics();
  const readOnly = useFestivalReadOnly();
  const [retrying, setRetrying] = useState(false);
  const [pickTouched, setPickTouched] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  // retryPick never rejects: a second failure shows as the entry being `failed` again.
  const handleRetry = useCallback(async () => {
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
    }
    if (useFestivalDataStore.getState().pickSync[set.id]?.state === 'failed') {
      haptics.warning();
      AccessibilityInfo.announceForAccessibility('Still not saved');
    }
  }, [retry, haptics, set.id]);
  const pickPending = sync?.state === 'saving' || sync?.state === 'queued' ? sync.state : null;

  const days = useFestivalDataStore((s) => s.days);

  const artistName = artistDisplayName(set, b2bSeparator);
  // iOS ignores accessibilityLiveRegion, so say a failed pick out loud. One announcement per window,
  // so a list that fails many picks at once does not queue dozens.
  const failed = sync?.state === 'failed';
  useEffect(() => {
    if (!failed || Platform.OS !== 'ios') return;
    const now = Date.now();
    if (now - lastFailedAnnounceAt < FAILED_ANNOUNCE_WINDOW_MS) return;
    lastFailedAnnounceAt = now;
    AccessibilityInfo.announceForAccessibility(`Pick not saved for ${artistName}.`);
  }, [failed, artistName]);
  const subtitle = artistSubtitle(set, b2bSeparator);
  const timeLabel = formatSetTimeRange(set) || COPY.tba.time;
  const spokenTime = spokenSetTimeRange(set) || COPY.tba.time;
  const lateNight = isAfterMidnight(set, days);

  // R19: live state drives the green border AND the green "now" progress bar.
  const isLive = setStatus.status === 'live';
  // Spell out how far through a live set we are so the body's accessible name
  // carries the same "now" context the visual progress bar does for sighted users.
  const livePct = isLive ? Math.round(setStatus.progress * 100) : 0;
  const reminderA11y = reminderMinutes != null ? `Reminder ${reminderLeadA11y(reminderMinutes)} before` : null;
  const a11yName = subtitle ? `${artistName}, with ${subtitle}` : artistName;
  const a11yWhere = stageName ? `${a11yName}, ${stageName}` : a11yName;
  // The list says once, above the acts with no set, that stage and time are not out.
  const a11yWhen = unscheduled && !stageName ? a11yWhere : `${a11yWhere}, ${spokenTime}`;
  const a11yBase = isLive ? `${a11yWhen}, live, ${livePct}% through` : a11yWhen;
  const a11yBody =
    (hasConflict ? `${a11yBase}, ${clashLabel ?? 'clash'}` : a11yBase) +
    (reminderA11y ? `, ${reminderA11y.toLowerCase()}` : '') +
    (move ? `, ${move.a11y}` : '');

  // Ended sets dim only while the festival is on, mirroring web SetCard.
  const dimmed = setStatus.status === 'past' && setStatus.festivalLive;
  const canListen = !!onListen && primarySpotifyArtist(set) !== null;
  const showPick = !readOnly || !!myPick;
  const hasFriends = !!friendProfiles && friendProfiles.length > 0;
  // With no pick control, Listen and the crew sit beside the name instead of on a row of their own.
  // That narrows the name, so it gets no line limit there: the card grows instead of cutting it.
  const oneRow = !showPick && (canListen || hasFriends);

  const showMeta =
    ['live', 'soon', 'upcoming'].includes(setStatus.status) ||
    dimmed || hasNote || reminderMinutes != null || !!move || hasConflict;

  const handlePick = useCallback((priority: Priority | null) => onPickChange(priority), [onPickChange]);
  // The open trio pushes Listen aside; beside an act with no set the trio wraps to its own line instead.
  const ListenSlot = pickTouched && !unscheduled ? SlideBeside : Fragment;

  // The name is plain text, so the whole body opens the set; a screen reader gets the artist as an action.
  // The tappable card body and the priority footer are SIBLINGS inside a plain
  // <View> card — never parent/child touchables. On react-native-web a nested
  // AppPressable renders button-in-button (invalid DOM) and the parent
  // onPress also fires when a priority button is tapped. Keeping them siblings
  // means: (a) valid DOM on web, (b) the body opens detail, (c) the priority
  // buttons stay independently tappable and don't bubble to onPress.
  // R19: Apply live state styling when set status is 'live'.
  return (
    <View style={[styles.card, stageName ? styles.cardRail : null, isLive && styles.cardLive, (unscheduled || oneRow) && styles.cardUnscheduled]}>
      {/* The stage colour is a decorative rail; the stage name below stays in primary text. */}
      {stageName ? (
        <View style={[styles.rail, { backgroundColor: dimmed ? t.colors.overlay[3] : stageColor }]} pointerEvents="none" />
      ) : null}

      <AppPressable
        style={[styles.body, unscheduled || oneRow ? styles.bodyUnscheduled : null]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={a11yBody}
        testID={`set-card-${set.id}`}
        {...artistOpenActions(set, b2bSeparator)}
      >
        {unscheduled && !stageName ? null : (
        <View style={styles.timeRow}>
          {unscheduled ? null : (
            <Text style={[styles.time, dimmed && styles.dimmedText]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{timeLabel + '\u00A0'}</Text>
          )}
          {stageName ? (
            <Text style={[styles.stageText, dimmed && styles.dimmedText]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {stageName}
            </Text>
          ) : null}
          {lateNight ? (
            <Text style={styles.reminderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {COPY.scheduleLabels.lateNight}
            </Text>
          ) : null}
        </View>
        )}
        <Text
          style={[styles.artist, dimmed && styles.dimmedText]}
          numberOfLines={oneRow || (set.artists?.length ?? 0) > 1 ? undefined : 2}
          maxFontSizeMultiplier={typeScaleCap('title')}
        >
          {artistName}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={oneRow ? undefined : 2}>
            {subtitle}
          </Text>
        ) : null}

        {showMeta ? (
        // The body's label already says this, and a child with its own label would be a second TalkBack stop.
        <View style={styles.metaRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {setStatus.status !== 'past' || dimmed ? <LiveBadge status={setStatus.status} label={setStatus.label} /> : null}
          {hasNote ? (
            <Ionicons
              name="document-text-outline"
              size={t.iconSize.xs} // DC25: 13 is off-grid; snap to iconSize.xs (12).
              color={t.colors.text.muted}
              accessibilityLabel="Has note"
            />
          ) : null}
          {reminderMinutes != null ? (
            <View style={styles.reminderMark} accessible accessibilityLabel={reminderA11y ?? undefined}>
              <Ionicons name="notifications-outline" size={t.iconSize.xs} color={t.colors.text.muted} />
              <Text style={styles.reminderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {reminderLeadLabel(reminderMinutes)}
              </Text>
            </View>
          ) : null}
          {move ? (
            <View style={styles.movedMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Ionicons name="swap-horizontal" size={t.iconSize.xs} color={t.colors.text.muted} />
              <Text style={styles.reminderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {move.chip}
              </Text>
            </View>
          ) : null}
          {hasConflict ? (
            <View style={styles.conflictBadge}>
              <ClashSwatch color={t.colors.clash.mark} size={t.iconSize.xs} />
              <Text style={styles.conflictText} numberOfLines={1}>
                {clashLabel ?? COPY.clash.badge}
              </Text>
            </View>
          ) : null}
        </View>
        ) : null}
      </AppPressable>

      {showPick || canListen || hasFriends ? (
        <View style={[styles.footer, (unscheduled || oneRow) && styles.footerUnscheduled]}>
          <PickControl artistName={artistName} myPick={myPick} pending={pickPending} onPick={handlePick} slides={!unscheduled} onFirstOpen={() => setPickTouched(true)} onExpandedChange={setPickOpen} />

          {canListen ? (
            <ListenSlot>
              <AppPressable
                style={styles.listenButton}
                onPress={onListen}
                accessibilityRole="button"
                accessibilityLabel={`Listen to ${artistName}`}
              >
                <Ionicons name="play" size={t.iconSize.sm} color={t.colors.text.secondary} />
              </AppPressable>
            </ListenSlot>
          ) : null}

          {hasFriends ? <CrewCluster friendProfiles={friendProfiles!} showIcon={!pickOpen} /> : null}
        </View>
      ) : null}

      {sync?.state === 'failed' || retrying ? (
        <View style={styles.failedRow} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={t.iconSize.sm} color={retrying ? t.colors.accent.amber : t.colors.text.danger} />
          <Text style={[styles.failedText, retrying && styles.retryingInk]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {retrying ? 'Saving…' : 'Pick not saved.'}
          </Text>
          <Pressable
            style={styles.retryButton}
            onPress={handleRetry}
            disabled={retrying}
            android_ripple={{ color: t.colors.overlay[4] }}
            hitSlop={{ top: 8, bottom: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`${RETRY_LABEL}: save your pick for ${artistName}`}
          >
            <Text style={[styles.retryText, retrying && styles.retryingInk]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {RETRY_LABEL}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Live "now" progress — a thin green fill that tracks how far through the
          currently-playing set we are (setStatus.progress, 60s tick). Mirrors a
          media scrubber so the card reads as "happening right now" at a glance,
          beyond the static green border. Only mounts while the set is live. */}
      {isLive ? <LiveProgressBar progress={setStatus.progress} /> : null}
    </View>
  );
}

/**
 * Thin live-progress bar for a currently-playing set. The fill scales (scaleX from the left edge, no relayout)  to
 * the new fraction on each status tick (Reduce Motion jumps instantly).
 */
function LiveProgressBar({ progress }: { progress: number }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  // Floor the visible fill so a set that just started still reads as a sliver
  // rather than an empty track; cap at 1.
  const pct = Math.max(0.02, Math.min(1, progress));
  const w = useSharedValue(pct);

  useEffect(() => {
    w.value = reduceMotion
      ? pct
      : withTiming(pct, { duration: duration.slow, easing: Easing.bezier(...easing.standard.bezier) });
  }, [pct, reduceMotion, w]);

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: w.value }] }));

  return (
    <View
      style={styles.progressTrack}
      accessible={false}
      // The body's accessible name already announces "N% through"; hide the bar
      // from the a11y tree so it isn't read as a second, redundant element.
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[styles.progressFill, fillStyle]} />
    </View>
  );
}

/**
 * Re-render only when the displayed data changes. onPickChange/onPress identity
 * is intentionally ignored: they're inline closures in the list renderer, but
 * their behavior is stable (the row's set.id + the parent's useCallback'd
 * handler), so churn in their identity carries no new information. This keeps a
 * single pick/keystroke from re-rendering every visible card.
 */
function areEqual(prev: SetCardMobileProps, next: SetCardMobileProps): boolean {
  if (
    prev.set !== next.set ||
    prev.stageName !== next.stageName ||
    prev.stageColor !== next.stageColor ||
    prev.myPick !== next.myPick ||
    prev.hasConflict !== next.hasConflict ||
    prev.clashLabel !== next.clashLabel ||
    prev.hasNote !== next.hasNote ||
    prev.b2bSeparator !== next.b2bSeparator ||
    !!prev.onListen !== !!next.onListen ||
    prev.unscheduled !== next.unscheduled ||
    prev.reminderMinutes !== next.reminderMinutes
  ) {
    return false;
  }
  const a = prev.friendProfiles ?? [];
  const b = next.friendProfiles ?? [];
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const p = a[i]!;
    const n = b[i]!;
    // The cached roster has no photos, so avatarUrl can arrive after the first render.
    if (p.profileId !== n.profileId || p.priority !== n.priority || p.avatarUrl !== n.avatarUrl) return false;
  }
  return true;
}

const SetCardMobile = memo(SetCardMobileImpl, areEqual);
SetCardMobile.displayName = 'SetCardMobile';
export default SetCardMobile;

interface CrewClusterProps {
  friendProfiles: FriendProfile[];
  /** False while the Must, Want and Maybe pills are open: they need the row's width. */
  showIcon: boolean;
}

/**
 * Overlapping avatar cluster for the crew who picked this set: the crew icon
 * that Timeline and Grid use, up to 3 ringed avatars stacked with negative margin,
 * then a "+N" overflow badge. When no crew identity data is available, falls
 * back to a bare "N picked" count pill.
 */
function CrewCluster({ friendProfiles, showIcon }: CrewClusterProps) {
  const t = useTokens();
  const styles = useStyles();
  // Only a friend with no profile name needs the crew member's name, joined by userId. One string (a
  // userId never holds '|'), so a crew mate's pick on another set does not re-render the cluster.
  const namelessUserIds = useFestivalStore((s) =>
    friendProfiles.map((f) => (f.name == null && s.allProfiles.find((p) => p.id === f.profileId)?.userId) || '').join('|'),
  );
  const crewMembers = useCrewStore((s) => s.crewMembers);

  // Fill in the names + group by priority (must > want > maybe).
  const grouped = useMemo(() => {
    const userIds = namelessUserIds.split('|');
    return friendProfiles
      .map((f, i) => ({
        ...f,
        name: f.name ?? crewMembers.find((m) => m.userId === userIds[i])?.name,
      }))
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  }, [friendProfiles, namelessUserIds, crewMembers]);

  const visible = grouped.slice(0, 3);
  const overflow = grouped.length - visible.length;
  const hasAvatarData = grouped.some((f) => f.name || f.initials || f.avatarUrl);
  const count = grouped.length;
  const countLabel = `${count} picked`;
  const breakdown = buildOverlapBreakdown(grouped);
  const a11yLabel = clusterLabel('this', count, breakdown);

  if (!hasAvatarData) {
    return (
      <View style={styles.crewCluster} accessible accessibilityRole="text" accessibilityLabel={a11yLabel}>
        <Text style={styles.countPill} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {countLabel}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.crewCluster} accessible accessibilityRole="image" accessibilityLabel={a11yLabel}>
      {showIcon ? <Ionicons name="people" size={t.iconSize.xs} color={t.colors.accent.aqua} style={styles.crewIcon} /> : null}
      {visible.map((f, i) => (
        <View key={f.profileId ?? `${f.name ?? 'crew'}-${i}`} style={i > 0 ? styles.avatarOverlap : undefined}>
          <Avatar name={f.name || f.initials || 'Crew'} image={f.avatarUrl} size="xs" borderColor={t.colors.bg.card} />
        </View>
      ))}
      {overflow > 0 ? (
        <View style={[styles.overflowBadge, styles.avatarOverlap]}>
          <Text style={styles.overflowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            +{overflow}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    // R2 hairline: neutral white 0.08 separator (was border.default 0.06).
    borderColor: t.colors.glass.border,
    padding: t.spacing[4],
    gap: t.spacing[1],
    overflow: 'hidden',
  },
  // Room for the 6px stage rail on the left edge.
  cardRail: {
    paddingLeft: t.spacing[4] + RAIL_WIDTH,
  },
  rail: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: RAIL_WIDTH,
  },
  timeRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: t.spacing[2],
  },
  // R19: Live state — static 1.5px green border. Mobile: static border
  // (no conic-gradient in RN without deps).
  cardLive: {
    borderWidth: 1.5,
    borderColor: t.colors.live.fill,
  },
  // Live progress scrubber: a recessed track with a green fill, full content
  // width, docked under the footer. radii.pill keeps both ends rounded.
  progressTrack: {
    width: '100%',
    height: 3,
    marginTop: t.spacing[3],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[3],
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    width: '100%',
    transformOrigin: 'left',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.live.fill,
  },
  body: {
    alignSelf: 'stretch',
    gap: t.spacing[1],
  },
  // An act with no set yet, or a card with no pick control (oneRow). The name starts from half the row: one
  // pill, or Listen and the crew, fits beside it. The open Must, Want and Maybe pills wrap to their own line.
  cardUnscheduled: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingVertical: t.spacing[3],
  },
  bodyUnscheduled: {
    alignSelf: 'auto',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '50%',
    minHeight: 44,
    justifyContent: 'center',
  },
  footerUnscheduled: {
    marginTop: 0,
    flexShrink: 1,
  },
  stageText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  artist: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    alignSelf: 'stretch',
  },
  subtitle: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
    marginBottom: t.spacing[2],
  },
  time: {
    ...typeStyle('label', 600, { tabular: true }),
    color: t.colors.text.secondary,
  },
  reminderMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  movedMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  reminderText: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  conflictBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    flexShrink: 1,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.clash.tint,
  },
  conflictText: {
    ...typeStyle('caption'),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  priorityGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    flexShrink: 1,
  },
  prioritySlot: {
    minWidth: 44,
    flexShrink: 1,
  },
  dimmedText: {
    color: t.colors.text.secondary,
  },
  listenButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.overlay[3],
  },
  crewCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 'auto',
  },
  crewIcon: {
    marginRight: t.spacing[1],
  },
  avatarOverlap: {
    marginLeft: -8,
  },
  overflowBadge: {
    width: 24,
    height: 24,
    // Circular badge: radii.pill (999) keeps it a circle at any size (F48).
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.bg.card,
    backgroundColor: t.colors.ring.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowText: {
    // micro role is weight 600; typeStyle('micro', 700) selects SpaceGrotesk_700Bold (F4).
    ...typeStyle('micro', 700),
    color: t.colors.accent.aqua,
  },
  countPill: {
    ...typeStyle('micro', 700),
    color: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  priorityButton: {
    // WCAG 2.5.5 / 2.5.8 minimum 44px touch target — three adjacent,
    // frequently-tapped controls; matches the dayChip/filterChip 44pt floor.
    // Now icon + short label, so width is content-driven (with a 44px floor).
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: t.spacing[2],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[3],
    borderWidth: 1,
    borderColor: t.colors.border.light,
    flexShrink: 1,
  },
  failedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  failedText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    flexShrink: 1,
  },
  retryButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[2],
  },
  retryText: {
    ...typeStyle('label', 700),
    color: t.colors.text.danger,
  },
  retryingInk: {
    color: t.colors.accent.amber,
  },
  priorityLabel: {
    // F4: typeStyle('micro', 700) selects SpaceGrotesk_700Bold instead of the
    // inert raw fontWeight override.
    ...typeStyle('caption', 700),
    // Android/Fabric under-measures uppercase, letter-spaced text and the pill's
    // rounded bounds clip the trailing glyph ("MUS", "MAYB") — a trailing pad
    // alone did NOT clear it. The micro role's caps tracking (0.08em) is the
    // aggravator: the tracking-0 label-role chips never clipped. Zero the
    // tracking here and keep a trailing pad as density-flakiness slack.
    letterSpacing: 0,
    paddingRight: t.spacing[2],
  },
}));
