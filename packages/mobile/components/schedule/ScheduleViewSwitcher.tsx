import { View, Text, TextInput } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SCHEDULE_VIEWS, type ScheduleView } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import SegmentedControl, { type SegmentOption } from '../SegmentedControl';
import type { Dispatch, ReactElement, SetStateAction } from 'react';
import { useStyles } from './styles';

// Cards and Timeline swap under the tab header. Grid is a pushed route with its own chrome: its
// segment opens it and leaves the stored view alone, so Back returns to Cards or Timeline.
const VIEW_OPTIONS: readonly SegmentOption<ScheduleView>[] = SCHEDULE_VIEWS.map((v) => ({
  value: v.key,
  label: v.label,
  momentary: v.key === 'grid',
}));

interface ScheduleViewSwitcherProps {
  /** No set has a time: only Cards can show the lineup, so a search button replaces the segments. */
  timesNotOut: boolean;
  filtersActive: boolean;
  filtersOpen: boolean;
  /** The filter panel has a row to show; without one there is no filter icon. */
  hasFilterPanel: boolean;
  hPad: number;
  revealControls: () => void;
  /** The search row stands in for the segments and icons. */
  searchOpen: boolean;
  searchQuery: string;
  setScheduleView: (view: ScheduleView | null) => void;
  setSearchQuery: (query: string) => void;
  setShowFilters: Dispatch<SetStateAction<boolean>>;
  setShowSearch: Dispatch<SetStateAction<boolean>>;
  showSearch: boolean;
  viewMode: "timeline" | "cards";
  /** Caps the row, so its controls do not stretch across a wide screen. */
  wide: boolean;
  /** The day chips, when they share this row; null when they have their own row below. */
  dayChips: ReactElement | null;
}

export default function ScheduleViewSwitcher({
  timesNotOut,
  filtersActive,
  filtersOpen,
  hasFilterPanel,
  hPad,
  revealControls,
  searchOpen,
  searchQuery,
  setScheduleView,
  setSearchQuery,
  setShowFilters,
  setShowSearch,
  showSearch,
  viewMode,
  wide,
  dayChips,
}: ScheduleViewSwitcherProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
  const toggleSearch = () => {
    if (searchOpen) {
      // searchOpen stays true while a query is present, so closing must also clear the query.
      setSearchQuery('');
      setShowSearch(false);
    } else {
      revealControls();
      setShowSearch(true);
    }
  };
  // A query restored from the store opens the field with showSearch off: set it on the first edit, or
  // emptying the text would close the row and drop the keyboard.
  const editQuery = (query: string) => {
    setShowSearch(true);
    setSearchQuery(query);
  };
  const rowCap = wide && (dayChips ? styles.rowCapWithDays : styles.rowCap);
  // The key keeps the chips mounted, with their measured widths and scroll, when search opens or closes.
  const daySlot = dayChips ? (
    <View key="days" style={styles.daySlot}>
      {dayChips}
    </View>
  ) : null;
  if (searchOpen) {
    return (
      <View style={[styles.searchBar, { paddingHorizontal: hPad }, rowCap]}>
        <View style={styles.searchRow}>
          <Ionicons name="search" size={t.iconSize.sm} color={t.colors.text.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          {/* Raw TextInput on purpose: the searchRow owns the border, icon and clear button, so TextField's own row would double them. */}
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={editQuery}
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
              onPress={() => editQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={13}
            >
              <Ionicons name="close-circle" size={t.iconSize.action} color={t.colors.text.muted} />
            </AppPressable>
          ) : null}
        </View>
        <AppPressable
          style={styles.searchCancel}
          onPress={toggleSearch}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={COPY.schedule.searchHide}
        >
          <Text style={styles.searchCancelText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Cancel
          </Text>
        </AppPressable>
        {daySlot}
      </View>
    );
  }
  return (
  <View style={[styles.viewSwitcher, timesNotOut && styles.viewSwitcherUntimed, { paddingHorizontal: hPad }, rowCap]}>
    {/* No now-indicator here: it crowded the row and truncated the
        Timeline/Cards labels on narrow phones. The real now/next surface is
        NowNextStrip above (shown only when a pick is actually live). */}
    {timesNotOut ? null : (
    <View style={[styles.switcherFlex, dayChips && styles.switcherWithDays]}>
      <SegmentedControl
        options={VIEW_OPTIONS}
        value={viewMode}
        onChange={(view) => (view === 'grid' ? router.push('/grid') : setScheduleView(view))}
        accessibilityLabel={COPY.grid.scheduleView}
        showHeading={false} // Cards, Timeline and Grid name the switch themselves; a heading costs the lineup a row.
      />
    </View>
    )}
    {daySlot}
    <AppPressable
      style={timesNotOut ? styles.searchRow : styles.toggleButton}
      onPress={toggleSearch}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={COPY.schedule.searchShow}
    >
      {timesNotOut ? (
        <>
          <Ionicons name="search" size={t.iconSize.sm} color={t.colors.text.placeholder} />
          <Text
            style={[styles.searchInput, { color: t.colors.text.placeholder }]}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {COPY.schedule.searchPlaceholder}
          </Text>
        </>
      ) : (
        <Ionicons name="search" size={t.iconSize.action} color={t.colors.text.secondary} />
      )}
    </AppPressable>
    {hasFilterPanel ? (
    <AppPressable
      style={[styles.toggleButton, timesNotOut && styles.toggleButtonLevel, filtersOpen && styles.toggleButtonActive]}
      onPress={() => {
        // An active filter holds the panel open, so there is nothing to toggle: only bring it into view.
        if (filtersActive) {
          revealControls();
          return;
        }
        if (!filtersOpen) revealControls();
        setShowFilters((v) => !v);
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded: filtersOpen }}
      accessibilityLabel={
        filtersActive ? COPY.schedule.filtersLocked : filtersOpen ? COPY.schedule.filtersHide : COPY.schedule.filtersShow
      }
    >
      <Ionicons
        name="options-outline"
        size={t.iconSize.action}
        color={filtersOpen ? t.colors.accent.aqua : t.colors.text.secondary}
      />
      {filtersActive ? <View style={styles.toggleDot} /> : null}
    </AppPressable>
    ) : null}
  </View>
  );
}
