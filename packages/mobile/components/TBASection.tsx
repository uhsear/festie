import { useState, useMemo, useCallback } from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { FestivalSet, Priority, Stage, Festival } from '@festie/shared/types';
import { artistDisplayName, formatSetTimeRange, groupUntimedByStage, spokenSetTimeRange, tbaListTitle } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useOtherPicks } from '@festie/shared/hooks';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import Avatar from './Avatar';
import AppPressable from './AppPressable';
import { priorityColor } from '../lib/priorityColor';
import { PRIORITY_BUTTONS } from '../lib/prioritySymbol';
import PriorityIcon from './PriorityIcon';

import { safeStageColor } from '../lib/stageColor';
import ArtistName, { artistOpenActions } from './ArtistName';


export interface TBASectionProps {
  sets: FestivalSet[];
  stages: Stage[];
  canPick: boolean;
  currentFestival: Festival | null;
  getMyPick: (setId: string) => Priority | null | undefined;
  getStageColor: (stageId: string) => string;
  onSavePick: (setId: string, priority: Priority | null) => void;
  onOpenDetail: (set: FestivalSet) => void;
  /** Start expanded (e.g. when the day has no timed sets, so TBA is all there is). */
  defaultExpanded?: boolean;
  /** No set on the day has both times: a plain heading and the open list replace the collapsible header. */
  allTba?: boolean;
}

interface TBACardProps {
  set: FestivalSet;
  width: number;
  stageName?: string;
  stageColor?: string;
  myPick: Priority | null | undefined;
  showPicks: boolean;
  onSavePick: (setId: string, priority: Priority | null) => void;
  onOpenDetail: (set: FestivalSet) => void;
  b2bSeparator?: string;
}

function TBACard({
  set,
  width,
  stageName,
  stageColor,
  myPick,
  showPicks,
  onSavePick,
  onOpenDetail,
  b2bSeparator,
}: TBACardProps) {
  const t = useTokens();
  const styles = useStyles();
  const others = useOtherPicks(set.id);
  const name = artistDisplayName(set, b2bSeparator);
  const timeRange = formatSetTimeRange(set);
  const borderLeftColor = myPick ? priorityColor(t, myPick) : (stageColor ?? t.colors.border.default);

  return (
    <View
      style={[
        styles.card,
        {
          width,
          borderLeftColor,
          backgroundColor: myPick ? t.colors.bg.hover : t.colors.bg.secondary,
        },
      ]}
    >
      <AppPressable
        style={styles.cardBody}
        onPress={() => onOpenDetail(set)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${name}${stageName ? ' at ' + stageName : ''}, ${spokenSetTimeRange(set) || COPY.tba.time}`}
        {...artistOpenActions(set, b2bSeparator)}
      >
        <ArtistName set={set} separator={b2bSeparator} textStyle={styles.cardArtist} numberOfLines={2} />
        {timeRange ? <Text style={styles.cardTime}>{timeRange}</Text> : null}
      </AppPressable>

      {showPicks ? (
        <View style={styles.pickRow}>
          {PRIORITY_BUTTONS.map((option) => {
            const active = myPick === option.value;
            const accent = priorityColor(t, option.value);
            // A must pick is a coral outline with a filled glyph: filled coral is reserved for SOS.
            const outline = option.value === 'must';
            const activeInk = outline ? t.colors.text.primary : t.colors.text.onLightAccent;
            return (
              <AppPressable
                key={option.value}
                style={[
                  styles.pickButton,
                  active && { borderColor: accent },
                  active && !outline && { backgroundColor: accent },
                ]}
                onPress={() => onSavePick(set.id, active ? null : option.value)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${option.label}: ${name}`}
              >
                <PriorityIcon
                  priority={option.value}
                  size={t.iconSize.xs} // DC25: 13 is off-grid; snap to iconSize.xs (12).
                  color={active ? (outline ? accent : activeInk) : t.colors.text.muted}
                  filled={active}
                />
                <Text
                  style={[styles.pickText, active && { color: activeInk }]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {option.short}
                </Text>
              </AppPressable>
            );
          })}
        </View>
      ) : null}

      {others.length > 0 ? (
        <View
          style={styles.crewRow}
          accessible
          accessibilityLabel={COPY.tba.crewPicked(others.length)}
        >
          {others.slice(0, 3).map((o) => (
            <Avatar key={o.profileId} name={o.name} image={o.avatarUrl} size="xs" borderColor={t.colors.bg.secondary} />
          ))}
          {others.length > 3 ? <Text style={styles.crewMore}>+{others.length - 3}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Collapsible section for timeless ("TBA") sets, rendered below the timed
 * schedule. Collapsed by default to save vertical space; expands to a wrapping
 * grid of compact TBA cards (2 cols < 500px, 3 cols above). Mirrors the web
 * TBASection's priority-tinted left border and crew overlap.
 */
export default function TBASection({
  sets,
  stages,
  canPick,
  currentFestival,
  getMyPick,
  getStageColor,
  onSavePick,
  onOpenDetail,
  defaultExpanded = false,
  allTba = false,
}: TBASectionProps) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const [expanded, setExpanded] = useState(defaultExpanded);

  const groups = useMemo(
    () => groupUntimedByStage(sets, stages, currentFestival?.b2bSeparator),
    [sets, stages, currentFestival?.b2bSeparator],
  );

  // 3 columns on wider phones/tablets, 2 otherwise. The section has BOTH a
  // spacing[4] MARGIN and a spacing[4] PADDING on each side, so the usable inner
  // width is width − spacing[4]*4 (margin ×2 + padding ×2). Subtracting only the
  // padding overflowed the row by a full margin's worth, wrapping the last card
  // to a new line and leaving a dead gutter. Also account for the inter-card gap.
  // Plus the section's 1 pt border on each side.
  const { cardWidth } = useMemo(() => {
    const sectionInset = t.spacing[4] * 4 + 2;
    const gap = t.spacing[2];
    const n = width >= 500 ? 3 : 2;
    const inner = width - sectionInset;
    const w = Math.floor((inner - gap * (n - 1)) / n);
    return { cardWidth: w };
  }, [width, t.spacing]);

  const toggle = useCallback(() => setExpanded((v) => !v), []);

  if (sets.length === 0) return null;
  const sectionTitle = tbaListTitle(sets);
  const countLabel = COPY.schedule.setCount(sets.length);
  // A set with a start and no end is in this list too, and its row shows the start.
  const noTimes = allTba && !sets.some((s) => s.startTime);

  return (
    <View style={styles.section}>
      {allTba ? null : (
        <AppPressable
          style={styles.header}
          onPress={toggle}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${sectionTitle}, ${countLabel}`}
        >
          <Text style={styles.headerText} numberOfLines={2}>
            {sectionTitle} ({countLabel})
          </Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={t.iconSize.action} color={t.colors.text.muted} />
        </AppPressable>
      )}

      {expanded || allTba ? (
        <>
          {allTba ? (
            <Text style={styles.allTbaTitle} accessibilityRole="header">
              {noTimes ? COPY.grid.tbaTitle : sectionTitle}
            </Text>
          ) : null}
          {noTimes ? <Text style={styles.allTbaBody}>{COPY.grid.tbaBody}</Text> : null}
          {groups.map(({ stage, sets: groupSets }) => (
            <View key={stage?.id ?? 'unknown-stage'}>
              <View style={styles.groupHeader} accessibilityRole="header">
                <View
                  style={[
                    styles.stageDot,
                    {
                      backgroundColor: stage
                        ? safeStageColor(getStageColor(stage.id), t.colors.text.muted)
                        : t.colors.text.muted,
                    },
                  ]}
                />
                <Text style={styles.groupName} numberOfLines={1}>
                  {stage?.name ?? COPY.grid.stageUnknown}
                </Text>
                <Text style={styles.groupCount}>· {groupSets.length}</Text>
              </View>
              <View style={styles.grid}>
                {groupSets.map((s) => {
                  const stageName = stage?.name;
                  return (
                    <TBACard
                      key={s.id}
                      set={s}
                      width={cardWidth}
                      stageName={stageName}
                      stageColor={stage ? safeStageColor(getStageColor(stage.id), t.colors.text.muted) : undefined}
                      myPick={getMyPick(s.id)}
                      showPicks={canPick}
                      onSavePick={onSavePick}
                      onOpenDetail={onOpenDetail}
                      b2bSeparator={currentFestival?.b2bSeparator}
                    />
                  );
                })}
              </View>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  section: {
    margin: t.spacing[4],
    marginTop: t.spacing[2],
    padding: t.spacing[4],
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
    // WCAG 2.5.5 / 2.5.8 minimum 44px touch target.
    minHeight: 44,
  },
  headerText: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
    flexShrink: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    marginTop: t.spacing[3],
  },
  card: {
    borderRadius: t.radii.sm,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    borderLeftWidth: 3,
    padding: t.spacing[3],
    gap: t.spacing[2],
  },
  cardBody: {
    gap: t.spacing[1],
  },
  cardArtist: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  cardTime: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    marginTop: t.spacing[3],
  },
  stageDot: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
  },
  groupName: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  groupCount: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
  },
  allTbaTitle: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
    marginTop: t.spacing[3],
  },
  allTbaBody: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    marginTop: t.spacing[1],
  },
  pickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[1],
  },
  pickButton: {
    // WCAG 2.5.5: a 44pt target with the label beside the icon, like web.
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: t.spacing[2],
    flexDirection: 'row',
    gap: t.spacing[1],
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.overlay[3],
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  pickText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.muted,
  },
  crewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  crewMore: {
    ...typeStyle('micro', 700),
    color: t.colors.accent.aqua,
  },
}));
