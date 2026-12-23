import { View } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SCHEDULE_VIEWS, type ScheduleView } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useTokens } from '../../hooks/useTokens';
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
  searchOpen: boolean;
  setScheduleView: (view: ScheduleView | null) => void;
  setSearchQuery: (query: string) => void;
  setShowFilters: Dispatch<SetStateAction<boolean>>;
  setShowSearch: Dispatch<SetStateAction<boolean>>;
  viewMode: "timeline" | "cards";
}

export default function ScheduleViewSwitcher({
  timesNotOut,
  filtersActive,
  filtersOpen,
  hPad,
  revealControls,
  searchOpen,
  setScheduleView,
  setSearchQuery,
  setShowFilters,
  setShowSearch,
  viewMode,
}: ScheduleViewSwitcherProps) {
  const styles = useStyles();
  const t = useTokens();
  const router = useRouter();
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
      style={[styles.toggleButton, searchOpen && styles.toggleButtonActive]}
      // searchOpen stays true while a query is present (searchOpen = showSearch
      // || search.length > 0), so merely toggling showSearch can't close an
      // active search — the panel re-opens itself. Closing must also CLEAR the
      // query so the X reliably collapses the bar.
      onPress={() => {
        if (searchOpen) {
          setSearchQuery('');
          setShowSearch(false);
        } else {
          revealControls();
          setShowSearch(true);
        }
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded: searchOpen }}
      accessibilityLabel={searchOpen ? COPY.schedule.searchHide : COPY.schedule.searchShow}
    >
      {/* When the search bar is open a search icon inside the field already
          serves as the affordance — switch the header trigger to a close icon
          so the two search icons don't appear simultaneously on screen. */}
      <Ionicons
        name={searchOpen ? 'close' : 'search'}
        size={t.iconSize.action}
        color={searchOpen ? t.colors.accent.aqua : t.colors.text.secondary}
      />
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
