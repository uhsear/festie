import { useState, type ReactNode } from 'react';
import { View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import SpotifyAttribution from '../SpotifyAttribution';
import { COPY, DISCOVER_COPY, genreChipLabel } from '@festie/shared/constants';
import { useFestivalDataStore } from '@festie/shared/stores';
import {
  lineupHasNoDays,
  SCHEDULE_GROUP_BYS,
  type ScheduleGroupBy,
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
import { FadeScrollRow } from '../EndFade';
import ScheduleResultsRow from '../ScheduleResultsRow';
import ScheduleStatusLine from '../ScheduleStatusLine';
import OfflineStatusChip from '../OfflineStatusChip';
import StageChips from './StageChips';
import { useStyles } from './styles';
import type { UseViewAsReturn } from '@festie/shared/hooks';

interface ScheduleControlsProps {
  activeGenres: string[];
  activeStages: string[];
  anyFilterActive: boolean;
  canFilterMine: boolean;
  /** More than one stage, and some set is on one: otherwise a stage chip could only empty the list. */
  canFilterStages: boolean;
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
  hiddenDays: number[];
  homeActions: HomeAction[];
  mineActive: boolean;
  onlyMine: boolean;
  /** The person opened the filter panel; unlike filtersOpen, an active filter alone does not set it. */
  panelOpen: boolean;
  phase: FestivalPhase | null;
  ready: { visible: boolean; items: FestivalReadyItem[]; doneCount: number; total: number; progressLabel: string; hide: () => void; };
  resolveStageColor: (stageId: string) => string;
  searchOpen: boolean;
  setActiveGenres: (genres: string[]) => void;
  setActiveStages: (stageIds: string[]) => void;
  setHiddenDays: (days: number[]) => void;
  setOnlyMine: (onlyMine: boolean) => void;
  setScheduleGroupBy: (groupBy: ScheduleGroupBy | null) => void;
  stageFilterActive: boolean;
  stages: Stage[];
  timelessSets: FestivalSet[];
  /** The clash chip and the up-next countdown, while a Timeline is drawn. */
  timelineStatus: ReactNode;
  user: User | null;
  viewAs: Pick<UseViewAsReturn, 'target'>;
  viewMode: "timeline" | "cards";
  visibleDays: number[];
  zoneLabel: string | null;
}

export default function ScheduleControls({
  activeGenres,
  activeStages,
  anyFilterActive,
  canFilterMine,
  canFilterStages,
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
  hiddenDays,
  homeActions,
  mineActive,
  onlyMine,
  panelOpen,
  phase,
  ready,
  resolveStageColor,
  searchOpen,
  setActiveGenres,
  setActiveStages,
  setHiddenDays,
  setOnlyMine,
  setScheduleGroupBy,
  stageFilterActive,
  stages,
  timelessSets,
  timelineStatus,
  user,
  viewAs,
  viewMode,
  visibleDays,
  zoneLabel,
}: ScheduleControlsProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const haptics = useHaptics();
  // One row until tapped, so the lineup starts on the first screen.
  const [readyOpen, setReadyOpen] = useState(false);
  // Group by only applies to the Cards list, and only when there is something to group.
  const showGroupBy = viewMode === 'cards' && filteredSets.length > 0;
  const showReadyCard = ready.visible && !searchOpen && !filtersOpen;
  // The card leaves its offline step out while every set waits for a time, and a done step has no button. The chip is
  // then the only download control, and the only place that says a step the card does not count has failed.
  // A closed card cannot say that a download runs or failed, so it hides the chip only while that is idle.
  const cardOffersDownload =
    showReadyCard && ready.items.some((item) => item.key === 'offline' && !item.done) && (readyOpen || 'idle');
  // Tied to ready.visible, not showReadyCard, or the shortcuts would pop in when search or the filters open.
  const showPhaseActions = !ready.visible && homeActions.length > 0 && !!phase && dismissedPhase !== phase;
  const timeline = viewMode === 'timeline';
  // A one-day ticket holder hides days before and during the festival; afterwards it has no use.
  // On two days it could only hide one of the two day tabs, and it reads as a second day switcher.
  // While no act has a day, hiding a day changes nothing.
  const noDays = useFestivalDataStore((st) => lineupHasNoDays(st.currentFestival, st.days, st.sets));
  const showDaysGoing = days.length > 2 && phase !== 'post' && !noDays;
  // With no picks the filter would blank the lineup, so there is no chip.
  const showMyPicks = !!currentProfile && canFilterMine;
  const queryIsOnlyFilter = !stageFilterActive && !genreFilterActive && !mineActive && !viewAs.target;
  const resultCount = filteredSets.length + (viewMode === 'cards' ? entryCardCount : 0);
  const statusItems = (
    <>
      <ScheduleStatusLine showSave={!!currentProfile} />
      {timelineStatus}
      {showPhaseActions && phase ? (
        <PhaseHomeActions compact actions={homeActions} onDismiss={() => dismissPhaseBand(phase)} />
      ) : null}
      {user && phase !== 'post' ? <OfflineStatusChip remind hidden={cardOffersDownload} /> : null}
    </>
  );
  return (
<>
  {/* Before the festival the Festival ready checklist takes the band's place
      until it is done or hidden. It covers the band's pre-festival rows
      (first pick, crew), so the two are never shown together. It gives way to
      a control the person has just opened, which would otherwise open below it.
      Otherwise the next-step shortcuts from shared getHomeActions ride in the
      status line below (see PhaseHomeActions).
      While search is open only the results show here, so the keyboard
      leaves a result in view. */}
  {showReadyCard ? (
    <View style={{ paddingHorizontal: hPad, paddingTop: timeline ? t.spacing[1] : 0 }}>
      <FestivalReadyCard
        ready={ready}
        open={readyOpen}
        onToggle={() => {
          haptics.select();
          setReadyOpen((open) => !open);
        }}
      />
    </View>
  ) : null}

  {/* Live-day Now & Next surface: shows the picked set playing now / up next
      inline, tapping through to the full Now & Next screen. Renders nothing
      when there's no current/upcoming pick. */}
  {/* Cards only: the Timeline carries its own up-next line and now line, and the header's
      Now pill opens the full surface, so the strip would only push the timeline down.
      Search hides it without unmounting it, so it does not announce the current set again. */}
  {viewMode === 'cards' ? (
    <View style={searchOpen ? styles.statusHidden : { paddingHorizontal: hPad }}>
      <NowNextStrip onPress={() => router.push('/festival-mode')} />
    </View>
  ) : null}

  {/* F19 — offline-honest freshness for the flagship schedule surface,
      matching the crew tab's chip. Driven by festivalDataStore's
      _festivalCachedAt; it shows only for stale, offline or queued data.
      Both views keep the status chips, phase shortcuts and offline chip on one scrolling
      line (the edges fade) so the lineup starts high on the screen.
      Search and the filter panel hide the line without unmounting it: the offline chip
      owns a reminder. */}
  <View
    style={searchOpen || panelOpen ? styles.statusHidden : [styles.statusLine, timeline && styles.statusLineTimeline]}
  >
    <FadeScrollRow
      style={styles.statusScroll}
      contentContainerStyle={[styles.statusScrollContent, { paddingHorizontal: hPad }]}
      keyboardShouldPersistTaps="handled"
    >
      {statusItems}
    </FadeScrollRow>
  </View>

  {/* DC1 — the stage / my-picks filters are folded behind the filter toggle in
      the control row above. The panel expands inline here when toggled (or when
      it carries active state). The day chips (the one mid-festival control) stay
      pinned above the scrolling page, so they are not in here. */}
  {!searchOpen && days.length > 1 && zoneLabel ? (
    <Text style={[styles.zoneLabel, { paddingHorizontal: hPad }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {zoneLabel}
    </Text>
  ) : null}

  {/* Stage + my-picks filters, Group by, then the days the person attends — folded
      behind the filter toggle (DC1). Search hides the panel; the results row still names the active filters. */}
  {filtersOpen && !searchOpen && (showMyPicks || canFilterStages || showDaysGoing || genreChips.length > 0 || showGroupBy) ? (
    <View style={styles.filterRow}>
      {showMyPicks || canFilterStages || genreChips.length > 0 ? (
        // Fade plus chevron on each side with hidden chips, on iOS and Android alike.
        <FadeScrollRow contentContainerStyle={[styles.filterContent, { paddingHorizontal: hPad }]}>
          {showMyPicks ? (
            // R3 single-accent-fill-per-screen: the view switcher already
            // holds the solid-aqua primary fill. The My picks chip uses the
            // outlined/tinted secondary variant (aqua border + aqua text on
            // transparent bg) so two solid aqua fills never appear together.
            <AppPressable
              style={[styles.filterChip, mineActive && styles.filterChipActiveTinted]}
              onPress={() => setOnlyMine(!onlyMine)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: onlyMine }}
              accessibilityLabel={COPY.picks.filterA11y}
            >
              <Ionicons
                name={CONCEPT_IONICON.picks}
                size={t.iconSize.xs}
                color={mineActive ? t.colors.accent.aqua : t.colors.text.muted}
              />
              <Text
                style={[styles.filterChipText, mineActive && styles.filterChipTextTinted]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {COPY.schedule.myPicks}
              </Text>
            </AppPressable>
          ) : null}
          {canFilterStages ? (
            <StageChips
              stages={stages}
              activeStages={activeStages}
              setActiveStages={setActiveStages}
              resolveStageColor={resolveStageColor}
            />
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
      {showGroupBy ? (
        <View style={[styles.groupByRow, { paddingHorizontal: hPad }]}>
          <Text
            style={styles.groupByLabel}
            accessibilityRole="header"
            accessibilityLabel={COPY.schedule.groupBySets}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {COPY.schedule.groupBy}
          </Text>
          <View style={styles.groupByChips} accessibilityRole="toolbar">
            {SCHEDULE_GROUP_BYS.map((g) => {
              const on = g.key === groupBy;
              return (
                <AppPressable
                  key={g.key}
                  style={[styles.filterChip, on && styles.filterChipActiveTinted]}
                  onPress={() => {
                    haptics.select();
                    setScheduleGroupBy(g.key);
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={g.label}
                >
                  <Text
                    style={[styles.filterChipText, on && styles.filterChipTextTinted]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {g.label}
                  </Text>
                </AppPressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {showDaysGoing ? (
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
    </View>
  ) : null}

  {/* Results summary + Clear-all. Surfaces honestly how many sets the active
      search/stage/my-picks filters resolve to, and gives a single recovery
      tap when a filter is hiding most of the lineup. Only shown while a
      filter is actually narrowing the list. In Timeline mode the count spans
      the whole filtered day but only timed sets are plotted, so the TBA
      count qualifies the number. A search that found nothing has its own
      message below, so the row stays only if it holds Clear all. */}
  {anyFilterActive && !(queryIsOnlyFilter && resultCount === 0) ? (
    <ScheduleResultsRow
      summary={scheduleResultsSummary({
        count: resultCount,
        onlyMine: mineActive,
        activeStageCount: stageFilterActive ? activeStages.length : 0,
        activeGenreCount: genreFilterActive ? activeGenres.length : 0,
        viewAsName: viewAs.target?.name,
        tbaCount: viewMode === 'timeline' ? timelessSets.length : 0,
      })}
      onClearAll={queryIsOnlyFilter ? undefined : clearAllFilters}
      hPad={hPad}
    />
  ) : null}
</>
  );
}
