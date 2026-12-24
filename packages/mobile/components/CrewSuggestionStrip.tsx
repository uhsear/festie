import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useCrewNudges, usePicks, useFestival } from '@festie/shared/hooks';
import { selectMyPicks, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import type { FestivalSet, Priority } from '@festie/shared/types';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { artistDisplayName, crewPickAddedMessage, ensureWhiteContrast, resolveFestivalTimeZone, goingLabel, addLabel, clusterLabel } from '@festie/shared/utils';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useHaptics } from '../hooks/useHaptics';
import { safeStageColor } from '../lib/stageColor';
import AppPressable from './AppPressable';
import Avatar from './Avatar';
import Button from './Button';
import ArtistName from './ArtistName';

interface Props {
  title?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * "Your crew is seeing these" — the mobile port of web's CrewSuggestionStrip.
 * Surfaces sets the active crew has consensus on that the user hasn't picked,
 * straight from the shared `useCrewNudges` (pure `buildCrewNudges` bound to the
 * festival + crew stores). No selection, ranking or phrasing logic lives here.
 *
 * One-tap Add applies the crew's top priority through the optimistic,
 * offline-queued `savePick`; the row then disappears on its own because
 * useCrewNudges stops returning a set the user has picked. Dismissals persist
 * in AsyncStorage so a reload does not bring them back. Renders nothing when
 * there is nothing to suggest, and until the saved dismissals are read.
 */
const DISMISSED_KEY = 'festie.crewSuggestions.dismissed';

export default function CrewSuggestionStrip({ title = 'Your crew is seeing these', style }: Props) {
  const nudges = useCrewNudges();
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const haptics = useHaptics();
  const { savePick, removePick } = usePicks();
  const { getStageColor, getStageName } = useFestival();
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const sets = useFestivalDataStore((s) => s.sets);
  const days = useFestivalDataStore((s) => s.days);
  const stages = useFestivalDataStore((s) => s.stages);
  const myPicks = useFestivalDataStore(selectMyPicks);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(DISMISSED_KEY)
      .then((raw) => {
        const ids: unknown = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(ids)) return;
        setDismissed((prev) => new Set([...prev, ...ids.filter((id): id is string => typeof id === 'string')]));
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const dismiss = useCallback(
    (setId: string) => {
      haptics.tap();
      setDismissed((prev) => {
        const next = new Set(prev).add(setId);
        AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify([...next])).catch(() => {});
        return next;
      });
    },
    [haptics],
  );

  const handleAdd = useCallback(
    (set: FestivalSet, priority: Priority) => {
      if (!festival) return;
      const festivalId = festival.id;
      const message = crewPickAddedMessage({
        set,
        priority,
        sets: sets ?? [],
        myPicks: myPicks ?? {},
        days: days ?? [],
        timeZone: resolveFestivalTimeZone(festival),
        stages,
        b2bSeparator: festival.b2bSeparator,
      });
      const toast = useUIStore.getState().showToast;
      haptics.success();
      toast(message, {
        kind: 'success',
        onUndo: () => {
          removePick(festivalId, set.id).catch((err) => {
            haptics.warning();
            toast(mapErrorToUserMessage(err, COPY.crewPickAdded.undoFailed), { kind: 'error' });
          });
        },
      });
      // Optimistic + offline-queued; the row vanishes once the pick lands.
      savePick(festivalId, set.id, priority).catch((err) => {
        haptics.warning();
        toast(mapErrorToUserMessage(err, COPY.crewPickAdded.failed), { kind: 'error' });
      });
    },
    [festival, haptics, savePick, removePick, sets, days, stages, myPicks],
  );

  const visible = nudges.filter((n) => !dismissed.has(n.set.id));
  if (!loaded || visible.length === 0) return null;

  return (
    <Animated.View style={[styles.card, style]} entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.med)}>
      <Text style={styles.headingText} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
        {title}
      </Text>
      {/* RN's AccessibilityRole has no 'listitem', so the rows stay unroled and
          the named list carries the grouping (OfflineReadinessCard's pattern). */}
      <View style={styles.list} accessibilityRole="list">
        {visible.map((nudge) => {
          const set = nudge.set;
          const name = artistDisplayName(set, festival?.b2bSeparator);
          const stageColor = safeStageColor(getStageColor(set.stageId), t.colors.text.muted);
          const stageName = getStageName(set.stageId) || set.stageName || 'Stage';
          // Slice ALL backers, as web's cluster does, so the +N overflow counts
          // the nameless ones too. Backers carry no avatar URL, so the cluster
          // is initials-only and falls back to a count pill when not one of
          // them has a name (SetCardMobile's CrewOverlap, same shapes).
          const shown = nudge.backers.slice(0, 3);
          const overflow = nudge.count - shown.length;
          const hasAvatarData = nudge.backers.some((b) => b.name);
          const clusterA11y = clusterLabel(name, nudge.count, nudge.breakdown);

          return (
            <View key={set.id} style={styles.row}>
              <View style={styles.rowMain}>
                <View style={styles.titleRow}>
                  <ArtistName set={set} separator={festival?.b2bSeparator} textStyle={styles.artist} numberOfLines={2} />
                  <View style={styles.stagePill}>
                    <View
                      style={[styles.stagePillBg, { backgroundColor: ensureWhiteContrast(stageColor) }]}
                      pointerEvents="none"
                    />
                    <Text
                      style={styles.stageText}
                      numberOfLines={1}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {/* Trailing space absorbs Fabric's single-line
                          self-under-measure (SetCardMobile's stage pill). */}
                      {stageName + '\u00A0'}
                    </Text>
                  </View>
                </View>
                <View style={styles.metaRow}>
                  {hasAvatarData ? (
                    <View style={styles.faces} accessible accessibilityRole="image" accessibilityLabel={clusterA11y}>
                      {shown.map((b, i) => (
                        <View key={b.userId} style={i > 0 ? styles.avatarOverlap : undefined}>
                          <Avatar name={b.name || 'Crew'} size="xs" borderColor={t.colors.bg.card} />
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
                  ) : (
                    <View style={styles.faces} accessible accessibilityRole="text" accessibilityLabel={clusterA11y}>
                      <Text style={styles.countPill} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {goingLabel(nudge.count, '')}
                      </Text>
                    </View>
                  )}
                  {/* No line cap: beside the avatars, Add and Dismiss a 393 dp card has room for
                      about 20 characters, so "3 going — 1 want, 2 must" wraps instead of ellipsizing. */}
                  <Text style={styles.going} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {goingLabel(nudge.count, nudge.breakdown)}
                  </Text>
                </View>
              </View>

              <Button
                label="Add"
                size="sm"
                variant="primary"
                onPress={() => handleAdd(set, nudge.topPriority)}
                accessibilityLabel={addLabel(name, nudge.count, nudge.breakdown)}
              />
              <AppPressable
                style={styles.dismiss}
                activeOpacity={0.7}
                onPress={() => dismiss(set.id)}
                accessibilityRole="button"
                accessibilityLabel={`Dismiss suggestion: ${name}`}
              >
                <Ionicons name="close" size={t.iconSize.sm} color={t.colors.text.muted} />
              </AppPressable>
            </View>
          );
        })}
      </View>
    </Animated.View>
  );
}

const useStyles = makeStyles((t) => ({
  // Outer card, web parity: the strip is one bordered surface, not loose rows
  // on the bare screen background.
  card: {
    marginBottom: t.spacing[3],
    padding: t.spacing[3],
    gap: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.glass.border,
    backgroundColor: t.colors.bg.card,
  },
  headingText: {
    ...typeStyle('label', 700),
    color: t.colors.text.primary,
  },
  list: {
    gap: t.spacing[2],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    // Rows sit inside the glass-bordered card, so they take the plainer
    // border token (web: border-border inside border-glass-border).
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
    paddingVertical: t.spacing[2],
    paddingHorizontal: t.spacing[3],
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    gap: t.spacing[1],
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  artist: {
    ...typeStyle('body', 700),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  stagePill: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: 1,
    flexShrink: 1,
  },
  // The pill background lives on this absolutely-positioned sibling — not on
  // stagePill itself — so the Text child is never clipped to the rounded
  // bounds on Android (see SetCardMobile's stagePillBg / dayChipBg).
  stagePillBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
  },
  stageText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.onAccent,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  going: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    flexShrink: 1,
  },
  faces: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarOverlap: {
    marginLeft: -8,
  },
  overflowBadge: {
    width: 24,
    height: 24,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.ring.aqua,
    borderWidth: 2,
    borderColor: t.colors.bg.card,
  },
  overflowText: {
    ...typeStyle('micro', 700),
    color: t.colors.accent.aqua,
  },
  // No-avatar-data fallback: web swaps the faces for a bare count pill rather
  // than dropping the cluster.
  countPill: {
    ...typeStyle('micro', 700),
    color: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  // WCAG 2.5.5 touch target: the web strip's dismiss is a 32px icon button;
  // native needs 44 minimum, so the hit area is decoupled from the 16px glyph.
  dismiss: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
