import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  View,
  Text,
  ScrollView,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useFestivalCrew, useCrewCompare, useFestival, usePicks } from '@festie/shared/hooks';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { artistDisplayName, compareAloneCopy, formatTime, memberSummary, noFestivalCrewCopy, pluralize } from '@festie/shared/utils';
import type { Priority } from '@festie/shared/types';
import { COPY, PRIORITY_LABEL, PRIORITY_SYMBOLS, signInTo } from '@festie/shared/constants';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { safeStageColor } from '../lib/stageColor';
import { ensureStageTextContrast } from '../lib/stageTextContrast';
import { useHaptics } from '../hooks/useHaptics';
import { priorityIconName } from '../lib/prioritySymbol';
import AppPressable from '../components/AppPressable';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import LoadErrorState from '../components/LoadErrorState';
import LoadingState from '../components/LoadingState';
import CrewSuggestionStrip from '../components/CrewSuggestionStrip';
import CrewCompareSummary from '../components/CrewCompareSummary';
import { ArtistNameRuns, artistOpenActions } from '../components/ArtistName';

const ROW_HEADER_W = 168;
const CELL_W = 76;
// Equal heights keep the pinned set column and the scrolling pick cells aligned
// row for row (they render in two separate views). The row grows with the
// system font scale (capped at MAX_FONT_SCALE) so two lines of artist name plus
// the time, picked-count and stage lines never spill into the next row.
const HEADER_H = 64;
const ROW_H = 112;
const ROW_H_PER_SCALE = 100;
function compareRowHeight(fontScale: number): number {
  return Math.max(ROW_H, Math.ceil(ROW_H_PER_SCALE * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE)));
}

function memberPickSummary(columns: { profileId: string; name: string; isMe: boolean }[], picks: Record<string, Priority | undefined>): string {
  return columns
    .map((c) => `${c.isMe ? 'You' : c.name}: ${picks[c.profileId] ? PRIORITY_SYMBOLS[picks[c.profileId]!].label : 'no pick'}`)
    .join(', ');
}

export default function CrewCompareScreen() {
  const t = useTokens();
  const styles = useStyles();
  const rowHeight = compareRowHeight(useWindowDimensions().fontScale);
  const router = useRouter();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  // Pick cells widen with the user's font scale (capped like the text) so a pill never spills into its neighbour.
  const { fontScale } = useWindowDimensions();
  const cellW = Math.round(CELL_W * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE));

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
  const [sort, setSort] = useState<'time' | 'mix'>('time');
  // The hook reloads the profiles the grid reads once the crew and festival have settled.
  const { columns, rows, freeTogether, split, together, notThere, timeZone, alone, loading, refreshing, error, refresh } =
    useCrewCompare(sort, ready);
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

  // Lives inside the vertical ScrollView so a long Split/Together list or large text scrolls away instead of squeezing the grid.
  // The grid pins the day chips with its column header, so only the empty-day list header carries them.
  const renderListHeader = (withDayChips: boolean) => (
    <>
      <Text style={styles.crewLine} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {`${activeCrew.name} · ${festivalName} · ${pluralize(columns.length, 'member')}`}
      </Text>
      <View style={styles.topWrap}>
        <CrewSuggestionStrip title="Your crew is seeing, you're missing" />
        <CrewCompareSummary
          columns={columns}
          freeTogether={freeTogether}
          split={split}
          together={together}
          timeZone={timeZone}
        />
      </View>

      {/* Day selector + sort */}
      {withDayChips ? dayChips : null}
      {notThere.length > 0 ? (
        <Text style={styles.notThere} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {`Not there ${days.find((d) => d.index === selectedDay)?.label ?? days.find((d) => d.index === selectedDay)?.date ?? 'this day'}: ${memberSummary(notThere.map((c) => c.name))}`}
        </Text>
      ) : null}
      {columns.length > 2 ? (
        <Text style={styles.notThere} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Swipe the grid sideways for more members.
        </Text>
      ) : null}
      <View style={styles.sortRow} accessibilityRole="radiogroup">
        <Text style={styles.sortLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Sort by
        </Text>
        {(
          [
            ['time', 'Time'],
            ['mix', 'Most picked'],
          ] as const
        ).map(([key, label]) => {
          const active = sort === key;
          return (
            <AppPressable
              key={key}
              style={styles.dayChip}
              onPress={() => setSort(key)}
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
                {label}
              </Text>
            </AppPressable>
          );
        })}
      </View>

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
              <View style={[styles.rowHeaderCell, styles.cornerCell, styles.cornerPad]}>
                <Text style={styles.cornerText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Set
                </Text>
              </View>
              <View style={styles.headerClip}>
                <Animated.View style={[styles.headerRow, { transform: [{ translateX: Animated.multiply(scrollX, -1) }] }]}>
                  {columns.map((col) => (
                    <View key={col.profileId} style={[styles.colHeader, { width: cellW }]}>
                      <Avatar name={col.name} size="xs" />
                      <Text style={styles.colHeaderText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {col.isMe ? 'You' : col.name}
                      </Text>
                      <View style={[styles.colBar, { backgroundColor: col.color }]} />
                    </View>
                  ))}
                </Animated.View>
              </View>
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
                    style={[styles.rowHeaderCell, styles.gridRowHeight, { height: rowHeight }]}
                    onPress={() => router.push(`/set/${set.id}`)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    // One summary per row: every member's pick, so the row reads as a unit.
                    accessibilityLabel={`${[name, timeRange, stageName].filter(Boolean).join(', ')}. ${pickedBy} of ${columns.length} picked. ${memberPickSummary(columns, picks)}`}
                    accessibilityHint="Opens the set."
                    {...artistOpenActions(set, currentFestival?.b2bSeparator)}
                  >
                    <View style={styles.rowHeaderText}>
                      <Text style={styles.setArtist} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        <ArtistNameRuns set={set} separator={currentFestival?.b2bSeparator} />
                      </Text>
                      <Text style={styles.setTime} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {timeRange}
                      </Text>
                      <Text style={styles.setTime} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {pickedBy} of {columns.length} picked
                      </Text>
                      {stageName ? (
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
              contentContainerStyle={styles.gridScroll}
              scrollEventThrottle={16}
              onScroll={onGridScroll}
            >
              <View>
                {rows.map(({ set, picks, topPriority }) => (
                  <View key={set.id} style={[styles.gridRow, styles.gridRowHeight, { height: rowHeight }]}>
                    {columns.map((col) => {
                      const p = picks[col.profileId];
                      if (!p && col.isMe) {
                        const artist = artistDisplayName(set, currentFestival?.b2bSeparator);
                        return (
                          <AppPressable
                            key={col.profileId}
                            style={[styles.cell, styles.addCell, { width: cellW, height: rowHeight }]}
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
                      return (
                        <View
                          key={col.profileId}
                          ref={(node) => {
                            const key = `${set.id}:${col.profileId}`;
                            if (node && p) pickCellRefs.current.set(key, node);
                            else pickCellRefs.current.delete(key);
                          }}
                          style={[styles.cell, { width: cellW }]}
                          // Empty cells are not swipe stops: the row label counts picks.
                          accessible={!!p}
                          importantForAccessibility={p ? 'yes' : 'no-hide-descendants'}
                          accessibilityElementsHidden={!p}
                          // Preserve the table relation (member × set → pick) for
                          // screen readers; without a label the cell reads as empty.
                          accessibilityLabel={
                            p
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
                          ) : null}
                          {p ? (
                            // The header row scrolls away in long lists, so each pick carries its member colour.
                            <View style={[styles.cellDot, { backgroundColor: col.color }]} />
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
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: 'Compare schedules',
          presentation: 'modal',
          headerShown: true,
          headerStyle: { backgroundColor: t.colors.bg.secondary },
          headerTintColor: t.colors.text.primary,
        }}
      />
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
  sortLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  daysWrap: {
    paddingVertical: t.spacing[3],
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
    paddingTop: t.spacing[3],
  },
  notThere: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[2],
  },
  sortRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: t.spacing[2],
    alignItems: 'center',
    paddingHorizontal: t.spacing[4],
    gap: t.spacing[2],
    paddingBottom: t.spacing[2],
  },
  colBar: {
    height: 3,
    width: CELL_W - 24,
    borderRadius: 2,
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
  gridScroll: {
    paddingRight: t.spacing[4],
  },
  stickyBlock: {
    backgroundColor: t.colors.bg.primary,
  },
  stickyHeader: {
    flexDirection: 'row',
    backgroundColor: t.colors.bg.primary,
  },
  cornerPad: {
    marginLeft: t.spacing[4],
  },
  headerClip: {
    flex: 1,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: HEADER_H,
  },
  cornerCell: {
    justifyContent: 'flex-end',
    height: HEADER_H,
  },
  gridRowHeight: {
    justifyContent: 'center',
  },
  cornerText: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textTransform: 'uppercase',
  },
  colHeader: {
    width: CELL_W,
    alignItems: 'center',
    gap: t.spacing[1],
  },
  colHeaderText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    maxWidth: CELL_W - 8,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowHeaderCell: {
    width: ROW_HEADER_W,
    paddingRight: t.spacing[3],
  },
  rowHeaderText: {
    gap: 2,
  },
  cellDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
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
    width: CELL_W,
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
