import {
  View,
  Text,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import SpotifyAttribution from '../SpotifyAttribution';
import { COPY, DISCOVER_COPY, genreChipLabel } from '@festie/shared/constants';
import {
  SCHEDULE_GROUP_BYS,
  type ScheduleGroupBy,
  toggleStageFilter,
  toggleGenreFilter,
  toggleHiddenDay,
  scheduleResultsSummary,
  type FestivalPhase,
  type FestivalReadyItem,
  type HomeAction,
} from '@festie/shared/utils';
import type { FestivalSet, Profile, Stage, User } from '@festie/shared/types';
import { useTokens, typeStyle, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { CONCEPT_IONICON } from '../../lib/conceptIcons';
import { useHaptics } from '../../hooks/useHaptics';
import NowNextStrip from '../NowNextStrip';
import PhaseHomeActions from '../PhaseHomeActions';
import FestivalReadyCard from '../FestivalReadyCard';
import SegmentedControl from '../SegmentedControl';
import ScheduleDayChips from '../ScheduleDayChips';
import { FadeScrollRow } from '../EndFade';
import ScheduleResultsRow from '../ScheduleResultsRow';
import ScheduleStatusLine from '../ScheduleStatusLine';
import OfflineStatusChip from '../OfflineStatusChip';
import { useStyles } from './styles';
import type { UseViewAsReturn } from '@festie/shared/hooks';

const COMPACT_HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };

const GROUP_BY_OPTIONS: readonly { value: ScheduleGroupBy; label: string }[] = SCHEDULE_GROUP_BYS.map((g) => ({
  value: g.key,
  label: g.label,
}));

interface ScheduleControlsProps {
  activeGenres: string[];
  activeStages: string[];
  allStageIds: string[];
  anyFilterActive: boolean;
  canFilterMine: boolean;
  clearAllFilters: () => void;
  currentProfile: Profile | null;
  days: { index: number; date: string; label?: string; }[];
  dismissPhaseBand: (phase: FestivalPhase | null) => void;
  dismissedPhase: FestivalPhase | null;
  filteredSets: FestivalSet[];
  /** Cards for acts with no set yet; Cards lists them as set cards, so the count includes them. */
  entryCardCount?: number;
  filtersOpen: boolean;
  genreAttribution: { href: string } | null;
  genreChips: string[];
  genreFilterActive: boolean;
  groupBy: ScheduleGroupBy;
  hPad: number;
  handleRefresh: () => void;
  hiddenDays: number[];
  homeActions: HomeAction[];
  isLoading: boolean;
  mineActive: boolean;
  onlyMine: boolean;
  phase: FestivalPhase | null;
  ready: { visible: boolean; items: FestivalReadyItem[]; doneCount: number; total: number; progressLabel: string; hide: () => void; };
  resolveStageColor: (stageId: string) => string;
  searchOpen: boolean;
  searchQuery: string;
  setActiveGenres: (genres: string[]) => void;
  setActiveStages: (stageIds: string[]) => void;
  setHiddenDays: (days: number[]) => void;
  setOnlyMine: (onlyMine: boolean) => void;
  setScheduleGroupBy: (groupBy: ScheduleGroupBy | null) => void;
  setSearchQuery: (query: string) => void;
  showSearch: boolean;
  stageFilterActive: boolean;
  stages: Stage[];
  timelessSets: FestivalSet[];
  user: User | null;
  viewAs: UseViewAsReturn;
  viewMode: "timeline" | "cards";
  visibleDays: number[];
  width: number;
  zoneLabel: string | null;
}

export default function ScheduleControls({
  activeGenres,
  activeStages,
  allStageIds,
  anyFilterActive,
  canFilterMine,
  clearAllFilters,
  currentProfile,
  days,
  dismissPhaseBand,
  dismissedPhase,
  filteredSets,
  entryCardCount = 0,
  filtersOpen,
  genreAttribution,
  genreChips,
  genreFilterActive,
  groupBy,
  hPad,
  handleRefresh,
  hiddenDays,
  homeActions,
  isLoading,
  mineActive,
  onlyMine,
  phase,
  ready,
  resolveStageColor,
  searchOpen,
  searchQuery,
  setActiveGenres,
  setActiveStages,
  setHiddenDays,
  setOnlyMine,
  setScheduleGroupBy,
  setSearchQuery,
  showSearch,
  stageFilterActive,
  stages,
  timelessSets,
  user,
  viewAs,
  viewMode,
  visibleDays,
  width,
  zoneLabel,
}: ScheduleControlsProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const haptics = useHaptics();
  // Group by only applies to the Cards list, and only when there is something to group.
  const showGroupBy = viewMode === 'cards' && filteredSets.length > 0;
  const showPhaseActions = !ready.visible && homeActions.length > 0 && !!phase && dismissedPhase !== phase;
  const timeline = viewMode === 'timeline';
  const statusItems = (
    <>
      <ScheduleStatusLine showSave={!!currentProfile} />
      {/* Cards and fallback views support pull-to-refresh. Timeline owns both
          scroll axes, so narrow phones need this compact manual action after
          the header sheds secondary icons to preserve the festival title. */}
      {width < 400 && timeline ? (
        <AppPressable
          style={styles.compactRefreshButton}
          onPress={handleRefresh}
          disabled={isLoading}
          hitSlop={COMPACT_HIT_SLOP}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={COPY.grid.refreshSchedule}
          accessibilityState={{ busy: isLoading }}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color={t.colors.accent.aqua} />
          ) : (
            <Ionicons name="refresh" size={t.iconSize.action} color={t.colors.accent.aqua} />
          )}
        </AppPressable>
      ) : null}
      {/* In Cards the phase shortcuts and the offline chip wrap with the status chips, so a chip
          that does not fit beside them drops to the next line whole instead of being clipped. */}
      {showPhaseActions && phase ? (
        <PhaseHomeActions compact inline={timeline} actions={homeActions} onDismiss={() => dismissPhaseBand(phase)} />
      ) : null}
      {user ? <OfflineStatusChip remind /> : null}
    </>
  );
  return (
<>
  {/* Before the festival the Festival ready checklist takes the band's place
      until it is done or hidden. It covers the band's pre-festival rows
      (first pick, crew), so the two are never shown together. It is
      first-run guidance, so it is not gated on the filters.
      Otherwise the next-step shortcuts from shared getHomeActions ride in the
      status line below (see PhaseHomeActions). */}
  {ready.visible ? (
    <View style={{ paddingHorizontal: hPad }}>
      <FestivalReadyCard ready={ready} />
    </View>
  ) : null}

  {/* Live-day Now & Next surface: shows the picked set playing now / up next
      inline, tapping through to the full Now & Next screen. Renders nothing
      when there's no current/upcoming pick. */}
  {/* Cards only: the Timeline carries its own up-next line and now line, and the header's
      Now pill opens the full surface, so the strip would only push the timeline down. */}
  {viewMode === 'cards' ? (
    <View style={{ paddingHorizontal: hPad }}>
      <NowNextStrip onPress={() => router.push('/festival-mode')} />
    </View>
  ) : null}

  {/* F19 — offline-honest freshness for the flagship schedule surface,
      matching the crew tab's chip. Driven by festivalDataStore's
      _festivalCachedAt; renders nothing until the schedule is cached once.
      Timeline keeps the status chip, refresh, phase shortcuts and offline chip on one
      scrolling line (the right edge fades) so the day tabs and the timeline start in the
      upper half of the screen. Cards wrap them, because its page scrolls as one list. */}
  {viewMode === 'timeline' ? (
    <FadeScrollRow
      style={styles.statusScroll}
      contentContainerStyle={[styles.statusScrollContent, { paddingHorizontal: hPad }]}
      keyboardShouldPersistTaps="handled"
    >
      {statusItems}
    </FadeScrollRow>
  ) : (
    <View style={[styles.freshnessRow, { paddingHorizontal: hPad }]}>{statusItems}</View>
  )}

  {/* DC1 — search and the stage / my-picks + phase-action setup chrome are
      folded behind the search/filter toggles in the control row above; only
      the day chips (the one mid-festival control) stay always visible. The
      panels expand inline here when toggled (or when they carry active
      state), so on small phones the timeline keeps ~70% of the viewport. */}
  {searchOpen ? (
    <View style={[styles.searchRow, { marginHorizontal: hPad }]}>
      <Ionicons name="search" size={t.iconSize.sm} color={t.colors.text.placeholder} style={styles.searchIcon} />
      {/* Raw TextInput on purpose: the searchRow owns the border, icon and clear button, so TextField's own row would double them. */}
      <TextInput
        style={styles.searchInput}
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={COPY.schedule.searchPlaceholder}
        placeholderTextColor={t.colors.text.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={showSearch && searchQuery.length === 0}
        accessibilityLabel={COPY.schedule.searchShow}
        returnKeyType="search"
      />
      {searchQuery.length > 0 ? (
        <AppPressable
          onPress={() => setSearchQuery('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={13}
        >
          <Ionicons name="close-circle" size={t.iconSize.action} color={t.colors.text.muted} />
        </AppPressable>
      ) : null}
    </View>
  ) : null}

  {/* Day selector */}
  <ScheduleDayChips hPad={hPad} />
  {days.length > 1 && zoneLabel ? (
    <Text style={[styles.zoneLabel, { paddingHorizontal: hPad }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {zoneLabel}
    </Text>
  ) : null}

  {/* Stage + my-picks filters, then the days the person attends — folded
      behind the filter toggle (DC1). */}
  {filtersOpen && (currentProfile || stages.length > 1 || days.length > 1 || genreChips.length > 0 || showGroupBy) ? (
    <View style={styles.filterRow}>
      {currentProfile || stages.length > 1 || genreChips.length > 0 ? (
        // Fade plus chevron on each side with hidden chips, on iOS and Android alike.
        <FadeScrollRow contentContainerStyle={[styles.filterContent, { paddingHorizontal: hPad }]}>
          {currentProfile ? (
            // R3 single-accent-fill-per-screen: the SegmentedControl already
            // holds the solid-aqua primary fill. The My picks chip uses the
            // outlined/tinted secondary variant (aqua border + aqua text on
            // transparent bg) so two solid aqua fills never appear together.
            // With no picks it is muted and inert so it can never blank the lineup.
            <AppPressable
              style={[
                styles.filterChip,
                !canFilterMine && styles.filterChipMuted,
                mineActive && styles.filterChipActiveTinted,
              ]}
              onPress={canFilterMine ? () => setOnlyMine(!onlyMine) : undefined}
              activeOpacity={canFilterMine ? 0.7 : 1}
              accessibilityRole="button"
              accessibilityState={canFilterMine ? { selected: onlyMine } : { disabled: true, selected: false }}
              accessibilityLabel={canFilterMine ? COPY.picks.filterA11y : undefined}
            >
              <Ionicons
                name={CONCEPT_IONICON.picks}
                size={t.iconSize.xs}
                color={mineActive ? t.colors.accent.aqua : t.colors.text.muted}
              />
              <Text
                style={[
                  styles.filterChipText,
                  !canFilterMine && styles.filterChipTextMuted,
                  mineActive && styles.filterChipTextTinted,
                ]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {canFilterMine ? COPY.schedule.myPicks : COPY.schedule.pickFirst}
              </Text>
            </AppPressable>
          ) : null}
          {stages.length > 1 ? (
            <>
              <AppPressable
                style={styles.stageChip}
                onPress={() => {
                  haptics.select();
                  setActiveStages([]);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: activeStages.length === 0 }}
                accessibilityLabel={COPY.schedule.allStages}
              >
                <View style={[styles.stageChipBg, activeStages.length === 0 && styles.filterChipActiveTinted]} pointerEvents="none" />
                <Text
                  style={[styles.filterChipText, activeStages.length === 0 && styles.filterChipTextTinted]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {COPY.schedule.allStages}
                </Text>
              </AppPressable>
              {stages.map((st) => {
                const on = activeStages.includes(st.id);
                // Stage dots keep their data-driven identity color (matching the
                // timeline columns) — the accent rule governs UI accents, not the
                // stage palette.
                return (
                  <AppPressable
                    key={st.id}
                    style={styles.stageChip}
                    onPress={() => {
                      haptics.select();
                      setActiveStages(toggleStageFilter(activeStages, allStageIds, st.id));
                    }}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={st.name}
                  >
                    <View style={[styles.stageChipBg, on && styles.filterChipActiveTinted]} pointerEvents="none" />
                    <View style={[styles.stageDotSmall, { backgroundColor: resolveStageColor(st.id) }]} />
                    <Text
                      style={[styles.filterChipText, on && styles.filterChipTextTinted]}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {st.name}
                    </Text>
                  </AppPressable>
                );
              })}
            </>
          ) : null}
          {genreChips.length > 0 ? (
            <View style={styles.genreGroup} accessibilityRole="toolbar">
              <Text
                style={{ ...typeStyle('caption', 600), color: t.colors.text.secondary }}
                accessibilityRole="header"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {DISCOVER_COPY.genres.groupA11y}
              </Text>
              <AppPressable
                style={[styles.filterChip, !genreFilterActive && styles.filterChipActiveTinted]}
                onPress={() => {
                  haptics.select();
                  setActiveGenres([]);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: !genreFilterActive }}
                accessibilityLabel={DISCOVER_COPY.genres.clear}
              >
                <Text
                  style={[styles.filterChipText, !genreFilterActive && styles.filterChipTextTinted]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {DISCOVER_COPY.genres.clear}
                </Text>
              </AppPressable>
              {genreChips.map((g) => {
                const on = activeGenres.some((a) => a.toLocaleLowerCase() === g.toLocaleLowerCase());
                return (
                  <AppPressable
                    key={g}
                    style={[styles.filterChip, on && styles.filterChipActiveTinted]}
                    onPress={() => {
                      haptics.select();
                      setActiveGenres(toggleGenreFilter(activeGenres, g));
                    }}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={genreChipLabel(g)}
                  >
                    <Text
                      style={[styles.filterChipText, on && styles.filterChipTextTinted]}
                      numberOfLines={1}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {genreChipLabel(g)}
                    </Text>
                  </AppPressable>
                );
              })}
              {genreAttribution ? <SpotifyAttribution href={genreAttribution.href} /> : null}
            </View>
          ) : null}
        </FadeScrollRow>
      ) : null}
      {days.length > 1 ? (
        <>
          <Text style={[styles.daysGoingLabel, { paddingHorizontal: hPad }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.schedule.daysGoing}
          </Text>
          <FadeScrollRow contentContainerStyle={[styles.filterContent, { paddingHorizontal: hPad }]}>
            {days.map((day) => {
              const shown = !hiddenDays.includes(day.index);
              const onlyShown = shown && visibleDays.length === 1;
              return (
                <AppPressable
                  key={day.index}
                  style={[styles.filterChip, shown && styles.filterChipActiveTinted]}
                  onPress={() => {
                    haptics.select();
                    setHiddenDays(toggleHiddenDay(hiddenDays, days.length, day.index));
                  }}
                  disabled={onlyShown}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={onlyShown ? { selected: shown, disabled: true } : { selected: shown }}
                  accessibilityLabel={day.label ?? day.date}
                >
                  <Text
                    style={[styles.filterChipText, shown && styles.filterChipTextTinted]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {day.label ?? day.date}
                  </Text>
                </AppPressable>
              );
            })}
          </FadeScrollRow>
        </>
      ) : null}
      {showGroupBy ? (
        <View style={[styles.groupByRow, { paddingHorizontal: hPad }]}>
          <Text style={styles.groupByLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.schedule.groupBy}
          </Text>
          <View style={styles.switcherFlex}>
            <SegmentedControl
              options={GROUP_BY_OPTIONS}
              value={groupBy}
              onChange={setScheduleGroupBy}
              accessibilityLabel={COPY.schedule.groupBySets}
              showHeading={false}
            />
          </View>
        </View>
      ) : null}
    </View>
  ) : null}

  {/* Results summary + Clear-all. Surfaces honestly how many sets the active
      search/stage/my-picks filters resolve to, and gives a single recovery
      tap when a filter is hiding most of the lineup. Only shown while a
      filter is actually narrowing the list. In Timeline mode the count spans
      the whole filtered day but only timed sets are plotted, so the TBA
      count qualifies the number. */}
  {anyFilterActive ? (
    <ScheduleResultsRow
      summary={scheduleResultsSummary({
        count: filteredSets.length + (viewMode === 'cards' ? entryCardCount : 0),
        onlyMine: mineActive,
        activeStageCount: stageFilterActive ? activeStages.length : 0,
        activeGenreCount: activeGenres.length,
        viewAsName: viewAs.target?.name,
        tbaCount: viewMode === 'timeline' ? timelessSets.length : 0,
      })}
      onClearAll={clearAllFilters}
      hPad={hPad}
    />
  ) : null}
</>
  );
}
