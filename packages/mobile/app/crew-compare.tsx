import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  View,
  Text,
  ScrollView,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useFestivalCrew, useCrewCompare, useFestival, useFestivalReadOnly, usePicks } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { artistDisplayName, compareAloneCopy, formatTime, memberSummary, noFestivalCrewCopy } from '@festie/shared/utils';
import type { Priority } from '@festie/shared/types';
import { COPY, PRIORITY_LABEL, PRIORITY_SYMBOLS, signInTo } from '@festie/shared/constants';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { safeStageColor } from '../lib/stageColor';
import { ensureStageTextContrast } from '../lib/stageTextContrast';
import { useHaptics } from '../hooks/useHaptics';
import { fitCompareColumns } from '../lib/compareColumns';
import { priorityIconName } from '../lib/prioritySymbol';
import AppPressable from '../components/AppPressable';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import EndFade from '../components/EndFade';
import LoadErrorState from '../components/LoadErrorState';
import LoadingState from '../components/LoadingState';
import CrewSuggestionStrip from '../components/CrewSuggestionStrip';
import CrewCompareSummary from '../components/CrewCompareSummary';
import { ArtistNameRuns, artistOpenActions } from '../components/ArtistName';

const ROW_HEADER_W = 128;
// The narrowest pick cell; cells grow to fill the width with whole columns.
const CELL_W = 76;
// The pinned set column and the scrolling pick cells are two separate views. The
// set cell has only a minimum height (one name line plus its caption lines,
// scaled with the capped font size); a taller cell is measured and the pick row
// takes the same height.
const ROW_H = 93;
// Wide screens: a wider set column holds time and stage on one line.
const WIDE_ROW_HEADER_W = 240;
const WIDE_ROW_H = 84;
function compareRowHeight(fontScale: number): number {
  return Math.ceil(ROW_H * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE));
}

function memberPickSummary(columns: { profileId: string; name: string; isMe: boolean }[], picks: Record<string, Priority | undefined>): string {
  return columns
    .map((c) => `${c.isMe ? 'You' : c.name}: ${picks[c.profileId] ? PRIORITY_SYMBOLS[picks[c.profileId]!].label : 'no pick'}`)
    .join(', ');
}

export default function CrewCompareScreen() {
  const t = useTokens();
  const styles = useStyles();
  const narrowRowHeight = compareRowHeight(useWindowDimensions().fontScale);
  const router = useRouter();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  // The set column and pick cells widen with the user's font scale (capped like the text) so a pill never spills into its neighbour.
  const { fontScale, width } = useWindowDimensions();
  const textScale = Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE);
  const twoPane = width >= 600;
  // The avatar and its gap, plus one caption line.
  const headerH = Math.ceil(30 + 18 * textScale);
  const minCellW = Math.round(CELL_W * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE));

  const user = useAuthStore((s) => s.user);
  const { status, crew: activeCrew, festivalName, hasCrews, retry: retryCrew } = useFestivalCrew();
  const crewError = useCrewStore((s) => s.error);

  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const setSelectedDay = useFestivalStore((s) => s.setSelectedDay);
  const festivals = useFestivalStore((s) => s.festivals);
  const selectFestival = useFestivalStore((s) => s.selectFestival);

  const festivalId = currentFestival?.id;
  const ready = status === 'ready';
  const readOnly = useFestivalReadOnly();
  const [sort, setSort] = useState<'time' | 'mix'>('time');
  // The hook reloads the profiles the grid reads once the crew and festival have settled.
  const { columns, rows, freeTogether, together, notThere, timeZone, alone, loading, refreshing, error, refresh } =
    useCrewCompare(sort, ready);
  // The wide set column must never push a member column off screen.
  const wideHeaderW = Math.round(WIDE_ROW_HEADER_W * textScale);
  const wide = twoPane && width - 2 * t.spacing[4] - columns.length * minCellW >= wideHeaderW;
  const rowHeaderW = wide ? wideHeaderW : Math.round(ROW_HEADER_W * textScale);
  const rowHeight = wide ? Math.ceil(WIDE_ROW_H * textScale) : narrowRowHeight;
  const { cellW, visible } = fitCompareColumns(width - 2 * t.spacing[4] - rowHeaderW, minCellW, columns.length);
  const maxScrollX = (columns.length - visible) * cellW;
  const { savePick } = usePicks();
  const { getDays, getStageColor, getStageName } = useFestival();

  const days = useMemo(() => getDays(), [getDays]);
  // The column headers sit in a sticky row; the grid's horizontal offset drives them on the native thread, so they never lag the cells.
  const [scrollX] = useState(() => new Animated.Value(0));
  const onGridScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }),
    [scrollX],
  );
  // The Add cell unmounts once the pick lands; the new pick cell takes screen-reader focus.
  const pickCellRefs = useRef(new Map<string, ComponentRef<typeof View>>());
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const key = pendingFocus.current;
    const node = key ? pickCellRefs.current.get(key) : undefined;
    if (!key || !node) return;
    pendingFocus.current = null;
    const handle = findNodeHandle(node);
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  }, [rows]);

  // Only rows taller than the minimum are stored, so the others never re-render the grid.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const measureRow = (setId: string, height: number) =>
    setHeights((prev) => {
      // Android rounds a minimum-height row to whole pixels, so less than 1 dp over is not a taller row.
      const tall = height - rowHeight >= 1 ? height : undefined;
      if (prev[setId] === tall) return prev;
      const next = { ...prev };
      if (tall === undefined) delete next[setId];
      else next[setId] = tall;
      return next;
    });

  // A failed refresh keeps a grid that already loaded; only an empty grid gets the full-screen error.
  useEffect(() => {
    // Toast once per error, not on every row-count change (error clears only when the next refresh starts).
    if (error && rows.length > 0) useUIStore.getState().showToast(error, { kind: 'error' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rows.length read at error time only
  }, [error]);

  const handleAdd = useCallback(
    (setId: string, artist: string, priority: Parameters<typeof savePick>[2], cellKey: string) => {
      if (!festivalId) return;
      pendingFocus.current = cellKey;
      // The Add cell unmounts once the pick lands, so the toast is what tells the user it worked.
      savePick(festivalId, setId, priority)
        .then(() => {
          haptics.success();
          useUIStore.getState().showToast(`Added ${artist} as ${priority ? PRIORITY_SYMBOLS[priority].label : 'a pick'}.`, { kind: 'success' });
        })
        .catch((err) => {
          pendingFocus.current = null;
          useUIStore
            .getState()
            .showToast(mapErrorToUserMessage(err, "Couldn't save your pick. Try again."), { kind: 'error' });
        });
    },
    [festivalId, savePick, haptics],
  );

  // Built before the early returns so the alone state keeps a way to reach another day.
  const dayChips =
    days.length > 1 ? (
      <View style={styles.daysWrap}>
        <Text style={styles.groupHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>Day</Text>
        <View accessibilityRole="radiogroup">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.daysContent}>
          {days.map((day) => {
            const active = day.index === selectedDay;
            return (
              <AppPressable
                key={day.index}
                style={styles.dayChip}
                onPress={() => setSelectedDay(day.index)}
                activeOpacity={0.7}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
              >
                <View style={[styles.dayChipBg, active && styles.dayChipBgActive]} pointerEvents="none" />
                <Text
                  style={[styles.dayText, active && styles.dayTextActive]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  textBreakStrategy="simple"
                >
                  {day.label ?? day.date}
                </Text>
              </AppPressable>
            );
          })}
        </ScrollView>
        </View>
      </View>
    ) : null;
  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      tintColor={t.colors.accent.aqua}
      colors={[t.colors.accent.aqua]}
      progressBackgroundColor={t.colors.bg.secondary}
    />
  );
  if (!user) {
    return (
      <Wrapper>
        <EmptyState
          icon="lock-closed"
          title={COPY.auth.signInRequired}
          message={signInTo('compare schedules')}
          action={{ label: COPY.auth.signIn, onPress: () => router.push('/(auth)/login') }}
        />
      </Wrapper>
    );
  }
  if (status === 'loading') {
    return (
      <Wrapper>
        <LoadingState label="Loading your crew…" />
      </Wrapper>
    );
  }
  if (status === 'error') {
    return (
      <Wrapper>
        <LoadErrorState
          title="Couldn't load your crew"
          message={crewError ?? 'Check your connection, then try again.'}
          action={{ label: 'Try again', onPress: retryCrew }}
        />
      </Wrapper>
    );
  }
  if (status === 'joining') {
    return (
      <Wrapper>
        <EmptyState
          icon="time-outline"
          title="Joining when you're back online"
          message="Your join is saved on this device. The crew opens once you reconnect."
        />
      </Wrapper>
    );
  }
  if (status === 'none' || !activeCrew) {
    return (
      <Wrapper>
        <EmptyState
          icon="people-outline"
          title={hasCrews ? noFestivalCrewCopy(festivalName).title : 'No crew yet'}
          message={
            hasCrews ? noFestivalCrewCopy(festivalName).description : 'Make a crew or join one with a code to plan together.'
          }
          action={{ label: 'Create or join a crew', onPress: () => router.navigate('/(tabs)/crew') }}
        />
      </Wrapper>
    );
  }
  if (loading) {
    return (
      <Wrapper>
        <LoadingState label="Loading crew picks…" />
      </Wrapper>
    );
  }
  // With everyone else Not going, keep the day chips so another day stays reachable.
  if (alone) {
    const copy = compareAloneCopy(currentFestival, days, festivals, festivalName);
    const { cta } = copy;
    return (
      <Wrapper>
        <ScrollView contentContainerStyle={styles.growFill} refreshControl={refreshControl}>
          {dayChips}
          <EmptyState
            icon="git-compare-outline"
            title={copy.title}
            message={copy.description}
            action={
              cta?.kind === 'open-festival'
                ? { label: cta.label, onPress: () => void selectFestival(cta.festivalId).catch(() => {}) }
                : cta
                  ? { label: cta.label, onPress: () => router.navigate('/(tabs)/crew') }
                  : undefined
            }
          />
        </ScrollView>
      </Wrapper>
    );
  }

  if (error && rows.length === 0) {
    return (
      <Wrapper>
        <LoadErrorState
          title="Couldn't load crew picks"
          message={error}
          action={{ label: 'Try again', onPress: () => void refresh() }}
        />
      </Wrapper>
    );
  }

  // Lives inside the vertical ScrollView so an open summary card or large text scrolls away instead of squeezing the grid.
  // The grid pins the day chips with its column header, so only the empty-day list header carries them.
  const renderListHeader = (withDayChips: boolean) => (
    <>
      <Text style={styles.crewLine} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {`${activeCrew.name} · ${festivalName}`}
      </Text>
      <View style={[styles.topWrap, twoPane && styles.topRow]}>
        <CrewSuggestionStrip title="Your crew is seeing, you're missing" style={twoPane ? styles.topCard : undefined} />
        <CrewCompareSummary
          style={twoPane ? styles.topCard : undefined}
          columns={columns}
          freeTogether={freeTogether}
          together={together}
          timeZone={timeZone}
        />
      </View>

      {withDayChips ? dayChips : null}
      {notThere.length > 0 ? (
        <Text style={styles.notThere} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`Not there ${days.find((d) => d.index === selectedDay)?.label ?? days.find((d) => d.index === selectedDay)?.date ?? 'this day'}: ${memberSummary(notThere.map((c) => c.name))}`}
        </Text>
      ) : null}
    </>
  );

  return (
    <Wrapper>
      {rows.length === 0 ? (
        // Refreshable empty state (F41): a crewmate's picks may still be syncing,
        // so let the user pull to re-fetch without leaving the screen.
        <ScrollView
          contentContainerStyle={[styles.growFill, { paddingBottom: Math.max(t.spacing[4], insets.bottom + t.spacing[2]) }]}
          refreshControl={refreshControl}
        >
          {renderListHeader(true)}
          <EmptyState
            icon="calendar-outline"
            title="No picks on this day yet"
            message="Switch days or have your crew add picks to see the overlap. Pull to refresh."
          />
        </ScrollView>
      ) : (
        // The set column is pinned: one vertical ScrollView holds a fixed left
        // column (set names) beside a horizontal ScrollView (member picks), so a
        // sideways scroll never hides which set a row is.
        <ScrollView
          style={styles.flex1}
          refreshControl={refreshControl}
          // Child 1 is the column header row; it pins while the sets scroll.
          stickyHeaderIndices={[1]}
          contentContainerStyle={{
            paddingBottom: Math.max(t.spacing[4], insets.bottom + t.spacing[2]),
          }}
        >
          {renderListHeader(false)}
          <View style={styles.stickyBlock}>
            {dayChips}
            <View style={styles.stickyHeader}>
              <AppPressable
                style={[styles.rowHeaderCell, styles.cornerCell, styles.cornerPad, { width: rowHeaderW, height: headerH }]}
                onPress={() => setSort(sort === 'time' ? 'mix' : 'time')}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Sort sets, ${sort === 'time' ? 'by time' : 'most picked'}`}
                accessibilityHint="Switches the order."
              >
                <Ionicons name="swap-vertical" size={t.iconSize.sm} color={t.colors.text.primary} />
                <Text style={styles.cornerText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {sort === 'time' ? 'By time' : 'Most picked'}
                </Text>
              </AppPressable>
              <View style={styles.headerClip}>
                <Animated.View
                  style={[styles.headerRow, { height: headerH, transform: [{ translateX: Animated.multiply(scrollX, -1) }] }]}
                >
                  {columns.map((col) => (
                    <View key={col.profileId} style={[styles.colHeader, { width: cellW }]}>
                      <Avatar name={col.name} size="xs" />
                      <Text
                        style={[styles.colHeaderText, { maxWidth: cellW - 8 }]}
                        numberOfLines={1}
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        {col.isMe ? 'You' : col.name}
                      </Text>
                    </View>
                  ))}
                </Animated.View>
              </View>
              {/* Both fades sit outside the clip: half of each lies over the corner cell's empty end or the right margin, so the first and last names stay readable. */}
              {maxScrollX > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      left: t.spacing[4] + rowHeaderW - t.spacing[8] / 2,
                      opacity: scrollX.interpolate({ inputRange: [0, cellW], outputRange: [0, 1], extrapolate: 'clamp' }),
                    },
                  ]}
                >
                  <EndFade side="left" visible chevron bottom={t.spacing[2]} />
                </Animated.View>
              ) : null}
              {maxScrollX > 0 ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      opacity: scrollX.interpolate({
                        inputRange: [maxScrollX - cellW, maxScrollX],
                        outputRange: [1, 0],
                        extrapolate: 'clamp',
                      }),
                    },
                  ]}
                >
                  <EndFade visible chevron bottom={t.spacing[2]} />
                </Animated.View>
              ) : null}
            </View>
          </View>
          <View style={styles.gridWrap}>
            <View style={styles.pinnedColumn}>
              {rows.map(({ set, picks, pickers: pickedBy }) => {
                const name = artistDisplayName(set, currentFestival?.b2bSeparator);
                const stageName = getStageName(set.stageId);
                const stageColor = ensureStageTextContrast(
                  safeStageColor(getStageColor(set.stageId), t.colors.text.muted),
                  t.colors.bg.primary,
                );
                const timeRange = set.startTime
                  ? set.endTime
                    ? `${formatTime(set.startTime)} – ${formatTime(set.endTime)}`
                    : formatTime(set.startTime)
                  : 'TBA';
                return (
                  <AppPressable
                    key={set.id}
                    style={[
                      styles.rowHeaderCell,
                      styles.gridRowHeight,
                      styles.setCell,
                      wide && styles.setCellWide,
                      { width: rowHeaderW, minHeight: rowHeight },
                    ]}
                    onLayout={(e) => measureRow(set.id, e.nativeEvent.layout.height)}
                    onPress={() => router.push(`/set/${set.id}`)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    // One summary per row: every member's pick, so the row reads as a unit.
                    accessibilityLabel={`${[name, timeRange, stageName].filter(Boolean).join(', ')}. ${pickedBy} of ${columns.length} picked. ${memberPickSummary(columns, picks)}`}
                    accessibilityHint="Opens the set."
                    {...artistOpenActions(set, currentFestival?.b2bSeparator)}
                  >
                    <View style={styles.rowHeaderText}>
                      <Text style={styles.setArtist} numberOfLines={wide ? 2 : 3} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        <ArtistNameRuns set={set} separator={currentFestival?.b2bSeparator} />
                      </Text>
                      <Text style={styles.setTime} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {timeRange}
                        {wide && stageName ? <Text style={{ color: stageColor }}>{` · ${stageName}`}</Text> : null}
                      </Text>
                      <Text style={styles.setTime} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {pickedBy} of {columns.length} picked
                      </Text>
                      {!wide && stageName ? (
                        <Text
                          style={[styles.setTime, { color: stageColor }]}
                          numberOfLines={1}
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                        >
                          {stageName}
                        </Text>
                      ) : null}
                    </View>
                  </AppPressable>
                );
              })}
            </View>
            <Animated.ScrollView
              horizontal
              showsHorizontalScrollIndicator
              style={styles.gridScroll}
              snapToInterval={cellW}
              decelerationRate="fast"
              scrollEventThrottle={16}
              onScroll={onGridScroll}
            >
              <View>
                {rows.map(({ set, picks, topPriority }) => (
                  <View key={set.id} style={[styles.gridRow, styles.gridRowHeight, { height: heights[set.id] ?? rowHeight }]}>
                    {columns.map((col) => {
                      const p = picks[col.profileId];
                      if (!p && col.isMe && !readOnly) {
                        const artist = artistDisplayName(set, currentFestival?.b2bSeparator);
                        return (
                          <AppPressable
                            key={col.profileId}
                            style={[styles.cell, styles.addCell, { width: cellW, height: heights[set.id] ?? rowHeight }]}
                            onPress={() => handleAdd(set.id, artist, topPriority, `${set.id}:${col.profileId}`)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel={`Add ${artist} as ${PRIORITY_SYMBOLS[topPriority].label}`}
                          >
                            <Ionicons name="add-circle-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                            <Text style={styles.addText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                              Add
                            </Text>
                          </AppPressable>
                        );
                      }
                      // The row label already names every pick; your own cell stays a stop because Add hands focus to it.
                      const spoken = !!p && col.isMe;
                      return (
                        <View
                          key={col.profileId}
                          ref={(node) => {
                            const key = `${set.id}:${col.profileId}`;
                            if (node && p) pickCellRefs.current.set(key, node);
                            else pickCellRefs.current.delete(key);
                          }}
                          style={[styles.cell, { width: cellW }]}
                          accessible={spoken}
                          importantForAccessibility={spoken ? 'yes' : 'no-hide-descendants'}
                          accessibilityElementsHidden={!spoken}
                          accessibilityLabel={
                            spoken
                              ? `${col.name}: ${PRIORITY_SYMBOLS[p].label} for ${artistDisplayName(set, currentFestival?.b2bSeparator)}`
                              : undefined
                          }
                        >
                          {p ? (
                            <View
                              style={[
                                styles.pill,
                                {
                                  // Filled coral is reserved for SOS, so Must is a coral outline (as on web).
                                  backgroundColor:
                                    p === 'must'
                                      ? 'transparent'
                                      : p === 'want-to-see'
                                        ? t.colors.priority.want
                                        : t.colors.priority.maybe,
                                  borderColor: p === 'must' ? t.colors.priority.must : 'transparent',
                                },
                              ]}
                            >
                              <Ionicons
                                name={priorityIconName(p)}
                                size={t.iconSize.xs}
                                color={p === 'must' ? t.colors.priority.must : t.colors.text.onLightAccent}
                              />
                              <Text
                                style={[styles.pillText, p === 'must' && { color: t.colors.text.primary }]}
                                numberOfLines={1}
                                maxFontSizeMultiplier={MAX_FONT_SCALE}
                              >
                                {PRIORITY_LABEL[p]}
                              </Text>
                            </View>
                          ) : (
                            <Text style={styles.dash} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                              —
                            </Text>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            </Animated.ScrollView>
          </View>
        </ScrollView>
      )}
    </Wrapper>
  );
}

function Wrapper({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      {/* iOS 26 pops on a right swipe anywhere, which would steal the grid's sideways scroll. The edge swipe still goes back. */}
      <Stack.Screen options={{ title: 'Compare schedules', headerShown: true, fullScreenGestureEnabled: false }} />
      {children}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  groupHeading: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[1],
  },
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  flex1: {
    flex: 1,
  },
  growFill: {
    flexGrow: 1,
  },
  daysWrap: {
    paddingTop: t.spacing[2],
    paddingBottom: t.spacing[1],
  },
  daysContent: {
    paddingHorizontal: t.spacing[4],
    gap: t.spacing[2],
  },
  dayChip: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    // WCAG 2.5.5 / 2.5.8 minimum 44x44px (F36) — matches (tabs)/index.tsx dayChip.
    minHeight: 44,
    justifyContent: 'center',
  },
  dayChipBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  dayChipBgActive: {
    backgroundColor: t.colors.accent.aqua,
    borderColor: t.colors.accent.aqua,
  },
  dayText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  dayTextActive: {
    color: t.colors.text.onLightAccent,
  },
  topWrap: {
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
  },
  topCard: {
    flex: 1,
  },
  notThere: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
  },
  addCell: {
    gap: 2,
  },
  addText: {
    ...typeStyle('caption', 700),
    color: t.colors.accent.aqua,
  },
  gridWrap: {
    flexDirection: 'row',
  },
  // Pinned set-name column: opaque so pick cells never show through it.
  pinnedColumn: {
    paddingLeft: t.spacing[4],
    backgroundColor: t.colors.bg.primary,
  },
  // The margin sits outside the scroll, so the last offset is a whole number of columns.
  gridScroll: {
    marginRight: t.spacing[4],
  },
  stickyBlock: {
    backgroundColor: t.colors.bg.primary,
  },
  stickyHeader: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.primary,
    paddingBottom: t.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border.default,
  },
  cornerPad: {
    marginLeft: t.spacing[4],
  },
  headerClip: {
    flex: 1,
    marginRight: t.spacing[4],
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  cornerCell: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: t.spacing[1],
  },
  gridRowHeight: {
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.colors.border.default,
  },
  setCell: {
    paddingVertical: t.spacing[2] - 2,
  },
  setCellWide: {
    paddingVertical: t.spacing[1] / 2,
  },
  cornerText: {
    ...typeStyle('caption', 700),
    color: t.colors.text.primary,
  },
  colHeader: {
    alignItems: 'center',
    gap: t.spacing[1],
  },
  colHeaderText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowHeaderCell: {
    paddingRight: t.spacing[3],
  },
  rowHeaderText: {
    gap: 2,
  },
  crewLine: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
  },
  setArtist: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  setTime: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    fontVariant: ['tabular-nums'],
  },
  cell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    minWidth: 52,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: t.spacing[1],
  },
  pillText: {
    ...typeStyle('caption', 700),
    color: t.colors.text.onLightAccent,
  },
  dash: {
    ...typeStyle('body'),
    color: t.colors.text.muted,
  },
}));
