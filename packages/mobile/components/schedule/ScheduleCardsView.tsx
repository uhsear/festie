import {
  FlatList,
  View,
  type ListRenderItem,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { type FestivalPhase } from '@festie/shared/utils';
import { useScrollEdge } from '../../hooks/useScrollEdge';
import { useTokens } from '../../hooks/useTokens';
import ScrollTopButton from '../ScrollTopButton';
import SetTimesBanner from '../SetTimesBanner';
import DiscoverRow from '../DiscoverRow';
import { useEffect, type ReactElement, type RefObject } from 'react';
import type { GridRow } from './listRow';
import { useStyles } from './styles';

interface ScheduleCardsViewProps {
  cardsEmpty: ReactElement | undefined;
  cardsSeparator: () => ReactElement;
  controls: ReactElement;
  genreFilterActive: boolean;
  hPad: number;
  handleCardsScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  hideScrollTop: () => void;
  keyExtractor: (item: GridRow) => string;
  listBottomPad: number;
  listRef: RefObject<FlatList<GridRow> | null>;
  otherDayMatches: ReactElement;
  phase: FestivalPhase | null;
  refreshControl: ReactElement;
  renderRow: ListRenderItem<GridRow>;
  rows: GridRow[];
  scheduleViewportBottomInset: number;
  scrollCardsToTop: () => void;
  searchQuery: string;
  showScrollTop: boolean;
  stageFilterActive: boolean;
}

export default function ScheduleCardsView({
  cardsEmpty,
  cardsSeparator,
  controls,
  genreFilterActive,
  hPad,
  handleCardsScroll,
  hideScrollTop,
  keyExtractor,
  listBottomPad,
  listRef,
  otherDayMatches,
  phase,
  refreshControl,
  renderRow,
  rows,
  scheduleViewportBottomInset,
  scrollCardsToTop,
  searchQuery,
  showScrollTop,
  stageFilterActive,
}: ScheduleCardsViewProps) {
  const styles = useStyles();
  const t = useTokens();
  // Timeline replaces this view, and Cards comes back at the top of a new list.
  useEffect(() => hideScrollTop, [hideScrollTop]);
  const { scrolled, onScroll: onEdgeScroll, onContentSizeChange } = useScrollEdge();
  return (
    <>
      <View style={[styles.scrollEdge, scrolled && styles.scrollEdgeShown]} />
      <FlatList
        ref={listRef}
        style={[styles.scrollBody, { marginBottom: scheduleViewportBottomInset }]}
        data={rows}
        renderItem={renderRow}
        keyExtractor={keyExtractor}
        ListHeaderComponent={
          <>
            {controls}
            {searchQuery.trim() === '' ? <SetTimesBanner hPad={hPad} /> : null}
            <DiscoverRow
              hPad={hPad}
              hidden={phase === 'post' || searchQuery.trim() !== '' || stageFilterActive || genreFilterActive}
            />
          </>
        }
        // The controls already apply hPad themselves, so cancel the container's.
        ListHeaderComponentStyle={{ marginHorizontal: -hPad }}
        contentContainerStyle={[styles.listContent, { paddingHorizontal: hPad, paddingBottom: listBottomPad }]}
        refreshControl={refreshControl}
        ItemSeparatorComponent={cardsSeparator}
        // F2 — a failed festival load surfaces the error + retry rather than a
        // misleading "No sets" empty state (see cardsEmpty).
        ListEmptyComponent={cardsEmpty}
        ListFooterComponent={rows.length > 0 ? otherDayMatches : undefined}
        // Perf for big lineups: cap the initial + per-batch render window so a
        // 200-set day paints fast and scrolls without a long first frame.
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        // Ten screens each way: a festival day stays mounted, so a flick adds and removes no card.
        windowSize={21}
        // Without it every mounted row is asked for again when this view renders, for example mid-flick.
        strictMode
        onScroll={(e) => {
          onEdgeScroll(e);
          handleCardsScroll(e);
        }}
        // The throttle can drop the last scroll event of a settle at the top.
        onMomentumScrollEnd={onEdgeScroll}
        onContentSizeChange={onContentSizeChange}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic"
      />
      {showScrollTop ? (
        <ScrollTopButton
          bottom={t.spacing[5] + scheduleViewportBottomInset}
          right={hPad}
          label="Scroll to top of the lineup"
          onPress={scrollCardsToTop}
        />
      ) : null}
    </>
  );
}
