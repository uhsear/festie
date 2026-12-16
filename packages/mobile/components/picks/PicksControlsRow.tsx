import { View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { type PicksGroupMode } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useTokens, useLargeText, typeStyle, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { useHaptics } from '../../hooks/useHaptics';
import type { Dispatch, SetStateAction } from 'react';
import { useStyles } from './styles';

interface PicksControlsRowProps {
  activePlanList: 'reminders' | 'notes' | null;
  groupMode: PicksGroupMode;
  myDayMode: boolean;
  search: string;
  searchOpen: boolean;
  setGroupModeHaptic: (mode: PicksGroupMode | "myday") => void;
  setSearch: (q: string) => void;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
}

export default function PicksControlsRow({
  activePlanList,
  groupMode,
  myDayMode,
  search,
  searchOpen,
  setGroupModeHaptic,
  setSearch,
  setSearchOpen,
}: PicksControlsRowProps) {
  const styles = useStyles();
  const t = useTokens();
  const haptics = useHaptics();
  const largeText = useLargeText();
  const renderMode = (mode: 'day' | 'priority' | 'myday') => {
    const activeMode = activePlanList ? false : mode === 'myday' ? myDayMode : !myDayMode && groupMode === mode;
    return (
        <AppPressable
          key={mode}
          style={[styles.segmentBtn, largeText && styles.segmentBtnLarge, activeMode && styles.segmentBtnActive]}
          onPress={() => setGroupModeHaptic(mode)}
          accessibilityRole={mode === 'myday' ? 'button' : 'radio'}
          accessibilityState={{ selected: activeMode }}
          accessibilityLabel={
            mode === 'day' ? 'Group by day' : mode === 'priority' ? 'Group by priority' : 'Show my day'
          }
        >
          <Ionicons
            name={mode === 'day' ? 'calendar-clear-outline' : mode === 'priority' ? 'flag-outline' : 'time-outline'}
            size={t.iconSize.xs}
            color={activeMode ? t.colors.accent.aqua : t.colors.text.muted}
          />
          <Text
            style={[styles.segmentText, activeMode && styles.segmentTextActive]}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {mode === 'day' ? 'By day' : mode === 'priority' ? 'By priority' : COPY.myDay.name}
          </Text>
        </AppPressable>
    );
  };
  return (
<View>
<Text style={{ ...typeStyle('caption', 600), color: t.colors.text.secondary, marginBottom: t.spacing[1] }} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
  Group picks by
</Text>
<View style={styles.controlsRow}>
  <View style={[styles.segment, largeText && styles.segmentLarge]}>
    {/* My day is a view, not a grouping, so only By day and By priority form the radio group. */}
    <View
      style={[styles.segmentGroup, largeText && styles.segmentGroupLarge]}
      accessibilityRole="radiogroup"
    >
      {(['day', 'priority'] as const).map(renderMode)}
    </View>
    {renderMode('myday')}
  </View>
  <AppPressable
    style={[styles.iconControl, (searchOpen || search.length > 0) && styles.iconControlActive]}
    onPress={() => {
      haptics.tap();
      if (searchOpen) setSearch('');
      setSearchOpen((v) => !v);
    }}
    accessibilityRole="button"
    accessibilityState={{ expanded: searchOpen }}
    accessibilityLabel={searchOpen ? 'Hide search' : 'Search my picks'}
  >
    <Ionicons
      name="search"
      size={t.iconSize.sm}
      color={searchOpen || search.length > 0 ? t.colors.accent.aqua : t.colors.text.muted}
    />
  </AppPressable>
</View>
</View>
  );
}
