import { View, Text, TextInput } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SCHEDULE_VIEWS, type ScheduleView } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import SegmentedControl from '../SegmentedControl';
import type { Dispatch, SetStateAction } from 'react';
import { useStyles } from './styles';

// Cards and Timeline swap under the tab header. Grid is a pushed route with its own chrome: its
// segment opens it and leaves the stored view alone, so Back returns to Cards or Timeline.
const VIEW_OPTIONS: readonly { value: ScheduleView; label: string }[] = SCHEDULE_VIEWS.map((v) => ({
  value: v.key,
  label: v.label,
}));

// With no set times there is no grid to open and nothing for the timeline to lay out,
// so Grid is left out, Timeline is inert and Cards shows.
const UNTIMED_OPTIONS = VIEW_OPTIONS.filter((o) => o.value !== 'grid').map((o) => ({
  ...o,
  disabled: o.value === 'timeline',
}));

interface ScheduleViewSwitcherProps {
  /** No set has a time: only Cards can show the lineup, so Timeline is disabled. */
  timesNotOut: boolean;
  filtersActive: boolean;
  filtersOpen: boolean;
  hPad: number;
  revealControls: () => void;
  /** The search row stands in for the heading, segments and icons. */
  searchOpen: boolean;
  searchQuery: string;
  setScheduleView: (view: ScheduleView | null) => void;
  setSearchQuery: (query: string) => void;
  setShowFilters: Dispatch<SetStateAction<boolean>>;
  setShowSearch: Dispatch<SetStateAction<boolean>>;
  showSearch: boolean;
  viewMode: "timeline" | "cards";
}

export default function ScheduleViewSwitcher({
  timesNotOut,
  filtersActive,
  filtersOpen,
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
  if (searchOpen) {
    return (
      <View style={[styles.searchBar, { paddingHorizontal: hPad }]}>
        <View style={styles.searchRow}>
          <Ionicons name="search" size={t.iconSize.sm} color={t.colors.text.placeholder} />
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
      </View>
    );
  }
  return (
  <View style={[styles.viewSwitcher, { paddingHorizontal: hPad }]}>
    {/* No now-indicator here: it crowded the row and truncated the
        Timeline/Cards labels on narrow phones. The real now/next surface is
        NowNextStrip above (shown only when a pick is actually live). */}
    <View style={styles.switcherFlex}>
      <SegmentedControl
        options={timesNotOut ? UNTIMED_OPTIONS : VIEW_OPTIONS}
        value={viewMode}
        onChange={(view) => (view === 'grid' ? router.push('/grid') : setScheduleView(view))}
        accessibilityLabel={COPY.grid.scheduleView}
      />
    </View>
    <AppPressable
      style={styles.toggleButton}
      onPress={toggleSearch}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={COPY.schedule.searchShow}
    >
      <Ionicons name="search" size={t.iconSize.action} color={t.colors.text.secondary} />
    </AppPressable>
    <AppPressable
      style={[styles.toggleButton, filtersOpen && styles.toggleButtonActive]}
      onPress={() => {
        if (!filtersOpen) revealControls();
        setShowFilters((v) => !v);
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded: filtersOpen }}
      accessibilityLabel={filtersOpen ? COPY.schedule.filtersHide : COPY.schedule.filtersShow}
    >
      <Ionicons
        name="options-outline"
        size={t.iconSize.action}
        color={filtersOpen ? t.colors.accent.aqua : t.colors.text.secondary}
      />
      {filtersActive ? <View style={styles.toggleDot} /> : null}
    </AppPressable>
  </View>
  );
}
