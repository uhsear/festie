import { useEffect, useRef } from 'react';
import { View, Text } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { duration as motionDuration, staggerDelay } from '@festie/shared/tokens';
import type { CrewMember, CrewPoll, Priority } from '@festie/shared/types';
import {
  decisionSetId,
  fmtZonedClock,
  isPollClosed,
  pollDecision,
  pollNonVoterIds,
  pollPercent,
  tallyPoll,
  voterNamesLine,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import AppPressable from './AppPressable';
import Button from './Button';
import CrewSyncMarker from './CrewSyncMarker';

interface CrewPollCardProps {
  poll: CrewPoll;
  currentUserId: string;
  canEnd: boolean;
  members: CrewMember[];
  timeZone?: string;
  picks?: Record<string, Priority>;
  voting: boolean;
  /** Archived festival: options show as results and nothing can be voted on. */
  readOnly?: boolean;
  onVote: (optionIndex: number) => void;
  onEnd: () => void;
  onNudge: () => void;
  /** Omitted when the crew's festival is not the current one, which hides the button. */
  onAddToPicks?: (setId: string) => void;
}

/**
 * R26: Animated result bar — scaleX (left origin) via Reanimated withTiming (slow duration).
 * Instant when reduce-motion is on. Only the fill bar is animated; option row
 * border / gestures are untouched.
 */
function PollBarFill({
  pct,
  isMine,
  isWinning,
  reduceMotion,
  barStyle,
  winningStyle,
}: {
  pct: number;
  isMine: boolean;
  isWinning: boolean;
  reduceMotion: boolean;
  barStyle: object;
  winningStyle: object;
}) {
  const t = useTokens();
  const widthPct = useSharedValue(pct);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      // Snap to initial value without animation on mount.
      isFirstRender.current = false;
      widthPct.value = pct;
      return;
    }
    widthPct.value = reduceMotion ? pct : withTiming(pct, { duration: motionDuration.slow });
    // widthPct is a useSharedValue (stable ref); listed to satisfy exhaustive-deps
    // without changing when the effect re-runs (only pct / reduceMotion drive it).
  }, [pct, reduceMotion, widthPct]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: widthPct.value / 100 }],
  }));

  return (
    <Animated.View
      style={[barStyle, isWinning && winningStyle, isMine && { backgroundColor: t.colors.aquaAlpha[30] }, animStyle]}
    />
  );
}

/** One poll: live bars, voter names, decision, end and reminder actions. */
export default function CrewPollCard({
  poll,
  currentUserId,
  canEnd,
  members,
  timeZone,
  picks,
  voting,
  readOnly = false,
  onVote,
  onEnd,
  onNudge,
  onAddToPicks,
}: CrewPollCardProps) {
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();

  const tally = tallyPoll(poll, currentUserId);
  const isClosed = isPollClosed(poll);
  const decision = pollDecision(poll, tally);
  const winningSetId = isClosed ? decisionSetId(poll, decision) : null;
  const endMs = Date.parse((isClosed ? (poll.closed_at ?? poll.closes_at) : poll.closes_at) ?? '');
  const endLine = Number.isNaN(endMs) ? null : `${isClosed ? 'Ended' : 'Ends'} ${fmtZonedClock(endMs, timeZone)}`;
  const subLine = [poll.multi_answer ? 'Pick any' : null, endLine].filter(Boolean).join(' · ');

  const memberIds = members.map((m) => m.userId);
  const waitingOn = pollNonVoterIds(poll, memberIds).filter((id) => id !== currentUserId).length;
  const canRemind = canEnd && !isClosed && !poll._optimistic && waitingOn > 0 && !poll.nudged_at;
  const reminded = canEnd && !isClosed && !!poll.nudged_at;
  const topCount = Math.max(0, ...tally.counts);

  // DC8: polls fade/reflow in and out as they're created/closed; gated
  // on Reduce Motion (a plain View = instant).
  const PollContainer = reduceMotion ? View : Animated.View;
  const motionProps = reduceMotion
    ? {}
    : {
        entering: FadeIn.duration(motionDuration.med),
        exiting: FadeOut.duration(motionDuration.fast),
        layout: LinearTransition.duration(motionDuration.med),
      };

  return (
    <PollContainer style={styles.pollCard} {...motionProps}>
      <View style={styles.pollHeader}>
        <Text style={styles.pollQuestion} accessibilityRole="header">
          {poll.question}
        </Text>
        <Text style={styles.pollVotes}>{tally.voterCount} voted</Text>
      </View>
      {subLine ? <Text style={styles.pollMeta}>{subLine}</Text> : null}
      <CrewSyncMarker item={poll} />
      {/* The outcome of a closed poll comes before the options, so the answer is read first. */}
      {isClosed && decision.kind !== 'none' ? (
        <View style={styles.decisionRow}>
          <Ionicons name="checkmark-circle" size={t.iconSize.compact} color={t.colors.accent.aqua} />
          <Text style={styles.decisionText}>{decision.text}</Text>
        </View>
      ) : null}
      {isClosed && decision.kind === 'none' ? <Text style={styles.pollMeta}>{decision.text}</Text> : null}
      {poll.options.map((text, i) => {
        const votes = tally.counts[i] ?? 0;
        const pct = pollPercent(votes, tally.voterCount);
        const isMine = tally.myIndexes.includes(i);
        const isWinning = votes === topCount && votes > 0;
        const voterLine = voterNamesLine(tally.voters[i] ?? [], members);
        const tail = voterLine ? `, ${voterLine}` : '';
        // R22: stagger poll options on initial reveal; shared stagger step and cap.
        const optionEntering = reduceMotion ? undefined : FadeInDown.delay(staggerDelay(i)).duration(motionDuration.med);
        const optionStyle = [styles.optionButton, isWinning && styles.optionButtonWinning, isMine && styles.optionButtonMine];
        const optionLabel = `${isClosed ? '' : 'Vote for '}${text}, ${pct} percent${tail}${isMine ? ', your vote' : ''}${isWinning ? ', leading' : ''}${isClosed ? ' (poll ended)' : ''}`;
        const optionBody = (
          <>
            {/* R26: animated width bar */}
            <PollBarFill
              pct={pct}
              isMine={isMine}
              isWinning={isWinning}
              reduceMotion={reduceMotion}
              barStyle={styles.optionFill}
              winningStyle={styles.optionFillWinning}
            />
            <View style={styles.optionContent}>
              <View style={styles.optionLabelCol}>
                <View style={styles.optionTextRow}>
                  {/* DC25: 15 is off-grid; snap to iconSize.sm (16). */}
                  {isMine ? <Ionicons name="checkmark-circle" size={t.iconSize.sm} color={t.colors.accent.aqua} /> : null}
                  <Text style={styles.optionText}>
                    {text}
                  </Text>
                </View>
                {voterLine ? (
                  <Text style={styles.voterLine}>
                    {voterLine}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.optionPct}>{pct}%</Text>
            </View>
          </>
        );
        return (
          <Animated.View key={`${poll.id}-${i}`} entering={optionEntering}>
            {/* Ended polls show results as plain text: a disabled button is not focusable or readable in order. */}
            {isClosed || readOnly ? (
              <View style={optionStyle} accessible accessibilityLabel={optionLabel}>
                {optionBody}
              </View>
            ) : (
              <AppPressable
                style={[optionStyle, voting && styles.optionPending]}
                onPress={() => onVote(i)}
                disabled={voting}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: isMine }}
                accessibilityLabel={optionLabel}
              >
                {optionBody}
              </AppPressable>
            )}
          </Animated.View>
        );
      })}
      {winningSetId && onAddToPicks ? (
        picks?.[winningSetId] ? (
          <Text style={styles.pollMeta}>In your picks</Text>
        ) : (
          <Button
            label="Add to my picks"
            variant="secondary"
            onPress={() => onAddToPicks(winningSetId)}
            accessibilityLabel="Add to my picks"
          />
        )
      ) : null}
      {canRemind ? (
        <AppPressable
          onPress={onNudge}
          style={styles.actionRow}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Remind ${waitingOn} ${waitingOn === 1 ? 'person' : 'people'}`}
        >
          <Ionicons name="notifications-outline" size={t.iconSize.compact} color={t.colors.text.secondary} />
          <Text style={styles.actionText}>
            Remind {waitingOn} {waitingOn === 1 ? 'person' : 'people'}{' '}
          </Text>
        </AppPressable>
      ) : null}
      {reminded ? <Text style={styles.pollMeta}>Reminder sent</Text> : null}
      {canEnd && !isClosed && !poll._optimistic ? (
        <AppPressable
          onPress={onEnd}
          style={styles.actionRow}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="End poll"
        >
          <Ionicons name="lock-closed-outline" size={t.iconSize.compact} color={t.colors.text.secondary} />
          <Text style={styles.actionText}>End poll </Text>
        </AppPressable>
      ) : null}
    </PollContainer>
  );
}

const useStyles = makeStyles((t) => ({
  pollCard: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    // R2 hairline: neutral white 0.08 separator (was border.light 0.1).
    borderColor: t.colors.glass.border,
    backgroundColor: t.colors.bg.secondary,
  },
  pollHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[2],
  },
  pollQuestion: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  pollVotes: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  pollMeta: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  optionPending: {
    opacity: 0.6,
  },
  optionButton: {
    position: 'relative',
    overflow: 'hidden',
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: t.radii.default,
    borderWidth: 1,
    // R2 hairline: neutral white 0.08 separator (was border.default 0.06).
    borderColor: t.colors.glass.border,
    backgroundColor: t.colors.bg.input,
  },
  // Non-colour cue for the leading option, matching web's dashed border.
  optionButtonWinning: {
    borderStyle: 'dashed',
    borderColor: t.colors.accent.aqua,
  },
  optionButtonMine: {
    borderColor: t.colors.accent.aqua,
  },
  optionFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    transformOrigin: 'left',
    backgroundColor: t.colors.ring.aqua,
  },
  optionFillWinning: {
    backgroundColor: t.colors.ring.aqua,
  },
  optionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
  },
  optionLabelCol: {
    flex: 1,
  },
  optionTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  optionText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  voterLine: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  optionPct: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  decisionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  decisionText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
    flex: 1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    minHeight: 44,
  },
  actionText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));
