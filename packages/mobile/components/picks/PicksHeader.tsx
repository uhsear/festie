import { View, ScrollView } from 'react-native';
import AppPressable from '../AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useFestivalEnded } from '@festie/shared/hooks';
import { useTokens } from '../../hooks/useTokens';
import GuestPicksBanner from '../GuestPicksBanner';
import RateNightBanner from '../RateNightBanner';
import LockscreenStaleBanner from '../LockscreenStaleBanner';
import ClashCards from '../ClashCards';
import MarkedNoSet from '../MarkedNoSet';
import EndFade, { useScrollMore } from '../EndFade';
import type { Dispatch, ReactElement, SetStateAction } from 'react';
import { useStyles } from './styles';
import type { User } from '@festie/shared/types';
import type { ConflictGroup } from '@festie/shared/utils';

interface PicksHeaderProps {
  conflictGroups: ConflictGroup[];
  controlsRow: ReactElement | null;
  days: { index: number; date: string; label?: string; }[];
  noPicks: boolean;
  optionsActive: boolean;
  optionsOpen: boolean;
  orderRow: ReactElement | null;
  pickCount: number;
  refreshErrorBanner: ReactElement | null;
  searchField: ReactElement | null;
  setClashY: Dispatch<SetStateAction<number | null>>;
  summaryRow: ReactElement | null;
  toggleOptions: () => void;
  user: User | null;
}

// Mounted only while there are chips, so the edge fades start fresh for each festival.
function SummaryChips({ summaryRow }: { summaryRow: ReactElement }) {
  const styles = useStyles();
  const { more, less, scrollProps } = useScrollMore();
  return (
    <View style={styles.chipScroll}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        {...scrollProps}
      >
        {summaryRow}
      </ScrollView>
      <EndFade side="left" visible={less} chevron />
      <EndFade visible={more} chevron />
    </View>
  );
}

export default function PicksHeader({
  conflictGroups,
  controlsRow,
  days,
  noPicks,
  optionsActive,
  optionsOpen,
  orderRow,
  pickCount,
  refreshErrorBanner,
  searchField,
  setClashY,
  summaryRow,
  toggleOptions,
  user,
}: PicksHeaderProps) {
  const styles = useStyles();
  const t = useTokens();
  // Once the festival is over there is nothing to decide, and a Keep would drop picks from the user's history.
  const ended = useFestivalEnded();
  const optionsTinted = optionsOpen || optionsActive;
  return (
<View>
  {refreshErrorBanner}
  {!user ? <GuestPicksBanner pickCount={pickCount} /> : null}
  {summaryRow ? (
    <View style={styles.chipRow}>
      <SummaryChips summaryRow={summaryRow} />
      {controlsRow ? (
        <AppPressable
          style={[styles.iconControl, optionsTinted && styles.iconControlActive]}
          onPress={toggleOptions}
          accessibilityRole="button"
          accessibilityState={{ expanded: optionsOpen }}
          accessibilityLabel={`${optionsOpen ? 'Hide' : 'Show'} list options${optionsActive ? ', active' : ''}`}
        >
          <Ionicons
            name="options-outline"
            size={t.iconSize.md}
            color={optionsTinted ? t.colors.accent.aqua : t.colors.text.secondary}
          />
        </AppPressable>
      ) : null}
    </View>
  ) : null}
  {/* With no picks there is no filter icon, so an open search stays on screen. */}
  {optionsOpen || !controlsRow ? (
    <>
      {controlsRow}
      {orderRow}
      {searchField}
    </>
  ) : null}
  <LockscreenStaleBanner />
  <RateNightBanner />
  {/* Before set times the marked acts are the only content, so they stay up here. */}
  {noPicks ? <MarkedNoSet /> : null}
  <View onLayout={(e) => setClashY(e.nativeEvent.layout.y)}>
    {ended ? null : <ClashCards groups={conflictGroups} days={days} />}
  </View>
</View>
  );
}
