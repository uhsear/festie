import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppPressable from '../AppPressable';
import {
  type PicksFilter,
  type PlanListItem,
  type PlanListKind,
  type PicksStats,
} from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import PriorityIcon from '../PriorityIcon';
import StatChip from './StatChip';
import { useStyles } from './styles';

interface PicksSummaryRowProps {
  activePlanList: "reminders" | "notes" | null;
  effectiveFilter: PicksFilter;
  myDayMode: boolean;
  noteItems: PlanListItem[];
  /** A plan list always shows, because there are no picks to go back to. */
  planListPinned: boolean;
  reminderItems: PlanListItem[];
  setFocusFilter: (next: PicksFilter) => void;
  stats: PicksStats;
  toggleMyDay: () => void;
  togglePlanList: (kind: PlanListKind) => void;
}

export default function PicksSummaryRow({
  activePlanList,
  effectiveFilter,
  myDayMode,
  noteItems,
  planListPinned,
  reminderItems,
  setFocusFilter,
  stats,
  toggleMyDay,
  togglePlanList,
}: PicksSummaryRowProps) {
  const styles = useStyles();
  const t = useTokens();
  const myDayActive = myDayMode && !activePlanList;
  // One list has nothing to switch to, so its name is a heading, not a chip.
  if (planListPinned && activePlanList && (noteItems.length === 0 || reminderItems.length === 0)) {
    return (
      <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {COPY.planLists[activePlanList]}
      </Text>
    );
  }
  return (
<View style={styles.summaryRow}>
  {stats.total > 0 ? (
    <AppPressable
      style={[styles.statChip, myDayActive && styles.statChipActive]}
      onPress={toggleMyDay}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected: myDayActive }}
      accessibilityLabel="Show my day"
    >
      <Ionicons name="time-outline" size={t.iconSize.xs} color={myDayActive ? t.colors.accent.aqua : t.colors.text.muted} />
      <Text
        style={[styles.statLabel, myDayActive && { color: t.colors.accent.aqua }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        numberOfLines={1}
      >
        {COPY.myDay.name}
      </Text>
    </AppPressable>
  ) : null}
  {stats.total > 0 ? (
    <StatChip
      label="All"
      count={stats.total}
      active={effectiveFilter === 'all' && !activePlanList && !myDayMode}
      onPress={() => setFocusFilter('all')}
    />
  ) : null}
  {stats.must > 0 ? (
    <StatChip
      label="Must"
      count={stats.must}
      icon={<PriorityIcon priority="must" size={t.iconSize.xs} color={t.colors.priority.must} filled />}
      active={effectiveFilter === 'must' && !activePlanList}
      onPress={() => setFocusFilter('must')}
    />
  ) : null}
  {stats.want > 0 ? (
    <StatChip
      label="Want"
      count={stats.want}
      icon={<PriorityIcon priority="want-to-see" size={t.iconSize.xs} color={t.colors.priority.want} filled />}
      active={effectiveFilter === 'want-to-see' && !activePlanList}
      onPress={() => setFocusFilter('want-to-see')}
    />
  ) : null}
  {stats.maybe > 0 ? (
    <StatChip
      label="Maybe"
      count={stats.maybe}
      icon={<PriorityIcon priority="maybe" size={t.iconSize.xs} color={t.colors.priority.maybe} filled />}
      active={effectiveFilter === 'maybe' && !activePlanList}
      onPress={() => setFocusFilter('maybe')}
    />
  ) : null}
  {stats.clashes > 0 ? (
    <StatChip
      label={COPY.clash.filter}
      count={stats.clashes}
      clash
      active={effectiveFilter === 'clashes' && !activePlanList}
      onPress={() => setFocusFilter('clashes')}
    />
  ) : null}
  {reminderItems.length > 0 ? (
    <StatChip
      label={COPY.planLists.reminders}
      count={reminderItems.length}
      icon="notifications-outline"
      noun="set"
      active={activePlanList === 'reminders'}
      onPress={() => togglePlanList('reminders')}
    />
  ) : null}
  {noteItems.length > 0 ? (
    <StatChip
      label={COPY.planLists.notes}
      count={noteItems.length}
      icon="document-text-outline"
      noun="set"
      active={activePlanList === 'notes'}
      onPress={() => togglePlanList('notes')}
    />
  ) : null}
</View>
  );
}
