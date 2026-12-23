import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, BackHandler, TextInput, ActivityIndicator, ScrollView, RefreshControl, Share, Platform, AccessibilityInfo } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { ARCHIVE_COPY, COPY, DISCOVER_COPY, FESTIVAL_STATUS_LABEL, FESTIVAL_SHARE_COPY } from '@festie/shared/constants';
import type { Festival } from '@festie/shared/types';
import { buildFestivalPageUrl, nativeSharePayload, formatFestivalDateRange, festivalVenue, festivalPickerSections, filterFestivals, FESTIVAL_SEARCH_THRESHOLD, festivalStatus, isFestivalArchived } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens, useLargeText, typeScaleCap, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useSetFestivalPickerOpen } from '../contexts/TopBannerContext';
import AppPressable from './AppPressable';
import Button from './Button';
import LoadErrorState from './LoadErrorState';
import { Skeleton } from './Skeleton';
import FollowButton from './FollowButton';
import GuestLegalFooter from './GuestLegalFooter';
import LiveText from './LiveText';

interface FestivalCardProps {
  festival: Festival;
  onPress: (id: string) => void;
  isSelecting: boolean;
  /** The festival on screen: marked in the list, as on web. */
  isCurrent?: boolean;
  /** Follow and Share; the Past view shows neither. */
  showActions: boolean;
}

// useStyles must be defined at module level (makeStyles caches the sheet).
const useStyles = makeStyles((t) => ({
  centered: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[6],
  },
  // F20: empty/error states are wrapped in a flexGrow ScrollView so the
  // RefreshControl gesture works even when there is no list content.
  scrollCentered: {
    flexGrow: 1,
    backgroundColor: t.colors.bg.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[6],
  },
  selectError: {
    ...typeStyle('label'),
    color: t.colors.text.danger,
    textAlign: 'center',
  },
  // Anchored over the list so a failed tap is seen wherever the list is scrolled.
  selectErrorBar: {
    position: 'absolute' as const,
    left: t.spacing[4],
    right: t.spacing[4],
    bottom: t.spacing[4],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  fill: {
    flex: 1,
  },
  searchWrap: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    backgroundColor: t.colors.bg.primary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    paddingRight: t.spacing[2],
    marginBottom: t.spacing[3],
    minHeight: 48,
  },
  searchInput: {
    ...typeStyle('body'),
    flex: 1,
    color: t.colors.text.primary,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
  },
  searchClear: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  emptyTitle: {
    // F7: festival name uses typeStyle('title') — Space Grotesk 600 brand face.
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  emptySubtitle: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  listContent: {
    padding: t.spacing[4],
  },
  separator: {
    height: t.spacing[3],
  },
  card: {
    gap: t.spacing[3],
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
  },
  cardSelecting: {
    opacity: 0.6,
  },
  // Past festivals are de-emphasized structurally, not with a card-wide opacity.
  // opacity:0.55 dropped the text below AA and is invisible to screen readers;
  // a recessed background + lighter border (mirroring filterChipOff in
  // app/(tabs)/index.tsx) gives the same "recessed" cue while the section heading
  // and the accessibility label carry the explicit status.
  cardPast: {
    backgroundColor: t.colors.bg.primary,
    borderColor: t.colors.border.light,
  },
  cardBody: {
    flexDirection: 'row' as const,
    // Top-align so the chevron tracks the first line of the title, not the
    // vertical mid-point of a multi-line block (e.g. "North Coast Festival 2026").
    alignItems: 'flex-start' as const,
    gap: t.spacing[2],
  },
  seriesHeading: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  pastRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: t.spacing[3],
    minHeight: 52,
    marginTop: t.spacing[3],
    // The empty and error layouts centre their children; keep the row full width.
    alignSelf: 'stretch' as const,
    paddingVertical: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    borderTopWidth: 1,
    borderColor: t.colors.border.default,
  },
  pastRowText: {
    flex: 1,
  },
  pastRowTitle: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  currentRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: t.spacing[3],
    minHeight: 52,
    paddingVertical: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  currentName: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  currentNote: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  pastNote: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
    paddingVertical: t.spacing[2],
  },
  skeletonCard: {
    // The centered parent shrink-wraps its children; stretch so the percent-width skeletons resolve.
    alignSelf: 'stretch' as const,
    backgroundColor: t.colors.bg.card,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    marginBottom: t.spacing[3],
  },
  skeletonBody: {
    gap: t.spacing[2],
  },
  cardContent: {
    flex: 1,
    gap: t.spacing[1],
  },
  festivalName: {
    // F7: typeStyle('title') resolves to Space Grotesk 600 — brand face.
    // Reserve lineHeight headroom so 600-weight glyphs (descenders/diacritics)
    // are not clipped when the OS bumps font scale on tablets/large-text settings.
    ...typeStyle('title'),
    lineHeight: Math.round(t.fontSize[24] * 1.3),
    color: t.colors.text.primary,
  },
  metaRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: t.spacing[2],
  },
  metaText: {
    flexShrink: 1,
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  actionRow: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: t.spacing[2],
  },
  followButton: {
    borderColor: t.colors.aquaAlpha[70],
  },
}));

function FestivalCard({ festival, onPress, isSelecting, isCurrent = false, showActions }: FestivalCardProps) {
  const styles = useStyles();
  const t = useTokens();
  const largeText = useLargeText();
  const dateRange = formatFestivalDateRange(festival.startDate, festival.endDate);
  const status = festivalStatus(festival);
  const isPast = status === 'past';

  // Compose the card's pieces into one accessible name so a screen reader reads
  // "<name>, <status>, <dates>, <location>" as a single button instead of fragments.
  // 'Set times' is the normal case and says nothing, as on web: only the exceptions get a row.
  const progressLabel = festival.scheduleProgress && festival.scheduleProgress !== 'times' && !isPast ? DISCOVER_COPY.scheduleProgress[festival.scheduleProgress] : null;
  const a11yLabel = [festival.name, status && FESTIVAL_STATUS_LABEL[status], progressLabel, dateRange, festival.location].filter(Boolean).join(', ');

  // An archived festival has nothing left to follow, even when it has no dates and so no status.
  const followable = !isFestivalArchived(festival) && (status === 'upcoming' || status === null);
  const shareSlug = festival.slug;

  const handleShare = () => {
    if (!shareSlug) return;
    const url = buildFestivalPageUrl(shareSlug, undefined, 'share-festival');
    Share.share({
      ...nativeSharePayload(FESTIVAL_SHARE_COPY.text(festival.name), url, Platform.OS === 'ios'),
      title: festival.name,
    }).catch(() => useUIStore.getState().showToast(FESTIVAL_SHARE_COPY.failed, { kind: 'error' }));
  };

  return (
    <View style={[styles.card, isPast && styles.cardPast, largeText && { padding: t.spacing[3] }, isSelecting && styles.cardSelecting]}>
    <AppPressable
      testID={`festival-card-${festival.id}`}
      style={styles.cardBody}
      // The card's padding is outside this button; its rim still opens the festival. No bottom slop: Follow and Share sit there.
      hitSlop={{ top: t.spacing[3], left: t.spacing[3], right: t.spacing[3] }}
      onPress={() => onPress(festival.id)}
      activeOpacity={0.7}
      disabled={isSelecting}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled: isSelecting, busy: isSelecting, selected: isCurrent }}
    >
      <View style={styles.cardContent}>
        <Text
          style={styles.festivalName}
          numberOfLines={3}
          ellipsizeMode="tail"
          maxFontSizeMultiplier={typeScaleCap('title')}
        >
          {festival.name}
        </Text>
        {dateRange ? (
          <View style={styles.metaRow}>
            <Ionicons
              name="calendar-outline"
              size={t.iconSize.compact}
              color={t.colors.text.secondary}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={styles.metaText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{dateRange}</Text>
          </View>
        ) : null}
        {progressLabel ? (
          <View style={styles.metaRow}>
            <Ionicons
              name="time-outline"
              size={t.iconSize.compact}
              color={t.colors.text.secondary}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={styles.metaText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{progressLabel}</Text>
          </View>
        ) : null}
        {festival.location ? (
          <View style={styles.metaRow}>
            <Ionicons
              name="location-outline"
              size={t.iconSize.compact}
              color={t.colors.text.secondary}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Text style={styles.metaText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {festivalVenue(festival.location)}
            </Text>
          </View>
        ) : null}
      </View>
      {isSelecting ? (
        <ActivityIndicator size="small" color={t.colors.accent.aqua} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      ) : (
        <Ionicons
          name={isCurrent ? 'checkmark-circle' : 'chevron-forward'}
          size={t.iconSize.md}
          color={isCurrent ? t.colors.accent.aqua : t.colors.text.muted}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      )}
    </AppPressable>
    {showActions && (followable || festival.slug) ? (
      <View style={styles.actionRow}>
        {followable ? <FollowButton festivalId={festival.id} festivalName={festival.name} style={styles.followButton} /> : null}
        {festival.slug ? (
          <Button
            label={FESTIVAL_SHARE_COPY.button}
            variant="ghost"
            size="sm"
            icon="share-outline"
            onPress={handleShare}
            accessibilityLabel={FESTIVAL_SHARE_COPY.a11y(festival.name)}
            testID={`festival-share-${festival.id}`}
          />
        ) : null}
      </View>
    ) : null}
    </View>
  );
}

// The entry to the archive. Shown under every active-list state, including empty and failed loads.
function PastFestivalsRow({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <AppPressable
      testID="festival-past-open"
      style={styles.pastRow}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={ARCHIVE_COPY.pickerSection}
    >
      <Ionicons name="archive-outline" size={t.iconSize.md} color={t.colors.text.secondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View style={styles.pastRowText}>
        <Text style={styles.pastRowTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{ARCHIVE_COPY.pickerSection}</Text>
      </View>
      <Ionicons name="chevron-forward" size={t.iconSize.md} color={t.colors.text.muted} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    </AppPressable>
  );
}

// The open festival when the list below does not hold it (a past one), so the picker still says where you are.
function CurrentFestivalRow({ name, onPress }: { name: string; onPress: () => void }) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <AppPressable
      testID="festival-current"
      style={styles.currentRow}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${name}, you're viewing this`}
      accessibilityState={{ selected: true }}
    >
      <View style={styles.cardContent}>
        <Text style={styles.currentName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>{name}</Text>
        <Text style={styles.currentNote} maxFontSizeMultiplier={MAX_FONT_SCALE}>{"You're viewing this"}</Text>
      </View>
      <Ionicons name="checkmark-circle" size={t.iconSize.md} color={t.colors.accent.aqua} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    </AppPressable>
  );
}

// Stable separator component — avoids recreating on every render.
function ListSeparator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

type ListRow =
  | { kind: 'heading'; key: string; label: string }
  | { kind: 'back'; key: string }
  | { kind: 'search'; key: string }
  | { kind: 'note'; key: string; label: string; retry?: boolean; searchPast?: boolean }
  | { kind: 'loading'; key: string }
  | { kind: 'current'; key: string; name: string }
  | { kind: 'festival'; key: string; festival: Festival };

interface FestivalListProps {
  /** Called after selectFestival resolves, so a picker overlay can close itself. */
  onSelected?: () => void;
}

export default function FestivalList({ onSelected }: FestivalListProps = {}) {
  const [selectError, setSelectError] = useState(false);
  // The archive: past festivals kept for good, opened read-only. It is a view of this list, not a screen.
  const [showPast, setShowPast] = useState(false);
  const [query, setQuery] = useState('');
  const styles = useStyles();
  const t = useTokens();
  const festivals = useFestivalDataStore((s) => s.festivals);
  const isLoading = useFestivalDataStore((s) => s.isLoading);
  const error = useFestivalDataStore((s) => s.error);
  const isGuest = useAuthStore((s) => !s.user);
  const loadFestivals = useFestivalDataStore((s) => s.loadFestivals);
  const archivedFestivals = useFestivalDataStore((s) => s.archivedFestivals);
  const archivedLoaded = useFestivalDataStore((s) => s.archivedLoaded);
  const archivedError = useFestivalDataStore((s) => s.archivedError);
  const archivedLoading = useFestivalDataStore((s) => s.archivedLoading);
  const loadArchivedFestivals = useFestivalDataStore((s) => s.loadArchivedFestivals);
  const selectFestival = useFestivalDataStore((s) => s.selectFestival);
  const currentFestivalId = useFestivalDataStore((s) => s.currentFestival?.id);
  const currentFestivalName = useFestivalDataStore((s) => s.currentFestival?.name);
  const listRef = useRef<FlatList<ListRow>>(null);
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const setPickerOpen = useSetFestivalPickerOpen();

  // Tabs stay mounted, so focus, not mount, says whether the picker is on screen.
  useFocusEffect(
    useCallback(() => {
      setPickerOpen(true);
      return () => setPickerOpen(false);
    }, [setPickerOpen]),
  );

  // A carried-over query keeps the field visible so it can always be edited or cleared.
  const searchable = (showPast ? archivedFestivals : festivals).length > FESTIVAL_SEARCH_THRESHOLD || query.trim() !== '';
  const searchLabel = showPast ? ARCHIVE_COPY.searchPast : 'Search festivals';

  // The shared picker sections, each under its heading, as on web: Live now, Upcoming, Dates to come, Past.
  const listRows = useMemo<ListRow[]>(() => {
    if (showPast) {
      const matches = filterFestivals(archivedFestivals, query);
      const body: ListRow[] =
        archivedFestivals.length > 0
          ? matches.length > 0
            ? matches.map((festival): ListRow => ({ kind: 'festival', key: festival.id, festival }))
            : [{ kind: 'note', key: 'past-nomatch', label: `No past festival matches "${query.trim()}".` }]
          : archivedError
            ? [{ kind: 'note', key: 'past-error', label: archivedError, retry: true }]
            : archivedLoaded
              ? [{ kind: 'note', key: 'past-empty', label: ARCHIVE_COPY.pickerEmpty }]
              : [{ kind: 'loading', key: 'past-loading' }];
      // A failed refresh over a cached list stays visible as a note above it.
      const staleError: ListRow[] =
        archivedError && archivedFestivals.length > 0 ? [{ kind: 'note', key: 'past-error', label: archivedError, retry: true }] : [];
      return [
        { kind: 'back', key: 'past-back' },
        { kind: 'heading', key: 'heading-past-archive', label: ARCHIVE_COPY.pickerSection },
        ...(searchable ? [{ kind: 'search', key: 'past-search' } as ListRow] : []),
        ...staleError,
        ...body,
      ];
    }
    const matches = filterFestivals(festivals, query);
    if (query.trim() && matches.length === 0) {
      return [{ kind: 'note', key: 'no-match', label: `No festival matches "${query.trim()}".`, searchPast: true }];
    }
    // A failed refresh over a cached list stays visible as a note above it, as in the Past view.
    const staleError: ListRow[] = error && festivals.length > 0 ? [{ kind: 'note', key: 'active-error', label: error, retry: true }] : [];
    const currentRow: ListRow[] =
      currentFestivalId && currentFestivalName && !query.trim() && !festivals.some((f) => f.id === currentFestivalId)
        ? [{ kind: 'current', key: 'current', name: currentFestivalName }]
        : [];
    return [...currentRow, ...staleError, ...festivalPickerSections(matches).flatMap((section): ListRow[] => [
      { kind: 'heading', key: `heading-${section.key}`, label: section.heading },
      ...section.items.map((festival): ListRow => ({ kind: 'festival', key: festival.id, festival })),
    ])];
  }, [festivals, error, showPast, archivedFestivals, archivedError, archivedLoaded, query, searchable, currentFestivalId, currentFestivalName]);

  // A search that matched nothing carries its query into the archive; the plain row starts clean.
  const openPast = useCallback((keepQuery = false) => {
    haptics.select();
    setSelectError(false);
    if (!keepQuery) setQuery('');
    setShowPast(true);
    // Refetch on every open so a festival archived while the app stayed open appears; the cached list stays on screen meanwhile.
    loadArchivedFestivals().catch(() => {});
  }, [haptics, loadArchivedFestivals]);

  const closePast = useCallback(() => {
    setSelectError(false);
    setQuery('');
    setShowPast(false);
  }, []);

  // Back from the archive returns to the festival list, one step, before the picker itself closes.
  useEffect(() => {
    if (!showPast) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closePast();
      return true;
    });
    return () => subscription.remove();
  }, [showPast, closePast]);

  // Screen readers hear the match count once typing pauses; the list changes silently otherwise.
  const matchCount = showPast
    ? filterFestivals(archivedFestivals, query).length
    : festivalPickerSections(filterFestivals(festivals, query)).reduce((n, g) => n + g.items.length, 0);
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const timer = setTimeout(() => {
      AccessibilityInfo.announceForAccessibility(
        matchCount === 0 ? `No festival matches "${q}".` : `${matchCount} ${matchCount === 1 ? 'festival' : 'festivals'}`,
      );
    }, 600);
    return () => clearTimeout(timer);
  }, [query, matchCount]);

  // A view switch starts at the top: the new list is not the old list.
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [showPast]);

  const handleRefresh = useCallback(() => {
    if (showPast) loadArchivedFestivals().catch(() => {});
    else loadFestivals().catch(() => {});
  }, [showPast, loadFestivals, loadArchivedFestivals]);

  // Only the tapped card is disabled; a refresh or another festival's load must not lock the rest.
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const handleSelect = useCallback(
    (id: string) => {
      // A light selection tick confirms the tap landed before the (possibly
      // brief network) festival load resolves.
      haptics.select();
      setSelectError(false);
      setSelectingId(id);
      selectFestival(id)
        .then(() => onSelected?.())
        .catch((err) => {
          Sentry.captureException(err);
          setSelectError(true);
        })
        .finally(() => setSelectingId((cur) => (cur === id ? null : cur)));
    },
    [haptics, selectFestival, onSelected],
  );

  const searchBox = useMemo(() => (
    <View style={styles.searchWrap}>
      {/* Raw TextInput on purpose: the pill chrome (searchWrap with a floating clear button) is not TextField's bordered row. */}
      <TextInput
        style={styles.searchInput}
        value={query}
        onChangeText={setQuery}
        placeholder={searchLabel}
        placeholderTextColor={t.colors.text.muted}
        accessibilityLabel={searchLabel}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        testID="festival-search"
      />
      {query ? (
        <AppPressable
          style={styles.searchClear}
          onPress={() => setQuery('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          testID="festival-search-clear"
        >
          <Ionicons name="close-circle" size={t.iconSize.md} color={t.colors.text.muted} />
        </AppPressable>
      ) : null}
    </View>
  ), [styles, t, query, searchLabel]);

  const renderItem = useCallback(
    ({ item }: { item: ListRow }) => {
      if (item.kind === 'heading') {
        return (
          <Text style={styles.seriesHeading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {item.label}
          </Text>
        );
      }
      if (item.kind === 'search') return searchBox;
      if (item.kind === 'current') return <CurrentFestivalRow name={item.name} onPress={() => onSelected?.()} />;
      if (item.kind === 'back') {
        return (
          <Button
            label={ARCHIVE_COPY.pickerBack}
            variant="secondary"
            size="sm"
            icon="chevron-back"
            onPress={closePast}
            testID="festival-past-back"
          />
        );
      }
      if (item.kind === 'note') {
        return (
          <View>
            <Text style={styles.pastNote} accessibilityRole={item.retry ? 'alert' : undefined} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {item.label}
            </Text>
            {item.retry ? (
              <Button label={COPY.festivalLoad.retry} variant="secondary" size="sm" loading={showPast ? archivedLoading : isLoading} onPress={() => (showPast ? loadArchivedFestivals() : loadFestivals()).catch(() => {})} />
            ) : null}
            {item.searchPast ? (
              <Button label={ARCHIVE_COPY.searchPast} variant="secondary" size="sm" onPress={() => openPast(true)} testID="festival-search-past" />
            ) : null}
          </View>
        );
      }
      if (item.kind === 'loading') {
        return (
          <View style={styles.skeletonBody} accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel={ARCHIVE_COPY.pickerLoading}>
            <Skeleton width="64%" height={18} radius={t.radii.xs} />
            <Skeleton width="44%" height={14} radius={t.radii.xs} />
          </View>
        );
      }
      return <FestivalCard festival={item.festival} onPress={handleSelect} isSelecting={selectingId === item.festival.id} isCurrent={item.festival.id === currentFestivalId} showActions={!showPast} />;
    },
    [handleSelect, onSelected, selectingId, styles, loadArchivedFestivals, archivedLoading, loadFestivals, isLoading, closePast, openPast, currentFestivalId, showPast, t, searchBox],
  );

  const keyExtractor = useCallback((item: ListRow) => item.key, []);

  const refreshControl = (
    <RefreshControl
      refreshing={showPast ? archivedLoading : isLoading}
      onRefresh={handleRefresh}
      tintColor={t.colors.accent.aqua}
      colors={[t.colors.accent.aqua]}
      progressBackgroundColor={t.colors.bg.secondary}
    />
  );

  // Initial loading state (no data yet) — skeleton cards matching the real list
  // geometry instead of a bare spinner.
  if (!showPast && isLoading && festivals.length === 0) {
    return (
      <View style={styles.centered} accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel="Loading festivals">
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.skeletonCard}>
            <View style={styles.skeletonBody}>
              <Skeleton width="64%" height={18} radius={t.radii.xs} />
              <Skeleton width="44%" height={14} radius={t.radii.xs} />
              <Skeleton width="52%" height={14} radius={t.radii.xs} />
            </View>
          </View>
        ))}
        <PastFestivalsRow onPress={() => openPast()} />
      </View>
    );
  }

  // Error state with retry — wrapped in ScrollView so pull-to-refresh works.
  if (!showPast && error && festivals.length === 0) {
    return (
      <ScrollView contentContainerStyle={styles.scrollCentered} contentInsetAdjustmentBehavior="automatic" refreshControl={refreshControl}>
        <LoadErrorState
          title={COPY.festivalLoad.errorTitle}
          message={error ?? COPY.festivalLoad.errorBody}
          action={{ label: COPY.festivalLoad.retry, onPress: handleRefresh }}
        />
        <PastFestivalsRow onPress={() => openPast()} />
      </ScrollView>
    );
  }

  // Empty state — F20: wrap in ScrollView with RefreshControl so the
  // "Pull down to refresh" gesture actually works; the static View branch
  // had no RefreshControl, making the instruction impossible to follow.
  if (!showPast && !isLoading && festivals.length === 0) {
    return (
      <ScrollView contentContainerStyle={styles.scrollCentered} contentInsetAdjustmentBehavior="automatic" refreshControl={refreshControl}>
        <Ionicons name="musical-notes-outline" size={t.iconSize.xl} color={t.colors.text.muted} />
        <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>No festivals available</Text>
        <Text style={styles.emptySubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Pull down to refresh</Text>
        <PastFestivalsRow onPress={() => openPast()} />
      </ScrollView>
    );
  }

  return (
    <View style={styles.fill}>
      <FlatList
        ref={listRef}
        data={listRows}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        contentContainerStyle={styles.listContent}
        contentInsetAdjustmentBehavior="automatic"
        ItemSeparatorComponent={ListSeparator}
        refreshControl={refreshControl}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        ListHeaderComponent={
          searchable && !showPast ? searchBox : undefined
        }
        ListFooterComponent={
          <>
            {showPast ? null : <PastFestivalsRow onPress={() => openPast()} />}
            {isGuest ? <GuestLegalFooter /> : null}
          </>
        }
      />
      {selectError ? (
        // Inside a tab, the iOS bottom inset already includes the native tab bar.
        <View style={[styles.selectErrorBar, Platform.OS === 'ios' && { bottom: t.spacing[4] + insets.bottom }]}>
          <LiveText style={styles.selectError} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {"Couldn't load that festival. Check your signal and try again."}
          </LiveText>
        </View>
      ) : null}
    </View>
  );
}
