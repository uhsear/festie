import { View, ScrollView, type FlatList, type ScrollViewInstance } from 'react-native';
import type { Festival, FestivalSet, Priority, Stage } from '@festie/shared/types';
import type { TimeBounds } from '../../hooks/useNowIndicator';
import { useScrollEdge } from '../../hooks/useScrollEdge';
import TimelineView, { TimelineNowButton, TimelineStageStrip, useTimelineColumns, useTimelineScroll } from '../TimelineView';
import AnnouncedLineup from '../AnnouncedLineup';
import {
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type Dispatch,
  type ReactElement,
  type RefObject,
  type SetStateAction,
} from 'react';
import type ScheduleControls from './ScheduleControls';
import ScheduleSkeleton from './ScheduleSkeleton';
import { useStyles } from './styles';
import { resolveFestivalTimeZone, type AnnouncedLineupModel } from '@festie/shared/utils';

interface ScheduleTimelineViewProps {
  allSets: FestivalSet[];
  announced: AnnouncedLineupModel;
  controls: ReactElement<ComponentProps<typeof ScheduleControls>>;
  currentFestival: Festival;
  days: { index: number; date: string; label?: string; }[];
  emptyScheduleState: ReactElement;
  errorScheduleState: ReactElement;
  getMyPick: (setId: string) => Priority | null | undefined;
  hPad: number;
  handleSetPress: (set: FestivalSet) => void;
  hasTimeline: boolean;
  height: number;
  lineupStandsIn: boolean;
  listBottomPad: number;
  myPicks: Record<string, Priority> | null;
  /** Drawn under the timeline. Without a timeline, `emptyScheduleState` already holds it. */
  otherDayMatches: ReactElement;
  refreshControl: ReactElement;
  resolveStageColor: (stageId: string) => string;
  scheduleColdLoading: boolean;
  scheduleLoadError: string | null;
  scheduleViewportBottomInset: number;
  selectedDay: number;
  setTimelineControlsH: Dispatch<SetStateAction<number>>;
  setTimelineViewportH: Dispatch<SetStateAction<number>>;
  tbaSection: ReactElement | null;
  timeBounds: TimeBounds | null;
  timedSets: FestivalSet[];
  timelineControlsH: number;
  timelineScrollRef: RefObject<ScrollViewInstance | null>;
  timelineViewportH: number;
  visibleStages: Stage[];
}

export default function ScheduleTimelineView({
  allSets,
  announced,
  controls,
  currentFestival,
  days,
  emptyScheduleState,
  errorScheduleState,
  getMyPick,
  hPad,
  handleSetPress,
  hasTimeline,
  height,
  lineupStandsIn,
  listBottomPad,
  myPicks,
  otherDayMatches,
  refreshControl,
  resolveStageColor,
  scheduleColdLoading,
  scheduleLoadError,
  scheduleViewportBottomInset,
  selectedDay,
  setTimelineControlsH,
  setTimelineViewportH,
  tbaSection,
  timeBounds,
  timedSets,
  timelineControlsH,
  timelineScrollRef,
  timelineViewportH,
  visibleStages,
}: ScheduleTimelineViewProps) {
  const styles = useStyles();
  const [activePage, setActivePage] = useState(0);
  const carouselRef = useRef<FlatList<Stage>>(null);
  const columns = useTimelineColumns(visibleStages.length);
  const { searchOpen, filtersOpen, mineActive, stageFilterActive, genreFilterActive } = controls.props;
  const { nowIndicator, scrollToNow, setStripH, onRowsHeight, onScroll, onScrollBeginDrag } = useTimelineScroll({
    timeBounds: hasTimeline ? timeBounds : null,
    dayDate: days[selectedDay]?.date,
    timeZone: resolveFestivalTimeZone(currentFestival),
    scrollRef: timelineScrollRef,
    controlsH: timelineControlsH,
    viewportH: timelineViewportH || height,
    // Opening search or the filters scrolls the controls into view; a jump to now would take them away again.
    autoScroll: hasTimeline && !searchOpen,
    // An active filter forces the panel open, also one saved from an earlier launch.
    filtersOpenedByHand: filtersOpen && !mineActive && !stageFilterActive && !genreFilterActive,
  });
  // The lineup can hold hundreds of acts; a swipe to the next stage must not render them again.
  const lineup = useMemo(() => <AnnouncedLineup model={announced} hPad={hPad} />, [announced, hPad]);
  const { scrolled, onScroll: onEdgeScroll, onContentSizeChange } = useScrollEdge();

  return (
    <>
      <View style={[styles.scrollEdge, scrolled && styles.scrollEdgeShown]} />
      <ScrollView
        ref={timelineScrollRef}
        style={[styles.scrollBody, { marginBottom: scheduleViewportBottomInset }]}
        onLayout={(e) => setTimelineViewportH(Math.round(e.nativeEvent.layout.height))}
        onScroll={(e) => {
          onEdgeScroll(e);
          onScroll(e);
        }}
        onMomentumScrollEnd={onEdgeScroll}
        onContentSizeChange={onContentSizeChange}
        onScrollBeginDrag={onScrollBeginDrag}
        // The stage strip sticks. The empty view after the timeline pushes it away again, so it
        // never names one stage above the TBA list or the lineup.
        stickyHeaderIndices={hasTimeline ? [1, 3] : undefined}
        showsVerticalScrollIndicator={!hasTimeline}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.fallbackScroll, { paddingBottom: listBottomPad }]}
        contentInsetAdjustmentBehavior={hasTimeline ? undefined : 'automatic'}
      >
        {/* One ScrollView for both states so the search TextInput inside
            `controls` is never remounted (which would drop the keyboard). */}
        <View onLayout={(e) => setTimelineControlsH(Math.round(e.nativeEvent.layout.height))}>{controls}</View>
        {hasTimeline ? (
          <TimelineStageStrip
            columns={columns}
            visibleStages={visibleStages}
            timedSets={timedSets}
            timeBounds={timeBounds}
            nowIndicator={nowIndicator}
            activePage={activePage}
            setActivePage={setActivePage}
            carouselRef={carouselRef}
            getStageColor={resolveStageColor}
            onHeight={setStripH}
          />
        ) : null}
        {hasTimeline ? (
          <View style={styles.timelineBody}>
            <TimelineView
              key={selectedDay}
              columns={columns}
              visibleStages={visibleStages}
              timedSets={timedSets}
              timeBounds={timeBounds}
              b2bSeparator={currentFestival.b2bSeparator}
              getMyPick={getMyPick}
              getStageColor={resolveStageColor}
              onSetPress={handleSetPress}
              days={days}
              allSets={allSets}
              picks={myPicks}
              nowIndicator={nowIndicator}
              activePage={activePage}
              setActivePage={setActivePage}
              carouselRef={carouselRef}
              onRowsHeight={onRowsHeight}
            />
          </View>
        ) : null}
        {hasTimeline ? <View /> : null}
        {hasTimeline ? null : scheduleColdLoading ? (
          <ScheduleSkeleton hPad={hPad} timeline />
        ) : scheduleLoadError ? (
          errorScheduleState
        ) : lineupStandsIn ? null : (
          emptyScheduleState
        )}
        {tbaSection}
        {hasTimeline ? <View style={{ paddingHorizontal: hPad }}>{otherDayMatches}</View> : null}
        {/* The lineup follows the day's own content; a search lists the matching acts here too. */}
        {lineup}
      </ScrollView>
      {hasTimeline && nowIndicator !== null ? (
        <TimelineNowButton onPress={scrollToNow} bottomInset={scheduleViewportBottomInset} />
      ) : null}
    </>
  );
}
